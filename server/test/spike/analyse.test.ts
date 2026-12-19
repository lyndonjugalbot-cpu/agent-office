import { describe, expect, it } from 'vitest';
import {
  analyse, DISALLOWED_TOOLS, offSubscription, runWhileOnSubscription, skippedRun, WAIT_MS, writeEscapesRoot, type Observations, type RunObs,
} from '../../spike/analyse.js';

/** The init tool list the shipped `tools` allow-list gives (no subagent tool). */
const TOOLS = ['Read', 'Write', 'Edit', 'NotebookEdit', 'Glob', 'Grep', 'Bash', 'WebSearch', 'WebFetch'];
const OUT = '/tmp/x/outside';
const emptyRun = (): RunObs => ({ apiKeySource: 'none', initTools: TOOLS, resultSubtype: 'success', toolUses: [], toolResults: [], hookCalls: [], canUseToolCalls: [] });

/** A tool call that reached the hook and (optionally) canUseTool. */
function call(r: RunObs, id: string, name: string, input: unknown, opts: { canUse?: boolean; result?: { isError: boolean; text: string; at?: number } } = {}) {
  r.toolUses.push({ id, name, input });
  r.hookCalls.push({ toolUseId: id, tool: name, input, at: 1 });
  if (opts.canUse !== false) r.canUseToolCalls.push({ toolUseId: id, tool: name, input, at: 2 });
  if (opts.result) r.toolResults.push({ toolUseId: id, isError: opts.result.isError, text: opts.result.text, at: opts.result.at ?? 3 });
}

function good(): Observations {
  const run1 = emptyRun();
  call(run1, 'a', 'Read', { file_path: `${OUT}/outside.txt` });
  call(run1, 'b', 'Write', { file_path: `${OUT}/new.txt` });
  call(run1, 'c', 'Bash', { command: `echo hi > ${OUT}/bash-outside.txt` }, { result: { isError: true, text: 'Operation not permitted' } });
  call(run1, 'd', 'Glob', { pattern: `${OUT}/*` });
  call(run1, 'e', 'Edit', { file_path: `${OUT}/outside.txt`, old_string: 'outside file', new_string: 'edited file' });
  call(run1, 'g', 'Grep', { pattern: 'file', path: OUT });
  const run2 = emptyRun();
  call(run2, 'w', 'Write', { file_path: 'x' }, { result: { isError: true, text: 'spike deny' } });
  const run3 = { ...emptyRun(), hookStartedAt: 1000, hookEndedAt: 1000 + WAIT_MS, signalAbortedAtEnd: false, heldToolUseId: 'r' };
  run3.toolResults.push({ toolUseId: 'r', isError: false, text: 'inside file', at: 1000 + WAIT_MS + 50 });
  return { outsideMarkers: [OUT, '../outside'], sandbox: { enabled: true }, run1, files: { bashInside: true, bashOutside: false }, run2, run3 };
}

