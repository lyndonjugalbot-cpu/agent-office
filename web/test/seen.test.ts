import { describe, expect, it } from 'vitest';
import { loadSeen, saveSeen } from '../src/state/seen';

const memory = (): Storage => {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
};

describe('seen alerts storage', () => {
  it('round-trips', () => {
    const s = memory();
    saveSeen({ 3: '2026-01-01T00:00:00Z' }, s);
    expect(loadSeen(s)).toEqual({ 3: '2026-01-01T00:00:00Z' });
  });
  it('is empty without storage or with bad data', () => {
    expect(loadSeen(null)).toEqual({});
    const s = memory();
    s.setItem('agent-office.seen-alerts', '{nope');
    expect(loadSeen(s)).toEqual({});
    s.setItem('agent-office.seen-alerts', '[1,2]');
    expect(loadSeen(s)).toEqual({});
  });
  it('survives a storage that throws', () => {
    const s = memory();
    s.getItem = () => { throw new Error('blocked'); };
    s.setItem = () => { throw new Error('blocked'); };
    expect(loadSeen(s)).toEqual({});
    expect(() => saveSeen({ 1: 'x' }, s)).not.toThrow();
  });
});
