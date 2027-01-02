import {
  PULLS_KEPT, REVIEW_SIGNATURE, REVIEW_TEXT_MAX, type AutomationRun, type PostReviewBody, type PullRequestStart, type PullReview, type PullStatus, type PullView,
} from '@agent-office/shared';
import type { Automations, ReviewInfo } from '../automations/automations.js';
import { ConflictError, NotFoundError } from '../errors.js';
import type { GitHubAccount } from '../github/account.js';
import { GitHubError, PULLS_PAGE, pullUrl, type GitHub, type GitHubPull, type PullDetail } from '../github/client.js';
import { NO_FOLDER, NO_REPO } from '../github/repo.js';
import type { Projects } from '../projects/projects.js';
import type { AutomationPullRow, AutomationRow, AutomationRunRow, Store, TaskRow } from '../store/types.js';
import type { Workplace } from '../tasks/scheduler.js';
import type { Copies } from './copy.js';
import { fold, next, overflow, pullStatus, reachedKnown, type NewPull } from './pulls.js';
import { runPull } from './run-pull.js';
import { looksSecret } from './secrets.js';

/** 1,000 pull requests at most in one look. */
const PAGES_MAX = 10;
/** A short loss of the network isn't worth telling. */
const UNREACHABLE_MS = 10 * 60_000;

const SIGN_IN = 'Sign in to GitHub in Settings so this can look for pull requests.';
const NOT_REACHED = "GitHub can't be reached. This tries again every minute.";
const NOT_READY = "This review isn't ready to post.";
const POSTED = 'This review has been posted already.';
const POSTING = 'This review is being posted.';
const HAS_SECRET = "This text looks like it contains a password or key, so it wasn't posted. Remove it and try again.";
const MOVED_ON = 'The pull request changed since this page was loaded. Check it, then press Post again.';
const UNCONFIRMED = "GitHub didn't confirm the comment. Look at the pull request before you post again.";
const EDITED = 'This automation was changed just now. Try again.';

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** What a look for pull requests depends on. An answer to it counts only while this is still so. */
interface Watching {
  row: AutomationRow;
  authors: PullRequestStart['authors'];
  projectId: number;
  folder: string;
  key: string;
}
interface Problem { kind: 'sign_in' | 'other'; text: string }
interface Answer { repo: string; me: string; pulls: GitHubPull[] }

/** Looks for new pull requests, has agents review them, and posts what the owner approves (GitHub trigger spec §5–§10). */
export class Reviews implements ReviewInfo {
  private readonly now: () => Date;
  private readonly closing = new AbortController();
  /** The automations being checked now. */
  private readonly checking = new Set<number>();
  /** The pull requests whose review is being posted now. */
  private readonly posting = new Set<number>();
  /** What the last check found wrong, and what it was found for. */
  private readonly problems = new Map<number, Problem & { key: string }>();
  /** Since when GitHub hasn't answered an automation's checks. */
  private readonly lostAt = new Map<number, number>();

  constructor(
    private readonly d: {
      store: Store;
      github: GitHub;
      account: GitHubAccount;
      repoOf: (folder: string) => Promise<string | null>;
      projects: Pick<Projects, 'get'>;
      automations: Automations;
      copies: Copies;
      now?: () => Date;
    },
  ) {
    this.now = d.now ?? (() => new Date());
  }

  /** Nothing is asked of GitHub by itself any more, and an answer still on its way changes nothing. */
  dispose(): void {
    this.closing.abort();
  }

  /** For the clock: one look for new pull requests, and a start of the one that waits longest. Never rejects. */
  async check(id: number): Promise<void> {
    if (this.disposed || this.checking.has(id)) return;
    this.checking.add(id);
    try {
      await this.look(id);
    } catch (e) {
      if (!this.disposed) console.error('Reviews: checking for pull requests failed:', e);
    } finally {
      this.checking.delete(id);
    }
  }

