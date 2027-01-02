import { DENY_DEFAULT_MESSAGE } from '@agent-office/shared';
import type { Approvals } from '../approvals/approvals.js';
import type { EnginePermissions, PermissionDecision } from '../runner/engine.js';
import { classify } from './classify.js';
import type { SpikeFindings } from './findings.js';
import { offlineFileRefusal, OFFLINE_MESSAGE, offlineTools } from './offline.js';
import type { GateContext } from './types.js';

const CANT_APPROVE = "This action can't be approved safely yet, so it was blocked.";
export const TIMED_OUT_MESSAGE = 'No answer came in time, so this action was blocked.';
export const STOPPED_MESSAGE = 'This task was stopped, so this action was blocked.';
export const CHECK_FAILED_MESSAGE = "This action couldn't be checked safely, so it was blocked.";
export const READ_ONLY_MESSAGE = 'You can only read inside the project folder, so this action was blocked.';

const deny = (message: string): PermissionDecision => ({ behavior: 'deny', message });

/** Below this the hook and the approval wait cannot keep their safety margins before the matcher timeout. */
export const MIN_PRE_TOOL_USE_TIMEOUT_S = 10;
export const PRE_TOOL_USE_TIMEOUT_MESSAGE =
  `The recorded PreToolUse hook timeout (preToolUseTimeoutS) must be at least ${MIN_PRE_TOOL_USE_TIMEOUT_S} seconds.`;

/** Throws when the findings' hook timeout is under the floor (or not a number). */
export function assertPreToolUseTimeout(findings: Pick<SpikeFindings, 'preToolUseTimeoutS'>): void {
  if (!(findings.preToolUseTimeoutS >= MIN_PRE_TOOL_USE_TIMEOUT_S)) throw new Error(PRE_TOOL_USE_TIMEOUT_MESSAGE);
}

/** Connects the gate and the approvals service to the agent engine's two permission hooks (spec §8.2, §8.3). */
export function createPermissionHandlers(a: {
  ctx: GateContext;
  approvals: Approvals;
  taskId: number;
  findings: SpikeFindings;
  /**
   * A read-only run has the three reading tools and no other, and never asks the owner: whatever would be asked is
   * refused (the CEO, CEO spec §4; a review, GitHub trigger spec §9).
   */
  readOnly?: boolean;
  /** A run with no internet access: what it was not given is refused, and the owner is not asked (file triggers spec §8.1). */
  offline?: boolean;
  /** The kind of computer; only tests name another one. */
  platform?: string;
}): EnginePermissions {
  const { ctx, approvals, taskId, findings, readOnly, offline, platform } = a;
  assertPreToolUseTimeout(findings);

  const decide = (r: { approved: boolean; note: string | null }): PermissionDecision =>
    r.approved ? { behavior: 'allow' } : deny(r.note?.trim() || DENY_DEFAULT_MESSAGE);

  const reading = [findings.toolNames.read, findings.toolNames.glob, findings.toolNames.grep];
  const refusedReadOnly = (toolName: string): string | null => (readOnly && !reading.includes(toolName) ? READ_ONLY_MESSAGE : null);

  // First of all, so a request for network access is refused whatever its name is, and no path is looked at before.
  const refusedOffline = (toolName: string, input: Record<string, unknown>): string | null => {
    if (!offline) return null;
    return offlineTools(findings, platform).includes(toolName) ? offlineFileRefusal({ toolName, input }, ctx, findings, platform) : OFFLINE_MESSAGE;
  };

  return {
    async canUseTool(toolName, input, o) {
      const refused = refusedReadOnly(toolName) ?? refusedOffline(toolName, input);
      if (refused) return deny(refused);
      const call = { toolName, input };
      const c = classify(call, ctx);
      if (c.decision === 'allow') return { behavior: 'allow' };
      if (c.decision === 'block') return deny(c.reason);
      if (readOnly) return deny(READ_ONLY_MESSAGE);
      // An AbortError propagates: the runner treats it as "stopped".
      return decide(await approvals.request(taskId, call, c, o.signal));
    },

    async preToolUse(toolName, input, o) {
      try {
        const refused = refusedReadOnly(toolName) ?? refusedOffline(toolName, input);
        if (refused) return deny(refused);
        const call = { toolName, input };
        const c = classify(call, ctx);
        if (c.decision === 'block') return deny(c.reason);
        if (c.decision === 'ask' && readOnly) return deny(READ_ONLY_MESSAGE);
        if (c.decision !== 'ask' || !findings.toolsBypassingCanUseTool.includes(toolName)) return null;
        if (!findings.preToolUseCanWait) return deny(CANT_APPROVE);
        if (o.signal.aborted) return deny(STOPPED_MESSAGE);

        // Answer on our own before the hook's timeout would kill the wait.
        const own = new AbortController();
        const relay = () => own.abort();
        if (o.signal.aborted) own.abort();
        else o.signal.addEventListener('abort', relay, { once: true });
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          own.abort();
        }, Math.max(1, findings.preToolUseTimeoutS - 5) * 1000);
        try {
          return decide(await approvals.request(taskId, call, c, own.signal));
        } catch (e) {
          return deny(timedOut ? TIMED_OUT_MESSAGE : e instanceof Error && e.name === 'AbortError' ? STOPPED_MESSAGE : CHECK_FAILED_MESSAGE);
        } finally {
          clearTimeout(timer);
          o.signal.removeEventListener('abort', relay);
        }
      } catch {
        return deny(CHECK_FAILED_MESSAGE);
      }
    },
  };
}
