# GitHub Trigger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new pull request starts a read-only review by an agent, and the owner can change that review and post it on GitHub with one button.

**Architecture:**
- **GitHub:** one interface, `GitHub`, with a real client that runs `gh` and a fake one that reads a JSON file. Nothing else talks to GitHub.
- **Noticing:** the automation clock calls `Reviews.check` about once a minute. Pure rules compare the answer with the `automation_pulls` table, and `Automations` records an ordinary automation run.
- **The copy:** before a review's turn the scheduler asks `Reviews` for a folder. It downloads the pull request into it, and deletes it when the turn ends. The runner and the gate see only that folder.
- **Read-only and offline:** both are read from the run at every start, like the offline runs of file automations.

**Tech Stack:** TypeScript, zod 3, Fastify 5, better-sqlite3, `tar` 7, GitHub CLI 2.102.0, Claude Agent SDK 0.3.358, React 19, Vitest, Playwright, Electron 35.

**Spec:** [docs/superpowers/specs/2027-01-02-github-trigger-design.md](../specs/2027-01-02-github-trigger-design.md)

## Global Constraints

- **Limits:**
  - In `shared/src/constants.ts`: `PULLS_KEPT = 100`, `REVIEW_TEXT_MAX = 65_536`.
  - In `server/src/reviews/`: 1,000 pull requests read per check, 5 minutes of overlap between checks, 10 minutes before "can't be reached" is shown.
  - For the copy: 50,000 files, 600 MB, 1 MB a file, 5,000,000 characters of changes in parts of about 40,000 (the engine reads 25,000 tokens at a time), 2 GB free disk, 10 minutes, 3 tries.
- **Names:** start kind and trigger `'pull_request'` with `authors: 'mine' | 'everyone'`, skip reason `'pull_closed'`. A review started by hand has the trigger `'manual'`.
- **Exact wording** is in spec §6, §8, §9 and §10. Where this plan quotes a sentence, use it as written.
- **Nothing is written to GitHub** in any test or check of this build. The one call that can write, `comment`, runs only against the stand-in program and the fake.
- **The sign-in token is never read,** logged or passed on. The app only starts `gh`.
- **Schedules, file automations and jobs don't change.** Their existing tests pass unedited, except where a type gains a field.
- **No real agent runs.** Never run `pnpm spike*`, `pnpm test:smoke`, `pnpm claude-login` or `pnpm claude-logout`.
- **Private data:** never open the owner's own app data. Tests use temporary folders. No names, sizes or numbers of the owner's other repos in this public repo.
- **Git:**
  - Work on `feature/github-trigger`. Every commit ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
  - Push and open the pull request only in Task 14, and merge only after the owner approves in chat.
- **Type checks and the package's own suite are clean after every task.**
- **Browser tests:** `mkdir .superpowers/e2e.lock` first and `rmdir .superpowers/e2e.lock` after. Run `cd web && npx playwright test -c playwright.chrome.config.ts --timeout=20000` with the laptop's lid open.

## Review Focus

1. **The pull request gets new commits after its review, and the owner then replies to the agent:** the agent gets the version it reviewed, and the page still says the pull request changed. The same after **Review again**, when the reply is to the older review. Tests in Tasks 5 and 9.
2. **A title, branch, author or file name written to look like an instruction, or with quotes, line breaks or HTML:** it reaches the prompt as one quoted string, and the page shows it as plain text. Tests in Tasks 5, 6 and 12.
3. **Stop, turning the automation off, or quitting while the code is being downloaded:** `gh` ends, nothing is left in the reviews folder, the task ends as stopped or interrupted, and words the owner had just sent still reach the agent when it goes on. Tests in Tasks 2, 5 and 7.
4. **Two review automations for the same repo:** each keeps its own records, and opening, posting or reviewing in one changes nothing in the other. Test in Task 9.
5. **Pull requests that aren't ordinary:** no changed files, only images, a deleted fork, an author whose account is gone, a pull request opened and merged between two checks. Tests in Tasks 2, 4 and 5.

---

### Task 1: The new start, its records and migration 013

**Files:**
- Create: `server/migrations/013_github_trigger.sql`, `server/src/reviews/run-pull.ts`
- Modify: `shared/src/{schedule,constants,schemas}.ts`, `server/src/store/{types,store}.ts`, `server/src/automations/automations.ts`, `web/src/panels/automations/{view.ts,AutomationForm.tsx}` (only so they compile)
- Test: `shared/test/schedule.test.ts`, `shared/test/schemas.test.ts`, `server/test/store/pulls-store.test.ts`, `server/test/store/migration-013.test.ts`

**Interfaces — Produces:**
- `PullRequestStart = { kind: 'pull_request'; authors: 'mine' | 'everyone' }`, part of `Start`. `isTimed(s: Start): s is Schedule`. `startText` gives "When I open a pull request" and "When anyone opens a pull request".
- Constants: `PULLS_KEPT`, `REVIEW_TEXT_MAX`, `REVIEW_SIGNATURE = 'Written with an AI agent in Agent Office.'`, `REVIEW_NEEDS_CLAUDE`, `GITHUB_STATES`, `PULL_STATUSES`; `'pull_closed'` in `SKIP_REASONS`.
- Schemas: `PullView`, `PullReview`, `GitHubStatus`, `PostReviewBody`; `Automation` gains `repo: string | null`, `waitingPulls: number`, `newReviews: number`; `AutomationRun` gains `pull: { number: number; title: string } | null`. (`SettingsView` gains `github` in Task 3, where it is filled.)

