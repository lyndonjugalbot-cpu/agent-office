import { execFile } from 'node:child_process';
import { onPath } from './providers/status.js';

export type GitRunner = (args: string[], cwd?: string) => Promise<void>;

/**
 * For git in a folder that agents can write to: every command its settings can set up is off, and a folder that is
 * itself laid out as a repository isn't taken for one.
 */
export const NO_REPO_COMMANDS: readonly string[] = ['-c', 'core.fsmonitor=', '-c', 'core.untrackedCache=false', '-c', 'core.hooksPath=/dev/null', '-c', 'safe.bareRepository=explicit'];

let found: string | null = null;
/**
 * The computer's own git by its full path, or null without one. Windows looks for a program in the folder it is started
 * in before anywhere else, and a project's folder can hold a git.exe from a pull request or an agent.
 */
export const gitProgram = (): string | null => (found ??= onPath('git'));

/** Clone URL schemes git may fetch from (R29). Everything else (ssh, scp-style, ext::, options) is refused. */
const CLONE_URL = /^(https|file):\/\//;

/**
 * Runs git without a shell and without ever prompting for credentials. A clone's URL (second to last arg) must
 * start with https:// or file://.
 */
export const execGit: GitRunner = (args, cwd) => {
  if (args[0] === 'clone') {
    const url = args[args.length - 2];
    if (typeof url !== 'string' || !CLONE_URL.test(url)) {
      return Promise.reject(new Error('git clone URL must start with https:// or file://'));
    }
  }
  const program = gitProgram();
  if (!program) return Promise.reject(new Error(`git ${args[0] ?? ''} failed: git wasn't found on this computer`));
  return new Promise((resolve, reject) => {
    execFile(
      program,
      args,
      { cwd, timeout: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, _stdout, stderr) => {
        if (err) reject(new Error(`git ${args[0] ?? ''} failed: ${(stderr || err.message).trim()}`));
        else resolve();
      },
    );
  });
};
