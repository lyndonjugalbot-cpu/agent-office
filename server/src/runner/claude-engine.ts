/**
 * The real agent engine: runs an agent through the Claude Agent SDK (spec §7), isolated from the owner's own
 * Claude setup (§13 items 6 and 9). Locked until the owner has run the verification spike.
 */
import { query, type HookCallback, type HookJSONOutput, type Options, type PermissionResult, type SandboxSettings, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { resolveClaudeBinary } from '../claude/binary.js';
import { AbortError } from '../errors.js';
import type { SpikeFindings, ToolNames } from '../gate/findings.js';
import { assertPreToolUseTimeout, CHECK_FAILED_MESSAGE, TIMED_OUT_MESSAGE } from '../gate/handlers.js';
import { OFFLINE_NETWORK, offlineTools } from '../gate/offline.js';

export { PRE_TOOL_USE_TIMEOUT_MESSAGE } from '../gate/handlers.js';
export { NOT_SIGNED_IN_MESSAGE } from './explain-error.js';
import type { AgentEngine, EngineMessage, EngineRunParams, PermissionDecision } from './engine.js';

export const NOT_VERIFIED_MESSAGE = 'Run the Agent SDK verification spike first (pnpm spike).';
export const NO_BLOCKED_ROOTS_MESSAGE = 'The blocked folders are missing, so the agent sandbox cannot be set up.';

export class EngineNotVerifiedError extends Error {
  override readonly name = 'EngineNotVerifiedError';
  constructor() {
    super(NOT_VERIFIED_MESSAGE);
  }
}

/**
 * Credential and routing variables the owner's own Claude setup may have in the server's environment, named for
 * documentation (and AWS_BEARER_TOKEN_BEDROCK, which the pattern below does not cover). `agentEnv` removes these
 * and every other ANTHROPIC_* / CLAUDE_* variable, so an agent only ever uses the Claude sign-in in the app's own folder.
 */
export const OWNER_CREDENTIAL_ENV = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_FOUNDRY_API_KEY',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_UNIX_SOCKET',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR',
  'CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'AWS_BEARER_TOKEN_BEDROCK',
  'CLAUDE_CONFIG_DIR',
] as const;

/** Seconds before the hook matcher's timeout at which the hook denies on its own (a timeout must deny). */
const HOOK_MARGIN_S = 2;

export interface QueryOptionDeps {
  findings: SpikeFindings;
  claudeConfigDir: string;
  abortController: AbortController;
  /** Roots no agent may touch (config/paths.ts `blockedRoots()`); the sandbox denies reading them. Required, non-empty. */
  blockedRoots: string[];
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isAbortError = (e: unknown): boolean => (e as { name?: unknown } | null)?.name === 'AbortError';
const deny = (message: string): PermissionDecision => ({ behavior: 'deny', message });

/**
 * Variables never inherited from the server: all of Claude's own settings, credentials and routing, plus the
 * markers a Claude Code session sets for the processes it starts (CLAUDECODE, AI_AGENT, CCR_*). Any letter case (M7).
 */
const OWNER_ENV_PATTERN = /^(ANTHROPIC_|CLAUDE_|CCR_)|^CLAUDECODE$|^AI_AGENT$/i;

/**
 * The agent process environment: the server's environment without any ANTHROPIC_*, CLAUDE_* or CCR_* variable,
 * CLAUDECODE, AI_AGENT or the Bedrock bearer token, plus only the app's own values. The spike builds its env with this too.
 */
export function agentEnv(claudeConfigDir: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!OWNER_ENV_PATTERN.test(k) && !(OWNER_CREDENTIAL_ENV as readonly string[]).includes(k.toUpperCase())) env[k] = v;
  }
  return {
    ...env,
    CLAUDE_CONFIG_DIR: claudeConfigDir,
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    // R30: Bash returns to the project folder after every call, as the gate assumes a fixed cwd.
    CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: '1',
    // F1: strips Anthropic and cloud credentials from the environment of Bash and other subprocesses.
    CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
  };
}

/**
 * The tools an agent may use (F4): every known tool except the subagent one, which is also disallowed. The spike
 * uses this list too.
 */
export function agentTools(t: ToolNames): string[] {
  return [t.read, t.write, t.edit, t.notebookEdit, t.glob, t.grep, t.bash, t.webSearch, t.webFetch];
}

