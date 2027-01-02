import { execFile } from 'node:child_process';
import { gitProgram, NO_REPO_COMMANDS } from '../git.js';
import { isRepo } from './gh.js';

const TIMEOUT_MS = 10_000;
export const NO_REPO = "This project's folder isn't linked to a repo on github.com.";
export const NO_FOLDER = "The project folder wasn't found. Pull requests will be looked for when it's back.";

const HOSTS = ['github.com', 'www.github.com', 'ssh.github.com'];

/** "owner/name" when the address is one of a repo on github.com, in any of the forms git takes. */
export function parseOrigin(url: string): string | null {
  const text = url.trim();
  if (/\s/.test(text)) return null;
  let host: string;
  let path: string;
  if (/^[a-z+]+:\/\//i.test(text)) {
    let u: URL;
    try {
      u = new URL(text);
    } catch {
      return null;
    }
    if (!['https:', 'http:', 'ssh:', 'git+ssh:', 'git:'].includes(u.protocol) || u.search || u.hash) return null;
    host = u.hostname;
    path = u.pathname;
  } else {
    const m = /^(?:[^@/:]+@)?([^@/:]+):(.+)$/.exec(text); // git@github.com:owner/name.git
    if (!m) return null;
    host = m[1]!;
    path = m[2]!;
  }
  if (!HOSTS.includes(host.toLowerCase())) return null;
  const repo = path.replace(/^\//, '').replace(/\/$/, '').replace(/\.git$/, '');
  return isRepo(repo) ? repo : null;
}

/**
 * The repo on github.com that a folder's `origin` names, or null. Agents can change the folder's git settings, so git
 * runs with every command they can set up turned off (GitHub trigger spec §9).
 */
export function repoOf(folder: string): Promise<string | null> {
  const git = gitProgram();
  if (!git) return Promise.resolve(null);
  return new Promise((resolve) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
    execFile(git, [...NO_REPO_COMMANDS, 'remote', 'get-url', 'origin'], { cwd: folder, env, timeout: TIMEOUT_MS, windowsHide: true },
      (err, stdout) => resolve(err ? null : parseOrigin(stdout)));
  });
}
