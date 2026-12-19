import { EditAgentBody, HireBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { idParam, parseBody } from '../validate.js';

export function teamRoutes(app: FastifyInstance, d: AppDeps): void {
  app.post('/api/team', async (req, reply) => reply.code(201).send(d.team.hire(parseBody(HireBody, req.body))));

  app.patch('/api/team/:id', async (req) => d.team.edit(idParam(req.params), parseBody(EditAgentBody, req.body)));

  app.get('/api/team/:id/persona-diff', async (req) => d.team.personaDiff(idParam(req.params)));

  app.post('/api/team/:id/persona-update', async (req) => d.team.acceptPersonaUpdate(idParam(req.params)));

  app.delete('/api/team/:id', async (req, reply) => {
    d.team.fire(idParam(req.params));
    return reply.code(204).send();
  });
}