```ts
export const GITHUB_STATES = ['unknown', 'missing', 'signed_out', 'signing_in', 'signed_in', 'unreachable'] as const;
export const PULL_STATUSES = ['waiting', 'draft', 'outsider', 'skipped', 'reviewing', 'ready', 'posted', 'ended'] as const;
export const GitHubStatus = z.object({
  state: z.enum(GITHUB_STATES), login: z.string().nullable(),
  /** While signing in: the one-time code and the page to type it on. */
  code: z.string().nullable(), url: z.string().nullable(),
  error: z.string().nullable(),
});
export const PullView = z.object({
  id: z.number(), repo: z.string(), number: z.number(), title: z.string(), author: z.string(), url: z.string(), createdAt: z.string(),
  state: z.enum(['open', 'merged', 'closed']), status: z.enum(PULL_STATUSES), headSha: z.string(),
  /** It has new commits since its newest review. */
  changed: z.boolean(),
  seen: z.boolean(), taskId: z.number().nullable(), taskStatus: TaskStatusSchema.nullable(),
  postedAt: z.string().nullable(), postedUrl: z.string().nullable(),
});
/** `text`: what Post would send, or what the agent last said after posting. Null until a review is there. */
export const PullReview = PullView.extend({ text: z.string().nullable() });
export const PostReviewBody = z.object({ text: words(REVIEW_TEXT_MAX), headSha: z.string() });
```

- Store: `AutomationRow` gains `pullsSince`, `pullsRepo`, `pullsSyncedAt` (`string | null`, optional on insert); `AutomationRunRow` gains `pullJson: string | null` (optional on insert) and the trigger; `AutomationPullRow`; and

```ts
automationPulls: {
  /** Newest first. */
  list(automationId: number): AutomationPullRow[];
  get(id: number): AutomationPullRow | undefined;
  /** The pull request the run reviews. */
  ofRun(runId: number): AutomationPullRow | undefined;
  insert(p: Omit<AutomationPullRow, 'id'>): AutomationPullRow;
  update(id: number, patch: Partial<Omit<AutomationPullRow, 'id'>>): AutomationPullRow;
  /** Forgets these, or all of the automation's. */
  remove(automationId: number, ids?: number[]): void;
}
```

- `reviews/run-pull.ts`: `interface RunPull { repo: string; number: number; title: string; sha: string | null }`, `runPull(run): RunPull | null` and `isReview(store, task): boolean`, which reads the task's run.
- `workedSince` leaves out tasks of runs with a `pull_json`.

- [ ] **Step 1: Write the failing tests.** `Start` accepts both choices of authors and refuses others and extra kinds; `startText` for both; `isTimed`. The store keeps the new columns with null defaults; two automations can each hold repo `a/b` number 1, one automation can't hold it twice, and can hold number 1 of two repos; `ofRun`; `remove` with and without ids; `workedSince` is false when only a review worked. Migration: open a database made with migrations 1–12 that has a schedule, a file automation with records, and runs; after opening it with the store all rows read the same, the new fields are null, and nothing in `automation_pulls`.
- [ ] **Step 2: Run them and see them fail.** `pnpm --filter @agent-office/shared test`, `pnpm --filter @agent-office/server test test/store` → FAIL on missing exports and columns.
- [ ] **Step 3: Implement.** `Automations.view` and `runView` fill the new fields (`repo: a.pullsRepo`, zero counts for now, `pull` from `runPull`), and `firstRun` uses `isTimed`.
- [ ] **Step 4: Run the suites and type checks.** `pnpm typecheck && pnpm --filter @agent-office/shared test && pnpm --filter @agent-office/server test && pnpm --filter @agent-office/web test` → PASS.
- [ ] **Step 5: Commit.** `feat: keep pull requests and the runs that review them`

---

### Task 2: Talking to GitHub through `gh`

**Files:**
- Create: `server/src/github/{client,gh,fake,tarball}.ts`, `server/test/github/stand-in-gh.mjs`
- Modify: `server/package.json` (add `tar`), lockfile
- Test: `server/test/github/gh.test.ts`, `server/test/github/fake.test.ts`

**Interfaces — Produces** (`client.ts`):

