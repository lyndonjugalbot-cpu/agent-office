export const API_KEY_REJECTED_MESSAGE = 'The API key was rejected. Check it in Settings.';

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
  if (s === '401' || has('401', 'authentication')) return API_KEY_REJECTED_MESSAGE;
  if (s === '429' || has('429', 'rate_limit')) return "Claude's rate limit was reached. Try again in a minute.";
  if (s === '529' || has('529', 'overloaded')) return 'Claude is overloaded right now. Try again shortly.';
  if (has('ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT', 'fetch failed')) return "Couldn't reach Claude. Check your internet connection.";
  if (has('exited with code', 'process exited')) return 'The agent process stopped unexpectedly.';
  return message.split('\n')[0]!.slice(0, 200);
}
