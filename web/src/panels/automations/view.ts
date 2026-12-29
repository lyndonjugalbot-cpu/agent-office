import {
  AUTOMATION_NAME_MAX, REPLYABLE_STATUSES, runsPerDay, Schedule,
  type Automation, type AutomationRun, type CreateAutomationBody, type EditAutomationBody, type JobStatus, type SkipReason,
} from '@agent-office/shared';
import { parseBudget, usageText } from '../budget';
import { planDraft, type StepDraft } from '../ceo/view';
import { statusLabel } from '../status';

/** What the form holds while the owner fills it in. */
export interface AutomationDraft {
  name: string;
  agentId: number | null;
  projectId: number | null;
  instructions: string;
  schedule: Schedule;
  /** As typed, in USD. */
  budget: string;
  /** Whether the owner checks the first step before the next one; only with more steps (CEO spec §8). */
  checkAfter?: boolean;
  /** The steps after the first, as cards. */
  more?: StepDraft[];
}

const DEFAULT_TIME = '09:00';
const MONDAY = 1;

export const emptyDraft = (defaultBudgetUsd: number): AutomationDraft => ({
  name: '', agentId: null, projectId: null, instructions: '', schedule: { kind: 'daily', time: DEFAULT_TIME }, budget: String(defaultBudgetUsd),
});

/** The ready-made first automation: the owner only picks the agent and the project. */
export const dailyReportDraft = (defaultBudgetUsd: number): AutomationDraft => ({
  ...emptyDraft(defaultBudgetUsd),
  name: 'Daily project report',
  instructions:
    "Review this project folder and write a short report in reports/, named with today's date (for example 2027-01-15.md). Cover what changed recently, what needs attention, and suggested next steps. Don't change any other files.",
});

export function draftOf(a: Automation): AutomationDraft {
  const step = a.steps[0];
  return {
    name: a.name, agentId: step?.agentId ?? null, projectId: step?.projectId ?? null, instructions: step?.instructions ?? '',
    schedule: a.schedule, budget: step ? String(step.budgetUsd) : '',
    checkAfter: step?.checkAfter ?? false, more: planDraft(a.steps.slice(1)),
  };
}

/** The agents of an automation's steps, in order: "Maya → Leo → Iris". */
export function agentsText(a: Pick<Automation, 'steps'>, team: ReadonlyArray<{ id: number; nickname: string }>): string {
  return a.steps.map((s) => team.find((t) => t.id === s.agentId)?.nickname ?? 'An agent who left').join(' → ');
}

/** The create request, or null while something is missing or out of range. */
export function draftBody(d: AutomationDraft): CreateAutomationBody | null {
  const name = d.name.trim();
  const instructions = d.instructions.trim();
  const budgetUsd = parseBudget(d.budget);
  if (!name || name.length > AUTOMATION_NAME_MAX || d.agentId === null || d.projectId === null || !instructions || budgetUsd === null) return null;
  if (!Schedule.safeParse(d.schedule).success) return null;
  const more = d.more ?? [];
  const rest: CreateAutomationBody['steps'] = [];
  for (const [i, m] of more.entries()) {
    const words = m.instructions.trim();
    const budget = parseBudget(m.budget);
    if (m.agentId === null || !words || budget === null) return null;
    rest.push({ agentId: m.agentId, projectId: d.projectId, instructions: words, budgetUsd: budget, checkAfter: i < more.length - 1 && m.checkAfter });
  }
  const first = { agentId: d.agentId, projectId: d.projectId, instructions, budgetUsd, checkAfter: more.length > 0 && (d.checkAfter ?? false) };
  return { name, enabled: true, schedule: d.schedule, steps: [first, ...rest] };
}

/** The edit request, or null while incomplete. It never says on or off: only the switch does. */
export function editBody(d: AutomationDraft): EditAutomationBody | null {
  const body = draftBody(d);
  return body && { name: body.name, schedule: body.schedule, steps: body.steps };
}

