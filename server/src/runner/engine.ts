import type { Model } from '@agent-office/shared';

export type PermissionDecision = { behavior: 'allow' } | { behavior: 'deny'; message: string };

export interface EnginePermissions {
  canUseTool(toolName: string, input: Record<string, unknown>, o: { signal: AbortSignal }): Promise<PermissionDecision>;
  preToolUse(toolName: string, input: Record<string, unknown>, o: { signal: AbortSignal }): Promise<PermissionDecision | null>;
}

export interface EngineRunParams {
  prompt: string;
  cwd: string;
  systemPromptAppend: string;
  model: Model;
  budgetUsd: number;
  resumeSessionId?: string;
  apiKey: string | null;
  permissions: EnginePermissions;
  abortSignal: AbortSignal;
}

export type EngineMessage =
  | { kind: 'session'; sessionId: string }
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
