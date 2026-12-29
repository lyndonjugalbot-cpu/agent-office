import { randomBytes } from 'node:crypto';
import type { CookiesSetDetails } from 'electron';
import { ACCESS_COOKIE } from '../../server/src/api/guards.js';

/** The key the local API asks for: new at every launch, and held in memory only. */
export const newAccessKey = (): string => randomBytes(32).toString('base64url');

/**
 * Hands the key to the app's own window. Without an expiry it is a session cookie, which is never saved to disk, and
 * `httpOnly` keeps it from the page's scripts.
 */
export const accessCookie = (url: string, key: string): CookiesSetDetails => ({
  url, name: ACCESS_COOKIE, value: key, httpOnly: true, sameSite: 'strict',
});
