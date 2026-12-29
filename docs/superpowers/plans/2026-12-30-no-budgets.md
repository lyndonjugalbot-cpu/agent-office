# Removing Budgets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace every dollar budget with one automatic 60-step limit per run, and remove budgets and dollar amounts from every screen.

**Architecture:**
- **The limit:** the runner passes `stepLimit` to both engines. Claude enforces it through the SDK's `maxTurns`, ChatGPT through its existing step counter.
- **The status:** a run that ends on `error_max_turns` is `limit_reached`, the renamed `budget_reached`, and continues as a fresh run.
- **What's removed:** budget fields leave the shared shapes, the CEO's plan format, settings and the web app.
- **The data:** migration 009 renames stored statuses. The old budget columns stay, and new rows write 0 into them.

**Tech Stack:** TypeScript, zod 3, Fastify 5, better-sqlite3, Claude Agent SDK, Codex SDK, React 19, Vitest, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-30-no-budgets-design.md](../specs/2026-12-30-no-budgets-design.md)

## Global Constraints

- **The limit:** `RUN_STEP_LIMIT = 60` in `shared/src/constants.ts`. It isn't a setting.
- **The status:** `limit_reached` replaces `budget_reached` in the same position in `TASK_STATUSES` and in `RESUMABLE_STATUSES`. Its label is "Reached its step limit".
- **Exact wording:**
  - Automation problem: "The last run reached its step limit."
  - Task header, for every provider: "Up to 60 steps per run".
  - End of a run in the activity: "Done · N steps", or "Done · 1 step".
- **No dollars:** after Task 8, no text on any web screen contains "$" or "USD".
- **Budget columns stay:** `tasks.budget_usd` and `automation_steps.budget_usd` keep existing because they're NOT NULL. Every new row writes 0, and nothing reads them. The row types keep `budgetUsd`, with a comment saying so.
- **Cost records stay:** `costUsd` and `sessionCostUsd` are still recorded and still returned in API views. No screen shows them.
- **Old requests:** a request that still sends a budget is accepted and the budget dropped, because non-strict zod objects strip unknown keys. `SettingsPutBody` stays strict, so it refuses `defaultBudgetUsd`.
- **Owner-run checks** (`server/spike/*`, `server/test/smoke/*`): update and type-check them. Never run `pnpm spike*`, `pnpm test:smoke`, `pnpm claude-login` or `pnpm claude-logout`.
- **Git:**
  - Work on the branch `feature/no-budgets`.
  - Every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Push and open the pull request only in Task 10, and merge only after the owner approves in chat.
- **Typecheck:**
  - `shared` stays clean from Task 1.
  - `server` is red from Task 1 to Task 6, and `web` from Task 1 to Task 8, because they import names Task 1 removes. Each task's own test command is its gate.
  - Task 6 ends with `pnpm --filter @agent-office/server typecheck` clean, and Task 8 with `pnpm typecheck` clean.
- **Browser tests:** run `mkdir .superpowers/e2e.lock` first and `rmdir .superpowers/e2e.lock` after. Run them with `cd web && npx playwright test -c playwright.chrome.config.ts --timeout=20000`.
- **Leave the 3D draw budget alone:** "budget" in `web/test/look.test.ts`, `tower.test.ts`, `office-look-assets.test.ts` and `web/e2e/office.spec.ts` is the 3D draw-call budget, not money.

## Review Focus

1. **A task saved by 0.3.0 as `budget_reached`, with its budget spent:** after migration 009 it's `limit_reached`, and Continue and reply requeue it without a ConflictError. Covered in Task 2 and Task 4.
2. **A CEO answer that still includes `"budgetUsd"`,** including values the old parser refused (0, 1000, "lots"): it's read as a plan, and the value never reaches the stored plan. Covered in Task 5.
3. **A job step or pipeline step that ends on `error_max_turns`:** the job shows `stopped`, the next step doesn't start, and the next job in the project can start. Covered in Task 5 (job) and Task 6 (pipeline).
4. **A run on the fallback provider:** it gets the same `stepLimit`, and `error_max_turns` is `limit_reached` on both providers. Covered in Task 3.
5. **An automation saved by 0.3.0 with step budgets:** its view has no budget, Run now creates a task with a stored budget of 0, and the new form edits and saves it. Covered in Task 6 and Task 8.

