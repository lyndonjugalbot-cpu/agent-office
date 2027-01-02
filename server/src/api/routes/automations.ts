import { CreateAutomationBody, EditAutomationBody, PostReviewBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { idParam, parseBody, parseId, queryId } from '../validate.js';

/** Automations and their runs (automations spec §7.1). */
export function automationRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/automations', async () => d.automations.list());

  app.post('/api/automations', async (req, reply) =>
    reply.code(201).send(d.automations.create(parseBody(CreateAutomationBody, req.body))));

  app.patch('/api/automations/:id', async (req) => d.automations.edit(idParam(req.params), parseBody(EditAutomationBody, req.body)));

  app.delete('/api/automations/:id', async (req, reply) => {
    d.automations.remove(idParam(req.params));
    return reply.code(204).send();
  });

  app.post('/api/automations/:id/run', async (req, reply) => {
    const id = idParam(req.params);
    return reply.code(201).send(d.automations.reviewing(id) ? await d.reviews.runNow(id) : d.automations.runNow(id));
  });

  /** The pull requests a review automation knows, and what the owner does with them (GitHub trigger spec §10). */
  const pulls = '/api/automations/:id/pulls';
  const pullParam = (params: unknown): number => parseId((params as { pullId?: unknown }).pullId, 'pull request');
  app.get(pulls, async (req) => d.reviews.list(idParam(req.params)));
  app.get(`${pulls}/:pullId`, async (req) => d.reviews.get(idParam(req.params), pullParam(req.params)));
  app.post(`${pulls}/:pullId/review`, async (req, reply) => reply.code(201).send(d.reviews.review(idParam(req.params), pullParam(req.params))));
  app.post(`${pulls}/:pullId/seen`, async (req, reply) => {
    d.reviews.seen(idParam(req.params), pullParam(req.params));
    return reply.code(204).send();
  });
  app.post(`${pulls}/:pullId/post`, async (req) => d.reviews.post(idParam(req.params), pullParam(req.params), parseBody(PostReviewBody, req.body)));

  /** Newest first, 50 at a time: older pages with ?beforeId=. */
  app.get('/api/automations/:id/runs', async (req) => d.automations.runs(idParam(req.params), queryId(req.query, 'beforeId')));
}
