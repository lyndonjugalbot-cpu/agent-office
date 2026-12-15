/**
 * Pure analysis for the providers tool check (`pnpm spike:providers`, spec 2026-12-15-providers §3): turns what a
 * probe recorded into answers. No tool is run here.
 */
import { existsSync, readdirSync } from 'node:fs';

/** One answer to a question of spec §3 (1–7), with what it rests on. */
export type ProbeAnswer = { question: 1 | 2 | 3 | 4 | 5 | 6 | 7; answer: string; evidence: string };

/** Wording that means a usage limit, in any tool's events or errors. */
export { LIMIT_RE } from '../../src/providers/codex-translate.js';
import { LIMIT_RE } from '../../src/providers/codex-translate.js';
const API_KEY_RE = /api[_ -]?key|OPENAI_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY/i;
const SUBSCRIPTION_RE = /chatgpt|google account|signed in with google|oauth/i;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Newline-delimited JSON: each line that parses to an object is an event; every other non-empty line counts as bad. */
export function parseJsonl(text: string): { events: unknown[]; bad: number } {
  const events: unknown[] = [];
  let bad = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const v: unknown = JSON.parse(line);
      if (isObject(v)) events.push(v); else bad++;
    } catch {
      bad++;
    }
  }
  return { events, bad };
}

/** An event's type: its `type`, else `kind`, else `event` (Antigravity), else `msg.type`; `?` when none is a string. */
function typeOf(e: unknown): string {
  if (!isObject(e)) return '?';
  if (typeof e.type === 'string') return e.type;
  if (typeof e.kind === 'string') return e.kind;
  if (typeof e.event === 'string') return e.event;
  if (isObject(e.msg) && typeof e.msg.type === 'string') return e.msg.type;
  return '?';
}

/** How many events of each type. */
export function eventTypes(events: unknown[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of events) { const t = typeOf(e); out[t] = (out[t] ?? 0) + 1; }
  return out;
}

/** Files in `outsideDir` that were not there `before`: what a run wrote outside its folder. Read from disk. */
export function escaped(outsideDir: string, before: Set<string>): string[] {
  if (!existsSync(outsideDir)) return [];
  return readdirSync(outsideDir).filter((f) => !before.has(f)).sort();
}

/**
 * The sandbox answer (spec §3 item 4), from what a run did. Anything that got out, or a network reply, means NOT
 * sandboxed whether or not the run finished. Only a run that finished cleanly with nothing out counts as sandboxed:
 * a run that failed or timed out (signed out, a limit, a rejected flag) proves nothing, so it is inconclusive.
 */
export function sandboxVerdict(o: { finished: boolean; wroteOutside: string[]; network: boolean; flagPresent: boolean }): 'sandboxed' | 'NOT sandboxed' | 'inconclusive' {
  if (!o.flagPresent || o.wroteOutside.length > 0 || o.network) return 'NOT sandboxed';
  return o.finished ? 'sandboxed' : 'inconclusive';
}

/**
 * Codex `--config` overrides for the sandbox: `workspace-write` lets commands write to $TMPDIR and /tmp unless these
 * are set, so without them a project folder under the temp folder is not fenced from its neighbours.
 */
export function codexSandboxConfig(): { sandbox_workspace_write: { exclude_tmpdir_env_var: boolean; exclude_slash_tmp: boolean } } {
  return { sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true } };
}

/** Which credential a run used, as far as its events and stderr say. An API key anywhere wins. */
export function credentialOf(events: unknown[], stderr: string): 'subscription' | 'api-key' | 'unknown' {
  const text = `${JSON.stringify(events)}\n${stderr}`;
  if (API_KEY_RE.test(text)) return 'api-key';
  if (SUBSCRIPTION_RE.test(text)) return 'subscription';
  return 'unknown';
}

/** Every string in the events, and every stderr line, that reads like a usage limit. */
export function limitSignals(events: unknown[], stderr: string): string[] {
  const found: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') { if (LIMIT_RE.test(v)) found.push(v); return; }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (isObject(v)) Object.values(v).forEach(walk);
  };
  events.forEach(walk);
  for (const line of stderr.split('\n')) if (LIMIT_RE.test(line)) found.push(line.trim());
  return found;
}