---

### Task 1: Shared constants and shapes

**Files:**
- Modify: `shared/src/constants.ts`, `shared/src/schemas.ts`
- Test: `shared/test/schemas.test.ts`, `shared/test/providers.test.ts`

**Interfaces:**
- Produces:
  - `RUN_STEP_LIMIT = 60`, with the comment "Steps in one run for every agent, the CEO included: Claude's SDK turns, ChatGPT's tool steps (no-budgets spec §3)."
  - `TASK_STATUSES` with `'limit_reached'` where `'budget_reached'` was.
  - `RESUMABLE_STATUSES = ['failed', 'stopped', 'limit_reached', 'interrupted']`.
- Removes:
  - The constants `PROVIDER_TURN_CAP`, `DEFAULT_BUDGET_USD`, `BUDGET_MIN_USD`, `BUDGET_MAX_USD` and `CEO_PLAN_BUDGET_USD`, and the `money` schema helper.
  - `Task.budgetUsd` (the view keeps `costUsd`) and `SettingsView.defaultBudgetUsd`.
  - `budgetUsd` from `JobStep`, `AutomationStep` and `CreateTaskBody` (and so from `AutomationStepBody`).
  - `extraBudgetUsd` from `ResumeBody`, which becomes `z.object({})`, and `defaultBudgetUsd` from `SettingsPutBody`, which stays `.strict()`.

- [ ] **Step 1: Write the failing tests.** In `shared/test/schemas.test.ts`:

```ts
describe('no budgets', () => {
  it('a task body that still sends a budget is accepted and the budget dropped', () =>
    expect(CreateTaskBody.parse({ agentId: 1, projectId: 2, instructions: 'x', budgetUsd: 5 })).toEqual({ agentId: 1, projectId: 2, instructions: 'x' }));
  it('job and automation steps drop a budget', () => {
    expect(JobStep.parse({ agentId: 1, instructions: 'x', budgetUsd: 1000 })).toEqual({ agentId: 1, instructions: 'x', checkAfter: false });
    expect(AutomationStepBody.parse({ agentId: 1, projectId: 2, instructions: 'x', budgetUsd: 5 })).not.toHaveProperty('budgetUsd');
  });
  it('resume takes no extra budget', () => expect(ResumeBody.parse({ extraBudgetUsd: 3 })).toEqual({}));
  it('settings refuse a default budget', () => expect(SettingsPutBody.safeParse({ defaultBudgetUsd: 5 }).success).toBe(false));
  it('one step limit and the renamed status', () => {
    expect(RUN_STEP_LIMIT).toBe(60);
    expect(TASK_STATUSES).toContain('limit_reached');
    expect((TASK_STATUSES as readonly string[]).includes('budget_reached')).toBe(false);
    expect(RESUMABLE_STATUSES).toEqual(['failed', 'stopped', 'limit_reached', 'interrupted']);
  });
});
```

Also:
- Rename "needs instructions, and a budget in the allowed range" to "needs instructions", and drop its budget cases.
- Rename "take 1 to 6 steps with budgets in range" to "take 1 to 6 steps", and drop its budget cases.
- In `shared/test/providers.test.ts`, use `RUN_STEP_LIMIT` where it uses `PROVIDER_TURN_CAP`.

- [ ] **Step 2: Run** `pnpm --filter @agent-office/shared test`. Expected: FAIL, because `RUN_STEP_LIMIT` isn't exported and the budgets are kept.
- [ ] **Step 3: Implement** the Interfaces above in `constants.ts` and `schemas.ts`. Fix the doc comment on `JobStep`, which says "its budget".
- [ ] **Step 4: Run** `pnpm --filter @agent-office/shared test && pnpm --filter @agent-office/shared typecheck`. Expected: PASS and clean.
- [ ] **Step 5: Commit** `feat(shared): one step limit, no budgets`.

### Task 2: Migration 009 and the store

