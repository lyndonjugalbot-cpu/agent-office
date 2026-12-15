import fs from 'node:fs';
import { AbortError } from '../errors.js';
import type { AgentEngine, EngineMessage, EngineRunParams, RateLimitMessage } from './engine.js';

/** A usage event as a script gives it: like the SDK's `rate_limit_info`, plus `resetsInS`, seconds from when the step runs (P8). */
export interface FakeRateLimit {
  status: RateLimitMessage['status'];
  rateLimitType?: string;
  utilization?: number;
  resetsAt?: number;
  resetsInS?: number;
  isUsingOverage?: boolean;
  overageInUse?: boolean;
}

export type FakeStep =
  | { say: string }
  | { tool: string; input: Record<string, unknown>; result?: string }
  | { result: { subtype?: string; costUsd: number; isError?: boolean; apiErrorStatus?: number; errorText?: string } }
  | { waitForAbort: true }
  | { throw: string }
  /** Where the run's credential came from, sent with the session message. Without this step it is `'none'`. */
  | { init: { apiKeySource: string } }
  | { rateLimit: FakeRateLimit }
  /**
   * The plan's limit: a rejected `five_hour` usage event, and the run ends. The steps after it are kept for the next run
   * that resumes this session (P8), whatever its prompt.
   */
  | { limit: { resetsAt?: number; resetsInS?: number } }
  /** The SDK's expired sign-in: an `authentication_failed` error, and the run ends. */
  | { authError: true };
export interface FakeScript {
  match?: string;
  steps: FakeStep[];
}

// Rejects with AbortError when the signal aborts (immediately if already aborted); always removes its listener.
function abortable<T>(signal: AbortSignal, work?: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) return reject(new AbortError('aborted'));
    const onAbort = () => reject(new AbortError('aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    const done = () => signal.removeEventListener('abort', onAbort);
    if (work) work.then((v) => { done(); resolve(v); }, (e) => { done(); reject(e); });
    // For the pure wait, listener cleanup happens when the abort fires.
    if (!work) signal.addEventListener('abort', done, { once: true });
  });
}

/** A step's reset time in epoch seconds: its `resetsAt`, else `resetsInS` after `nowMs`, else none. */
function resetsAtOf(r: { resetsAt?: number; resetsInS?: number }, nowMs: number): number | null {
  if (r.resetsAt !== undefined) return r.resetsAt;
  return r.resetsInS !== undefined ? Math.ceil(nowMs / 1000 + r.resetsInS) : null;
}

/** One task in one folder: its folder and the first line of its task (a handoff repeats both). */
function taskKey(p: EngineRunParams): string {
  return `task:${p.cwd}\n${/Task:\n([^\n]*)/.exec(p.prompt)?.[1] ?? p.prompt}`;
}

export class FakeEngine implements AgentEngine {
  calls: EngineRunParams[] = [];
  private readonly matched: FakeScript[] = [];
  private readonly queue: FakeStep[][] = [];
  private readonly now: () => number;
  private sessions = 0;
  private toolIds = 0;
  /** The steps left after a `limit` step, by session id: the next run that resumes that session takes them. */
  private readonly afterLimit = new Map<string, FakeStep[]>();

  /** `o.now` is the clock in ms that `resetsInS` counts from (default `Date.now`). */
  constructor(scripts: Array<FakeStep[] | FakeScript>, o: { now?: () => number } = {}) {
    this.now = o.now ?? Date.now;
    for (const s of scripts) {
      if (Array.isArray(s)) this.queue.push(s);
      else if (s.match !== undefined) this.matched.push(s);
      else this.queue.push(s.steps);
    }
  }

  static fromFile(path: string): FakeEngine {
    const data: unknown = JSON.parse(fs.readFileSync(path, 'utf8'));
    if (!Array.isArray(data)) throw new Error(`FakeEngine.fromFile: ${path} must contain a JSON array of scripts`);
    return new FakeEngine(data as FakeScript[]);
  }

  private pick(prompt: string): FakeStep[] {
    const hit = this.matched.find((s) => s.match !== undefined && prompt.includes(s.match));
    if (hit) return hit.steps;
    const next = this.queue.shift();
    if (!next) throw new Error('FakeEngine: no script for prompt');
    return next;
  }

