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
  /** `costUsd` is the SDK's total for the session so far: cumulative, also across resumes (Ruling R42). */
  | { kind: 'result'; subtype: string; costUsd: number; numTurns: number; durationMs: number };

export interface AgentEngine {
  run(p: EngineRunParams): AsyncIterable<EngineMessage>;
}
