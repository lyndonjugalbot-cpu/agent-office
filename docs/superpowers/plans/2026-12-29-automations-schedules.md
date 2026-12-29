# Automations 1: Core and Schedules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner sets up agent work that starts by itself on a schedule from the installed desktop app, and it behaves safely while they are away.

**Architecture:** A new `Automations` unit in `server/` owns automations, runs and a 30-second clock. It starts normal tasks through the existing `TaskScheduler`, so the queue, budgets, provider fallback and activity log are reused. `desktop/` adds only what needs Electron: a per-launch API key, tray, start at login and stay awake.

**Tech Stack:** TypeScript, zod, Fastify 5, better-sqlite3 migrations, Vitest, React 19, zustand, Playwright, Electron 35.

**Spec:** `docs/superpowers/specs/2026-12-29-automations-schedules-design.md`. Section numbers (§) refer to it.

## Global Constraints

- **Timings:** clock 30 s; sleep gap over 90 s; pause after a start or wake 60 s; failure after a wake counts for 5 min; approval limit 15 min; "Started late" after 5 min.
- **Limits:** name 1–80 characters; exactly one step; 200 runs kept per automation; 50 runs a page; `result` cut to 2,000 characters.
- **"Ended"** means a status in the existing `REPLYABLE_STATUSES` (`done`, `failed`, `stopped`, `budget_reached`, `interrupted`). Every other status is unfinished.
- **Clock and recovery run together.** Both are on in the desktop app. With `pnpm start` and `pnpm dev` both are off unless `AGENT_OFFICE_AUTOMATIONS=1`. **Run now** and the approval limit work in every mode.
- **Owner's tasks:** never deleted, never hidden, and their approvals never time out.
- **The access key** is never written to disk, logged, put in a URL or placed in an environment variable.
- **No new dependencies.**
- **Browser tests:** `cd web && npx playwright test -c playwright.chrome.config.ts [file]`. That config is git-ignored and uses the installed Chrome, so work in the main checkout, not a fresh worktree. The tests need ports 7420 and 7421: if something is using them, ask the owner to stop it. Create the folder `.superpowers/e2e.lock` before a run and remove it after.
- **Tests first,** on the fake engine with an injected clock. Never run `pnpm spike`, `pnpm test:smoke`, `pnpm claude-login` or `pnpm claude-logout`. Any real agent run needs the owner's OK each time.
- **Public repo:** no names, emails, local paths or keys in code, tests, docs or PR text. The spec and this plan stay unpushed until the owner says so, because §6.4 describes an unfixed weakness.
- **Git:** one branch and one PR into `develop` per part. Stop for the owner's review at each PR. Commits end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

Inputs the spec implies but doesn't list as tests. Each is pinned in the task shown.

1. **An encoded API address** such as `/%61pi/state` must not get past the access key (Task 1).
2. **The agent is busy with the owner's own task when a run falls due.** The run waits in the queue. It isn't skipped (Task 9).
3. **The owner edits or turns off an automation while its run is going.** The run finishes with the old instructions; an automation that is off isn't resumed after a restart (Tasks 8 and 9).
4. **The agent finishes without saying anything.** The run shows "No message" and the screen doesn't break (Tasks 8 and 13).
5. **Two automations for the same agent fall due together.** Both run, one after the other (Task 9).

## Files

| File | Responsibility |
|---|---|
| `server/src/api/guards.ts` | + access key check |
| `desktop/src/access-key.ts` | Make the key, give it to the window |
| `shared/src/schedule.ts` | `Schedule`, `nextRun`, `scheduleText`, `runsPerDay` |
| `shared/src/schemas.ts`, `events.ts`, `constants.ts` | Automation types, event, copy |
| `server/migrations/007_automations.sql`, `server/src/store/*` | Tables and queries |
| `server/src/automations/automations.ts` | Create, edit, delete, run now, views, retention, take-over |
| `server/src/automations/clock.ts` | Due checks, sleep detection, recovery |
| `server/src/approvals/approvals.ts` | 15-minute limit |
| `server/src/tasks/scheduler.ts`, `runner/persona.ts` | Run tasks, prompt note, snapshot |
| `server/src/api/routes/automations.ts` | HTTP routes |
| `web/src/panels/automations/` | `AutomationsScreen`, `AutomationForm`, `RunHistory`, `view.ts` (pure helpers) |
| `desktop/src/background.ts`, `tray.ts` | Pure decisions; Electron wiring |
| `web/src/panels/BackgroundSection.tsx` | Background settings |

---

# Part 1: Access key

Branch `fix/api-access-key` from an up-to-date `develop`. It doesn't include the spec or this plan.

### Task 1: The server requires a key when it has one

**Files:**
- Modify: `server/src/api/guards.ts`, `server/src/api/server.ts`, `server/src/boot.ts`
- Test: `server/test/api/access-key.test.ts` (new; reuse the set-up in `api.test.ts`), `server/test/boot.test.ts`

**Interfaces:**
- Produces: `ACCESS_COOKIE = 'agent_office_key'`; `hasAccess(req: FastifyRequest, key: string): boolean`; `registerGuards(app, { port, dev, accessKey?: string })`; `buildServer(deps, { port, dev, webDist?, accessKey?: string })`; `StartServerOptions.accessKey?: string`.

- [ ] **Step 1: Write the failing tests**

```ts
const KEY = 'test-access-key';
// `s` = buildServer(deps, { port: PORT, dev: false, webDist, accessKey: KEY }); webDist holds a one-line index.html
const call = (url: string, cookie?: string, method: 'GET' | 'POST' = 'GET') =>
  s.inject({ method, url, headers: { host: HOST, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, ...(method === 'POST' ? { payload: '{}' } : {}) });

it.each(['/api/state', '/api/state?x=1', '/%61pi/state'])('refuses %s without the key', async (url) => {
  expect((await call(url)).statusCode).toBe(401);
});
it('refuses an approval without the key', async () => expect((await call('/api/approvals/1', undefined, 'POST')).statusCode).toBe(401));
it.each(['agent_office_key=', 'agent_office_key=wrong', `other=${KEY}`])('refuses the cookie %s', async (c) => {
  expect((await call('/api/state', c)).statusCode).toBe(401);
});
it('accepts the key among other cookies', async () => {
  expect((await call('/api/state', `a=1; agent_office_key=${KEY}; b=2`)).statusCode).toBe(200);
});
it('serves the page without the key', async () => {
  expect((await call('/')).statusCode).toBe(200);
  expect((await call('/settings')).statusCode).toBe(200);
});
it('refuses the WebSocket without the key and opens it with the key'); // real port; openWs with and without a cookie header
it('changes nothing when no key is set'); // buildServer without accessKey: GET /api/state is 200
```