/** The spike's sandbox value with the fields the gate relies on forced on top (F1). An offline run reaches no website. */
export function enforcedSandbox(fromSpike: Record<string, unknown> | null, blockedRoots: readonly string[], offline = false): SandboxSettings {
  // Fields that weaken the sandbox are never passed on from the spike value (the SDK documents each as reducing
  // security): commands run outside it, ignored violations, the weaker nested/network modes, user namespaces and
  // Apple Events.
  const {
    excludedCommands: _excluded, ignoreViolations: _ignored, enableWeakerNestedSandbox: _nested,
    enableWeakerNetworkIsolation: _network, allowNestedUserNamespaces: _userns, allowAppleEvents: _appleEvents,
    ...base
  } = (fromSpike ?? {}) as SandboxSettings;
  // `filesystem.disabled` would switch the read denies off, so it is never passed on.
  const { disabled: _disabled, ...filesystem } = base.filesystem ?? {};
  const credentials = base.credentials ?? {};
  return {
    ...base,
    ...(offline ? { network: OFFLINE_NETWORK } : {}),
    // The gate lets Bash run without asking when the sandbox enforces writes, so the sandbox must be on (or the
    // run must fail), and a sandboxed command must still go through canUseTool.
    enabled: true,
    failIfUnavailable: true,
    autoAllowBashIfSandboxed: false,
    allowUnsandboxedCommands: false,
    filesystem: { ...filesystem, denyRead: [...new Set([...(filesystem.denyRead ?? []), ...blockedRoots])] },
    credentials: {
      ...credentials,
      envVars: [...(credentials.envVars ?? []).filter((v) => v.name !== 'ANTHROPIC_API_KEY'), { name: 'ANTHROPIC_API_KEY', mode: 'deny' }],
    },
  };
}

function hookOutput(d: PermissionDecision | null | undefined): HookJSONOutput {
  if (d === null || d === undefined) return {};
  if (d.behavior === 'allow') return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } };
  const message = (d as { message?: unknown }).message;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: typeof message === 'string' && message !== '' ? message : CHECK_FAILED_MESSAGE,
    },
  };
}

/** The PreToolUse hook. It never throws or rejects, and denies on its own before the matcher timeout. */
function preToolUseHook(p: EngineRunParams, timeoutS: number): HookCallback {
  return async (input, _toolUseId, o) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (input.hook_event_name !== 'PreToolUse') return {};
      const own = new AbortController();
      const signal = AbortSignal.any([o.signal, p.abortSignal, own.signal]);
      const ownAnswer = new Promise<PermissionDecision>((resolve) => {
        timer = setTimeout(() => {
          own.abort();
          resolve(deny(TIMED_OUT_MESSAGE));
        }, Math.max(1, timeoutS - HOOK_MARGIN_S) * 1000);
      });
      const check = Promise.resolve().then(() =>
        p.permissions.preToolUse(input.tool_name, isRecord(input.tool_input) ? input.tool_input : {}, { signal }),
      );
      return hookOutput(await Promise.race([check, ownAnswer]));
    } catch {
      return hookOutput(deny(CHECK_FAILED_MESSAGE));
    } finally {
      clearTimeout(timer);
    }
  };
}

/** The SDK options for one agent run. */
export function buildQueryOptions(p: EngineRunParams, d: QueryOptionDeps): Options {
  const { findings } = d;
  const t = findings.toolNames;

  const canUseTool: NonNullable<Options['canUseTool']> = async (toolName, input, o): Promise<PermissionResult> => {
    try {
      const r = await p.permissions.canUseTool(toolName, input, { signal: AbortSignal.any([o.signal, p.abortSignal]) });
      // updatedInput is optional in this SDK version; passing the original input back changes nothing.
      if (r?.behavior === 'allow') return { behavior: 'allow', updatedInput: input };
      return { behavior: 'deny', message: (r?.behavior === 'deny' && r.message) || CHECK_FAILED_MESSAGE };
    } catch (e) {
      if (isAbortError(e)) throw e; // the task was stopped
      return { behavior: 'deny', message: CHECK_FAILED_MESSAGE };
    }
  };

  const options: Options = {
    cwd: p.cwd,
    model: p.model,
    systemPrompt: { type: 'preset', preset: 'claude_code', append: p.systemPromptAppend },
    settingSources: [],
    strictMcpConfig: true,
    // Prompts hold text the owner didn't type, such as a pull request's title. Without this, `@/some/file` in one attaches
    // that file before any check of the gate sees it, and `/name` runs a command.
    verbatimPrompts: true,
    permissionMode: 'default',
    env: agentEnv(d.claudeConfigDir),
    tools: p.readOnly ? [t.read, t.glob, t.grep] : p.offline ? offlineTools(findings) : agentTools(t),
    disallowedTools: p.offline ? [t.subagent, t.webSearch, t.webFetch] : [t.subagent],
    maxTurns: p.stepLimit,
    abortController: d.abortController,
    canUseTool,
    hooks: {
      PreToolUse: [{ hooks: [preToolUseHook(p, findings.preToolUseTimeoutS)], timeout: findings.preToolUseTimeoutS, onFailure: 'block' }],
    },
  };
  if (p.resumeSessionId) options.resume = p.resumeSessionId;
  const unpackedBin = resolveClaudeBinary();
  if (unpackedBin && unpackedBin.includes('app.asar.unpacked')) {
    options.pathToClaudeCodeExecutable = unpackedBin;
  }
  if (findings.sandboxEnforcesWrites) {
    if (d.blockedRoots.length === 0) throw new Error(NO_BLOCKED_ROOTS_MESSAGE);
    options.sandbox = enforcedSandbox(findings.sandboxOption, d.blockedRoots, p.offline);
    // Sent as one flag before anything runs. It holds folder paths and no credentials; unset, a later SDK would change how.
    options.settingsDelivery = 'argv';
  }
  return options;
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .flatMap((b: unknown) => (isRecord(b) && b.type === 'text' && typeof b.text === 'string' ? [b.text] : []))
    .join('\n');
}

