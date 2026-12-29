import type { Approval, Automation, Department, HiredAgent, Job, PlanUsage, Project, RosterStatus, SettingsView, Task, TaskEvent } from './schemas.js';

export type ServerEvent =
  | { type: 'task.updated'; task: Task }
  | { type: 'task.event'; event: TaskEvent }
  | { type: 'approval.created'; approval: Approval }
  | { type: 'approval.resolved'; approval: Approval }
  | { type: 'team.updated'; team: HiredAgent[]; departments: Department[] }
  | { type: 'project.updated'; projects: Project[] }
  | { type: 'automation.updated'; automations: Automation[] }
  | { type: 'job.updated'; job: Job }
  | { type: 'roster.updated'; roster: RosterStatus }
  | { type: 'settings.updated'; settings: SettingsView }
  | { type: 'plan.usage'; usage: PlanUsage };