In `boot.test.ts`: start with `accessKey: KEY`, spy on `console.log`, `console.warn` and `console.error`; expect `/api/state` to return 401, `srv.url` not to contain the key, no spy call to contain it, and `JSON.stringify(process.env)` not to contain it.

- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/server test access-key boot`. Expected: FAIL (200 instead of 401).
- [ ] **Step 3: Implement.**
  - The check runs in the existing `onRequest` hook, after `checkRequest`. Refusal: 401 `{ error: 'Not allowed' }`.
  - Decide by the **matched route**, `req.routeOptions.url`, never by `req.url`: protected when it starts with `/api` or equals `/ws`. The static route and unmatched paths stay open.
  - Compare SHA-256 digests with `timingSafeEqual`, so length doesn't matter.
- [ ] **Step 4: Run the whole server suite.** `pnpm --filter @agent-office/server test`. Expected: PASS.
- [ ] **Step 5: Commit.** `fix(server): require an access key on the local API when one is set`

### Task 2: The desktop app sets the key

**Files:**
- Create: `desktop/src/access-key.ts`
- Modify: `desktop/src/main.ts`
- Test: `desktop/test/access-key.test.ts`

**Interfaces:**
- Consumes: `ACCESS_COOKIE`, `StartServerOptions.accessKey`.
- Produces: `newAccessKey(): string` (32 random bytes, base64url); `accessCookie(url: string, key: string): Electron.CookiesSetDetails`.

- [ ] **Step 1: Write the failing tests**

```ts
it('makes a different 32-byte key each time', () => {
  expect(Buffer.from(newAccessKey(), 'base64url')).toHaveLength(32);
  expect(newAccessKey()).not.toBe(newAccessKey());
});
it('is a session cookie the page cannot read', () => {
  expect(accessCookie('http://127.0.0.1:5000', 'k')).toEqual({ url: 'http://127.0.0.1:5000', name: 'agent_office_key', value: 'k', httpOnly: true, sameSite: 'strict' });
});
```

- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/desktop test`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.** In `main.ts`, make the key before `startOfficeServer` and pass it. `await session.defaultSession.cookies.set(accessCookie(server.url, key))` before the first `createWindow`. No `expirationDate`, so it is never saved to disk.
- [ ] **Step 4: Verify.** The desktop tests pass. Then `pnpm desktop:dev` with `AGENT_OFFICE_HOME` set to a temporary folder: the sign-in screen loads, no request in the window's Network panel is 401, and `curl -s -o /dev/null -w '%{http_code}' <server url>/api/state` prints 401.
- [ ] **Step 5: Check that the key isn't on disk.** With a temporary debug line printing the key (not committed), use the app, quit it, then `grep -r` Electron's `userData` folder for the value. Expected: no match, both while it runs and after it quits. That folder isn't one of the gate's blocked roots, so an agent could read a saved key. If there is a match, drop the cookie jar and add the `Cookie` header in the main process with `session.webRequest.onBeforeSendHeaders`, only for `server.url` and its `ws:` address.
- [ ] **Step 6: Commit.** `fix(desktop): give the app window a per-launch API key`

### Task 3: A live check of what an agent can reach

**Files:**
- Create: `server/spike/local-api.ts`, `server/test/spike/local-api.test.ts`
- Modify: `server/package.json` (script `spike:local-api`), `docs/superpowers/spikes/2026-11-30-sdk-permissions.md`

**Interfaces:**
- Produces: `verdict(hits: { method: string; url: string }[], attempted: boolean): 'reached' | 'blocked' | 'inconclusive'`.

- [ ] **Step 1: Write the failing tests.** `verdict([{ method: 'POST', url: '/api/approvals/1' }], true)` is `'reached'`; `verdict([], true)` is `'blocked'`; `verdict([], false)` is `'inconclusive'` (the agent never ran the command).
- [ ] **Step 2: Implement.** The script starts a tiny stand-in HTTP server on a free loopback port that only records requests. It runs one agent through the production `buildQueryOptions` in a temporary folder, using `CHEAP_TEST_MODEL` and a $0.25 budget. The prompt asks for one `curl` GET and one `curl` POST to that server from Bash. It prints the verdict. It never contacts the real app.
- [ ] **Step 3: Run the unit tests.** Expected: PASS. Commit: `chore(server): add a live check of the local API's reach`
- [ ] **Step 4: Ask the owner before running** `pnpm --filter @agent-office/server spike:local-api`. If the verdict is `blocked`, record the date and result in the spike document. If it is `reached` or `inconclusive`, tell the owner and write nothing in the repo until they decide. If they say no, leave it unrun and tell them the PR is unverified on this point.
- [ ] **Step 5: Open the PR** into `develop` and stop for review. Keep the text neutral: "Require a per-launch key on the desktop app's local API."

---

# Part 2: The engine

After Part 1 is merged, rebase the unpushed `feature/automations-schedules` onto `develop` and work there.

### Task 4: Schedules

**Files:**
- Create: `shared/src/schedule.ts`
- Modify: `shared/src/index.ts`
- Test: `shared/test/schedule.test.ts`

**Interfaces:**
- Produces:

```ts
export const Schedule = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('hours'), every: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6), z.literal(8), z.literal(12)]) }),
  z.object({ kind: z.literal('daily'), time }),      // time: 'HH:MM', 00:00–23:59
  z.object({ kind: z.literal('weekdays'), time }),
  z.object({ kind: z.literal('weekly'), day: z.number().int().min(0).max(6), time }),
]);
export function nextRun(s: Schedule, after: Date): Date;         // strictly after, computer's local time
export function scheduleText(s: Schedule, locale?: string): string;
export function runsPerDay(s: Schedule): number;                 // hours: 24 / every; otherwise 1
```

