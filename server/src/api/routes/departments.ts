import { CreateDepartmentBody, EditDepartmentBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { parseBody } from '../validate.js';

export function departmentRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/departments', async () => d.team.departments());

  app.post('/api/departments', async (req, reply) =>
    reply.code(201).send(d.team.createDepartment(parseBody(CreateDepartmentBody, req.body))));

  app.patch<{ Params: { slug: string } }>('/api/departments/:slug', async (req) =>
    d.team.editDepartment(req.params.slug, parseBody(EditDepartmentBody, req.body)));

  app.delete<{ Params: { slug: string }; Querystring: { force?: string } }>('/api/departments/:slug', async (req, reply) => {
    const body = (req.body ?? {}) as { force?: unknown };
    const force = req.query.force === '1' || req.query.force === 'true' || body.force === true;
    d.team.removeDepartment(req.params.slug, {
      force,
      onBeforeFire: (agentId) => {
        const active = d.store.tasks.list({
          agentId,
          statuses: ['queued', 'working', 'waiting_for_you', 'waiting_for_plan'],
        });
        for (const t of active) {
          try { d.scheduler.stop(t.id); } catch { /* task may already have ended */ }
        }
      },
    });
    return reply.code(204).send();
  });
}
