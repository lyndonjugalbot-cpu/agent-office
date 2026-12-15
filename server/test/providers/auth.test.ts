import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AppError, ConflictError, ValidationError } from '../../src/errors.js';
import { ProviderAuthRunner, fakeProviderAuthRunner, providerAuthCommand } from '../../src/providers/auth.js';

function fakeBin(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'ao-auth-'));
  const file = join(dir, 'tool');
  writeFileSync(file, `#!/bin/sh\n${script}\n`);
  chmodSync(file, 0o755);
  return file;
}

describe('providerAuthCommand', () => {
  it('builds Claude login and logout using the bundled binary and isolated config dir', () => {
    const login = providerAuthCommand('claude', 'login', { claudeConfigDir: '/tmp/ao-claude', claudeBin: '/bin/claude', codexBin: null });
    expect(login.file).toBe('/bin/claude');
    expect(login.args).toEqual(['auth', 'login', '--claudeai']);
    expect(login.env.CLAUDE_CONFIG_DIR).toBe('/tmp/ao-claude');
    expect(login.env.ANTHROPIC_API_KEY).toBeUndefined();

    const logout = providerAuthCommand('claude', 'logout', { claudeConfigDir: '/tmp/ao-claude', claudeBin: '/bin/claude', codexBin: null });
    expect(logout.args).toEqual(['auth', 'logout']);
  });

  it('builds ChatGPT login and logout via codex with API keys stripped', () => {
    const prev = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'sk-should-be-stripped';
    try {
      const login = providerAuthCommand('chatgpt', 'login', { claudeConfigDir: '/tmp/ao-claude', claudeBin: null, codexBin: '/usr/local/bin/codex' });
      expect(login.file).toBe('/usr/local/bin/codex');
      expect(login.args).toEqual(['login']);
      expect(login.env.OPENAI_API_KEY).toBeUndefined();

      const logout = providerAuthCommand('chatgpt', 'logout', { claudeConfigDir: '/tmp/ao-claude', claudeBin: null, codexBin: '/usr/local/bin/codex' });
      expect(logout.args).toEqual(['logout']);
    } finally {
      if (prev === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prev;
    }
  });

  it('rejects Gemini (coming soon) and missing binaries with ValidationError', () => {
    expect(() => providerAuthCommand('gemini', 'login', { claudeConfigDir: '/tmp/c', claudeBin: '/bin/c', codexBin: '/bin/x' })).toThrow(ValidationError);
    expect(() => providerAuthCommand('chatgpt', 'login', { claudeConfigDir: '/tmp/c', claudeBin: '/bin/c', codexBin: null })).toThrow(ValidationError);
    expect(() => providerAuthCommand('claude', 'login', { claudeConfigDir: '/tmp/c', claudeBin: null, codexBin: '/bin/x' })).toThrow(ValidationError);
  });
});

describe('ProviderAuthRunner', () => {
  it('runs the provider command and resolves on exit 0', async () => {
    const ok = fakeBin('echo "signed in"; exit 0');
    const runner = new ProviderAuthRunner({ claudeConfigDir: '/tmp/c', claudeBin: () => ok, codexBin: () => ok });
    await expect(runner.run('chatgpt', 'login')).resolves.toBeUndefined();
  });

  it('surfaces the last error line as an AppError and redacts secrets when the CLI exits non-zero', async () => {
    const fail = fakeBin('echo "browser cancelled sk-ant-oat01-secret123" >&2; exit 1');
    const runner = new ProviderAuthRunner({ claudeConfigDir: '/tmp/c', claudeBin: () => fail, codexBin: () => fail });
    let caught: unknown;
    try {
      await runner.run('chatgpt', 'login');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as Error).message).toMatch(/browser cancelled \[redacted\]/);
    expect((caught as Error).message).not.toContain('sk-ant-oat01');
  });

  it('rejects a second concurrent auth action for the same provider with ConflictError', async () => {
    const slow = fakeBin('sleep 0.3; exit 0');
    const runner = new ProviderAuthRunner({ claudeConfigDir: '/tmp/c', claudeBin: () => slow, codexBin: () => slow });
    const first = runner.run('chatgpt', 'login');
    await expect(runner.run('chatgpt', 'login')).rejects.toThrow(ConflictError);
    await first;
    // After the first finishes, another action can run.
    await expect(runner.run('chatgpt', 'logout')).resolves.toBeUndefined();
  });

  it('fakeProviderAuthRunner rejects gemini and invokes callback for runnable providers', async () => {
    const onAction = vi.fn();
    const fake = fakeProviderAuthRunner(onAction);
    await fake.run('claude', 'login');
    await fake.run('chatgpt', 'logout');
    expect(onAction).toHaveBeenCalledWith('claude', 'login');
    expect(onAction).toHaveBeenCalledWith('chatgpt', 'logout');
    await expect(fake.run('gemini', 'login')).rejects.toThrow(ValidationError);
  });
});
