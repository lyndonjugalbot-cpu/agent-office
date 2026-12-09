import { describe, expect, it, vi } from 'vitest';
import { authCommand } from '../../src/claude/auth-cli.js';

describe('authCommand', () => {
  it('login', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-placeholder');
    const c = authCommand('login', { claudeConfigDir: '/x', binary: '/b/claude' });
    vi.unstubAllEnvs();
    expect(c.file).toBe('/b/claude');
    expect(c.args).toEqual(['auth', 'login', '--claudeai']);
    expect(c.env.CLAUDE_CONFIG_DIR).toBe('/x');
    expect(c.env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(c.banner).toBe("Signing in to Claude for Agent Office, in /x. Your browser will finish the sign-in on Anthropic's page.");
  });
  it('logout', () => {
    const c = authCommand('logout', { claudeConfigDir: '/x', binary: '/b/claude' });
    expect(c.args).toEqual(['auth', 'logout']);
    expect(c.banner).toBe('Signing out of Claude for Agent Office, in /x.');
  });
  it('throws without the binary', () => {
    expect(() => authCommand('login', { claudeConfigDir: '/x', binary: null })).toThrow(
      'The Claude Code binary bundled with the Agent SDK is missing. Run pnpm install.',
    );
  });
});
