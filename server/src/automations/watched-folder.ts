/**
 * The folder an automation watches (file triggers spec §5). It is named relative to its project and must stay inside
 * it, through any links. Nothing here reads a file's contents: only names, sizes and times.
 */
import { lstatSync, mkdirSync, readdirSync, realpathSync, statSync, type Dirent, type Stats } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { ValidationError } from '../errors.js';
import { isInside, resolvePath } from '../gate/paths.js';

export interface FolderFile {
  name: string;
  size: number;
  /** A whole number, so it compares equal to what the store gives back. */
  modifiedMs: number;
}

/** The folder is missing, can't be read, isn't a folder or leads outside its project. */
export class FolderGone extends Error {
  override readonly name = 'FolderGone';
}

export const watchedPath = (projectFolder: string, folder: string): string => join(projectFolder, ...folder.split('/'));

const UNFINISHED = /\.(crdownload|part|partial|download|opdownload|tmp)$/i;
const SYSTEM = /^(desktop\.ini|thumbs\.db)$/i;
/** Control characters and every kind of line break: a name is later quoted to an agent as one line. */
const UNSAFE = /[\p{Cc}\u2028\u2029]/u;

/** Whether a file of this name can count: not hidden, not Office's lock file, not the system's, not an unfinished download. */
export const countsByName = (name: string): boolean =>
  !name.startsWith('.') && !name.startsWith('~$') && !SYSTEM.test(name) && !UNFINISHED.test(name) && !UNSAFE.test(name);

/**
 * Everything but folders: Windows lists a file kept in the cloud (OneDrive) as a link, though its details say it is an
 * ordinary file. The details decide, and they leave real links out.
 */
const candidates = (entries: Dirent[]): string[] => entries.filter((e) => !e.isDirectory() && countsByName(e.name)).map((e) => e.name);

/** An empty file doesn't count: Firefox leaves one with the final name while it downloads. */
const toFile = (name: string, s: Stats): FolderFile[] =>
  s.isFile() && s.size > 0 ? [{ name, size: s.size, modifiedMs: Math.trunc(s.mtimeMs) }] : [];

const gone = (): never => {
  throw new FolderGone('The watched folder is not there.');
};

/**
 * A file that left while the folder was being listed is left out. Any other failure makes the whole listing fail, and so
 * does a folder that is no longer there at the end: a file wrongly taken for gone would look new when it came back.
 */
const left = (e: unknown): boolean => (e as NodeJS.ErrnoException).code === 'ENOENT';

/** What is in the folder at this moment, for what the owner does by hand. Throws `FolderGone`. */
export function listNow(projectFolder: string, folder: string): FolderFile[] {
  const path = watchedPath(projectFolder, folder);
  try {
    const dir = realpathSync.native(path);
    if (!isInside(dir, realpathSync.native(projectFolder))) return gone();
    const files = candidates(readdirSync(dir, { withFileTypes: true })).flatMap((name) => {
      try {
        return toFile(name, lstatSync(join(dir, name)));
      } catch (e) {
        if (left(e)) return [];
        throw e;
      }
    });
    return realpathSync.native(path) === dir ? files : gone();
  } catch {
    return gone();
  }
}

/** The same without holding up the app, for the clock: a folder can be large, or on a slow drive. Throws `FolderGone`. */
export async function list(projectFolder: string, folder: string): Promise<FolderFile[]> {
  const path = watchedPath(projectFolder, folder);
  try {
    const dir = await realpath(path);
    if (!isInside(dir, await realpath(projectFolder))) return gone();
    const files = await Promise.all(candidates(await readdir(dir, { withFileTypes: true })).map(async (name) => {
      try {
        return toFile(name, await lstat(join(dir, name)));
      } catch (e) {
        if (left(e)) return [];
        throw e;
      }
    }));
    return (await realpath(path)) === dir ? files.flat() : gone();
  } catch {
    return gone();
  }
}

/** Creates the folder and its parents inside a project folder that exists. */
export function makeFolder(projectFolder: string, folder: string): void {
  const dir = watchedPath(projectFolder, folder);
  const ctx = { cwd: projectFolder, home: projectFolder };
  // Judged before anything is created, so a link can't make a folder somewhere else.
  if (!isInside(resolvePath(dir, ctx), resolvePath(projectFolder, ctx))) throw new ValidationError('The folder must be inside the project.');
  try {
    statSync(projectFolder); // never made here: on an unplugged drive that would leave an empty stand-in
    mkdirSync(dir, { recursive: true });
  } catch {
    throw new ValidationError("That folder couldn't be created.");
  }
}

/** Whether the file can be opened for reading. Windows refuses one that is still being copied. */
export async function canOpen(path: string): Promise<boolean> {
  try {
    await (await open(path, 'r')).close();
    return true;
  } catch {
    return false;
  }
}