/** The schedule after picking another kind: the time stays when both kinds have one. */
export function withKind(s: Schedule, kind: Schedule['kind']): Schedule {
  if (kind === s.kind) return s;
  if (kind === 'hours') return { kind, every: 6 };
  const time = s.kind === 'hours' ? DEFAULT_TIME : s.time;
  return kind === 'weekly' ? { kind, day: MONDAY, time } : { kind, time };
}

/** A schedule that runs more than once a day says what that means for the plan. */
export function planNote(s: Schedule): string | null {
  const n = runsPerDay(s);
  return n > 1 ? `This runs ${n} times a day and counts against your plan's limits.` : null;
}

/** "Tomorrow at 9:00 AM", or the date when it is further away than a day. */
export function whenText(at: Date, now: Date, locale?: string): string {
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const isDay = (offset: number): boolean =>
    at.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).toDateString();
  const day =
    isDay(0) ? 'Today'
    : isDay(1) ? 'Tomorrow'
    : isDay(-1) ? 'Yesterday'
    : at.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day} at ${time}`;
}

/** When an automation runs next. A time already past is never promised: nothing started it, so it is still due. */
export function nextRunText(nextRunAt: string | null, now: Date, locale?: string): string {
  if (nextRunAt === null) return 'Off';
  const at = new Date(nextRunAt);
  const text = whenText(at, now, locale);
  if (at > now) return `Next run: ${text}`;
  return `Due since ${text.replace(/^(Today|Yesterday)/, (day) => day.toLowerCase())}`;
}

export const hasProblem = (list: Automation[]): boolean => list.some((a) => a.problem !== null);

const LATE_MS = 5 * 60_000;

const times = (n: number): string => (n > 1 ? ` ${n} times` : '');
const SKIPPED: Record<SkipReason, (count: number) => string> = {
  still_running: (n) => `Skipped${times(n)}: an earlier run was still going`,
  folder_missing: (n) => `Skipped${times(n)}: the project folder wasn't found`,
  could_not_start: (n) => `Couldn't start${times(n)}`,
};

/** What a run's row says. `result` is empty while the run is going and when it never started. */
/** A multi-step run's job (CEO spec §8): `at` is the step it reached, counting from 1. */
const JOB_RUN: Partial<Record<JobStatus, (at: number, total: number) => string>> = {
  queued: () => 'Waiting for its turn',
  running: (at, total) => `Step ${at} of ${total}`,
  held: () => 'Waiting for you',
  stopped: (at) => `Stopped at step ${at}`,
  done: () => 'Done',
  ended: () => 'Ended',
};

export function runLine(r: AutomationRun): { status: string; late: boolean; notes: string[]; result: string } {
  if (r.skipReason) return { status: SKIPPED[r.skipReason](r.skipCount), late: false, notes: [], result: '' };
  const ended = r.status !== null && REPLYABLE_STATUSES.includes(r.status);
  const jobText = r.jobStatus ? JOB_RUN[r.jobStatus]?.(Math.max(1, r.steps.filter((s) => s.taskId !== null).length), r.steps.length) : undefined;
  return {
    status: jobText ?? (r.status === null ? 'Starting' : statusLabel(r.status)),
    late: Date.parse(r.createdAt) - Date.parse(r.dueAt) > LATE_MS,
    notes: [
      ...(r.declined > 0 ? [`${r.declined} risky ${r.declined === 1 ? 'step' : 'steps'} declined`] : []),
      ...(r.costUsd > 0 ? [usageText(r.costUsd)] : []),
    ],
    result: r.result ?? (ended ? 'No message' : ''),
  };
}

/** A page of runs older than `beforeId` over the runs already loaded: it decides everything it covers, and the rest stay. */
export function mergeRuns(page: AutomationRun[], loaded: AutomationRun[], beforeId = Infinity): AutomationRun[] {
  const oldest = page.at(-1);
  return [...loaded.filter((r) => r.id >= beforeId), ...page, ...(oldest ? loaded.filter((r) => r.id < oldest.id) : [])];
}
