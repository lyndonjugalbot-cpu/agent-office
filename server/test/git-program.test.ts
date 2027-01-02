import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execGit } from '../src/git.js';
import { repoOf } from '../src/github/repo.js';
import { gitChanges } from '../src/tasks/handoff.js';

vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>();
  return { ...real, execFile: vi.fn(real.execFile) };
});

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'ao-git-'));
  execFileSync('git', ['init', '-q'], { cwd: folder });
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

// Windows looks for a program in the folder it starts in first, and a pull request can bring a git.exe into that folder.
it("git in a project's folder is the computer's own, by its full path", async () => {
  await repoOf(folder);
  await gitChanges(folder);
  await execGit(['init'], folder); // as the app sets up git in a project
  const programs = vi.mocked(execFile).mock.calls.map(([file]) => file);
  expect(programs.length).toBeGreaterThan(3);
  for (const file of programs) expect([file, isAbsolute(file), basename(file).startsWith('git')]).toEqual([file, true, true]);
});
