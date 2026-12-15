import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ClaudeView } from '@agent-office/shared';
import { ProviderStatuses, agyProbe, codexProbe, fakeProviderProbes, parseCodexLoginStatus, pathLookupCommand, pickPathCandidate, type ProviderReading } from '../../src/providers/status.js';

const claude: ClaudeView = { state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null, checkedAt: '2026-12-15T00:00:00.000Z', held: null };

describe('parseCodexLoginStatus', () => {
  it('reads a ChatGPT sign-in', () => expect(parseCodexLoginStatus(0, 'Logged in using ChatGPT\n')).toEqual({ installed: true, state: 'signed_in', detail: 'ChatGPT plan' }));
  it('reads an API-key sign-in as the wrong method', () => expect(parseCodexLoginStatus(0, 'Logged in using an API key').state).toBe('wrong_method'));
  it('reads a failed status as signed out', () => expect(parseCodexLoginStatus(1, 'Not logged in').state).toBe('signed_out'));
  it('reads a timeout as unavailable', () => expect(parseCodexLoginStatus(null, '').state).toBe('unavailable'));
});

describe('the probes', () => {
  it('Gemini without agy is not installed', async () => expect((await agyProbe(null)()).installed).toBe(false));
  it('Gemini with agy is installed but has no sign-in check', async () =>
    expect(await agyProbe('/bin/echo')()).toEqual({ installed: true, state: 'unavailable', detail: 'Antigravity has no sign-in check yet' }));
  it('a hanging codex times out as unavailable', async () => {
    const hang = join(mkdtempSync(join(tmpdir(), 'ao-codex-')), 'codex');
    writeFileSync(hang, '#!/bin/sh\nsleep 30\n');
    chmodSync(hang, 0o755);
    const start = Date.now();
    expect((await codexProbe(hang, 300)()).state).toBe('unavailable');
    expect(Date.now() - start).toBeLessThan(2000);
  });
  it('re-resolves the binary getter on each check so newly installed codex is detected', async () => {
    let bin: string | null = null;
    const probe = codexProbe(() => bin);
    expect((await probe()).installed).toBe(false);
    const ok = join(mkdtempSync(join(tmpdir(), 'ao-codex-ok-')), 'codex');
    writeFileSync(ok, '#!/bin/sh\necho "Logged in using ChatGPT"\n');
    chmodSync(ok, 0o755);
    bin = ok;
    expect(await probe()).toEqual({ installed: true, state: 'signed_in', detail: 'ChatGPT plan' });
  });
  it('picks where.exe on win32 and which on POSIX for path lookup', () => {
    expect(pathLookupCommand('codex', 'win32')).toEqual({ file: 'where.exe', args: ['codex'] });
    expect(pathLookupCommand('codex', 'darwin')).toEqual({ file: 'which', args: ['codex'] });
  });
  it('prefers .exe/.cmd over extensionless POSIX npm shims on win32', () => {
    const out = 'C:\\Users\\a\\AppData\\Roaming\\npm\\codex\r\nC:\\Users\\a\\AppData\\Roaming\\npm\\codex.cmd\r\n';
    expect(pickPathCandidate(out, 'win32')).toBe('C:\\Users\\a\\AppData\\Roaming\\npm\\codex.cmd');
    expect(pickPathCandidate('/usr/local/bin/codex\n', 'darwin')).toBe('/usr/local/bin/codex');
  });
});

describe('ProviderStatuses', () => {
  it('lists all three in order, with Claude and ChatGPT runnable', async () => {
    const s = new ProviderStatuses({ probes: fakeProviderProbes() });
    await s.check('chatgpt');
    await s.check('gemini');
    const all = s.statuses(claude);
    expect(all.map((x) => x.provider)).toEqual(['claude', 'chatgpt', 'gemini']);
    expect(all.map((x) => x.runnable)).toEqual([true, true, false]);
    expect(all[0]).toMatchObject({ installed: true, state: 'signed_in', detail: 'you@example.com · Max plan' });
    expect(all[1]).toMatchObject({ installed: true, state: 'signed_in' });
    expect(all[1].checkedAt).not.toBeNull();
  });
  it('fake ChatGPT can be signed out with an override file (e2e)', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ao-fake-')), 'fake-chatgpt');
    const s = new ProviderStatuses({ probes: fakeProviderProbes(file) });
    await s.check('chatgpt');
    expect(s.signedIn('chatgpt')).toBe(true);
    writeFileSync(file, 'signed_out');
    await s.check('chatgpt');
    expect(s.signedIn('chatgpt')).toBe(false);
  });
  it('shows a provider as not checked until its first check', () => {
    const s = new ProviderStatuses({ probes: fakeProviderProbes() });
    expect(s.statuses(claude)[1].checkedAt).toBeNull();
  });
  it('calls onChange only when a reading changes', async () => {
    let reading: ProviderReading = { installed: true, state: 'signed_out', detail: null };
    const onChange = vi.fn();
    const s = new ProviderStatuses({ probes: { chatgpt: async () => reading, gemini: async () => reading }, onChange });
    await s.check('chatgpt');
    await s.check('chatgpt');
    reading = { installed: true, state: 'signed_in', detail: 'ChatGPT plan' };
    await s.check('chatgpt');
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe('ProviderStatuses.signedIn', () => {
  it('is true only once a check read the provider as signed in', async () => {
    let state: 'signed_in' | 'signed_out' = 'signed_in';
    const st = new ProviderStatuses({ probes: { chatgpt: async () => ({ installed: true, state, detail: null }), gemini: agyProbe(null) } });
    expect(st.signedIn('chatgpt')).toBe(false); // not checked yet
    await st.check('chatgpt');
    expect(st.signedIn('chatgpt')).toBe(true);
    state = 'signed_out';
    await st.check('chatgpt');
    expect(st.signedIn('chatgpt')).toBe(false);
    expect(st.state('chatgpt')).toBe('signed_out');
    await st.check('gemini');
    expect(st.signedIn('gemini')).toBe(false);
  });
});
