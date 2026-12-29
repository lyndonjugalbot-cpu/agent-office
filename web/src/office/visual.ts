import { DONE_TICK_MS, type Task } from '@agent-office/shared';
import { ALERT_STATUSES, currentAction, statusTask, type AgentStatus } from '../panels/status';
import type { SeenAlerts } from '../state/seen';

export interface AgentVisual {
  status: AgentStatus;
  /** The speech bubble: the status task's current action while it is working or waiting for the owner. */
  action: string | null;
  /** Red marker: the status task failed, reached its step limit or was interrupted, and the owner has not opened it since. */
  alert: boolean;
  /** Green tick: the agent's newest task finished done less than DONE_TICK_MS ago. */
  tick: boolean;
}

const newer = (a: Task, b: Task): boolean => a.createdAt > b.createdAt || (a.createdAt === b.createdAt && a.id > b.id);

function newestTask(agentId: number, tasks: Task[]): Task | null {
  let n: Task | null = null;
  for (const t of tasks) if (t.agentId === agentId && (!n || newer(t, n))) n = t;
  return n;
}

const tickEnd = (t: Task): number | null =>
  t.status === 'done' && t.finishedAt ? Date.parse(t.finishedAt) + DONE_TICK_MS : null;

/** What the pixel office shows for one agent at time `now` (ms since epoch). */
export function agentVisual(agentId: number, tasks: Task[], seen: SeenAlerts, now: number): AgentVisual {
  const st = statusTask(agentId, tasks);
  const status: AgentStatus = st?.status ?? 'idle';
  const alert = !!st && ALERT_STATUSES.includes(st.status) && seen[st.id] !== (st.finishedAt ?? '');
  const newest = newestTask(agentId, tasks);
  const end = newest ? tickEnd(newest) : null;
  return { status, action: currentAction(agentId, tasks), alert, tick: end !== null && now < end };
}

/** Whether the agent is at its desk: it has something queued, running, waiting, or flagged. Waiting for the plan counts. */
export function isSeated(v: AgentVisual): boolean {
  return v.alert || v.status === 'queued' || v.status === 'working' || v.status === 'waiting_for_you' || v.status === 'waiting_for_plan';
}

/** The earliest moment after `now` at which a showing done tick ends, or null when none is showing. */
export function nextTickExpiry(tasks: Task[], now: number): number | null {
  let next: number | null = null;
  for (const t of tasks) {
    const end = tickEnd(t);
    if (end !== null && end > now && (next === null || end < next)) next = end;
  }
  return next;
}