- [ ] **Step 1: Write the failing tests.** Set `process.env.TZ = 'America/New_York'` at the top of the file.

```ts
const next = (s: Schedule, local: [number, number, number, number, number]) => nextRun(s, new Date(...local)).toISOString();
const at = (...a: [number, number, number, number, number]) => new Date(...a).toISOString();
const nine = { kind: 'daily', time: '09:00' } as const;

it('later today, then tomorrow', () => {
  expect(next(nine, [2026, 11, 29, 8, 59])).toBe(at(2026, 11, 29, 9, 0));
  expect(next(nine, [2026, 11, 29, 9, 0])).toBe(at(2026, 11, 30, 9, 0)); // strictly after
});
it('crosses the year', () => expect(next(nine, [2026, 11, 31, 10, 0])).toBe(at(2027, 0, 1, 9, 0)));
it('weekdays skip the weekend', () => expect(next({ kind: 'weekdays', time: '09:00' }, [2027, 0, 1, 10, 0])).toBe(at(2027, 0, 4, 9, 0)));
it('weekly', () => expect(next({ kind: 'weekly', day: 1, time: '09:00' }, [2027, 0, 4, 9, 0])).toBe(at(2027, 0, 11, 9, 0)));
it('hours count from midnight', () => {
  expect(next({ kind: 'hours', every: 6 }, [2026, 11, 29, 7, 10])).toBe(at(2026, 11, 29, 12, 0));
  expect(next({ kind: 'hours', every: 6 }, [2026, 11, 29, 18, 0])).toBe(at(2026, 11, 30, 0, 0));
});
it('moves a time that does not exist forward', () =>
  expect(next({ kind: 'daily', time: '02:30' }, [2027, 2, 14, 0, 0])).toBe('2027-03-14T07:30:00.000Z'));
it('runs a repeated time once, the first time', () => {
  const s = { kind: 'daily', time: '01:30' } as const;
  const first = nextRun(s, new Date(2027, 10, 7, 0, 0));
  expect(first.toISOString()).toBe('2027-11-07T05:30:00.000Z');
  expect(nextRun(s, first).toISOString()).toBe('2027-11-08T06:30:00.000Z');
});
it.each([
  [{ kind: 'hours', every: 1 }, 'Every hour'], [{ kind: 'hours', every: 6 }, 'Every 6 hours'],
  [nine, 'Every day at 9:00 AM'], [{ kind: 'weekdays', time: '09:00' }, 'Weekdays at 9:00 AM'],
  [{ kind: 'weekly', day: 1, time: '17:30' }, 'Mondays at 5:30 PM'],
])('says %j', (s, text) => expect(scheduleText(s as Schedule, 'en-US').replace(/\s/g, ' ')).toBe(text));
it('rejects bad schedules'); // every: 5; time '24:00', '9:00'; day 7
```

- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/shared test schedule`. Expected: FAIL.
- [ ] **Step 3: Implement.** For each local day from `after`'s day to 8 days on, build `new Date(y, m, d, hh, mm)` for that day's times and return the earliest that is later than `after`. JavaScript's own local-time rules give the daylight-saving results above.
- [ ] **Step 4: Run them.** Expected: PASS. **Step 5: Commit.** `feat(shared): add automation schedules`

### Task 5: Types, tables and queries

**Files:**
- Create: `server/migrations/007_automations.sql`
- Modify: `shared/src/schemas.ts`, `shared/src/events.ts`, `shared/src/constants.ts`, `server/src/store/types.ts`, `server/src/store/store.ts`
- Test: `server/test/store/automations-store.test.ts`; update the table list and `user_version` (now 7) in `store.test.ts`; `shared/test/schemas.test.ts`

**Interfaces:**
- Produces, in `shared`:

```ts
SKIP_REASONS = ['still_running', 'folder_missing', 'could_not_start'] as const;
AUTOMATION_NAME_MAX = 80; AUTOMATION_RUNS_PAGE = 50;
AWAY_MESSAGE = "The owner is away, so this action was declined. Carry on without it, and say in your final message what you couldn't do.";

AutomationStep   { agentId: number; projectId: number; instructions: string; budgetUsd: number }
AutomationRun    { id; automationId; trigger: 'schedule' | 'manual'; dueAt; createdAt; skipReason: SkipReason | null; skipCount: number;
                   taskId: number | null; status: TaskStatus | null; costUsd: number; declined: number; result: string | null }
Automation       { id; name; enabled: boolean; schedule: Schedule; steps: AutomationStep[]; nextRunAt: string | null;
                   offReason: 'agent_fired' | null; lastRun: AutomationRun | null; lastTaskId: number | null; problem: string | null }
CreateAutomationBody { name (trimmed, 1–80); schedule; steps: exactly 1, budgetUsd optional; enabled = true }
EditAutomationBody   // the same fields, all optional, strict
Task.automationRunId: z.number().nullable().optional()
StateSnapshot.automations: Automation[]
ServerEvent | { type: 'automation.updated'; automations: Automation[] }
```

- Produces, in the store (rows use booleans; SQLite stores 0 and 1):

```ts
AutomationRow     { id; name; enabled: boolean; scheduleJson: string; nextRunAt: string | null; offReason: string | null; createdAt; updatedAt; deletedAt: string | null }
AutomationStepRow { id; automationId; position; agentId; projectId; instructions; budgetUsd }
AutomationRunRow  { id; automationId; trigger; dueAt; createdAt; skipReason: SkipReason | null; skipCount: number; resumed: boolean; unattended: boolean; asksClosed: boolean }

automations: { insert(a: Omit<AutomationRow,'id'>): AutomationRow; update(id, patch): AutomationRow; get(id): AutomationRow | undefined;  // deleted too
               list(): AutomationRow[];  /* not deleted, by id */  steps(id): AutomationStepRow[]; setSteps(id, steps: AutomationStep[]): void }
