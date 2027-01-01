import type { ProviderStatus } from '@agent-office/shared';

/** How a model id reads in a select: `claude-opus-5-6` is "Opus 5.6", and `default` is the tool's own default model. */
export function modelLabel(model: string): string {
  if (model === 'default') return 'Tool default';
  const [, name, major, minor] = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(model) ?? [];
  return name ? `${name[0]!.toUpperCase()}${name.slice(1)} ${major}.${minor}` : model;
}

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

const SIGN_IN: Record<'chatgpt' | 'gemini', string> = { chatgpt: 'codex login', gemini: 'agy login' };
const PLAN: Record<'chatgpt' | 'gemini', string> = { chatgpt: 'ChatGPT', gemini: 'Google' };

/** The status line of a ChatGPT or Gemini card, and the command to run when it isn't signed in. */
export function providerCard(s: ProviderStatus): { line: string; command: string | null } {
  if (s.provider === 'claude') throw new Error("Claude's card uses claudeStatusView");
  const p = s.provider;
  if (s.checkedAt === null) return { line: 'Checking…', command: null };
  switch (s.state) {
    case 'signed_in':
      return { line: s.detail ? `Signed in · ${s.detail}` : 'Signed in', command: null };
    case 'signed_out':
      return { line: 'Not signed in', command: SIGN_IN[p] };
    case 'wrong_method':
      return { line: `This sign-in bills the API. Sign in with your ${PLAN[p]} plan instead.`, command: SIGN_IN[p] };
    case 'unavailable':
      if (!s.installed) return { line: 'Not installed', command: null };
      return { line: s.detail ?? "Couldn't check the sign-in", command: null };
  }
}

/** The order with `p` moved one place (-1 up, 1 down); unchanged at either end. */
export function move<T>(order: readonly T[], p: T, delta: -1 | 1): T[] {
  const i = order.indexOf(p);
  return reorder(order, i, i + delta);
}

/** The order with the item at `from` moved to `to`; unchanged when either is out of range. */
export function reorder<T>(order: readonly T[], from: number, to: number): T[] {
  const next = [...order];
  if (from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Whether a provider card in Settings offers Sign in / Sign out buttons, plus an explanation when disabled. */
export function providerActions(s: ProviderStatus): { canLogin: boolean; canLogout: boolean; note: string | null } {
  if (!s.runnable) {
    return { canLogin: false, canLogout: false, note: 'Sign-in is disabled until Gemini can run inside a sandbox.' };
  }
  if (s.checkedAt === null || !s.installed) return { canLogin: false, canLogout: false, note: null };
  return {
    canLogin: s.state === 'signed_out' || s.state === 'wrong_method',
    canLogout: s.state === 'signed_in' || s.state === 'wrong_method',
    note: null,
  };
}

/**
 * Whether the app may enter the office, is still waiting for the initial sign-in checks, or is locked on the
 * mandatory Sign-In Gate until at least one runnable provider is signed in.
 */
export function onboardingState(providers: readonly ProviderStatus[]): 'checking' | 'locked' | 'ready' {
  const runnable = providers.filter((p) => p.runnable);
  if (runnable.some((p) => p.state === 'signed_in')) return 'ready';
  if (runnable.some((p) => p.checkedAt === null)) return 'checking';
  return 'locked';
}
