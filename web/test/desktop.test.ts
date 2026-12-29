import { describe, expect, it } from 'vitest';
import { backgroundBridge } from '../src/desktop';

describe('backgroundBridge', () => {
  it('is null in a browser, where there is no desktop app', () => {
    expect(backgroundBridge({})).toBeNull();
    expect(backgroundBridge(undefined)).toBeNull();
  });
  it('is null in a desktop app without background settings', () =>
    expect(backgroundBridge({ agentOfficeDesktop: { platform: 'darwin' } })).toBeNull());
  it('is what the desktop app offers', () => {
    const background = { get: () => null, set: () => null };
    expect(backgroundBridge({ agentOfficeDesktop: { platform: 'darwin', background } })).toBe(background);
  });
});
