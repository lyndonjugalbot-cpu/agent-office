import { ContinueJobBody, CreateJobBody, JobReplyBody, JobStepsBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { idParam, parseBody, queryId } from '../validate.js';

/** Jobs for the CEO and their steps (CEO spec §9.1). */
export function jobRoutes(app: FastifyInstance, d: AppDeps): void {
  /** CEO jobs, newest first, 50 at a time: older pages with ?beforeId=. */
  app.get('/api/jobs', async (req) => {
    const beforeId = queryId(req.query, 'beforeId');
    return d.jobs.list(beforeId === undefined ? {} : { beforeId });
  });

  app.get('/api/jobs/:id', async (req) => d.jobs.view(idParam(req.params)));

  app.post('/api/jobs', async (req, reply) => reply.code(201).send(d.jobs.create(parseBody(CreateJobBody, req.body))));

  app.post('/api/jobs/:id/reply', async (req) => d.jobs.reply(idParam(req.params), parseBody(JobReplyBody, req.body).text));

  app.post('/api/jobs/:id/approve', async (req) => d.jobs.approve(idParam(req.params), parseBody(JobStepsBody, req.body).steps));

  app.post('/api/jobs/:id/continue', async (req) => d.jobs.continue(idParam(req.params), parseBody(ContinueJobBody, req.body ?? {}).steps));

  app.patch('/api/jobs/:id', async (req) => d.jobs.editSteps(idParam(req.params), parseBody(JobStepsBody, req.body).steps));

  app.post('/api/jobs/:id/end', async (req) => d.jobs.end(idParam(req.params)));
}
