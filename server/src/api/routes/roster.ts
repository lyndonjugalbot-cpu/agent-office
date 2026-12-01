import type { FastifyInstance } from 'fastify';
import { syncRoster, type AppDeps } from '../../app.js';
import { NotFoundError } from '../../errors.js';
import { queryString } from '../validate.js';

export function rosterRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/roster', async (req) => {
    const q = queryString(req.query, 'q');
    const division = queryString(req.query, 'division');
    return d.roster.list({ ...(q !== undefined ? { q } : {}), ...(division !== undefined ? { division } : {}) });
  });

  app.get<{ Params: { slug: string } }>('/api/roster/:slug', async (req) => {
    const agent = d.roster.get(req.params.slug);
    if (!agent) throw new NotFoundError('That agent is not in the roster');
    return agent;
  });

  // A failed pull keeps the current copy; the status carries the error (spec §5.1).
  app.post('/api/roster/update', async () => syncRoster(d, 'update'));
}
