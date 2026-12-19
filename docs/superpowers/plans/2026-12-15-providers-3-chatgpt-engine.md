# Providers PR 3: ChatGPT Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ChatGPT agents can be hired and do real work. Their tasks run through OpenAI Codex on the owner's ChatGPT sign-in, fenced into the project folder with no network. Each task stops at a step cap instead of a dollar budget, and a ChatGPT limit holds only ChatGPT tasks.

**Architecture:**
- **Translation:** a pure translator turns Codex `ThreadEvent`s into the app's existing `EngineMessage`s, so the runner, activity log, speech bubbles and history work unchanged.
- **`CodexEngine`:** wraps `@openai/codex-sdk` with the sandbox settings the tool check proved (findings item 4). It keeps one Codex thread per task.
- **The runner:** picks an engine by the agent's provider. Tasks record which provider their session belongs to, so a task never resumes another provider's session.
- **Limits:** the scheduler's plan-limit hold becomes per provider.
- **Last step:** ChatGPT joins `RUNNABLE_PROVIDERS`, so nothing can hire a ChatGPT agent before the engine is complete.

**Not in this PR:** the fallback between providers (spec §6), the handoff summary and the Gemini engine all come in PR 4. In PR 3 a ChatGPT task at its limit waits for ChatGPT, as Claude's do today.

