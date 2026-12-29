import type { ServerEvent, StateSnapshot, TaskEvent } from '@agent-office/shared';

export type Screen = 'office' | 'hiring' | 'departments' | 'projects' | 'settings' | 'approvals';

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
      return withSnap({ automations: e.automations });
    case 'roster.updated':
      return withSnap({ roster: e.roster });
    case 'settings.updated':
      return withSnap({ settings: e.settings });
    case 'plan.usage':
      return withSnap({ planUsage: e.usage });
  }
}
