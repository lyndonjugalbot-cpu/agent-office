import type { PullRequestStart, PullStatus } from '@agent-office/shared';
import { PULLS_PAGE, type GitHubPull } from '../github/client.js';
import type { AutomationPullRow, AutomationRunRow, TaskRow } from '../store/types.js';
import { LIVE } from '../tasks/scheduler.js';

/** What a check looks for (GitHub trigger spec §5). */
export interface Watch {
  /** Only pull requests created after this are new. */
  since: string;
  /** The newest change seen so far. */
  syncedAt: string | null;
  authors: PullRequestStart['authors'];
  /** The signed-in account. */
  me: string;
}

type FromGitHub = Pick<AutomationPullRow, 'number' | 'title' | 'author' | 'draft' | 'state' | 'createdAt' | 'headSha' | 'trusted'>;
export type NewPull = FromGitHub;
export type PullPatch = Partial<Pick<AutomationPullRow, 'title' | 'draft' | 'state' | 'headSha' | 'trusted'>>;

/** GitHub's list may be a moment behind, so the last minutes are read again. */
const OVERLAP_MS = 5 * 60_000;
const TEAM = ['OWNER', 'MEMBER', 'COLLABORATOR'];

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** What an answer from GitHub changes: known ones to update, new ones to add, and how far it has been read. `known` are this repo's. */
export function fold(known: AutomationPullRow[], found: GitHubPull[], w: Watch): { update: { id: number; patch: PullPatch }[]; add: NewPull[]; syncedAt: string | null } {
  const byNumber = new Map(known.map((r) => [r.number, r]));
  const update: { id: number; patch: PullPatch }[] = [];
  const add: NewPull[] = [];
  let { syncedAt } = w;
  const done = new Set<number>();
  for (const p of found) {
    if (syncedAt === null || p.updatedAt > syncedAt) syncedAt = p.updatedAt;
    if (done.has(p.number)) continue; // it moved between two pages; the first one is the newest
    done.add(p.number);
    const mine = same(p.author, w.me);
    const trusted = mine || (!p.bot && TEAM.includes(p.association));
    const now = { title: p.title, draft: p.draft, state: p.state, headSha: p.headSha, trusted };
    const r = byNumber.get(p.number);
    if (r) {
      const patch = Object.fromEntries(Object.entries(now).filter(([k, v]) => r[k as keyof typeof now] !== v)) as PullPatch;
      if (Object.keys(patch).length > 0) update.push({ id: r.id, patch });
    } else if (p.createdAt > w.since && (mine || w.authors === 'everyone')) {
      add.push({ number: p.number, author: p.author, createdAt: p.createdAt, ...now });
    }
  }
  return { update, add, syncedAt };
}

/** Reading can stop at this page: it is the last one, or everything after it changed before the last check. */
export function reachedKnown(page: GitHubPull[], w: Pick<Watch, 'since' | 'syncedAt'>): boolean {
  const last = page.at(-1);
  if (!last || page.length < PULLS_PAGE) return true;
  return Date.parse(last.updatedAt) < Date.parse(w.syncedAt ?? w.since) - OVERLAP_MS;
}

/** It gets a review by itself when its turn comes. */
export const isWaiting = (r: AutomationPullRow): boolean => r.runId === null && r.state === 'open' && !r.draft && r.trusted;

const byAge = (a: AutomationPullRow, b: AutomationPullRow): number => a.createdAt.localeCompare(b.createdAt) || a.number - b.number;

/** The one that has waited longest. */
export const next = (rows: AutomationPullRow[]): AutomationPullRow | undefined => rows.filter(isWaiting).sort(byAge)[0];

/** Which records to forget beyond `keep`, oldest first, and the time new ones must then be newer than. Waiting ones go last. */
export function overflow(rows: AutomationPullRow[], keep: number): { drop: number[]; since: string | null } {
  const old = [...rows].sort((a, b) => Number(isWaiting(a)) - Number(isWaiting(b)) || byAge(a, b)).slice(0, Math.max(0, rows.length - keep));
  return { drop: old.map((r) => r.id), since: old.map((r) => r.createdAt).sort().at(-1) ?? null };
}

/** What a row shows. `run` is its newest review's run, `task` that run's task. */
export function pullStatus(r: AutomationPullRow, run: AutomationRunRow | undefined, task: TaskRow | undefined): PullStatus {
  if (r.runId === null) {
    if (r.state !== 'open') return 'skipped';
    if (r.draft) return 'draft';
    return r.trusted ? 'waiting' : 'outsider';
  }
  if (run && task && LIVE.includes(task.status)) return 'reviewing';
  if (r.postedAt !== null) return 'posted';
  return run && run.skipReason === null && task?.status === 'done' ? 'ready' : 'ended';
}
