
export type PermissionDecision = { behavior: 'allow' } | { behavior: 'deny'; message: string };

export interface EnginePermissions {
  canUseTool(toolName: string, input: Record<string, unknown>, o: { signal: AbortSignal }): Promise<PermissionDecision>;
  preToolUse(toolName: string, input: Record<string, unknown>, o: { signal: AbortSignal }): Promise<PermissionDecision | null>;
}

export interface EngineRunParams {
  /** Stable across provider handoffs. Direct engine calls may have no scheduler task. */
  taskId?: number;
  prompt: string;
  cwd: string;
  systemPromptAppend: string;
  /** A model id of the agent's provider (Claude's, until other engines exist). */
  model: string;
  /** At least 1. The run stops after this many steps and ends with `error_max_turns` (what is left of RUN_STEP_LIMIT). */
  stepLimit: number;
  resumeSessionId?: string;
  permissions: EnginePermissions;
  abortSignal: AbortSignal;
  /** Reading only: no commands, no changes, nothing online (the CEO, CEO spec §4). */
  readOnly?: boolean;
  /** No website: the web tools are gone, and so are commands unless the sandbox is proven to keep them offline. */
  offline?: boolean;
}

/**
 * The plan usage the SDK reported (its `rate_limit_event`). `utilization` is a fraction of the window, as the SDK gives
 * it (P1); `resetsAt` is in epoch seconds; `overage` means the account has started on paid extra usage (spec §4.6).
 */
export type RateLimitMessage = {
  kind: 'rate_limit'; status: 'allowed' | 'allowed_warning' | 'rejected'; rateLimitType: string | null;
  utilization: number | null; resetsAt: number | null; overage: boolean;
};

export type EngineMessage =
  /** `apiKeySource` is where the run's credential came from: only `'none'` (the Claude sign-in) may run (spec §4.5). */
  | { kind: 'session'; sessionId: string; apiKeySource: string }
  | RateLimitMessage
  | { kind: 'text'; text: string }
  | { kind: 'tool_use'; id: string; toolName: string; input: Record<string, unknown> }
  | { kind: 'tool_result'; toolUseId: string; isError: boolean; content: string }
  /** An API error the SDK reported on an assistant message (SDKAssistantMessageError, e.g. `billing_error`). */
  | { kind: 'error'; code: string; text: string }
  /**
   * `costUsd` is the SDK's total for the session so far: cumulative, also across resumes (Ruling R42). `isError` marks
   * a turn that ended on an error (even with subtype `success`); `errorText` and `apiErrorStatus` say which.
   */
  | {
    kind: 'result'; subtype: string; costUsd: number; numTurns: number; durationMs: number;
    isError: boolean; errorText?: string; apiErrorStatus?: number;
  };

export interface AgentEngine {
  run(p: EngineRunParams): AsyncIterable<EngineMessage>;
}