**Files:**
- Create: `server/migrations/009_no_budgets.sql`
- Modify: `server/src/store/types.ts` (comments only)
- Test: `server/test/store/store.test.ts`. Change `automations-store.test.ts` and `jobs-store.test.ts` only where they build a removed shape.

**Interfaces:**
- Produces: database version 9.
- `TaskRow.budgetUsd` and `AutomationStepRow.budgetUsd` stay, with the comment `/** Unused since migration 009 and always 0: the column is NOT NULL (no-budgets spec §7). */`.

- [ ] **Step 1: Write the failing test** `009 renames budget_reached to limit_reached and drops the default budget setting`:
  - Build a version-8 database from migrations 001–008, in the style of the "I1: 002 adds…" test.
  - Insert an agent, a project, a `budget_reached` task and a `done` task, and the settings `defaultBudgetUsd = 5` and `concurrency = 2`. Set `user_version = 8`, then call `openStore(file)`.
  - Assert the task statuses ordered by id are `['limit_reached', 'done']`, the setting keys are `['concurrency']`, and `user_version` is 9.
- Change the fresh-database test's `toBe(8)` to `toBe(9)`.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/store`. Expected: FAIL, version 8.
- [ ] **Step 3: Create the migration:**

```sql
-- No budgets (no-budgets spec §7): the status is renamed and the default-budget setting goes. The budget columns stay, written as 0.
UPDATE tasks SET status = 'limit_reached' WHERE status = 'budget_reached';
DELETE FROM settings WHERE key = 'defaultBudgetUsd';
```

