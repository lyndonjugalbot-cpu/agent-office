import { describe, expect, it } from 'vitest';
import { isExternalHttpUrl, isLocalAppUrl } from '../src/navigation.js';

describe('desktop navigation guards', () => {
  const origin = 'http://127.0.0.1:41234';

  it('allows only same-origin URLs inside the Electron window', () => {
    expect(isLocalAppUrl('http://127.0.0.1:41234/', origin)).toBe(true);
    expect(isLocalAppUrl('http://127.0.0.1:41234/settings?tab=providers', origin)).toBe(true);
    expect(isLocalAppUrl('http://127.0.0.1:9999/', origin)).toBe(false);
    expect(isLocalAppUrl('https://claude.ai/login', origin)).toBe(false);
    expect(isLocalAppUrl('https://auth.openai.com/authorize', origin)).toBe(false);
    expect(isLocalAppUrl('file:///etc/passwd', origin)).toBe(false);
    expect(isLocalAppUrl('not a url', origin)).toBe(false);
  });

  it('opens only http/https external links in the system browser', () => {
    expect(isExternalHttpUrl('https://claude.ai/login')).toBe(true);
    expect(isExternalHttpUrl('http://example.com')).toBe(true);
    expect(isExternalHttpUrl('file:///etc/passwd')).toBe(false);
    expect(isExternalHttpUrl('javascript:alert(1)')).toBe(false);
  });
});
