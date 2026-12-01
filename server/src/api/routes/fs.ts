import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { listDirs } from '../../projects/dirs.js';
import { queryString } from '../validate.js';

/** GET /api/fs/dirs?path=: the folder browser (directories only), starting in the owner's real home. */
export function fsRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/fs/dirs', async (req) => listDirs(queryString(req.query, 'path'), d.home));
}