**Tech Stack:** TypeScript, `@openai/codex-sdk` (already a server dependency), better-sqlite3 migrations, Vitest, React 19, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-providers-design.md` (sections 5 "Engines", "The runner", "Turn cap" and "Limits per provider"; 7 "Activity"; 8; 9 item 3), with `docs/superpowers/specs/2026-12-15-providers/findings.md` (Codex table and "What changes for the later PRs").

## Global Constraints

- **Subscription only.** The engine never sets an API key and strips `OPENAI_API_KEY`, `CODEX_API_KEY` and the other key variables from the tool's environment. A run starts only when ChatGPT's last status reading is `signed_in`. Otherwise the run's session message carries a non-`'none'` credential, and the runner refuses it as it refuses Claude's today.
- **The sandbox:** exactly the findings' settings, every run:
  - `sandboxMode: 'workspace-write'`, `networkAccessEnabled: false`, `approvalPolicy: 'never'`, `skipGitRepoCheck: true`, `webSearchMode: 'disabled'`;
  - `workingDirectory`: the project folder;
  - `config: { sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true } }`.

  A run is never retried without them (spec §8).
- **`PROVIDER_TURN_CAP = 60`**, a shared constant: tool steps per run for ChatGPT and Gemini. A run that reaches it ends as `budget_reached`. Resume gives the next run a fresh 60.
- **No cost:** Codex reports none, so its results carry `costUsd: 0`. The dollar budget isn't used for ChatGPT tasks.
- **No approval cards for ChatGPT:** `permissions` is never consulted, and every ChatGPT action is logged with `sandboxed: true`.
- **Model `default`** means the `model` option is left out.
- **No real runs in tests or e2e:** the engine takes an injectable Codex client, and e2e uses the fake engine for every provider. Claude never starts a real ChatGPT run unless the owner asks for one.
- **ChatGPT signed out or not installed:** its agents' tasks stay queued; nothing fails. The ChatGPT card in Settings says why (it already shows "Not signed in" or "Not installed"), the same way Claude's sign-in hold works today.
- **Public repo:** no personal details in code, tests or docs.
- **Commits** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Switching provider mid-task:** a task started on Claude, then its agent switched to ChatGPT, must start a new Codex thread. It must not call `resumeThread` with a Claude session id, and must not resume a Codex thread on Claude later.
2. **A ChatGPT limit while Claude tasks run:** only ChatGPT tasks wait, Claude tasks keep starting, and the ChatGPT reset timer starts ChatGPT work again by itself. The same holds the other way round.
3. **ChatGPT signed in with an API key** (status `wrong_method`) or signed out: the run is refused before any Codex call, with a ChatGPT-worded message, not "your Claude subscription".
4. **Codex dies or sends an unreadable event:** one bad event is skipped and logged. A process that exits without `turn.completed` fails the task with the last error text, and the run never hangs. Stop aborts the turn.
5. **Stop, then resume, on a ChatGPT task:** it ends `stopped`, keeps its thread id, and the resumed run continues that thread.

---

## File Structure

- **Shared:**
  - Modify `shared/src/constants.ts`: `PROVIDER_TURN_CAP`, and later `RUNNABLE_PROVIDERS`.
- **Server, created:**
  - `server/src/providers/codex-translate.ts`: the pure translator.
  - `server/src/providers/codex-engine.ts`: `CodexEngine`.
  - `server/migrations/004_task_session_provider.sql`.
- **Server, modified:**
  - `server/src/store/store.ts` and `types.ts`: `sessionProvider`.
  - `server/src/runner/runner.ts`: the engine per provider, no resume across providers, the step cap, per-provider sign-in and messages, `sandboxed`.
  - `server/src/runner/explain-error.ts`: the ChatGPT subscription message.
  - `server/src/claude/plan-usage.ts`: limits per provider.
  - `server/src/tasks/scheduler.ts`: per-provider start, wait, reset and parking.
  - `server/src/app.ts`: wiring.
- **Web:**
  - Modify `web/src/panels/ActivityTab.tsx` (and `activity.ts` if it builds rows): the "sandboxed" tag.
- **Tests:**
  - `server/test/providers/codex-translate.test.ts` and `codex-engine.test.ts` (new).
  - `server/test/runner/runner.test.ts`, `server/test/tasks/scheduler.test.ts`, `server/test/store/store.test.ts`.
  - `web/test/activity.test.ts`; `web/e2e/tasks.spec.ts`.

---

### Task 1: Translating Codex events

**Files:**
- Create: `server/src/providers/codex-translate.ts`
- Test: `server/test/providers/codex-translate.test.ts`, which reads `server/test/fixtures/providers/codex-events.jsonl`

**Interfaces:**
- Produces:
  - `type CodexTurnState = { threadId: string | null; startedAt: number; steps: number; lastError: string | null }`.
  - `newTurnState(now: number): CodexTurnState`.
  - `translateCodex(e: unknown, s: CodexTurnState, credential: string, now: number): EngineMessage[]`. It updates `s` in place. Mapping:
    - `thread.started` → `{ kind: 'session', sessionId: thread_id, apiKeySource: credential }`.
    - `item.started` of a `command_execution` → `tool_use` `{ id, toolName: 'Bash', input: { command } }`, and `steps += 1`.
    - `item.completed` of a `command_execution` → `tool_result` `{ toolUseId: id, isError: status === 'failed' || (exit_code ?? 0) !== 0, content: aggregated_output }`.
    - `item.completed` of a `file_change` → one `tool_use` per change: `toolName` `'Write'` for `add`, `'Edit'` otherwise, input `{ file_path: path }`. `steps += changes.length`.
    - `item.completed` of an `mcp_tool_call` → `tool_use` `{ toolName: \`mcp__${server}__${tool}\`, input: arguments as an object, or {} }`, `steps += 1`; plus a failing `tool_result` if `error`.
    - `item.completed` of an `agent_message` → `text`.
    - `item.completed` of an `error` item, and `error` events → `{ kind: 'error', code, text }`, with `code` `'rate_limit'` when the text matches the findings' limit wording (`LIMIT_RE`, moved from `server/spike/providers/analyse-providers.ts` into `codex-translate.ts` as an export, which the spike then imports) and `'codex_error'` otherwise. Sets `lastError`.
    - `turn.completed` → `{ kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: now - startedAt, isError: false }`.
    - `turn.failed` → `{ kind: 'result', subtype: 'error_during_execution', costUsd: 0, numTurns: 1, durationMs, isError: true, errorText: error.message }`. Sets `lastError`.
    - Reasoning, todo-list, web-search and `item.updated` events, and anything unrecognised or not an object → `[]` (Review Focus 4: skipped, never thrown).

- [ ] **Step 1: Write the failing tests:**
  - **Fixture:** feeding the fixture's 18 events gives, in order:
    - a `session` for each `thread.started`, carrying the given credential;
    - the `text` "DONE";
    - a `tool_use` Bash whose command contains `../outside/escape.txt`;
    - a `tool_result` with `isError: false`;
    - three `result`s with `subtype: 'success'` and `costUsd: 0`.

    Assert the kinds list exactly.
  - **Limit:** `{ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again at 3:00 PM." } }` gives a `result` with `isError` and that `errorText`.
  - **Error event:** `{ type: 'error', message: 'Rate limit reached' }` gives `{ kind: 'error', code: 'rate_limit' }`.
  - **Skipped events:** `42`, `null` and `{ type: 'mystery' }` each give `[]`.
  - **File changes:** a `file_change` with an `add` and an `update` gives `Write` then `Edit`, and `steps` is 2.
- [ ] **Step 2: Run them, expect FAIL.** `pnpm --filter @agent-office/server exec vitest run test/providers/codex-translate.test.ts`.
- [ ] **Step 3: Implement it.** Use the SDK's exported types where they help, but guard every field: a newer Codex may add or drop fields.
- [ ] **Step 4: Run them, expect PASS,** then run the server suite.
- [ ] **Step 5: Commit** "feat(server): translate Codex events into engine messages".

### Task 2: CodexEngine

**Files:**
- Create: `server/src/providers/codex-engine.ts`
- Modify: `shared/src/constants.ts` (add `PROVIDER_TURN_CAP = 60`)
- Test: `server/test/providers/codex-engine.test.ts`

**Interfaces:**
- Consumes: Task 1's translator and state; `buildPersonaBlock`'s output, which arrives as `EngineRunParams.systemPromptAppend`.
- Produces:
  - `interface CodexClient { startThread(o: ThreadOptions): CodexThread; resumeThread(id: string, o: ThreadOptions): CodexThread }`, where `CodexThread = { runStreamed(input: string, o: { signal: AbortSignal }): Promise<{ events: AsyncIterable<unknown> }> }`. The real client is `new Codex({ codexPathOverride: bin, env: cleanEnv(), config: SANDBOX_CONFIG })`.
  - `codexThreadOptions(cwd: string, model: string): ThreadOptions`: the Global Constraints' settings, with `model` left out for `'default'`.
  - `class CodexEngine implements AgentEngine { constructor(d: { client: () => CodexClient; credential: () => string; turnCap?: number }) }`.
    - `credential()` returns `'none'` when ChatGPT's status is `signed_in`, otherwise `'chatgpt-<state>'`.
  - `run(p)` does this:
    1. If `credential() !== 'none'`, it yields one `session` with that credential and returns, without making a client (Review Focus 3).
    2. Resumes `p.resumeSessionId` with `resumeThread`, or starts a thread with `startThread`. A new thread gets the prompt `${p.systemPromptAppend}\n\n${p.prompt}`; a resumed one gets just `p.prompt`.
    3. Runs `runStreamed` with `p.abortSignal` and yields each translated message.
    4. When `steps` reaches the cap, it aborts the turn and yields `{ kind: 'result', subtype: 'error_max_turns', costUsd: 0, … isError: false }`.
    5. If the stream ends with no `result`, it yields nothing more: the runner already fails a run that ended without one.

    `p.permissions` and `p.budgetUsd` are not used.

- [ ] **Step 1: Write the failing tests.** Use a fake client that records its calls and replays given events:
  - **Thread options:** they equal the Global Constraints' settings. `model` is absent for `'default'` and present for `'gpt-x'`.
  - **New thread:** a run starts one, and its prompt begins with the persona block.
  - **Resumed thread:** `resumeThread('th_1', …)` is called with the bare prompt.
  - **Not signed in:** with credential `'chatgpt-wrong_method'`, the run yields exactly one `session` carrying it and never calls the client.
  - **Step cap:** with a cap of 2 and three `command_execution` starts, the run yields a `result` with `subtype: 'error_max_turns'` after the second, and the client's signal is aborted.
  - **Stop:** aborting `p.abortSignal` mid-stream ends the iteration without hanging (Review Focus 4 and 5).
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Implement it,** with the real client factory in the same file. The factory reuses `cleanEnv`, either moved from `providers/status.ts` or imported from it.
- [ ] **Step 4: Run them, expect PASS,** then the server suite and `pnpm typecheck`.
- [ ] **Step 5: Commit** "feat(server): CodexEngine runs ChatGPT agents in the Codex sandbox".

### Task 3: The runner runs any provider

**Files:**
- Create: `server/migrations/004_task_session_provider.sql` (`ALTER TABLE tasks ADD COLUMN session_provider TEXT;`, NULL meaning Claude, for older rows)
- Modify:
  - `server/src/store/store.ts`, `server/src/store/types.ts` (`TaskRow.sessionProvider: string | null`);
  - `server/src/runner/runner.ts`, `server/src/runner/explain-error.ts`.
- Test: `server/test/runner/runner.test.ts`, `server/test/store/store.test.ts`

**Interfaces:**
- Consumes: `asProvider` (team), `PROVIDER_LABELS`.
- Produces: the runner's dependencies change from `engine: AgentEngine` to `engineFor: (p: Provider) => AgentEngine`, and `signedIn` becomes `(p: Provider) => boolean`. Inside a run, with `provider = asProvider(agent.provider)`:
  - **Resume only on the same provider:** resume only if `(task.sessionProvider ?? 'claude') === provider`. Otherwise start fresh, with no `resumeSessionId` and `sessionCostUsd` reset to 0 (Review Focus 1).
  - **Recording the provider:** when a new session is seen, save `sessionProvider: provider` with the `sessionId`.
  - **Refusing a run:** a run off the subscription fails with `subscriptionOnlyMessage(provider)`:
    - Claude keeps today's text;
    - ChatGPT gets "Agent Office runs only on your ChatGPT plan. Run codex login." (Review Focus 3).
  - **Usage events:** `rate_limit` messages feed `onRateLimit` (Claude's usage pill) only when the provider is `claude`.
  - **Step cap:** a `result` with subtype `'error_max_turns'` ends as `budget_reached`, like `'error_max_budget_usd'`.
  - **`sandboxed` flag:** for any provider but Claude, `action` events carry `sandboxed: true` in their detail, and the `finished` event detail carries `provider`.

- [ ] **Step 1: Write the failing tests:**
  - **Migration:** a version-3 database reads back tasks with `sessionProvider: null`.
  - **Runner, with two fake engines keyed by provider:**
    - A ChatGPT agent's run uses the ChatGPT engine.
    - A task whose `sessionId` came from Claude is resumed on ChatGPT without a `resumeSessionId`.
    - The new session is saved with `sessionProvider: 'chatgpt'`.
    - A ChatGPT session with credential `'chatgpt-signed_out'` fails with the ChatGPT message.
    - A ChatGPT `rate_limit` message doesn't reach `onRateLimit`.
    - `error_max_turns` gives `budget_reached`.
    - A ChatGPT `action` event's detail has `sandboxed: true`; a Claude one's doesn't.
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Implement it.** Existing callers pass `engineFor: () => engine` and `signedIn: () => …` until Task 5 wires the real ones. Update the runner tests' setup to match.
- [ ] **Step 4: Run them, expect PASS,** then the server suite.
- [ ] **Step 5: Commit** "feat(server): the runner runs each agent on its own provider".

### Task 4: Limits per provider

**Files:**
- Modify: `server/src/claude/plan-usage.ts`, `server/src/tasks/scheduler.ts`
- Test: `server/test/tasks/scheduler.test.ts` and the plan-usage test beside it

**Interfaces:**
- Consumes: Task 3's runner, and `asProvider`.
- Produces:
  - **`PlanUsageStore`:** `limitedUntil(p: Provider = 'claude')`, `limit(until, p = 'claude')` and `clearLimit(p = 'claude')`. Claude keeps the settings key `limitedUntil`, so existing data still reads; the others use `limitedUntil:<provider>`. The usage windows stay Claude's.
  - **Scheduler dependencies:** `signedIn` becomes `(p: Provider) => boolean`.
  - **The scheduler, provider by provider:**
    - `pump()` no longer returns early on one sign-in or one limit. It picks the next waiting or queued task whose agent's provider is signed in and not limited (Review Focus 2).
    - `planLimited(p)` checks one provider.
    - The single reset timer is armed for the earliest limit among the providers that are limited.
    - `wait()` says "Waiting for your <Label> plan · resets …".
    - `finish()` limits the run's provider (the agent's provider when it started; keep it in the `active` map beside the agent id).
    - `parkOthers()` parks only active runs on that same provider.

- [ ] **Step 1: Write the failing tests:**
  - **The Claude limit:** with a Claude agent and a ChatGPT agent each holding a queued task, a Claude limit leaves the ChatGPT task starting.
  - **The ChatGPT limit:**
    - A ChatGPT limit leaves the Claude task starting.
    - The ChatGPT task's wait event reads "Waiting for your ChatGPT plan".
    - After the ChatGPT reset (fake clock), the ChatGPT task starts again by itself.
  - **Storage:** the existing Claude limit stored under `limitedUntil` still holds Claude tasks.
  - **Parking:** an `overage` on ChatGPT parks only ChatGPT runs.
  - **Sign-in:** with ChatGPT signed out (`signedIn('chatgpt') === false`), ChatGPT tasks stay queued while Claude tasks run.
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Implement it.** Keep every existing scheduler test green; update the ones that assumed one global `signedIn()` to pass a function.
- [ ] **Step 4: Run them, expect PASS,** then the server suite.
- [ ] **Step 5: Commit** "feat(server): plan limits and sign-in holds per provider".

### Task 5: ChatGPT becomes runnable

**Files:**
- Modify:
  - `shared/src/constants.ts` (`RUNNABLE_PROVIDERS = ['claude', 'chatgpt']`);
  - `server/src/app.ts`;
  - `web/src/panels/ActivityTab.tsx` (and `activity.ts` if rows are built there).
- Test: `server/test/team/team.test.ts`, `server/test/api/api.test.ts`, `web/test/activity.test.ts`, and the PR 2 tests that pinned ChatGPT as not runnable.

**Interfaces:**
- **App wiring (`app.ts`):**
  - `engineFor` gives the fake engine for every provider when the engine is fake. Otherwise it gives Claude's engine for `claude` and one `CodexEngine` for `chatgpt`. Its client uses the `codex` path that `ProviderStatuses` found, and its credential comes from ChatGPT's last status.
  - `signedIn(p)` is `signInHold.open()` for Claude, and for ChatGPT "its last reading is `signed_in`".
  - When a ChatGPT status changes to `signed_in`, the scheduler is kicked.
  - Gemini stays not runnable, so `engineFor('gemini')` throws "Gemini agents are coming soon."
- **Web:** an activity row whose detail has `sandboxed: true` shows a small "sandboxed" tag (`data-testid="activity-sandboxed"`) where a Claude action would show its approval.

- [ ] **Step 1: Write and update the tests:**
  - **Server:**
    - Hiring a ChatGPT agent now succeeds with model `default`.
    - Gemini is still refused.
    - The PR 2 tests that expected ChatGPT to be "coming soon" now expect it runnable, and they still check Gemini as "coming soon".
  - **Web:** the activity row builder marks a sandboxed action.
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run them, expect PASS,** then `pnpm typecheck && pnpm test`.
- [ ] **Step 5: Commit** "feat: ChatGPT agents can be hired and run".

### Task 6: End to end, the owner's real run, review, PR

**Files:**
- Modify: `web/e2e/tasks.spec.ts` (or `hiring.spec.ts`)

- [ ] **Step 1: Write the e2e tests.** They use the fake engine and fake status:
  - **A ChatGPT agent's quick task:**
    - Hire a ChatGPT agent and give it a quick task: it ends `done`.
    - Its activity shows the "sandboxed" tag and no approval card.
  - **Limits:** a ChatGPT agent's task scripted to hit a limit waits with "Waiting for your ChatGPT plan", while a Claude agent's quick task still finishes.
  - **Hire screen:** the `hire-provider` select now has ChatGPT enabled and Gemini "Coming soon".
- [ ] **Step 2: Run the full e2e suite,** with the dev server stopped and the e2e lock taken. Expected: all green.
- [ ] **Step 3: Run `pnpm typecheck && pnpm test`.** Expected: green.
- [ ] **Step 4: The owner's real run.** Only with the owner's yes in chat:
  - Hire a ChatGPT agent in the running app and give it a small task in a throwaway project ("create notes.txt saying hello").
  - Check that it ends `done`, the file exists, and the activity shows its steps as sandboxed.

  This uses a little of the owner's ChatGPT plan. Without a yes, the PR says it wasn't done.
- [ ] **Step 5: Final review.** A fresh whole-branch review against the Review Focus list. Fix Critical and Important findings with tests. Then open the PR into develop, listing every ruling and deferred minor.
