import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = resolve(here, '../../server/test/fixtures/agency-agents');

export interface E2eEnv {
  root: string;
  home: string;
  projectDir: string;
  rosterRepo: string;
  fakeScript: string;
}

const git = (cwd: string, ...args: string[]): void => {
  // No global git config is assumed (or used): the identity is passed on the command line.
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', ...args], { cwd, stdio: 'ignore' });
};

/**
 * Builds the throwaway world the e2e server runs in: a temporary home, the roster fixture turned into a git repo
 * (the server only clones https:// or file:// URLs) and an empty project folder inside that home.
 *
 * This runs from playwright.config.ts, not from a Playwright globalSetup: Playwright starts the `webServer`
 * processes before globalSetup, and the server needs these folders and env values to exist when it boots. The
 * config is evaluated again in every worker, so the result is remembered in AGENT_OFFICE_E2E_ROOT (workers inherit it), so one run makes one root.
 */
export function prepareE2eEnv(): E2eEnv {
  const existing = process.env.AGENT_OFFICE_E2E_ROOT;
  const root = existing ?? mkdtempSync(join(realpathSync(tmpdir()), 'agent-office-e2e-'));
  const home = join(root, 'home');
  const projectDir = join(home, 'work');
  const rosterRepo = join(root, 'roster-repo');
  if (!existing) {
    mkdirSync(projectDir, { recursive: true });
    cpSync(FIXTURE, rosterRepo, { recursive: true });
    git(rosterRepo, 'init', '-q', '-b', 'main');
    git(rosterRepo, 'add', '-A');
    git(rosterRepo, 'commit', '-q', '-m', 'fixture');
    process.env.AGENT_OFFICE_E2E_ROOT = root;
    // Removed when this process exits, however the run ends (a --list, a server that fails to start, Ctrl-C). Only the
    // process that made the root registers this; workers find it in the env. Playwright stops the webServers before
    // the main process exits, so nothing is still using the folder.
    process.once('exit', () => rmSync(root, { recursive: true, force: true }));
  }
  return { root, home, projectDir, rosterRepo, fakeScript: join(here, 'fake-script.json') };
}