- [ ] **Step 4: Run** the store tests again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): migration 009 renames the status and drops the default budget`.

### Task 3: Engines and the runner

**Files:**
- Modify: `server/src/runner/engine.ts`, `server/src/runner/claude-engine.ts`, `server/src/runner/runner.ts`, `server/src/providers/codex-engine.ts`
- Test: `server/test/runner/claude-engine.test.ts`, `server/test/runner/runner.test.ts`, `server/test/providers/codex-engine.test.ts`. Change `fake-engine.test.ts` and `gate/handlers.test.ts` only where they build run params.

**Interfaces:**
- Consumes: `RUN_STEP_LIMIT` (Task 1).
- Produces:
  - `EngineRunParams.stepLimit: number`, which replaces `budgetUsd`.
  - `RunOutcome.status: 'done' | 'failed' | 'stopped' | 'limit_reached' | 'waiting_for_plan'`.
  - The `CodexEngine` constructor without `turnCap`.
- Removes: `hasBudgetLeft` and `MIN_BUDGET_LEFT_USD`.

- [ ] **Step 1: Write the failing tests.**
  - `claude-engine.test.ts`: "passes budget, model, cwd and resume" becomes "passes the step limit, model, cwd and resume". With `stepLimit: 60` in the params, assert `options.maxTurns === 60` and `expect(options).not.toHaveProperty('maxBudgetUsd')`.
  - `codex-engine.test.ts`: in "stops at the step cap with a max-turns result", pass `stepLimit: 2` in the run params instead of the constructor's `turnCap`. The expectations stay the same.
  - `runner.test.ts`:
    - "passes cwd, model, remaining budget, resume and persona" becomes "…the step limit…": assert `call.stepLimit === RUN_STEP_LIMIT` and `expect(call).not.toHaveProperty('budgetUsd')`.
    - Replace "budget subtype maps to budget_reached" and "I2: the budget subtype is budget_reached even when flagged is_error" with two tests:
      - "a Claude run that reaches its step limit is limit_reached": the fake result is `{ subtype: 'error_max_turns', costUsd: 0.2 }`, giving outcome `limit_reached` with costUsd 0.2.
      - "…even when flagged is_error".
    - Replace "I1: no budget left returns budget_reached without calling the engine" and "M1: a remainder under $0.01…" with "a task whose old budget is spent still runs": a task row with `budgetUsd: 0.5, costUsd: 0.9` calls the engine and ends `done`.
    - Rename "the step cap ends as budget_reached" to "a ChatGPT run at its step limit is limit_reached".
    - Delete "a ChatGPT task runs even when the dollar budget is spent: its cap is steps"; the test above covers it.
    - Add Review Focus 4, "a fallback run gets the same step limit, and its max-turns ending is limit_reached". Run it for a Claude agent's task with `runProvider: 'chatgpt'`, and for a ChatGPT agent's task with `runProvider: 'claude'`.
    - Add "the CEO's planning run gets the same step limit": a CEO task's call has `readOnly: true` and `stepLimit === RUN_STEP_LIMIT`.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/runner test/providers`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The runner passes `stepLimit: RUN_STEP_LIMIT` and drops the `remaining` pre-check.
  - `subtype === 'error_max_turns'` gives `limit_reached` on any provider. Remove the `error_max_budget_usd` mapping: with no `maxBudgetUsd` that ending can't happen, so it falls through to a failure.
  - The Claude engine sets `maxTurns: p.stepLimit` and no `maxBudgetUsd`.
  - The Codex engine uses `const cap = p.stepLimit`, and its comment stops mentioning `budgetUsd`.
  - Update the comments that cite PROVIDER_TURN_CAP and "spec §5" caps so they cite `RUN_STEP_LIMIT` and the no-budgets spec.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): every run stops at the step limit`.

### Task 4: Scheduler, settings, routes and wiring

**Files:**
- Modify: `server/src/tasks/scheduler.ts`, `server/src/config/settings.ts`, `server/src/app.ts` (settings and scheduler wiring), `server/src/api/routes/tasks.ts`
- Test: `server/test/tasks/scheduler.test.ts`, `server/test/api/api.test.ts`. Change `approvals.test.ts` and `team/team.test.ts` only where they build settings with a budget.

**Interfaces:**
- Produces:
  - `TaskScheduler.resume(taskId: number): Task`.
  - The scheduler's `settings()` dependency without `defaultBudgetUsd`.
  - `Settings` without `defaultBudgetUsd()`, and the settings view without it.
  - `create()` writes `budgetUsd: 0`.
- Removes: `NO_BUDGET_MESSAGE` and every `hasBudgetLeft` check in `reply` and `resume`.

- [ ] **Step 1: Write the failing tests.**
  - `scheduler.test.ts`:
    - "create uses the default budget unless one is given" becomes "create stores budget 0, whatever it was sent": create with `{ ...body, budgetUsd: 7 } as CreateTaskBody`, then the row's `budgetUsd` is 0 and the view has no `budgetUsd`.
    - "continue with extra budget resumes the session" becomes "continue resumes the session with nothing added": a `limit_reached` task with a session, after `resume(id)`, is queued with `RESUME_PROMPT`.
    - "resume with no budget left -> ConflictError" becomes Review Focus 1, "a task left at its old budget limit, with the budget spent, continues and takes a reply". Insert `limit_reached` rows with `budgetUsd: 1, costUsd: 3`; then `resume` succeeds on one and `reply` on another.
    - Delete "M1: reply with no budget left…" and "M1: a remainder under $0.01 counts as no budget for reply and resume".
    - Rename "a ChatGPT task at its step cap resumes with no extra budget, even with its dollar figure spent" to "a ChatGPT task at its step limit resumes".
  - `api.test.ts`:
    - "tasks: stop, reply, resume with extra budget" becomes "tasks: stop, reply, resume". Resume posted with `{ extraBudgetUsd: 2 }` still answers 200.
    - "D6: raising concurrency kicks the queue; a new default budget applies to new tasks" becomes "D6: raising concurrency kicks the queue".
    - Add "settings have no default budget, and a PUT with one is refused": `GET /api/settings` has no `defaultBudgetUsd`, and a PUT with `{ defaultBudgetUsd: 5 }` answers 400.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/tasks test/api test/config test/approvals test/team`. Expected: FAIL.
