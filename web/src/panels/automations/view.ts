import {
  AUTOMATION_NAME_MAX, isTimed, REPLYABLE_STATUSES, runsPerDay, Start,
  type Automation, type AutomationRun, type CreateAutomationBody, type EditAutomationBody, type JobStatus, type SkipReason,
} from '@agent-office/shared';
import { planDraft, type StepDraft } from '../ceo/view';
import { statusLabel } from '../status';

/** What the form holds while the owner fills it in. */
export interface AutomationDraft {
  name: string;
  agentId: number | null;
  projectId: number | null;
  instructions: string;
  start: Start;
  /** Whether the owner checks the first step before the next one; only with more steps (CEO spec §8). */
  checkAfter?: boolean;
  /** The steps after the first, as cards. */
  more?: StepDraft[];
}

const DEFAULT_TIME = '09:00';
const MONDAY = 1;
const INBOX: Start = { kind: 'files', folder: 'Inbox', internet: false };
const MY_PULLS: Start = { kind: 'pull_request', authors: 'mine' };

export const emptyDraft = (): AutomationDraft => ({
  name: '', agentId: null, projectId: null, instructions: '', start: { kind: 'daily', time: DEFAULT_TIME },
});

/** A ready-made first automation: the owner only picks the agent and the project. */
export const dailyReportDraft = (): AutomationDraft => ({
  ...emptyDraft(),
  name: 'Daily project report',
  instructions:
    "Review this project folder and write a short report in reports/, named with today's date (for example 2027-01-15.md). Cover what changed recently, what needs attention, and suggested next steps. Don't change any other files.",
});

/** The ready-made one for files. It skips what has a summary, so Run now doesn't repeat finished work. */
export const summarizeFilesDraft = (): AutomationDraft => ({
  ...emptyDraft(),
  name: 'Summarize files I drop in',
  start: INBOX,
  instructions:
    "Read each new file and write a short summary of it in Summaries/, in a Markdown file named after it (for example Summaries/invoice 12.pdf.md). Skip a file that already has a summary there. Don't change the files themselves.",
});

/** The ready-made one for pull requests. */
export const reviewPullsDraft = (): AutomationDraft => ({
  ...emptyDraft(),
  name: 'Review my pull requests',
  start: MY_PULLS,
  instructions:
    "Review this pull request. Start with one sentence that says whether it's ready to merge. Then list the problems you found, the most important first, each with its file and line and how to fix it. If you found none, say so plainly.",
});

export function draftOf(a: Automation): AutomationDraft {
  const step = a.steps[0];
  return {
    name: a.name, agentId: step?.agentId ?? null, projectId: step?.projectId ?? null, instructions: step?.instructions ?? '',
    start: a.start,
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
  if (!name || name.length > AUTOMATION_NAME_MAX || d.agentId === null || d.projectId === null || !instructions) return null;
  // The checked start, with the folder written the way the server keeps it.
  const start = Start.safeParse(d.start);
  if (!start.success) return null;
  const more = start.data.kind === 'pull_request' ? [] : d.more ?? []; // a review has one step
  const rest: CreateAutomationBody['steps'] = [];
  for (const [i, m] of more.entries()) {
    const words = m.instructions.trim();
    if (m.agentId === null || !words) return null;
    rest.push({ agentId: m.agentId, projectId: d.projectId, instructions: words, checkAfter: i < more.length - 1 && m.checkAfter });
  }
  const first = { agentId: d.agentId, projectId: d.projectId, instructions, checkAfter: more.length > 0 && (d.checkAfter ?? false) };
  return { name, enabled: true, start: start.data, steps: [first, ...rest] };
}

/** The edit request, or null while incomplete. It never says on or off: only the switch does. */
export function editBody(d: AutomationDraft): EditAutomationBody | null {
  const body = draftBody(d);
  return body && { name: body.name, start: body.start, steps: body.steps };
}

/** The start after picking another kind: the time stays when both kinds have one. */
export function withKind(s: Start, kind: Start['kind']): Start {
  if (kind === s.kind) return s;
  if (kind === 'files') return INBOX;
  if (kind === 'pull_request') return MY_PULLS;
  if (kind === 'hours') return { kind, every: 6 };
  const time = isTimed(s) && s.kind !== 'hours' ? s.time : DEFAULT_TIME;
  return kind === 'weekly' ? { kind, day: MONDAY, time } : { kind, time };
}

/** A schedule that runs more than once a day says what that means for the plan. */
export function planNote(s: Start): string | null {
  if (!isTimed(s)) return null;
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

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const filesText = (n: number): string => count(n, 'file');

/** What an automation is doing until its next run: when that is, or what waits for it. A review to read comes first. */
export function startsText(a: Automation, now: Date, locale?: string): string {
  if (a.newReviews > 0) return count(a.newReviews, 'new review');
  if (isTimed(a.start)) return nextRunText(a.nextRunAt, now, locale);
  if (!a.enabled) return 'Off';
  if (a.start.kind === 'pull_request') return a.waitingPulls > 0 ? `${count(a.waitingPulls, 'pull request')} waiting` : a.repo ? `Watching ${a.repo}` : 'Watching';
  return a.waitingFiles > 0 ? `${filesText(a.waitingFiles)} waiting` : 'Watching';
}

export const hasProblem = (list: Automation[]): boolean => list.some((a) => a.problem !== null);

/** Something in the automations waits for the owner: a problem, or a review they haven't opened. The tray icon uses the same rule. */
export const needsYou = (list: Automation[]): boolean => hasProblem(list) || list.some((a) => a.newReviews > 0);

const LATE_MS = 5 * 60_000;

const times = (n: number): string => (n > 1 ? ` ${n} times` : '');
const SKIPPED: Record<SkipReason, (count: number) => string> = {
  still_running: (n) => `Skipped${times(n)}: an earlier run was still going`,
  folder_missing: (n) => `Skipped${times(n)}: the project folder wasn't found`,
  could_not_start: (n) => `Couldn't start${times(n)}`,
  pull_closed: () => 'Skipped: the pull request was merged or closed first',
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
  const about = [...(r.files.length > 0 ? [filesText(r.files.length)] : []), ...(r.pull ? [`#${r.pull.number} ${r.pull.title}`] : [])];
  if (r.skipReason) return { status: SKIPPED[r.skipReason](r.skipCount), late: false, notes: about, result: '' };
  const ended = r.status !== null && REPLYABLE_STATUSES.includes(r.status);
  const jobText = r.jobStatus ? JOB_RUN[r.jobStatus]?.(Math.max(1, r.steps.filter((s) => s.taskId !== null).length), r.steps.length) : undefined;
  return {
    status: jobText ?? (r.status === null ? 'Starting' : statusLabel(r.status)),
    late: Date.parse(r.createdAt) - Date.parse(r.dueAt) > LATE_MS,
    notes: [...about, ...(r.declined > 0 ? [`${r.declined} risky ${r.declined === 1 ? 'step' : 'steps'} declined`] : [])],
    result: r.result ?? (ended ? 'No message' : ''),
  };
}

/** A page of runs older than `beforeId` over the runs already loaded: it decides everything it covers, and the rest stay. */
export function mergeRuns(page: AutomationRun[], loaded: AutomationRun[], beforeId = Infinity): AutomationRun[] {
  const oldest = page.at(-1);
  return [...loaded.filter((r) => r.id >= beforeId), ...page, ...(oldest ? loaded.filter((r) => r.id < oldest.id) : [])];
}