  /** **Run now:** reviews the newest open pull request that has no review yet (GitHub trigger spec §6). */
  async runNow(id: number): Promise<AutomationRun> {
    const { store } = this.d;
    const w = this.watching(id);
    if (!w) throw new NotFoundError('Automation not found');
    this.checkFree(id);
    const { repo, me, pull } = await this.newest(id, w);
    const now = this.watching(id);
    if (this.disposed || !now || now.authors !== w.authors || now.projectId !== w.projectId || now.folder !== w.folder) throw new ConflictError(EDITED);
    this.checkFree(id);
    return this.begin(id, () => {
      const { pullsRepo } = now.row;
      if (pullsRepo === null || !same(pullsRepo, repo)) this.moveTo(id, repo);
      const row = this.known(id, repo).find((r) => r.number === pull.number);
      const { add, update } = fold(row ? [row] : [], [pull], { since: '', syncedAt: null, authors: 'everyone', me });
      if (!row) return this.add(id, repo, add[0]!);
      return update[0] ? store.automationPulls.update(row.id, update[0].patch) : row;
    });
  }

  /** **Review**, **Review anyway** and **Review again:** whatever the pull request's state is. */
  review(id: number, pullId: number): AutomationRun {
    const row = this.pullOf(id, pullId);
    if (this.posting.has(row.id)) throw new ConflictError(POSTING);
    this.checkFree(id);
    return this.begin(id, () => row);
  }

  /**
   * For the scheduler: the folder a review works in. Everything it needs is in the run: the pull request's record may be
   * gone, or belong to a newer review. A review the app started by itself is skipped when the pull request was merged or
   * closed before the agent did anything.
   */
  async workplace(task: TaskRow, signal: AbortSignal): Promise<Workplace> {
    const { store, github, copies, automations } = this.d;
    const runId = task.automationRunId!;
    const about = runPull(store.automationRuns.get(runId)!)!;
    const pull = await this.asked(() => github.pull(about.repo, about.number, signal));
    const run = store.automationRuns.get(runId)!; // the owner may have taken it over meanwhile
    const row = this.known(run.automationId, about.repo).find((r) => r.number === about.number);
    const mine = row && (row.runId === run.id || (row.runId === null && run.skipReason === 'pull_closed'));
    if (row && this.refresh(row, pull)) automations.announce();
    if (pull.state !== 'open' && run.trigger === 'pull_request' && run.unattended && !this.begun(task.id)) {
      store.transaction(() => {
        store.automationRuns.update(run.id, { skipReason: 'pull_closed', skipCount: 1 });
        if (row && row.runId === run.id) store.automationPulls.update(row.id, { runId: null });
      });
      return { skipped: true };
    }
    const copy = await copies.make(run.id, about, signal);
    store.transaction(() => {
      store.automationRuns.update(run.id, { pullJson: JSON.stringify({ ...about, sha: copy.sha }), ...(run.skipReason === 'pull_closed' ? { skipReason: null, skipCount: 0 } : {}) });
      // It may have changed again just before the download.
      if (mine && store.automationPulls.get(row.id)) store.automationPulls.update(row.id, { runId: run.id, ...(about.sha === null ? { headSha: copy.sha } : {}) });
    });
    return { folder: copy.folder, release: () => copies.remove(run.id) };
  }

  /** Newest first. Automations of another kind have none. */
  list(id: number): PullView[] {
    this.live(id);
    return this.d.store.automationPulls.list(id).map((r) => this.view(r));
  }

  get(id: number, pullId: number): PullReview {
    return this.page(this.pullOf(id, pullId));
  }

  /** The owner opened the pull request's page. Only a finished review counts as seen. */
  seen(id: number, pullId: number): void {
    const row = this.pullOf(id, pullId);
    if (row.seen || this.status(row) !== 'ready') return;
    this.d.store.automationPulls.update(row.id, { seen: true });
    this.d.automations.announce();
  }