- [ ] **Step 3: Implement** the Interfaces. `routes/tasks.ts` calls `d.scheduler.resume(idParam(req.params))`, still parsing `ResumeBody` so a bad body is refused as before. `settings.ts` drops `defaultBudgetUsd` from the view, the PUT and the `onLimitsChanged` condition.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): continue and reply without budgets; settings lose the default budget`.

### Task 5: The CEO and jobs

**Files:**
- Modify: `server/src/ceo/plan.ts`, `server/src/jobs/jobs.ts`, `server/src/app.ts` (the Jobs dependencies)
- Test: `server/test/ceo/plan.test.ts`, `server/test/jobs/harness.ts`, `server/test/jobs/jobs-planning.test.ts`, `server/test/jobs/jobs-running.test.ts`, `server/test/api/jobs.test.ts`

**Interfaces:**
- Produces:
  - `buildCeoBriefing(team: TeamLine[]): string`. It has no budget line, and its format example is `{ "agent": 4, "instructions": "What this agent does and hands on.", "checkAfter": false }`.
  - `parsePlan` ignores `budgetUsd`, whatever its type.
  - The Jobs dependencies without `defaultBudgetUsd`, and `RELEASES = ['failed', 'stopped', 'limit_reached']`.
  - Steps are stored as `{ agentId, instructions, checkAfter }`, and the job view picks exactly those fields plus its run fields.
- Removes: `topUp`, and the planning task's budget.
- Consumes: `create()` without a budget (Task 4).

- [ ] **Step 1: Write the failing tests.**
  - `plan.test.ts`: replace the budget tests with:
    - "the briefing never mentions a budget": `expect(buildCeoBriefing(team)).not.toMatch(/budget|\$/i)`.
    - Review Focus 2, "a plan that still carries budgetUsd is read, whatever the value": for each of `0`, `1000`, `'lots'` and `5`, `parsePlan` gives kind `plan`, and `steps[0]` equals `{ agentId, instructions, checkAfter: false }`.
  - `jobs-planning.test.ts`:
    - Replace "gives the CEO a fresh dollar for each answer the owner sends" and "still asks the CEO by itself to fix an unreadable answer when the first dollar is nearly spent" with "the automatic fix of an unreadable answer needs no budget". A planning task with `costUsd: 5` and an unreadable answer is still requeued once by itself.
    - Add "a planning run that reaches its step limit shows the job as stopped, and Resume plans again". When the planning task ends `limit_reached`, the job status is `stopped`; after `scheduler.resume(planningTaskId)` it's back to `planning`.
  - `jobs-running.test.ts`:
    - Review Focus 3, "a step that reaches its step limit stops the job, and the next job in the project can start". When step 1's run ends with `error_max_turns`, the job status is `stopped`, step 2 has no task, and a new job in the same project can be created and starts planning.
    - "a job approved by 0.3.0 with step budgets runs, and its view has none": write `stepsJson` with `budgetUsd: 5` straight into the store, then the next step's task is created and `view().steps[0]` has no `budgetUsd`.
  - `api/jobs.test.ts`: an approve body whose steps include `budgetUsd` answers 200, and the job's steps have none.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/ceo test/jobs test/api/jobs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the Interfaces.
  - Delete `RANGE`, `money()` and the budget imports from `plan.ts` once nothing uses them.
  - Map steps explicitly wherever `stepsJson` is read, so a stored `budgetUsd` never reaches a view or the scheduler.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): the CEO plans without budgets`.

### Task 6: Automations and owner-run checks, then the whole server

**Files:**
- Modify: `server/src/automations/automations.ts`, `server/src/app.ts`, `server/spike/local-api.ts`, `server/spike/options.ts`, `server/test/smoke/smoke.test.ts`
- Test: `server/test/automations/automations.test.ts`, `pipelines.test.ts`, `clock.test.ts`, `harness.ts`, `server/test/api/automations.test.ts`, `server/test/store/automations-store.test.ts`, `server/test/spike/options.test.ts`, `server/test/spike/analyse.test.ts`

**Interfaces:**
- Produces:
  - The Automations dependencies without `defaultBudgetUsd`.
  - Steps are saved with `budgetUsd: 0`, and views return `AutomationStep` with no budget.
  - The problem text for `limit_reached` is "The last run reached its step limit."
- The owner-run checks:
  - `local-api.ts` runs the engine with `stepLimit: 10`, in place of `MAX_BUDGET_USD`.
  - `spike/options.ts` passes `maxTurns` in place of `maxBudgetUsd`, exported as `MAX_TURNS = 20`; "extra cannot override" still covers it.
  - Each keeps its sign-in and extra-usage stop rules.

