import type {
  HookCallback,
  NonNullableUsage,
  Options,
  PermissionResult,
  PreToolUseHookInput,
  query,
  SDKAssistantMessage,
  SDKMessage,
  SDKRateLimitInfo,
} from '@anthropic-ai/claude-agent-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AbortError } from '../../src/errors.js';
import { SPIKE_FINDINGS, type SpikeFindings } from '../../src/gate/findings.js';
import {
  agentEnv,
  agentTools,
  buildQueryOptions,
  ClaudeAgentEngine,
  EngineNotVerifiedError,
  mapSdkMessage,
  PRE_TOOL_USE_TIMEOUT_MESSAGE,
  OWNER_CREDENTIAL_ENV,
} from '../../src/runner/claude-engine.js';
import type { EngineMessage, EnginePermissions, EngineRunParams, PermissionDecision } from '../../src/runner/engine.js';

const CHECK_FAILED = "This action couldn't be checked safely, so it was blocked.";
const SESSION = 'sess-1';
const ROOTS = ['/app/.agent-office', '/home/.claude', '/home/.claude.json'];
const UUID_ = '00000000-0000-4000-8000-000000000000' as const;

// ---- SDK message fixtures, hand-built from the SDK's own types (no recorded spike fixture exists yet) ----

const assistantUsage = {} as SDKAssistantMessage['message']['usage']; // not read by mapSdkMessage
const initMsg = {
  type: 'system', subtype: 'init', apiKeySource: 'none', claude_code_version: '0.0.0', cwd: '/proj',
  tools: ['Read', 'Write', 'Bash'], mcp_servers: [], model: 'claude-haiku-5-5', permissionMode: 'default',
  slash_commands: [], output_style: 'default', skills: [], plugins: [], uuid: UUID_, session_id: SESSION,
} satisfies SDKMessage;
const assistantMsg = {
  type: 'assistant',
  message: {
    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', container: null, context_management: null,
    diagnostics: null, stop_details: null, stop_reason: 'tool_use', stop_sequence: null, usage: assistantUsage,
    content: [
      { type: 'text', text: 'I will write the file.', citations: null },
      { type: 'tool_use', id: 'toolu_1', name: 'Write', input: { file_path: 'hello.txt', content: 'hi' } },
    ],
  },
  parent_tool_use_id: null, uuid: UUID_, session_id: SESSION,
} satisfies SDKMessage;
const userMsg = {
  type: 'user',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'File created' }] },
  parent_tool_use_id: null, uuid: UUID_, session_id: SESSION,
} satisfies SDKMessage;
const resultMsg = {
  type: 'result', subtype: 'success', duration_ms: 1234, duration_api_ms: 1000, is_error: false, num_turns: 3,
  result: 'Done', stop_reason: 'end_turn', total_cost_usd: 0.0421, usage: {} as NonNullableUsage, modelUsage: {},
  permission_denials: [], uuid: UUID_, session_id: SESSION,
} satisfies SDKMessage;
const fixtureMessages: SDKMessage[] = [initMsg, assistantMsg, userMsg, resultMsg];
const rateLimitEvent = (info: SDKRateLimitInfo) =>
  ({ type: 'rate_limit_event', rate_limit_info: info, uuid: UUID_, session_id: SESSION }) satisfies SDKMessage;

// ---- shared params ----

let findings: SpikeFindings;
let perms: { canUseTool: ReturnType<typeof vi.fn>; preToolUse: ReturnType<typeof vi.fn> };
let params: EngineRunParams;
let runAc: AbortController;
let deps: { findings: SpikeFindings; claudeConfigDir: string; abortController: AbortController; blockedRoots: string[] };

