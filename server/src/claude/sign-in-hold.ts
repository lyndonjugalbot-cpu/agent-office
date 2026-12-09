import type { ClaudeStatus } from '@agent-office/shared';

/**
 * Holds the queue after a run ends with a sign-in failure or a subscription-only refusal (R13, R22).
 *
 * The sign-in is checked again at once, and nothing starts until that check settles. Claude Code's status check only
 * sees that a sign-in is stored on this machine, so a refusal it can't see (a revoked or expired sign-in, a lapsed
 * plan, an organisation block, a run that was not on the subscription) still reads signed in. Then the queue latches
 * closed: no task starts until the owner presses Check again and that check says signed in. No other check opens it
 * (not the 10-minute one, not the first one), so a refusal never burns through the queue one task at a time.
 */
export class SignInHold {
  /** Re-checks under way after a failure. */
  private pending = 0;
  /** The latest re-check, with its decision: the owner's check waits for it. */
  private recheck: Promise<void> | null = null;
  /** The refusal that latched the queue, or null. */
  private refusal: string | null = null;

  constructor(
    private readonly d: {
      claude: { check(): Promise<ClaudeStatus>; signedIn(): boolean };
      /** The hold changed: tell clients (the settings view carries it). */
      announce: () => void;
      /** The owner's check opened the queue: start the work. */
      kick: () => void;
    },
  ) {}

  /** Whether the queue may start work: a good sign-in, no re-check under way, nothing latched. */
  open(): boolean {
    return this.pending === 0 && this.refusal === null && this.d.claude.signedIn();
  }

  /** The refusal holding the queue, or null. */
  held(): string | null {
    return this.refusal;
  }

  /** A run failed with `message`, a sign-in failure: hold the queue, check again, and latch if it still says signed in. */
  failed(message: string): void {
    this.pending++;
    const r = this.d.claude
      .check()
      .catch(() => undefined)
      .then(() => {
        this.pending--;
        if (!this.d.claude.signedIn()) return; // the sign-in itself holds the queue until it is back
        this.refusal = message;
        this.safely('Announcing the Claude sign-in hold failed:', this.d.announce);
      });
    this.recheck = r;
    void r.finally(() => {
      if (this.recheck === r) this.recheck = null;
    });
  }

  /**
   * The owner's Check again. It waits for a re-check under way (so it never races a latch being set), checks now,
   * and when that says signed in it clears the latch and starts the queue.
   */
  async ownerCheck(): Promise<ClaudeStatus> {
    if (this.recheck) await this.recheck;
    const st = await this.d.claude.check();
    if (st.state !== 'signed_in') return st;
    if (this.refusal !== null) {
      this.refusal = null;
      this.safely('Announcing the Claude sign-in hold failed:', this.d.announce);
    }
    this.safely('Restarting the queue after Check again failed:', this.d.kick);
    return st;
  }

  private safely(what: string, f: () => void): void {
    try {
      f();
    } catch (err) {
      console.error(what, err);
    }
  }
}