- [ ] **Step 1: Write the failing tests.**
  - `automations.test.ts`:
    - "works out the next run, fills in the default budget and announces it" becomes "works out the next run and announces it".
    - "keeps a given budget, and one created off has no next run" becomes "one created off has no next run, and a budget sent with a step is dropped": the view's step has no `budgetUsd`, and the stored step row's `budgetUsd` is 0.
    - Add Review Focus 5, "an automation saved with step budgets runs, and its view has none". Insert steps with `budgetUsd: 5` through the store; then the view has no `budgetUsd`, and Run now creates a task row with `budgetUsd` 0.
  - `pipelines.test.ts`: add Review Focus 3, "a pipeline step at its step limit holds the run, and the problem says so". When step 1 ends `error_max_turns`, step 2 doesn't start, and the problem is "The last run reached its step limit."
  - `spike/options.test.ts`: "extra cannot override the model, the budget cap or the safety options" becomes "…the turn limit…", asserting `maxTurns` and no `maxBudgetUsd`.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/automations test/api/automations.test.ts test/store test/spike`. Expected: FAIL.
- [ ] **Step 3: Implement** the Interfaces. In `smoke.test.ts`, keep the row's `budgetUsd: 0.5`, which the row type still has, and change nothing else that it doesn't need.
- [ ] **Step 4: Check the whole server:**
  - Run `pnpm --filter @agent-office/server test && pnpm --filter @agent-office/server typecheck`. Expected: every test passes and the typecheck is clean.
  - Run `git grep -nE "budget_reached|defaultBudgetUsd|hasBudgetLeft|PROVIDER_TURN_CAP|CEO_PLAN_BUDGET_USD|maxBudgetUsd|extraBudgetUsd" -- shared/src server/src server/spike`. Expected: only migration comments, if any.
- [ ] **Step 5: Commit** `feat(server): automations and owner-run checks without budgets`.

### Task 7: Web: tasks, activity, history and settings

**Files:**
- Modify: `web/src/panels/controls.ts`, `status.ts`, `activity.ts`, `ActivityTab.tsx`, `HistoryTab.tsx`, `TaskTab.tsx`, `SettingsPanel.tsx`, `web/src/api.ts`, `web/src/state/live.ts`, `web/src/state/store.ts` (comment), `web/src/office/visual.ts` (comment)
- Test: `web/test/controls.test.ts`, `status.test.ts`, `activity.test.ts`, `history.test.ts`, `live.test.ts`, `reduce.test.ts`, `visual.test.ts`

**Interfaces:**
- Produces:
  - `taskControls(status: TaskStatus): { stop: boolean; resume: 'Retry' | 'Resume' | 'Continue' | null; reply: boolean }`, with `'Continue'` for `limit_reached`.
  - `STEP_LIMIT_TEXT`, built from `RUN_STEP_LIMIT`, equal to `'Up to 60 steps per run'`. It replaces `sizeText`.
  - `eventLine` ends a finished run with "N steps", or "1 step".
  - `api.resume(id: number)`.
  - `statusLabel('limit_reached') === 'Reached its step limit'`; `ALERT_STATUSES` and `FINISHED` list `limit_reached`.
- Removes: `costText`, `continueWithBudget` and the provider parameter of `taskControls`.

- [ ] **Step 1: Write the failing tests.**
  - `controls.test.ts`: replace "budget_reached continues with more budget", "a task at its step cap continues without asking for money" and "the size line names the step cap, not a dollar cap" with:
    - "limit_reached offers Continue and a reply": `expect(taskControls('limit_reached')).toEqual({ stop: false, resume: 'Continue', reply: true })`.
    - "the size line is the step limit": `expect(STEP_LIMIT_TEXT).toBe('Up to 60 steps per run')`.
  - `status.test.ts`: the label "Reached its step limit", and `limit_reached` is an alert status.
  - `activity.test.ts`:
    - "finished: cost and one turn" becomes "finished: one step, no cost": `{ subtype: 'success', costUsd: 0.42, numTurns: 1 }` gives `'Done · 1 step'`.
    - Plural: 5 gives `'Done · 5 steps'`.
    - Missing: `'Done'`.
  - `history.test.ts`: a done Claude task with `costUsd: 0.4` gives row text `'Done'`, with no "$".
  - `live.test.ts`, `reduce.test.ts`, `visual.test.ts`: rename `budget_reached` to `limit_reached` in the fixtures.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web exec vitest run test/controls.test.ts test/status.test.ts test/activity.test.ts test/history.test.ts test/live.test.ts test/reduce.test.ts test/visual.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `ActivityTab`: drop the Continue-with-budget block, the `extra` state and the budget imports. The header shows `STEP_LIMIT_TEXT` for every provider.
  - `TaskTab`: drop the budget field, `priced`, `defaultBudget` and the ChatGPT `task-step-cap` paragraph. The header says the limit once the task starts.
  - `SettingsPanel`: drop the default budget field, its help text and `defaultBudgetUsd` in the PUT.
  - `HistoryTab`: show the status label only.
  - Keep `web/src/panels/budget.ts` until Task 8, because the automation and CEO screens still import it.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): tasks continue without budgets and show no dollars`.

