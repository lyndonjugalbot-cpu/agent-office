import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { lstat, mkdir, rm, statfs, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { Parser, type ReadEntry } from 'tar';
import { AppError } from '../errors.js';
import { GitHubError, type ChangedFile, type GitHub, type PullDetail } from '../github/client.js';
import { changeParts, pullRequestFile, type LeftOut } from './changes.js';

/** Why a pull request couldn't be made ready for a review. */
export class CopyError extends AppError {
  override readonly name = 'CopyError';
  readonly status = 409;
}
export const NO_SPACE = "There isn't enough free disk space for a review.";
export const TOO_SLOW = 'GitHub took too long to send this pull request.';
export const KEEPS_CHANGING = 'This pull request keeps changing. Try again in a moment.';
export const VERSION_GONE = "GitHub doesn't have the version of this review any more. Use Review again to review the newest one.";
export const ROOT_IS_LINK = "The folder for reviews is a link to somewhere else, so it can't be used.";

export interface CopyLimits { freeBytes: number; fileBytes: number; files: number; bytes: number; ms: number }
const LIMITS: CopyLimits = { freeBytes: 2e9, fileBytes: 1024 * 1024, files: 50_000, bytes: 600e6, ms: 10 * 60_000 };
const TRIES = 3;

/** What an agent can't read, by the end of its name. It is most of the room in many repos. */
const MEDIA = new Set((
  'png jpg jpeg gif webp avif bmp ico icns tif tiff psd heic ttf otf woff woff2 eot mp3 wav ogg m4a flac aac mp4 mov webm avi mkv '
  + 'zip gz tgz bz2 xz 7z rar tar jar war pdf glb gltf fbx blend obj stl exe dll so dylib node wasm bin'
).split(' '));

const NAME_BYTES = 255;
/** Whether a part of a path can be made into a file or folder here. Windows gives some characters and names a meaning. */
export function usableName(name: string, platform: NodeJS.Platform = process.platform): boolean {
  if (name === '' || name === '.' || name === '..' || name.includes('\0') || Buffer.byteLength(name) > NAME_BYTES) return false;
  return platform !== 'win32' || !(/[<>:"|?*\\\x00-\x1f]|[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name));
}

/** What making a file can say about its name alone. Anything else is a problem with the disk. */
const NAME_ERRORS = ['ENOTDIR', 'EEXIST', 'EISDIR', 'ENAMETOOLONG', 'EINVAL', 'ENOENT', 'EILSEQ'];

export interface Copy { folder: string; sha: string }
type WriteFile = (path: string, data: string | Buffer) => Promise<void>;

/** The folders that hold a pull request while an agent reviews it (GitHub trigger spec §7). Each belongs to one run. */
export class Copies {
  private readonly limits: CopyLimits;
  private readonly free: (dir: string) => Promise<number>;
  private readonly write: WriteFile;

  constructor(private readonly d: {
    root: string; github: GitHub; limits?: Partial<CopyLimits>;
    /** Test seams: the room on the disk, and writing a file of the code. */
    freeBytes?: (dir: string) => Promise<number>; write?: WriteFile;
  }) {
    this.limits = { ...LIMITS, ...d.limits };
    this.free = d.freeBytes ?? (async (dir) => {
      const s = await statfs(dir);
      return s.bavail * s.bsize;
    });
    this.write = d.write ?? ((path, data) => writeFile(path, data));
  }

  /** Deletes everything a crash left behind. Only ever inside `root`, and nothing when `root` itself is a link. */
  wipe(): void {
    try {
      if (!lstatSync(this.d.root).isDirectory()) return;
      for (const name of readdirSync(this.d.root)) rmSync(join(this.d.root, name), { recursive: true, force: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Old copies of pull requests could not be deleted:', e);
    }
  }

  /** `sha`: the version an earlier turn reviewed, or null for the newest. Removes what it made when it fails. */
  async make(runId: number, o: { repo: string; number: number; sha: string | null }, signal: AbortSignal): Promise<Copy> {
    await mkdir(this.d.root, { recursive: true, mode: 0o700 });
    if (!(await this.ownRoot())) throw new CopyError(ROOT_IS_LINK);
    if ((await this.free(this.d.root)) < this.limits.freeBytes) throw new CopyError(NO_SPACE);
    const late = AbortSignal.timeout(this.limits.ms);
    const folder = this.folder(runId);
    try {
      return { folder, sha: await this.fill(folder, o, AbortSignal.any([signal, late])) };
    } catch (e) {
      await this.remove(runId);
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC' || (e as NodeJS.ErrnoException).code === 'EDQUOT') throw new CopyError(NO_SPACE);
      throw late.aborted && !signal.aborted ? new CopyError(TOO_SLOW) : e;
    }
  }

  async remove(runId: number): Promise<void> {
    if (await this.ownRoot()) await rm(this.folder(runId), { recursive: true, force: true, maxRetries: 5 });
  }

  private folder(runId: number): string {
    return join(this.d.root, String(runId));
  }

  private async ownRoot(): Promise<boolean> {
    return (await lstat(this.d.root).catch(() => null))?.isDirectory() ?? false;
  }

  private async fill(folder: string, o: { repo: string; number: number; sha: string | null }, signal: AbortSignal): Promise<string> {
    const { github } = this.d;
    for (let i = 0; i < TRIES; i++) {
      const pull = await github.pull(o.repo, o.number, signal);
      const sha = o.sha ?? pull.headSha;
      const earlier = sha !== pull.headSha;
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
      await mkdir(join(folder, 'code'), { recursive: true, mode: 0o700 });
      const files = earlier ? await github.compare(o.repo, pull.baseSha, sha, signal).catch(gone) : await github.files(o.repo, o.number, signal);
      const left = await this.code(o.repo, sha, join(folder, 'code'), signal).catch(earlier ? gone : rethrow);
      // The list of changed files is always the newest version's, so it has to be the one that was downloaded.
      if (!earlier && (await github.pull(o.repo, o.number, signal)).headSha !== sha) continue;
      await this.describe(folder, { pull, repo: o.repo, sha, files, left, earlier });
      return sha;
    }
    throw new CopyError(KEEPS_CHANGING);
  }

  private async describe(folder: string, o: { pull: PullDetail; repo: string; sha: string; files: ChangedFile[]; left: LeftOut; earlier: boolean }): Promise<void> {
    const { parts, where } = changeParts(o.files);
    for (const [i, text] of parts.entries()) await writeFile(join(folder, `changes-${i + 1}.diff`), text);
    await writeFile(join(folder, 'pull-request.md'), pullRequestFile({ ...o, where, parts: parts.length }));
  }

  /** Downloads the code into `into`, and counts what it leaves out. */
  private async code(repo: string, sha: string, into: string, signal: AbortSignal): Promise<LeftOut> {
    const sink = new CodeFolder(into, this.limits, this.write);
    try {
      await this.d.github.code(repo, sha, sink, signal);
      return sink.left;
    } finally {
      await sink.idle(); // so nothing is written any more when the folder is deleted
    }
  }
}

const rethrow = (e: unknown): never => {
  throw e;
};
/** The repo itself could be opened just before, so it is the version that isn't there. */
const gone = (e: unknown): never => {
  throw e instanceof GitHubError && e.kind === 'no_access' ? new CopyError(VERSION_GONE) : e;
};

/**
 * Takes GitHub's archive and writes its files, without the folder around them. It makes every file and folder itself
 * and never a link, so nothing in an archive can lead outside.
 */
class CodeFolder extends Writable {
  readonly left: LeftOut = { links: 0, media: 0, big: 0, more: 0, other: 0 };
  private files = 0;
  private bytes = 0;
  private stopped = false;
  private error: Error | null = null;
  private readonly saving = new Set<Promise<void>>();
  private readonly folders = new Map<string, Promise<unknown>>();
  private readonly parser: Parser;
  private readonly ended: Promise<void>;

  constructor(private readonly root: string, private readonly limits: CopyLimits, private readonly save: WriteFile) {
    super();
    const parser = new Parser({
      filter: (path, entry) => this.wanted(path, entry as ReadEntry),
      onReadEntry: (entry) => this.read(entry),
      onwarn: (code, message) => {
        if (code === 'TAR_BAD_ARCHIVE') this.error ??= new Error(`GitHub's download can't be read: ${String(message)}`);
      },
    });
    this.parser = parser;
    this.ended = new Promise((resolve) => {
      parser.once('end', () => resolve());
      parser.on('error', (e: Error) => {
        this.error ??= e;
        resolve();
      });
    });
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: (e?: Error | null) => void): void {
    this.parser.write(chunk);
    void this.settle().then(done);
  }

  override _final(done: (e?: Error | null) => void): void {
    this.parser.end();
    void this.ended.then(() => this.settle()).then(done);
  }

  override _destroy(error: Error | null, done: (e?: Error | null) => void): void {
    this.stopped = true;
    void this.idle().then(() => done(error));
  }

  /** Resolves when no file is being written. */
  async idle(): Promise<void> {
    while (this.saving.size > 0) await Promise.all(this.saving);
  }

  private async settle(): Promise<Error | null> {
    await this.idle();
    return this.error;
  }

  private wanted(path: string, entry: ReadEntry): boolean {
    if (entry.type === 'Directory') return false; // made when a file needs it
    if (entry.type === 'SymbolicLink' || entry.type === 'Link') return this.without('links');
    const names = path.split('/').slice(1);
    if (!['File', 'OldFile', 'ContiguousFile'].includes(entry.type) || path.startsWith('/') || names.length === 0 || names.some((n) => !usableName(n) || n.split('\\').includes('..'))) {
      return this.without('other');
    }
    if (MEDIA.has(/\.([^.]+)$/.exec(names.at(-1)!)?.[1]?.toLowerCase() ?? '')) return this.without('media');
    if (entry.size > this.limits.fileBytes) return this.without('big');
    if (this.files >= this.limits.files || this.bytes + entry.size > this.limits.bytes) return this.without('more');
    this.files++;
    this.bytes += entry.size;
    return true;
  }

  private without(why: keyof LeftOut): false {
    this.left[why]++;
    return false;
  }

  private read(entry: ReadEntry): void {
    const data: Buffer[] = [];
    entry.on('data', (c: Buffer) => data.push(c));
    entry.on('end', () => {
      if (this.stopped || this.error) return;
      const saved = this.keep(join(this.root, ...entry.path.split('/').slice(1)), Buffer.concat(data)).catch((e: NodeJS.ErrnoException) => {
        if (NAME_ERRORS.includes(e.code ?? '')) this.left.other++;
        else this.error ??= e;
      }).finally(() => this.saving.delete(saved));
      this.saving.add(saved);
    });
  }

  private async keep(path: string, data: Buffer): Promise<void> {
    const folder = dirname(path);
    let made = this.folders.get(folder);
    if (!made) this.folders.set(folder, (made = mkdir(folder, { recursive: true })));
    await made;
    await this.save(path, data);
  }
}
