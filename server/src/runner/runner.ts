import { statSync } from 'node:fs';
import type { TaskEventKind } from '@agent-office/shared';
import type { Approvals } from '../approvals/approvals.js';
import { blockedRoots, type AppPaths } from '../config/paths.js';
import type { EventBus } from '../events/bus.js';
import type { SpikeFindings } from '../gate/findings.js';
import { createPermissionHandlers } from '../gate/handlers.js';
import { makeGateContext } from '../gate/types.js';
import { redactSecrets } from '../redact.js';
import type { AgentRow, ProjectRow, Store, TaskRow } from '../store/types.js';
import type { AgentEngine, RateLimitMessage } from './engine.js';
import { explainError, explainResultError, SUBSCRIPTION_ONLY_MESSAGE } from './explain-error.js';
import { buildPersonaBlock } from './persona.js';
import { summarizeToolUse } from './summarize.js';

export { buildFirstPrompt, buildPersonaBlock } from './persona.js';
export { explainError, SIGN_IN_EXPIRED_MESSAGE, SUBSCRIPTION_ONLY_MESSAGE, isSignInFailure } from './explain-error.js';
export { summarizeToolUse } from './summarize.js';

export interface RunRequest {
  task: TaskRow;
  agent: AgentRow;
  project: ProjectRow;
  departmentLabel: string;
  prompt: string;
}
/** `costUsd` is what this run cost: the change in the session's cumulative total (Ruling R42). */
export type RunOutcome = { status: 'done' | 'failed' | 'stopped' | 'budget_reached'; costUsd: number; error: string | null };

/** Below this much budget left a run cannot do anything useful, so it counts as no budget (USD). */
export const MIN_BUDGET_LEFT_USD = 0.01;

/** Whether a task has at least MIN_BUDGET_LEFT_USD left (rounded to a millionth, so float noise does not decide). */
export function hasBudgetLeft(budgetUsd: number, costUsd: number): boolean {
  return Math.round((budgetUsd - costUsd) * 1e6) / 1e6 >= MIN_BUDGET_LEFT_USD;
}

const FOLDER_NOT_FOUND = 'Project folder not found.';

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Runs one agent task through the engine and turns what the agent does into stored, broadcast events (spec §7). */
export class Runner {
  private controllers = new Map<number, AbortController>();
  private actions = new Map<number, string>();
  private readonly now: () => Date;

  constructor(
    private d: {
      engine: AgentEngine;
      store: Store;
      events: EventBus;
      approvals: Approvals;
      paths: AppPaths;
      home: string;
      findings: SpikeFindings;
      onTaskChanged: (taskId: number) => void;
      /** Each plan usage update a run reports, as the engine gave it. */
      onRateLimit?: (m: RateLimitMessage) => void;
      now?: () => Date;
    },
  ) {
    this.now = d.now ?? (() => new Date());
  }

  stop(taskId: number): void {
    this.controllers.get(taskId)?.abort();
  }

  currentAction(taskId: number): string | null {
    return this.actions.get(taskId) ?? null;
  }

  private notifyChanged(taskId: number): void {
    try {
      this.d.onTaskChanged(taskId);
    } catch (err) {
      console.error('Runner onTaskChanged failed:', err);
    }
  }

  private notifyRateLimit(m: RateLimitMessage): void {
    try {
      this.d.onRateLimit?.(m);
    } catch (err) {
      console.error('Runner onRateLimit failed:', err);
    }
  }

  private emit(taskId: number, kind: TaskEventKind, summary: string, detail?: unknown): void {
    const event = this.d.store.events.append(taskId, kind, redactSecrets(summary), redactSecrets(detail), this.now().toISOString());
    this.d.events.emit({ type: 'task.event', event });
  }

  async run(r: RunRequest): Promise<RunOutcome> {
    if (!isDir(r.project.folderPath)) return { status: 'failed', costUsd: 0, error: FOLDER_NOT_FOUND };
    const outcome = await this.runInFolder(r);
    // A folder that went away mid-run explains a failure better than whatever error it caused. A stop stays a stop
    // (the owner's Stop stays stopped, a shutdown stays interrupted).
    if (outcome.status === 'failed' && !isDir(r.project.folderPath)) {
      return { status: 'failed', costUsd: outcome.costUsd, error: FOLDER_NOT_FOUND };
    }
    return outcome;
  }