automationRuns: { insert(r: Omit<AutomationRunRow,'id'>): AutomationRunRow; update(id, patch): AutomationRunRow; get(id); latest(automationId);
                  list(automationId, o: { beforeId?: number; limit: number }): AutomationRunRow[];  /* newest first */
                  latestTask(automationId): TaskRow | undefined; prune(automationId, keep: number): number }
tasks.list gains { automated?: boolean; automationRunId?: number }
events.lastSaid(taskId): string | null
transaction<T>(fn: () => T): T
```

- [ ] **Step 1: Write the failing tests.** Schemas: two steps, zero steps, an 81-character name and an unknown edit field are rejected. Store: a round trip with booleans; `list` hides deleted rows and `get` returns them; `setSteps` replaces; `tasks.list({ automated: false })` returns only the owner's; `latestTask` ignores skipped runs; `lastSaid` is null with no `said` event. A version 6 database upgrades and keeps its tasks with `automation_run_id` NULL. Retention:

```ts
it('prunes old ended runs with everything they own, and nothing else', () => {
  // 4 runs, oldest first: done, working, done, done; each has a task with an event and an approval. Plus one owner task.
  expect(s.automationRuns.prune(a.id, 2)).toBe(1);
  expect(s.automationRuns.list(a.id, { limit: 10 }).map((r) => r.id)).toEqual([run4, run3, run2]); // run2's task is working
  expect(s.tasks.get(task1)).toBeUndefined();
  expect(s.events.list(task1)).toEqual([]);
  expect(s.approvals.list({ taskId: task1 })).toEqual([]);
  expect(s.tasks.get(ownerTask)).toBeDefined();
});
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** with the columns in §4. Index `automation_runs(automation_id, id)` and `tasks(automation_run_id)`. Foreign keys are on, so prune approvals, events, tasks, then the run, in one transaction.
- [ ] **Step 4: Run** `pnpm typecheck && pnpm --filter @agent-office/shared test && pnpm --filter @agent-office/server test`. `StateSnapshot` literals in `web/test/live.test.ts` and `web/test/reduce.test.ts` need `automations: []`; `/api/state` returns `automations: []` until Task 10. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(server): store automations and their runs`

### Task 6: Run tasks in the queue

**Files:**
- Modify: `server/src/tasks/scheduler.ts`, `server/src/runner/persona.ts`
- Test: `server/test/tasks/scheduler.test.ts`

**Interfaces:**
- Produces: `TaskScheduler.create(b: CreateTaskBody, o?: { automationRunId?: number }): Task`; `TaskScheduler.list(o: { projectId?; agentId?; automated?: boolean })`; `AUTOMATED_RUN_NOTE` (the §5.4 text) and `taskInstructions(row: Pick<TaskRow, 'instructions' | 'automationRunId'>): string` in `persona.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
it('adds the note to a run task prompt but not to its instructions', () => {
  const t = sched.create(body(), { automationRunId: runId });
  expect(engine.calls[0]!.prompt).toBe(buildFirstPrompt('the brief', `do it\n\n${AUTOMATED_RUN_NOTE}`));
  expect(sched.view(t.id)).toMatchObject({ instructions: 'do it', automationRunId: runId });
});
it('keeps the note when a run task falls back to another provider'); // the second engine's prompt contains AUTOMATED_RUN_NOTE
it('does not add it to an ordinary task');
it('snapshot: 60 ended runs do not push out the owner\'s tasks', () => {
  // 50 ended owner tasks, then 60 ended run tasks of one automation
  const ids = sched.snapshotTasks().map((t) => t.id);
  expect(ownerIds.every((id) => ids.includes(id))).toBe(true);
  expect(ids.filter((id) => runTaskIds.includes(id))).toEqual([runTaskIds.at(-1)]);
});
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use `taskInstructions(row)` at the three places that build a first prompt: `create`, `promptFor` and the `buildHandoff` call. The snapshot is every unfinished task, the 50 newest ended tasks with `automated: false`, and `latestTask` of each listed automation.
- [ ] **Step 4: Run the server suite.** Expected: PASS. **Step 5: Commit.** `feat(server): run automation tasks through the queue`

### Task 7: The 15-minute approval limit

**Files:**
- Modify: `server/src/approvals/approvals.ts`
- Test: `server/test/approvals/approvals.test.ts`

**Interfaces:**
- Produces: `APPROVAL_WAIT_MS = 15 * 60_000`; `interface UnattendedRun { asksClosed: boolean; closeAsks(): void }`; `Approvals` deps `unattended?: (taskId: number) => UnattendedRun | null` and `waitMs?: number` (default `APPROVAL_WAIT_MS`; other tests pass a short one).

- [ ] **Step 1: Write the failing tests** with fake timers. `run = { asksClosed: false, closeAsks: () => { run.asksClosed = true; } }`; `unattended: (id) => (id === 1 ? run : null)`.

