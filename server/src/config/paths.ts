import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface AppPaths {
  root: string;
  db: string;
  config: string;
  rosterDir: string;
  claudeConfigDir: string;
  /** Pull requests while an agent reviews them: outside `root`, which no agent may read. */
  reviewsDir: string;
}

export function appPaths(home?: string): AppPaths {
  const base = home ?? process.env.AGENT_OFFICE_HOME ?? homedir();
  const root = join(base, '.agent-office');
  return {
    root,
    db: join(root, 'office.db'),
    config: join(root, 'config.json'),
    rosterDir: join(root, 'roster', 'agency-agents'),
    claudeConfigDir: join(root, 'claude'),
    reviewsDir: join(base, '.agent-office-reviews'),
  };
}

/**
 * Roots no agent may touch (gate rule 1) and no project may contain (R31): the app's own data folder plus the
 * owner's real Claude settings (`~/.claude/` and the `~/.claude.json` file). The app base can be moved with
 * AGENT_OFFICE_HOME, but Claude's settings always live in the real home, so the two are kept apart.
 *
 * Runner (Task 10) and Projects (Task 13) must build their blocked roots with this, and must pass `os.homedir()`
 * (never AGENT_OFFICE_HOME) as the gate's and Projects' `home`.
 */
export function blockedRoots(p: AppPaths, realHome: string = homedir()): string[] {
  return [p.root, join(realHome, '.claude'), join(realHome, '.claude.json')];
}

/** Creates the app folders (owner-only on POSIX). Only directories under `root` are ever chmod-ed. */
export function ensureAppDirs(p: AppPaths, platform: NodeJS.Platform = process.platform): void {
  for (const dir of [p.root, dirname(p.rosterDir), p.claudeConfigDir]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (platform !== 'win32') chmodSync(dir, 0o700);
  }
}
