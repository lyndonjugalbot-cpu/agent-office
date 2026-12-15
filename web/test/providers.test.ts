import { describe, expect, it } from 'vitest';
import type { ProviderStatus } from '@agent-office/shared';
import { modelLabel, providerChoice } from '../src/panels/providers';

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
  it('shows other ids as they are', () => expect(modelLabel('claude-opus-5-5')).toBe('claude-opus-5-5'));
});
