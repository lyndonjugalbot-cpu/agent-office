# Subscriptions Only: Removing Budgets — Design Spec

- **Date:** 2026-12-30
- **Status:** Design approved by the owner in conversation; this written spec is awaiting the owner's review.
- **Replaces:** the budget parts of the [schedules spec](2026-12-29-automations-schedules-design.md) ("each run gets its own budget") and the [CEO spec](2026-12-29-ceo-jobs-design.md) (step budgets and the planning dollar).

## 1. Intent

The owner: "We don't set budget as we are only using subscriptions."

A subscription has no per-task bill. The dollar amounts the app asks for and shows are only Claude's own estimate of usage, so they mean nothing to the owner. The real measure is how much of the plan is used, which the top bar already shows ("Plan 45% · Week 12%").

A limit is still needed. One stuck agent can loop until it uses up the plan's 5-hour window, and the owner's own Claude use shares that window. The risk is greatest when an automation runs overnight.

**Agreed with the owner**
- No budget is asked for anywhere: not in Settings, new tasks, automations, the CEO's plans, or when continuing a task.
- No dollar amount is shown anywhere. The plan usage in the top bar stays.
- Every agent stops after **60 steps in one run**, the limit ChatGPT agents already have. Nobody sets it.
- An agent that reaches the limit pauses with "Reached its step limit", and **Continue** gives it another 60 steps.
- Nothing is deleted. Tasks, automations and jobs made before this change keep working.

**Success criteria**
1. No screen asks for or shows a dollar amount.
2. A Claude agent, a ChatGPT agent and the CEO each stop after 60 steps in a run, show "Reached its step limit", and continue from where they stopped when the owner presses Continue.
3. After the upgrade, a task that had reached its budget can be continued or replied to with nothing added.
4. The CEO's plans have no budgets. A plan that still includes one is read without error.
5. A job step or pipeline step that reaches the limit holds its job, as reaching the budget does today. The next step never starts by itself.

## 2. Approaches considered

1. **The same step limit for every agent (chosen).** It already works for ChatGPT agents, so Claude agents only join them, and the owner never sets anything. The downside is that steps are a rougher measure than Claude's estimate: a few big steps can use more of the plan than many small ones.
2. **A hidden dollar limit.** Rejected: it keeps a dollar estimate behind the scenes that the owner can't see or reason about, and it follows Claude's prices, not the plan.
3. **No limit.** Rejected: nothing would stop a runaway agent from using up the 5-hour window.

## 3. The step limit

- `RUN_STEP_LIMIT = 60`, a constant in `shared`, replaces `PROVIDER_TURN_CAP`. It isn't a setting.
- **Claude:** each run gets the SDK's `maxTurns: 60` and no `maxBudgetUsd`. A run that ends with `error_max_turns` is `limit_reached`; until now it counted as a failure.
- **ChatGPT:** unchanged. A run stops after 60 tool steps and is `limit_reached`. Its activity line shows the steps it took, where it always said 1.
- **The CEO:** its planning runs have the same limit. A planning run that reaches it shows the job as stopped, with Resume, as any stopped planning run does today. The extra dollar each round of planning got goes away.
- **Continuing starts the count again:** Continue, Resume, Retry or a reply gives the task another 60 steps. Nothing has to be added first.
- **Restarts the app makes by itself don't** (added after the final review). A task that waited for the plan's reset, or moved to another provider and back, carries on with the steps it has left. Otherwise a stuck agent could use up one 5-hour window after another overnight, which is what the limit is for. With none left, the task is `limit_reached` and nothing runs. The count is `tasks.steps_used`: the runner adds one for each tool step, which can only be higher than Claude's own count of turns. An automation's one automatic resume and the CEO's one automatic retry also start the count again, because each happens at most once.
- **Reaching the limit is an alert**, like `budget_reached` today: the agent gets a red marker in the office until the owner opens the task. A job or automation run that stops this way puts the dot on the tray icon, as it does today.

## 4. The status

- `budget_reached` is renamed to `limit_reached` everywhere: shared constants, the runner, jobs, automations and the web app. Its label becomes "Reached its step limit" (today, "Reached its size cap").
- `limit_reached` stays among the statuses that can be resumed and replied to. It still lets the next job in the project start, and still holds a job or pipeline.
- The automation line "The last run reached its budget." becomes "The last run reached its step limit."

## 5. What goes

| Where | Today | After |
|---|---|---|
| Settings | Default budget field and its help text | Gone |
| New task | "Budget for this task (USD)" for Claude agents | Gone |
| A task that reached its limit | "Continue with more budget" field for Claude agents | Continue, the same for every agent |
| Task header | "≈ $0.05 usage of $5.00 cap" for Claude, "Up to 60 steps per run" for others | "Up to 60 steps per run" for every agent |
| History rows | "Done · ≈ $0.05 usage" | "Done" |
| Activity, end of a run | "Done · ≈ $0.05 usage · 5 turns" | "Done · 5 steps" |
| Automation form | Budget field | Gone |
| Automation runs | "≈ $0.05 usage" | Gone |
| CEO plan editor | Budget per step and a total | Gone |
| CEO job view | "≈ $0.05 usage" for the job and each step | Gone |

The web file `panels/budget.ts` is deleted. `DEFAULT_BUDGET_USD`, `BUDGET_MIN_USD`, `BUDGET_MAX_USD` and `CEO_PLAN_BUDGET_USD` go from `shared`.

## 6. The CEO