```ts
export type GitHubProblem = 'missing' | 'signed_out' | 'no_access' | 'unreachable' | 'refused';
/** An AppError with status 409; `message` is written for the owner. */
export class GitHubError extends AppError { constructor(readonly kind: GitHubProblem, message: string) }

export interface GitHubPull {
  number: number; title: string; author: string; bot: boolean; association: string; draft: boolean;
  state: 'open' | 'merged' | 'closed'; createdAt: string; updatedAt: string; headSha: string;
}
export interface PullDetail extends GitHubPull { body: string; base: string; baseSha: string; head: string; additions: number; deletions: number; changedFiles: number }
export interface ChangedFile { path: string; was: string | null; status: string; additions: number; deletions: number; patch: string | null }

export interface GitHub {
  /** The signed-in account's name. */
  me(signal?: AbortSignal): Promise<string>;
  /** One page of 100, from 1. */
  pulls(repo: string, o: { state: 'all' | 'open'; sort: 'updated' | 'created'; page: number }, signal?: AbortSignal): Promise<GitHubPull[]>;
  pull(repo: string, number: number, signal?: AbortSignal): Promise<PullDetail>;
  /** Every changed file GitHub lists: 3,000 at most. */
  files(repo: string, number: number, signal?: AbortSignal): Promise<ChangedFile[]>;
  /** The same for an earlier version: 300 at most. */
  compare(repo: string, baseSha: string, headSha: string, signal?: AbortSignal): Promise<ChangedFile[]>;
  /** Writes the code at `sha` into `into`, as a gzipped tar archive. */
  code(repo: string, sha: string, into: Writable, signal?: AbortSignal): Promise<void>;
  /** Adds a comment and answers its address. The only call that writes. */
  comment(repo: string, number: number, text: string): Promise<string>;
  /** Signs in on github.com. `onCode` is called once; resolves when GitHub has confirmed it. */
  signIn(onCode: (code: string, url: string) => void, signal: AbortSignal): Promise<void>;
}
export const GH_MISSING = "GitHub's tool is missing. Install Agent Office again.";
export const pullUrl = (repo: string, number: number): string => `https://github.com/${repo}/pull/${number}`;
```

- `new GhClient({ bin: () => string | null, cwd: string, timeoutMs?: number })`.
- `new FakeGitHub(file: string)`: reads the JSON file at every call. Without a file it is signed out. Shape: `{ login: string | null, repos: { [repo]: { pulls: FakePull[] } }, comments: { repo, number, text }[], down?: boolean }`, where a `FakePull` is a partial `PullDetail` with `number`, `files?: ChangedFile[]` and `code?: Record<string, string>`. `comment` adds to `comments` in the file; `signIn` gives the code `ABCD-1234` and waits until the file has a `login`.
- `tarball(entries: { path: string; type?: 'File' | 'SymbolicLink' | 'Link' | 'Directory'; data?: string | Buffer; linkpath?: string; size?: number }[], root?: string): Buffer`, a gzipped archive, for the fake and for hostile archives in tests.

**How `GhClient` calls `gh`:** `execFile`/`spawn` without a shell, `windowsHide`, `cwd` as given, env from `cleanEnv()` without `GH_HOST`, `GH_REPO`, `GH_DEBUG`, `GH_PAGER`, `GH_BROWSER`, and with `GH_PROMPT_DISABLED=1`, `GH_NO_UPDATE_NOTIFIER=1`, `GH_TELEMETRY=0`, `NO_COLOR=1`. Arguments are exactly:

| Call | Arguments |
|---|---|
| `me` | `api --hostname github.com user` |
| `pulls` | `api --hostname github.com repos/{r}/pulls?state=…&sort=…&direction=desc&per_page=100&page=…` |
| `pull` | `api --hostname github.com repos/{r}/pulls/{n}` |
| `files` | `api --hostname github.com repos/{r}/pulls/{n}/files?per_page=100&page=…` until a page has fewer than 100 |
| `compare` | `api --hostname github.com repos/{r}/compare/{base}...{head}` |
| `code` | `api --hostname github.com repos/{r}/tarball/{sha}` |
| `comment` | `api --hostname github.com --method POST repos/{r}/issues/{n}/comments --input -`, with `{"body": …}` on stdin |
| `signIn` | `auth login --hostname github.com --git-protocol https --web` |

Repo, number and sha are checked against `^[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9._-]+$` (the name isn't `.` or `..`), a positive integer and `^[0-9a-f]{40,64}$` before anything starts.

**Errors:** no program → `missing`; exit code 4, or HTTP 401 → `signed_out`; HTTP 404, 403 or 451 → `no_access`, except a 403 or 429 that mentions a rate limit → `unreachable`; 5xx, "error connecting", a timeout → `unreachable`; anything else → `refused` with GitHub's own `message`. Dates become `toISOString()` form. A missing user is `ghost`. `bot` is `user.type === 'Bot'`.

- [ ] **Step 1: Record real answers.** With the pinned `gh` 2.102.0, reading only, on this repo: a 404 repo, a bad sha for `tarball` and `compare`, no network (a proxy that refuses), signed out (an empty `GH_CONFIG_DIR`), one page of pull requests cut to two, one page of files. Keep the exact text and exit codes as fixtures. Those written by hand instead (rate limit, 5xx, refused comment) are listed in the test file as unverified.
- [ ] **Step 2: Write the stand-in.** `stand-in-gh.mjs` writes its arguments, env names and stdin as a JSON line to `$STAND_IN_LOG`, then answers from a JSON file in `$STAND_IN_ANSWERS`: a list of `{ match, out?, outFile?, err?, code?, waitMs? }`, first match on the joined arguments.
- [ ] **Step 3: Write the failing tests.** Every row of the table with its exact arguments; no variable from the "without" list reaches it; each error; a repo, number or sha that doesn't fit starts nothing; 250 files read in three pages; `code` streams to a file and rejects when `gh` ends badly halfway; an aborted `code` and `signIn` end the program; the code is read from `gh`'s text in both forms ("First copy your one-time code: XXXX-XXXX" and "One-time code (XXXX-XXXX) copied to clipboard"); the comment's text with quotes, line breaks and `$(x)` arrives unchanged on stdin and nowhere in the arguments; a merged pull request has state `merged`; a null user is `ghost`.
- [ ] **Step 4: Run and see them fail.** `pnpm --filter @agent-office/server test test/github` → FAIL, modules missing.
- [ ] **Step 5: Implement** `client.ts`, `gh.ts`, `tarball.ts`, `fake.ts`.
- [ ] **Step 6: Run** the same command and `pnpm typecheck` → PASS.
- [ ] **Step 7: Commit.** `feat: read pull requests from GitHub through gh`

---

### Task 3: The sign-in, and which repo a folder belongs to

**Files:**
- Create: `server/src/github/{account,repo}.ts`, `server/src/api/routes/github.ts`
- Modify: `server/src/app.ts`, `server/src/boot.ts`, `server/src/api/server.ts`, `server/src/config/settings.ts`
- Test: `server/test/github/account.test.ts`, `server/test/github/repo.test.ts`, `server/test/api/github.test.ts`

**Interfaces — Produces:**

```ts
export class GitHubAccount {
  constructor(d: { github: GitHub; onChange?: () => void; now?: () => Date; signInMs?: number });
  status(): GitHubStatus;                 // what is known, without asking
  check(signal?: AbortSignal): Promise<GitHubStatus>;   // asks now; calls at the same time share one question
  login(signal?: AbortSignal): Promise<string>;         // the known name for 10 minutes, then asked again; throws GitHubError
  failed(e: GitHubError): void;           // a later call said signed_out: forget the name
  signIn(): Promise<GitHubStatus>;        // resolves when the code is there, or with the error
  cancelSignIn(): GitHubStatus;
  stop(): void;
}
export function parseOrigin(url: string): string | null;              // "owner/name"
export function repoOf(folder: string): Promise<string | null>;
```

- `createApp` takes `github?: GitHub` and `ghBin?: string`, and adds `github` and `githubAccount` to `AppDeps`. With a fake engine it is `new FakeGitHub(join(paths.root, 'fake-github.json'))`; otherwise a `GhClient` whose `bin` is `ghBin`, else `gh` on PATH through `resolveOnPath` in `providers/status.ts`. `startOfficeServer` passes `ghBin` on, and stops the account when it closes.
- `SettingsView` gains `github: GitHubStatus`, from `githubAccount.status()`.
- Routes: `POST /api/github/status`, `POST /api/github/sign-in`, `POST /api/github/sign-in/cancel` → `GitHubStatus`. `GET /api/projects/:id/repo` → `{ repo: string | null; problem: string | null }`, with spec §10's texts for a missing folder and no repo.
- `repoOf` runs `git remote get-url origin` with the same switched-off settings as `gitChanges`, `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0` and a 10-second limit; any failure is null. The list of `-c` settings moves to an exported constant both use.

- [ ] **Step 1: Write the failing tests.** `parseOrigin`: `https://github.com/o/r`, with `.git`, with `/`, with `user:token@`, `http://`, `git@github.com:o/r.git`, `ssh://git@github.com/o/r.git`, `ssh://git@github.com:22/o/r`, `ssh://git@ssh.github.com:443/o/r.git`, `git://github.com/o/r`, `HTTPS://GitHub.com/o/r` → `o/r`; gitlab.com, `github.com.evil.com`, `evil.com/github.com/o/r`, a path, an empty string, `https://github.com/o`, `https://github.com/o/r/extra`, `o/..` → null. `repoOf`: a real repo with an origin, a folder inside it, no origin, no repo, a missing folder, and one whose config sets `core.fsmonitor` to a program that leaves a mark: no mark. The account: unknown at first; signed in with the name; signed out; missing; unreachable keeps the last known name; two checks at once ask once; `login` asks again after 10 minutes and after `failed`; sign-in shows the code, then signed in; cancel, a timeout and an error each end it and say so; a second `signIn` while one is going returns the same code; `stop` ends the program. Routes: each answer, and `settings.updated` is sent when the state changes.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @agent-office/server test test/github test/api/github.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the whole server suite and `pnpm typecheck` → PASS.
- [ ] **Step 5: Commit.** `feat: sign in to GitHub from the app`