  private async runInFolder(r: RunRequest): Promise<RunOutcome> {
    const { task, agent, project } = r;
    const d = this.d;

    const remaining = task.budgetUsd - task.costUsd;
    if (!hasBudgetLeft(task.budgetUsd, task.costUsd)) return { status: 'budget_reached', costUsd: 0, error: null };
    if (this.controllers.has(task.id)) return { status: 'failed', costUsd: 0, error: 'This task is already running.' };

    const controller = new AbortController();
    this.controllers.set(task.id, controller);
    let costUsd = 0;
    let subtype: string | null = null;
    let resultError: { status?: number; text?: string } | null = null;
    let apiError: { code: string; text: string } | null = null;
    // The SDK's total is cumulative for a session, also across resumes (Ruling R42): a run costs the difference from
    // the last total seen for the task's session. A session other than the one the task had starts from 0.
    let lastSessionTotal = task.sessionCostUsd;
    let sessionId = task.sessionId;
    // Set when the run turned out not to be on the Claude subscription (spec §4.5): it was aborted by us, not stopped.
    let refused = false;
    // Set once a session on the Claude sign-in (apiKeySource 'none') has been seen (R14).
    let sourceChecked = false;
    const sdkError = (): string =>
      explainResultError({ code: apiError?.code, status: resultError?.status, text: resultError?.text ?? apiError?.text, subtype });
    try {
      const ctx = makeGateContext({
        projectFolder: project.folderPath,
        home: d.home,
        blockedRoots: blockedRoots(d.paths, d.home),
        findings: d.findings,
      });
      const permissions = createPermissionHandlers({ ctx, approvals: d.approvals, taskId: task.id, findings: d.findings });
      const stream = d.engine.run({
        prompt: r.prompt,
        cwd: project.folderPath,
        systemPromptAppend: buildPersonaBlock(agent, r.departmentLabel),
        model: agent.model,
        budgetUsd: remaining,
        resumeSessionId: task.sessionId ?? undefined,
        permissions,
        abortSignal: controller.signal,
      });
      read: for await (const m of stream) {
        // P16, R14: only the Claude sign-in may run, and the check fails closed. A session with any other credential
        // source, or none given, ends the run at once: before its first model turn, and before its session is saved.
        // So does any work (text, tools, a result) before a session said it is on the sign-in. Usage data and API
        // errors may come first: an error still explains itself (e.g. "Not logged in").
        const early = !sourceChecked && m.kind !== 'session' && m.kind !== 'rate_limit' && m.kind !== 'error';
        if (early || (m.kind === 'session' && m.apiKeySource !== 'none')) {
          refused = true;
          controller.abort();
          break read;
        }
        switch (m.kind) {
          case 'session':
            sourceChecked = true;
            if (m.sessionId !== sessionId) {
              // Saved together at once: a stop before this session's first result must not leave the old total.
              lastSessionTotal = 0;
              sessionId = m.sessionId;
              d.store.tasks.update(task.id, { sessionId: m.sessionId, sessionCostUsd: 0 });
            }
            break;
          case 'text':
            apiError = null; // the agent went on after the API error, so it no longer explains the ending
            this.emit(task.id, 'said', m.text);
            break;
          case 'tool_use': {
            apiError = null;
            const summary = redactSecrets(summarizeToolUse(m.toolName, m.input, [project.folderPath, ctx.projectRoot], d.findings.toolNames));
            this.actions.set(task.id, summary);
            this.emit(task.id, 'action', summary, { toolName: m.toolName, toolUseId: m.id });
            this.notifyChanged(task.id);
            break;
          }
          case 'error':
            apiError = { code: m.code, text: m.text };
            break;
          case 'rate_limit':
            this.notifyRateLimit(m);
            break;
          case 'tool_result':
            if (m.isError) this.emit(task.id, 'action_failed', m.content.split('\n')[0]!.slice(0, 300), { toolUseId: m.toolUseId });
            break;
          case 'result': {
            // A lower total than the last one means the SDK started a fresh session.
            const runCost = m.costUsd >= lastSessionTotal ? m.costUsd - lastSessionTotal : m.costUsd;
            lastSessionTotal = m.costUsd;
            costUsd += runCost;
            subtype = m.subtype;
            resultError = m.isError ? { status: m.apiErrorStatus, text: m.errorText } : null;
            d.store.tasks.update(task.id, { sessionCostUsd: m.costUsd });
            this.emit(task.id, 'finished', m.subtype === 'success' ? 'Finished' : `Ended: ${m.subtype}`, {
              costUsd: runCost, sessionTotalUsd: m.costUsd, numTurns: m.numTurns, durationMs: m.durationMs, subtype: m.subtype,
            });
            break;
          }
        }
      }
      // Ahead of the stop check: the refusal aborted the run itself.
      if (refused) return { status: 'failed', costUsd, error: SUBSCRIPTION_ONLY_MESSAGE };
      if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      if (subtype === 'error_max_budget_usd') return { status: 'budget_reached', costUsd, error: null };
      // Never `done` when the result is flagged as an error, whatever the subtype says. An assistant error code only
      // explains a failed run: the turn may have gone on and succeeded after it.
      if (subtype === 'success' && !resultError) return { status: 'done', costUsd, error: null };
      if (subtype === null && !apiError) return { status: 'failed', costUsd, error: 'The agent ended without a result.' };
      return { status: 'failed', costUsd, error: redactSecrets(sdkError()) };
    } catch (err) {
      // The engine may throw while it closes after the refusal; that is still the refusal, not a stop.
      if (refused) return { status: 'failed', costUsd, error: SUBSCRIPTION_ONLY_MESSAGE };
      // Stopped only when this run was stopped: an AbortError from anywhere else is a failure.
      if (controller.signal.aborted) return { status: 'stopped', costUsd, error: null }; // approvals are cancelled in finally
      // The SDK may throw after an error result ("returned an error result: …"): the collected error explains it better.
      if (resultError || apiError) return { status: 'failed', costUsd, error: redactSecrets(sdkError()) };
      return { status: 'failed', costUsd, error: redactSecrets(explainError(err)) || 'The agent stopped with an unexpected error.' };
    } finally {
      controller.abort();
      d.approvals.cancelForTask(task.id);
      if (this.controllers.get(task.id) === controller) {
        this.controllers.delete(task.id);
        this.actions.delete(task.id);
      }
    }
  }
}
