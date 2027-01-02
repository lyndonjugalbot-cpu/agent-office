import fs, { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Approvals } from '../../src/approvals/approvals.js';
import { AbortError } from '../../src/errors.js';
import { EventBus } from '../../src/events/bus.js';
import { SPIKE_FINDINGS, type SpikeFindings } from '../../src/gate/findings.js';
import { createPermissionHandlers, PRE_TOOL_USE_TIMEOUT_MESSAGE, READ_ONLY_MESSAGE, STOPPED_MESSAGE } from '../../src/gate/handlers.js';
import { offlineFileRefusal, OFFLINE_MESSAGE, OFFLINE_SETTINGS_MESSAGE } from '../../src/gate/offline.js';
import { openStore } from '../../src/store/store.js';
import type { Store } from '../../src/store/types.js';
import { appPaths, blockedRoots } from '../../src/config/paths.js';
import { makeGateContext } from '../../src/gate/types.js';
import { makeGateFixture } from './fixture.js';

const T = '2026-12-01T00:00:00.000Z';
const CANT = "This action can't be approved safely yet, so it was blocked.";
let store: Store;
let approvals: Approvals;
let ac: AbortController;
let signal: AbortSignal;
let ctx: ReturnType<typeof makeGateFixture>['ctx'];
let h: ReturnType<typeof createPermissionHandlers>;
let hBypass: ReturnType<typeof createPermissionHandlers>;
let hWait: ReturnType<typeof createPermissionHandlers>;
const waitFindings: SpikeFindings = { ...SPIKE_FINDINGS, toolsBypassingCanUseTool: ['Read'], preToolUseCanWait: true, preToolUseTimeoutS: 60 };

beforeEach(() => {
  ({ ctx } = makeGateFixture());
  store = openStore(':memory:');
  store.agents.insert({
    rosterSlug: 'eng', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', model: 'sonnet',
    personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T, firedAt: null,
  } as never);
  store.projects.insert({ name: 'P', folderPath: '/p', brief: '', createdAt: T });
  store.tasks.insert({
    projectId: 1, agentId: 1, instructions: 'do', status: 'working', budgetUsd: 1, costUsd: 0, sessionId: null,
    error: null, createdAt: T, startedAt: null, finishedAt: null, nextPrompt: null,
  });
  approvals = new Approvals({ store, events: new EventBus(), onPendingChanged: () => {} });
  ac = new AbortController();
  signal = ac.signal;
  h = createPermissionHandlers({ ctx, approvals, taskId: 1, findings: SPIKE_FINDINGS });
  hBypass = createPermissionHandlers({
    ctx, approvals, taskId: 1, findings: { ...SPIKE_FINDINGS, toolsBypassingCanUseTool: ['Read'], preToolUseCanWait: false },
  });
  hWait = createPermissionHandlers({ ctx, approvals, taskId: 1, findings: waitFindings });
});
afterEach(() => {
  vi.useRealTimers();
  store.close();
});

describe('canUseTool', () => {
  it('allows inside reads without an approval', async () => {
    expect(await h.canUseTool('Read', { file_path: 'a.txt' }, { signal })).toEqual({ behavior: 'allow' });
    expect(approvals.pending()).toHaveLength(0);
  });
  it('asks for installs; deny gives the default message', async () => {
    const r = h.canUseTool('Bash', { command: 'npm i x' }, { signal });
    expect(approvals.pending()[0]).toMatchObject({ summary: expect.any(String), toolName: 'Bash' });
    approvals.resolve(approvals.pending()[0]!.id, 'deny');
    expect(await r).toEqual({ behavior: 'deny', message: 'The owner denied this action.' });
  });
  it('deny with a note uses the note; approve allows', async () => {
    const r1 = h.canUseTool('Bash', { command: 'npm i x' }, { signal });
    approvals.resolve(approvals.pending()[0]!.id, 'deny', 'use pnpm');
    expect(await r1).toEqual({ behavior: 'deny', message: 'use pnpm' });
    const r2 = h.canUseTool('Bash', { command: 'npm i x' }, { signal });
    approvals.resolve(approvals.pending()[0]!.id, 'approve');
    expect(await r2).toEqual({ behavior: 'allow' });
  });
  it('blocked paths deny with no approval row', async () => {
    const r = await h.canUseTool('Read', { file_path: '~/.claude/x' }, { signal });
    expect(r).toMatchObject({ behavior: 'deny' });
    expect(store.approvals.list()).toHaveLength(0);
  });
  it('an abort propagates as AbortError (not a deny)', async () => {
    const r = h.canUseTool('Bash', { command: 'npm i x' }, { signal });
    ac.abort();
    await expect(r).rejects.toThrow(AbortError);
  });
});