beforeEach(() => {
  findings = { ...SPIKE_FINDINGS, verified: true };
  runAc = new AbortController();
  perms = {
    canUseTool: vi.fn(async (): Promise<PermissionDecision> => ({ behavior: 'allow' })),
    preToolUse: vi.fn(async (): Promise<PermissionDecision | null> => null),
  };
  params = {
    prompt: 'go', cwd: '/proj', systemPromptAppend: 'You are Vid.', model: 'claude-haiku-5-5', stepLimit: 60,
    permissions: perms as unknown as EnginePermissions, abortSignal: runAc.signal,
  };
  deps = { findings, claudeConfigDir: '/app/.agent-office/claude', abortController: new AbortController(), blockedRoots: ROOTS };
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const hookOf = (o: Options): HookCallback => o.hooks!.PreToolUse![0]!.hooks[0]!;
const hookInput = (tool_input: unknown = { command: 'ls' }): PreToolUseHookInput => ({
  hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input, tool_use_id: 'toolu_9',
  session_id: SESSION, transcript_path: '/t.jsonl', cwd: '/proj',
});
const hookFn = (input: PreToolUseHookInput = hookInput(), signal = new AbortController().signal) =>
  hookOf(buildQueryOptions(params, deps))(input, input.tool_use_id, { signal });
const canUse = (o: Options, signal = new AbortController().signal): Promise<PermissionResult | null> =>
  o.canUseTool!('Bash', { command: 'ls' }, { signal, toolUseID: 'toolu_9' } as Parameters<NonNullable<Options['canUseTool']>>[2]);

describe('buildQueryOptions', () => {
  it('isolates agents from the owner config', () => {
    const o = buildQueryOptions(params, deps);
    expect(o).toMatchObject({
      settingSources: [], strictMcpConfig: true, permissionMode: 'default',
      systemPrompt: { type: 'preset', preset: 'claude_code', append: params.systemPromptAppend },
    });
    expect(o.env).toMatchObject({ CLAUDE_CONFIG_DIR: deps.claudeConfigDir, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
    expect(o.env!.PATH).toBe(process.env.PATH);
    expect(o.disallowedTools).toEqual([findings.toolNames.subagent]);
  });
  it('never lets text in a prompt attach a file: that would skip every check', () => {
    for (const run of [params, { ...params, offline: true }, { ...params, readOnly: true, offline: true }]) {
      expect(buildQueryOptions(run, deps).verbatimPrompts).toBe(true);
    }
  });

  it('passes the step limit, model, cwd and resume, and no dollar cap', () => {
    const o = buildQueryOptions({ ...params, resumeSessionId: 's1' }, deps);
    expect(o).toMatchObject({ maxTurns: 60, model: params.model, cwd: params.cwd, resume: 's1' });
    expect(o).not.toHaveProperty('maxBudgetUsd');
  });

  it('says how the sandbox settings reach Claude Code, so a new SDK default cannot change it unnoticed', () =>
    expect(buildQueryOptions(params, deps).settingsDelivery).toBe('argv'));

  it('leaves resume out when there is no session to resume', () =>
    expect('resume' in buildQueryOptions(params, deps)).toBe(false));

  it('uses the given abort controller', () =>
    expect(buildQueryOptions(params, deps).abortController).toBe(deps.abortController));

  it('allow-lists exactly the known tools, keeping the subagent tool disallowed as a second line', () => {
    const t = findings.toolNames;
    const o = buildQueryOptions(params, deps);
    expect(o.tools).toEqual([t.read, t.write, t.edit, t.notebookEdit, t.glob, t.grep, t.bash, t.webSearch, t.webFetch]);
    expect(o.tools).not.toContain(t.subagent);
    expect(o.allowedTools).toBeUndefined();
    expect(o.tools).toEqual(agentTools(t));
  });

  it('gives a read-only run only the reading tools (CEO spec §4)', () => {
    const t = findings.toolNames;
    expect(buildQueryOptions({ ...params, readOnly: true }, deps).tools).toEqual([t.read, t.glob, t.grep]);
    expect(buildQueryOptions({ ...params, readOnly: false }, deps).tools).toEqual(agentTools(t));
  });

  describe('an offline run (file triggers spec §8.1)', () => {
    const offline = (platforms: string[], over: Partial<SpikeFindings> = {}) =>
      buildQueryOptions({ ...params, offline: true }, { ...deps, findings: { ...findings, offlineCommandPlatforms: platforms, ...over } });

    it('has no web tools, and commands only where they are proven offline', () => {
      const t = findings.toolNames;
      const files = [t.read, t.write, t.edit, t.notebookEdit, t.glob, t.grep];
      expect(offline([process.platform]).tools).toEqual([...files, t.bash]);
      expect(offline([]).tools).toEqual(files);
      for (const o of [offline([process.platform]), offline([])]) expect(o.disallowedTools).toEqual([t.subagent, t.webSearch, t.webFetch]);
    });
    it('gives the sandbox no website, whatever network the recorded value had', () => {
      const recorded = { enabled: true, network: { allowLocalBinding: true, allowedDomains: ['example.com'], allow: ['example.org'] } };
      for (const o of [offline([process.platform], { sandboxOption: recorded }), offline([], { sandboxOption: recorded })]) {
        expect(o.sandbox!.network).toEqual({ allowedDomains: [], strictAllowlist: true });
        expect(o.sandbox).toMatchObject({ enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false });
      }
    });
    it('changes nothing for any other run', () => {
      const today = buildQueryOptions(params, deps);
      const online = buildQueryOptions({ ...params, offline: false }, deps);
      expect(online.tools).toEqual(agentTools(findings.toolNames));
      expect(online.disallowedTools).toEqual([findings.toolNames.subagent]);
      expect(online.sandbox).toEqual(today.sandbox);
      expect(online.sandbox).not.toHaveProperty('network');
    });
    it('a read-only run that is offline still only reads', () => {
      const t = findings.toolNames;
      expect(buildQueryOptions({ ...params, readOnly: true, offline: true }, deps).tools).toEqual([t.read, t.glob, t.grep]);
    });
  });

  it('keeps Bash in the project folder and scrubs credentials from subprocesses (R30, F1)', () =>
    expect(buildQueryOptions(params, deps).env).toMatchObject({
      CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: '1', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
    }));

  it("never passes the owner's own Claude credentials or routing", () => {
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'owner-token');
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'owner-oauth');
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://proxy.example');
    vi.stubEnv('CLAUDE_CODE_USE_BEDROCK', '1');
    vi.stubEnv('CLAUDE_CODE_USE_VERTEX', '1');
    vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', 'bedrock');
    vi.stubEnv('CLAUDE_CONFIG_DIR', '/owner/.claude');
    const env = buildQueryOptions(params, deps).env!;
    for (const k of ['ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX', 'AWS_BEARER_TOKEN_BEDROCK']) {
      expect(Object.keys(env)).not.toContain(k);
    }
    expect(env.CLAUDE_CONFIG_DIR).toBe(deps.claudeConfigDir);
    expect(process.env.ANTHROPIC_AUTH_TOKEN).toBe('owner-token'); // the server's own env is untouched
  });

  it('removes every ANTHROPIC_* and CLAUDE_* variable, keeping only the app values', () => {
    for (const k of ['CLAUDE_CODE_USE_GATEWAY', 'CLAUDE_CODE_USE_ANTHROPIC_AWS', 'ANTHROPIC_PROFILE', 'CLAUDE_SECURESTORAGE_CONFIG_DIR',
      'ANTHROPIC_VERTEX_BASE_URL', 'CLAUDECODE', 'AI_AGENT', 'CCR_X']) vi.stubEnv(k, 'owner');
    const env = buildQueryOptions(params, deps).env!;
    expect(Object.keys(env).filter((k) => /^(ANTHROPIC_|CLAUDE_)/.test(k)).sort()).toEqual([
      'CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY',
      'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', 'CLAUDE_CONFIG_DIR',
    ]);
    expect(Object.values(env)).not.toContain('owner');
    for (const k of ['CLAUDECODE', 'AI_AGENT', 'CCR_X']) expect(Object.keys(env)).not.toContain(k);
  });

  it('agentEnv is the env buildQueryOptions passes', () =>
    expect(buildQueryOptions(params, deps).env).toEqual(agentEnv(deps.claudeConfigDir)));

  it('agentEnv never passes on a credential or a provider switch (§10.1)', () => {
    for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'ANTHROPIC_ANYTHING', 'CLAUDE_ANYTHING']) vi.stubEnv(k, 'owner');
    const env = agentEnv('/app/claude');
    expect(Object.fromEntries(Object.entries(env).filter(([k]) => /^(ANTHROPIC_|CLAUDE_)/.test(k)))).toEqual({
      CLAUDE_CONFIG_DIR: '/app/claude', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: '1', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
    });
    expect(Object.values(env)).not.toContain('owner');
  });

  it('M7: agentEnv drops those variables whatever their letter case', () => {
    for (const k of ['Anthropic_Api_Key', 'anthropic_base_url', 'Claude_Code_Oauth_Token', 'ccr_x', 'ClaudeCode', 'ai_agent', 'aws_bearer_token_bedrock'])
      vi.stubEnv(k, 'owner');
    const env = agentEnv('/app/claude');
    expect(Object.values(env)).not.toContain('owner');
    expect(env.CLAUDE_CONFIG_DIR).toBe('/app/claude');
  });

  it('lists every credential variable it removes', () =>
    expect(OWNER_CREDENTIAL_ENV).toEqual(expect.arrayContaining([
      'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX', 'AWS_BEARER_TOKEN_BEDROCK', 'CLAUDE_CONFIG_DIR',
    ])));

  it('sets a blocking PreToolUse hook with the spike timeout', () => {
    const o = buildQueryOptions(params, { ...deps, findings: { ...findings, preToolUseTimeoutS: 120 } });
    expect(o.hooks).toEqual({ PreToolUse: [{ hooks: [expect.any(Function)], timeout: 120, onFailure: 'block' }] });
  });

  describe('sandbox (F1)', () => {
    const fromSpike = {
      enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: true,
      filesystem: { allowWrite: ['/extra'], denyRead: ['/secret'] }, network: { allowLocalBinding: true },
    };

    it('is left out unless the spike showed it enforces writes', () => {
      const o = buildQueryOptions(params, { ...deps, findings: { ...findings, sandboxEnforcesWrites: false, sandboxOption: fromSpike } });
      expect(o.sandbox).toBeUndefined();
    });

    it('merges the spike value with the enforced fields, which win', () => {
      const o = buildQueryOptions(params, {
        ...deps,
        blockedRoots: ['/app/.agent-office', '/home/.claude', '/home/.claude.json'],
        findings: { ...findings, sandboxEnforcesWrites: true, sandboxOption: fromSpike },
      });
      expect(o.sandbox).toEqual({
        enabled: true,
        failIfUnavailable: true,
        autoAllowBashIfSandboxed: false,
        allowUnsandboxedCommands: false,
        filesystem: { allowWrite: ['/extra'], denyRead: ['/secret', '/app/.agent-office', '/home/.claude', '/home/.claude.json'] },
        network: { allowLocalBinding: true },
        credentials: { envVars: [{ name: 'ANTHROPIC_API_KEY', mode: 'deny' }] },
      });
    });

    it('M7: drops the fields that weaken the sandbox from the spike value', () => {
      const weakening = {
        ...fromSpike, excludedCommands: ['git *'], ignoreViolations: { '*': ['/'] }, enableWeakerNestedSandbox: true,
        enableWeakerNetworkIsolation: true, allowNestedUserNamespaces: true, allowAppleEvents: true,
      };
      const o = buildQueryOptions(params, { ...deps, findings: { ...findings, sandboxEnforcesWrites: true, sandboxOption: weakening } });
      for (const k of ['excludedCommands', 'ignoreViolations', 'enableWeakerNestedSandbox', 'enableWeakerNetworkIsolation', 'allowNestedUserNamespaces', 'allowAppleEvents']) {
        expect(o.sandbox).not.toHaveProperty(k);
      }
      expect(o.sandbox).toMatchObject({ network: { allowLocalBinding: true }, filesystem: { allowWrite: ['/extra'] } });
    });

    it('still enforces the fields when the spike recorded no value', () => {
      const o = buildQueryOptions(params, {
        ...deps, blockedRoots: ['/b'], findings: { ...findings, sandboxEnforcesWrites: true, sandboxOption: null },
      });
      expect(o.sandbox).toMatchObject({
        enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false,
        filesystem: { denyRead: ['/b'] },
      });
    });

    it('refuses to build a sandbox without the blocked roots', () => {
      const enforced = { ...findings, sandboxEnforcesWrites: true, sandboxOption: fromSpike };
      expect(() => buildQueryOptions(params, { ...deps, blockedRoots: [], findings: enforced })).toThrow(
        'The blocked folders are missing, so the agent sandbox cannot be set up.',
      );
      expect(() => buildQueryOptions(params, { ...deps, blockedRoots: [], findings: { ...enforced, sandboxEnforcesWrites: false } })).not.toThrow();
    });

    it('the engine refuses to run with a sandbox but no blocked roots, before calling the SDK', async () => {
      const q = fakeQuery(async function* () {});
      const e = new ClaudeAgentEngine({
        findings: { ...findings, sandboxEnforcesWrites: true, sandboxOption: fromSpike }, claudeConfigDir: deps.claudeConfigDir,
        blockedRoots: [], queryFn: q.fn,
      });
      await expect(collect(e.run(params))).rejects.toThrow('The blocked folders are missing');
      expect(q.calls).toHaveLength(0);
    });
  });
});

