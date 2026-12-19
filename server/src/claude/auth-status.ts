import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CLAUDE_STATES, type ClaudeState, type ClaudeStatus } from '@agent-office/shared';
import { NOT_SIGNED_IN_MESSAGE, agentEnv } from '../runner/claude-engine.js';

export type AuthReading = Omit<ClaudeStatus, 'checkedAt'>;
export type AuthProbe = () => Promise<AuthReading>;

export const AUTH_CHECK_TIMEOUT_MS = 15_000;
export const AUTH_RECHECK_MS = 600_000;
/** After a check that could not tell (unavailable), the next one comes this soon, once (M6). */
export const AUTH_UNAVAILABLE_RETRY_MS = 30_000;
/** Name of the file in the app's folder that overrides AGENT_OFFICE_FAKE_AUTH while the server runs. */
export const FAKE_AUTH_FILE = 'fake-auth';

const reading = (state: ClaudeState, email: string | null = null, plan: string | null = null, expiresAt: string | null = null): AuthReading => ({
  state,
  email,
  plan,
  expiresAt,
});

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function parseExpiry(v: unknown): string | null {
  let ms: number;
  if (typeof v === 'number' && Number.isFinite(v)) ms = v < 1e12 ? v * 1000 : v;
  else if (typeof v === 'string') ms = Date.parse(v);
  else return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Reads `claude auth status --json` output. Only five fields are kept; everything else is dropped. */
export function parseAuthStatus(stdout: string): AuthReading {
  try {
    return parseAuthStatusUnsafe(stdout);
  } catch {
    return reading('unavailable');
  }
}

function parseAuthStatusUnsafe(stdout: string): AuthReading {
  let j: unknown;
  try {
    j = JSON.parse(stdout);
  } catch {
    return reading('unavailable');
  }
  if (typeof j !== 'object' || j === null || Array.isArray(j)) return reading('unavailable');
  const o = j as Record<string, unknown>;
  if (o.loggedIn === false) return reading('signed_out');
  if (o.loggedIn !== true) return reading('unavailable');
  if (o.authMethod !== 'claude.ai') return reading('wrong_method');
  return reading('signed_in', str(o.email), str(o.subscriptionType), parseExpiry(o.loginExpiresAt));
}

/** Asks the bundled Claude Code binary. Output is parsed even on a non-zero exit (it may exit 1 when signed out). */
export function binaryProbe(claudeConfigDir: string, binary: string | null): AuthProbe {
  return () =>
    new Promise((resolve) => {
      if (!binary) return resolve(reading('unavailable'));
      execFile(
        binary,
        ['auth', 'status', '--json'],
        { env: agentEnv(claudeConfigDir), timeout: AUTH_CHECK_TIMEOUT_MS, maxBuffer: 65536 },
        (err, stdout) => {
          const out = stdout || ((err as { stdout?: string } | null)?.stdout ?? '');
          resolve(out ? parseAuthStatus(String(out)) : reading('unavailable'));
        },
      );
    });
}

const isState = (s: string): s is ClaudeState => (CLAUDE_STATES as readonly string[]).includes(s);

/** A stand-in for tests and the e2e run. The override file, read on every call, beats the environment value. */
export function fakeProbe(o: { envValue: string | undefined; overrideFile: string }): AuthProbe {
  if (o.envValue !== undefined && !isState(o.envValue)) {
    throw new Error(`AGENT_OFFICE_FAKE_AUTH must be one of ${CLAUDE_STATES.join(', ')}.`);
  }
  const fallback: ClaudeState = (o.envValue as ClaudeState | undefined) ?? 'signed_in';
  return async () => {
    let state = fallback;
    try {
      const v = readFileSync(o.overrideFile, 'utf8').trim();
      if (isState(v)) state = v;
    } catch {
      // No override file.
    }
    return state === 'signed_in' ? reading('signed_in', 'you@example.com', 'max') : reading(state);
  };
}

const REFUSALS: Record<Exclude<ClaudeState, 'signed_in'>, string> = {
  signed_out: NOT_SIGNED_IN_MESSAGE,
  wrong_method:
    'This sign-in bills the API. Sign out, then sign in with your Claude subscription: pnpm claude-logout, then pnpm claude-login.',
  unavailable: "Couldn't check the Claude sign-in. Run pnpm claude-login, or try again.",
};

/** Resolves the reading when signed in with the subscription; otherwise rejects with a message for the owner. */
export async function requireSignedIn(probe: AuthProbe): Promise<AuthReading> {
  const r = await probe();
  if (r.state === 'signed_in') return r;
  throw new Error(REFUSALS[r.state]);
}

export class ClaudeAuth {
  private current: ClaudeStatus = { state: 'unavailable', email: null, plan: null, expiresAt: null, checkedAt: null };
  private inflight: Promise<ClaudeStatus> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private started = false;
  /** The last result was unavailable too: its quick retry has been used. */
  private retriedUnavailable = false;

  constructor(
    private readonly d: {
      probe: AuthProbe;
      onChange?: (s: ClaudeStatus) => void;
      now?: () => Date;
      timeoutMs?: number;
      recheckMs?: number;
      unavailableRetryMs?: number;
    },
  ) {}

  status(): ClaudeStatus {
    return this.current;
  }

  signedIn(): boolean {
    return this.current.state === 'signed_in';
  }

  /** One check at a time: callers during a pending check share its result. */
  check(): Promise<ClaudeStatus> {
    if (this.inflight) return this.inflight;
    const p = this.run().finally(() => {
      this.inflight = null;
    });
    this.inflight = p;
    return p;
  }

  private async run(): Promise<ClaudeStatus> {
    let timeout: NodeJS.Timeout | undefined;
    const limit = new Promise<AuthReading>((resolve) => {
      timeout = setTimeout(() => resolve(reading('unavailable')), this.d.timeoutMs ?? AUTH_CHECK_TIMEOUT_MS);
      timeout.unref();
    });
    let r: AuthReading;
    try {
      r = await Promise.race([this.d.probe(), limit]);
    } catch {
      r = reading('unavailable');
    } finally {
      clearTimeout(timeout);
    }
    this.current = { ...r, checkedAt: (this.d.now?.() ?? new Date()).toISOString() };
    this.d.onChange?.(this.current);
    this.arm();
    return this.current;
  }

  private arm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    // M6: a check that could not tell is tried again once after 30 s (a slow first start, say); then every 10 minutes.
    const unavailable = this.current.state === 'unavailable';
    const quick = unavailable && !this.retriedUnavailable;
    this.retriedUnavailable = unavailable;
    if (!this.started || this.signedIn()) return;
    const delay = quick ? (this.d.unavailableRetryMs ?? AUTH_UNAVAILABLE_RETRY_MS) : (this.d.recheckMs ?? AUTH_RECHECK_MS);
    this.timer = setTimeout(() => void this.check(), delay);
    this.timer.unref();
  }

  /** Checks now, then keeps rechecking while not signed in: 30 s after a first unavailable, otherwise every 10 minutes. */
  start(): void {
    this.started = true;
    void this.check();
  }

  stop(): void {
    this.started = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