describe('preToolUse', () => {
  it('returns null for allowed calls', async () => {
    expect(await h.preToolUse('Read', { file_path: 'a' }, { signal })).toBeNull();
  });
  it('returns null for asks on tools that reach canUseTool', async () => {
    expect(await h.preToolUse('Bash', { command: 'npm i x' }, { signal })).toBeNull();
  });
  it('blocks with the reason', async () => {
    expect(await h.preToolUse('Read', { file_path: '~/.claude/x' }, { signal })).toMatchObject({ behavior: 'deny' });
  });
  it('bypassing tool + cannot wait → blocked', async () => {
    expect(await hBypass.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal })).toEqual({ behavior: 'deny', message: CANT });
  });
  it('bypassing tool + can wait → asks and maps the result', async () => {
    const r = hWait.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal });
    approvals.resolve(approvals.pending()[0]!.id, 'approve');
    expect(await r).toEqual({ behavior: 'allow' });
    const r2 = hWait.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal });
    approvals.resolve(approvals.pending()[0]!.id, 'deny', 'nope');
    expect(await r2).toEqual({ behavior: 'deny', message: 'nope' });
  });
  it('an abort becomes a deny, never a rejection', async () => {
    const r = hWait.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal });
    ac.abort();
    expect(await r).toMatchObject({ behavior: 'deny' });
  });
  it('times out before the hook does: cancels the row and denies', async () => {
    vi.useFakeTimers();
    const r = hWait.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal });
    const id = approvals.pending()[0]!.id;
    await vi.advanceTimersByTimeAsync(54_999);
    expect(store.approvals.get(id)!.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(2);
    const res = await r;
    expect(res).toMatchObject({ behavior: 'deny' });
    expect((res as { message: string }).message).toMatch(/no answer|time/i);
    expect(store.approvals.get(id)!.status).toBe('cancelled');
  });
  it('never throws on an unexpected error', async () => {
    const boom = { request: () => { throw new Error('db down'); } } as unknown as Approvals;
    const hb = createPermissionHandlers({ ctx, approvals: boom, taskId: 1, findings: waitFindings });
    expect(await hb.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal })).toMatchObject({ behavior: 'deny' });
  });

  it('an already-aborted signal denies without creating a row', async () => {
    ac.abort();
    expect(await hWait.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal })).toEqual({ behavior: 'deny', message: STOPPED_MESSAGE });
    expect(store.approvals.list()).toHaveLength(0);
  });
  it('cancelForTask during a waiting preToolUse → stopped message', async () => {
    const r = hWait.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal });
    approvals.cancelForTask(1);
    expect(await r).toEqual({ behavior: 'deny', message: STOPPED_MESSAGE });
  });
  it('after approval the deadline timer is gone: nothing cancelled, no listener left', async () => {
    vi.useFakeTimers();
    let added = 0;
    let removed = 0;
    const a = signal.addEventListener.bind(signal);
    const rm = signal.removeEventListener.bind(signal);
    signal.addEventListener = ((...x: Parameters<typeof a>) => { added++; return a(...x); }) as typeof a;
    signal.removeEventListener = ((...x: Parameters<typeof rm>) => { removed++; return rm(...x); }) as typeof rm;
    const r = hWait.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal });
    const id = approvals.pending()[0]!.id;
    approvals.resolve(id, 'approve');
    expect(await r).toEqual({ behavior: 'allow' });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(store.approvals.get(id)!.status).toBe('approved');
    expect(removed).toBe(added);
  });
  it('whitespace-only notes fall back to the default message', async () => {
    const r = hWait.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal });
    approvals.resolve(approvals.pending()[0]!.id, 'deny', '   ');
    expect(await r).toEqual({ behavior: 'deny', message: 'The owner denied this action.' });
    const r2 = h.canUseTool('Bash', { command: 'npm i x' }, { signal });
    approvals.resolve(approvals.pending()[0]!.id, 'deny', ' ');
    expect(await r2).toEqual({ behavior: 'deny', message: 'The owner denied this action.' });
  });
  it('canUseTool rejects (never allows) when request throws a non-abort error', async () => {
    const boom = { request: () => Promise.reject(new Error('db down')) } as unknown as Approvals;
    const hb = createPermissionHandlers({ ctx, approvals: boom, taskId: 1, findings: SPIKE_FINDINGS });
    await expect(hb.canUseTool('Bash', { command: 'npm i x' }, { signal })).rejects.toThrow('db down');
  });
});

