import type { Automation, ServerEvent, StateSnapshot, Task, TaskEvent } from '@agent-office/shared';
import { FINISHED } from './live';

export type Screen = 'office' | 'hiring' | 'departments' | 'projects' | 'settings' | 'approvals' | 'automations';

export interface OfficeState {
  snapshot: StateSnapshot | null;
  connected: boolean;
  /** Timeline events per task id, sorted by seq. */
  events: Record<number, TaskEvent[]>;
  selectedAgentId: number | null;
  selectedProjectId: number | null;
  screen: Screen;
}

export const initialState: OfficeState = {
  snapshot: null,
  connected: false,
  events: {},
  selectedAgentId: null,
  selectedProjectId: null,
  screen: 'office',
};

/** Merges events into a task's list: deduplicated by seq, sorted by seq. */
export function mergeEvents(list: TaskEvent[] | undefined, incoming: TaskEvent[]): TaskEvent[] {
  const bySeq = new Map<number, TaskEvent>();
  for (const e of list ?? []) bySeq.set(e.seq, e);
  for (const e of incoming) bySeq.set(e.seq, e);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

/**
 * The tasks the office still shows: a run that ended leaves once a newer run of its automation has started, so an old
 * failure can't keep an agent marked red (automations spec §7.3). The owner's own tasks always stay.
 */
function withoutOldRuns(tasks: Task[], automations: Automation[]): Task[] {
  const latest = new Set(automations.map((a) => a.lastTaskId));
  return tasks.filter((t) => t.automationRunId == null || !FINISHED.includes(t.status) || latest.has(t.id));
}

/**
 * Applies one live event. `roster.updated` replaces only the roster status: the divisions come from /api/state,
 * which the live layer refetches after it.
 *
 * Events that change the snapshot are dropped until the first snapshot has loaded.
 */
export function reduce(s: OfficeState, e: ServerEvent): OfficeState {
  if (e.type === 'task.event') {
    const id = e.event.taskId;
    return { ...s, events: { ...s.events, [id]: mergeEvents(s.events[id], [e.event]) } };
  }
  const snap = s.snapshot;
  if (!snap) return s;
  const withSnap = (patch: Partial<StateSnapshot>): OfficeState => ({ ...s, snapshot: { ...snap, ...patch } });
  switch (e.type) {
    case 'task.updated': {
      const i = snap.tasks.findIndex((t) => t.id === e.task.id);
      const tasks = i < 0 ? [...snap.tasks, e.task] : snap.tasks.map((t) => (t.id === e.task.id ? e.task : t));
      return withSnap({ tasks });
    }
    case 'approval.created':
      return withSnap({ approvals: [...snap.approvals.filter((a) => a.id !== e.approval.id), e.approval] });
    case 'approval.resolved':
      return withSnap({ approvals: snap.approvals.filter((a) => a.id !== e.approval.id) });
    case 'team.updated':
      return withSnap({ team: e.team, departments: e.departments });
    case 'project.updated':
      return withSnap({ projects: e.projects });
    case 'automation.updated':
      return withSnap({ automations: e.automations, tasks: withoutOldRuns(snap.tasks, e.automations) });
    case 'roster.updated':
      return withSnap({ roster: e.roster });
    case 'settings.updated':
      return withSnap({ settings: e.settings });
    case 'plan.usage':
      return withSnap({ planUsage: e.usage });
    case 'job.updated': {
      const known = snap.jobs.some((j) => j.id === e.job.id);
      return withSnap({ jobs: known ? snap.jobs.map((j) => (j.id === e.job.id ? e.job : j)) : [e.job, ...snap.jobs] });
    }
  }
}
