import { describe, expect, it } from 'vitest';
import type { ProviderStatus } from '@agent-office/shared';
import { modelLabel, move, onboardingState, providerActions, providerCard, providerChoice, reorder } from '../src/panels/providers';

const status = (o: Partial<ProviderStatus>): ProviderStatus => ({
  provider: 'chatgpt', installed: true, state: 'signed_in', detail: null, checkedAt: 't', runnable: true, ...o,
});

describe('providerChoice', () => {
  it('a provider whose engine is not here yet is coming soon, whatever else', () => {
    expect(providerChoice(status({ runnable: false }))).toEqual({ disabled: true, reason: 'Coming soon' });
    expect(providerChoice(status({ runnable: false, installed: false }))).toEqual({ disabled: true, reason: 'Coming soon' });
  });
  it('a runnable provider that is not installed or signed in can\'t be picked', () => {
    expect(providerChoice(status({ installed: false }))).toEqual({ disabled: true, reason: 'Not installed' });
    expect(providerChoice(status({ state: 'signed_out' }))).toEqual({ disabled: true, reason: 'Not signed in' });
    expect(providerChoice(status({ state: 'wrong_method' }))).toEqual({ disabled: true, reason: 'Not signed in' });
  });
  it('a provider not checked yet can be picked', () => expect(providerChoice(status({ checkedAt: null, installed: false, state: 'unavailable' }))).toEqual({ disabled: false, reason: null }));
  it('a signed-in runnable provider can be picked', () => expect(providerChoice(status({}))).toEqual({ disabled: false, reason: null }));
});

describe('modelLabel', () => {
  it('names the tool default', () => expect(modelLabel('default')).toBe('Tool default'));
  it.each([['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-5-6', 'Sonnet 5.6'], ['claude-haiku-5-5', 'Haiku 5.5']])('%s reads as %s', (id, name) =>
    expect(modelLabel(id)).toBe(name));
  it('shows any other id as it is', () => expect(modelLabel('gpt-x')).toBe('gpt-x'));
});

describe('providerCard', () => {
  it('shows a ChatGPT sign-in with its plan', () => expect(providerCard(status({ detail: 'ChatGPT plan' }))).toEqual({ line: 'Signed in · ChatGPT plan', command: null }));
  it('shows a signed-in provider without detail', () => expect(providerCard(status({}))).toEqual({ line: 'Signed in', command: null }));
  it('gives each provider its sign-in command', () => {
    expect(providerCard(status({ state: 'signed_out' }))).toEqual({ line: 'Not signed in', command: 'codex login' });
    expect(providerCard(status({ provider: 'gemini', state: 'signed_out' }))).toEqual({ line: 'Not signed in', command: 'agy login' });
  });
  it('flags an API-key sign-in', () =>
    expect(providerCard(status({ state: 'wrong_method' }))).toEqual({ line: 'This sign-in bills the API. Sign in with your ChatGPT plan instead.', command: 'codex login' }));
  it('tells a missing tool from one it couldn\'t check', () => {
    expect(providerCard(status({ installed: false, state: 'unavailable' }))).toEqual({ line: 'Not installed', command: null });
    expect(providerCard(status({ provider: 'gemini', state: 'unavailable', detail: 'Antigravity has no sign-in check yet' })).line).toBe('Antigravity has no sign-in check yet');
    expect(providerCard(status({ state: 'unavailable' })).line).toBe("Couldn't check the sign-in");
  });
  it('says it is checking before the first check', () => expect(providerCard(status({ checkedAt: null })).line).toBe('Checking…'));
});

describe('reordering the fallback order', () => {
  const order = ['claude', 'chatgpt', 'gemini'] as const;
  it('moves one place up or down, and stays put at the ends', () => {
    expect(move([...order], 'claude', -1)).toEqual(['claude', 'chatgpt', 'gemini']);
    expect(move([...order], 'gemini', -1)).toEqual(['claude', 'gemini', 'chatgpt']);
    expect(move([...order], 'gemini', 1)).toEqual(['claude', 'chatgpt', 'gemini']);
  });
  it('drags from one place to another', () => expect(reorder([...order], 2, 0)).toEqual(['gemini', 'claude', 'chatgpt']));
});

describe('providerActions', () => {
  it('offers Sign in when signed out, Sign out when signed in, and both on wrong_method', () => {
    expect(providerActions(status({ state: 'signed_out' }))).toEqual({ canLogin: true, canLogout: false, note: null });
    expect(providerActions(status({ state: 'signed_in' }))).toEqual({ canLogin: false, canLogout: true, note: null });
    expect(providerActions(status({ state: 'wrong_method' }))).toEqual({ canLogin: true, canLogout: true, note: null });
  });
  it('offers neither before first check or when not installed', () => {
    expect(providerActions(status({ checkedAt: null, state: 'signed_out' }))).toEqual({ canLogin: false, canLogout: false, note: null });
    expect(providerActions(status({ installed: false, state: 'unavailable' }))).toEqual({ canLogin: false, canLogout: false, note: null });
  });
  it('disables sign-in with an explanation for coming-soon providers like Gemini', () => {
    const a = providerActions(status({ provider: 'gemini', runnable: false, state: 'signed_out' }));
    expect(a.canLogin).toBe(false);
    expect(a.canLogout).toBe(false);
    expect(a.note).toMatch(/sandbox/i);
  });
});

describe('onboardingState', () => {
  const claude = (o: Partial<ProviderStatus>) => status({ provider: 'claude', ...o });
  const chatgpt = (o: Partial<ProviderStatus>) => status({ provider: 'chatgpt', ...o });
  const gemini = (o: Partial<ProviderStatus>) => status({ provider: 'gemini', runnable: false, ...o });

  it('is ready as soon as any runnable provider is signed in', () => {
    expect(onboardingState([claude({ state: 'signed_in' }), chatgpt({ checkedAt: null, state: 'unavailable' }), gemini({ state: 'unavailable' })])).toBe('ready');
    expect(onboardingState([claude({ state: 'signed_out' }), chatgpt({ state: 'signed_in' }), gemini({ state: 'unavailable' })])).toBe('ready');
  });

  it('is checking while no runnable provider is signed in and a runnable provider has not been checked yet', () => {
    expect(onboardingState([claude({ state: 'signed_out' }), chatgpt({ checkedAt: null, state: 'unavailable' }), gemini({ state: 'unavailable' })])).toBe('checking');
  });

  it('is locked when all runnable providers have been checked and none is signed in (even if Gemini reads signed_in)', () => {
    expect(onboardingState([claude({ state: 'signed_out' }), chatgpt({ state: 'signed_out' }), gemini({ state: 'signed_in' })])).toBe('locked');
    expect(onboardingState([claude({ state: 'wrong_method' }), chatgpt({ installed: false, state: 'unavailable' }), gemini({ state: 'unavailable' })])).toBe('locked');
  });
});
