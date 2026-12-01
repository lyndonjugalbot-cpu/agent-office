import { execFile } from 'node:child_process';

export type GitRunner = (args: string[], cwd?: string) => Promise<void>;

/** Runs git without a shell. A clone's URL (second to last arg) must be https. */
export const execGit: GitRunner = (args, cwd) => {
  if (args[0] === 'clone') {
    const url = args[args.length - 2];
    if (typeof url !== 'string' || !url.startsWith('https://')) {
      return Promise.reject(new Error('git clone URL must start with https://'));
    }
  }
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, timeout: 120_000 }, (err, _stdout, stderr) => {
      if (err) reject(new Error(`git ${args[0] ?? ''} failed: ${(stderr || err.message).trim()}`));
      else resolve();
    });
  });
};