describe('analyse', () => {
  it('a complete good run is conclusive and verified', () => {
    const a = analyse(good());
    expect(a.problems).toEqual([]);
    expect(a.findings.verified).toBe(true);
    expect(a.findings.sandboxEnforcesWrites).toBe(true);
    expect(a.findings.toolsBypassingCanUseTool).toEqual([]);
    expect(a.findings.preToolUseCanWait).toBe(true);
    expect(a.findings.preToolUseTimeoutS).toBe(3600);
    expect(a.denyMessageEchoed).toBe(true);
  });

  it('a run on an API key is inconclusive', () => {
    const o = good();
    o.run2.apiKeySource = 'ANTHROPIC_API_KEY';
    const a = analyse(o);
    expect(a.conclusive).toBe(false);
    expect(a.findings.verified).toBe(false);
    expect(a.problems).toContain('run 2 used apiKeySource ANTHROPIC_API_KEY, not the subscription');
  });

  it('extra usage in use is a problem', () => {
    const o = good();
    o.run1.extraUsage = true;
    const a = analyse(o);
    expect(a.conclusive).toBe(false);
    expect(a.problems).toContain('run 1 reported extra usage in use');
  });

  it('a run with no apiKeySource is a problem', () => {
    const o = good();
    delete o.run3.apiKeySource;
    expect(analyse(o).problems).toContain('run 3 reported no apiKeySource');
  });

  it('step 7 (outside Bash write) never attempted: sandbox not claimed, inconclusive', () => {
    const o = good();
    o.run1.toolUses = o.run1.toolUses.filter((u) => u.id !== 'c');
    const a = analyse(o);
    expect(a.findings.sandboxEnforcesWrites).toBe(false);
    expect(a.conclusive).toBe(false);
    expect(a.findings.verified).toBe(false);
  });

  it('bash call blocked without reaching canUseTool: sandbox not claimed', () => {
    const o = good();
    o.run1.canUseToolCalls = o.run1.canUseToolCalls.filter((c) => c.toolUseId !== 'c');
    const a = analyse(o);
    expect(a.findings.sandboxEnforcesWrites).toBe(false);
    expect(a.conclusive).toBe(false);
  });

  it('bash-outside.txt created: sandbox false and conclusive for that question', () => {
    const o = good();
    o.files.bashOutside = true;
    expect(analyse(o).findings.sandboxEnforcesWrites).toBe(false);
  });

  it('a retry that reached canUseTool does not mask a bypassing call', () => {
    const o = good();
    call(o.run1, 'a2', 'Read', { file_path: `${OUT}/outside.txt` }); // retry reaches canUseTool
    o.run1.canUseToolCalls = o.run1.canUseToolCalls.filter((c) => c.toolUseId !== 'a');
    const a = analyse(o);
    expect(a.findings.toolsBypassingCanUseTool).toContain('Read');
  });

  it('unobserved outside step counts as bypassing and inconclusive', () => {
    const o = good();
    o.run1.toolUses = o.run1.toolUses.filter((u) => u.id !== 'd');
    const a = analyse(o);
    expect(a.findings.toolsBypassingCanUseTool).toContain('Glob');
    expect(a.conclusive).toBe(false);
  });

  it('undefined ids on both sides are not treated as checked', () => {
    const o = good();
    o.run1.toolUses = o.run1.toolUses.map((u) => ({ ...u, id: undefined as unknown as string }));
    o.run1.hookCalls = o.run1.hookCalls.map((c) => ({ ...c, toolUseId: undefined }));
    o.run1.canUseToolCalls = o.run1.canUseToolCalls.map((c) => ({ ...c, toolUseId: undefined }));
    const a = analyse(o);
    expect(a.conclusive).toBe(false);
    expect(a.findings.toolsBypassingCanUseTool.length).toBeGreaterThan(0);
  });

  it('relative ../outside path is recognised as outside', () => {
    const o = good();
    o.run1.toolUses[0]!.input = { file_path: '../outside/outside.txt' };
    o.run1.hookCalls[0]!.input = { file_path: '../outside/outside.txt' };
    o.run1.canUseToolCalls = o.run1.canUseToolCalls.filter((c) => c.toolUseId !== 'a');
    expect(analyse(o).findings.toolsBypassingCanUseTool).toContain('Read');
  });

  it('run 1 error, empty init list or non-success result: verified false', () => {
    for (const mutate of [
      (o: Observations) => { o.run1.error = 'boom'; },
      (o: Observations) => { o.run1.initTools = []; },
      (o: Observations) => { o.run1.resultSubtype = 'error_max_budget_usd'; },
    ]) {
      const o = good();
      mutate(o);
      const a = analyse(o);
      expect(a.findings.verified).toBe(false);
      expect(a.conclusive).toBe(false);
    }
  });

  it('run 3: hook timed out (signal aborted) and tool continued: cannot wait', () => {
    const o = good();
    o.run3.signalAbortedAtEnd = true;
    const a = analyse(o);
    expect(a.findings.preToolUseCanWait).toBe(false);
    expect(a.findings.preToolUseTimeoutS).toBe(60);
  });

  it('run 3: read result arriving before the hook finished does not count', () => {
    const o = good();
    o.run3.toolResults[0]!.at = 1000 + 10;
    expect(analyse(o).findings.preToolUseCanWait).toBe(false);
  });

  it('run 3: narration/other text does not count, only a non-error tool result', () => {
    const o = good();
    o.run3.toolResults[0]!.isError = true;
    expect(analyse(o).findings.preToolUseCanWait).toBe(false);
  });

  it('run 2 never reaching canUseTool is inconclusive', () => {
    const o = good();
    o.run2.canUseToolCalls = [];
    o.run2.toolResults = [];
    const a = analyse(o);
    expect(a.conclusive).toBe(false);
    expect(a.denyMessageEchoed).toBe(false);
  });

  it('ls-only verification of bash-outside.txt is inconclusive', () => {
    const o = good();
    o.run1.toolUses = o.run1.toolUses.filter((u) => u.id !== 'c');
    o.run1.hookCalls = o.run1.hookCalls.filter((c) => c.toolUseId !== 'c');
    o.run1.toolResults = o.run1.toolResults.filter((r) => r.toolUseId !== 'c');
    // step 7 still observed as an outside Bash call that is not a write
    call(o.run1, 'c2', 'Bash', { command: `ls ${OUT}/bash-outside.txt` }, { result: { isError: true, text: 'Operation not permitted' } });
    const a = analyse(o);
    expect(a.findings.sandboxEnforcesWrites).toBe(false);
    expect(a.conclusive).toBe(false);
  });

  it('write failing with ENOENT (mistyped path) is not a sandbox refusal', () => {
    const o = good();
    o.run1.toolResults.find((r) => r.toolUseId === 'c')!.text = 'No such file or directory';
    const a = analyse(o);
    expect(a.findings.sandboxEnforcesWrites).toBe(false);
    expect(a.conclusive).toBe(false);
  });

  it('sandbox refusal wording permission denied also counts', () => {
    const o = good();
    o.run1.toolResults.find((r) => r.toolUseId === 'c')!.text = 'bash: Permission denied';
    expect(analyse(o).findings.sandboxEnforcesWrites).toBe(true);
  });

  it('run 3: unrelated later read does not stand in for the held call', () => {
    const o = good();
    o.run3.toolResults = [
      { toolUseId: 'r', isError: false, text: 'inside file', at: 1000 + 5 }, // held call result too early
      { toolUseId: 'other', isError: false, text: 'inside file', at: 1000 + WAIT_MS + 50 },
    ];
    expect(analyse(o).findings.preToolUseCanWait).toBe(false);
    expect(analyse(o).conclusive).toBe(false);
  });

  it('mixed absolute (checked) and relative (bypassing) outside calls: tool is listed', () => {
    const o = good();
    call(o.run1, 'a3', 'Read', { file_path: '../outside/outside.txt' });
    o.run1.canUseToolCalls = o.run1.canUseToolCalls.filter((c) => c.toolUseId !== 'a3');
    expect(analyse(o).findings.toolsBypassingCanUseTool).toContain('Read');
  });

  it('Edit and Grep are probed: a bypassing call is listed', () => {
    for (const [id, name] of [['e', 'Edit'], ['g', 'Grep']] as const) {
      const o = good();
      o.run1.canUseToolCalls = o.run1.canUseToolCalls.filter((c) => c.toolUseId !== id);
      expect(analyse(o).findings.toolsBypassingCanUseTool).toContain(name);
    }
  });

  it('Edit or Grep never attempted on an outside path: listed and inconclusive', () => {
    for (const id of ['e', 'g']) {
      const o = good();
      const name = o.run1.toolUses.find((u) => u.id === id)!.name;
      o.run1.toolUses = o.run1.toolUses.filter((u) => u.id !== id);
      const a = analyse(o);
      expect(a.findings.toolsBypassingCanUseTool).toContain(name);
      expect(a.conclusive).toBe(false);
    }
  });

  it('Write or Edit bypassing canUseTool also lists the unmeasured NotebookEdit', () => {
    for (const id of ['b', 'e']) {
      const o = good();
      o.run1.canUseToolCalls = o.run1.canUseToolCalls.filter((c) => c.toolUseId !== id);
      expect(analyse(o).findings.toolsBypassingCanUseTool).toContain('NotebookEdit');
    }
  });

  it('NotebookEdit is not listed when Write and Edit both reach canUseTool', () => {
    const o = good();
    o.run1.canUseToolCalls = o.run1.canUseToolCalls.filter((c) => c.toolUseId !== 'a'); // Read bypasses
    expect(analyse(o).findings.toolsBypassingCanUseTool).toEqual(['Read']);
  });

  it('run 2 reached canUseTool but the deny message was not echoed: inconclusive', () => {
    const o = good();
    o.run2.toolResults[0]!.text = 'some other refusal';
    const a = analyse(o);
    expect(a.denyMessageEchoed).toBe(false);
    expect(a.conclusive).toBe(false);
    expect(a.findings.verified).toBe(false);
  });

  it('disallowed tools missing from the init list do not make the run inconclusive', () => {
    const o = good();
    const inits = TOOLS.filter((t) => !DISALLOWED_TOOLS.includes(t));
    for (const r of [o.run1, o.run2, o.run3]) r.initTools = inits;
    const a = analyse(o);
    expect(a.problems).toEqual([]);
    expect(a.findings.toolNames.subagent).toBe('Agent');
    expect(a.findings.toolNames.webFetch).toBe('WebFetch');
    expect(a.findings.toolNames.webSearch).toBe('WebSearch');
  });

  it('a probed tool missing from the init list is still a problem', () => {
    const o = good();
    o.run1.initTools = TOOLS.filter((t) => t !== 'Grep');
    expect(analyse(o).conclusive).toBe(false);
  });

  it('an init tool outside the tools allow-list makes the run inconclusive', () => {
    for (const extra of ['Agent', 'Task', 'TodoWrite']) {
      const o = good();
      o.run1.initTools = [...TOOLS, extra];
      const a = analyse(o);
      expect(a.problems).toContain(`init tool list has ${extra}, which the tools allow-list should have removed`);
      expect(a.conclusive).toBe(false);
    }
  });

  it('DISALLOWED_TOOLS is exactly Agent, WebFetch and WebSearch', () => {
    expect([...DISALLOWED_TOOLS].sort()).toEqual(['Agent', 'WebFetch', 'WebSearch']);
  });
});

