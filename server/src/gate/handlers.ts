import { DENY_DEFAULT_MESSAGE } from '@agent-office/shared';
import type { Approvals } from '../approvals/approvals.js';
import type { EnginePermissions, PermissionDecision } from '../runner/engine.js';
import { classify } from './classify.js';
import type { SpikeFindings } from './findings.js';
import type { GateContext } from './types.js';

const CANT_APPROVE = "This action can't be approved safely yet, so it was blocked.";
export const TIMED_OUT_MESSAGE = 'No answer came in time, so this action was blocked.';
export const STOPPED_MESSAGE = 'This task was stopped, so this action was blocked.';
export const CHECK_FAILED_MESSAGE = "This action couldn't be checked safely, so it was blocked.";

const deny = (message: string): PermissionDecision => ({ behavior: 'deny', message });

/** Connects the gate and the approvals service to the agent engine's two permission hooks (spec §8.2, §8.3). */
export function createPermissionHandlers(a: {
  ctx: GateContext;
  approvals: Approvals;
  taskId: number;
  findings: SpikeFindings;
}): EnginePermissions {
  const { ctx, approvals, taskId, findings } = a;

  const decide = (r: { approved: boolean; note: string | null }): PermissionDecision =>
    r.approved ? { behavior: 'allow' } : deny(r.note?.trim() || DENY_DEFAULT_MESSAGE);

  return {
    async canUseTool(toolName, input, o) {
      const call = { toolName, input };
      const c = classify(call, ctx);
      if (c.decision === 'allow') return { behavior: 'allow' };
      if (c.decision === 'block') return deny(c.reason);
      // An AbortError propagates: the runner treats it as "stopped".
      return decide(await approvals.request(taskId, call, c, o.signal));
    },

    async preToolUse(toolName, input, o) {
      try {
        const call = { toolName, input };
        const c = classify(call, ctx);
        if (c.decision === 'block') return deny(c.reason);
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
