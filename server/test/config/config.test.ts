import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appPaths, blockedRoots, ensureAppDirs } from '../../src/config/paths.js';
import { readApiKey, writeApiKey } from '../../src/config/api-key.js';

let tmp: string;
const savedHome = process.env.AGENT_OFFICE_HOME;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ao-cfg-'));
});
afterEach(() => {
  if (savedHome === undefined) delete process.env.AGENT_OFFICE_HOME;
  else process.env.AGENT_OFFICE_HOME = savedHome;
});

describe('paths', () => {
  it('honours AGENT_OFFICE_HOME', () => {
    process.env.AGENT_OFFICE_HOME = tmp;
    expect(appPaths().root).toBe(join(tmp, '.agent-office'));
  });
  it('derives all paths from root', () => {
    const p = appPaths(tmp);
    const root = join(tmp, '.agent-office');
    expect(p).toEqual({
      root,
      db: join(root, 'office.db'),
      config: join(root, 'config.json'),
      rosterDir: join(root, 'roster', 'agency-agents'),
      claudeConfigDir: join(root, 'claude'),
    });
  });
  it('ensureAppDirs creates 0700 dirs and is idempotent', () => {
    const p = appPaths(tmp);
    ensureAppDirs(p);
    ensureAppDirs(p);
    for (const d of [p.root, join(p.root, 'roster'), p.claudeConfigDir]) {
      expect(statSync(d).mode & 0o777).toBe(0o700);
    }
    expect(existsSync(p.rosterDir)).toBe(false);
  });
});

describe('blockedRoots (R31)', () => {
  it('is the app root plus the real home\'s Claude settings', () => {
    const p = appPaths(join(tmp, 'app-base'));
    const real = join(tmp, 'real-home');
    expect(blockedRoots(p, real)).toEqual([p.root, join(real, '.claude'), join(real, '.claude.json')]);
  });
  it('defaults to the OS home, never AGENT_OFFICE_HOME', () => {
    process.env.AGENT_OFFICE_HOME = tmp;
    const p = appPaths();
    expect(blockedRoots(p)).toEqual([join(tmp, '.agent-office'), join(homedir(), '.claude'), join(homedir(), '.claude.json')]);
  });
});

describe('api key', () => {
  it('writeApiKey is 0600 and round-trips', () => {
    const p = appPaths(tmp);
    ensureAppDirs(p);
    writeApiKey(p, 'k');
    expect(statSync(p.config).mode & 0o777).toBe(0o600);
    expect(readApiKey(p)).toBe('k');
    expect(JSON.parse(readFileSync(p.config, 'utf8'))).toEqual({ apiKey: 'k' });
  });
  it('overwrites an existing wide-open file with 0600', () => {
    const p = appPaths(tmp);
    ensureAppDirs(p);
    writeFileSync(p.config, '{}');
    chmodSync(p.config, 0o644);
    writeApiKey(p, 'k2');
    expect(statSync(p.config).mode & 0o777).toBe(0o600);
    expect(readApiKey(p)).toBe('k2');
  });
  it('writeApiKey creates missing dirs', () => {
    const p = appPaths(tmp);
    writeApiKey(p, 'k');
    expect(readApiKey(p)).toBe('k');
  });
  it('is null when missing', () => {
    expect(readApiKey(appPaths(tmp))).toBeNull();
  });
  it.each(['not json', '{}', '{"apiKey":""}', '{"apiKey":5}', 'null', '[]'])('is null for malformed content %s', (c) => {
    const p = appPaths(tmp);
    ensureAppDirs(p);
    writeFileSync(p.config, c);
    expect(readApiKey(p)).toBeNull();
  });
});
