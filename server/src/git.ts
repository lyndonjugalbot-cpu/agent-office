import { execFile } from 'node:child_process';

export type GitRunner = (args: string[], cwd?: string) => Promise<void>;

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
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      { cwd, timeout: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, _stdout, stderr) => {
        if (err) reject(new Error(`git ${args[0] ?? ''} failed: ${(stderr || err.message).trim()}`));
        else resolve();
      },
    );
  });
};
