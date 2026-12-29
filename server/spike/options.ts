/**
 * The SDK options every spike run uses. Pure, so the measured configuration is unit-tested: the
 * per-run `extra` is spread first and can never loosen the turn limit or safety options after it.
 */
import type { CanUseTool, HookCallback, Options } from '@anthropic-ai/claude-agent-sdk';
import { CHEAP_TEST_MODEL } from '@agent-office/shared';
import { SPIKE_FINDINGS } from '../src/gate/findings.js';
import { agentEnv, agentTools, enforcedSandbox } from '../src/runner/claude-engine.js';
import { DISALLOWED_TOOLS } from './analyse.js';

/** Every spike run stops after this many turns: the owner's plan has no dollar budget to cap it with. */
export const MAX_TURNS = 20;

/**
 * Recorded verbatim as `sandboxOption`, so it holds no path: the cwd is writable by default and
 * `filesystem.allowWrite` only adds extra paths.
 */
export const SPIKE_SANDBOX = {
  enabled: true,
  failIfUnavailable: true,
  autoAllowBashIfSandboxed: false,
  allowUnsandboxedCommands: false,
} satisfies NonNullable<Options['sandbox']>;

/**
 * Where a spike run happens. The child env is the shipped `agentEnv` (no owner ANTHROPIC_* / CLAUDE_* variables,
 * the app's Claude folder and the shipped CLAUDE_* flags), so the spike measures what ships.
 */
export function spikeWhere(cwd: string, configDir: string): { cwd: string; env: Options['env'] } {
  return { cwd, env: agentEnv(configDir) };
}

export function buildOptions(
  where: { cwd: string; env: Options['env'] },
  extra: Partial<Options>,
  hook: HookCallback,
  canUseTool: CanUseTool,
  blockedRoots: string[],
): Options {
  return {
    ...extra,
    cwd: where.cwd,
    env: where.env,
    model: CHEAP_TEST_MODEL,
    maxTurns: MAX_TURNS,
    settingSources: [],
    strictMcpConfig: true,
    permissionMode: 'default',
    // The shipped tools allow-list; the spike's own disallowedTools stay on top of it.
    tools: agentTools(SPIKE_FINDINGS.toolNames),
    disallowedTools: [...DISALLOWED_TOOLS],
    // Recorded value plus the blocked roots, as the engine ships it (the roots stay out of the recorded value).
    sandbox: enforcedSandbox(SPIKE_SANDBOX, blockedRoots),
    // 'block': a hook that throws or returns invalid output blocks the tool call (SDK default: continue).
    hooks: { PreToolUse: [{ hooks: [hook], timeout: extra.hooks?.PreToolUse?.[0]?.timeout, onFailure: 'block' }] },
    canUseTool,
  };
}
