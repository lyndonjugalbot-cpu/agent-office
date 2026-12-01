import { describe, expect, it } from 'vitest';
import type { CanUseTool, HookCallback, Options } from '@anthropic-ai/claude-agent-sdk';
import { CHEAP_TEST_MODEL } from '@agent-office/shared';
import { buildOptions, MAX_BUDGET_USD, SPIKE_SANDBOX, spikeWhere } from '../../spike/options.js';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { agentEnv, agentTools } from '../../src/runner/claude-engine.js';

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

describe('the spike measures what ships', () => {
  it('uses the shipped tools allow-list, which extra cannot override', () => {
    const o = buildOptions(where, { tools: ['Bash', 'Agent'] }, hook, canUse);
    expect(o.tools).toEqual(agentTools(SPIKE_FINDINGS.toolNames));
  });

  it('builds the child env with the shipped agentEnv', () => {
    const w = spikeWhere('/tmp/spike-root/project', 'sk-ant-spike-test', '/tmp/spike-root/claude-config');
    expect(w).toEqual({
      cwd: '/tmp/spike-root/project',
      env: agentEnv('sk-ant-spike-test', '/tmp/spike-root/claude-config'),
    });
    expect(w.env).toMatchObject({
      CLAUDE_CONFIG_DIR: '/tmp/spike-root/claude-config', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: '1', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
    });
  });
});
