import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RESUME_PROMPT } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AbortError } from '../../src/errors.js';
import type { EngineMessage, EnginePermissions, EngineRunParams } from '../../src/runner/engine.js';
import { FakeEngine } from '../../src/runner/fake-engine.js';

let ac: AbortController;
let perms: { canUseTool: ReturnType<typeof vi.fn>; preToolUse: ReturnType<typeof vi.fn> };
let params: EngineRunParams;
let tmpDir: string;
let tmpJson: string;

beforeEach(() => {
  ac = new AbortController();
  perms = {
    canUseTool: vi.fn(async () => ({ behavior: 'allow' as const })),
    preToolUse: vi.fn(async () => null),
  };
  params = {
    prompt: 'do it', cwd: '/tmp', systemPromptAppend: '', model: 'claude-haiku-5-5', stepLimit: 60,
    permissions: perms as unknown as EnginePermissions, abortSignal: ac.signal,
  };
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-engine-'));
  tmpJson = path.join(tmpDir, 'scripts.json');
  fs.writeFileSync(tmpJson, JSON.stringify([{ match: 'x', steps: [{ say: 'hi' }] }]));
});
afterEach(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

async function collect(eng: FakeEngine, p: EngineRunParams): Promise<EngineMessage[]> {
  const out: EngineMessage[] = [];
  for await (const m of eng.run(p)) out.push(m);
  return out;
}
const texts = (ms: EngineMessage[]) => ms.flatMap((m) => (m.kind === 'text' ? [m.text] : []));

describe('FakeEngine', () => {
  it('yields the session first, on the subscription when the script does not say', async () =>
    expect((await collect(new FakeEngine([[{ say: 'hi' }]]), params))[0]).toEqual({ kind: 'session', sessionId: 'fake-session-1', apiKeySource: 'none' }));
  it('reuses resumeSessionId', async () =>
    expect((await collect(new FakeEngine([[{ say: 'hi' }]]), { ...params, resumeSessionId: 's9' }))[0]).toEqual({ kind: 'session', sessionId: 's9', apiKeySource: 'none' }));
  it('an init step sets the session apiKeySource and yields nothing itself', async () => {
    const out = await collect(new FakeEngine([[{ say: 'hi' }, { init: { apiKeySource: 'ANTHROPIC_API_KEY' } }, { say: 'bye' }]]), params);
    expect(out).toEqual([
      { kind: 'session', sessionId: 'fake-session-1', apiKeySource: 'ANTHROPIC_API_KEY' },
      { kind: 'text', text: 'hi' },
      { kind: 'text', text: 'bye' },
    ] satisfies EngineMessage[]);
  });
  it('a rateLimit step with resetsInS resets that many seconds after now', async () => {
    const e = new FakeEngine([[{ rateLimit: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.42, resetsInS: 60 } }]], { now: () => 1_000_000 });
    expect((await collect(e, params))[1]).toEqual({
      kind: 'rate_limit', status: 'allowed', rateLimitType: 'five_hour', utilization: 0.42, resetsAt: 1060, overage: false,
    } satisfies EngineMessage);
  });
  it('a rateLimit step passes resetsAt and the overage flags through, and missing fields are null', async () => {
    const out = await collect(new FakeEngine([[
      { rateLimit: { status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.9, resetsAt: 1765300000 } },
      { rateLimit: { status: 'allowed', isUsingOverage: true } },
      { rateLimit: { status: 'rejected', overageInUse: true } },
    ]]), params);
    expect(out.slice(1)).toEqual([
      { kind: 'rate_limit', status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.9, resetsAt: 1765300000, overage: false },
      { kind: 'rate_limit', status: 'allowed', rateLimitType: null, utilization: null, resetsAt: null, overage: true },
      { kind: 'rate_limit', status: 'rejected', rateLimitType: null, utilization: null, resetsAt: null, overage: true },
    ] satisfies EngineMessage[]);
  });
  it('a limit step yields a rejected usage event and ends the run; a resume of that session goes on after it (P8, R4)', async () => {
    const e = new FakeEngine([[{ say: 'a' }, { limit: { resetsInS: 5 } }, { say: 'after' }, { result: { costUsd: 0.01 } }]], { now: () => 1_000_000 });
    // Read the way the runner reads: it leaves the loop at the limit message, which closes the generator there.
    const out: EngineMessage[] = [];
    for await (const m of e.run(params)) {
      out.push(m);
      if (m.kind === 'rate_limit') break;
    }
    expect(out.at(-1)).toEqual({
      kind: 'rate_limit', status: 'rejected', rateLimitType: 'five_hour', utilization: null, resetsAt: 1005, overage: false,
    } satisfies EngineMessage);
    const resumed = { ...params, prompt: RESUME_PROMPT, resumeSessionId: 'fake-session-1' };
    expect(await collect(e, resumed)).toEqual([
      { kind: 'session', sessionId: 'fake-session-1', apiKeySource: 'none' },
      { kind: 'text', text: 'after' },
      { kind: 'result', subtype: 'success', costUsd: 0.01, numTurns: 1, durationMs: 1, isError: false },
    ] satisfies EngineMessage[]);
    // Used once: the same resume again has no script left.
    await expect(collect(e, resumed)).rejects.toThrow('FakeEngine: no script for prompt');
  });
  it('only the same task inherits limit steps across a provider handoff, even with identical instructions', async () => {
    const e = new FakeEngine([{ match: 'LIM', steps: [{ limit: { resetsInS: 5 } }, { say: 'after' }, { result: { costUsd: 0 } }] }]);
    const first = { ...params, prompt: 'Task:\nLIM', taskId: 1 };
    const second = { ...first, taskId: 2 };
    await collect(e, first);
    expect((await collect(e, second)).map((m) => m.kind)).toEqual(['session', 'rate_limit']);
    expect(texts(await collect(e, { ...first, prompt: 'Continue from the handoff' }))).toEqual(['after']);
    await expect(collect(e, { ...first, prompt: RESUME_PROMPT, resumeSessionId: 'fake-session-1' })).rejects.toThrow('no script');
    expect(texts(await collect(e, { ...second, prompt: RESUME_PROMPT, resumeSessionId: 'fake-session-2' }))).toEqual(['after']);
    expect((await collect(e, second)).map((m) => m.kind)).toEqual(['session', 'rate_limit']);
  });

  it('a limit step ends the run even when the reader reads on, and takes resetsAt as given', async () => {
    const out = await collect(new FakeEngine([[{ limit: { resetsAt: 1796846400 } }, { say: 'never' }]]), params);
    expect(out.map((m) => m.kind)).toEqual(['session', 'rate_limit']);
    expect(out[1]).toMatchObject({ status: 'rejected', resetsAt: 1796846400 });
  });
  it('a limit step in a reusable script keeps the script whole for the next match', async () => {
    const e = new FakeEngine([{ match: 'LIMIT', steps: [{ limit: { resetsInS: 5 } }, { say: 'after' }] }], { now: () => 1_000_000 });
    expect((await collect(e, { ...params, prompt: 'LIMIT' })).map((m) => m.kind)).toEqual(['session', 'rate_limit']);
    expect((await collect(e, { ...params, prompt: 'LIMIT again' })).map((m) => m.kind)).toEqual(['session', 'rate_limit']);
    expect(texts(await collect(e, { ...params, prompt: RESUME_PROMPT, resumeSessionId: 'fake-session-1' }))).toEqual(['after']);
    expect(texts(await collect(e, { ...params, prompt: RESUME_PROMPT, resumeSessionId: 'fake-session-2' }))).toEqual(['after']);
  });
  it('an authError step yields an expired sign-in error and ends the run', async () => {
    const out = await collect(new FakeEngine([[{ say: 'a' }, { authError: true }, { say: 'never' }, { result: { costUsd: 0 } }]]), params);
    expect(out.map((m) => m.kind)).toEqual(['session', 'text', 'error']);
    expect(out.at(-1)).toEqual({ kind: 'error', code: 'authentication_failed', text: 'Login expired' });
  });
  it('preToolUse deny skips canUseTool and yields an error result', async () => {
    perms.preToolUse = vi.fn(async () => ({ behavior: 'deny' as const, message: 'no' }));
    const out = await collect(new FakeEngine([[{ tool: 'Bash', input: { command: 'ls' } }]]), params);
    expect(perms.canUseTool).not.toHaveBeenCalled();
    expect(out.at(-1)).toMatchObject({ kind: 'tool_result', isError: true, content: 'no' });
  });
  it('M6: preToolUse allow skips canUseTool, as the real SDK does', async () => {
    perms.preToolUse = vi.fn(async () => ({ behavior: 'allow' as const }));
    perms.canUseTool = vi.fn(async () => ({ behavior: 'deny' as const, message: 'never asked' }));
    const out = await collect(new FakeEngine([[{ tool: 'Bash', input: { command: 'ls' }, result: 'files' }]]), params);
    expect(perms.canUseTool).not.toHaveBeenCalled();
    expect(out.at(-1)).toMatchObject({ kind: 'tool_result', isError: false, content: 'files' });
  });
  it('allowed tool yields tool_use then ok result; canUseTool deny is an error', async () => {
    const out = await collect(new FakeEngine([[{ tool: 'Read', input: {} }]]), params);
    expect(out.map((m) => m.kind)).toEqual(['session', 'tool_use', 'tool_result']);
    expect(out.at(-1)).toMatchObject({ isError: false, content: 'ok' });
    perms.canUseTool = vi.fn(async () => ({ behavior: 'deny' as const, message: 'nope' }));
    const out2 = await collect(new FakeEngine([[{ tool: 'Read', input: {}, result: 'r' }]]), params);
    expect(out2.at(-1)).toMatchObject({ isError: true, content: 'nope' });
  });
  it('result step uses defaults', async () => {
    const out = await collect(new FakeEngine([[{ result: { costUsd: 0.5 } }]]), params);
    expect(out.at(-1)).toEqual({ kind: 'result', subtype: 'success', costUsd: 0.5, numTurns: 1, durationMs: 1, isError: false });
  });
  it('I2: result step accepts isError, apiErrorStatus and errorText', async () => {
    const out = await collect(new FakeEngine([[{ result: { costUsd: 0, isError: true, apiErrorStatus: 401, errorText: 'bad key' } }]]), params);
    expect(out.at(-1)).toEqual({ kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: true, apiErrorStatus: 401, errorText: 'bad key' });
  });
  it('throw step throws', async () =>
    await expect(collect(new FakeEngine([[{ throw: 'boom' }]]), params)).rejects.toThrow('boom'));
  it('abort during waitForAbort throws AbortError', async () => {
    const p = collect(new FakeEngine([[{ waitForAbort: true }]]), params);
    await new Promise((r) => setTimeout(r, 0));
    ac.abort();
    await expect(p).rejects.toThrow(AbortError);
  });
  it('waitForAbort throws immediately when already aborted', async () => {
    ac.abort();
    await expect(collect(new FakeEngine([[{ waitForAbort: true }]]), params)).rejects.toThrow(AbortError);
  });
  it('waitForAbort removes its listener', async () => {
    const spy = vi.spyOn(ac.signal, 'removeEventListener');
    const p = collect(new FakeEngine([[{ waitForAbort: true }]]), params);
    await new Promise((r) => setTimeout(r, 10));
    ac.abort();
    await expect(p).rejects.toThrow(AbortError);
    expect(spy).toHaveBeenCalledWith('abort', expect.any(Function));
  });
  it('stops yielding once aborted between steps', async () => {
    const out: EngineMessage[] = [];
    const it = new FakeEngine([[{ say: 'a' }, { say: 'b' }]]).run(params);
    await expect((async () => {
      for await (const m of it) { out.push(m); if (m.kind === 'text') ac.abort(); }
    })()).rejects.toThrow(AbortError);
    expect(texts(out)).toEqual(['a']);
  });
  it('abort while canUseTool is pending yields no tool messages', async () => {
    perms.canUseTool = vi.fn((_n, _i, o: { signal: AbortSignal }) => new Promise((resolve) => {
      o.signal.addEventListener('abort', () => resolve({ behavior: 'deny', message: 'aborted' }));
    }));
    const out: EngineMessage[] = [];
    const run = (async () => { for await (const m of new FakeEngine([[{ tool: 'Bash', input: {} }]]).run(params)) out.push(m); })();
    await new Promise((r) => setTimeout(r, 0));
    ac.abort();
    await expect(run).rejects.toThrow(AbortError);
    expect(out.map((m) => m.kind)).toEqual(['session']);
  });
  it('abort while a never-resolving canUseTool is pending still rejects', async () => {
    perms.canUseTool = vi.fn(() => new Promise<never>(() => {}));
    const p = collect(new FakeEngine([[{ tool: 'Bash', input: {} }]]), params);
    await new Promise((r) => setTimeout(r, 0));
    ac.abort();
    await expect(p).rejects.toThrow(AbortError);
  });
  it('abort during the final step does not end the run normally', async () => {
    await expect((async () => {
      for await (const m of new FakeEngine([[{ say: 'last' }]]).run(params)) if (m.kind === 'text') ac.abort();
    })()).rejects.toThrow(AbortError);
  });
  it('match picks a reusable script', async () => {
    const e = new FakeEngine([{ match: 'STOP', steps: [{ say: 's' }] }, [{ say: 'fifo' }]]);
    expect(texts(await collect(e, { ...params, prompt: 'x STOP' }))).toEqual(['s']);
    expect(texts(await collect(e, { ...params, prompt: 'STOP' }))).toEqual(['s']);
    expect(texts(await collect(e, params))).toEqual(['fifo']);
  });
  it('throws when no script is left and records calls', async () => {
    const e = new FakeEngine([]);
    await expect(collect(e, params)).rejects.toThrow('FakeEngine: no script for prompt');
    expect(e.calls).toHaveLength(1);
  });
  it('fromFile loads JSON scripts', () => expect(FakeEngine.fromFile(tmpJson)).toBeInstanceOf(FakeEngine));
  it('fromFile rejects non-array JSON', () => {
    fs.writeFileSync(tmpJson, '{}');
    expect(() => FakeEngine.fromFile(tmpJson)).toThrow(/array/);
  });
});
