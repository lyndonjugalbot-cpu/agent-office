import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { Codex, type ThreadOptions } from '@openai/codex-sdk';
import type { AgentEngine, EngineMessage, EngineRunParams } from '../runner/engine.js';
import { newTurnState, translateCodex } from './codex-translate.js';
import { cleanEnv } from './status.js';

export type CodexThread = { runStreamed(input: string, o: { signal?: AbortSignal }): Promise<{ events: AsyncIterable<unknown> }> };
export interface CodexClient {
  startThread(o: ThreadOptions): CodexThread;
  resumeThread(id: string, o: ThreadOptions): CodexThread;
}

/**
 * Findings item 4: workspace-write lets Codex write to $TMPDIR and /tmp unless both are excluded. With them excluded,
 * the owner's run showed writes outside the project folder refused. `writable_roots: []` overrides any extra folders
 * the owner's own Codex config allows. Never run without them (spec §8).
 */
export const CODEX_SANDBOX_CONFIG = {
  sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true, writable_roots: [] as string[] },
};

/** The sandbox every ChatGPT run gets: the project folder only, no network, nothing to approve. `readOnly`: no changes either. */
export function codexThreadOptions(cwd: string, model: string, readOnly = false): ThreadOptions {
  return {
    sandboxMode: readOnly ? 'read-only' : 'workspace-write', networkAccessEnabled: false, approvalPolicy: 'never', skipGitRepoCheck: true,
    webSearchMode: 'disabled', workingDirectory: cwd, ...(model === 'default' ? {} : { model }),
  };
}

/**
 * The setting that keeps a run from loading Codex settings found in its project (`.codex/config.toml`). They can name
 * commands that Codex starts outside its sandbox, and anything that writes in the folder can leave some there. Codex
 * would load them: given a sandbox, it trusts the folder by itself. It looks at the folder and at the repository around
 * it, so every folder above is named as well. Claude runs don't load a project's settings either.
 */
export function ignoreProjectSettings(cwd: string): string {
  let real = cwd;
  try {
    real = realpathSync.native(cwd);
  } catch {
    // Not there: the run itself will say so.
  }
  const folders = new Set<string>();
  for (const start of [cwd, real]) for (let dir = start, last = ''; dir !== last; last = dir, dir = dirname(dir)) folders.add(dir);
  // Codex writes these names in lower case on Windows.
  if (process.platform === 'win32') for (const f of [...folders]) folders.add(f.toLowerCase());
  return `projects={${[...folders].map((f) => `${JSON.stringify(f)} = {trust_level = "untrusted"}`).join(', ')}}`;
}

/** The real client: the `codex` the status check found, without any API key in its environment. `settings`: more of Codex's own, as `key=value`. */
export function realCodexClient(bin: string | null, settings: string[] = []): CodexClient {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(cleanEnv())) if (v !== undefined) env[k] = v;
  const codex = new Codex({ ...(bin ? { codexPathOverride: bin } : {}), env, config: CODEX_SANDBOX_CONFIG, configOverrides: settings });
  return { startThread: (o) => codex.startThread(o), resumeThread: (id, o) => codex.resumeThread(id, o) };
}

/** Resolves when the signal aborts (at once if it already has). */
const aborted = (signal: AbortSignal): Promise<'aborted'> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve('aborted');
    else signal.addEventListener('abort', () => resolve('aborted'), { once: true });
  });

/**
 * Runs a ChatGPT agent through OpenAI Codex on the owner's ChatGPT sign-in (spec §5). One Codex thread per task: its
 * id is the session id. No cost is reported. A run stops after `stepLimit` tool steps (no-budgets spec §3).
 * `permissions` are not used: the sandbox is the fence (spec §7).
 */
export class CodexEngine implements AgentEngine {
  constructor(private d: {
    client: (settings: string[]) => CodexClient;
    credential: () => string;
    /** These settings, and those that turn off the owner's own Codex tools; it throws when it can't (see `codexToolsOff`). */
    toolsOff: (cwd: string, settings: string[]) => Promise<string[]>;
    now?: () => number;
  }) {}

  async *run(p: EngineRunParams): AsyncIterable<EngineMessage> {
    const credential = this.d.credential();
    if (credential !== 'none') {
      // The runner refuses a session off the subscription before anything else happens (Review Focus 3).
      yield { kind: 'session', sessionId: '', apiKeySource: credential };
      return;
    }
    const now = this.d.now ?? Date.now;
    const cap = p.stepLimit;
    const inner = new AbortController();
    const stop = () => inner.abort();
    if (p.abortSignal.aborted) return;
    p.abortSignal.addEventListener('abort', stop, { once: true });
    try {
      const always = [ignoreProjectSettings(p.cwd)];
      const settings = p.offline ? await this.d.toolsOff(p.cwd, always) : always;
      if (inner.signal.aborted) return;
      const client = this.d.client(settings);
      const options = codexThreadOptions(p.cwd, p.model, p.readOnly === true);
      const thread = p.resumeSessionId ? client.resumeThread(p.resumeSessionId, options) : client.startThread(options);
      const input = p.resumeSessionId ? p.prompt : `${p.systemPromptAppend}\n\n${p.prompt}`;
      const { events } = await thread.runStreamed(input, { signal: inner.signal });
      const it = events[Symbol.asyncIterator]();
      const s = newTurnState(now());
      const gone = aborted(inner.signal);
      try {
        for (;;) {
          // Raced against the stop, so a silent Codex can never hold the run open (Review Focus 4).
          const next = await Promise.race([it.next(), gone]);
          if (next === 'aborted' || next.done) return;
          const e = next.value;
          const messages = translateCodex(e, s, credential, now());
          const over = s.steps > cap;
          const isStart = typeof e === 'object' && e !== null && (e as { type?: unknown }).type === 'item.started';
          // A step past the cap never runs; work already done (a completed change) is still reported.
          if (!(over && isStart)) for (const m of messages) yield m;
          if (over) {
            inner.abort();
            yield { kind: 'result', subtype: 'error_max_turns', costUsd: 0, numTurns: cap, durationMs: now() - s.startedAt, isError: false };
            return;
          }
        }
      } finally {
        void Promise.resolve(it.return?.()).catch(() => undefined);
      }
    } finally {
      p.abortSignal.removeEventListener('abort', stop);
      inner.abort();
    }
  }
}