/** Turns one SDK message into the engine messages the Runner understands. Anything else maps to nothing. */
export function mapSdkMessage(m: SDKMessage): EngineMessage[] {
  switch (m.type) {
    case 'system':
      return m.subtype === 'init' ? [{ kind: 'session', sessionId: m.session_id, apiKeySource: m.apiKeySource }] : [];
    case 'rate_limit_event': {
      const i = m.rate_limit_info;
      return [{
        kind: 'rate_limit', status: i.status, rateLimitType: i.rateLimitType ?? null, utilization: i.utilization ?? null,
        resetsAt: i.resetsAt ?? null, overage: i.isUsingOverage === true || i.overageInUse === true,
      }];
    }
    case 'assistant': {
      // An API error arrives as a synthetic assistant message: its text is the error, not something the agent said.
      if (m.error) {
        const text = m.message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
        return [{ kind: 'error', code: m.error, text }];
      }
      const out: EngineMessage[] = [];
      for (const b of m.message.content) {
        if (b.type === 'text' && b.text.trim() !== '') out.push({ kind: 'text', text: b.text });
        else if (b.type === 'tool_use') out.push({ kind: 'tool_use', id: b.id, toolName: b.name, input: isRecord(b.input) ? b.input : {} });
      }
      return out;
    }
    case 'user': {
      if ('isReplay' in m && m.isReplay) return [];
      const content = m.message.content;
      if (!Array.isArray(content)) return [];
      const out: EngineMessage[] = [];
      for (const b of content) {
        if (b.type === 'tool_result') {
          out.push({ kind: 'tool_result', toolUseId: b.tool_use_id, isError: b.is_error === true, content: toolResultText(b.content) });
        }
      }
      return out;
    }
    case 'result': {
      const r: EngineMessage = {
        kind: 'result', subtype: m.subtype, costUsd: m.total_cost_usd, numTurns: m.num_turns, durationMs: m.duration_ms, isError: m.is_error === true,
      };
      if (r.isError) {
        // A success subtype carries the error in `result`; the error subtypes list theirs in `errors`.
        const text = m.subtype === 'success' ? m.result : (m.errors ?? []).join('\n');
        if (typeof text === 'string' && text !== '') r.errorText = text;
      }
      if (m.subtype === 'success' && typeof m.api_error_status === 'number') r.apiErrorStatus = m.api_error_status;
      return [r];
    }
    default:
      return [];
  }
}

export class ClaudeAgentEngine implements AgentEngine {
  private readonly queryFn: typeof query;

  constructor(private readonly d: { findings: SpikeFindings; claudeConfigDir: string; queryFn?: typeof query; blockedRoots: string[] }) {
    assertPreToolUseTimeout(d.findings);
    this.queryFn = d.queryFn ?? query;
  }

  async *run(p: EngineRunParams): AsyncIterable<EngineMessage> {
    if (!this.d.findings.verified) throw new EngineNotVerifiedError();
    const abortController = new AbortController();
    const link = () => abortController.abort(p.abortSignal.reason);
    p.abortSignal.addEventListener('abort', link, { once: true });
    if (p.abortSignal.aborted) link();
    let finished = false;
    try {
      if (abortController.signal.aborted) throw new AbortError('The task was stopped before it started.');
      const options = buildQueryOptions(p, {
        findings: this.d.findings,
        claudeConfigDir: this.d.claudeConfigDir,
        abortController,
        blockedRoots: this.d.blockedRoots,
      });
      try {
        for await (const m of this.queryFn({ prompt: p.prompt, options })) {
          for (const e of mapSdkMessage(m)) yield e;
        }
      } catch (err) {
        if (abortController.signal.aborted) throw new AbortError('The task was stopped.', { cause: err });
        throw err;
      }
      // The SDK may also end quietly once aborted; that is still a stop, not a finished run.
      if (abortController.signal.aborted) throw new AbortError('The task was stopped.');
      finished = true;
    } finally {
      p.abortSignal.removeEventListener('abort', link);
      // A run that did not end on its own (an error, or the reader stopped early) must not leave the agent running.
      if (!finished) abortController.abort();
    }
  }
}
