import { describe, expect, it } from 'vitest';
import type { CanUseTool, HookCallback, Options } from '@anthropic-ai/claude-agent-sdk';
import { CHEAP_TEST_MODEL } from '@agent-office/shared';
import { buildOptions, MAX_BUDGET_USD, SPIKE_SANDBOX } from '../../spike/options.js';

const hook: HookCallback = async () => ({});
const canUse: CanUseTool = async (_t, input) => ({ behavior: 'allow', updatedInput: input });
const where = { cwd: '/tmp/spike-root/project', env: { CLAUDE_CONFIG_DIR: '/tmp/spike-root/claude-config' } };

describe('SPIKE_SANDBOX', () => {
  it('contains no path at all, so it can ship verbatim', () => {
    expect(SPIKE_SANDBOX).not.toHaveProperty('filesystem');
    expect(JSON.stringify(SPIKE_SANDBOX)).not.toMatch(/\//);
    expect(SPIKE_SANDBOX).toEqual({ enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false });
  });
});

describe('buildOptions', () => {
  it('extra cannot override the model, the budget cap or the safety options', () => {
    const extra: Partial<Options> = {
      model: 'claude-opus-5-5',
      maxBudgetUsd: 99,
      disallowedTools: [],
      permissionMode: 'bypassPermissions',
      sandbox: { enabled: false },
      settingSources: ['user'],
      cwd: '/elsewhere',
    };
    const o = buildOptions(where, extra, hook, canUse);
    expect(o.model).toBe(CHEAP_TEST_MODEL);
    expect(o.maxBudgetUsd).toBe(MAX_BUDGET_USD);
    expect(o.disallowedTools).toEqual(['Agent', 'WebFetch', 'WebSearch']);
    expect(o.permissionMode).toBe('default');
    expect(o.sandbox).toEqual(SPIKE_SANDBOX);
    expect(o.settingSources).toEqual([]);
    expect(o.cwd).toBe(where.cwd);
    expect(o.canUseTool).toBe(canUse);
  });

  it('the PreToolUse matcher blocks on hook failure and takes the timeout from extra', () => {
    const o = buildOptions(where, { hooks: { PreToolUse: [{ hooks: [], timeout: 3600 }] } }, hook, canUse);
    expect(o.hooks?.PreToolUse).toEqual([{ hooks: [hook], timeout: 3600, onFailure: 'block' }]);
    const d = buildOptions(where, {}, hook, canUse);
    expect(d.hooks?.PreToolUse?.[0]?.onFailure).toBe('block');
    expect(d.hooks?.PreToolUse?.[0]?.timeout).toBeUndefined();
  });
});