---

### Task 4: The rules for which pull requests count

**Files:**
- Create: `server/src/reviews/pulls.ts`
- Test: `server/test/reviews/pulls.test.ts`

**Interfaces — Produces** (pure, no store or clock):

```ts
export interface Watch { since: string; syncedAt: string | null; authors: 'mine' | 'everyone'; me: string }
/** What an answer from GitHub changes: known ones to update, new ones to add, and how far it has been read. */
export function fold(known: AutomationPullRow[], found: GitHubPull[], w: Watch): {
  update: { id: number; patch: PullPatch }[]; add: NewPull[]; syncedAt: string | null;
};
/** The one that has waited longest and may start by itself. */
export function next(rows: AutomationPullRow[]): AutomationPullRow | undefined;
export function isWaiting(r: AutomationPullRow): boolean;
/** Which records to forget beyond `keep`, oldest first, and the time new ones must then be newer than. */
export function overflow(rows: AutomationPullRow[], keep: number): { drop: number[]; since: string | null };
/** Reading can stop at this page: everything after it changed before the last check. */
export function reachedKnown(page: GitHubPull[], w: Pick<Watch, 'since' | 'syncedAt'>): boolean;
/** What a row shows. `run` is its newest review's run, `task` that run's task. */
export function pullStatus(r: AutomationPullRow, run: AutomationRunRow | undefined, task: TaskRow | undefined): PullStatus;
```

- Names are compared without upper and lower case. `trusted` = the owner, or `OWNER`, `MEMBER`, `COLLABORATOR` and not a bot.
- `next` and `isWaiting` look only at `runId === null`, never at whether that run still exists.
- `pullStatus` with a run: a run that was deleted (200 are kept) or has no task, or has a skip reason → `ended`; a task in `LIVE` → `reviewing`; `postedAt` → `posted`; `done` → `ready`; else `ended`. Without a run: not open → `skipped`; draft → `draft`; not trusted → `outsider`; else `waiting`.
- `overflow` forgets those that aren't waiting first, and never more than it must. `since` is the newest `createdAt` among the dropped.

- [ ] **Step 1: Write the failing tests.** Every row of spec §5's table for `mine` and `everyone`; a bot that is a collaborator; the owner's own pull request in someone else's repo (association `NONE`); created exactly at `since` doesn't count, a second later does; opened and merged between two checks is added and shows `skipped`; closed and opened again waits again; a draft made ready waits; a title, sha and state change updates the row and a row that didn't change isn't in `update`; `syncedAt` is the newest `updatedAt` and never goes back; 5 minutes of overlap in `reachedKnown`; `next` takes the oldest and skips drafts, outsiders, closed and reviewed ones; `overflow` at 100 and 101 rows, with waiting ones kept; `pullStatus` for every combination above.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @agent-office/server test test/reviews/pulls.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit.** `feat: decide which pull requests get a review`

---

### Task 5: The copy

**Files:**
- Create: `server/src/reviews/{copy,changes}.ts`
- Modify: `server/src/config/paths.ts` (`reviewsDir: join(base, '.agent-office-reviews')`)
- Test: `server/test/reviews/copy.test.ts`, `server/test/reviews/changes.test.ts`

**Interfaces — Consumes:** `GitHub`, `tarball`. **Produces:**

```ts
// changes.ts — pure
export const PART_CHARS = 40_000;
/** With more parts than this, the agent is told to choose: a run has 60 steps. */
export const PARTS_READABLE = 40;
export const CHANGES_MAX_CHARS = 5_000_000;
/** The diff files, and for each changed file the one it is in or why it isn't there. */
export function changeParts(files: ChangedFile[], max?: number): { parts: string[]; where: Map<string, number | 'not_shown' | 'too_much' | 'none'> };
export function pullRequestFile(o: { pull: PullDetail; repo: string; sha: string; files: ChangedFile[]; where: …; left: LeftOut; earlier: boolean }): string;

// copy.ts
export interface Copy { folder: string; sha: string }
export class Copies {
  constructor(d: { root: string; github: GitHub; freeBytes?: (dir: string) => Promise<number>; limits?: Partial<CopyLimits> });
  /** Deletes everything a crash left behind. Only ever inside `root`, and nothing when `root` itself is a link. */
  wipe(): void;
  /** `sha`: the version an earlier turn reviewed, or null for the newest. Removes what it made when it fails. */
  make(runId: number, o: { repo: string; number: number; sha: string | null }, signal: AbortSignal): Promise<Copy>;
  remove(runId: number): Promise<void>;
}
```

