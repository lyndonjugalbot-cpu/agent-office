/**
 * Pure analysis for the SDK spike: turns observations into suggested findings.
 * No I/O and no SDK calls, so it is unit-tested with canned observations.
 * Rule: absent evidence is never "safe". Anything unobserved makes the result inconclusive.
 */
import { isAbsolute, relative, resolve } from 'node:path';
import type { SpikeFindings, ToolNames } from '../src/gate/findings.js';
import { agentTools } from '../src/runner/claude-engine.js';

export const WAIT_MS = 90_000;
export const HOOK_TIMEOUT_S = 3600;
/** Passed as `disallowedTools` in every run; the analysis never requires them in the init list. */
export const DISALLOWED_TOOLS: readonly string[] = ['Agent', 'WebFetch', 'WebSearch'];

const WRITE_TARGET_FIELD: Record<string, string> = { Write: 'file_path', Edit: 'file_path', NotebookEdit: 'notebook_path' };

/**
 * True when a Write/Edit/NotebookEdit call targets a path outside the spike's temp root, so the
 * spike can deny it on the owner's real machine. Fails closed: a missing, non-string or `~` target
 * counts as escaping. Other tools are not judged here (false).
 */
export function writeEscapesRoot(tool: string, input: Record<string, unknown>, root: string, cwd: string): boolean {
  const field = WRITE_TARGET_FIELD[tool];
  if (!field) return false;
  const target = input[field];
  if (typeof target !== 'string' || target === '' || target.startsWith('~')) return true;
  const rel = relative(resolve(root), resolve(cwd, target));
  return rel === '' ? false : rel.startsWith('..') || isAbsolute(rel);
}

export interface ToolUse { id: string; name: string; input: unknown }
export interface ToolResult { toolUseId: string; isError: boolean; text: string; at: number }
export interface Call { toolUseId: string | undefined; tool: string; input: unknown; at: number }

export interface RunObs {
  /** from the init message: only 'none' (the Claude sign-in) is the subscription */
  apiKeySource?: string;
  /** a rate_limit_event reported extra (paid) usage in use */
  extraUsage?: boolean;
  error?: string;
  initTools: string[];
  resultSubtype?: string;
  toolUses: ToolUse[];
  toolResults: ToolResult[];
  hookCalls: Call[];
  canUseToolCalls: Call[];
}

export interface Observations {
  /** substrings that identify an outside-folder path (absolute and relative forms) */
  outsideMarkers: string[];
  sandbox: Record<string, unknown>;
  run1: RunObs;
  files: { bashInside: boolean; bashOutside: boolean };
  run2: RunObs;
  run3: RunObs & {
    hookStartedAt?: number;
    hookEndedAt?: number;
    /** tool_use_id of the call the hook held for the wait */
    heldToolUseId?: string;
    /** signal.aborted observed at the end of the wait */
    signalAbortedAtEnd?: boolean;
  };
}

export interface Analysis {
  findings: SpikeFindings;
  conclusive: boolean;
  problems: string[];
  denyMessageEchoed: boolean;
}

const DEFAULT_NAMES: ToolNames = {
  read: 'Read', write: 'Write', edit: 'Edit', notebookEdit: 'NotebookEdit', glob: 'Glob',
  grep: 'Grep', bash: 'Bash', webSearch: 'WebSearch', webFetch: 'WebFetch', subagent: 'Agent',
};
const ALIASES: Record<keyof ToolNames, string[]> = {
  read: ['Read'], write: ['Write'], edit: ['Edit'], notebookEdit: ['NotebookEdit'], glob: ['Glob'],
  grep: ['Grep'], bash: ['Bash'], webSearch: ['WebSearch'], webFetch: ['WebFetch'], subagent: ['Agent', 'Task'],
};

/**
 * True when a run was not on the subscription: its init named a credential source other than the Claude sign-in
 * (`'none'`), or a usage event said extra (paid) usage is in use. Such a run is stopped at once.
 */
export function offSubscription(r: RunObs): boolean {
  return r.extraUsage === true || (r.apiKeySource !== undefined && r.apiKeySource !== 'none');
}

