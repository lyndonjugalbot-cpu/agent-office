import { cpSync, existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import type { Division, RosterAgent, RosterCard, RosterStatus } from '@agent-office/shared';
import type { GitRunner } from '../git.js';
import { parseRoster } from './parse.js';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

type SyncMode = 'ensure' | 'update';

const exists = (p: string) => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

export class Roster {
  private agents: RosterAgent[] = [];
  private divs: Division[] = [];
  private st: RosterStatus = { available: false, error: null, updatedAt: null };
  private readonly dir: string;
  private readonly url: string;
  private readonly git: GitRunner;
  private readonly bundledDir: string | undefined;
  private readonly now: () => Date;
  private inflight: { mode: SyncMode; p: Promise<RosterStatus> } | undefined;

  constructor(o: { dir: string; url: string; git: GitRunner; bundledDir?: string; now?: () => Date }) {
    this.dir = o.dir;
    this.url = o.url;
    this.git = o.git;
    this.bundledDir = o.bundledDir;
    this.now = o.now ?? (() => new Date());
  }

  private load(): void {
    const { agents, divisions } = parseRoster(this.dir);
    this.agents = agents;
    this.divs = divisions;
    this.st = { available: true, error: null, updatedAt: this.now().toISOString() };
  }

  private fail(e: unknown): RosterStatus {
    this.st = { ...this.st, available: this.agents.length > 0 || this.divs.length > 0, error: msg(e) };
    return this.status();
  }

  /**
   * Brings the local copy up to date, then parses it. Without `<dir>/.git` (first run, an earlier failed clone,
   * a stray folder) the folder is removed and cloned afresh; otherwise `update` pulls fast-forward only and
   * `ensure` just parses. Concurrent calls share one run; an update asked for during an `ensure` runs after it.
   */
  private sync(mode: SyncMode): Promise<RosterStatus> {
    const cur = this.inflight;
    if (cur && (cur.mode === mode || cur.mode === 'update')) return cur.p;
    const p: Promise<RosterStatus> = (cur?.p ?? Promise.resolve())
      .then(() => this.run(mode))
      .finally(() => {
        if (this.inflight?.p === p) this.inflight = undefined;
      });
    this.inflight = { mode, p };
    return p;
  }

  private async run(mode: SyncMode): Promise<RosterStatus> {
    try {
      if (!existsSync(join(this.dir, '.git'))) {
        // A trailing slash would make rmSync follow a symlinked roster folder and empty its target.
        if (!isAbsolute(this.dir) || this.dir.endsWith('/') || this.dir.endsWith('\\') || dirname(this.dir) === this.dir) {
          throw new Error(`Bad roster folder: ${this.dir}`);
        }
        // Only ever the roster folder itself; rmSync unlinks a symlink rather than emptying its target.
        if (exists(this.dir)) rmSync(this.dir, { recursive: true, force: true });
        mkdirSync(dirname(this.dir), { recursive: true });
        try {
          await this.git(['clone', '--depth', '1', this.url, this.dir]);
        } catch (cloneErr) {
          if (this.bundledDir && existsSync(join(this.bundledDir, 'divisions.json'))) {
            if (exists(this.dir)) rmSync(this.dir, { recursive: true, force: true });
            cpSync(this.bundledDir, this.dir, { recursive: true });
          } else {
            throw cloneErr;
          }
        }
      } else if (mode === 'update') {
        await this.git(['pull', '--ff-only'], this.dir);
      }
      this.load();
    } catch (e) {
      return this.fail(e);
    }
    return this.status();
  }

  /** Clones if there is no clone yet, then parses. On failure keeps the current data and reports status.error. */
  ensureCloned(): Promise<RosterStatus> {
    return this.sync('ensure');
  }

  /** Pulls (or clones if there is no clone yet), then parses. On failure keeps the current data. */
  update(): Promise<RosterStatus> {
    return this.sync('update');
  }

  status(): RosterStatus {
    return { ...this.st };
  }
  divisions(): Division[] {
    return [...this.divs];
  }
  list(f: { q?: string; division?: string } = {}): RosterCard[] {
    const q = f.q?.trim().toLowerCase();
    return this.agents
      .filter((a) => !f.division || a.division === f.division)
      .filter((a) => !q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
      .map(({ persona: _p, ...card }) => card);
  }
  get(slug: string): RosterAgent | undefined {
    return this.agents.find((a) => a.slug === slug);
  }
}