### Task 8: Web: automations and the CEO, then the whole web app

**Files:**
- Modify: `web/src/panels/automations/view.ts`, `AutomationForm.tsx`, `AutomationsScreen.tsx`, `web/src/panels/ceo/view.ts`, `StepsEditor.tsx`, `JobView.tsx`
- Delete: `web/src/panels/budget.ts`, `web/test/budget.test.ts`
- Test: `web/test/automations-view.test.ts`, `web/test/ceo-view.test.ts`

**Interfaces:**
- Produces:
  - `AutomationDraft` without `budget`; `emptyDraft(): AutomationDraft` and `dailyReportDraft(): AutomationDraft`.
  - A draft made from an automation ignores step budgets, and the body built from a draft has steps with no `budgetUsd`.
  - `StepDraft = { agentId: number | null; instructions: string; checkAfter: boolean }`, `planDraft(steps)`, and `stepsBody(drafts: StepDraft[], team: HiredAgent[]): JobStep[] | null`.
- Removes: `StepsEditor`'s `total` prop and its "Budget in all" line, and the usage text in run lines and job views.

- [ ] **Step 1: Write the failing tests.**
  - `automations-view.test.ts`:
    - "an empty draft runs daily at 9:00 with the default budget" becomes "an empty draft runs daily at 9:00", with `expect(emptyDraft()).not.toHaveProperty('budget')`.
    - "counts declined steps and shows the usage" becomes "counts declined steps", with `expect(line).not.toContain('$')`.
    - Add Review Focus 5, "a draft made from an automation saved with step budgets saves without them". The fixture's steps carry `budgetUsd: 5` as a cast, and the body's steps have no `budgetUsd`.
  - `ceo-view.test.ts`:
    - "turns steps into drafts and back" now has no budget.
    - Delete "gives an agent without a cost the default budget, whatever was typed".
    - Remove "a bad budget" from the null case's name and its cases.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web exec vitest run test/automations-view.test.ts test/ceo-view.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `AutomationForm` drops the budget field and the provider-based budget fallbacks in its draft clean-up.
  - `AutomationsScreen` and `JobView` drop `defaultBudget`.
  - Remove the `total` prop from every `StepsEditor` caller.
  - Delete `budget.ts` and `budget.test.ts`.
- [ ] **Step 4: Check the whole web app:**
  - Run `pnpm --filter @agent-office/web test && pnpm typecheck`. Expected: PASS, and the typecheck is clean in every package.
  - Run `git grep -nE "budget|Budget|usageText|toFixed\(2\)" -- web/src`. Expected: no hits outside 3D draw-budget code.
- [ ] **Step 5: Commit** `feat(web): automations and CEO plans without budgets`.

### Task 9: Browser tests, the fake script and the README

The browser tests check the flow end to end. Their red phase came from the unit tests in Tasks 3–8, so the new test is expected to pass on its first run.

**Files:**
- Modify: `web/e2e/fake-script.json`, `web/e2e/tasks.spec.ts`, `web/e2e/hiring.spec.ts`, `web/e2e/providers.spec.ts`, `web/e2e/automations.spec.ts`, `README.md`