- The briefing no longer mentions budgets, and the answer format loses `budgetUsd`: `{ "agent": 4, "instructions": "…", "checkAfter": false }`.
- A plan that still includes `budgetUsd` is read normally and the value ignored. Models may keep adding it for a while, and old plans waiting for approval include it.
- Plans already approved keep working; their stored budgets are ignored.

## 7. Data and upgrading

- **Migration 009:**
  - Changes every task whose status is `budget_reached` to `limit_reached`. No other table stores task statuses.
  - Deletes the `defaultBudgetUsd` row from settings.
- **Migration 010** adds `tasks.steps_used`, 0 for every existing task (§3).
- **Budget columns stay:** `tasks.budget_usd` and `automation_steps.budget_usd` are kept, because dropping them would need table rebuilds for no gain. New rows store 0, and nothing reads them.
- **Claude's estimate is still recorded:** `costUsd` and `sessionCostUsd` are kept on tasks, steps, jobs and runs, and the API still returns them. No screen shows them. Removing them would touch the runner, store and every view for nothing the owner sees.
- **No going back:** downgrading to 0.3.0 isn't supported, as is already the case after migration 008.

## 8. API

- Budget fields are removed from the shared shapes: `CreateTaskBody.budgetUsd`, `ResumeBody.extraBudgetUsd`, `AutomationStep.budgetUsd`, `JobStep.budgetUsd`, `SettingsView.defaultBudgetUsd` and `UpdateSettingsBody.defaultBudgetUsd`.
- These request shapes don't reject unknown fields, so a request that still sends a budget is accepted and the budget ignored. The exception is `UpdateSettingsBody`, which is strict, so `defaultBudgetUsd` there is refused; only the old web app sent it, and it ships with the server.
- `EngineRunParams.budgetUsd` becomes `stepLimit: number`. The runner passes what the task has left of `RUN_STEP_LIMIT`, and both engines take the limit from the run, not from their constructor.
- The scheduler drops its budget checks: `NO_BUDGET_MESSAGE`, `hasBudgetLeft` and `MIN_BUDGET_LEFT_USD`.

## 9. Units

| Unit | Change |
|---|---|
| `shared/src/constants.ts`, `schemas.ts` | `RUN_STEP_LIMIT`; the status rename; budget constants and fields removed |
| `server/migrations/009_no_budgets.sql` | Status rename; settings row removed |
| `server/migrations/010_task_steps.sql` | The task's step count |
| `server/src/runner/` (`runner.ts`, `engine.ts`, `claude-engine.ts`) | `stepLimit` and `maxTurns`; `error_max_turns` mapped to `limit_reached`; budget checks removed |
| `server/src/providers/codex-engine.ts` | Limit from the run |
| `server/src/tasks/scheduler.ts` | No budget on create, resume or reply |
| `server/src/config/settings.ts`, `app.ts` | Default budget removed |
| `server/src/ceo/plan.ts`, `jobs/jobs.ts` | Briefing and format without budgets; planning top-up removed; `RELEASES` uses `limit_reached` |
| `server/src/automations/automations.ts` | No step budgets; new wording |
| `web/src/panels/` (task, activity, history, settings, controls, status), `automations/`, `ceo/`, `office/visual.ts` | Fields and dollar text removed; Continue for every agent; new labels |
| `server/spike/*`, `server/test/smoke/` | Pass a step limit instead of dollars. Their stop rules (sign-in only, no paid extra usage) stay. These are owner-run checks: update them and type-check them, but don't run them |
| `web/e2e/` (`fake-script.json` and specs) | Budget fields gone from flows; one fake plan keeps `budgetUsd` to show it's ignored |
| `README.md` | The two lines about budgets |

## 10. Testing

Everything runs on the fake engine, so none of the owner's plan is used.

- **Server:**
  - A Claude run gets `maxTurns: 60` and no `maxBudgetUsd`, and a ChatGPT run gets a 60-step limit.
  - `error_max_turns` gives `limit_reached` for both providers.
  - Continue and reply work on a `limit_reached` task with nothing added.
  - A task restarted after a plan's reset, or moved to another provider and back, gets only the steps it has left. With none left it runs nothing. Continue, Retry and a reply start the count again.
  - Migration 009 renames the status and deletes the setting, and running it twice changes nothing.
  - The CEO briefing has no budget, and `parsePlan` reads a plan with and without `budgetUsd`.
  - A job and a pipeline hold on a step that reaches the limit, and the next job in the project can start.
  - A new task stores budget 0 and ignores a budget it was sent.
- **Web:**
  - Continue shows for `limit_reached` on every provider.
  - The new labels appear, and no text contains "$".
  - Automation and plan drafts have no budget.
- **Browser tests:** the existing flows work without budget fields. A Claude task that reaches its limit shows Continue, and Continue resumes it.
- **Upgrade check:** the throwaway upgrade check used for 0.3.0 is re-run. 0.3.0 makes a task that reached its budget, and the new build opens it as "Reached its step limit" and continues it.
- **Optional real check, only with the owner's yes:** one Claude run in a throwaway project with a 3-step limit, to confirm the SDK ends it with `error_max_turns`. The SDK documents that ending, so this isn't required.

## 11. Build order

One branch and one pull request, in four steps:
1. Shared, server and migration.
2. Web screens.
3. Owner-run checks, browser tests and README.
4. A fresh review.

After the owner approves the merge, a release as 0.3.1 with both installers and an update of the installed app. The release also needs the owner's go-ahead.

## 12. Out of scope

- A setting to change the step limit. 60 is one number to change later if it cuts real work short.
- Showing how many of the 60 steps a running task has used. The count is stored, but no view returns it.
- Usage per task in plan terms (a share of the 5-hour window).
- Triggers, which are next once this ships.
