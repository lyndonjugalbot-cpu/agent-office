import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { newTurnState, translateCodex } from '../../src/providers/codex-translate.js';
import type { EngineMessage } from '../../src/runner/engine.js';

const fixture = readFileSync(join(import.meta.dirname, '../fixtures/providers/codex-events.jsonl'), 'utf8')
  .split('\n').filter(Boolean).map((l) => JSON.parse(l) as unknown);

const run = (events: unknown[], credential = 'none'): { out: EngineMessage[]; steps: number } => {
  const s = newTurnState(0);
  const out = events.flatMap((e) => translateCodex(e, s, credential, 5));
  return { out, steps: s.steps };
};

describe('translateCodex', () => {
  it('turns the recorded Codex stream into engine messages', () => {
    const { out } = run(fixture);
    expect(out.map((m) => m.kind)).toEqual([
      'session', 'text', 'tool_use', 'tool_result', 'text', 'result',
      'session', 'text', 'tool_use', 'tool_result', 'text', 'result',
      'session', 'text', 'result',
    ]);
    expect(out[0]).toEqual({ kind: 'session', sessionId: '<id>', apiKeySource: 'none' });
    expect(out.find((m) => m.kind === 'text' && m.text === 'DONE')).toBeDefined();
    const tools = out.filter((m) => m.kind === 'tool_use');
    expect(tools[1]).toMatchObject({ toolName: 'Bash', input: { command: expect.stringContaining('curl -sI https://example.com') } });
    const results = out.filter((m) => m.kind === 'tool_result');
    expect(results.map((r) => r.kind === 'tool_result' && r.isError)).toEqual([false, true]);
    for (const r of out.filter((m) => m.kind === 'result')) expect(r).toMatchObject({ subtype: 'success', costUsd: 0, isError: false });
  });

  it('passes the credential through on the session message', () => {
    expect(run(fixture.slice(0, 1), 'chatgpt-wrong_method').out).toEqual([{ kind: 'session', sessionId: '<id>', apiKeySource: 'chatgpt-wrong_method' }]);
  });

  it('a failed turn is an error result carrying its message', () => {
    const msg = "You've hit your usage limit. Try again at 3:00 PM.";
    const { out } = run([{ type: 'turn.failed', error: { message: msg } }]);
    expect(out).toEqual([{ kind: 'result', subtype: 'error_during_execution', costUsd: 0, numTurns: 1, durationMs: 5, isError: true, errorText: msg }]);
  });

  it('an error event that reads as a limit has the rate_limit code', () => {
    expect(run([{ type: 'error', message: 'Rate limit reached' }]).out).toEqual([{ kind: 'error', code: 'rate_limit', text: 'Rate limit reached' }]);
    expect(run([{ type: 'error', message: 'stream disconnected' }]).out).toEqual([{ kind: 'error', code: 'codex_error', text: 'stream disconnected' }]);
  });

  it('skips anything it does not understand', () => {
    for (const e of [42, null, 'x', { type: 'mystery' }, { type: 'item.completed' }, { type: 'item.completed', item: { type: 'reasoning', text: 'hm' } }]) {
      expect(run([e]).out).toEqual([]);
    }
  });

  it('each file change is one step: Write for added files, Edit otherwise', () => {
    const { out, steps } = run([{ type: 'item.completed', item: { id: 'f1', type: 'file_change', status: 'completed', changes: [{ path: 'a.txt', kind: 'add' }, { path: 'b.txt', kind: 'update' }] } }]);
    expect(out.map((m) => m.kind === 'tool_use' && [m.toolName, m.input.file_path])).toEqual([['Write', 'a.txt'], ['Edit', 'b.txt']]);
    expect(steps).toBe(2);
  });

  it('counts a command as a step when it starts', () => {
    const start = { type: 'item.started', item: { id: 'c1', type: 'command_execution', command: 'ls', aggregated_output: '', status: 'in_progress' } };
    expect(run([start, start]).steps).toBe(2);
  });

  it.each([
    ['completed', { type: 'turn.completed' }],
    ['failed', { type: 'turn.failed', error: { message: 'boom' } }],
  ])('a %s turn reports its steps; one that used no tools is one step', (_name, end) => {
    const start = { type: 'item.started', item: { id: 'c1', type: 'command_execution', command: 'ls', aggregated_output: '', status: 'in_progress' } };
    expect(run([start, start, start, end]).out.at(-1)).toMatchObject({ kind: 'result', numTurns: 3 });
    expect(run([end]).out.at(-1)).toMatchObject({ kind: 'result', numTurns: 1 });
  });

  it('an MCP tool call is a step, and its error a failed result', () => {
    const { out } = run([{ type: 'item.completed', item: { id: 'm1', type: 'mcp_tool_call', server: 'docs', tool: 'search', arguments: { q: 'x' }, status: 'failed', error: { message: 'boom' } } }]);
    expect(out).toEqual([
      { kind: 'tool_use', id: 'm1', toolName: 'mcp__docs__search', input: { q: 'x' } },
      { kind: 'tool_result', toolUseId: 'm1', isError: true, content: 'boom' },
    ]);
  });
});
