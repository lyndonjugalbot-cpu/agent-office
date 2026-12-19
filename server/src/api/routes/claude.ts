import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';

/**
 * The owner's Check again: checks the Claude sign-in now. The result is also announced to clients as
 * `settings.updated`. Only this check clears a refusal that holds the queue (R22).
 */
export function claudeRoutes(app: FastifyInstance, d: AppDeps): void {
  app.post('/api/claude/status', async () => d.signInHold.ownerCheck());
}
