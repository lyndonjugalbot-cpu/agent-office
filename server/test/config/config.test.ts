import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appPaths, blockedRoots, ensureAppDirs } from '../../src/config/paths.js';
import { REMOVED_KEY_LOG, removeStoredApiKey } from '../../src/config/config-file.js';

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
      reviewsDir: join(tmp, '.agent-office-reviews'), // not inside root, which no agent may read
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
  it('ensureAppDirs succeeds on win32 without throwing on POSIX chmod', () => {
    const p = appPaths(tmp);
    expect(() => ensureAppDirs(p, 'win32')).not.toThrow();
    expect(existsSync(p.root)).toBe(true);
    expect(existsSync(p.claudeConfigDir)).toBe(true);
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

describe('removeStoredApiKey', () => {
  it('removes the key, keeps the rest, and the file is 0600', () => {
    const p = appPaths(tmp);
    ensureAppDirs(p);
    writeFileSync(p.config, '{"apiKey":"k","other":1}');
    chmodSync(p.config, 0o644);
    expect(removeStoredApiKey(p)).toBe(true);
    expect(JSON.parse(readFileSync(p.config, 'utf8'))).toEqual({ other: 1 });
    expect(statSync(p.config).mode & 0o777).toBe(0o600);
  });
  it('returns false and leaves the file alone when there is no key', () => {
    const p = appPaths(tmp);
    ensureAppDirs(p);
    writeFileSync(p.config, '{}');
    expect(removeStoredApiKey(p)).toBe(false);
    expect(readFileSync(p.config, 'utf8')).toBe('{}');
  });
  it('returns false for a missing file', () => {
    expect(removeStoredApiKey(appPaths(tmp))).toBe(false);
  });
  it('leaves a file that is not JSON unchanged (P22)', () => {
    const p = appPaths(tmp);
    ensureAppDirs(p);
    writeFileSync(p.config, 'not json');
    expect(removeStoredApiKey(p)).toBe(false);
    expect(readFileSync(p.config, 'utf8')).toBe('not json');
  });
  it('has the log line', () => {
    expect(REMOVED_KEY_LOG).toBe('Removed the stored API key: Agent Office now runs on your Claude subscription.');
  });
});