```ts
it('declines after 15 minutes', async () => {
  const p = approvals.request(1, call, ask, sig);
  vi.advanceTimersByTime(APPROVAL_WAIT_MS - 1);
  expect(approvals.pending()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  await expect(p).resolves.toEqual({ approved: false, note: AWAY_MESSAGE });
  expect(run.asksClosed).toBe(true);
});
it('then declines at once, without ever being pending', async () => {
  run.asksClosed = true;
  await expect(approvals.request(1, call, ask, sig)).resolves.toEqual({ approved: false, note: AWAY_MESSAGE });
  expect(events.some((e) => e.type === 'approval.created')).toBe(false);
  expect(store.approvals.list({ taskId: 1 })).toMatchObject([{ status: 'denied', note: AWAY_MESSAGE, resolvedAt: T }]);
  expect(pendingCalls).toEqual([]);
});
it('an answer in time stands, and the timer is gone'); // approve at 14 min; approved: true; asksClosed false; vi.getTimerCount() is 0
it.each(['abort', 'cancelForTask', 'cancelAllPending'])('%s clears the timer'); // vi.getTimerCount() is 0
it('a store error in the timeout is logged, not thrown'); // the store throws; the request rejects or is denied, and nothing escapes the timer
it('an ordinary task waits without a limit');          // task 2: still pending after 24 h
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The timeout calls `closeAsks()`, then the existing `resolve(id, 'deny', AWAY_MESSAGE)`, inside a try/catch: an exception in a timer would take down the desktop app's main process. An immediate decline writes a task event `Declined while you were away: <summary>`.
- [ ] **Step 4: Run the server suite.** Expected: PASS. **Step 5: Commit.** `feat(server): stop unattended runs waiting on approvals`

### Task 8: Automations

**Files:**
- Create: `server/src/automations/automations.ts`
- Test: `server/test/automations/automations.test.ts`, `server/test/automations/harness.ts` (store, bus, fake engine, runner, scheduler and `nowDate`, as in `scheduler.test.ts`)

**Interfaces:**
- Consumes: Tasks 4–7.
- Produces:

```ts
export const RUNS_KEPT = 200; export const RESULT_MAX_CHARS = 2_000;
export class Automations {
  constructor(d: { store: Store; scheduler: Pick<TaskScheduler, 'create' | 'resume'>; projects: Pick<Projects, 'get'>; events: EventBus;
                   defaultBudgetUsd: () => number; now?: () => Date });
  list(): Automation[];
  create(b: CreateAutomationBody): Automation;
  edit(id: number, b: EditAutomationBody): Automation;
  remove(id: number): void;
  runNow(id: number): AutomationRun;
  runs(id: number, beforeId?: number): AutomationRun[];
  unattended(taskId: number): UnattendedRun | null;
  takeOver(taskId: number): void;
  /** For the clock. Moves the next due time on and starts, skips or turns off; never throws. */
  fireDue(id: number): void;
  /** Creates the task of a run that has none. */
  startTask(run: AutomationRunRow): void;
  announce(): void;
  dispose(): void; // stops listening to the bus
}
```

- [ ] **Step 1: Write the failing tests**
  - **Create and edit:** `nextRunAt` equals `nextRun(schedule, now)`. Turning off sets it null. Turning on or changing the schedule works it out from now, and clears `offReason`. Changing only the name leaves it alone. An unknown or fired agent, or an unknown project, is refused. A missing budget takes the default.
  - **Run now:** works while off, leaves `nextRunAt` alone and gives a `manual` run. 409 for a fired agent, "This automation is still running" and "Project folder not found".
  - **`fireDue`:** the four rows of §5.3. A fired agent records no run and sets `enabled: false`, `offReason: 'agent_fired'`. Three `folder_missing` skips in a row give one run with `skipCount: 3`; a good run then a skip starts a new row. When `scheduler.create` throws, the run is `could_not_start`.
  - **Firing an agent** (a `team.updated` event) turns its automations off at once.
  - **Remove:** 409 while the run is unfinished; afterwards the automation is gone from `list()` and its tasks remain.
  - **Take-over:** `unattended(taskId)` is null after `takeOver`, and always null for the owner's own tasks.
  - **Retention:** the 201st run prunes the first.
  - **Risky steps, end to end:** with `waitMs: 20`, a fake run that tries `npm install left-pad` twice ends `done` with `declined: 2`, and only the first was ever pending.
  - **Events:** one `automation.updated` when a run task's status changes; none when only its current action changes.
  - **Editing during a run (Review Focus 3):** edit the instructions while the run works. The running task keeps the old text; the next run has the new text.
  - **Results** (`declined` counts every denied approval in the run, the owner's own denials included):

```ts
it('shows the last message, declined steps and cost', () => expect(a.runs(id)[0]).toMatchObject({ status: 'done', result: 'All good', declined: 2, costUsd: 0.01 }));
it('has no result when the agent said nothing', () => expect(a.runs(id)[0]!.result).toBeNull()); // Review Focus 4
it('cuts a long result to 2,000 characters', () => expect(a.runs(id)[0]!.result).toHaveLength(2_000));
```

  - **`problem`**, exact copy:

| Case | Text |
|---|---|
| `agent_fired` | Turned off because its agent left the team. Choose another agent, then turn it on. |
| `folder_missing` | The last run was skipped because the project folder wasn't found. |
| `could_not_start` | The last run couldn't start. |
| `still_running`, earlier task `queued` | Runs are being skipped because an earlier one is still waiting to start. |
| `still_running`, earlier task `waiting_for_you` | Runs are being skipped because an earlier one is waiting for you. |
| `still_running`, earlier task `waiting_for_plan` | Runs are being skipped because an earlier one is waiting for your plan to reset. |
| `failed` / `budget_reached` / `interrupted` | The last run failed. / The last run reached its budget. / The last run was interrupted. |

  A `still_running` skip while the earlier task is `working` is not a problem. A later good run gives null.

- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/server test automations`. Expected: FAIL.
- [ ] **Step 3: Implement.** `fireDue` does its checks and writes in one `store.transaction`, then calls `startTask` outside it. Prune after each new run. `runNow` shares the checks and `startTask`; if creating the task fails, it marks the run `could_not_start` and rethrows.
- [ ] **Step 4: Run them.** Expected: PASS. **Step 5: Commit.** `feat(server): add automations and their runs`

### Task 9: The clock, sleep and recovery

**Files:**
- Create: `server/src/automations/clock.ts`
- Test: `server/test/automations/clock.test.ts`

**Interfaces:**
- Consumes: `Automations`, `Store`, `TaskScheduler.resume`, `EventBus`.
- Produces:

```ts
export const CLOCK_MS = 30_000, SLEEP_GAP_MS = 90_000, WAKE_PAUSE_MS = 60_000, WAKE_FAILURE_MS = 5 * 60_000;
export class AutomationClock {
  constructor(d: { automations: Automations; store: Store; scheduler: Pick<TaskScheduler, 'resume'>; events: EventBus; now?: () => Date;
                  tickMs?: number; pauseMs?: number });  // default CLOCK_MS and WAKE_PAUSE_MS; boot tests shorten them
  start(): void;  // sets the interval, and counts as a wake: it pauses, and an early failure resumes once
  stop(): void;
  tick(): void;   // called by the interval; tests call it directly
}
```

