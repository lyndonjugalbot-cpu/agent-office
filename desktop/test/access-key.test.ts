import { expect, it } from 'vitest';
import { keyHeaders, newAccessKey, type WindowRequest } from '../src/access-key.js';

const APP = 'http://127.0.0.1:5000';
const request = (over: Partial<WindowRequest> = {}): WindowRequest => ({
  url: `${APP}/api/state`, webContentsId: 1, resourceType: 'xhr', frame: { origin: APP }, requestHeaders: { Accept: '*/*' }, ...over,
});
const key = (r: WindowRequest) => keyHeaders(r, APP, 'k').Cookie;

it('makes a different 32-byte key each time', () => {
  expect(Buffer.from(newAccessKey(), 'base64url')).toHaveLength(32);
  expect(newAccessKey()).not.toBe(newAccessKey());
});

it('adds the key to the window\'s own requests and keeps their other headers', () => {
  expect(keyHeaders(request(), APP, 'k')).toEqual({ Accept: '*/*', Cookie: 'agent_office_key=k' });
});

it('covers the live connection, and the page load that comes before the page has an address', () => {
  expect(key(request({ url: 'ws://127.0.0.1:5000/ws', resourceType: 'webSocket' }))).toBe('agent_office_key=k');
  expect(key(request({ url: `${APP}/`, resourceType: 'mainFrame', frame: { origin: 'null' } }))).toBe('agent_office_key=k');
});

it('never sends the key to another server, another port included', () => {
  for (const url of ['http://127.0.0.1:5001/x.png', 'http://localhost:5000/api/state', 'https://example.com/', 'ws://127.0.0.1:5001/ws', 'data:,x']) {
    expect(keyHeaders(request({ url }), APP, 'k')).toEqual({ Accept: '*/*' });
  }
});

it('never adds the key for a page that is not the app, or a request no window made', () => {
  expect(key(request({ frame: { origin: 'https://example.com' } }))).toBeUndefined();
  expect(key(request({ frame: null }))).toBeUndefined();
  expect(key(request({ webContentsId: undefined }))).toBeUndefined();
});
