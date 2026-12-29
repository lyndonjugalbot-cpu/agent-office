import { isCeo, JOB_STEPS_MAX, JOBS_RECENT, type HiredAgent, type Job, type JobStep, type Task } from '@agent-office/shared';
import { parseBudget } from '../budget';

/** One step as the step editor holds it: the budget as typed. */
export interface StepDraft { agentId: number | null; instructions: string; budget: string; checkAfter: boolean }

/** The job waits for the owner: a question, a plan, an unreadable plan, a hold or a stopped step (CEO spec §9.3). */
export function jobNeedsOwner(j: Job): boolean {
  return j.status === 'question' || j.status === 'proposed' || j.status === 'plan_failed' || j.status === 'held' || j.status === 'stopped';
}

/** The hold's sentence (CEO spec §6.3), or null without one. A hold before a step names the step after the current one. */
export function holdText(j: Job): string | null {
  const at = (j.currentStep ?? -1) + 1;
  const next = (j.currentStep ?? -1) + 2;
  switch (j.hold) {
    case null: return null;
    case 'blocked': return `Stopped at step ${at}: the agent couldn't go on`;
    case 'check': return `Step ${at} is ready for you to check`;
    case 'agent_gone': return `Stopped before step ${next}: its agent left the team`;
    case 'folder_missing': return `Stopped before step ${next}: the project folder wasn't found`;
    case 'could_not_start': return `Step ${next} couldn't start`;
  }
}

/** What the job is doing, in a few words. */
export function statusText(j: Job): string {
  const at = (j.currentStep ?? 0) + 1;
  switch (j.status) {
    case 'planning': return 'The CEO is planning';
    case 'question': return 'The CEO has a question';
    case 'proposed': return 'A plan is ready for you';
    case 'plan_failed': return "The CEO's plan couldn't be read";
    case 'queued': return 'Waiting for the job before it';
    case 'running': return `Step ${at} of ${j.steps.length}`;
    case 'held': return holdText(j) ?? 'Waiting for you';
    case 'stopped': return j.phase === 'approved' ? `Step ${at} stopped` : 'The CEO stopped';
    case 'done': return 'Done';
    case 'ended': return 'Ended';
  }
}

/** The text on one line, cut at a word to at most `max` characters with an ellipsis. */
export function firstWords(text: string, max: number): string {
  const flat = text.trim().replace(/\s+/g, ' ');
  if (flat.length <= max) return flat;
  // One character more, so a word that ends exactly at `max` is kept.
  const cut = flat.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : cut.slice(0, max)).replace(/[\s,.;:–-]+$/, '')}…`;
}

/** "Step 2 of 3" and the job's first words for a task on a job step; null for any other task. */
export function stepLabel(task: Pick<Task, 'jobId' | 'jobStep'>, jobs: Job[]): { step: string; job: string | null } | null {
  if (task.jobId == null || task.jobStep == null) return null;
  const j = jobs.find((x) => x.id === task.jobId);
  if (!j) return null;
  return { step: `Step ${task.jobStep + 1} of ${j.steps.length}`, job: j.text === null ? null : firstWords(j.text, 32) };
}

/** Steps as the editor holds them. */
export function planDraft(steps: ReadonlyArray<Pick<JobStep, 'agentId' | 'instructions' | 'budgetUsd' | 'checkAfter'>>): StepDraft[] {
  return steps.map((s) => ({ agentId: s.agentId, instructions: s.instructions, budget: String(s.budgetUsd), checkAfter: s.checkAfter }));
}

/** The agents a step can name: present, and never the CEO. */
export function stepAgents(team: HiredAgent[]): HiredAgent[] {
  return team.filter((a) => a.firedAt === null && !isCeo(a));
}

/**
 * The steps to send, or null while one is incomplete. An agent with no cost gets the default budget (its run is held to
 * its step cap instead), and the last step never asks to check.
 */
export function stepsBody(drafts: StepDraft[], team: HiredAgent[], defaultBudgetUsd: number): JobStep[] | null {
  if (drafts.length === 0 || drafts.length > JOB_STEPS_MAX) return null;
  const agents = stepAgents(team);
  const out: JobStep[] = [];
  for (const [i, d] of drafts.entries()) {
    const agent = agents.find((a) => a.id === d.agentId);
    const instructions = d.instructions.trim();
    const budgetUsd = agent?.provider === 'claude' ? parseBudget(d.budget) : defaultBudgetUsd;
    if (!agent || !instructions || budgetUsd === null) return null;
    out.push({ agentId: agent.id, instructions, budgetUsd, checkAfter: i < drafts.length - 1 && d.checkAfter });
  }
  return out;
}

/**
 * Where "Show older jobs" pages from: the oldest job loaded so far, or else the oldest finished job in the state, which
 * holds the newest finished ones (an old open job there says nothing about what came after it). Null: nothing older.
 */
export function olderCursor(older: Job[], live: Job[]): number | null {
  if (older.length > 0) return Math.min(...older.map((j) => j.id));
  const finished = live.filter((j) => j.automationRunId === null && (j.status === 'done' || j.status === 'ended'));
  return finished.length >= JOBS_RECENT ? Math.min(...finished.map((j) => j.id)) : null;
}
