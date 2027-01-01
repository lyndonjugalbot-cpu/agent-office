import { describe, expect, it } from 'vitest';
import type { ThreadOptions } from '@openai/codex-sdk';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CODEX_SANDBOX_CONFIG, CodexEngine as Engine, codexThreadOptions, ignoreProjectSettings, type CodexClient } from '../../src/providers/codex-engine.js';
import type { EngineMessage, EngineRunParams } from '../../src/runner/engine.js';

const never = { canUseTool: async () => { throw new Error('not consulted'); }, preToolUse: async () => { throw new Error('not consulted'); } };

const params = (over: Partial<EngineRunParams> = {}): EngineRunParams => ({
  prompt: 'Make notes.txt', cwd: '/work/project', systemPromptAppend: 'You are Ada, a Senior Developer.', model: 'default',
  stepLimit: 60, permissions: never, abortSignal: new AbortController().signal, ...over,
});

type Call = { kind: 'start' | 'resume'; id?: string; options: ThreadOptions; input?: string; signal?: AbortSignal };

/** Replays `events` for each turn; an event `'hang'` waits until the turn's signal aborts. */
function fakeClient(events: unknown[]): { client: CodexClient; calls: Call[] } {
  const calls: Call[] = [];
  const thread = (call: Call) => ({
    async runStreamed(input: string, o: { signal?: AbortSignal }) {
      call.input = input;
      call.signal = o.signal;
      async function* gen() {
        for (const e of events) {
          if (e === 'hang') await new Promise<void>((resolve) => o.signal?.addEventListener('abort', () => resolve()));
          else yield e;
        }
      }
      return { events: gen() };
    },
  });
  return {
    calls,
    client: {
      startThread: (options) => { const c: Call = { kind: 'start', options }; calls.push(c); return thread(c); },
      resumeThread: (id, options) => { const c: Call = { kind: 'resume', id, options }; calls.push(c); return thread(c); },
    },
  };
}

/** The engine, with the owner's own Codex tools never looked at unless a test says how. */
const CodexEngine = class extends Engine {
  constructor(d: Partial<ConstructorParameters<typeof Engine>[0]> & Pick<ConstructorParameters<typeof Engine>[0], 'client' | 'credential'>) {
    super({ toolsOff: async () => { throw new Error('not consulted'); }, ...d });
  }
};

const collect = async (it: AsyncIterable<EngineMessage>): Promise<EngineMessage[]> => {
  const out: EngineMessage[] = [];
  for await (const m of it) out.push(m);
  return out;
};

const started = { type: 'thread.started', thread_id: 'th_1' };
const cmd = (id: string) => ({ type: 'item.started', item: { id, type: 'command_execution', command: 'ls', aggregated_output: '', status: 'in_progress' } });

describe('CODEX_SANDBOX_CONFIG', () => {
  it('excludes the temp folders and pins the writable folders to none, whatever the owner\'s Codex config says', () => {
    expect(CODEX_SANDBOX_CONFIG).toEqual({ sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true, writable_roots: [] } });
  });
});

describe('ignoreProjectSettings', () => {
  it('trusts neither the folder nor any folder above it, so no Codex settings in them are loaded', () => {
    const off = (f: string) => `${JSON.stringify(f)} = {trust_level = "untrusted"}`;
    expect(ignoreProjectSettings('/work/my "x"')).toBe(`projects={${off('/work/my "x"')}, ${off('/work')}, ${off('/')}}`);
  });
  it('names the real folder too when the path goes through a link', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'ao-codex-')));
    mkdirSync(join(base, 'real'));
    symlinkSync(join(base, 'real'), join(base, 'link'));
    const settings = ignoreProjectSettings(join(base, 'link'));
    for (const f of ['link', 'real']) expect(settings).toContain(`${JSON.stringify(join(base, f))} = {trust_level = "untrusted"}`);
  });
});

