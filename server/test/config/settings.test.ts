import { describe, expect, it, vi } from 'vitest';
import { createSettings } from '../../src/config/settings.js';
import { EventBus } from '../../src/events/bus.js';
import { openStore } from '../../src/store/store.js';

const claude = () => ({ state: 'signed_in' as const, email: null, plan: null, expiresAt: null, checkedAt: null, held: null });

function make() {
  const store = openStore(':memory:');
  const events = new EventBus();
  const seen: string[] = [];
  events.subscribe((e) => seen.push(e.type));
  const onLimitsChanged = vi.fn();
  const s = createSettings({ store, events, claude, providers: () => [], github: () => ({ state: 'unknown', login: null, code: null, url: null, error: null }), onLimitsChanged });
  return { store, s, seen, onLimitsChanged };
}

describe('the provider fallback order', () => {
  it('saves a new order, announces it and leaves the limits alone', () => {
    const { s, seen, onLimitsChanged } = make();
    expect(s.update({ providerOrder: ['gemini', 'claude', 'chatgpt'] }).providerOrder).toEqual(['gemini', 'claude', 'chatgpt']);
    expect(s.providerOrder()).toEqual(['gemini', 'claude', 'chatgpt']);
    expect(seen).toContain('settings.updated');
    expect(onLimitsChanged).not.toHaveBeenCalled();
  });
  it('falls back to the default when nothing, bad JSON or a partial order is stored', () => {
    const { store, s } = make();
    expect(s.providerOrder()).toEqual(['claude', 'chatgpt', 'gemini']);
    store.settings.set('providerOrder', 'not json');
    expect(s.providerOrder()).toEqual(['claude', 'chatgpt', 'gemini']);
    store.settings.set('providerOrder', '["claude"]');
    expect(s.view().providerOrder).toEqual(['claude', 'chatgpt', 'gemini']);
  });
});
