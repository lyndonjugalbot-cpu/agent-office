import { statSync } from 'node:fs';
import { DEFAULT_MODELS, PROVIDER_LABELS, REVIEW_NEEDS_CLAUDE, RUN_STEP_LIMIT, isCeo, type Provider, type TaskEventKind } from '@agent-office/shared';
import type { Approvals } from '../approvals/approvals.js';
import { isLimitText, limitResetAt, otherResetAt } from '../claude/limits.js';
import { blockedRoots, type AppPaths } from '../config/paths.js';
import type { EventBus } from '../events/bus.js';
import type { SpikeFindings } from '../gate/findings.js';
import { createPermissionHandlers } from '../gate/handlers.js';
import { isOffline } from '../gate/offline.js';
import { makeGateContext } from '../gate/types.js';
import { redactSecrets } from '../redact.js';
import { isReview } from '../reviews/run-pull.js';
import type { AgentRow, ProjectRow, Store, TaskRow } from '../store/types.js';
import type { AgentEngine, RateLimitMessage } from './engine.js';
import { LIMIT_RE } from '../providers/codex-translate.js';
import { asProvider } from '../team/team.js';
import { explainError, explainResultError, subscriptionOnlyMessage } from './explain-error.js';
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
/**
 * `costUsd` is what this run cost: the change in the session's cumulative total (Ruling R42). `resetsAt` comes with
 * `waiting_for_plan`: when the Claude plan's limit the run reached resets (spec §6.2). `overage` is set with it when
 * the limit was paid extra usage starting (spec §4.6): then every other run must stop too (R21).
 */
export type RunOutcome = {
  status: 'done' | 'failed' | 'stopped' | 'limit_reached' | 'waiting_for_plan';
  costUsd: number;
  error: string | null;
  resetsAt?: Date;
  overage?: true;
};

const FOLDER_NOT_FOUND = 'Project folder not found.';

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** A thrown value's own message, as the SDK gave it. */
const messageOf = (err: unknown): string | undefined =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : undefined;

/** Runs one agent task through the engine and turns what the agent does into stored, broadcast events (spec §7). */
export class Runner {
  private controllers = new Map<number, AbortController>();
  private actions = new Map<number, string>();
  private readonly now: () => Date;

  constructor(
    private d: {
      /** One engine for every provider (tests), or `engineFor`. */
      engine?: AgentEngine;
      /** The engine that runs an agent of this provider. */
      engineFor?: (p: Provider) => AgentEngine;
      store: Store;
      events: EventBus;
      approvals: Approvals;
      paths: AppPaths;
      home: string;
      findings: SpikeFindings;
      onTaskChanged: (taskId: number) => void;
      /** Each plan usage update a run reports, as the engine gave it. */
      onRateLimit?: (m: RateLimitMessage) => void;
      /** Whether the provider's sign-in is known good: only then does a `rate_limit` error mean the plan's limit. */
      signedIn?: (p: Provider) => boolean;
      now?: () => Date;
    },
  ) {
    this.now = d.now ?? (() => new Date());
  }

