import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Division, RosterAgent, RosterCard, RosterStatus } from '@agent-office/shared';
import type { GitRunner } from '../git.js';
import { parseRoster } from './parse.js';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Roster {
  private agents: RosterAgent[] = [];
  private divs: Division[] = [];
  private st: RosterStatus = { available: false, error: null, updatedAt: null };
  private readonly dir: string;
  private readonly url: string;
  private readonly git: GitRunner;
  private readonly now: () => Date;

  constructor(o: { dir: string; url: string; git: GitRunner; now?: () => Date }) {
    this.dir = o.dir;
    this.url = o.url;
    this.git = o.git;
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

  async ensureCloned(): Promise<RosterStatus> {
    try {
      if (!existsSync(this.dir)) {
        mkdirSync(dirname(this.dir), { recursive: true });
        await this.git(['clone', '--depth', '1', this.url, this.dir]);
      }
      this.load();
    } catch (e) {
      return this.fail(e);
    }
    return this.status();
  }

  async update(): Promise<RosterStatus> {
    try {
      await this.git(['pull', '--ff-only'], this.dir);
      this.load();
    } catch (e) {
      return this.fail(e);
    }
    return this.status();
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