describe('codexThreadOptions', () => {
  it('fences every run into the project folder with no network and no approvals', () => {
    expect(codexThreadOptions('/work/project', 'default')).toEqual({
      sandboxMode: 'workspace-write', networkAccessEnabled: false, approvalPolicy: 'never', skipGitRepoCheck: true,
      webSearchMode: 'disabled', workingDirectory: '/work/project',
    });
  });
  it('gives a read-only run a read-only sandbox (CEO spec §4)', () => {
    expect(codexThreadOptions('/w', 'default', true)).toMatchObject({ sandboxMode: 'read-only', networkAccessEnabled: false, approvalPolicy: 'never' });
    expect(codexThreadOptions('/w', 'default', false).sandboxMode).toBe('workspace-write');
  });
  it('starts a read-only run with the read-only sandbox', async () => {
    const f = fakeClient([started, { type: 'turn.completed' }]);
    await collect(new CodexEngine({ client: () => f.client, credential: () => 'none' }).run(params({ readOnly: true })));
    expect(f.calls[0]).toMatchObject({ options: { sandboxMode: 'read-only' } });
  });
  it("an offline run also starts without the tools the owner added to Codex (file triggers spec §8.1)", async () => {
    const f = fakeClient([started, { type: 'turn.completed' }]);
    const given: unknown[] = [];
    const engine = new CodexEngine({
      client: (settings) => { given.push(settings); return f.client; }, credential: () => 'none', toolsOff: async (cwd, settings) => [...settings, `off in ${cwd}`],
    });
    await collect(engine.run(params({ offline: true })));
    await collect(engine.run(params({ offline: true, resumeSessionId: 'th_1' })));
    await collect(engine.run(params()));
    const always = ignoreProjectSettings('/work/project');
    expect(given).toEqual([[always, 'off in /work/project'], [always, 'off in /work/project'], [always]]);
    expect(f.calls[0]).toMatchObject({ options: { networkAccessEnabled: false, webSearchMode: 'disabled', sandboxMode: 'workspace-write' } });
  });
  it("an offline run doesn't start when those tools can't be turned off", async () => {
    const f = fakeClient([started, { type: 'turn.completed' }]);
    const engine = new CodexEngine({ client: () => f.client, credential: () => 'none', toolsOff: async () => { throw new Error('no'); } });
    await expect(collect(engine.run(params({ offline: true })))).rejects.toThrow('no');
    expect(f.calls).toHaveLength(0);
  });
  it('an offline run stopped while they are being turned off never starts', async () => {
    const f = fakeClient([started, { type: 'turn.completed' }]);
    const stop = new AbortController();
    const engine = new CodexEngine({ client: () => f.client, credential: () => 'none', toolsOff: async () => { stop.abort(); return []; } });
    expect(await collect(engine.run(params({ offline: true, abortSignal: stop.signal })))).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });
  it('names the model only when one was chosen', () => {
    expect(codexThreadOptions('/w', 'gpt-x').model).toBe('gpt-x');
    expect('model' in codexThreadOptions('/w', 'default')).toBe(false);
  });
});

describe('CodexEngine', () => {
  it('starts a new thread with the persona ahead of the prompt', async () => {
    const f = fakeClient([started, { type: 'turn.completed' }]);
    const out = await collect(new CodexEngine({ client: () => f.client, credential: () => 'none' }).run(params()));
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toMatchObject({ kind: 'start', options: codexThreadOptions('/work/project', 'default') });
    expect(f.calls[0]!.input).toBe('You are Ada, a Senior Developer.\n\nMake notes.txt');
    expect(out.map((m) => m.kind)).toEqual(['session', 'result']);
  });

  it('resumes the task\'s thread with the bare prompt', async () => {
    const f = fakeClient([started, { type: 'turn.completed' }]);
    await collect(new CodexEngine({ client: () => f.client, credential: () => 'none' }).run(params({ resumeSessionId: 'th_1', prompt: 'Carry on' })));
    expect(f.calls[0]).toMatchObject({ kind: 'resume', id: 'th_1' });
    expect(f.calls[0]!.input).toBe('Carry on');
  });

  it('off the ChatGPT plan it says so and never calls Codex', async () => {
    let made = 0;
    const engine = new CodexEngine({ client: () => { made += 1; return fakeClient([]).client; }, credential: () => 'chatgpt-wrong_method' });
    expect(await collect(engine.run(params()))).toEqual([{ kind: 'session', sessionId: '', apiKeySource: 'chatgpt-wrong_method' }]);
    expect(made).toBe(0);
  });

  it('stops at the step cap with a max-turns result', async () => {
    const f = fakeClient([started, cmd('a'), cmd('b'), cmd('c'), 'hang']);
    const out = await collect(new CodexEngine({ client: () => f.client, credential: () => 'none' }).run(params({ stepLimit: 2 })));
    expect(out.map((m) => m.kind)).toEqual(['session', 'tool_use', 'tool_use', 'result']);
    expect(out.at(-1)).toMatchObject({ kind: 'result', subtype: 'error_max_turns', costUsd: 0, numTurns: 2, isError: false });
    expect(f.calls[0]!.signal?.aborted).toBe(true);
  });

  it('a stop ends the run even while Codex is silent', async () => {
    const f = fakeClient([started, 'hang']);
    const stop = new AbortController();
    const running = collect(new CodexEngine({ client: () => f.client, credential: () => 'none' }).run(params({ abortSignal: stop.signal })));
    await new Promise((r) => setTimeout(r, 20));
    stop.abort();
    const out = await running;
    expect(out.map((m) => m.kind)).toEqual(['session']);
    expect(f.calls[0]!.signal?.aborted).toBe(true);
  });
});
