import type { ProviderStatus } from '@agent-office/shared';

/** How a model id reads in a select: `default` is the tool's own default model. */
export const modelLabel = (model: string): string => (model === 'default' ? 'Tool default' : model);

/**
 * Whether a provider can be picked when hiring or switching, and why not. A provider whose engine isn't here yet is
 * "Coming soon" whatever its sign-in says. One not checked yet (the app is starting) is left pickable.
 */
export function providerChoice(s: ProviderStatus): { disabled: boolean; reason: string | null } {
  if (!s.runnable) return { disabled: true, reason: 'Coming soon' };
  if (s.checkedAt === null) return { disabled: false, reason: null };
  if (!s.installed) return { disabled: true, reason: 'Not installed' };
  if (s.state === 'signed_out' || s.state === 'wrong_method') return { disabled: true, reason: 'Not signed in' };
  return { disabled: false, reason: null };
}
