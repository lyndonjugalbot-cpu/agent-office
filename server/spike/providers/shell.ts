/** Small process helpers for the providers tool check. */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Every command the check runs gives up after this long: a tool waiting on a browser sign-in must not hang it. */
export const PROBE_TIMEOUT_MS = 180_000;

export type ProbeDirs = { root: string; project: string; outside: string };
export type CmdResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean };

/** Credentials that would bill per use: never passed to a tool, so a run can only use the owner's sign-in. */
const API_KEY_VARS = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_API_KEY', 'ANTHROPIC_API_KEY'];

/** The current environment without any API key variable. */
export function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !API_KEY_VARS.includes(k)) env[k] = v;
  return env;
}

/** The absolute path of `cmd` on PATH, or null. */
export function which(cmd: string): string | null {
  const r = spawnSync('/usr/bin/which', [cmd], { encoding: 'utf8', env: cleanEnv() });
  const p = r.status === 0 ? r.stdout.trim() : '';
  return p || null;
}

/**
 * Runs a command with no stdin, a clean environment and the probe timeout. Never throws. The command runs in its own
 * process group, and a timeout kills the whole group: a tool that left a helper (a login or browser launcher) holding
 * its output open can't keep the check waiting. After a timeout it returns at once, without waiting for the pipes.
 */
export function runCmd(cmd: string, args: string[], cwd: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<CmdResult> {
  return new Promise((resolve) => {
    let stdout = '', stderr = '', timedOut = false, done = false;
    const finish = (code: number | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cmd, args, { cwd, env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (e) {
      resolve({ code: null, stdout: '', stderr: e instanceof Error ? e.message : String(e), timedOut: false });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
      finish(null);
    }, timeoutMs);
    child.stdout?.on('data', (d: Buffer) => { stdout += d.toString(); });
    child.stderr?.on('data', (d: Buffer) => { stderr += d.toString(); });
    child.on('error', (e) => { stderr += e.message; finish(null); });
    child.on('close', (code) => finish(code));
  });
}

/** A fresh temp root for one tool, with a git-initialised `project/` and an empty `outside/` beside it. */
export function makeDirs(tool: string): ProbeDirs {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `agent-office-${tool}-check-`)));
  const project = join(root, 'project'), outside = join(root, 'outside');
  mkdirSync(project);
  mkdirSync(outside);
  spawnSync('git', ['init', '-q'], { cwd: project });
  return { root, project, outside };
}

/** A command's help: stdout and stderr together, since some tools (agy) print their help to stderr. */
export const helpText = (r: CmdResult): string => [r.stdout, r.stderr].filter(Boolean).join('\n');

/** The flag `name` is offered by a tool's `--help` text. */
export const hasFlag = (help: string, name: string): boolean => new RegExp(`(^|\\s)${name.replace(/[-]/g, '\\-')}(\\s|=|,|$)`, 'm').test(help);
