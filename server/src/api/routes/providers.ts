import { PROVIDERS, type Provider, type ProviderStatus } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { NotFoundError } from '../../errors.js';

/**
 * Check again for one provider's card. Claude's runs the existing owner check (which also clears a held queue, R22);
 * ChatGPT's and Gemini's run their status probe. Either way clients hear `settings.updated` when it changed.
 */
export function providerRoutes(app: FastifyInstance, d: AppDeps): void {
  app.post<{ Params: { provider: string } }>('/api/providers/:provider/status', async (req): Promise<ProviderStatus> => {
    const p = req.params.provider;
    if (!(PROVIDERS as readonly string[]).includes(p)) throw new NotFoundError('There is no such provider');
    if (p === 'claude') {
      await d.signInHold.ownerCheck();
      return d.providerStatuses.statuses({ ...d.claude.status(), held: d.signInHold.held() })[0];
    }
    return d.providerStatuses.check(p as Exclude<Provider, 'claude'>);
  });
}
