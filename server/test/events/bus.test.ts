import { describe, it, expect } from 'vitest';
import { EventBus } from '../../src/events/bus.js';

describe('EventBus', () => {
  it('delivers to subscribers until unsubscribed', () => {
    const bus = new EventBus();
    const seen: string[] = [];
    const off = bus.subscribe((e) => seen.push(e.type));
    bus.emit({ type: 'roster.updated', roster: { available: true, error: null, updatedAt: null } });
    off();
    bus.emit({ type: 'roster.updated', roster: { available: false, error: 'x', updatedAt: null } });
    expect(seen).toEqual(['roster.updated']);
  });
});