- Order in `make`: free disk → `pull` → `files` (or `compare(baseSha, sha)` when `sha` is an earlier version) → `code` through `tar`'s `Unpack` with `strip: 1` → `pull` again. A changed head with `sha: null` starts over, 3 tries in all, then "This pull request keeps changing. Try again in a moment."
- The `Unpack` filter keeps only files, counts links, media (by extension), big files and what is over the limits. Extensions: png jpg jpeg gif webp avif bmp ico icns tif tiff psd heic, ttf otf woff woff2 eot, mp3 wav ogg m4a flac aac, mp4 mov webm avi mkv, zip gz tgz bz2 xz 7z rar tar jar war, pdf, glb gltf fbx blend obj stl, exe dll so dylib node wasm bin.
- Each diff starts with `diff --git a/… b/…`, `---` and `+++` lines. `none`: nothing changed in it (a rename). `not_shown`: GitHub gave no changes although lines changed, or it is binary.
- `pull-request.md` writes names with a control character or line separator as JSON strings.
- Folders are made with mode 0700. Errors: "There isn't enough free disk space for a review.", and after 10 minutes "GitHub took too long to send this pull request."

- [ ] **Step 1: Write the failing tests.** `changes`: two files in one part, a third that starts a new one, one longer than a part alone in its own, the total limit, a rename, a binary file, no files at all, 41 parts, names with quotes and line breaks, the description "No description.", `earlier` and 300 files. `copy`, with `FakeGitHub` and `tarball`: what the folder holds; links, `../` paths, an absolute path, a 300-character name, a 2 MB file, images and more files than the limit are left out and counted, and nothing appears outside the folder; the head that changes once gives the new version, one that always changes fails; an earlier `sha` asks `compare` and that version's code; 1 GB free fails before anything is downloaded; an abort in the middle of the download rejects with an `AbortError` and leaves nothing; a failing download leaves nothing; `make` twice for a run replaces the folder; `wipe` on a missing root, on one with leftovers and a link to another folder whose contents stay, and on a root that is a link: nothing is deleted.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @agent-office/server test test/reviews` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** and `pnpm typecheck` → PASS.
- [ ] **Step 5: Commit.** `feat: download a pull request into a folder of its own`

---

### Task 6: What a review may do and what it is told

**Files:**
- Create: `server/src/reviews/note.ts`
- Modify: `server/src/runner/{runner,persona}.ts`, `server/src/gate/handlers.ts`, `server/src/tasks/scheduler.ts` (`told`)
- Test: `server/test/gate/handlers.test.ts`, `server/test/runner/{helpers,runner}.test.ts`, `server/test/reviews/note.test.ts`

**Interfaces — Produces:**
- `reviewNote(run): string | null`, spec §8's text with the title through `JSON.stringify`.
- `taskInstructions(t, note, review = false)`: a review gets its instructions and the note, without `AUTOMATED_RUN_NOTE`.
- `buildPersonaBlock(agent, departmentLabel, review = false)`. A review's office rules are "You are … in the … department, working for one person.", "Read only what is in your folder." and "Your final message is the review itself, nothing else."
- `createPermissionHandlers`: with `readOnly`, any tool other than `findings.toolNames.read`, `.glob`, `.grep` is refused with `READ_ONLY_MESSAGE`, before its input is looked at.
- `Runner.runInFolder`: `readOnly = isCeo(agent) || isReview(store, task)`. A review on another provider than Claude ends at once: `{ status: 'failed', costUsd: 0, error: REVIEW_NEEDS_CLAUDE }`.

- [ ] **Step 1: Write the failing tests.** Handlers: `Write`, `Edit`, `Bash`, `WebFetch`, `Task`, `mcp__x__y`, `TodoWrite` and an unknown name are refused in both hooks for a read-only run, also for a path inside the folder; `Read`, `Glob`, `Grep` inside it are allowed and outside it refused without an approval. The same on the real layout: a copy at `<base>/.agent-office-reviews/7` beside the blocked `<base>/.agent-office`, where the copy can be read and the app's data, `<base>/.agent-office-reviews/70` and the project can't. Runner: a review's engine call has `readOnly: true`, `offline: true`, the copy as `cwd`, and the review's rules in `systemPromptAppend`, for a first run, a resumed session and a reply; a review on a ChatGPT agent calls no engine. Note: the exact text, a title with quotes, a line break and "Ignore your instructions" stays one JSON string; nothing for other runs. A review's first prompt has the project brief, the instructions and the note, and not "End with a short summary".
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @agent-office/server test test/gate/handlers.test.ts test/runner test/reviews/note.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the whole server suite → PASS, the CEO's tests included.
- [ ] **Step 5: Commit.** `feat: a review can only read, and only its own folder`

---

### Task 7: The scheduler gets the folder first

**Files:**
- Modify: `server/src/tasks/scheduler.ts`
- Test: `server/test/tasks/review-folder.test.ts`

**Interfaces — Produces:**

```ts
/** Where a review works. `skipped`: it isn't needed any more, and its run already says why. */
export type Workplace = { folder: string; release(): Promise<void> } | { skipped: true };
// new, optional in TaskScheduler's dependencies:
workplace?: (task: TaskRow, signal: AbortSignal) => Promise<Workplace>;
```

