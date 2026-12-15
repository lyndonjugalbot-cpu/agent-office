/**
 * ChatGPT and Gemini sign-in status for Settings (providers spec §5 "Provider status", findings items 2 and 7).
 * Checking never starts a run and never uses an API key. Claude's card is built from the existing Claude check.
 */
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import {
  PROVIDERS, RUNNABLE_PROVIDERS,
  type ClaudeState, type ClaudeView, type Provider, type ProviderStatus,
} from '@agent-office/shared';
import { AUTH_CHECK_TIMEOUT_MS, AUTH_RECHECK_MS } from '../claude/auth-status.js';
import { asUnpackedPath } from '../claude/binary.js';

export type ProviderReading = { installed: boolean; state: ClaudeState; detail: string | null };
export type ProviderProbe = () => Promise<ProviderReading>;
export type OtherProvider = Exclude<Provider, 'claude'>;
export type ProviderProbes = Record<OtherProvider, ProviderProbe>;

const OTHERS: readonly OtherProvider[] = ['chatgpt', 'gemini'];
/** Keys that would bill per use: never passed to a status check. */
const API_KEY_VARS = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_API_KEY'];

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const k of API_KEY_VARS) delete env[k];
  return env;
}

/** `codex login status`: its exit code (null when it timed out) and output, read into a status. */
export function parseCodexLoginStatus(code: number | null, text: string): ProviderReading {
  if (code === null) return { installed: true, state: 'unavailable', detail: null };
  if (/api key/i.test(text)) return { installed: true, state: 'wrong_method', detail: null };
  if (code === 0 && /Logged in using ChatGPT/i.test(text)) return { installed: true, state: 'signed_in', detail: 'ChatGPT plan' };
  return { installed: true, state: 'signed_out', detail: null };
}

/** Runs `codex login status`; a hang (a browser sign-in waiting) reads as unavailable after the timeout. */
export function codexProbe(bin: string | null | (() => string | null), timeoutMs = AUTH_CHECK_TIMEOUT_MS): ProviderProbe {
  return () =>
    new Promise((resolve) => {
      const resolved = typeof bin === 'function' ? bin() : bin;
      if (!resolved) return resolve({ installed: false, state: 'unavailable', detail: null });
      execFile(resolved, ['login', 'status'], { env: cleanEnv(), timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 65536 }, (err, stdout, stderr) => {
        const e = err as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
        const code = e === null ? 0 : e.killed || typeof e.code !== 'number' ? null : e.code;
        resolve(parseCodexLoginStatus(code, `${stdout}\n${stderr}`));
      });
    });
}

/** Antigravity has no status command (findings item 7): installed or not is all that can be told. */
export function agyProbe(bin: string | null | (() => string | null)): ProviderProbe {
  return async () => {
    const resolved = typeof bin === 'function' ? bin() : bin;
    return resolved ? { installed: true, state: 'unavailable', detail: 'Antigravity has no sign-in check yet' } : { installed: false, state: 'unavailable', detail: null };
  };
}

/** Stand-ins for tests and the e2e run: no process is started. */
/**
 * Status checks that start no tool (tests, e2e). ChatGPT is signed in unless `chatgptOverride` (a file, read on every
 * check) says `signed_out`, so e2e can take it away.
 */
export function fakeProviderProbes(chatgptOverride?: string): ProviderProbes {
  return {
    chatgpt: async () => {
      let out = false;
      try {
        out = chatgptOverride !== undefined && readFileSync(chatgptOverride, 'utf8').trim() === 'signed_out';
      } catch {
        // No override file.
      }
      return out ? { installed: true, state: 'signed_out', detail: null } : { installed: true, state: 'signed_in', detail: 'ChatGPT plan' };
    },
    gemini: agyProbe('agy'),
  };
}

/** Platform-appropriate PATH lookup command (`where.exe` on Windows, `which` on POSIX). */
export function pathLookupCommand(cmd: string, platform: NodeJS.Platform = process.platform): { file: string; args: string[] } {
  return platform === 'win32' ? { file: 'where.exe', args: [cmd] } : { file: 'which', args: [cmd] };
}

/** Picks the executable path from `which`/`where.exe` stdout, preferring `.exe`/`.cmd` over extensionless POSIX shims on win32. */
export function pickPathCandidate(stdout: string, platform: NodeJS.Platform = process.platform): string | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  if (platform === 'win32') {
    const exe = lines.find((l) => /\.(exe|cmd|bat)$/i.test(l));
    if (exe) return exe;
  }
  return lines[0] ?? null;
}