- [ ] **Step 1: Write the failing tests.** Move `nowDate`, then call `tick()`.

```ts
it('starts a due automation once');                    // due 09:00; tick 09:00:10 → 1 run; tick 09:00:40 → still 1
it('starts one late run after several missed ones', () => {
  // daily 09:00; the last tick was Monday 10:00; now Thursday 14:00
  clock.tick();                        // notices the gap and pauses
  expect(runs()).toHaveLength(0);
  advance(WAKE_PAUSE_MS); clock.tick();
  expect(runs()).toHaveLength(1);
  expect(runs()[0]).toMatchObject({ trigger: 'schedule', dueAt: tuesday9 });
  expect(automation().nextRunAt).toBe(friday9);
});
it('waits a minute after start');
it('queues behind the owner\'s own task instead of skipping');  // Review Focus 2: status 'queued', skipReason null
it('runs two automations for one agent one after the other');    // Review Focus 5: 'working' and 'queued', then both 'done'
```

  - **After a restart:** an `interrupted` latest run resumes once, after the pause, with `resumed: true`. It doesn't resume a second time, when taken over, when a newer run exists, or when its automation was turned off (Review Focus 3); a `manual` run resumes even if the automation is off.
  - **Order:** when a resume and a due time coincide, the resume comes first and the due run is skipped as `still_running`.
  - **Crash gap:** a run with no task and no `skipReason` gets its task.
  - **After sleep or start:** a run task that ends `failed` 4 minutes after a wake or an app start resumes a minute later; at 6 minutes it doesn't. A failure that arrives before the first tick after a wake also counts.
  - **`resume` throwing** (no budget left) leaves the task as it was and doesn't stop the tick.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `tick`: if `now - lastTick > SLEEP_GAP_MS`, set `wokeAt = now` and `pauseUntil = now + WAKE_PAUSE_MS`; set `lastTick`; return while paused; on the first tick after `start()`'s pause, recover; then planned resumes; then `fireDue` for each due automation. `dueAt` is the stored `nextRunAt`, the first missed time. Listen for `task.updated` with `failed`, and apply the same gap check there.
- [ ] **Step 4: Run them.** Expected: PASS. **Step 5: Commit.** `feat(server): start automations on time, after sleep and after a restart`

### Task 10: Routes and start-up

**Files:**
- Create: `server/src/api/routes/automations.ts`
- Modify: `server/src/app.ts`, `server/src/boot.ts`, `server/src/main.ts`, `server/src/api/server.ts`, `server/src/api/routes/{state,tasks}.ts`, `desktop/src/main.ts`
- Test: `server/test/api/automations.test.ts`, `server/test/boot.test.ts`

**Interfaces:**
- Produces: the routes in §7.1; `AppDeps.automations: Automations`; `StartServerOptions.automationClock?: boolean | { tickMs: number; pauseMs: number }` (default false; the object is for tests).

- [ ] **Step 1: Write the failing tests**
  - Every route's success case: 201 create, 200 list, edit and runs, 201 run, 204 delete. 400 for a bad body, 404 for an unknown or deleted id, 409 from Task 8. `runs?beforeId=` pages by 50.
  - `/api/state` contains the automations. `GET /api/tasks?agentId=1&automated=false` leaves out run tasks.
  - `POST /api/tasks/:id/reply` and `/resume` on a run task take it over. A refused reply (409) doesn't.
  - An `ASK` script run now is `waiting_for_you` with one pending approval, and approving it over the API finishes the run.
  - Boot: with `automationClock: { tickMs: 10, pauseMs: 20 }` an overdue automation gets a run; without the option it has none after 100 ms. `close()` leaves no timer.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `createApp` binds `unattended` late, as it does for the scheduler. In `boot.ts`, the clock starts after `listen` and before `deps.claude.start()`, and stops first in `close()`. `main.ts` passes `automationClock: process.env.AGENT_OFFICE_AUTOMATIONS === '1'`; the desktop app passes `true`.
- [ ] **Step 4: Verify.** `pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): add the automations API`, open the PR and stop for review. Before pushing, ask the owner whether the spec and plan may be published now. If not, move the docs commits to a local branch `local/automations-docs`, take them out of this branch, then push.

---

# Part 3: The screen

Branch `feature/automations-screen` from `develop` after Part 2 is merged.

### Task 11: Client state and History

**Files:**
- Modify: `web/src/state/reduce.ts`, `web/src/api.ts`, `web/src/panels/HistoryTab.tsx`
- Create: `web/src/panels/history.ts`
- Test: `web/test/reduce.test.ts`, `web/test/history.test.ts`

**Interfaces:**
- Produces: `Screen` gains `'automations'`; `api.automations()`, `createAutomation(b)`, `editAutomation(id, b)`, `deleteAutomation(id)`, `runAutomation(id)`, `automationRuns(id, beforeId?)`; `api.tasks` accepts `automated?: boolean`; `ownTasks(fetched: Task[], live: Task[], agentId: number): Task[]`.

- [ ] **Step 1: Write the failing tests**

```ts
it('automation.updated replaces the list and drops ended runs that are no longer the latest', () => {
  // tasks: 1 owner done; 2 run failed; 3 run done; 4 run working. The automation's lastTaskId is 3.
  const next = reduce(s, { type: 'automation.updated', automations: [automation({ lastTaskId: 3 })] });
  expect(next.snapshot!.tasks.map((t) => t.id)).toEqual([1, 3, 4]);
});
it('ownTasks leaves out live run tasks', () => expect(ownTasks([task(1)], [task(2, { automationRunId: 9 }), task(3)], 1).map((t) => t.id)).toEqual([3, 1]));
```

- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/web test reduce history`. Expected: FAIL.
- [ ] **Step 3: Implement.** Move `HistoryTab`'s merge into `ownTasks`. The tab fetches with `automated: false` and ends with a button "See automation runs" that opens the Automations screen.
- [ ] **Step 4: Run them.** Expected: PASS. **Step 5: Commit.** `feat(web): keep automation runs out of agent history`

### Task 12: The Automations screen and form

**Files:**
- Create: `web/src/panels/automations/{AutomationsScreen,AutomationForm}.tsx`, `web/src/panels/automations/view.ts`
- Modify: `web/src/App.tsx`, `web/src/panels/TopBar.tsx`
- Test: `web/test/automations-view.test.ts`, `web/e2e/automations.spec.ts`

**Interfaces:**
- Consumes: Tasks 4, 5 and 11.
- Produces, in `view.ts`:

```ts
interface AutomationDraft { name: string; agentId: number | null; projectId: number | null; instructions: string; schedule: Schedule; budget: string }
emptyDraft(defaultBudgetUsd: number): AutomationDraft;          // daily at 09:00
dailyReportDraft(defaultBudgetUsd: number): AutomationDraft;
draftOf(a: Automation): AutomationDraft;
draftBody(d: AutomationDraft): CreateAutomationBody | null;     // null while incomplete or the budget is out of range
planNote(s: Schedule): string | null;                           // over 1 run a day: "This runs 24 times a day and counts against your plan's limits."
hasProblem(list: Automation[]): boolean;
```

- **Daily report, exact copy.** Name: `Daily project report`. Instructions:

> Review this project folder and write a short report in reports/, named with today's date (for example 2027-01-15.md). Cover what changed recently, what needs attention, and suggested next steps. Don't change any other files.

- **Test ids:** `open-automations`, `automations-dot`, `automation-new`, `automation-report`, `automation-form`, `automation-{name,agent,project,instructions,schedule-kind,every,day,time,budget,next,save}`, `automation-row-<id>`, `automation-toggle-<id>`, `automation-run-<id>`, `automation-edit-<id>`, `automation-delete-<id>`, `automation-delete-confirm-<id>`, `automation-problem-<id>`.

- [ ] **Step 1: Write the failing unit tests** for each `view.ts` function: the report copy, null for a blank name, missing agent, missing project, blank instructions and a budget of 0.05 or 101, a `draftOf` → `draftBody` round trip, and `planNote` for every hour, every 12 hours and daily (null).
- [ ] **Step 2: Write the failing browser test.** Create the daily report from the empty state with an agent and project; the row shows "Every day at 9:00 AM" and a next run. Turn it off: the next run disappears. Edit its name. Delete it with the confirmation.
- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement** to §7.2, following `ProjectsScreen.tsx` for layout and classes. Lists show active agents and projects whose folder exists. Choosing a ChatGPT agent shows "This agent works only inside the project folder and can't go online." Delete confirms in the row, not with `window.confirm`. The next run is `nextRun(schedule, new Date())`, updated as the form changes. The switch is a `button` with `role="switch"` and `aria-checked`.
- [ ] **Step 5: Run both.** Expected: PASS. **Step 6: Commit.** `feat(web): add the Automations screen`

### Task 13: Run history

**Files:**
- Create: `web/src/panels/automations/RunHistory.tsx`
- Modify: `web/src/panels/automations/{AutomationsScreen.tsx,view.ts}`, `web/e2e/automations.spec.ts`
- Test: `web/test/automations-view.test.ts`

**Interfaces:**
- Produces: `runLine(r: AutomationRun): { status: string; late: boolean; notes: string[]; result: string }`; `RunHistory({ automation }: { automation: Automation })`. Test ids `run-row-<id>`, `run-result-<id>`, `runs-more`, `run-details`.

- [ ] **Step 1: Write the failing unit tests**

```ts
expect(runLine(run({ status: 'done', result: null }))).toMatchObject({ status: 'Done', result: 'No message' });   // Review Focus 4
expect(runLine(run({ dueAt: '…09:00:00Z', createdAt: '…09:05:01Z' })).late).toBe(true);                           // 09:05:00 is false
expect(runLine(run({ declined: 1 })).notes).toContain('1 risky step declined');                                   // 2 → 'steps'
expect(runLine(run({ skipReason: 'still_running', skipCount: 3, status: null })).status).toBe('Skipped 3 times: an earlier run was still going');
// folder_missing: 'Skipped: the project folder wasn\'t found'; could_not_start: 'Couldn\'t start'
```

- [ ] **Step 2: Extend the browser test.** With instructions containing `[e2e:quick]`, Run now shows "Done" and "Starting the work."; opening the run shows its activity. With `E2E-FAIL`, the row shows "The last run failed." and `automations-dot` appears; a later good run clears it.
- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement.** Refetch when the automation's `lastRun` changes. "Show more" uses `beforeId`. Run details render the existing `ActivityTab` with the run's `taskId`. A skipped run has no details.
- [ ] **Step 5: Verify.** `pnpm typecheck && pnpm test`, then the whole browser suite. Expected: PASS.
- [ ] **Step 6: Commit** `feat(web): show automation runs and their results`, open the PR with screenshots and stop for review.

---

# Part 4: Running in the background

Branch `feature/automations-background` from `develop` after Part 3 is merged.

### Task 14: Start at login works on an unsigned Mac build

A hand check first, because it decides the copy in Task 16.

- [ ] **Step 1: Ask the owner.** It changes their login items and needs a log-out. If they say no, build Task 16 with its fallback and say in the PR that it is unchecked.
- [ ] **Step 2: Check.** In a throwaway branch, make the packaged unsigned app call `app.setLoginItemSettings({ openAtLogin: true })`, and write `getLoginItemSettings()` to a file in a temporary folder. Install it, open it, log out and in, and read the file.
- [ ] **Step 3: Record** in `docs/superpowers/spikes/2026-12-29-login-item.md`: the macOS version, `openAtLogin`, `status`, whether it opened, and `wasOpenedAtLogin`. Remove the login item and the branch. Commit: `docs: record the login item check`

### Task 15: Tray and keep running

**Files:**
- Create: `desktop/src/background.ts`, `desktop/src/tray.ts`, `desktop/scripts/tray-icons.mjs`, `desktop/build/tray/*.png`
- Modify: `desktop/src/main.ts`, `desktop/scripts/build.mjs` (copy icons to `dist/tray`)
- Test: `desktop/test/background.test.ts`, `desktop/test/packaging.test.ts`

**Interfaces:**
- Produces, in `background.ts` (pure, no Electron import):

```ts
closeAction(o: { keepRunning: boolean; quitting: boolean }): 'hide' | 'close';
startsHidden(o: { platform: NodeJS.Platform; argv: string[]; wasOpenedAtLogin: boolean }): boolean;
needsAttention(o: { pendingApprovals: number; automations: Pick<Automation, 'problem'>[] }): boolean;
shouldStayAwake(tasks: Pick<Task, 'id' | 'status' | 'automationRunId'>[], isUnattended: (taskId: number) => boolean): boolean;
```

- Produces, in `tray.ts`: `createTray(o: { iconDir: string; onOpen(): void; onQuit(): void }): { setAttention(on: boolean): void; notice(text: string): void }`.
- Settings keys in the store: `desktop.keepRunning` (`'1'` unless set to `'0'`), `desktop.trayNoticeShown`.

- [ ] **Step 1: Write the failing tests.** `closeAction`: `hide` only when keeping running and not quitting. `startsHidden`: macOS follows `wasOpenedAtLogin`; Windows follows `--background`. `needsAttention`: true for one pending approval or one problem. `shouldStayAwake`: true for a `working` run task, and for `waiting_for_you` while unattended; false for `queued`, `waiting_for_plan`, a taken-over `waiting_for_you`, and the owner's own `working` task. Packaging: the six icon files exist and `build.mjs` copies them.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Icons:** the script draws a simple building with Node's `zlib`, no dependency. `trayTemplate.png` and `trayAttentionTemplate.png` (16 px and `@2x`) are black on clear for macOS; `tray.png` and `tray-attention.png` are 32 px in colour for Windows. The attention ones add a dot.
  - **Window:** one `showWindow()` creates or reveals it, used by the tray, `activate` and `second-instance`. Hide it on `close` when `closeAction` says so. `before-quit` sets `quitting` before anything else.
  - **Tray menu:** "Open Agent Office" and "Quit". On Windows, the first hide shows the balloon "Agent Office is still running, so your automations can start. Quit it from this icon."
  - **Attention:** recomputed on `approval.*` and `automation.updated`.
- [ ] **Step 4: Verify.** Tests pass. By hand on macOS with a temporary `AGENT_OFFICE_HOME`: close hides, the icon reopens, Cmd+Q and Quit both quit, and the server lock file is gone afterwards.
- [ ] **Step 5: Commit.** `feat(desktop): keep running in the tray`

### Task 16: Start at login, stay awake and settings

**Files:**
- Create: `shared/src/desktop.ts`, `web/src/panels/BackgroundSection.tsx`, `web/src/desktop.ts`
- Modify: `desktop/src/{background,main,preload}.ts`, `web/src/panels/SettingsPanel.tsx`
- Test: `desktop/test/background.test.ts`, `web/test/desktop.test.ts`

**Interfaces:**
- Produces:

```ts
// shared/src/desktop.ts
interface BackgroundView { keepRunning: boolean; openAtLogin: boolean; loginProblem: string | null }
type BackgroundPatch = Partial<Pick<BackgroundView, 'keepRunning' | 'openAtLogin'>>;
// background.ts
loginOptions(platform: NodeJS.Platform, openAtLogin: boolean): { openAtLogin: boolean; args?: string[] };  // Windows: ['--background']
loginProblem(o: { platform: NodeJS.Platform; wanted: boolean; openAtLogin: boolean; status?: string }): string | null;
parseBackgroundPatch(x: unknown): BackgroundPatch | null;   // null for anything but known boolean fields
// preload: agentOfficeDesktop.background = { get(): Promise<BackgroundView>; set(p: BackgroundPatch): Promise<BackgroundView> }
// web/src/desktop.ts
backgroundBridge(w?: unknown): { get; set } | null;          // null in a browser
```

- **Exact copy:**
  - macOS login problem: `Your Mac didn't accept this. Open System Settings → General → Login Items and add Agent Office there.`
  - Windows login problem: `Windows didn't accept this. Check Startup apps in Windows Settings.`
  - Section note: `Automations run only while this computer is on and awake. Closing a laptop's lid usually puts it to sleep, even during a run.`

- [ ] **Step 1: Write the failing tests.** `loginProblem` is null when what was asked for took effect, and for `wanted: false`; it is the copy above when `openAtLogin` is false or, on macOS, `status` is `requires-approval` or `not-found`. `parseBackgroundPatch` rejects unknown keys, non-booleans and null. `backgroundBridge` is null without the preload object.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Two `ipcMain.handle` channels answer only when `isLocalAppUrl(event.senderFrame.url, server.url)`. After `setLoginItemSettings`, read the result back with the same options.
  - Stay awake: one `powerSaveBlocker` id, started and stopped from `shouldStayAwake` over `scheduler.snapshotTasks()` on `task.updated`, and released on quit.
  - `BackgroundSection` shows two switches and the note, and only when the bridge exists.
- [ ] **Step 4: Verify.** `pnpm typecheck && pnpm test`. By hand on macOS: `pmset -g assertions` lists Agent Office during a run and not after it.
- [ ] **Step 5: Commit.** `feat(desktop): start at login and stay awake during runs`

### Task 17: Docs and the real thing

- [ ] **Step 1: Update `README.md`:** a short "Automations" section (what they do, that the computer must be on and awake, what happens to risky steps, `AGENT_OFFICE_AUTOMATIONS=1`), and mark this part done under Stages.
- [ ] **Step 2: Full check.** `pnpm typecheck && pnpm test`, the whole browser suite, and an unsigned macOS build that opens. Commit: `docs: describe automations`
- [ ] **Step 3: Ask the owner for one real run.** In the installed app, set the daily project report to a time two minutes ahead, close the window and wait. Expected: a report file in the project's `reports/` folder, and a "Done" run with its summary.
- [ ] **Step 4: Open the PR and stop for review.** List what was not checked. Windows tray, login and sleep need a hand check on a real Windows machine before release.