describe('canUseTool wrapper', () => {
  it('maps allow to the SDK allow result with the original input', async () =>
    expect(await canUse(buildQueryOptions(params, deps))).toEqual({ behavior: 'allow', updatedInput: { command: 'ls' } }));

  it('maps deny with its message', async () => {
    perms.canUseTool.mockResolvedValueOnce({ behavior: 'deny', message: 'nope' });
    expect(await canUse(buildQueryOptions(params, deps))).toEqual({ behavior: 'deny', message: 'nope' });
  });

  it('denies, never allows or crashes, when the check fails', async () => {
    perms.canUseTool.mockRejectedValueOnce(new Error('db down'));
    expect(await canUse(buildQueryOptions(params, deps))).toEqual({ behavior: 'deny', message: CHECK_FAILED });
  });

  it('denies when the check throws synchronously', async () => {
    perms.canUseTool.mockImplementationOnce(() => {
      throw new TypeError('bad');
    });
    expect(await canUse(buildQueryOptions(params, deps))).toEqual({ behavior: 'deny', message: CHECK_FAILED });
  });

  it('denies with the fallback message when a deny has an empty message', async () => {
    perms.canUseTool.mockResolvedValueOnce({ behavior: 'deny', message: '' });
    expect(await canUse(buildQueryOptions(params, deps))).toEqual({ behavior: 'deny', message: CHECK_FAILED });
  });

  it.each([null, undefined])('denies when the check gives no result (%s)', async (r) => {
    perms.canUseTool.mockResolvedValueOnce(r);
    expect(await canUse(buildQueryOptions(params, deps))).toEqual({ behavior: 'deny', message: CHECK_FAILED });
  });

  it('lets an AbortError propagate', async () => {
    perms.canUseTool.mockRejectedValueOnce(new AbortError('Approval cancelled'));
    await expect(canUse(buildQueryOptions(params, deps))).rejects.toThrow(AbortError);
  });

  it('passes a signal that aborts with the SDK signal or the run', async () => {
    const o = buildQueryOptions(params, deps);
    const sdk = new AbortController();
    await canUse(o, sdk.signal);
    const s1 = (perms.canUseTool.mock.calls[0]![2] as { signal: AbortSignal }).signal;
    expect(perms.canUseTool.mock.calls[0]!.slice(0, 2)).toEqual(['Bash', { command: 'ls' }]);
    expect(s1.aborted).toBe(false);
    sdk.abort();
    expect(s1.aborted).toBe(true);
    await canUse(o);
    const s2 = (perms.canUseTool.mock.calls[1]![2] as { signal: AbortSignal }).signal;
    runAc.abort();
    expect(s2.aborted).toBe(true);
  });
});

