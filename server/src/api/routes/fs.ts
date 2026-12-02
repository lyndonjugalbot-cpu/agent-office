import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { blockedRoots } from '../../config/paths.js';
import { listDirs } from '../../projects/dirs.js';
import { queryString } from '../validate.js';

/**
 * GET /api/fs/dirs?path=: the folder browser (directories only), starting in the owner's real home. The app's data
 * folder and the owner's Claude settings are off limits (R41).
 */
export function fsRoutes(app: FastifyInstance, d: AppDeps): void {
  const blocked = blockedRoots(d.paths, d.home);
  app.get('/api/fs/dirs', async (req) => listDirs(queryString(req.query, 'path'), d.home, blocked));
}
