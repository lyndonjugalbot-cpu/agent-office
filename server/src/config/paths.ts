import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface AppPaths {
  root: string;
  db: string;
  config: string;
  rosterDir: string;
  claudeConfigDir: string;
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
  };
}

/** Creates the app folders (owner-only). Only directories under `root` are ever chmod-ed. */
export function ensureAppDirs(p: AppPaths): void {
  for (const dir of [p.root, dirname(p.rosterDir), p.claudeConfigDir]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
  }
}
