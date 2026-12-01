import { CreateProjectBody, EditProjectBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { idParam, parseBody } from '../validate.js';

export function projectRoutes(app: FastifyInstance, d: AppDeps): void {
  app.post('/api/projects', async (req, reply) => reply.code(201).send(d.projects.create(parseBody(CreateProjectBody, req.body))));

  app.patch('/api/projects/:id', async (req) => d.projects.edit(idParam(req.params), parseBody(EditProjectBody, req.body)));

  app.post('/api/projects/:id/git-init', async (req) => d.projects.gitInit(idParam(req.params)));
}
