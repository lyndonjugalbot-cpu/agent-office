import { describe, it, expect, vi } from 'vitest';
import { EventBus } from '../../src/events/bus.js';

describe('EventBus', () => {
  it('size counts live subscriptions', () => {
    const bus = new EventBus();
    expect(bus.size).toBe(0);
    const off = bus.subscribe(() => {});
    bus.subscribe(() => {});
    expect(bus.size).toBe(2);
    off();
    off();
    expect(bus.size).toBe(1);
  });

  it('delivers to subscribers until unsubscribed', () => {
    const bus = new EventBus();
    const seen: string[] = [];
    const off = bus.subscribe((e) => seen.push(e.type));
    bus.emit({ type: 'roster.updated', roster: { available: true, error: null, updatedAt: null } });
    off();
    bus.emit({ type: 'roster.updated', roster: { available: false, error: 'x', updatedAt: null } });
    expect(seen).toEqual(['roster.updated']);
  });

  it('a throwing listener does not stop the others or throw out of emit', () => {
    const bus = new EventBus();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: string[] = [];
    bus.subscribe(() => {
      throw new Error('listener boom');
    });
    bus.subscribe((e) => seen.push(e.type));
    expect(() => bus.emit({ type: 'roster.updated', roster: { available: true, error: null, updatedAt: null } })).not.toThrow();
    expect(seen).toEqual(['roster.updated']);
    expect(err).toHaveBeenCalledTimes(1);
    expect(String(err.mock.calls[0]?.join(' '))).toContain('listener boom');
    err.mockRestore();
  });
});