describe('M8: the hook timeout floor', () => {
  it('createPermissionHandlers refuses a hook timeout under 10 s', () => {
    expect(() => createPermissionHandlers({ ctx, approvals, taskId: 1, findings: { ...SPIKE_FINDINGS, preToolUseTimeoutS: 5 } }))
      .toThrow(PRE_TOOL_USE_TIMEOUT_MESSAGE);
  });
});

describe('an offline run (file triggers spec §8.1)', () => {
  const offline = (platforms: string[]) =>
    createPermissionHandlers({ ctx, approvals, taskId: 1, findings: { ...SPIKE_FINDINGS, offlineCommandPlatforms: platforms }, offline: true });
  const refused = { behavior: 'deny', message: OFFLINE_MESSAGE };

  it('refuses the web tools and any tool it was not given, without asking', async () => {
    const o = offline([process.platform]);
    for (const [tool, input] of [
      ['WebFetch', { url: 'https://example.com', prompt: 'x' }], ['WebSearch', { query: 'x' }],
      ['SandboxNetworkAccess', { host: 'example.com' }], ['mcp__mail__send', { to: 'a' }],
    ] as const) {
      expect(await o.canUseTool(tool, input, { signal }), tool).toEqual(refused);
      expect(await o.preToolUse(tool, input, { signal }), tool).toEqual(refused);
    }
    expect(approvals.pending()).toHaveLength(0);
    expect(store.approvals.list({ taskId: 1 })).toHaveLength(0);
  });
  it('refuses commands where they are not proven offline, and only there', async () => {
    expect(await offline([]).canUseTool('Bash', { command: 'ls' }, { signal })).toEqual(refused);
    expect(await offline([]).preToolUse('Bash', { command: 'ls' }, { signal })).toEqual(refused);
    expect(await offline([process.platform]).canUseTool('Bash', { command: 'ls' }, { signal })).toEqual({ behavior: 'allow' });
  });
  it('still works in the project, and still asks before writing outside it', async () => {
    const o = offline([]);
    expect(await o.canUseTool('Read', { file_path: 'a.txt' }, { signal })).toEqual({ behavior: 'allow' });
    expect(await o.preToolUse('Read', { file_path: 'a.txt' }, { signal })).toBeNull();
    const outside = o.canUseTool('Write', { file_path: '/somewhere/else.txt', content: 'x' }, { signal });
    expect(approvals.pending()).toHaveLength(1);
    approvals.resolve(approvals.pending()[0]!.id, 'deny');
    expect(await outside).toMatchObject({ behavior: 'deny' });
  });
  it('leaves every other run as it was', async () =>
    expect(await h.canUseTool('WebSearch', { query: 'x' }, { signal })).toEqual({ behavior: 'allow' }));
  it("can't change the settings of git or Codex, which could hold a command that runs later", async () => {
    const o = offline([]);
    const git = { behavior: 'deny', message: OFFLINE_SETTINGS_MESSAGE };
    mkdirSync(join(ctx.projectRoot, '.git'), { recursive: true });
    symlinkSync(join(ctx.projectRoot, '.git'), join(ctx.projectRoot, 'looks-fine'));
    for (const file of ['.git/config', '.git', 'sub/.git/hooks/pre-commit', '.GIT/config', 'looks-fine/config', 'a/../.git/config', '.codex/config.toml', join(ctx.projectRoot, '.git', 'config')]) {
      for (const [tool, input] of [['Write', { file_path: file, content: 'x' }], ['Edit', { file_path: file, old_string: 'a', new_string: 'b' }], ['NotebookEdit', { notebook_path: file, new_source: 'x' }]] as const) {
        expect(await o.canUseTool(tool, input, { signal }), `${tool} ${file}`).toEqual(git);
        expect(await o.preToolUse(tool, input, { signal }), `${tool} ${file}`).toEqual(git);
      }
    }
    expect(approvals.pending()).toHaveLength(0);
    for (const file of ['.gitignore', 'notes.git.md', 'git/config']) expect(await o.canUseTool('Write', { file_path: file, content: 'x' }, { signal }), file).toEqual({ behavior: 'allow' });
    expect(await o.canUseTool('Read', { file_path: '.git/config' }, { signal })).toEqual({ behavior: 'allow' });
    expect(await h.canUseTool('Write', { file_path: '.git/config', content: 'x' }, { signal })).toEqual({ behavior: 'allow' });
  });
  it('on Windows, never looks at a path that names another computer: looking is already contacting it', async () => {
    const o = createPermissionHandlers({ ctx, approvals, taskId: 1, findings: SPIKE_FINDINGS, offline: true, platform: 'win32' });
    const looks = [vi.spyOn(fs, 'lstatSync'), vi.spyOn(fs.realpathSync, 'native')];
    try {
      for (const path of ['\\\\evil.example@SSL\\x\\secret', '//evil.example/x', '\\/evil.example/x', ' \\\\evil.example\\x', '\\\\?\\UNC\\evil.example\\x', '\\??\\UNC\\evil.example\\x']) {
        for (const [tool, input] of [
          ['Read', { file_path: path }], ['Write', { file_path: path, content: 'x' }], ['Edit', { file_path: path, old_string: 'a', new_string: 'b' }],
          ['NotebookEdit', { notebook_path: path, new_source: 'x' }], ['Grep', { pattern: 'x', path }], ['Glob', { pattern: '*', path }], ['Glob', { pattern: path }],
          ['Glob', { pattern: `{a,${path}}` }],
        ] as const) {
          expect(await o.canUseTool(tool, input, { signal }), `${tool} ${path}`).toEqual(refused);
          expect(await o.preToolUse(tool, input, { signal }), `${tool} ${path}`).toEqual(refused);
        }
      }
      for (const look of looks) expect(look).not.toHaveBeenCalled();
    } finally {
      for (const look of looks) look.mockRestore();
    }
    expect(approvals.pending()).toHaveLength(0);
  });
  it('on Windows, a project kept on another computer can still be read', () => {
    const share = { ...ctx, projectRoot: '\\\\nas\\work\\project', cwd: '\\\\nas\\work\\project' };
    const answer = (file_path: string) => offlineFileRefusal({ toolName: 'Read', input: { file_path } }, share, SPIKE_FINDINGS, 'win32');
    expect(answer('\\\\NAS\\work\\project\\Inbox\\a.pdf')).toBeNull();
    expect(answer('Inbox\\a.pdf')).toBeNull();
    expect(answer('C:\\\\work\\\\a.pdf')).toBeNull();
    expect(answer('\\\\nas\\work\\project\\..\\other\\a.pdf')).toBe(OFFLINE_MESSAGE);
    expect(answer('\\\\other\\work\\a.pdf')).toBe(OFFLINE_MESSAGE);
    expect(offlineFileRefusal({ toolName: 'Grep', input: { pattern: '\\\\\\\\host' } }, share, SPIKE_FINDINGS, 'win32')).toBeNull();
  });
});

