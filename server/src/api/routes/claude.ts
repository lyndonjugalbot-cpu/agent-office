import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';

/** Checks the Claude sign-in again, now. The result is also announced to clients as `settings.updated`. */
export function claudeRoutes(app: FastifyInstance, d: AppDeps): void {
  app.post('/api/claude/status', async () => d.claude.check());
}
