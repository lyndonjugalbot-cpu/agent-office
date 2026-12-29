import {
  AUTOMATION_NAME_MAX, runsPerDay, Schedule, type Automation, type CreateAutomationBody, type EditAutomationBody,
} from '@agent-office/shared';
import { parseBudget } from '../budget';

/** What the form holds while the owner fills it in. */
export interface AutomationDraft {
  name: string;
  agentId: number | null;
  projectId: number | null;
  instructions: string;
  schedule: Schedule;
  /** As typed, in USD. */
  budget: string;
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
  };
}

/** The create request, or null while something is missing or out of range. */
export function draftBody(d: AutomationDraft): CreateAutomationBody | null {
  const name = d.name.trim();
  const instructions = d.instructions.trim();
  const budgetUsd = parseBudget(d.budget);
  if (!name || name.length > AUTOMATION_NAME_MAX || d.agentId === null || d.projectId === null || !instructions || budgetUsd === null) return null;
  if (!Schedule.safeParse(d.schedule).success) return null;
  return { name, enabled: true, schedule: d.schedule, steps: [{ agentId: d.agentId, projectId: d.projectId, instructions, budgetUsd }] };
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

/** "Tomorrow at 9:00 AM", or the date from two days on. */
export function nextRunText(at: Date, now: Date, locale?: string): string {
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day =
    at.toDateString() === now.toDateString() ? 'Today'
    : at.toDateString() === tomorrow.toDateString() ? 'Tomorrow'
    : at.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day} at ${time}`;
}

export const hasProblem = (list: Automation[]): boolean => list.some((a) => a.problem !== null);
