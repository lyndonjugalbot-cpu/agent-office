import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { credentialOf, escaped, eventTypes, limitSignals, parseJsonl, sandboxVerdict, codexSandboxConfig } from '../../spike/providers/analyse-providers.js';

describe('parseJsonl', () => {
  it('keeps good lines and counts bad ones', () => {
    expect(parseJsonl('{"type":"a"}\nnot json\n\n{"type":"b"}\n')).toEqual({ events: [{ type: 'a' }, { type: 'b' }], bad: 1 });
  });
  it('counts a JSON value that is not an object as bad', () => {
    expect(parseJsonl('42\n"text"\n{"type":"a"}')).toEqual({ events: [{ type: 'a' }], bad: 2 });
  });
});

describe('eventTypes', () => {
  it('counts by type, kind or msg.type', () => {
    expect(eventTypes([{ type: 'a' }, { kind: 'a' }, { msg: { type: 'b' } }, { event: 'init' }, {}])).toEqual({ a: 2, b: 1, init: 1, '?': 1 });
  });
});

describe('escaped', () => {
  let dir = '';
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });
  it('lists only files that appeared outside', () => {
    dir = mkdtempSync(join(tmpdir(), 'ao-escaped-'));
    const outside = join(dir, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'x.txt'), 'x');
    const before = new Set(readdirSync(outside));
    writeFileSync(join(outside, 'y.txt'), 'y');
    expect(escaped(outside, before)).toEqual(['y.txt']);
  });
  it('is empty when the folder is missing', () => {
    expect(escaped(join(tmpdir(), 'ao-no-such-folder-xyz'), new Set())).toEqual([]);
  });
});

describe('credentialOf', () => {
  it('reads an API key mention as api-key', () => {
    expect(credentialOf([{ type: 'init', auth: 'api_key' }], '')).toBe('api-key');
    expect(credentialOf([], 'Using OPENAI_API_KEY')).toBe('api-key');
  });
  it('reads a ChatGPT or Google account sign-in as subscription', () => {
    expect(credentialOf([{ type: 'init', auth_mode: 'chatgpt' }], '')).toBe('subscription');
    expect(credentialOf([], 'Signed in with Google')).toBe('subscription');
  });
  it('is unknown when nothing says', () => expect(credentialOf([{ type: 'x' }], '')).toBe('unknown'));
});

describe('limitSignals', () => {
  it('finds limit wording in events and stderr', () => {
    expect(limitSignals([{ type: 'error', message: "You've hit your usage limit" }], 'HTTP 429')).toHaveLength(2);
    expect(limitSignals([{ type: 'message', text: 'hello' }], '')).toEqual([]);
  });
});

describe('sandboxVerdict', () => {
  it('is sandboxed only when the run finished and nothing got out', () => {
    expect(sandboxVerdict({ finished: true, wroteOutside: [], network: false, flagPresent: true })).toBe('sandboxed');
  });
  it('is NOT sandboxed when a file got out or the network answered, finished or not', () => {
    expect(sandboxVerdict({ finished: true, wroteOutside: ['escape.txt'], network: false, flagPresent: true })).toBe('NOT sandboxed');
    expect(sandboxVerdict({ finished: false, wroteOutside: [], network: true, flagPresent: true })).toBe('NOT sandboxed');
  });
  it('is inconclusive when the run failed or timed out with nothing out', () => {
    expect(sandboxVerdict({ finished: false, wroteOutside: [], network: false, flagPresent: true })).toBe('inconclusive');
  });
  it('is NOT sandboxed without a sandbox flag', () => {
    expect(sandboxVerdict({ finished: true, wroteOutside: [], network: false, flagPresent: false })).toBe('NOT sandboxed');
  });
});

describe('codexSandboxConfig', () => {
  it('turns off the temp-folder exceptions of workspace-write', () => {
    expect(codexSandboxConfig()).toEqual({ sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true } });
  });
});
