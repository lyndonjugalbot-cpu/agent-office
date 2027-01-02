import { execFile } from 'node:child_process';
import { PROVIDER_LABELS, type Provider, type TaskEvent } from '@agent-office/shared';
import { gitProgram, NO_REPO_COMMANDS } from '../git.js';
import { buildFirstPrompt } from '../runner/persona.js';

/** The longest handoff prompt the next provider gets (spec §6). */
export const HANDOFF_MAX_CHARS = 24_000;
const GIT_TIMEOUT_MS = 10_000;
/** The most of the git summary a handoff carries, so a big change list never pushes out the conversation. */
export const HANDOFF_CHANGES_MAX_CHARS = 4_000;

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
  const listed = o.changes && o.changes.length > HANDOFF_CHANGES_MAX_CHARS
    ? `${o.changes.slice(0, Math.max(o.changes.lastIndexOf('\n', HANDOFF_CHANGES_MAX_CHARS), 1) > 1 ? o.changes.lastIndexOf('\n', HANDOFF_CHANGES_MAX_CHARS) : HANDOFF_CHANGES_MAX_CHARS)}\n(more changes left out)`
    : o.changes;
  const changes = listed?.trim()
    ? `Uncommitted changes in the project folder:\n${listed.trimEnd()}`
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

/** Settings that turn these filters off. Passed in the environment, because `-c` can't name a filter with a `=` in it. */
function filtersOff(keys: string[]): NodeJS.ProcessEnv {
  const names = new Set(keys.filter((k) => k.startsWith('filter.') && k.lastIndexOf('.') > 'filter.'.length).map((k) => k.slice(0, k.lastIndexOf('.'))));
  const settings = [...names].flatMap((n) => [[`${n}.clean`, ''], [`${n}.smudge`, ''], [`${n}.process`, ''], [`${n}.required`, 'false']] as const);
  return Object.fromEntries([
    ['GIT_CONFIG_COUNT', String(settings.length)],
    ...settings.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]]),
  ]) as NodeJS.ProcessEnv;
}

/**
 * `git status --short` and `git diff --stat` for the folder; null when it isn't a repository or git fails. The agents
 * can write to the folder, `.git/config` included, so git runs with every repository-configured command off
 * (fsmonitor, filters, external diff, textconv) and never prompts or takes locks. Repositories inside it have settings
 * of their own and are left out, and so is a folder that is itself laid out as a repository.
 */
export function gitChanges(folder: string): Promise<string | null> {
  const program = gitProgram();
  if (!program) return Promise.resolve(null);
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
  const git = (args: string[], settings: NodeJS.ProcessEnv = {}) => new Promise<{ code: unknown; out: string }>((resolve) => {
    execFile(program, [...NO_REPO_COMMANDS, ...args], { cwd: folder, env: { ...env, ...settings }, timeout: GIT_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (err, stdout) => resolve({ code: err ? err.code ?? 'stopped' : 0, out: stdout }));
  });
  return (async () => {
    // Exit code 1 is "none set". Any other failure means they aren't known, so nothing else is run.
    const filters = await git(['config', '-z', '--name-only', '--get-regexp', '^filter\\.']);
    if (filters.code !== 0 && filters.code !== 1) return null;
    const off = filtersOff(filters.out.split('\0'));
    const run = async (args: string[]): Promise<string | null> => {
      const r = await git(args, off);
      return r.code === 0 ? r.out : null;
    };
    const status = await run(['status', '--short', '--ignore-submodules=all']);
    if (status === null) return null;
    const stat = (await run(['diff', '--stat', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all'])) ?? '';
    const out = [status.trimEnd(), stat.trimEnd()].filter(Boolean).join('\n');
    return out || 'No uncommitted changes.';
  })();
}