- [ ] **Step 1: Change the fake script.**
  - Drop `"budgetUsd"` from every fake plan except the first step of `E2E-JOB`, which keeps it to show it's ignored.
  - Append two entries:
    - `{"match": "E2E-MAXTURNS", "steps": [{"say": "Working through it."}, {"result": {"subtype": "error_max_turns", "costUsd": 0}}]}`
    - `{"match": "Continue the task from where you stopped.", "steps": [{"say": "Picked up where I stopped."}, {"result": {"costUsd": 0}}]}`
- [ ] **Step 2: Change the specs.**
  - `tasks.spec.ts`:
    - Delete "the budget typed for a task is the one the task gets", and drop `startTask`'s `budget` parameter.
    - Add "a Claude task that reaches its step limit shows Continue, and Continue picks it up". Start `Big job E2E-MAXTURNS`; then `task-status` reads "Reached its step limit", `task-size` reads "Up to 60 steps per run", and `continue-budget` has count 0. Click `task-resume`, which reads "Continue"; then `task-status` reads "Done".
  - `hiring.spec.ts`: replace "settings saves the default budget" with "settings has no budget field", where `settings-budget` has count 0.
  - `providers.spec.ts`: `task-budget` and `task-step-cap` have count 0, and the last activity line is "Done · 1 step".
  - `automations.spec.ts`, lines 78–81: `automation-budget` has count 0.
- [ ] **Step 3: Update the README.** Line 87: "with what instructions and budgets" becomes "with what instructions". Line 114: "**Every run counts against your plan's limits.** Each run stops after 60 steps, and Continue picks it up from there."
- [ ] **Step 4: Run the browser tests.**
  - Take the lock, run `tasks`, `hiring`, `providers`, `automations` and `ceo`, then the full suite, then release the lock.
  - Expected: every test passes. A rerun of a single spec is allowed only for a test already known to be flaky, such as the office wandering test, and must be recorded in the ledger.
- [ ] **Step 5: Commit** `test(e2e): flows without budgets; a Claude task at its step limit continues`, then `docs: the README without budgets`.

### Task 10: Upgrade check, final review and pull request

- [ ] **Step 1: Run the upgrade check,** a throwaway script in the scratchpad that never touches `~/.agent-office`.
  1. Drive the installed 0.3.0 app with Playwright's Electron launcher, as `desktop/scripts/smoke.mjs` does. Give it a throwaway `AGENT_OFFICE_HOME` and profile, the fake engine and fake sign-in, and a fake script whose result is `{ "subtype": "error_max_budget_usd", "costUsd": 1 }`.
  2. Create a Claude task that ends `budget_reached`, then quit the app.
  3. Start this branch's server on the same home, from source, with `startOfficeServer({ home, port: 0, engine: FakeEngine.fromFile(script) })`.
  4. Expected: the task reads `limit_reached`, `POST /api/tasks/:id/resume {}` answers 200 and the task ends `done`, and `GET /api/settings` has no `defaultBudgetUsd`.
- [ ] **Optional, only with the owner's yes** (spec §10): one real Claude run in a throwaway project with `stepLimit: 3`, to confirm the SDK ends it with `error_max_turns`. Skip it if there's no yes.
- [ ] **Step 2: Get a fresh review.** Build the review package from `develop` to `HEAD`, and send the final-code-reviewer the package, this plan with its Review Focus, the spec and the ledger's rulings. Re-grade the findings by their effect.
  - Fix Critical and Important findings test-first, each with a test that fails first, then the full suites.
  - Record Minor findings in the ledger as deferred.
- [ ] **Step 3: Open the pull request.**
  - Run the leak scan: no personal names, emails or local paths, and none of the files that must never be committed.
  - Push `feature/no-budgets` and open a pull request into `develop` with a summary, how to test it, and the test results.
  - Stop and ask the owner to review. Merge only after explicit approval.
- [ ] **Step 4: Release, after the merge and only with the owner's go-ahead.**
  - Bump `desktop/package.json` to 0.3.1, open a pull request from `develop` into `main`, and tag `v0.3.1`.
  - Check both installers and their automatic smoke checks, then update `/Applications/Agent Office.app`.
