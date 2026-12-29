import { expect, it } from 'vitest';
import { accessCookie, newAccessKey } from '../src/access-key.js';

it('makes a different 32-byte key each time', () => {
  expect(Buffer.from(newAccessKey(), 'base64url')).toHaveLength(32);
  expect(newAccessKey()).not.toBe(newAccessKey());
});

it('is a session cookie the page cannot read, for this server only', () => {
  // No expirationDate: a cookie with one would be saved to disk.
  expect(accessCookie('http://127.0.0.1:5000', 'k')).toEqual({
    url: 'http://127.0.0.1:5000', name: 'agent_office_key', value: 'k', httpOnly: true, sameSite: 'strict',
  });
});