describe('PreToolUse hook', () => {
  it('hook maps deny to PreToolUse output', async () => {
    perms.preToolUse.mockResolvedValueOnce({ behavior: 'deny', message: 'no' });
    expect(await hookFn()).toEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no' },
    });
    expect(perms.preToolUse.mock.calls[0]!.slice(0, 2)).toEqual(['Bash', { command: 'ls' }]);
  });

  it('maps allow to the same shape', async () => {
    perms.preToolUse.mockResolvedValueOnce({ behavior: 'allow' });
    expect(await hookFn()).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } });
  });

  it('maps null to no opinion', async () => expect(await hookFn()).toEqual({}));

  const denied = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: CHECK_FAILED } };

  it('never rejects: a failed check denies', async () => {
    perms.preToolUse.mockRejectedValueOnce(new Error('boom'));
    expect(await hookFn()).toEqual(denied);
  });

  it('never throws: a synchronous throw denies', async () => {
    perms.preToolUse.mockImplementationOnce(() => {
      throw new Error('sync boom');
    });
    expect(await hookFn()).toEqual(denied);
  });

  it('an AbortError from the check also denies', async () => {
    perms.preToolUse.mockRejectedValueOnce(new AbortError('stopped'));
    expect(await hookFn()).toEqual(denied);
  });

  it('passes a non-object tool input as an empty object', async () => {
    await hookFn(hookInput('weird'));
    expect(perms.preToolUse.mock.calls[0]![1]).toEqual({});
  });

  it('ignores other hook events', async () => {
    const o = buildQueryOptions(params, deps);
    const other = { ...hookInput(), hook_event_name: 'PostToolUse' } as unknown as PreToolUseHookInput;
    expect(await hookOf(o)(other, 'x', { signal: new AbortController().signal })).toEqual({});
    expect(perms.preToolUse).not.toHaveBeenCalled();
  });

  it('passes a signal that aborts with the hook signal or the run', async () => {
    const sdk = new AbortController();
    await hookFn(hookInput(), sdk.signal);
    const s = (perms.preToolUse.mock.calls[0]![2] as { signal: AbortSignal }).signal;
    sdk.abort();
    expect(s.aborted).toBe(true);
    await hookFn();
    const s2 = (perms.preToolUse.mock.calls[1]![2] as { signal: AbortSignal }).signal;
    runAc.abort();
    expect(s2.aborted).toBe(true);
  });

  it('denies on its own before the matcher timeout, and aborts the pending check', async () => {
    vi.useFakeTimers();
    perms.preToolUse.mockImplementationOnce(() => new Promise(() => {}));
    const o = buildQueryOptions(params, { ...deps, findings: { ...findings, preToolUseTimeoutS: 30 } });
    let out: unknown;
    void hookOf(o)(hookInput(), 'toolu_9', { signal: new AbortController().signal }).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(27_000);
    expect(out).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(out).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: 'No answer came in time, so this action was blocked.',
      },
    });
    expect((perms.preToolUse.mock.calls[0]![2] as { signal: AbortSignal }).signal.aborted).toBe(true);
  });
});

