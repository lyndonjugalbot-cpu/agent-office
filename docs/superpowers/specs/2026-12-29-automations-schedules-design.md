# Automations 1: Core and Schedules — Design Spec

- **Date:** 2026-12-29
- **Status:** Draft for owner review
- **Scope:** Part 1 of 3. Part 2 is pipelines (the README's Stage 2), part 3 is triggers. Each gets its own spec, plan and build.

## 1. Intent

Let the owner set up work that starts by itself: an agent, a project, instructions and a schedule. It must work from the installed desktop app with no terminal, and behave sensibly while the owner is away.

**First automation to prove it:** a daily project report. Each morning an agent reviews a project folder and writes a summary.

**Agreed with the owner**
- Automations run on the owner's own computer. An always-on server may come later, so scheduling lives in `server/` and only tray, login and sleep handling live in `desktop/`.
- A missed run starts once when the computer is back, however many were missed.
- Risky steps wait 15 minutes for the owner, then are declined. The agent carries on without them.

**Success criteria**
1. The owner creates, edits, turns on or off, deletes and test-runs an automation in the app.
2. While the app is running and the computer is awake, a due automation creates its run task within 60 seconds. The task may then wait in the queue. After a start or a wake there is a one-minute pause first (§5.2).
3. After the app was closed or the computer was off or asleep over several due times, exactly one late run starts.
4. No automation run waits on one approval for more than 15 minutes, unless the owner has taken it over (§6.3).
5. A run interrupted by a restart, or broken by sleep, resumes by itself once.
6. Closing the window leaves automations running. The owner can choose to start the app at login.
7. An agent can't approve its own requests or change automations through the app's local API.
8. The owner's own tasks stay visible in the office and in History, however often automations run.

## 2. Terms

| Term | Meaning |
|---|---|
| **Automation** | A name, a schedule, an on/off switch and an ordered list of steps. Part 1 allows exactly one step. |
| **Step** | An agent, a project, instructions and a budget. |
| **Run** | One start of an automation, by schedule or by **Run now**. |
| **Run task** | The normal task a run creates. It uses the existing queue, budget, provider fallback and activity log. |

`TaskScheduler` keeps its name and its job, which is the queue. The new unit is called `Automations`, so the two aren't confused.

## 3. Approaches considered

- **A (selected): a clock inside the app's server.** One implementation for macOS and Windows, and later Linux. It only works while the app is running, which §8 covers.
- **B (rejected): the operating system's scheduler** (launchd, Task Scheduler). It could start a closed app, but needs separate code per platform and a second way into the app.
- **C (rejected): Claude's cloud scheduled tasks.** They run with the computer off, but only on GitHub repositories, outside the office and its agents.

## 4. Data

Migration `007_automations.sql` adds three tables and one column. Times are UTC ISO strings, as elsewhere.

**`automations`**

| Column | Notes |
|---|---|
| `id`, `name` | Name is 1–80 characters. |
| `enabled` | 0 or 1. |
| `schedule_json` | See §5.1. |
| `next_run_at` | The next due time. NULL while off. |
| `off_reason` | NULL, or `agent_fired` when the app turned it off. Cleared when the owner turns it on. |
| `created_at`, `updated_at`, `deleted_at` | Deleting only sets `deleted_at`, so runs and their activity stay in the database. |

**`automation_steps`**: `id`, `automation_id`, `position`, `agent_id`, `project_id`, `instructions`, `budget_usd`. Part 1 writes one row at position 0 and rejects any other count.

**`automation_runs`**

| Column | Notes |
|---|---|
| `id`, `automation_id`, `created_at` | |
| `trigger` | `schedule` or `manual`. |
| `due_at` | When it should have started. Equal to `created_at` for a manual run. |
| `skip_reason` | NULL, `still_running`, `folder_missing` or `could_not_start`. |
| `skip_count` | Consecutive skips for the same reason share one row and raise this count. |
| `resumed` | 1 once it has been resumed automatically. |
| `unattended` | 1 until the owner takes the run over. |
| `asks_closed` | 1 once an approval has timed out in this run. |

**`tasks.automation_run_id`**: NULL for the owner's own tasks. A run points to its tasks this way round so that part 2 can give one run several tasks.

A run has no status of its own. It is `skipped` when `skip_reason` is set, otherwise it shows its task's status.

**Retention:** each automation keeps its newest 200 runs. Older runs are permanently deleted, with their tasks, events and approvals, in one transaction when a new run is recorded. A run whose task hasn't ended is never deleted. The owner's own tasks are never deleted.

## 5. Scheduling

### 5.1 Schedules

| Kind | Fields | Example |
|---|---|---|
| `hours` | `every`: 1, 2, 3, 4, 6, 8 or 12 | Every 6 hours: 00:00, 06:00, 12:00, 18:00 |
| `daily` | `time` | Every day at 09:00 |
| `weekdays` | `time` | Monday to Friday at 09:00 |
| `weekly` | `day` (0 = Sunday), `time` | Mondays at 09:00 |

- Times are the computer's local time. Hourly schedules count from midnight.
- `nextRun(schedule, after)` is a pure function that returns the first due time strictly after `after`.
- **Daylight saving:** a time that doesn't exist that day moves forward by the size of the gap. A time that happens twice runs the first time only.
- **Time zone change:** the already saved next run keeps its moment. Later runs use the new zone.

### 5.2 The clock

`Automations` checks every 30 seconds for automations that are on and have `next_run_at <= now`. It uses a short repeating check, not one long timer, so it recovers by itself after sleep.

For each due automation:

1. In one transaction, move `next_run_at` to `nextRun(schedule, now)`, make the checks in §5.3, and write what they decide: a new run, a skip (new or added to the last one), or the automation turned off. A late run therefore happens once, and a crash can't start it twice.
2. If the checks passed, create the run task.

**Sleep:** a gap of more than 90 seconds since the last check means the computer slept. The server notices this itself, so it needs nothing from Electron. After a start or a wake, due automations wait one minute so the network can come back.

Saving a changed schedule, or turning an automation on, works out `next_run_at` from now. Neither causes a late run. Turning one off also stops a scheduled run that is still waiting to start (`queued` or `waiting_for_plan`, never started, not taken over). A run that has started finishes. **Run now** works whether the automation is on or off and doesn't change `next_run_at`.

**Where the clock runs:** always in the desktop app. With `pnpm start` and `pnpm dev` it is off unless `AGENT_OFFICE_AUTOMATIONS=1`, because those share the owner's data folder and would otherwise start scheduled work during development. The same switch covers resuming runs after a restart or sleep (§6.2); an interrupted run waits for the next start with the clock on. **Run now** works in every mode.

### 5.3 Starting a run

Checks, in order:

| Check | Scheduled run | Run now |
|---|---|---|
| The agent has been fired | Turn the automation off with `agent_fired`; record no run | 409 with the reason |
| The automation's latest run task hasn't ended (`queued`, `working`, `waiting_for_you`, `waiting_for_plan`) | Skip: `still_running` | 409 "This automation is still running" |
| The project folder is missing | Skip: `folder_missing` | 409 "Project folder not found" |
| Anything else stops the task being created | Skip: `could_not_start`, and log the error | The error is returned |

If they all pass, it calls `TaskScheduler.create` with the step and the run's id. A skipped run isn't retried early; the next one is at the next due time.

`Automations` also listens for `team.updated`, so firing an agent turns off its automations at once.

### 5.4 The prompt

Run tasks store the owner's instructions unchanged. When the first prompt is built, including after a provider fallback, this note is added:

> This is an automated run and the owner may be away. If an action is declined, carry on without it. End with a short summary of the result, and list anything you couldn't do.

Each run is a new conversation. An agent knows about earlier runs only from files in the project folder.

## 6. While the owner is away

### 6.1 Risky steps

What counts as risky doesn't change (Stage 1 spec §8). Part 1 has no way to pre-approve actions.

For a Claude run task with `unattended = 1`:

- The first risky step creates a normal approval. If nobody answers in 15 minutes, it is resolved as `denied`, and `asks_closed` is set.
- While `asks_closed = 1`, each further risky step is recorded as `denied` straight away and never appears as pending.
- The agent receives: "The owner is away, so this action was declined. Carry on without it, and say in your final message what you couldn't do."

This stops one automation holding one of the few work slots all day. `Approvals` gets this through one injected function, `unattended(taskId)`, and doesn't know about automations.

ChatGPT agents never ask: they run in a sandbox limited to the project folder, with no network. The form says so when a ChatGPT agent is chosen, because such an agent can't look anything up online.

### 6.2 Restarts, limits and failures

| Event | Result |
|---|---|
| The app quits or crashes mid-run | The task becomes `interrupted`, as now. At the next start, the automation's latest run resumes if `resumed = 0`, `unattended = 1`, and the automation is on or the run was manual. |
| The computer sleeps mid-run | A run that survives simply continues. If a run task ends `failed` within 5 minutes of a wake or an app start, when the network may not be back yet, it resumes after one minute, under the same conditions as above. |
| It is interrupted or broken by sleep a second time | It stays as it ended, for the owner to resume. |
| The app stops between recording a run and creating its task | The run starts at the next start, if the automation is still on or the run was manual. |
| Plan limit reached | The existing provider fallback or wait applies. Runs that fall due meanwhile are skipped as `still_running`. |
| The run fails for any other reason, or reaches its budget | It isn't retried. The next run is at the next due time. |
| Not signed in | The task waits in the queue, as now. |

Recovery runs after the server is listening, so nothing starts if the server can't.

**Budget:** each run gets the step's budget. As now, the dollar cap applies only to Claude; ChatGPT stops at its step limit.

### 6.3 Taking over a run

If the owner replies to a run task or presses Resume, the run becomes attended (`unattended = 0`). From then on, approvals wait for the owner without a limit, as in any other task.

### 6.4 Protecting the app's own API

**Problem:** the local API has no sign-in. The gate currently classifies a `curl` call to `POST /api/approvals/:id` as an ordinary command (rule 10, allow), so only the sandbox's network limits could stop an agent approving its own request. That has not been verified. The risk exists today, and it matters more when nobody is watching.

**Design:** the desktop app creates a random 32-byte key at each launch. Its main process adds the key to its own window's requests to its own server, as a `Cookie` header. It isn't stored as a cookie, because a stored one is lost when Chromium's network process restarts and is sent to every port on the computer.

- `/api/*` and the WebSocket return 401 without the right key. The comparison takes constant time.
- The key exists only in memory. It is never written to disk, logged, put in a URL or placed in an environment variable.
- The static page and its assets stay open, because they hold no data.
- `pnpm start` and `pnpm dev` have no key, so the browser workflow is unchanged. This is why their clock is off by default (§5.2). A future always-on server needs its own sign-in before its clock is turned on.

**Verification:** one small real run tries to read `/api/state` and to approve a request from Bash. It uses the owner's plan, so it needs the owner's OK. The result is recorded next to the existing spike findings.

## 7. In the app

### 7.1 API

| Route | Does |
|---|---|
| `GET /api/automations` | All automations that aren't deleted |
| `POST /api/automations` | Create |
| `PATCH /api/automations/:id` | Edit, turn on or off |
| `DELETE /api/automations/:id` | Delete. 409 while a run hasn't ended |
| `POST /api/automations/:id/run` | Run now |
| `GET /api/automations/:id/runs?beforeId=` | Runs, newest first, 50 at a time |

- Bodies are validated with zod schemas in `shared/`.
- An `Automation` includes `nextRunAt`, `lastRun`, `lastTaskId` and `problem`.
- `problem` is one plain sentence or null. It is set when the app turned the automation off, when the latest run was skipped for `folder_missing` or `could_not_start`, when it was skipped as `still_running` because the earlier run is waiting rather than working, or when its latest task ended `failed`, `budget_reached` or `interrupted`. The next good run clears it.
- A run includes `result`: the agent's last message, cut to 2,000 characters. It also includes `declined`, the number of risky steps declined.
- `/api/state` includes the automations. An `automation.updated` event carries the full list, like `project.updated`. It is sent when an automation or the status of its latest run changes.

### 7.2 Automations screen

A new **Automations** button in the top bar opens a full screen, like Projects. It shows a dot when any automation has a `problem`.

- **List:** name, agent, project, schedule in words ("Weekdays at 9:00 AM"), next run, last result, an on/off switch, and Run now, Edit and Delete. Delete asks for confirmation. A `problem` shows in red.
- **Form:** name, agent, project, instructions, schedule and budget (the default budget is filled in). It shows the next run time before saving. Hourly schedules note how many runs a day will count against the plan.
- **History:** picking an automation lists its runs with the time, "Started late" when it began more than 5 minutes after it was due, status, cost, declined steps and result. Repeated skips show once with a count.
- **Run details:** picking a run opens the existing `ActivityTab` for its task inside this screen, so it works even if the agent has since been fired.
- **Empty state:** explains automations in one sentence and offers "Create a daily project report", which fills in the form. The owner still picks the agent and project.

### 7.3 The office and History

- A run task animates its agent like any other task.
- `/api/state` returns every unfinished task, the 50 newest finished tasks the owner gave, and each automation's `lastTaskId` task. Automation runs therefore can't push the owner's tasks out.
- When a newer run starts, the client drops the finished task of the run before it. An old failure then can't keep an agent marked red after later runs succeed.
- `Task` gains `automationRunId`, null for the owner's own tasks. An agent's History tab lists only the owner's own tasks and links to Automations. It uses `GET /api/tasks?agentId=&automated=false`, and applies the same filter to the live tasks it merges in.

## 8. Desktop app

| Behaviour | Design |
|---|---|
| **Keep running** | A tray or menu bar icon with "Open Agent Office" and "Quit". Closing the window hides it on both platforms. A setting, on by default, turns this off; then closing the window quits the app, on a Mac too. On Windows a balloon explains it the first time. |
| **Start at login** | A setting, off by default. At login the app starts with no window: macOS uses `wasOpenedAtLogin`, Windows a `--background` argument. |
| **Stay awake** | `powerSaveBlocker` with `prevent-app-suspension` while a run task is `working`, or `waiting_for_you` and still unattended. A task that is queued, waiting for a plan limit or taken over by the owner never keeps the computer awake, because it could wait indefinitely. The screen can still turn off. |
| **Attention** | The tray icon changes when an approval is pending or an automation has a `problem`. |

- The settings appear in a new **Background** section in Settings. It is shown only in the desktop app and talks to the main process through the existing preload bridge. The main process answers only the app's own page.
- **Start at login on macOS:** Electron's documentation recommends a signed and notarized app for this, and current builds may be unsigned. After changing the setting, the app reads it back. If it didn't take, Settings says so and explains how to add the app in System Settings → General → Login Items. This is tested on the unsigned build early, with the owner's OK, because it changes the owner's login items. The same test checks that `wasOpenedAtLogin` is reported. If it isn't, the app opens its window at login as usual.
- **No system notifications in part 1:** on macOS they need a signed app.
- **Known limits, stated in Settings:** nothing runs while the computer is off or asleep, and closing a laptop's lid usually puts it to sleep even during a run.

## 9. Units

| Unit | Job | Depends on |
|---|---|---|
| `shared/src/schedule.ts` | Schedule schema, `nextRun`, schedule in words | nothing |
| `server/src/automations/automations.ts` | Create, edit, delete, clock, start, recovery, retention | store, `TaskScheduler`, team, projects, event bus, injected `now` |
| `server/src/api/routes/automations.ts` | HTTP routes | `Automations` |
| `server/src/api/guards.ts` | Access key check | key passed to `startOfficeServer` |
| `server/src/approvals/approvals.ts` | 15-minute limit and automatic declines | injected `unattended(taskId)` |
| `web/src/panels/automations/` | Screen, form, run history | web store, API client |
| `desktop/src/background.ts` | Tray, login item, stay awake | event bus, Electron |

`TaskScheduler` changes are small: `create` accepts a run id, the prompt note is added where first prompts are built, and the snapshot follows §7.3.

`Automations` starts after `listen`, and its clock stops first at shutdown.

## 10. Testing

Tests are written first, and use the fake engine and an injected clock, so they use no plan.

- **Schedule:** every kind, month and year ends, both daylight saving changes in a fixed time zone, and "strictly after".
- **Automations:** due, late once after several misses, overlap, grouped skips, missing folder, fired agent, Run now on and off, edits, a crash between recording and starting, one automatic resume after a restart and after sleep, the pause after a wake, and retention that never deletes unfinished runs or the owner's tasks.
- **Approvals:** the 15-minute limit, straight declines after it, an answer in time, take-over by reply, and unchanged behaviour for ordinary tasks.
- **Access key:** API and WebSocket with a right, wrong and missing key; no key configured; and the key absent from the agent environment and logs.
- **API and client:** validation, 409 cases, snapshot contents, and old run tasks dropped.
- **Browser tests:** create the daily report, Run now, read its result, turn it off, and see a problem dot.
- **Desktop:** window close, login start and stay-awake decisions as pure functions. Tray and login are checked by hand on macOS. Windows needs a hand check on a real machine before release.
- **Live, each with the owner's OK:** the §6.4 check, and one real daily report run.

## 11. Build order

1. Access key (§6.4). It fixes an existing risk, so it can ship by itself.
2. Schedule, data, `Automations`, approvals limit and API.
3. Automations screen, office and History changes.
4. Desktop background behaviour.

Each is its own PR into `develop`.

## 12. Out of scope

- Several steps, and passing results between agents (part 2).
- Starts from files, GitHub, email or webhooks (part 3).
- Pre-approving specific risky actions.
- Running with the computer off, Linux packaging, or connecting the app to a server.
- Phone access and system notifications.
- Custom cron expressions, end dates, and automatic retries.
- API-key sign-in for other people's installs.