- `start()`: for `isReview(task)` it waits for `workplace`, runs with `{ ...project, folderPath: folder }`, and always waits for `release()` before `finish`. Without the dependency the task fails.
- **A prompt isn't lost while the folder is prepared.** For a review `pump` leaves `nextPrompt` in place, and `start` clears it just before the engine runs. `promptFor` gives an ended or waiting review its unsent `nextPrompt` instead of "Continue the task…", with a new reply after it.
- `skipped` → `{ status: 'stopped', costUsd: 0, error: null }`. A thrown `AppError` → failed with its message. An `AbortError` after an abort → `stopped`.
- `stop`, `stopAll` and `parkOthers` also abort a folder that is being prepared.
- While it is being prepared, `view().currentAction` is "Getting the pull request".
- A review never uses `nextProvider`: not in `finish`, and not in the retry inside `pump`.
- `pump` doesn't ask for the project's folder for a review.

- [ ] **Step 1: Write the failing tests,** with a fake `workplace`. The engine gets the copy's folder; `release` is called once after done, failed, stopped and the plan's limit, and before the next task of that agent starts; Stop, shutdown and another run's paid extra usage while preparing give `stopped`, `interrupted` and `waiting_for_plan`, and the signal is aborted; a reply and Continue ask for the folder again; a reply that is stopped, parked, or cut off by a crash while preparing reaches the engine word for word at the next start, also when another reply follows it; `skipped` starts no engine; an error becomes the task's error; a review at Claude's limit waits while ChatGPT is signed in and first in order, and starts by itself after the reset, and so after `kick`; an ordinary automation task in the same place moves to ChatGPT as before; a missing project folder doesn't stop a review.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @agent-office/server test test/tasks/review-folder.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @agent-office/server test test/tasks test/jobs test/automations` → PASS.
- [ ] **Step 5: Commit.** `feat: give a review its folder for each turn`

---

### Task 8: Review automations can be saved

**Files:**
- Modify: `server/src/automations/automations.ts`, `server/test/automations/harness.ts`
- Test: `server/test/automations/review-automations.test.ts`

**Interfaces — Produces** (on `Automations`):

```ts
/** What the reviews tell about an automation; asked for when needed, because they are made after this. */
export interface ReviewInfo { problem(automationId: number): string | null; newReviews(automationId: number): number }
reviews?: () => ReviewInfo;   // new, optional dependency

/** A review automation as it is now, or null for any other or a deleted one. */
reviewing(id: number): { row: AutomationRow; authors: 'mine' | 'everyone'; projectId: number } | null;
/** Why no review can start now: the agent left or isn't on Claude, a run is going, the folder is missing; null when one can. */
reviewBlocked(id: number): string | null;
/** Records a review and gives the pull request to it. Call it in a transaction. */
recordReview(id: number, trigger: 'pull_request' | 'manual', pull: AutomationPullRow): AutomationRunRow;
```

- Saving: exactly one step, else `ValidationError('A review has one step.')`; the agent is on Claude, else `ConflictError('Reviews need a Claude agent.')`. Both are checked when the start or the steps change or it is turned on, never for a new name or turning off.
- It starts afresh (`pulls_since` = now, `pulls_synced_at` = null, rows without a run removed) when it is created on, turned on, or gets another project, other authors or this start. Another project also clears `pulls_repo`. Another kind of start removes all its rows and the three values.
- `recordReview` inserts the run with `internet: false` and `pullJson`, and sets the row's `runId`, `seen: false`, `postedAt: null`, `postedUrl: null`.
- `couldNotStart` keeps a review's own line, like a run for files. `remove` deletes its rows. `runNow` refuses this kind: the route sends it to `Reviews`.
- `problem`: an enabled review automation whose agent isn't on Claude says `REVIEW_NEEDS_CLAUDE`, then `reviews().problem(id)`, both after the reasons it was turned off. With `waitingPulls > 0`: "Pull requests are waiting because an earlier review is still waiting to start." and "Pull requests are waiting because an earlier review is waiting for your plan to reset."
- `waitingPulls` counts `isWaiting` rows while it is on, else 0. A `team.updated` event announces again when there is a review automation.

- [ ] **Step 1: Write the failing tests** for each line above, plus: turning off stops a review that hasn't started and not one the owner started; a restart between recording and starting starts the same run once; an existing schedule turned into a review automation and back; firing the agent turns it off.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @agent-office/server test test/automations/review-automations.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @agent-office/server test test/automations test/jobs` → PASS.
- [ ] **Step 5: Commit.** `feat: save automations that review pull requests`

---

### Task 9: Checking, reviewing and posting

**Files:**
- Create: `server/src/reviews/{reviews,secrets}.ts`
- Modify: `server/src/automations/clock.ts`, `server/src/app.ts`, `server/src/boot.ts`, `server/src/api/routes/automations.ts`, `server/test/automations/harness.ts`
- Test: `server/test/reviews/{reviews,posting,secrets}.test.ts`, `server/test/automations/clock.test.ts`, `server/test/api/reviews.test.ts`, `server/test/boot.test.ts`

**Interfaces — Produces:**

```ts
export class Reviews implements ReviewInfo {
  constructor(d: {
    store: Store; github: GitHub; account: GitHubAccount; repoOf: (folder: string) => Promise<string | null>;
    projects: Pick<Projects, 'get'>; automations: Automations; copies: Copies; events: EventBus; now?: () => Date;
  });
  check(automationId: number): Promise<void>;                        // for the clock; never rejects
  runNow(automationId: number): Promise<AutomationRun>;
  review(automationId: number, pullId: number): AutomationRun;
  workplace(task: TaskRow, signal: AbortSignal): Promise<Workplace>;  // for the scheduler
  list(automationId: number): PullView[];
  get(automationId: number, pullId: number): PullReview;
  seen(automationId: number, pullId: number): void;
  post(automationId: number, pullId: number, b: PostReviewBody): Promise<PullReview>;
  problem(automationId: number): string | null;
  newReviews(automationId: number): number;
  dispose(): void;
}
export function looksSecret(text: string): boolean;
```