describe('mapSdkMessage', () => {
  it('maps SDK messages', () =>
    expect(fixtureMessages.flatMap(mapSdkMessage).map((m) => m.kind)).toEqual(['session', 'text', 'tool_use', 'tool_result', 'result']));

  it('maps every field', () =>
    expect(fixtureMessages.flatMap(mapSdkMessage)).toEqual([
      { kind: 'session', sessionId: SESSION, apiKeySource: 'none' },
      { kind: 'text', text: 'I will write the file.' },
      { kind: 'tool_use', id: 'toolu_1', toolName: 'Write', input: { file_path: 'hello.txt', content: 'hi' } },
      { kind: 'tool_result', toolUseId: 'toolu_1', isError: false, content: 'File created' },
      { kind: 'result', subtype: 'success', costUsd: 0.0421, numTurns: 3, durationMs: 1234, isError: false },
    ] satisfies EngineMessage[]));

  it('an init message gives the session with its apiKeySource, whatever it is', () => {
    expect(mapSdkMessage(initMsg)).toEqual([{ kind: 'session', sessionId: SESSION, apiKeySource: 'none' }]);
    expect(mapSdkMessage({ ...initMsg, apiKeySource: 'ANTHROPIC_API_KEY' as const })).toEqual([
      { kind: 'session', sessionId: SESSION, apiKeySource: 'ANTHROPIC_API_KEY' },
    ]);
  });

  it('maps a rate_limit_event, passing utilization on as a fraction', () =>
    expect(mapSdkMessage(rateLimitEvent({
      status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.42, resetsAt: 1765300000, isUsingOverage: false,
    }))).toEqual([
      { kind: 'rate_limit', status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.42, resetsAt: 1765300000, overage: false },
    ] satisfies EngineMessage[]));

  it('either overage flag gives overage: true', () => {
    expect(mapSdkMessage(rateLimitEvent({ status: 'allowed', rateLimitType: 'five_hour', overageInUse: true }))[0]).toMatchObject({ overage: true });
    expect(mapSdkMessage(rateLimitEvent({ status: 'allowed', rateLimitType: 'five_hour', isUsingOverage: true }))[0]).toMatchObject({ overage: true });
  });

  it('missing optional rate limit fields give null', () =>
    expect(mapSdkMessage(rateLimitEvent({ status: 'rejected' }))).toEqual([
      { kind: 'rate_limit', status: 'rejected', rateLimitType: null, utilization: null, resetsAt: null, overage: false },
    ]));

  it('joins text blocks of an array tool result and keeps is_error', () => {
    const m = {
      ...userMsg,
      message: {
        role: 'user',
        content: [{
          type: 'tool_result', tool_use_id: 'toolu_2', is_error: true,
          content: [{ type: 'text', text: 'line one' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } }, { type: 'text', text: 'line two' }],
        }],
      },
    } satisfies SDKMessage;
    expect(mapSdkMessage(m)).toEqual([{ kind: 'tool_result', toolUseId: 'toolu_2', isError: true, content: 'line one\nline two' }]);
  });

  it('maps an error result with its subtype', () => {
    const m = { ...resultMsg, subtype: 'error_max_turns', errors: [], result: undefined } as unknown as SDKMessage;
    expect(mapSdkMessage(m)).toEqual([{ kind: 'result', subtype: 'error_max_turns', costUsd: 0.0421, numTurns: 3, durationMs: 1234, isError: false }]);
  });

  it('I2: maps is_error, api_error_status and the error text of a result', () => {
    const m = { ...resultMsg, is_error: true, api_error_status: 401, result: 'Invalid API key · Fix external API key' } satisfies SDKMessage;
    expect(mapSdkMessage(m)).toEqual([{
      kind: 'result', subtype: 'success', costUsd: 0.0421, numTurns: 3, durationMs: 1234, isError: true, apiErrorStatus: 401,
      errorText: 'Invalid API key · Fix external API key',
    }]);
  });

  it('I2: an error subtype carries its errors as the error text; a null status is left out', () => {
    const m = { ...resultMsg, subtype: 'error_during_execution', is_error: true, api_error_status: null, errors: ['first', 'second'], result: undefined } as unknown as SDKMessage;
    expect(mapSdkMessage(m)).toEqual([{
      kind: 'result', subtype: 'error_during_execution', costUsd: 0.0421, numTurns: 3, durationMs: 1234, isError: true, errorText: 'first\nsecond',
    }]);
  });

  it('I2: a successful result never carries its answer as error text', () => {
    expect(mapSdkMessage(resultMsg)[0]).not.toHaveProperty('errorText');
  });

  it('I2: an assistant message with an error code becomes an error message (its text is not said)', () => {
    const m = {
      ...assistantMsg, error: 'billing_error' as const,
      message: { ...assistantMsg.message, content: [{ type: 'text', text: 'Credit balance is too low', citations: null }] },
    } satisfies SDKMessage;
    expect(mapSdkMessage(m)).toEqual([{ kind: 'error', code: 'billing_error', text: 'Credit balance is too low' }]);
  });

  it('skips replayed user messages, plain-text user messages and other message types', () => {
    expect(mapSdkMessage({ ...userMsg, isReplay: true as const } satisfies SDKMessage)).toEqual([]);
    expect(mapSdkMessage({ ...userMsg, message: { role: 'user', content: 'hello' } } satisfies SDKMessage)).toEqual([]);
    expect(mapSdkMessage({ type: 'system', subtype: 'status', status: null, uuid: UUID_, session_id: SESSION } as unknown as SDKMessage)).toEqual([]);
  });

  it('skips empty text and gives a non-object tool input as an empty object', () => {
    const m = {
      ...assistantMsg,
      message: { ...assistantMsg.message, content: [{ type: 'text', text: '  ', citations: null }, { type: 'tool_use', id: 't', name: 'Bash', input: 'x' }] },
    } satisfies SDKMessage;
    expect(mapSdkMessage(m)).toEqual([{ kind: 'tool_use', id: 't', toolName: 'Bash', input: {} }]);
  });
});