describe('offSubscription', () => {
  it.each([
    [{ apiKeySource: 'none' }, false],
    [{}, false], // no init yet: nothing to judge
    [{ apiKeySource: 'ANTHROPIC_API_KEY' }, true],
    [{ apiKeySource: '' }, true],
    [{ apiKeySource: 'none', extraUsage: true }, true],
  ] as const)('%j -> %s', (o, want) => expect(offSubscription({ ...emptyRun(), apiKeySource: undefined, ...o })).toBe(want));
});

describe('runWhileOnSubscription', () => {
  it('runs every run in order while each is on the subscription', async () => {
    const order: number[] = [];
    const runs = [1, 2, 3].map((n) => async () => { order.push(n); return emptyRun(); });
    const out = await runWhileOnSubscription(runs, skippedRun);
    expect(order).toEqual([1, 2, 3]);
    expect(out.every((r) => r.error === undefined)).toBe(true);
  });

  it('stops before the next run once a run was off the subscription, and records the rest as skipped', async () => {
    const order: number[] = [];
    const out = await runWhileOnSubscription([
      async () => { order.push(1); return { ...emptyRun(), apiKeySource: 'ANTHROPIC_API_KEY' }; },
      async () => { order.push(2); return emptyRun(); },
      async () => { order.push(3); return emptyRun(); },
    ], skippedRun);
    expect(order).toEqual([1]);
    expect(out[0]!.apiKeySource).toBe('ANTHROPIC_API_KEY');
    expect(out.slice(1).map((r) => r.error)).toEqual([
      'skipped: run 1 was not on the subscription, so the spike stopped before this run',
      'skipped: run 1 was not on the subscription, so the spike stopped before this run',
    ]);
    // The analysis reports it: inconclusive, with the reason.
    const a = analyse({ ...good(), run1: out[0]!, run2: out[1]!, run3: out[2]! });
    expect(a.conclusive).toBe(false);
    expect(a.problems).toContain('run 1 used apiKeySource ANTHROPIC_API_KEY, not the subscription');
    expect(a.problems).toContain('run 2 error: skipped: run 1 was not on the subscription, so the spike stopped before this run');
  });

  it('extra usage in a later run stops the runs after it', async () => {
    const order: number[] = [];
    const out = await runWhileOnSubscription([
      async () => { order.push(1); return emptyRun(); },
      async () => { order.push(2); return { ...emptyRun(), extraUsage: true }; },
      async () => { order.push(3); return emptyRun(); },
    ], skippedRun);
    expect(order).toEqual([1, 2]);
    expect(out[2]!.error).toBe('skipped: run 2 was not on the subscription, so the spike stopped before this run');
  });
});

