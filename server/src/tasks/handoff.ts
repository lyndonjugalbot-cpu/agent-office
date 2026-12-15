import { execFile } from 'node:child_process';
import { PROVIDER_LABELS, type Provider, type TaskEvent } from '@agent-office/shared';
import { buildFirstPrompt } from '../runner/persona.js';

/** The longest handoff prompt the next provider gets (spec §6). */
export const HANDOFF_MAX_CHARS = 24_000;
const GIT_TIMEOUT_MS = 10_000;

export interface HandoffInput {
  instructions: string;
  brief: string;
  events: TaskEvent[];
  /** `git status --short` and `git diff --stat` of the project folder, or null when there is none to show. */
  changes: string | null;
  from: Provider;
  to: Provider;
  /** limit: `from` reached its plan limit. back: the agent's own provider (`to`) is available again. */
  why: 'limit' | 'back';
  maxChars?: number;
}

/** One line of the conversation per event the next agent needs; null for bookkeeping (waiting, finished). */
function line(e: TaskEvent): string | null {
  const text = e.summary.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  switch (e.kind) {
    case 'replied': return `Owner: ${text}`;
    case 'said': return `Agent: ${text}`;
    case 'action': return `Action: ${text}`;
    case 'action_failed': return `Action failed: ${text}`;
    case 'approval': return `Approval: ${text}`;
    default: return null;
  }
}

/**
 * The next provider's first prompt when a task moves between providers: a conversation can't move between companies,
 * so it starts from the brief and task, the conversation so far (newest kept, oldest dropped first), the folder's
 * uncommitted changes, and who worked on it before. At most `maxChars` (spec §6).
 */
export function buildHandoff(o: HandoffInput): string {
  const max = o.maxChars ?? HANDOFF_MAX_CHARS;
  const who = o.why === 'limit'
    ? `${PROVIDER_LABELS[o.from]} worked on this task before you and reached its plan limit.`
    : `${PROVIDER_LABELS[o.from]} worked on this task while ${PROVIDER_LABELS[o.to]} was at its plan limit.`;
  const head = `${buildFirstPrompt(o.brief, o.instructions)}\n\n${who} Continue the task from where it was left. `
    + 'Read the project files to see the current state; do not redo finished work.';
  const changes = o.changes?.trim()
    ? `Uncommitted changes in the project folder:\n${o.changes.trimEnd()}`
    : 'No git summary of the project folder is available.';
  const lines = o.events.map(line).filter((l): l is string => l !== null);
  const assemble = (kept: string[], dropped: number): string => {
    const conv = kept.length || dropped
      ? `Conversation so far:\n${dropped ? `(${dropped} earlier entries left out)\n` : ''}${kept.join('\n')}`
      : 'Conversation so far: none.';
    return `${head}\n\n${conv}\n\n${changes}`;
  };
  // Keep the newest lines that fit; the brief, task, who-line and changes always stay.
  const kept: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    if (assemble([lines[i]!, ...kept], i).length > max) break;
    kept.unshift(lines[i]!);
  }
  const out = assemble(kept, lines.length - kept.length);
  return out.length <= max ? out : out.slice(0, max);
}

/** `git status --short` and `git diff --stat` for the folder; null when it isn't a repository or git fails. */
export function gitChanges(folder: string): Promise<string | null> {
  const run = (args: string[]): Promise<string | null> => new Promise((resolve) => {
    execFile('git', args, { cwd: folder, timeout: GIT_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (err, stdout) => resolve(err ? null : stdout));
  });
  return (async () => {
    const status = await run(['status', '--short']);
    if (status === null) return null;
    const stat = (await run(['diff', '--stat'])) ?? '';
    const out = [status.trimEnd(), stat.trimEnd()].filter(Boolean).join('\n');
    return out || 'No uncommitted changes.';
  })();
}
