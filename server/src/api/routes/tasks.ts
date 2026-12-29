import { ACTIVITY_PAGE, CreateTaskBody, ReplyBody, ResumeBody, type Task } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { idParam, parseBody, queryBoolean, queryId } from '../validate.js';

export function taskRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/tasks', async (req) => {
    const projectId = queryId(req.query, 'projectId');
    const agentId = queryId(req.query, 'agentId');
    const automated = queryBoolean(req.query, 'automated');
    return d.scheduler.list({
      ...(projectId !== undefined ? { projectId } : {}), ...(agentId !== undefined ? { agentId } : {}), ...(automated !== undefined ? { automated } : {}),
    });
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

  /** The owner stepped in: if an automation started the task, its run is theirs now. Not when the request was refused. */
  const byOwner = (task: Task): Task => {
    d.automations.takeOver(task.id);
    return task;
  };

  app.post('/api/tasks/:id/reply', async (req) => byOwner(d.scheduler.reply(idParam(req.params), parseBody(ReplyBody, req.body).text)));

  app.post('/api/tasks/:id/stop', async (req) => d.scheduler.stop(idParam(req.params)));

  app.post('/api/tasks/:id/resume', async (req) => {
    parseBody(ResumeBody, req.body ?? {}); // nothing to send, but a body that isn't an object is still refused
    return byOwner(d.scheduler.resume(idParam(req.params)));
  });
}
