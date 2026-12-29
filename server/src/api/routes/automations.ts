import { CreateAutomationBody, EditAutomationBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { idParam, parseBody, queryId } from '../validate.js';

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

  app.post('/api/automations/:id/run', async (req, reply) => reply.code(201).send(d.automations.runNow(idParam(req.params))));

  /** Newest first, 50 at a time: older pages with ?beforeId=. */
  app.get('/api/automations/:id/runs', async (req) => d.automations.runs(idParam(req.params), queryId(req.query, 'beforeId')));
}
