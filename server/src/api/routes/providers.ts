import { PROVIDERS, type Provider, type ProviderStatus } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { NotFoundError } from '../../errors.js';
import type { ProviderAuthAction } from '../../providers/auth.js';

function parseProvider(raw: string): Provider {
  if (!(PROVIDERS as readonly string[]).includes(raw)) throw new NotFoundError('There is no such provider');
  return raw as Provider;
}

async function recheck(d: AppDeps, p: Provider): Promise<ProviderStatus> {
  if (p === 'claude') {
    await d.signInHold.ownerCheck();
    return d.providerStatuses.statuses({ ...d.claude.status(), held: d.signInHold.held() })[0];
  }
  return d.providerStatuses.check(p);
}

/**
 * Provider status check, sign-in and sign-out routes for Settings.
 * After login or logout finishes, re-checks the provider so clients hear `settings.updated`.
 */
export function providerRoutes(app: FastifyInstance, d: AppDeps): void {
  app.post<{ Params: { provider: string } }>('/api/providers/:provider/status', async (req): Promise<ProviderStatus> => {
    return recheck(d, parseProvider(req.params.provider));
  });

  const handleAuth = (action: ProviderAuthAction) => async (req: { params: { provider: string } }): Promise<ProviderStatus> => {
    const p = parseProvider(req.params.provider);
    try {
      await d.providerAuth.run(p, action);
    } catch (err) {
      // Re-check even on failure so partial/cancelled sign-in state stays accurate.
      await recheck(d, p).catch(() => undefined);
      throw err;
    }
    return recheck(d, p);
  };

  app.post<{ Params: { provider: string } }>('/api/providers/:provider/login', handleAuth('login'));
  app.post<{ Params: { provider: string } }>('/api/providers/:provider/logout', handleAuth('logout'));
}
