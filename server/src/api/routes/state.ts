import type { StateSnapshot } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';

/** GET /api/state: everything the office needs on load and after a reconnect (spec §9). */
export function stateRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/state', async (): Promise<StateSnapshot> => ({
    team: d.team.list(),
    departments: d.team.departments(),
    divisions: d.roster.divisions(),
    projects: d.projects.list(),
    tasks: d.scheduler.snapshotTasks(),
    approvals: d.approvals.pending(),
    automations: d.automations.list(),
    jobs: d.jobs.snapshot(),
    schedulesRun: d.schedulesRun,
    offlineCommands: d.offlineCommands,
    settings: d.settings.view(),
    todaySpendUsd: d.scheduler.todaySpendUsd(),
    roster: d.roster.status(),
    planUsage: d.plan.view(),
  }));
}
