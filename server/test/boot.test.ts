import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { startOfficeServer } from '../src/boot.js';

describe('startOfficeServer', () => {
  it('binds loopback port 0, serves /api/state, and releases its lockfile on close', async () => {
    const home = mkdtempSync(join(tmpdir(), 'ao-boot-'));
    const srv = await startOfficeServer({
      port: 0,
      dev: false,
      home,
      syncRosterOnStart: false,
      engine: { async *run() {} },
    });
    try {
      expect(srv.port).toBeGreaterThan(0);
      expect(srv.url).toBe(`http://127.0.0.1:${srv.port}`);
      expect(existsSync(join(home, '.agent-office', 'server.lock'))).toBe(true);
      const res = await fetch(`${srv.url}/api/state`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { team: unknown[]; departments: unknown[] };
      expect(Array.isArray(body.team)).toBe(true);
      expect(Array.isArray(body.departments)).toBe(true);
    } finally {
      await srv.close();
    }
    expect(existsSync(join(home, '.agent-office', 'server.lock'))).toBe(false);

    // A second start against the same home succeeds once the first closed.
    const second = await startOfficeServer({
      port: 0,
      dev: false,
      home,
      syncRosterOnStart: false,
      engine: { async *run() {} },
    });
    await second.close();
  });

  it('requires the access key it was given, and never logs or exports it', async () => {
    const key = 'boot-access-key';
    const logs = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const home = mkdtempSync(join(tmpdir(), 'ao-boot-'));
    const srv = await startOfficeServer({
      port: 0, dev: false, home, syncRosterOnStart: false, engine: { async *run() {} }, accessKey: key,
    });
    try {
      expect((await fetch(`${srv.url}/api/state`)).status).toBe(401);
      expect((await fetch(`${srv.url}/api/state`, { headers: { cookie: `agent_office_key=${key}` } })).status).toBe(200);
    } finally {
      await srv.close();
    }
    expect(srv.url).not.toContain(key);
    expect(JSON.stringify(process.env)).not.toContain(key);
    expect(JSON.stringify(logs.map((l) => l.mock.calls))).not.toContain(key);
    vi.restoreAllMocks();
  });
});