  private engineFor(p: Provider): AgentEngine {
    const e = this.d.engineFor?.(p) ?? this.d.engine;
    if (!e) throw new Error(`No engine for ${PROVIDER_LABELS[p]} agents.`);
    return e;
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

    // A task that fell back runs on another provider, with that provider's default model (spec §6).
    const provider = asProvider(task.runProvider ?? agent.provider);
    const model = provider === asProvider(agent.provider) ? agent.model : DEFAULT_MODELS[provider];
    const claude = provider === 'claude';
    // Another provider's read-only mode still runs commands that can read the whole disk (GitHub trigger spec §9).
    const review = isReview(d.store, task);
    if (review && !claude) return { status: 'failed', costUsd: 0, error: REVIEW_NEEDS_CLAUDE };
    // A session is only ever resumed on the provider that made it (Review Focus 1). NULL is Claude's.
    const resumable = task.sessionId !== null && (task.sessionProvider ?? 'claude') === provider;
    if (this.controllers.has(task.id)) return { status: 'failed', costUsd: 0, error: 'This task is already running.' };
    // The app may restart a task by itself again and again (a plan's reset, another provider), so the limit counts the
    // task's steps since the owner last started it. With none left nothing runs: 0 could mean "no limit" to an engine.
    const stepLimit = RUN_STEP_LIMIT - task.stepsUsed;
    if (stepLimit <= 0) {
      this.emit(task.id, 'finished', 'Ended: error_max_turns', { costUsd: 0, subtype: 'error_max_turns' });
      return { status: 'limit_reached', costUsd: 0, error: null };
    }
    let steps = 0;

    const controller = new AbortController();
    this.controllers.set(task.id, controller);
    let costUsd = 0;
    let subtype: string | null = null;
    let resultError: { status?: number; text?: string } | null = null;
    let apiError: { code: string; text: string } | null = null;
    // The SDK's total is cumulative for a session, also across resumes (Ruling R42): a run costs the difference from
    // the last total seen for the task's session. A session other than the one the task had starts from 0.
    let lastSessionTotal = resumable ? task.sessionCostUsd : 0;
    let sessionId = resumable ? task.sessionId : null;
    // Set when the run turned out not to be on the Claude subscription (spec §4.5): it was aborted by us, not stopped.
    let refused = false;
    // Set once a session on the Claude sign-in (apiKeySource 'none') has been seen (R14).
    let sourceChecked = false;
    // Set when the run reached the Claude plan's limit (spec §6.2): it was aborted by us, and the task waits until then.
    let limitAt: Date | null = null;
    // Set with it when that limit was paid extra usage starting (spec §4.6, R21).
    let overage = false;
    // Claude's errors are explained in Claude's words; another provider's keep their own, never a Claude sign-in message.
    const sdkError = (): string => claude
      ? explainResultError({ code: apiError?.code, status: resultError?.status, text: resultError?.text ?? apiError?.text, subtype })
      : `${PROVIDER_LABELS[provider]}: ${resultError?.text ?? apiError?.text ?? subtype ?? 'ended with an error.'}`;
    const isLimit = (text: string): boolean => (claude ? isLimitText(text, apiError?.code) : LIMIT_RE.test(text));
    // Another provider names its reset in its own words ("try again at 3:00 PM", "in 2 hours").
    const resetFrom = (text: string): Date => (!claude && otherResetAt(text, this.now())) || limitResetAt({ text }, this.now());
    const waiting = (resetsAt: Date): RunOutcome => ({
      status: 'waiting_for_plan', costUsd, error: null, resetsAt, ...(overage ? { overage: true as const } : {}),
    });
    // A run that ends on one of Claude Code's limit messages waits instead of failing (P16: decided only at the end).
    // The run's error code counts too: a generic "usage limit" is a limit with a rate_limit code (R16).
    const failed = (text: string | undefined, error: string): RunOutcome =>
      text !== undefined && isLimit(text)
        ? waiting(resetFrom(text))
        : { status: 'failed', costUsd, error: redactSecrets(error) };
    try {
      const ctx = makeGateContext({
        projectFolder: project.folderPath,
        home: d.home,
        blockedRoots: blockedRoots(d.paths, d.home),
        findings: d.findings,
        ...(claude ? { claudeConfigDir: d.paths.claudeConfigDir, sessionId: () => sessionId } : {}),
      });
      // The CEO only reads, whichever provider it runs on (CEO spec §4), and so does a review.
      const readOnly = isCeo(agent) || review;
      // Read from the run at every start, so a continued, answered or moved task stays as its run began (file triggers spec §8.1).
      const offline = isOffline(d.store, task);
      const permissions = createPermissionHandlers({ ctx, approvals: d.approvals, taskId: task.id, findings: d.findings, readOnly, offline });
      const stream = this.engineFor(provider).run({
        taskId: task.id,
        prompt: r.prompt,
        cwd: project.folderPath,
        systemPromptAppend: buildPersonaBlock(agent, r.departmentLabel, review),
        model,
        stepLimit,
        resumeSessionId: resumable ? task.sessionId! : undefined,
        permissions,
        abortSignal: controller.signal,
        ...(readOnly ? { readOnly } : {}),
        ...(offline ? { offline } : {}),
      });
      read: for await (const m of stream) {
        // P16, R14: only the Claude sign-in may run, and the check fails closed. A session with any other credential
        // source, or none given, ends the run at once: before its first model turn, and before its session is saved.
        // So does any work (text, tools, a result) before a session said it is on the sign-in. Usage data and error
        // reports may come first: an API error, or a result flagged as an error or after one, explains itself (e.g.
        // "Not logged in"). An error report carries no model output, so accepting it accepts nothing (M3).
        const errorReport = m.kind === 'error' || (m.kind === 'result' && (m.isError || apiError !== null));
        const early = !sourceChecked && m.kind !== 'session' && m.kind !== 'rate_limit' && !errorReport;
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
              d.store.tasks.update(task.id, { sessionId: m.sessionId, sessionCostUsd: 0, sessionProvider: provider });
            }
            break;
          case 'text':
            apiError = null; // the agent went on after the API error, so it no longer explains the ending
            this.emit(task.id, 'said', m.text);
            break;
          case 'tool_use': {
            apiError = null;
            steps += 1;
            d.store.tasks.update(task.id, { stepsUsed: task.stepsUsed + steps });
            const summary = redactSecrets(summarizeToolUse(m.toolName, m.input, [project.folderPath, ctx.projectRoot], d.findings.toolNames));
            this.actions.set(task.id, summary);
            // Nothing is asked for another provider's actions: its sandbox is the fence, and the log says so (spec §7).
            this.emit(task.id, 'action', summary, { toolName: m.toolName, toolUseId: m.id, ...(claude ? {} : { sandboxed: true }) });
            this.notifyChanged(task.id);
            break;
          }
          case 'error':
            apiError = { code: m.code, text: m.text };
            // P16: with a good sign-in, an assistant rate_limit error is the plan's limit, and the run stops at once.
            if (m.code === 'rate_limit' && (d.signedIn?.(provider) ?? true)) {
              limitAt = resetFrom(m.text);
              controller.abort();
              break read;
            }
            break;
          case 'rate_limit':
            if (claude) this.notifyRateLimit(m); // the usage pill is Claude's plan
            // P16, spec §4.6: the plan's limit was reached, or extra usage (paid) has started. Stop at once and wait.
            if (m.status === 'rejected' || m.overage) {
              overage = m.overage;
              limitAt = limitResetAt({ resetsAt: m.resetsAt }, this.now());
              controller.abort();
              break read;
            }
            break;
          case 'tool_result':
            if (m.isError) this.emit(task.id, 'action_failed', m.content.split('\n')[0]!.slice(0, 300), { toolUseId: m.toolUseId });
            break;
          case 'result': {
            subtype = m.subtype;
            resultError = m.isError ? { status: m.apiErrorStatus, text: m.errorText } : null;
            // M3: an error report before any session counts for nothing: no cost, no session total, no event.
            if (!sourceChecked) break;
            // A lower total than the last one means the SDK started a fresh session.
            const runCost = m.costUsd >= lastSessionTotal ? m.costUsd - lastSessionTotal : m.costUsd;
            lastSessionTotal = m.costUsd;
            costUsd += runCost;
            d.store.tasks.update(task.id, { sessionCostUsd: m.costUsd });
            // At its limit Claude also counts the turn it did not take (4 at a limit of 3).
            const numTurns = m.subtype === 'error_max_turns' ? Math.min(m.numTurns, stepLimit) : m.numTurns;
            this.emit(task.id, 'finished', m.subtype === 'success' ? 'Finished' : `Ended: ${m.subtype}`, {
              costUsd: runCost, sessionTotalUsd: m.costUsd, numTurns, durationMs: m.durationMs, subtype: m.subtype,
              ...(claude ? {} : { provider }),
            });
            break;
          }
        }
      }
      // Ahead of the stop check: the refusal and the limit aborted the run themselves.
      if (refused) return { status: 'failed', costUsd, error: subscriptionOnlyMessage(provider) };
      if (limitAt) return waiting(limitAt);
      if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      // A result before any session was taken only as an error report (M3): never done, the SDK's error explains it.
      if (!sourceChecked && subtype !== null) return failed(resultError?.text ?? apiError?.text, sdkError());
      // The task is out of steps: the owner's Continue or reply gives it RUN_STEP_LIMIT more (no-budgets spec §3).
      if (subtype === 'error_max_turns') return { status: 'limit_reached', costUsd, error: null };
      // Never `done` when the result is flagged as an error, whatever the subtype says. An assistant error code only
      // explains a failed run: the turn may have gone on and succeeded after it.
      if (subtype === 'success' && !resultError) return { status: 'done', costUsd, error: null };
      if (subtype === null && !apiError) return { status: 'failed', costUsd, error: 'The agent ended without a result.' };
      return failed(resultError?.text ?? apiError?.text, sdkError());
    } catch (err) {
      // The engine may throw while it closes after the refusal or the limit; that is still the refusal or the limit.
      if (refused) return { status: 'failed', costUsd, error: subscriptionOnlyMessage(provider) };
      if (limitAt) return waiting(limitAt);
      // Stopped only when this run was stopped: an AbortError from anywhere else is a failure.
      if (controller.signal.aborted) return { status: 'stopped', costUsd, error: null }; // approvals are cancelled in finally
      // The SDK may throw while it closes after the result that said the run reached its step limit: that is still the
      // limit, never a failure (a failed run reads "Retry", and an automation may resume one by itself).
      if (sourceChecked && subtype === 'error_max_turns') return { status: 'limit_reached', costUsd, error: null };
      // The SDK may throw after an error result ("returned an error result: …"): the collected error explains it better.
      if (resultError || apiError) return failed(resultError?.text ?? apiError?.text ?? messageOf(err), sdkError());
      const thrown = claude ? explainError(err) : messageOf(err) && `${PROVIDER_LABELS[provider]}: ${messageOf(err)}`;
      return failed(messageOf(err), thrown || 'The agent stopped with an unexpected error.');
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
