import type { Writable } from 'node:stream';
import { AppError } from '../errors.js';

/**
 * `no_access`: GitHub says it isn't there, which it also says about what the account may not see. `unreachable`: no
 * usable answer, so trying again later makes sense. `refused`: GitHub gave its own reason.
 */
export type GitHubProblem = 'missing' | 'signed_out' | 'no_access' | 'unreachable' | 'refused';

export class GitHubError extends AppError {
  override readonly name = 'GitHubError';
  readonly status = 409;
  constructor(readonly kind: GitHubProblem, message: string) {
    super(message);
  }
}

export const GH_MISSING = "GitHub's tool is missing. Install Agent Office again.";
export const SIGNED_OUT = 'Sign in to GitHub in Settings first.';
export const UNREACHABLE = "GitHub can't be reached right now. Try again in a moment.";
export const noAccess = (repo: string | null): string =>
  repo === null ? 'GitHub says your account can\'t do this.' : `GitHub says ${repo} doesn't exist, or that your account can't open it.`;

export interface GitHubPull {
  number: number; title: string; author: string;
  /** An app or a script, not a person. */
  bot: boolean;
  /** What the author is to the repo, in GitHub's words: OWNER, MEMBER, COLLABORATOR, CONTRIBUTOR, NONE and others. */
  association: string;
  draft: boolean; state: 'open' | 'merged' | 'closed'; createdAt: string; updatedAt: string; headSha: string;
}
export interface PullDetail extends GitHubPull {
  body: string; base: string; baseSha: string; head: string; additions: number; deletions: number; changedFiles: number;
}
/** `was`: its name before a rename. `patch`: null when GitHub shows no changes, as for an image or a very big file. */
export interface ChangedFile { path: string; was: string | null; status: string; additions: number; deletions: number; patch: string | null }

/** Everything the app asks of GitHub (GitHub trigger spec §9). Only `comment` writes. A repo is "owner/name". */
export interface GitHub {
  /** The signed-in account's name. */
  me(signal?: AbortSignal): Promise<string>;
  /** One page of 100, from 1, newest or last changed first. */
  pulls(repo: string, o: { state: 'all' | 'open'; sort: 'updated' | 'created'; page: number }, signal?: AbortSignal): Promise<GitHubPull[]>;
  pull(repo: string, number: number, signal?: AbortSignal): Promise<PullDetail>;
  /** Every changed file of the newest version. GitHub lists 3,000 at most. */
  files(repo: string, number: number, signal?: AbortSignal): Promise<ChangedFile[]>;
  /** The same for any version, by its base's. GitHub lists 300 at most. */
  compare(repo: string, baseSha: string, headSha: string, signal?: AbortSignal): Promise<ChangedFile[]>;
  /** Writes that version's code into `into`, as a gzipped tar archive with one folder around it. */
  code(repo: string, sha: string, into: Writable, signal?: AbortSignal): Promise<void>;
  /** Adds a comment and answers its address. */
  comment(repo: string, number: number, text: string): Promise<string>;
  /** Signs in on github.com. `onCode` gets the one-time code and the page for it. Resolves when GitHub has confirmed it. */
  signIn(onCode: (code: string, url: string) => void, signal: AbortSignal): Promise<void>;
}

/** Pull requests in a page. A shorter page is the last one. */
export const PULLS_PAGE = 100;
export const DEVICE_URL = 'https://github.com/login/device';
export const pullUrl = (repo: string, number: number): string => `https://github.com/${repo}/pull/${number}`;
