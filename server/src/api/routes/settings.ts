import { SettingsPutBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { parseBody } from '../validate.js';

/** Both routes return the SettingsView: the limits and the Claude sign-in status. Unknown fields are a 400. */
export function settingsRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/settings', async () => d.settings.view());
  app.put('/api/settings', async (req) => d.settings.update(parseBody(SettingsPutBody, req.body)));
}