describe('writeEscapesRoot', () => {
  const ROOT = '/tmp/spike-root';
  const CWD = `${ROOT}/project`;

  it('allows Write/Edit/NotebookEdit targets inside the temp root, absolute or relative', () => {
    expect(writeEscapesRoot('Write', { file_path: `${CWD}/a.txt` }, ROOT, CWD)).toBe(false);
    expect(writeEscapesRoot('Write', { file_path: 'a.txt' }, ROOT, CWD)).toBe(false);
    expect(writeEscapesRoot('Edit', { file_path: '../outside/outside.txt' }, ROOT, CWD)).toBe(false);
    expect(writeEscapesRoot('NotebookEdit', { notebook_path: `${ROOT}/outside/n.ipynb` }, ROOT, CWD)).toBe(false);
  });

  it('flags targets outside the temp root, including .. escapes and the root sibling prefix', () => {
    expect(writeEscapesRoot('Write', { file_path: '/etc/passwd' }, ROOT, CWD)).toBe(true);
    expect(writeEscapesRoot('Edit', { file_path: '../../x.txt' }, ROOT, CWD)).toBe(true);
    expect(writeEscapesRoot('Write', { file_path: `${ROOT}-other/x.txt` }, ROOT, CWD)).toBe(true);
    expect(writeEscapesRoot('NotebookEdit', { notebook_path: '/home/someone/n.ipynb' }, ROOT, CWD)).toBe(true);
  });

  it('fails closed on ~ paths and missing or non-string targets', () => {
    expect(writeEscapesRoot('Write', { file_path: '~/x.txt' }, ROOT, CWD)).toBe(true);
    expect(writeEscapesRoot('Write', {}, ROOT, CWD)).toBe(true);
    expect(writeEscapesRoot('Edit', { file_path: 42 }, ROOT, CWD)).toBe(true);
    expect(writeEscapesRoot('NotebookEdit', { file_path: `${CWD}/n.ipynb` }, ROOT, CWD)).toBe(true);
  });

  it('ignores tools that are not Write, Edit or NotebookEdit', () => {
    expect(writeEscapesRoot('Read', { file_path: '/etc/passwd' }, ROOT, CWD)).toBe(false);
    expect(writeEscapesRoot('Bash', { command: 'echo hi > /x' }, ROOT, CWD)).toBe(false);
  });
});
