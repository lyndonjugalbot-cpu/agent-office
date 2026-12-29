import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { ACCESS_COOKIE } from '../../src/api/guards.js';
import { buildServer } from '../../src/api/server.js';
import { createApp, type AppDeps } from '../../src/app.js';
import { FakeEngine } from '../../src/runner/fake-engine.js';

const PORT = 7420;
const KEY = 'test-access-key';
const WITH_KEY = `agent_office_key=${KEY}`;

let base: string;
let webDist: string;
let deps: AppDeps;
let s: FastifyInstance;

const call = (url: string, cookie?: string, method: 'GET' | 'POST' = 'GET') =>
  s.inject({
    method, url,
    headers: { host: `localhost:${PORT}`, 'content-type': 'application/json', ...(cookie !== undefined ? { cookie } : {}) },
    ...(method === 'POST' ? { payload: '{}' } : {}),
  });

/** Opens /ws on a real port: 'open', or the status the upgrade was refused with. */
async function openWs(cookie?: string): Promise<'open' | number> {
  const live = await buildServer(deps, { port: 0, dev: false, accessKey: KEY });
  await live.listen({ host: '127.0.0.1', port: 0 });
  const { port } = live.server.address() as AddressInfo;
  try {
    return await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, cookie === undefined ? {} : { headers: { cookie } });
      ws.once('open', () => { ws.close(); resolve('open'); });
      ws.once('unexpected-response', (_req, res) => { resolve(res.statusCode ?? 0); ws.terminate(); });
      ws.once('error', reject);
    });
  } finally {
    await live.close();
  }
}

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'ao-key-'));
  webDist = join(base, 'web');
  for (const d of [webDist, join(base, 'app'), join(base, 'real')]) mkdirSync(d);
  writeFileSync(join(webDist, 'index.html'), '<title>office</title>');
  deps = createApp({ home: join(base, 'app'), realHome: join(base, 'real'), engine: new FakeEngine([]) });
  s = await buildServer(deps, { port: PORT, dev: false, webDist, accessKey: KEY });
});
afterEach(async () => {
  await s.close();
  deps.store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('access key', () => {
  it('is carried by one named cookie', () => expect(ACCESS_COOKIE).toBe('agent_office_key'));

  it.each(['/api/state', '/api/state?x=1', '/%61pi/state'])('refuses %s without the key', async (url) => {
    const r = await call(url);
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ error: 'Not allowed' });
  });

  it('refuses an approval without the key', async () => {
    expect((await call('/api/approvals/1', undefined, 'POST')).statusCode).toBe(401);
  });

  it.each(['', 'agent_office_key=', 'agent_office_key=wrong', `other=${KEY}`, `xagent_office_key=${KEY}`])(
    'refuses the cookie "%s"', async (cookie) => expect((await call('/api/state', cookie)).statusCode).toBe(401));

  it('accepts the key, alone or among other cookies', async () => {
    expect((await call('/api/state', WITH_KEY)).statusCode).toBe(200);
    expect((await call('/api/state', `a=1; ${WITH_KEY}; b=2`)).statusCode).toBe(200);
  });

  it('serves the page without the key: it holds no data', async () => {
    for (const url of ['/', '/settings']) {
      const r = await call(url);
      expect(r.statusCode).toBe(200);
      expect(r.body).toContain('office');
    }
  });

  it('refuses the WebSocket without the key and opens it with the key', async () => {
    expect(await openWs()).toBe(401);
    expect(await openWs('agent_office_key=wrong')).toBe(401);
    expect(await openWs(WITH_KEY)).toBe('open');
  });

  it('changes nothing when no key is set', async () => {
    await s.close();
    s = await buildServer(deps, { port: PORT, dev: false });
    expect((await call('/api/state')).statusCode).toBe(200);
  });
});
