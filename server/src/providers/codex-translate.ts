import type { EngineMessage } from '../runner/engine.js';

/** Wording that means a usage limit, in any provider's error text (findings: Codex and Antigravity). */
export const LIMIT_RE = /usage limit|rate limit|quota|resets? (at|in)|too many requests|429/i;

/** What one Codex turn has seen so far. `steps` counts tool steps, for the step limit and the result. */
export type CodexTurnState = { threadId: string | null; startedAt: number; steps: number; lastError: string | null };

export const newTurnState = (now: number): CodexTurnState => ({ threadId: null, startedAt: now, steps: 0, lastError: null });

/** A turn that only replied is one step, as on Claude. */
const turnSteps = (s: CodexTurnState): number => Math.max(1, s.steps);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

const errorMessage = (text: string): EngineMessage => ({ kind: 'error', code: LIMIT_RE.test(text) ? 'rate_limit' : 'codex_error', text });

function completedItem(item: Record<string, unknown>, s: CodexTurnState): EngineMessage[] {
  const id = str(item.id) ?? '';
  switch (item.type) {
    case 'agent_message': {
      const text = str(item.text);
      return text ? [{ kind: 'text', text }] : [];
    }
    case 'command_execution': {
      const exit = typeof item.exit_code === 'number' ? item.exit_code : 0;
      return [{ kind: 'tool_result', toolUseId: id, isError: item.status === 'failed' || exit !== 0, content: str(item.aggregated_output) ?? '' }];
    }
    case 'file_change': {
      const changes = Array.isArray(item.changes) ? item.changes.filter(isObj) : [];
      const out: EngineMessage[] = [];
      changes.forEach((c, i) => {
        const path = str(c.path);
        if (!path) return;
        s.steps += 1;
        out.push({ kind: 'tool_use', id: `${id}:${i}`, toolName: c.kind === 'add' ? 'Write' : 'Edit', input: { file_path: path } });
      });
      return out;
    }
    case 'mcp_tool_call': {
      s.steps += 1;
      const out: EngineMessage[] = [{
        kind: 'tool_use', id, toolName: `mcp__${str(item.server) ?? 'mcp'}__${str(item.tool) ?? 'tool'}`, input: isObj(item.arguments) ? item.arguments : {},
      }];
      const err = isObj(item.error) ? str(item.error.message) : null;
      if (err !== null) out.push({ kind: 'tool_result', toolUseId: id, isError: true, content: err });
      return out;
    }
    case 'error': {
      const text = str(item.message);
      if (!text) return [];
      s.lastError = text;
      return [errorMessage(text)];
    }
    default:
      return []; // reasoning, todo lists, web searches: nothing the app shows
  }
}

/**
 * One Codex `ThreadEvent` as engine messages (spec §5). Updates `s`. Anything not understood is skipped, never thrown:
 * a newer Codex may add events or fields (spec §8).
 */
export function translateCodex(e: unknown, s: CodexTurnState, credential: string, now: number): EngineMessage[] {
  if (!isObj(e)) return [];
  switch (e.type) {
    case 'thread.started': {
      const id = str(e.thread_id);
      if (!id) return [];
      s.threadId = id;
      return [{ kind: 'session', sessionId: id, apiKeySource: credential }];
    }
    case 'item.started': {
      const item = isObj(e.item) ? e.item : null;
      if (!item || item.type !== 'command_execution') return [];
      s.steps += 1;
      return [{ kind: 'tool_use', id: str(item.id) ?? '', toolName: 'Bash', input: { command: str(item.command) ?? '' } }];
    }
    case 'item.completed':
      return isObj(e.item) ? completedItem(e.item, s) : [];
    case 'error': {
      const text = str(e.message);
      if (!text) return [];
      s.lastError = text;
      return [errorMessage(text)];
    }
    case 'turn.completed':
      return [{ kind: 'result', subtype: 'success', costUsd: 0, numTurns: turnSteps(s), durationMs: now - s.startedAt, isError: false }];
    case 'turn.failed': {
      const text = (isObj(e.error) ? str(e.error.message) : null) ?? 'Codex ended the turn with an error.';
      s.lastError = text;
      return [{ kind: 'result', subtype: 'error_during_execution', costUsd: 0, numTurns: turnSteps(s), durationMs: now - s.startedAt, isError: true, errorText: text }];
    }
    default:
      return [];
  }
}
