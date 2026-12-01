import { ACTIVITY_PAGE, CreateTaskBody, ReplyBody, ResumeBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { idParam, parseBody, queryId } from '../validate.js';

export function taskRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/tasks', async (req) => {
    const projectId = queryId(req.query, 'projectId');
    const agentId = queryId(req.query, 'agentId');
    return d.scheduler.list({ ...(projectId !== undefined ? { projectId } : {}), ...(agentId !== undefined ? { agentId } : {}) });
  });

  // A fired agent or a missing project folder is a 409 from the scheduler.
  app.post('/api/tasks', async (req, reply) => reply.code(201).send(d.scheduler.create(parseBody(CreateTaskBody, req.body))));

  /** The task, its newest ACTIVITY_PAGE events (older pages with ?beforeSeq=) and all its approvals. */
  app.get('/api/tasks/:id', async (req) => {
    const id = idParam(req.params);
    const task = d.scheduler.view(id);
    const beforeSeq = queryId(req.query, 'beforeSeq');
    return {
      task,
      events: d.store.events.list(id, { limit: ACTIVITY_PAGE, ...(beforeSeq !== undefined ? { beforeSeq } : {}) }),
      approvals: d.store.approvals.list({ taskId: id }),
    };
  });

  app.post('/api/tasks/:id/reply', async (req) => d.scheduler.reply(idParam(req.params), parseBody(ReplyBody, req.body).text));

  app.post('/api/tasks/:id/stop', async (req) => d.scheduler.stop(idParam(req.params)));

  app.post('/api/tasks/:id/resume', async (req) =>
    d.scheduler.resume(idParam(req.params), parseBody(ResumeBody, req.body ?? {}).extraBudgetUsd));
}
