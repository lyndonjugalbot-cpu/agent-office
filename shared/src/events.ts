import type { Approval, Department, HiredAgent, Project, RosterStatus, SettingsView, Task, TaskEvent } from './schemas.js';

export type ServerEvent =
  | { type: 'task.updated'; task: Task }
  | { type: 'task.event'; event: TaskEvent }
  | { type: 'approval.created'; approval: Approval }
  | { type: 'approval.resolved'; approval: Approval }
  | { type: 'team.updated'; team: HiredAgent[]; departments: Department[] }
  | { type: 'project.updated'; projects: Project[] }
  | { type: 'roster.updated'; roster: RosterStatus }
  | { type: 'settings.updated'; settings: SettingsView };