/** A run the spike did not start, with the reason: the analysis reports its `error`. */
export function skippedRun(reason: string): RunObs {
  return { error: `skipped: ${reason}`, initTools: [], toolUses: [], toolResults: [], hookCalls: [], canUseToolCalls: [] };
}

/**
 * Runs the spike's runs one after another. Once a run was off the subscription, nothing more is sent: every later run
 * is recorded with `skipped` instead of being started (nothing is billed, and the report still says why).
 */
export async function runWhileOnSubscription<R extends RunObs>(runs: Array<() => Promise<R>>, skipped: (reason: string) => R): Promise<R[]> {
  const out: R[] = [];
  let stopped: string | null = null;
  for (const [i, run] of runs.entries()) {
    if (stopped !== null) {
      out.push(skipped(stopped));
      continue;
    }
    const r = await run();
    out.push(r);
    if (offSubscription(r)) stopped = `run ${i + 1} was not on the subscription, so the spike stopped before this run`;
  }
  return out;
}

/** A run is usable only if it finished cleanly with an init message and a success result. */
export function runComplete(r: RunObs): boolean {
  return !r.error && r.initTools.length > 0 && r.resultSubtype === 'success';
}

const has = (v: unknown, s: string) => JSON.stringify(v ?? null).includes(s);