  /** Posts the owner's text as one comment (GitHub trigger spec §9). */
  async post(id: number, pullId: number, b: PostReviewBody): Promise<PullReview> {
    const { store, github, automations } = this.d;
    const row = this.pullOf(id, pullId);
    this.checkPostable(row);
    if (this.posting.has(row.id)) throw new ConflictError(POSTING);
    if (looksSecret(b.text)) throw new ConflictError(HAS_SECRET);
    this.posting.add(row.id);
    try {
      const pull = await this.asked(() => github.pull(row.repo, row.number));
      const now = this.pullOf(id, pullId);
      if (this.refresh(now, pull)) automations.announce();
      if (pull.headSha !== b.headSha) throw new ConflictError(MOVED_ON);
      if (now.runId !== row.runId) throw new ConflictError(NOT_READY);
      this.checkPostable(now);
      const postedUrl = await this.asked(() => github.comment(row.repo, row.number, b.text)).catch((e: unknown) => {
        throw e instanceof GitHubError && e.kind === 'unreachable' ? new ConflictError(UNCONFIRMED) : e;
      });
      const posted = { postedAt: this.now().toISOString(), postedUrl, seen: true };
      // The comment is there, whatever became of the record meanwhile.
      const last = store.automationPulls.get(row.id) ? store.automationPulls.update(row.id, posted) : { ...now, ...posted };
      automations.announce();
      return this.page(last);
    } finally {
      this.posting.delete(row.id);
    }
  }

  problem(id: number): string | null {
    const p = this.problems.get(id);
    if (!p || this.watching(id)?.key !== p.key) return null;
    return p.kind === 'sign_in' && this.d.account.status().state === 'signed_in' ? null : p.text;
  }

  newReviews(id: number): number {
    return this.d.store.automationPulls.list(id).filter((r) => r.runId !== null && !r.seen && this.status(r) === 'ready').length;
  }

  private get disposed(): boolean {
    return this.closing.signal.aborted;
  }

  // --- looking ---

  private watching(id: number): Watching | null {
    const a = this.d.automations.reviewing(id);
    if (!a) return null;
    const folder = this.d.store.projects.get(a.projectId)?.folderPath ?? '';
    return { ...a, folder, key: JSON.stringify([a.authors, a.row.enabled, a.row.pullsSince, a.projectId, folder]) };
  }

  private async look(id: number): Promise<void> {
    const w = this.watching(id);
    if (!w || !w.row.enabled || w.row.pullsSince === null) return;
    const at = this.now();
    const found = await this.ask(id, w);
    // What the owner changed while GitHub was answering comes first: the next check is soon.
    if (this.disposed || this.watching(id)?.key !== w.key) return;
    const before = this.shown(id);
    if (found === 'unreachable') {
      const since = this.lostAt.get(id) ?? at.getTime();
      this.lostAt.set(id, since);
      if (this.now().getTime() - since >= UNREACHABLE_MS) this.problems.set(id, { kind: 'other', text: NOT_REACHED, key: w.key });
    } else {
      this.lostAt.delete(id);
      if ('text' in found) this.problems.set(id, { ...found, key: w.key });
      else {
        this.problems.delete(id);
        const run = this.d.store.transaction(() => this.decide(id, w, found, at));
        if (run) this.d.automations.startTask(run);
      }
    }
    if (this.shown(id) !== before) this.d.automations.announce();
  }

  /** What GitHub has, as far back as it isn't known yet; or what is wrong. */
  private async ask(id: number, w: Watching): Promise<Answer | Problem | 'unreachable'> {
    const { account, projects, github } = this.d;
    const { signal } = this.closing;
    try {
      const me = await account.login(signal);
      if (!projects.get(w.projectId).folderExists) return { kind: 'other', text: NO_FOLDER };
      const repo = await this.repo(w);
      if (repo === null) return { kind: 'other', text: NO_REPO };
      const first = w.row.pullsRepo === null || !same(w.row.pullsRepo, repo);
      const known = { since: w.row.pullsSince!, syncedAt: first ? null : w.row.pullsSyncedAt };
      const pulls: GitHubPull[] = [];
      for (let page = 1; page <= PAGES_MAX; page++) {
        const some = await this.asked(() => github.pulls(repo, { state: 'all', sort: 'updated', page }, signal));
        pulls.push(...some);
        if (reachedKnown(some, known)) break;
      }
      return { repo, me, pulls };
    } catch (e) {
      if (!(e instanceof GitHubError)) throw e;
      if (e.kind === 'unreachable') return 'unreachable';
      return { kind: e.kind === 'signed_out' || e.kind === 'missing' ? 'sign_in' : 'other', text: e.kind === 'signed_out' ? SIGN_IN : e.message };
    }
  }