  /**
   * The steps a resumed session left at its limit (used once); else, for a fresh session in a folder whose run stopped
   * at a limit, those same steps (a task handed to another provider goes on, it doesn't hit the limit again); else the
   * script for the prompt.
   */
  private stepsFor(p: EngineRunParams): FakeStep[] {
    const key = p.resumeSessionId !== undefined && this.afterLimit.has(p.resumeSessionId) ? p.resumeSessionId : taskKey(p);
    const kept = this.afterLimit.get(key);
    if (kept === undefined) return this.pick(p.prompt);
    this.afterLimit.delete(key);
    this.afterLimit.delete(taskKey(p));
    return kept;
  }

  async *run(p: EngineRunParams): AsyncIterable<EngineMessage> {
    this.calls.push(p);
    const steps = this.stepsFor(p);
    const signal = p.abortSignal;
    // Like the SDK's init message, the session message says where the credential came from. A script that does not
    // say runs on the subscription; a malformed init step gives no 'none', so the run is refused.
    const init = steps.find((s): s is Extract<FakeStep, { init: unknown }> => 'init' in s);
    const apiKeySource = init ? init.init.apiKeySource : 'none';
    const sessionId = p.resumeSessionId ?? `fake-session-${++this.sessions}`;
    yield { kind: 'session', sessionId, apiKeySource };
    for (const [i, step] of steps.entries()) {
      if (signal.aborted) throw new AbortError('aborted');
      if ('say' in step) {
        yield { kind: 'text', text: step.say };
      } else if ('tool' in step) {
        const o = { signal };
        let decision = await abortable(signal, p.permissions.preToolUse(step.tool, step.input, o));
        if (signal.aborted) throw new AbortError('aborted');
        // Like the SDK: a hook's deny or allow decides; only no decision (null) goes on to canUseTool.
        if (decision === null) {
          decision = await abortable(signal, p.permissions.canUseTool(step.tool, step.input, o));
          if (signal.aborted) throw new AbortError('aborted');
        }
        const id = `fake-tool-${++this.toolIds}`;
        yield { kind: 'tool_use', id, toolName: step.tool, input: step.input };
        yield decision.behavior === 'deny'
          ? { kind: 'tool_result', toolUseId: id, isError: true, content: decision.message }
          : { kind: 'tool_result', toolUseId: id, isError: false, content: step.result ?? 'ok' };
      } else if ('waitForAbort' in step) {
        await abortable<never>(signal);
      } else if ('throw' in step) {
        throw new Error(step.throw);
      } else if ('init' in step) {
        // Sent with the session message above.
      } else if ('rateLimit' in step) {
        const r = step.rateLimit;
        yield {
          kind: 'rate_limit', status: r.status, rateLimitType: r.rateLimitType ?? null, utilization: r.utilization ?? null,
          resetsAt: resetsAtOf(r, this.now()), overage: r.isUsingOverage === true || r.overageInUse === true,
        };
      } else if ('limit' in step) {
        // Kept before the yield (R4): the runner leaves its loop at this message, which closes the generator there.
        this.afterLimit.set(sessionId, steps.slice(i + 1));
        this.afterLimit.set(taskKey(p), steps.slice(i + 1));
        yield {
          kind: 'rate_limit', status: 'rejected', rateLimitType: 'five_hour', utilization: null,
          resetsAt: resetsAtOf(step.limit, this.now()), overage: false,
        };
        return; // the run ends at the limit
      } else if ('authError' in step) {
        yield { kind: 'error', code: 'authentication_failed', text: 'Login expired' };
        break; // the SDK ends the run here: no later step runs
      } else {
        const { subtype = 'success', costUsd, isError = false, apiErrorStatus, errorText } = step.result;
        yield {
          kind: 'result', subtype, costUsd, numTurns: 1, durationMs: 1, isError,
          ...(apiErrorStatus !== undefined ? { apiErrorStatus } : {}), ...(errorText !== undefined ? { errorText } : {}),
        };
      }
    }
    if (signal.aborted) throw new AbortError('aborted');
  }
}