describe('a read-only run (GitHub trigger spec §9)', () => {
  const OTHERS: [string, Record<string, unknown>][] = [
    ['Write', { file_path: 'a.txt', content: 'x' }], ['Edit', { file_path: 'a.txt', old_string: 'a', new_string: 'b' }], ['NotebookEdit', { notebook_path: 'a.ipynb' }],
    ['Bash', { command: 'ls' }], ['Bash', { command: 'echo hi > a.txt' }], ['WebFetch', { url: 'https://example.com' }], ['WebSearch', { query: 'x' }],
    ['Task', { prompt: 'x' }], ['Agent', { prompt: 'x' }], ['TodoWrite', { todos: [] }], ['mcp__x__y', {}], ['SomethingNew', { file_path: 'a.txt' }], ['read', { file_path: 'a.txt' }],
  ];
  it.each([false, true])('has the three reading tools and no other, whatever it is called (offline: %s)', async (offline) => {
    const ro = createPermissionHandlers({ ctx, approvals, taskId: 1, findings: SPIKE_FINDINGS, readOnly: true, offline });
    for (const [tool, input] of OTHERS) {
      expect([tool, (await ro.canUseTool(tool, input, { signal })).behavior]).toEqual([tool, 'deny']);
      expect([tool, (await ro.preToolUse(tool, input, { signal }))?.behavior]).toEqual([tool, 'deny']);
    }
    for (const [tool, input] of [['Read', { file_path: 'a.txt' }], ['Glob', { pattern: '**/*.ts' }], ['Grep', { pattern: 'x' }]] as const) {
      expect([tool, (await ro.canUseTool(tool, input, { signal })).behavior]).toEqual([tool, 'allow']);
      expect([tool, await ro.preToolUse(tool, input, { signal })]).toEqual([tool, null]);
    }
    expect(approvals.pending()).toHaveLength(0);
  });
  it('says so', async () => {
    const ro = createPermissionHandlers({ ctx, approvals, taskId: 1, findings: SPIKE_FINDINGS, readOnly: true });
    expect(await ro.canUseTool('Write', { file_path: 'a.txt' }, { signal })).toEqual({ behavior: 'deny', message: READ_ONLY_MESSAGE });
  });
  it('reads its own copy, and nothing beside it', async () => {
    const { home } = makeGateFixture();
    const reviews = appPaths(home).reviewsDir;
    for (const n of ['7', '70']) {
      mkdirSync(join(reviews, n, 'code'), { recursive: true });
      fs.writeFileSync(join(reviews, n, 'code', 'a.ts'), 'x');
    }
    const copy = makeGateContext({ projectFolder: join(reviews, '7'), home, blockedRoots: blockedRoots(appPaths(home), home), findings: SPIKE_FINDINGS });
    const ro = createPermissionHandlers({ ctx: copy, approvals, taskId: 1, findings: SPIKE_FINDINGS, readOnly: true, offline: true });
    const may = async (tool: string, input: Record<string, unknown>) =>
      [(await ro.canUseTool(tool, input, { signal })).behavior, (await ro.preToolUse(tool, input, { signal }))?.behavior ?? 'allow'].join();
    for (const p of ['pull-request.md', 'code/a.ts', join(reviews, '7', 'code', 'a.ts')]) expect([p, await may('Read', { file_path: p })]).toEqual([p, 'allow,allow']);
    expect(await may('Grep', { pattern: 'x', path: 'code' })).toBe('allow,allow');
    const beside = ['../70/code/a.ts', join(reviews, '70', 'code', 'a.ts'), join(home, '.agent-office', 'config.json'), join(home, 'proj', 'a.txt'), join(home, '.claude.json'), '~/outside/a.txt', '/etc/hosts'];
    for (const p of beside) expect([p, await may('Read', { file_path: p })]).toEqual([p, 'deny,deny']);
    for (const p of ['..', reviews, home]) {
      expect([p, await may('Grep', { pattern: 'x', path: p })]).toEqual([p, 'deny,deny']);
      expect([p, await may('Glob', { pattern: '**/*', path: p })]).toEqual([p, 'deny,deny']);
    }
    expect(await may('Glob', { pattern: '../**/*' })).toBe('deny,deny');
    expect(approvals.pending()).toHaveLength(0);
  });
});