/** The path of a command on PATH, or null. */
export function onPath(cmd: string, platform: NodeJS.Platform = process.platform): string | null {
  const { file, args } = pathLookupCommand(cmd, platform);
  const r = spawnSync(file, args, { encoding: 'utf8', env: cleanEnv() });
  if (r.status !== 0 || !r.stdout) return null;
  return pickPathCandidate(r.stdout, platform);
}

const CODEX_TARGETS: Record<string, { pkg: string; triple: string; bin: string }> = {
  'darwin-arm64': { pkg: '@openai/codex-darwin-arm64', triple: 'aarch64-apple-darwin', bin: 'codex' },
  'darwin-x64': { pkg: '@openai/codex-darwin-x64', triple: 'x86_64-apple-darwin', bin: 'codex' },
  'linux-x64': { pkg: '@openai/codex-linux-x64', triple: 'x86_64-unknown-linux-musl', bin: 'codex' },
  'linux-arm64': { pkg: '@openai/codex-linux-arm64', triple: 'aarch64-unknown-linux-musl', bin: 'codex' },
  'win32-x64': { pkg: '@openai/codex-win32-x64', triple: 'x86_64-pc-windows-msvc', bin: 'codex.exe' },
  'win32-arm64': { pkg: '@openai/codex-win32-arm64', triple: 'aarch64-pc-windows-msvc', bin: 'codex.exe' },
};

/** Resolves `codex` from PATH first, falling back to `@openai/codex-sdk`'s bundled platform binary (unpacked from asar). */
export function resolveCodexBinary(): string | null {
  const fromPath = onPath('codex');
  if (fromPath) return fromPath;
  const t = CODEX_TARGETS[`${process.platform}-${process.arch}`];
  if (!t) return null;
  try {
    const sdkReq = createRequire(createRequire(import.meta.url).resolve('@openai/codex-sdk'));
    const pkgDir = dirname(sdkReq.resolve(`${t.pkg}/package.json`));
    const candidate = asUnpackedPath(join(pkgDir, 'vendor', t.triple, 'codex', t.bin));
    return existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function realProviderProbes(): ProviderProbes {
  return { chatgpt: codexProbe(() => resolveCodexBinary()), gemini: agyProbe(() => onPath('agy')) };
}

type Entry = ProviderReading & { checkedAt: string };

/** The last reading per provider, rechecked every AUTH_RECHECK_MS while started. */
export class ProviderStatuses {
  private readonly readings = new Map<OtherProvider, Entry>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly d: { probes: ProviderProbes; onChange?: () => void; now?: () => Date; recheckMs?: number }) {}

  async check(p: OtherProvider): Promise<ProviderStatus> {
    const r = await this.d.probes[p]();
    const before = this.readings.get(p);
    this.readings.set(p, { ...r, checkedAt: (this.d.now?.() ?? new Date()).toISOString() });
    const changed = !before || before.installed !== r.installed || before.state !== r.state || before.detail !== r.detail;
    if (changed) this.d.onChange?.();
    return this.entry(p);
  }

  /** The last reading's state ('unavailable' before the first check). */
  state(p: OtherProvider): ProviderStatus['state'] {
    return this.readings.get(p)?.state ?? 'unavailable';
  }

  /** True only once a check read the provider as signed in on its plan: its work may start (spec §5). */
  signedIn(p: OtherProvider): boolean {
    return this.state(p) === 'signed_in';
  }

  private entry(p: OtherProvider): ProviderStatus {
    const r = this.readings.get(p);
    return {
      provider: p,
      installed: r?.installed ?? false,
      state: r?.state ?? 'unavailable',
      detail: r?.detail ?? null,
      checkedAt: r?.checkedAt ?? null,
      runnable: RUNNABLE_PROVIDERS.includes(p),
    };
  }

  /** All three cards, in PROVIDERS order; Claude's comes from the Claude sign-in view. */
  statuses(claude: ClaudeView): ProviderStatus[] {
    return PROVIDERS.map((p) => {
      if (p !== 'claude') return this.entry(p);
      const who = [claude.email, claude.plan ? `${cap(claude.plan)} plan` : null].filter(Boolean).join(' · ');
      return {
        provider: p,
        installed: claude.state !== 'unavailable',
        state: claude.state,
        detail: who || null,
        checkedAt: claude.checkedAt,
        runnable: RUNNABLE_PROVIDERS.includes(p),
      };
    });
  }

  start(): void {
    const all = (): void => {
      for (const p of OTHERS) void this.check(p).catch((err) => console.error(`${p} status check failed:`, err));
    };
    all();
    this.timer = setInterval(all, this.d.recheckMs ?? AUTH_RECHECK_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