  /** The repo the folder belongs to. GitHub's names have no case, so the one that is known stays as it is written. */
  private async repo(w: Watching): Promise<string | null> {
    const repo = await this.d.repoOf(w.folder);
    return repo !== null && w.row.pullsRepo !== null && same(repo, w.row.pullsRepo) ? w.row.pullsRepo : repo;
  }

  /** Call it in a transaction: a crash can't start a review twice. Returns the run to start, or null. */
  private decide(id: number, w: Watching, { repo, me, pulls }: Answer, at: Date): AutomationRunRow | null {
    const { automations, automationPulls } = this.d.store;
    const { pullsRepo, pullsSince, pullsSyncedAt } = automations.get(id)!;
    if (pullsRepo !== null && !same(pullsRepo, repo)) {
      this.moveTo(id, repo, at);
      return null;
    }
    const { update, add, syncedAt } = fold(this.known(id, repo), pulls, { since: pullsSince!, syncedAt: pullsSyncedAt, authors: w.authors, me });
    for (const u of update) automationPulls.update(u.id, u.patch);
    for (const p of add) this.add(id, repo, p);
    automations.update(id, { pullsRepo: repo, pullsSyncedAt: syncedAt });
    this.trim(id);
    const pull = next(this.known(id, repo));
    return pull && this.d.automations.reviewBlocked(id) === null ? this.d.automations.recordReview(id, 'pull_request', pull) : null;
  }

  /** The folder belongs to this repo now. What waits in the one from before is forgotten, and only what is opened from now on is new. */
  private moveTo(id: number, repo: string, at = this.now()): void {
    const { automations, automationPulls } = this.d.store;
    const { pullsRepo, pullsSince } = automations.get(id)!;
    if (pullsRepo !== null) automationPulls.remove(id, automationPulls.list(id).filter((r) => r.runId === null).map((r) => r.id));
    automations.update(id, { pullsRepo: repo, ...(pullsRepo !== null && pullsSince !== null ? { pullsSince: at.toISOString(), pullsSyncedAt: null } : {}) });
  }

  /** Keeps the newest records, and always the one of the newest run, which may be going. */
  private trim(id: number): void {
    const { automations, automationPulls, automationRuns } = this.d.store;
    const last = automationRuns.latest(id)?.id;
    const rows = automationPulls.list(id);
    const others = rows.filter((r) => r.runId === null || r.runId !== last);
    const { drop, since } = overflow(others, PULLS_KEPT - (rows.length - others.length));
    if (since === null) return;
    automationPulls.remove(id, drop);
    const { pullsSince } = automations.get(id)!;
    if (pullsSince !== null && since > pullsSince) automations.update(id, { pullsSince: since });
  }

  /** The newest open pull request without a review, straight from GitHub. */
  private async newest(id: number, w: Watching): Promise<{ repo: string; me: string; pull: GitHubPull }> {
    const me = await this.d.account.login(this.closing.signal);
    const repo = await this.repo(w);
    if (repo === null) throw new ConflictError(NO_REPO);
    let some = false;
    let drafts = false;
    for (let page = 1; page <= PAGES_MAX; page++) {
      const pulls = await this.asked(() => this.d.github.pulls(repo, { state: 'open', sort: 'created', page }, this.closing.signal));
      const had = new Set(this.known(id, repo).filter((r) => r.runId !== null).map((r) => r.number));
      for (const pull of pulls) {
        if (w.authors === 'mine' && !same(pull.author, me)) continue;
        some = true;
        if (had.has(pull.number)) continue;
        if (!pull.draft) return { repo, me, pull };
        drafts = true;
      }
      if (pulls.length < PULLS_PAGE) break;
    }
    if (!some) throw new ConflictError(w.authors === 'mine' ? `You have no open pull requests in ${repo}.` : `There are no open pull requests in ${repo}.`);
    throw new ConflictError(`Every open pull request already has a review${drafts ? ' or is still a draft' : ''}.`);
  }

  // --- starting ---

  private checkFree(id: number): void {
    const blocked = this.d.automations.reviewBlocked(id);
    if (blocked !== null) throw new ConflictError(blocked);
  }

