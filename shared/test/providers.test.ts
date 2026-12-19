import { describe, expect, it } from 'vitest';
import { HireBody, PROVIDER_TURN_CAP, SettingsPutBody, isModelOf, isProviderOrder } from '../src/index.js';

describe('providers in shared', () => {
  it('hires a Claude agent by default, with the model left to the server', () => {
    const b = HireBody.parse({ slug: 'x' });
    expect(b.provider).toBe('claude');
    expect(b.model).toBeUndefined();
  });
  it('refuses a model of another provider', () => {
    expect(HireBody.safeParse({ slug: 'x', provider: 'chatgpt', model: 'claude-opus-5-5' }).success).toBe(false);
  });
  it('takes a provider\'s own model', () => {
    expect(HireBody.parse({ slug: 'x', provider: 'gemini', model: 'default' }).model).toBe('default');
  });
  it('knows a full fallback order', () => {
    expect(isProviderOrder(['gemini', 'claude', 'chatgpt'])).toBe(true);
    expect(isProviderOrder(['claude', 'claude', 'gemini'])).toBe(false);
    expect(isProviderOrder(['claude'])).toBe(false);
    expect(isProviderOrder('claude')).toBe(false);
  });
  it('refuses a partial order in Settings', () => {
    expect(SettingsPutBody.safeParse({ providerOrder: ['claude', 'chatgpt'] }).success).toBe(false);
    expect(SettingsPutBody.safeParse({ providerOrder: ['chatgpt', 'gemini', 'claude'] }).success).toBe(true);
  });
  it('matches models to providers', () => {
    expect(isModelOf('claude', 'default')).toBe(false);
    expect(isModelOf('chatgpt', 'default')).toBe(true);
    expect(isModelOf('claude', 'claude-haiku-5-5')).toBe(true);
  });
});

describe('the step cap', () => {
  it('stops ChatGPT and Gemini runs after 60 tool steps', () => {
    expect(PROVIDER_TURN_CAP).toBe(60);
  });
});
