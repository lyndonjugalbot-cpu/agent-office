import type { Provider } from '@agent-office/shared';
export const NOT_SIGNED_IN_MESSAGE = 'Sign in to Claude first: run pnpm claude-login.';
export const SIGN_IN_EXPIRED_MESSAGE = 'Your Claude sign-in has expired or was refused. Run pnpm claude-login.';
export const RATE_LIMIT_MESSAGE = "Claude's rate limit was reached. Try again in a minute.";
export const OVERLOADED_MESSAGE = 'Claude is overloaded right now. Try again shortly.';
/** A run whose credential was not the Claude sign-in (its init `apiKeySource` was not `'none'`, spec §4.5). */
export const SUBSCRIPTION_ONLY_MESSAGE = 'Agent Office runs only on your Claude subscription. Run pnpm claude-login.';

/** The refusal for a run off the provider's subscription: Claude's message is unchanged (Review Focus 3). */
export function subscriptionOnlyMessage(provider: Provider): string {
  if (provider === 'chatgpt') return 'Agent Office runs only on your ChatGPT plan. Run codex login.';
  if (provider === 'gemini') return 'Agent Office runs only on your Google AI plan. Run agy login.';
  return SUBSCRIPTION_ONLY_MESSAGE;
}

/** True for the messages that mean the Claude sign-in needs attention: the scheduler re-checks it (P19, spec §4.5). */
export function isSignInFailure(message: string | null): boolean {
  return message === SIGN_IN_EXPIRED_MESSAGE || message === NOT_SIGNED_IN_MESSAGE || message === SUBSCRIPTION_ONLY_MESSAGE;
}

export function explainError(err: unknown): string {
  let message = '';
  let status: unknown;
  try {
    if (typeof err === 'string') message = err;
    else if (err instanceof Error) message = err.message;
    else if (typeof err === 'object' && err !== null) {
      const o = err as { message?: unknown; status?: unknown };
      if (typeof o.message === 'string') message = o.message;
    } else if (err !== undefined && err !== null) message = String(err);
    if (typeof err === 'object' && err !== null) status = (err as { status?: unknown }).status;
  } catch {
    // fall through with whatever was read
  }
  const s = String(status ?? '');
  const has = (...needles: string[]) => needles.some((n) => message.includes(n));
  const code = (n: string) => new RegExp(`\\b${n}\\b`).test(message);
  if (has('Not logged in')) return NOT_SIGNED_IN_MESSAGE;
  if (has('Login expired')) return SIGN_IN_EXPIRED_MESSAGE;
  // Not a bare "authentication": a proxy's 407 "Proxy Authentication Required" is not a sign-in failure.
  if (s === '401' || code('401') || has('authentication_error', 'authentication_failed', 'billing_error', 'oauth_org_not_allowed')) return SIGN_IN_EXPIRED_MESSAGE;
  if (s === '429' || code('429') || has('rate_limit')) return RATE_LIMIT_MESSAGE;
  if (s === '529' || code('529') || has('overloaded')) return OVERLOADED_MESSAGE;
  if (has('ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT', 'fetch failed')) return "Couldn't reach Claude. Check your internet connection.";
  if (has('exited with code', 'process exited')) return 'The agent process stopped unexpectedly.';
  return message.split('\n')[0]!.slice(0, 200);
}

/**
 * The owner's message for a run the SDK ended with an error: an assistant error code (SDKAssistantMessageError), the
 * result's api_error_status, its error text and its subtype, in that order of preference.
 */
export function explainResultError(e: { code?: string | null; status?: number | null; text?: string | null; subtype?: string | null }): string {
  const text = e.text ?? '';
  if (text.includes('Not logged in')) return NOT_SIGNED_IN_MESSAGE;
  if (
    e.code === 'authentication_failed' || e.code === 'oauth_org_not_allowed' || e.code === 'billing_error' ||
    e.status === 401 || text.includes('Login expired')
  ) return SIGN_IN_EXPIRED_MESSAGE;
  if (e.code === 'rate_limit' || e.status === 429) return RATE_LIMIT_MESSAGE;
  if (e.code === 'overloaded' || e.status === 529) return OVERLOADED_MESSAGE;
  const line = (e.text ?? '').trim().split('\n')[0]!.trim().slice(0, 200);
  if (line) return line;
  return e.subtype && e.subtype !== 'success' ? `The agent stopped with an error (${e.subtype}).` : 'The agent stopped with an error.';
}