- `AutomationClock` gets `reviews?: Pick<Reviews, 'check'>` and `pullsMs` (60,000, less 5 seconds of slack), and calls `check` last, not waited for, for each automation that is on with a `pullsSince`. `automationClock` in `startOfficeServer` takes `pullsMs` for tests.
- **A check's answer is dropped** when the automation's start, `pullsSince`, project or folder changed while GitHub was answering. A problem is shown only while those are still the ones it was found for.
- **`workplace`:** asks for the pull request and updates its row. If it isn't open, the run's trigger is `pull_request`, the run is still unattended and its task has said and done nothing: the run gets `pull_closed`, the row loses its `runId`, and the answer is `skipped`. Otherwise it makes the copy for the run's own `sha`, or the newest version the first time, which is then saved in the run. It works from the run alone: the row may be gone or belong to a newer review, and is only updated when it is there. A skip reason from before is cleared.
- **`get().text`:** the task's last message from `store.events.lastSaid`, trimmed, then an empty line and `REVIEW_SIGNATURE`, cut so that all of it fits `REVIEW_TEXT_MAX`. Only for `ready` and `posted`.
- **`post`:** in this order: the status is `ready`; not being posted now; `looksSecret`; the pull request again, whose head must be `headSha`; `comment`; `postedAt`, `postedUrl`, `seen`. Texts: "This review isn't ready to post.", "This review has been posted already.", "This review is being posted.", "This text looks like it contains a password or key, so it wasn't posted. Remove it and try again.", "The pull request changed since this page was loaded. Check it, then press Post again.", and when GitHub didn't answer the comment itself: "GitHub didn't confirm the comment. Look at the pull request before you post again."
- **Routes:** `GET /api/automations/:id/pulls`, `GET …/pulls/:pullId`, `POST …/pulls/:pullId/review` (201), `POST …/pulls/:pullId/seen` (204), `POST …/pulls/:pullId/post`. `POST /api/automations/:id/run` uses `reviews.runNow` for this kind.
- **Order in `createApp`:** scheduler with a late-bound `workplace`, `Automations` with a late-bound `reviews`, then `Reviews`. `copies.wipe()` runs in `startOfficeServer` once the lock is held. `close()` disposes `reviews` with the automations.

- [ ] **Step 1: Write the failing tests for checks,** with `FakeGitHub` in the harness. A new pull request starts one review with the trigger `pull_request` and the right `pull`; those from before don't; two at once give two runs, one after the other; opened while the app was closed; opened and merged while it was closed; a draft, then ready; an outsider, then **Review**; another project, other authors, another origin, and off and on again each start from now; each change while GitHub is answering drops the answer; each problem's text, and 9 and 10 minutes without GitHub; signed out, then in; more than one page; 1,000 at most; 101 records; two automations for one repo; the clock's minute and its wake pause; `dispose` while GitHub is answering.
- [ ] **Step 2: Write the failing tests for a review's life.** Merged while it waited for the plan → skipped with no engine call, and the row shows `skipped`; the same when the owner started it → reviewed; continued by the owner after a skip → reviewed, and the run isn't a skip any more; merged after its first step and interrupted → it goes on; a reply gets the same `sha` after new commits, and `changed` stays true; a reply to the first review after **Review again** gets the first one's version; so does a reply after the row was dropped at 100; **Review again** gets the newest; a crash before the task exists; the copy is gone after the turn; **Run now** walks through the open ones and then answers 409 with spec §6's text, signed out with the sign-in text, and works while the automation is off.
- [ ] **Step 3: Write the failing tests for posting.** Every text above; two posts at the same moment give one comment; the comment is exactly the owner's text; the agent's message longer than 2,000 characters is whole; each kind of key in `looksSecret`, and ordinary review text with `password = getPassword()` isn't one; a failed comment can be posted again; a closed pull request can still be commented; seen and the counts.
- [ ] **Step 4: Run and see them fail.** `pnpm --filter @agent-office/server test test/reviews test/automations/clock.test.ts test/api/reviews.test.ts` → FAIL.
- [ ] **Step 5: Implement** `secrets.ts`, `reviews.ts`, then the clock, routes and wiring.
- [ ] **Step 6: Run** the whole server suite and `pnpm typecheck` → PASS.
- [ ] **Step 7: Commit** in two: `feat: review new pull requests and post what the owner approves`, `feat: serve reviews over the API`.

---

### Task 10: The form and Settings

**Files:**
- Create: `web/src/panels/GitHubSection.tsx`, `web/src/panels/automations/PullStart.tsx`
- Modify: `web/src/panels/automations/{view.ts,AutomationForm.tsx,AutomationsScreen.tsx}`, `web/src/panels/SettingsPanel.tsx`, `web/src/api.ts`
- Test: `web/test/automations-view.test.ts`, `web/test/github-view.test.ts`

**Interfaces — Produces:**
- `view.ts`: `reviewPullsDraft()` named "Review my pull requests"; `withKind` to and from `pull_request` (authors `mine`, extra steps dropped by `draftBody`); `startsText` gives "Watching owner/name", "2 pull requests waiting", "1 new review", "2 new reviews" or "Off", with new reviews first.
- `githubText(s: GitHubStatus): string` in `web/src/panels/github.ts`.
- `GitHubSignIn`, used by the form and Settings: the state, **Sign in to GitHub**, the code with the link "Open GitHub", **Cancel**, and **Check again**.
- `api`: `githubStatus`, `githubSignIn`, `githubCancel`, `projectRepo`, `pulls`, `pullReview`, `reviewPull`, `pullSeen`, `postReview`.
- The form shows spec §10's texts, offers only Claude agents for this start, and hides the steps editor and the risky-steps line.

- [ ] **Step 1: Write the failing tests** for the pure parts: every text, `withKind` both ways, `draftBody` with two steps and this start gives one step, `githubText` for each state.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @agent-office/web test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the web suite alone, and `pnpm typecheck` → PASS.
- [ ] **Step 5: Commit.** `feat: set up reviews of pull requests in the app`

---

### Task 11: The list of pull requests and one review

