import { SettingsPutBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { parseBody } from '../validate.js';

/** The API key is write-only: both routes return the SettingsView, which only says whether a key is set. */
export function settingsRoutes(app: FastifyInstance, d: AppDeps): void {
  app.get('/api/settings', async () => d.settings.view());
  app.put('/api/settings', async (req) => d.settings.update(parseBody(SettingsPutBody, req.body)));
}
