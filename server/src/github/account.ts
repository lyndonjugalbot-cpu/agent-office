import type { GitHubState, GitHubStatus } from '@agent-office/shared';
import { AbortError } from '../errors.js';
import { GH_MISSING, GitHubError, SIGNED_OUT, UNREACHABLE, type GitHub } from './client.js';

/** GitHub's own codes stop working after 15 minutes. */
const SIGN_IN_MS = 15 * 60_000;
/** The name hardly ever changes, and a sign-out shows as soon as anything else is asked. */
const KNOWN_MS = 10 * 60_000;
export const SIGN_IN_LATE = 'Nobody typed the code in time. Try again.';

interface Known { state: Exclude<GitHubState, 'signing_in'>; login: string | null; error: string | null }
interface SignIn { stop: AbortController; code: string | null; url: string | null; ready: Promise<GitHubStatus> }

/** Who is signed in to GitHub on this computer, and the sign-in itself (GitHub trigger spec §10). The token stays with gh. */
export class GitHubAccount {
  private known: Known = { state: 'unknown', login: null, error: null };
  private askedAt = 0;
  private asking: Promise<void> | null = null;
  private signing: SignIn | null = null;
  private readonly closing = new AbortController();
  private told = JSON.stringify(this.status());

  constructor(private readonly d: { github: GitHub; onChange?: () => void; now?: () => Date; signInMs?: number }) {}

  /** What is known, without asking. */
  status(): GitHubStatus {
    if (this.signing) return { state: 'signing_in', login: null, code: this.signing.code, url: this.signing.url, error: null };
    return { ...this.known, code: null, url: null };
  }

  /** Asks GitHub now. Calls at the same time share one question. */
  async check(signal?: AbortSignal): Promise<GitHubStatus> {
    await this.ask(signal);
    return this.status();
  }

  /** The account's name, asked for again after 10 minutes. */
  async login(signal?: AbortSignal): Promise<string> {
    const fresh = Math.abs(this.now() - this.askedAt) < KNOWN_MS;
    if (!(this.known.state === 'signed_in' && fresh)) await this.ask(signal);
    const { state, login } = this.known;
    if (state === 'signed_in' && login !== null) return login;
    if (state === 'missing') throw new GitHubError('missing', GH_MISSING);
    throw state === 'unreachable' ? new GitHubError('unreachable', UNREACHABLE) : new GitHubError('signed_out', SIGNED_OUT);
  }

  /** What another question to GitHub said about the account. */
  failed(e: GitHubError): void {
    if (e.kind !== 'signed_out' && e.kind !== 'missing') return;
    this.known = { state: e.kind, login: null, error: this.known.error };
    this.tell();
  }

  /** Answers as soon as there is a code to type, or with what went wrong. The rest happens on GitHub's page. */
  signIn(): Promise<GitHubStatus> {
    if (this.signing) return this.signing.ready;
    const s: SignIn = { stop: new AbortController(), code: null, url: null, ready: Promise.resolve(this.status()) };
    this.signing = s;
    this.known = { ...this.known, error: null };
    s.ready = this.start(s);
    return s.ready;
  }

  cancelSignIn(): GitHubStatus {
    this.signing?.stop.abort();
    this.signing = null;
    this.tell();
    return this.status();
  }

  /** With the app: nothing is asked or told any more. */
  stop(): void {
    this.closing.abort();
    this.signing?.stop.abort();
    this.signing = null;
  }

  private now(): number {
    return (this.d.now?.() ?? new Date()).getTime();
  }

  private async start(s: SignIn): Promise<GitHubStatus> {
    // Somebody may have signed in outside the app meanwhile, as with gh in a terminal.
    await this.ask().catch(() => {});
    if (this.signing !== s) return this.status();
    if (this.known.state === 'signed_in' || this.known.state === 'missing') {
      this.signing = null;
      this.tell();
      return this.status();
    }
    return new Promise((resolve) => {
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        s.stop.abort();
      }, this.d.signInMs ?? SIGN_IN_MS);
      const onCode = (code: string, url: string): void => {
        s.code = code;
        s.url = url;
        this.tell();
        resolve(this.status());
      };
      void this.d.github.signIn(onCode, s.stop.signal)
        .then(() => null, (e: unknown) => e as Error)
        .then(async (error) => {
          clearTimeout(timer);
          if (!error) await this.ask().catch(() => {});
          if (this.signing === s) { // not cancelled, and not another one by now
            this.signing = null;
            if (error) {
              const missing = error instanceof GitHubError && error.kind === 'missing';
              this.known = { state: missing ? 'missing' : this.known.state, login: null, error: late ? SIGN_IN_LATE : error.message };
            }
            this.tell();
          }
          resolve(this.status());
        });
    });
  }

  private async ask(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new AbortError('Stopped');
    this.asking ??= this.question().finally(() => void (this.asking = null));
    if (!signal) return this.asking;
    // Others may wait for the same answer, so a stop only ends the waiting.
    let stop = (): void => {};
    const stopped = new Promise<never>((_, reject) => {
      stop = () => reject(new AbortError('Stopped'));
      signal.addEventListener('abort', stop, { once: true });
    });
    try {
      await Promise.race([this.asking, stopped]);
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  private async question(): Promise<void> {
    try {
      const login = await this.d.github.me(this.closing.signal);
      this.askedAt = this.now();
      this.known = { state: 'signed_in', login, error: null };
    } catch (e) {
      if (!(e instanceof GitHubError)) throw e;
      if (e.kind === 'missing' || e.kind === 'signed_out') this.known = { state: e.kind, login: null, error: this.known.error };
      else this.known = { ...this.known, state: 'unreachable' };
    }
    this.tell();
  }

  /** Says so once when something changed. */
  private tell(): void {
    const now = JSON.stringify(this.status());
    if (now === this.told || this.closing.signal.aborted) return;
    this.told = now;
    this.d.onChange?.();
  }
}
