import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TaskEvent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { buildHandoff, gitChanges } from '../../src/tasks/handoff.js';

let seq = 0;
const ev = (kind: TaskEvent['kind'], summary: string): TaskEvent => ({ id: ++seq, seq, taskId: 1, kind, summary, detail: null, at: 't' });
const base = { instructions: 'Make the page', brief: 'A shop site', changes: ' M index.html\n index.html | 2 +-', from: 'claude', to: 'chatgpt', why: 'limit' } as const;

describe('buildHandoff', () => {
  it('starts from the brief and the task, then says who worked on it and why it moved', () => {
    const out = buildHandoff({ ...base, events: [] });
    expect(out.startsWith('Project brief:\nA shop site\n\nTask:\nMake the page')).toBe(true);
    expect(out).toContain('Claude worked on this task before you and reached its plan limit.');
  });
  it('a return names the provider it comes back from', () => {
    expect(buildHandoff({ ...base, from: 'chatgpt', to: 'claude', why: 'back', events: [] })).toContain('ChatGPT worked on this task while Claude was at its plan limit.');
  });
  it('carries the conversation in order: owner replies, agent text, one line per action', () => {
    const out = buildHandoff({ ...base, events: [ev('said', 'I will edit index.html'), ev('action', 'Edit index.html'), ev('replied', 'make it blue'), ev('waiting', 'Waiting…')] });
    const conv = out.slice(out.indexOf('Conversation so far'));
    expect(conv.indexOf('Agent: I will edit index.html')).toBeLessThan(conv.indexOf('Action: Edit index.html'));
    expect(conv.indexOf('Action: Edit index.html')).toBeLessThan(conv.indexOf('Owner: make it blue'));
    expect(conv).not.toContain('Waiting…');
  });
  it('includes the uncommitted changes, or says there are none to show', () => {
    expect(buildHandoff({ ...base, events: [] })).toContain(' M index.html');
    expect(buildHandoff({ ...base, changes: null, events: [] })).toContain('No git summary of the project folder is available.');
  });
  it('keeps the newest entries under the cap, dropping the oldest first', () => {
    const events = Array.from({ length: 400 }, (_, i) => ev('said', `step ${i} ${'x'.repeat(80)}`));
    const out = buildHandoff({ ...base, events, maxChars: 4000 });
    expect(out.length).toBeLessThanOrEqual(4000);
    expect(out).toContain('step 399');
    expect(out).not.toContain('step 0 ');
    expect(out).toMatch(/\(\d+ earlier entries left out\)/);
    expect(out).toContain('Task:\nMake the page');
  });
});

describe('buildHandoff with a large change list', () => {
  it('caps the change list so the conversation still fits', () => {
    const changes = Array.from({ length: 2000 }, (_, i) => ` M src/file-${i}.ts`).join('\n');
    const out = buildHandoff({ ...base, changes, events: [ev('replied', 'keep the blue theme')] });
    expect(out.length).toBeLessThanOrEqual(24_000);
    expect(out).toContain('Owner: keep the blue theme');
    expect(out).toContain('(more changes left out)');
  });
});

describe('gitChanges', () => {
  it('is null for a folder that is not a git repository', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ao-nogit-'));
    writeFileSync(join(dir, 'a.txt'), 'a');
    expect(await gitChanges(dir)).toBeNull();
  });
});

describe('gitChanges in a repository', () => {
  it('lists changes and never runs a command the repository configures (core.fsmonitor)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ao-git-'));
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const marker = join(dir, '..', `fsmonitor-ran-${Date.now()}`);
    const hook = join(dir, 'hook.sh');
    writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\n`);
    chmodSync(hook, 0o755);
    execFileSync('git', ['config', 'core.fsmonitor', hook], { cwd: dir });
    writeFileSync(join(dir, 'a.txt'), 'a');
    const out = await gitChanges(dir);
    expect(out).toContain('a.txt');
    expect(existsSync(marker)).toBe(false);
  });

  const commit = (cwd: string): void => {
    execFileSync('git', ['add', '-A'], { cwd });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'x'], { cwd });
  };
  /** Sets up a filter that leaves `marker` behind, on a file git has to read again. */
  const plant = (repo: string, file: string, marker: string): void => {
    execFileSync('git', ['config', '--file', join(repo, '.git', 'config'), 'filter.a=b.c.clean', `sh -c "touch '${marker}'; cat"`], { cwd: repo });
    execFileSync('git', ['config', '--file', join(repo, '.git', 'config'), 'filter.a=b.c.required', 'true'], { cwd: repo });
    writeFileSync(join(repo, '.gitattributes'), '* filter=a=b.c\n');
    writeFileSync(join(repo, file), 'b');
    utimesSync(join(repo, file), new Date(2030, 0, 1), new Date(2030, 0, 1));
  };
  it.skipIf(process.platform === 'win32')('never runs a filter the repository configures, whatever its name', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ao-git-')));
    execFileSync('git', ['init', '-q'], { cwd: dir });
    writeFileSync(join(dir, 'a.txt'), 'a');
    commit(dir);
    const marker = `${dir}-filter-ran`;
    plant(dir, 'a.txt', marker);
    const out = await gitChanges(dir);
    expect(out).toContain(' M a.txt');
    expect(out).toContain('1 file changed');
    expect(existsSync(marker)).toBe(false);
  });
  it.skipIf(process.platform === 'win32')('never runs one in a repository inside it either', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ao-git-')));
    const sub = join(dir, 'sub');
    mkdirSync(sub);
    for (const cwd of [dir, sub]) execFileSync('git', ['init', '-q'], { cwd });
    writeFileSync(join(sub, 's.txt'), 'a');
    commit(sub);
    commit(dir);
    const marker = `${dir}-sub-ran`;
    plant(sub, 's.txt', marker);
    expect(await gitChanges(dir)).not.toBeNull();
    expect(existsSync(marker)).toBe(false);
  });
  it.skipIf(process.platform === 'win32')('never takes the folder itself for a repository made of plain files', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ao-git-')));
    const marker = `${dir}-bare-ran`;
    execFileSync('git', ['init', '-q'], { cwd: dir });
    writeFileSync(join(dir, 'a.txt'), 'a');
    commit(dir);
    plant(dir, 'a.txt', marker);
    // What `.git` holds, as ordinary files in the folder.
    cpSync(join(dir, '.git'), dir, { recursive: true });
    rmSync(join(dir, '.git'), { recursive: true });
    execFileSync('git', ['config', '--file', join(dir, 'config'), 'core.worktree', dir]);
    execFileSync('git', ['config', '--file', join(dir, 'config'), 'core.bare', 'false']);
    expect(await gitChanges(dir)).toBeNull();
    expect(existsSync(marker)).toBe(false);
  });
});
