import type { ServerEvent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { PlanUsageStore, toPercent } from '../../src/claude/plan-usage.js';
import { EventBus } from '../../src/events/bus.js';
import type { RateLimitMessage } from '../../src/runner/engine.js';
import { openStore } from '../../src/store/store.js';

const msg = (o: Partial<RateLimitMessage>): RateLimitMessage => ({
  kind: 'rate_limit', status: 'allowed', rateLimitType: null, utilization: null, resetsAt: null, overage: false, ...o,
});
function setup(store = openStore(':memory:')) {
  const events = new EventBus();
  const emitted: ServerEvent[] = [];
  events.subscribe((e) => emitted.push(e));
  const plan = new PlanUsageStore({ store, events, now: () => new Date('2026-12-09T12:00:00Z') });
  return { store, plan, emitted };
}

describe('toPercent', () => {
  it('rounds and clamps', () => {
    expect(toPercent(0.42)).toBe(42);
    expect(toPercent(1.04)).toBe(100);
    expect(toPercent(-0.1)).toBe(0);
    expect(toPercent(NaN)).toBe(0);
    expect(toPercent(Infinity)).toBe(100);
    expect(toPercent(-Infinity)).toBe(0);
  });
});

describe('PlanUsageStore windows', () => {
  it('records, keeps and adds windows', () => {
    const { plan, emitted } = setup();
    plan.record(msg({ rateLimitType: 'five_hour', utilization: 0.42, resetsAt: 1765300000 }));
    expect(plan.view().windows.five_hour).toEqual({ utilization: 42, resetsAt: '2025-12-09T17:06:40.000Z' });
    expect(plan.view().updatedAt).toBe('2026-12-09T12:00:00.000Z');
    plan.record(msg({ rateLimitType: 'five_hour', status: 'allowed_warning' }));
    expect(plan.view().windows.five_hour!.utilization).toBe(42);
    expect(plan.view().windows.five_hour!.resetsAt).toBe('2025-12-09T17:06:40.000Z');
    plan.record(msg({ rateLimitType: 'seven_day', utilization: 0.18 }));
    expect(plan.view().windows.seven_day!.utilization).toBe(18);
    expect(plan.view().windows.seven_day!.resetsAt).toBeNull();
    plan.record(msg({ rateLimitType: null, utilization: 0.9 }));
    expect(Object.keys(plan.view().windows).sort()).toEqual(['five_hour', 'seven_day']);
    expect(emitted).toHaveLength(4);
    expect(emitted.every((e) => e.type === 'plan.usage')).toBe(true);
    expect(emitted[3]).toEqual({ type: 'plan.usage', usage: plan.view() });
  });
});

describe('PlanUsageStore malformed and special events', () => {
  it('ignores non-finite utilization and bad resetsAt', () => {
    const { plan } = setup();
    plan.record(msg({ rateLimitType: 'five_hour', utilization: NaN, resetsAt: 1765300000 }));
    expect(plan.view().windows).toEqual({});
    plan.record(msg({ rateLimitType: 'five_hour', utilization: 0.5 }));
    expect(() => plan.record(msg({ rateLimitType: 'five_hour', utilization: NaN, resetsAt: NaN }))).not.toThrow();
    expect(() => plan.record(msg({ rateLimitType: 'five_hour', resetsAt: 1e20 }))).not.toThrow();
    expect(plan.view().windows.five_hour).toEqual({ utilization: 50, resetsAt: null });
  });
  it('records rejected and overage events like any other', () => {
    const { plan, emitted } = setup();
    plan.record(msg({ status: 'rejected', rateLimitType: 'five_hour', utilization: 1, resetsAt: 1765300000 }));
    plan.record(msg({ overage: true, rateLimitType: 'seven_day', utilization: 0.3 }));
    expect(plan.view().windows.five_hour!.utilization).toBe(100);
    expect(plan.view().windows.seven_day!.utilization).toBe(30);
    expect(emitted).toHaveLength(2);
  });
});

describe('PlanUsageStore limit', () => {
  const t0 = new Date('2026-12-09T14:00:00Z');
  const t1 = new Date('2026-12-09T15:00:00Z');
  const t2 = new Date('2026-12-09T16:00:00Z');
  it('is never shortened', () => {
    const { plan } = setup();
    expect(plan.limit(t1)).toEqual(t1);
    expect(plan.limit(t0)).toEqual(t1);
    expect(plan.limitedUntil()).toEqual(t1);
    expect(plan.limit(t2)).toEqual(t2);
    expect(plan.view().limitedUntil).toBe(t2.toISOString());
  });
  it('persists, clears and survives junk', () => {
    const { store, plan } = setup();
    plan.limit(t1);
    expect(store.settings.get('limitedUntil')).toBe(t1.toISOString());
    expect(setup(store).plan.limitedUntil()).toEqual(t1);
    plan.clearLimit();
    expect(plan.limitedUntil()).toBeNull();
    expect(store.settings.get('limitedUntil')).toBe('');
    expect(setup(store).plan.limitedUntil()).toBeNull();
    store.settings.set('limitedUntil', 'garbage');
    expect(setup(store).plan.limitedUntil()).toBeNull();
  });
  it('an invalid time changes nothing and does not throw', () => {
    const { plan } = setup();
    expect(() => plan.limit(new Date(NaN))).not.toThrow();
    expect(plan.limitedUntil()).toBeNull();
    plan.limit(t1);
    expect(plan.limit(new Date(NaN))).toEqual(t1);
    expect(plan.limitedUntil()).toEqual(t1);
  });
  it('emits on every change', () => {
    const { plan, emitted } = setup();
    plan.limit(t1);
    plan.clearLimit();
    expect(emitted).toHaveLength(2);
  });
});