// ---- the engine with a fake queryFn ----

type QueryFn = typeof query;
function fakeQuery(script: (options: Options) => AsyncGenerator<SDKMessage, void>) {
  const calls: { prompt: unknown; options: Options }[] = [];
  const fn = ((a: { prompt: unknown; options?: Options }) => {
    calls.push({ prompt: a.prompt, options: a.options! });
    return script(a.options!);
  }) as unknown as QueryFn;
  return { fn, calls };
}
async function collect(it: AsyncIterable<EngineMessage>): Promise<EngineMessage[]> {
  const out: EngineMessage[] = [];
  for await (const m of it) out.push(m);
  return out;
}

describe('ClaudeAgentEngine', () => {
  it('refuses to run unverified', async () => {
    const q = fakeQuery(async function* () {});
    const e = new ClaudeAgentEngine({ findings: { ...findings, verified: false }, claudeConfigDir: deps.claudeConfigDir, blockedRoots: ROOTS, queryFn: q.fn });
    await expect(e.run(params)[Symbol.asyncIterator]().next()).rejects.toThrow(EngineNotVerifiedError);
    await expect(e.run(params)[Symbol.asyncIterator]().next()).rejects.toThrow('Run the Agent SDK verification spike first (pnpm spike).');
    expect(q.calls).toHaveLength(0);
  });


  it('runs the query with the built options and yields mapped messages', async () => {
    const q = fakeQuery(async function* () {
      yield* fixtureMessages;
    });
    const e = new ClaudeAgentEngine({ findings, claudeConfigDir: deps.claudeConfigDir, queryFn: q.fn, blockedRoots: ROOTS });
    const out = await collect(e.run(params));
    expect(out.map((m) => m.kind)).toEqual(['session', 'text', 'tool_use', 'tool_result', 'result']);
    expect(q.calls).toHaveLength(1);
    expect(q.calls[0]!.prompt).toBe('go');
    expect(q.calls[0]!.options).toMatchObject({ cwd: '/proj', settingSources: [], env: { CLAUDE_CONFIG_DIR: deps.claudeConfigDir } });
  });

  it('links the run signal to the SDK abort controller and rethrows the SDK failure as AbortError', async () => {
    const q = fakeQuery(async function* (o) {
      yield initMsg;
      await new Promise((_, reject) =>
        o.abortController!.signal.addEventListener('abort', () => reject(new Error('Claude Code process aborted by user'))));
    });
    const e = new ClaudeAgentEngine({ findings, claudeConfigDir: deps.claudeConfigDir, blockedRoots: ROOTS, queryFn: q.fn });
    const it = e.run(params)[Symbol.asyncIterator]();
    expect((await it.next()).value).toEqual({ kind: 'session', sessionId: SESSION, apiKeySource: 'none' });
    const next = it.next();
    runAc.abort();
    await expect(next).rejects.toThrow(AbortError);
    expect(q.calls[0]!.options.abortController!.signal.aborted).toBe(true);
  });

  it('reports a stop even when the SDK ends quietly after the abort', async () => {
    const q = fakeQuery(async function* () {
      yield initMsg;
    });
    const e = new ClaudeAgentEngine({ findings, claudeConfigDir: deps.claudeConfigDir, blockedRoots: ROOTS, queryFn: q.fn });
    const it = e.run(params)[Symbol.asyncIterator]();
    await it.next();
    runAc.abort();
    await expect(it.next()).rejects.toThrow(new AbortError('The task was stopped.'));
  });

  it('does not start when the run is already stopped', async () => {
    runAc.abort();
    const q = fakeQuery(async function* () {
      yield initMsg;
    });
    const e = new ClaudeAgentEngine({ findings, claudeConfigDir: deps.claudeConfigDir, blockedRoots: ROOTS, queryFn: q.fn });
    await expect(collect(e.run(params))).rejects.toThrow(AbortError);
    expect(q.calls).toHaveLength(0);
  });

  it('passes other SDK failures through unchanged', async () => {
    const boom = Object.assign(new Error('401 authentication_error'), { status: 401 });
    const q = fakeQuery(async function* () {
      yield initMsg;
      throw boom;
    });
    const e = new ClaudeAgentEngine({ findings, claudeConfigDir: deps.claudeConfigDir, blockedRoots: ROOTS, queryFn: q.fn });
    await expect(collect(e.run(params))).rejects.toBe(boom);
  });

  it('removes its abort listener when the run ends', async () => {
    const remove = vi.spyOn(runAc.signal, 'removeEventListener');
    const q = fakeQuery(async function* () {
      yield* fixtureMessages;
    });
    const e = new ClaudeAgentEngine({ findings, claudeConfigDir: deps.claudeConfigDir, blockedRoots: ROOTS, queryFn: q.fn });
    await collect(e.run(params));
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    const sdkSignal = q.calls[0]!.options.abortController!.signal;
    expect(sdkSignal.aborted).toBe(false);
    runAc.abort();
    expect(sdkSignal.aborted).toBe(false); // no longer linked
  });

  it('aborts the SDK query when the consumer stops reading early', async () => {
    const q = fakeQuery(async function* () {
      yield* fixtureMessages;
    });
    const e = new ClaudeAgentEngine({ findings, claudeConfigDir: deps.claudeConfigDir, blockedRoots: ROOTS, queryFn: q.fn });
    for await (const m of e.run(params)) if (m.kind === 'session') break;
    expect(q.calls[0]!.options.abortController!.signal.aborted).toBe(true);
  });
});

describe('M8: the hook timeout floor', () => {
  it('the engine refuses findings with a hook timeout under 10 s (or not a number)', () => {
    for (const t of [9, 0, Number.NaN]) {
      expect(() => new ClaudeAgentEngine({ findings: { ...findings, preToolUseTimeoutS: t }, claudeConfigDir: '/c', blockedRoots: ROOTS }))
        .toThrow(PRE_TOOL_USE_TIMEOUT_MESSAGE);
    }
    expect(() => new ClaudeAgentEngine({ findings: { ...findings, preToolUseTimeoutS: 10 }, claudeConfigDir: '/c', blockedRoots: ROOTS })).not.toThrow();
  });
});

