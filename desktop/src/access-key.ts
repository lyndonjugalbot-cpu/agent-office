import { randomBytes } from 'node:crypto';
import type { OnBeforeSendHeadersListenerDetails, Session } from 'electron';
import { ACCESS_COOKIE } from '../../server/src/api/guards.js';

/** The key the local API asks for: new at every launch, and held in memory only. */
export const newAccessKey = (): string => randomBytes(32).toString('base64url');

export type WindowRequest = Pick<OnBeforeSendHeadersListenerDetails, 'url' | 'webContentsId' | 'resourceType' | 'requestHeaders'>
  & { frame?: { origin: string } | null };

/** A request's headers, with the key added when the app's own page asks the app's own server, and unchanged otherwise. */
export function keyHeaders(r: WindowRequest, serverUrl: string, key: string): Record<string, string> {
  const server = new URL(serverUrl);
  const to = new URL(r.url);
  const toServer = to.host === server.host && (to.protocol === 'http:' || to.protocol === 'ws:');
  // The window's own page load starts from a blank page, so only that one has no origin to check.
  const fromApp = r.webContentsId !== undefined && (r.resourceType === 'mainFrame' || r.frame?.origin === server.origin);
  return toServer && fromApp ? { ...r.requestHeaders, Cookie: `${ACCESS_COOKIE}=${key}` } : r.requestHeaders;
}

/**
 * Gives the key to the app's own window. It is added to each request here rather than stored as a cookie: a stored one
 * is lost if Chromium's network process restarts, and is sent to every port on this computer.
 */
export function giveKeyToWindow(session: Session, serverUrl: string, key: string): void {
  session.webRequest.onBeforeSendHeaders((details, callback) => callback({ requestHeaders: keyHeaders(details, serverUrl, key) }));
}