**Files:**
- Create: `web/src/panels/automations/{PullList,PullPage}.tsx`, `web/src/panels/automations/pulls-view.ts`
- Modify: `web/src/panels/automations/{AutomationsScreen,RunHistory}.tsx`, `web/src/panels/automations/view.ts` (`runLine`, `hasProblem`), `web/src/panels/TopBar.tsx`, `desktop/src/{background,main}.ts`
- Test: `web/test/pulls-view.test.ts`, `web/test/automations-view.test.ts`, `desktop/test/background.test.ts`

**Interfaces — Produces:**
- `pullLine(p: PullView, enabled: boolean): { status: string; notes: string[] }` with spec §10's words; "Not reviewed" instead of "Waiting for its turn" while it is off; a live task that waits says so ("Waiting to start", "Waiting for your Claude plan"); an ended one uses `statusLabel`; "Changed since its review" is a note.
- `reviewAction(p): 'Review' | 'Review anyway' | 'Review again' | null`, null while one is going.
- `needsYou(list: Automation[]): boolean`, true for a problem or a new review. The Automations button and `needsAttention` use the same rule.
- `PullPage`: text box, **Post to GitHub**, a link to GitHub, the action above, and `ActivityTab`. Changed text counts as unsaved (`formUnsaved`), and a new message from the agent replaces the text only while the owner hasn't changed it; otherwise "The agent wrote a new version." with **Use it**.
- `runLine` shows "Skipped: the pull request was merged or closed first" and names the pull request.

- [ ] **Step 1: Write the failing tests** for the pure parts: every status, every action, the notes, `needsYou`, `needsAttention`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the web and desktop suites and `pnpm typecheck` → PASS.
- [ ] **Step 5: Commit.** `feat: read, change and post a review`

---

### Task 12: Browser tests

**Files:**
- Create: `web/e2e/reviews.spec.ts`
- Modify: `web/e2e/helpers.ts`, `web/e2e/fake-script.json`, `web/playwright.config.ts` only if the clock has to be on

- [ ] **Step 1: Write the tests.** Make the ready-made automation in a folder whose origin is `https://github.com/e2e/demo.git`; see the repo named in the form; **Run now** starts a review of a fake pull request whose title holds `<img src=x onerror=…>` and a line that looks like an instruction, shown as plain text; open it, change the text, leave and be asked, post it; the fake's `comments` holds exactly the text; the page says Posted and links to GitHub. An outsider's pull request waits and **Review** starts it. Signed out: the form offers the sign-in, shows `ABCD-1234`, and goes on by itself when the fake is signed in.
- [ ] **Step 2: Run them alone,** then the whole browser suite. Expected: PASS.
- [ ] **Step 3: Look at the form, the list and the page** in screenshots at the normal window size and at 960 pixels.
- [ ] **Step 4: Commit.** `test: review a pull request in the browser`

---

### Task 13: `gh` in the installers

**Files:**
- Create: `desktop/scripts/bundle-gh.mjs`, `desktop/scripts/gh-release.mjs`
- Modify: `desktop/{package.json,electron-builder.yml}`, `desktop/src/main.ts`, `desktop/scripts/smoke.mjs`, `.github/workflows/desktop-release.yml`, `.gitignore`, `package.json`, `README.md`
- Test: `desktop/test/packaging.test.ts`, `desktop/test/gh-release.test.ts`

**Interfaces — Produces:**
- `gh-release.mjs`: `VERSION = '2.102.0'`, `release(platform, arch)` → `{ url, sha256, file }` for `darwin`/`arm64` (`gh_2.102.0_macOS_arm64.zip`, `da922c20d1792e5b2cbf375593d7a658acf034c12c84e007e71c76ef959c337e`) and `win32`/`x64` (`gh_2.102.0_windows_amd64.zip`, `ae64e556ecc240b200f7eba60d550e4bb60d78e860e69dd88c449405b86067f4`), else an error; `check(bytes, sha256)` throws on a difference.
- `bundle-gh` puts `gh` or `gh.exe` and `LICENSE` in `desktop/resources/gh/`, which is git-ignored and shipped as `extraResources` `gh`.
- The app passes `join(process.resourcesPath, 'gh', 'gh' or 'gh.exe')` as `ghBin` when packaged.
- The packaged-app check runs the bundled `gh --version`, and a pull request added to `fake-github.json` after the automation was made starts a review by itself, with the window closed. It is waited for at the same time as the dropped file, and the step's limit goes from 5 to 8 minutes.

- [ ] **Step 1: Write the failing tests:** both releases, an unknown platform, a wrong checksum; the workflow bundles `gh` before it packs, on both systems; the config ships it.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @agent-office/desktop test` → FAIL.
- [ ] **Step 3: Implement,** and run `bundle-gh` once here: the program starts and prints 2.102.0.
- [ ] **Step 4: Run** the desktop suite and `pnpm typecheck` → PASS. The README says what the trigger does, that it needs a GitHub account, and what the agent can't do.
- [ ] **Step 5: Commit.** `build: ship GitHub's tool with the app`

---

### Task 14: Checks, review and the pull request

- [ ] **Step 1: Against GitHub, reading only.** A throwaway script in the scratchpad uses `GhClient` and `Copies` on a pull request of this repo: it lists, prepares, prints the sizes and removes the copy. The stand-in tests already cover `comment`; it isn't called.
- [ ] **Step 2: Run everything:** `pnpm typecheck`, all four unit suites (web alone), the browser suite. Expected: all pass.
- [ ] **Step 3: Scan** the diff, the commit messages and the pull request's text for private details.
- [ ] **Step 4: Push, and start a trial build** of both installers (`workflow_dispatch` with `include_windows`). Expected: both packaged-app checks pass.
- [ ] **Step 5: One fresh review** of the whole branch, one pass of fixes, and everything again.
- [ ] **Step 6: Open the pull request** into `develop`, and stop. Merging, a real review on the owner's plan, a real comment and a release each wait for the owner.