  /** Starts a review the owner asked for. */
  private begin(id: number, find: () => AutomationPullRow): AutomationRun {
    const { store, automations } = this.d;
    const run = store.transaction(() => {
      const recorded = automations.recordReview(id, 'manual', find());
      this.trim(id);
      return recorded;
    });
    automations.startTask(run);
    return automations.runs(id)[0]!;
  }

  /** Whether the agent has said or done anything in the task. */
  private begun(taskId: number): boolean {
    return this.d.store.events.list(taskId).some((e) => ['said', 'action', 'action_failed', 'approval'].includes(e.kind));
  }

  // --- records ---

  /** Asks GitHub, and tells the account what the answer says about the sign-in. */
  private async asked<T>(question: () => Promise<T>): Promise<T> {
    try {
      return await question();
    } catch (e) {
      if (e instanceof GitHubError) this.d.account.failed(e);
      throw e;
    }
  }

  private known(id: number, repo: string): AutomationPullRow[] {
    return this.d.store.automationPulls.list(id).filter((r) => same(r.repo, repo));
  }

  private add(automationId: number, repo: string, p: NewPull): AutomationPullRow {
    return this.d.store.automationPulls.insert({ ...p, automationId, repo, runId: null, seen: false, postedAt: null, postedUrl: null });
  }

  /** Brings a record up to date. False when it was. */
  private refresh(row: AutomationPullRow, { title, draft, state, headSha }: PullDetail): boolean {
    if (row.title === title && row.draft === draft && row.state === state && row.headSha === headSha) return false;
    this.d.store.automationPulls.update(row.id, { title, draft, state, headSha });
    return true;
  }

  private live(id: number): void {
    const a = this.d.store.automations.get(id);
    if (!a || a.deletedAt !== null) throw new NotFoundError('Automation not found');
  }

  private pullOf(id: number, pullId: number): AutomationPullRow {
    this.live(id);
    const row = this.d.store.automationPulls.get(pullId);
    if (!row || row.automationId !== id) throw new NotFoundError('Pull request not found');
    return row;
  }

  private reviewOf(r: AutomationPullRow): { run: AutomationRunRow | undefined; task: TaskRow | undefined } {
    const { automationRuns, tasks } = this.d.store;
    const run = r.runId === null ? undefined : automationRuns.get(r.runId);
    return { run, task: run && tasks.list({ automationRunId: run.id }).at(-1) };
  }

  private status(r: AutomationPullRow): PullStatus {
    const { run, task } = this.reviewOf(r);
    return pullStatus(r, run, task);
  }

  private checkPostable(r: AutomationPullRow): void {
    const status = this.status(r);
    if (status !== 'ready') throw new ConflictError(status === 'posted' ? POSTED : NOT_READY);
  }

  private view(r: AutomationPullRow): PullView {
    const { run, task } = this.reviewOf(r);
    const sha = run ? runPull(run)?.sha ?? null : null;
    return {
      id: r.id, repo: r.repo, number: r.number, title: r.title, author: r.author, url: pullUrl(r.repo, r.number), createdAt: r.createdAt, state: r.state,
      status: pullStatus(r, run, task), headSha: r.headSha, changed: sha !== null && sha !== r.headSha, seen: r.seen,
      taskId: task?.id ?? null, taskStatus: task?.status ?? null, postedAt: r.postedAt, postedUrl: r.postedUrl,
    };
  }

  private page(r: AutomationPullRow): PullReview {
    const v = this.view(r);
    const said = v.taskId !== null && (v.status === 'ready' || v.status === 'posted') ? this.d.store.events.lastSaid(v.taskId)?.trim() : undefined;
    return { ...v, text: said ? signed(said) : null };
  }

  /** What clients see that a check can change. */
  private shown(id: number): string {
    return JSON.stringify([this.problem(id), this.d.store.automations.get(id)?.pullsRepo, this.d.store.automationPulls.list(id)]);
  }
}

/** The review with the line that says an agent wrote it, in what GitHub takes as one comment. */
function signed(said: string): string {
  const end = `\n\n${REVIEW_SIGNATURE}`;
  // Never half of a character that takes two places.
  return said.slice(0, REVIEW_TEXT_MAX - end.length).replace(/[\ud800-\udbff]$/, '') + end;
}