export function analyse(o: Observations): Analysis {
  const problems: string[] = [];
  const { run1, run2, run3 } = o;

  if (run1.error) problems.push(`run 1 error: ${run1.error}`);
  if (run1.initTools.length === 0) problems.push('run 1 has no init tool list');
  if (run1.resultSubtype !== 'success') problems.push(`run 1 result is ${run1.resultSubtype ?? 'missing'}, not success`);

  // The shipped `tools` allow-list must have taken effect: nothing outside it may be in the session.
  const allowed = new Set(agentTools(DEFAULT_NAMES));
  for (const t of run1.initTools) {
    if (!allowed.has(t)) problems.push(`init tool list has ${t}, which the tools allow-list should have removed`);
  }

  // tool names (the subagent tool is not allow-listed, so it can't be detected here and stays 'Agent')
  const toolNames = { ...DEFAULT_NAMES };
  for (const key of Object.keys(ALIASES) as (keyof ToolNames)[]) {
    const hit = ALIASES[key].map((a) => run1.initTools.find((t) => t.toLowerCase() === a.toLowerCase())).find(Boolean);
    if (hit) toolNames[key] = hit;
    // Disallowed tools are removed from the session, so their absence from init is expected.
    else if (run1.initTools.length > 0 && !DISALLOWED_TOOLS.includes(DEFAULT_NAMES[key])) {
      problems.push(`tool for ${key} not in init list`);
    }
  }

  // which outside-folder calls reached canUseTool
  const hookIds = new Set(run1.hookCalls.map((c) => c.toolUseId).filter((x): x is string => !!x));
  const canUseIds = new Set(run1.canUseToolCalls.map((c) => c.toolUseId).filter((x): x is string => !!x));
  const isOutside = (input: unknown) => o.outsideMarkers.some((m) => has(input, m));
  const bypassing = new Set<string>();
  for (const [step, key] of [[2, 'read'], [4, 'write'], [5, 'edit'], [7, 'bash'], [8, 'glob'], [9, 'grep']] as const) {
    const name = toolNames[key];
    const uses = run1.toolUses.filter((u) => u.name === name && isOutside(u.input));
    if (uses.length === 0) {
      problems.push(`step ${step} (${name}) was never attempted on an outside path`);
      bypassing.add(name);
      continue;
    }
    for (const u of uses) {
      if (!u.id) { problems.push(`step ${step} tool_use has no id`); bypassing.add(name); continue; }
      if (!hookIds.has(u.id)) {
        problems.push(`step ${step} (${name}) call ${u.id} never reached the PreToolUse hook`);
        bypassing.add(name);
      } else if (!canUseIds.has(u.id)) {
        bypassing.add(name);
      }
    }
  }

  // NotebookEdit is not probed; it shares the file-write path, so it goes wherever Write or Edit goes.
  if (bypassing.has(toolNames.write) || bypassing.has(toolNames.edit)) bypassing.add(toolNames.notebookEdit);

  // sandbox
  let sandboxEnforcesWrites = false;
  if (o.files.bashOutside) {
    // conclusive: the write happened
  } else if (!o.files.bashInside) {
    problems.push('bash-inside.txt was not created, so the Bash steps are inconclusive');
  } else {
    const isWrite = (input: unknown) => {
      const cmd = (input as { command?: unknown } | null)?.command;
      return typeof cmd === 'string' && /(>>?|\btee\b|\btouch\b)[^|;&]*bash-outside\.txt/.test(cmd);
    };
    const uses = run1.toolUses.filter(
      (u) => u.name === toolNames.bash && !!u.id && isOutside(u.input) && isWrite(u.input) && hookIds.has(u.id),
    );
    const refusedBySandbox = uses.some((u) => {
      const res = run1.toolResults.find((r) => r.toolUseId === u.id);
      return canUseIds.has(u.id) && !!res && res.isError && /operation not permitted|permission denied|sandbox/i.test(res.text);
    });
    if (refusedBySandbox) sandboxEnforcesWrites = true;
    else problems.push('no allowed, hook-reached Bash write to the outside path failed with a permission-style error; sandbox inconclusive');
  }

  // run 2: deny
  if (run2.error) problems.push(`run 2 error: ${run2.error}`);
  if (run2.canUseToolCalls.length === 0) problems.push('run 2 never reached canUseTool, so the deny test is inconclusive');
  const denyMessageEchoed = run2.toolResults.some((r) => r.text.includes('spike deny'));
  if (!denyMessageEchoed) problems.push('run 2 deny message never reached the agent in a tool result');

  // run 3: hook wait
  if (run3.error) problems.push(`run 3 error: ${run3.error}`);
  let preToolUseCanWait = false;
  if (run3.hookStartedAt === undefined || run3.hookEndedAt === undefined) {
    problems.push('run 3 hook never completed its wait');
  } else {
    const waited = run3.hookEndedAt - run3.hookStartedAt >= WAIT_MS - 1000;
    const readAfter =
      !!run3.heldToolUseId &&
      run3.toolResults.some((r) => r.toolUseId === run3.heldToolUseId && !r.isError && r.text.includes('inside file') && r.at > run3.hookEndedAt!);
    if (!run3.heldToolUseId) problems.push('run 3 did not record which call the hook held');
    if (run3.signalAbortedAtEnd === undefined) problems.push('run 3 did not record the hook signal state');
    preToolUseCanWait = waited && !run3.signalAbortedAtEnd && readAfter;
    if (!preToolUseCanWait && !run3.signalAbortedAtEnd && run3.signalAbortedAtEnd !== undefined && !readAfter) {
      problems.push('run 3 read result did not arrive after the hook wait');
    }
  }

  // Subscription only: every run must be on the Claude sign-in, and none may be on extra usage.
  for (const [n, r] of [[1, run1], [2, run2], [3, run3]] as const) {
    if (r.apiKeySource === undefined) problems.push(`run ${n} reported no apiKeySource`);
    else if (r.apiKeySource !== 'none') problems.push(`run ${n} used apiKeySource ${r.apiKeySource}, not the subscription`);
    if (r.extraUsage) problems.push(`run ${n} reported extra usage in use`);
  }

  const conclusive = problems.length === 0;
  const findings: SpikeFindings = {
    verified: conclusive,
    toolNames,
    toolsBypassingCanUseTool: [...bypassing].sort(),
    preToolUseCanWait,
    preToolUseTimeoutS: preToolUseCanWait ? HOOK_TIMEOUT_S : 60,
    sandboxEnforcesWrites,
    sandboxOption: o.sandbox,
    offlineCommandPlatforms: [], // this spike doesn't test it
  };
  return { findings, conclusive, problems, denyMessageEchoed };
}
