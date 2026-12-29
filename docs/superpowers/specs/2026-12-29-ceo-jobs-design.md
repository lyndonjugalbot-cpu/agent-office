# Automations 2: The CEO, Jobs and Pipelines — Design Spec

- **Date:** 2026-12-29
- **Status:** Approved by the owner in conversation; written spec accepted on the owner's instruction to proceed on recommendations.
- **Scope:** Part 2 of 3. Part 1, core and schedules, shipped in v0.2.0 ([spec](2026-12-29-automations-schedules-design.md)). Part 3 is triggers.

## 1. Intent

Give the office one place to drop work. The owner hands a job to the **CEO**, who plans which departments do what. The owner approves the plan, and the app passes the work from agent to agent until it is done.

**Agreed with the owner**
- The CEO has a fixed office on the top floor of the building. There is exactly one CEO, and it can't be fired.
- The CEO only reads and plans. It never edits files, starts agents or approves risky actions. The app runs the plan.
- The CEO only picks agents the owner has hired, and says when a role is missing.
- The owner approves every plan before work starts, and can change it first.
- Steps run one after another in one project folder. A step can be set to check with the owner before the next one starts.
- If a step fails, the job stops there. Once that step is retried and done, the rest follows.
- Automations can also have several steps, so a pipeline can repeat on a schedule.

**Success criteria**
1. The owner gives the CEO a job in the app. A plan naming hired agents appears for approval, or the CEO asks a question.
2. After approval every step runs in order with no further input, unless a step is set to check or something goes wrong.
3. Each agent after the first receives the job and the earlier steps' final messages, including after a restart or a switch of provider.
4. No step starts twice, and none is skipped, when the app closes or crashes at any point.
5. A step that fails, reaches its budget, is stopped, reports that it can't go on, or is set to check never starts the next one by itself.
6. Two jobs never run in the same project folder at the same time.
7. Automations and tasks made in v0.2.0 keep working unchanged.

## 2. Terms

| Term | Meaning |
|---|---|
| **CEO** | A built-in agent on the top floor. It plans jobs. |
| **Job** | Work the owner gives the CEO, or one run of an automation with several steps. |
| **Plan** | The CEO's proposal: a summary and 1 to 6 steps. |
| **Step** | An agent, instructions, a budget, and whether to check with the owner afterwards. |
| **Planning task** | The CEO's task for a job. |
| **Step task** | The normal task a step creates. |
| **Hold** | Why a job stopped between steps (§6.3). |

## 3. Approaches considered

- **A (selected): the CEO plans, the app runs.** The CEO's answer is a plan the app checks and the owner approves. Running it reuses the queue, budgets and safety rules.
- **B (rejected): a CEO that starts other agents itself.** It would need tools to start and watch agents, would be harder to predict, and could spend without the owner seeing a plan.
- **C (rejected): pipelines built by hand only.** The owner would design every job's steps, which is the work the CEO saves.

## 4. The CEO

- **Created by the app** at start-up when there isn't one: nickname "CEO", emoji 👔, colour gold, Claude with its default model, and a built-in persona about planning work for a small team.
- **Reserved department** `_ceo`. It can't be produced from a department name, so it never collides with one. It never appears in Departments or Hiring.
- **Can't be fired** (409). The owner can rename it and change its provider, model and extra instructions in its Profile.
- **Takes only jobs.** Giving it an ordinary task, or naming it in an automation or plan step, returns 409.
- **Read-only.** Its runs have only the Read, Glob and Grep tools on Claude, and a read-only sandbox on ChatGPT. It can't run commands, change files or go online, so it never asks for approval.
- **Budget:** each planning task gets $1.00. If planning runs out, the owner can continue it with more, as with any task.

## 5. Planning

### 5.1 Giving a job

The owner picks a project and types the job (1 to 4,000 characters). The app creates the job and the CEO's planning task.

The planning task's instructions are the owner's words. Its first prompt also gets, as the handover:
- The team: each hired agent except the CEO, with id, nickname, department, role (the roster's one-line description), provider, and "can't go online" for ChatGPT agents.
- The rules: 1 to 6 steps, budgets from $0.10 to $100 with the owner's default as the usual choice, steps in order in this folder, and agents that see only the folder and the previous final messages.
- The answer format (§5.2).

### 5.2 The CEO's answer

The CEO ends its final message with one fenced `json` block, either a plan:

```json
{
  "summary": "A contact page with a form that sends to the existing mail helper.",
  "steps": [
    { "agent": 4, "instructions": "Plan the page…", "budgetUsd": 1, "checkAfter": true },
    { "agent": "Leo", "instructions": "Build the page…", "budgetUsd": 3, "checkAfter": false }
  ],
  "missing": ["A tester to check the form on a phone"]
}
```

or a question: `{ "question": "Should the form send email, or save to a file?" }`.

- `agent` is an id or an exact nickname from the team list.
- `parsePlan(message, team)` is a pure function that reads the last `json` block and checks it with zod and the team.
- **Unreadable answers:** the app replies to the CEO once by itself with what was wrong. If the second answer is also unreadable, the job shows "The CEO's plan couldn't be read" with **Ask again**.
- A planning task that fails, is stopped or runs out of budget shows its status in the job, with the usual Retry, Resume or Continue.

### 5.3 The owner's answer

| Job shows | The owner can |
|---|---|
| A question | Answer it. The CEO plans again. |
| A plan | Change it in the step editor, then **Approve and start**. Or **Ask for changes** with a note, and the CEO plans again. Or **End**. |

- The step editor changes each step's agent, instructions, budget and check, removes, reorders and adds steps (1 to 6), and shows the total Claude budget.
- `missing` shows as "The CEO suggests hiring: …" with a link to Hiring. The plan can still be approved.
- A reply to the CEO includes the current team list after the owner's words, so an agent hired since is known. The Activity log shows only the owner's words.
- Approving checks every step again: the agents are hired and not the CEO, the budgets are in range, and the project folder exists. The approved steps are stored with the job, so a later plan change can't affect it.

## 6. Running a job

### 6.1 Order

- Jobs in one project run one at a time, in the order they were approved. A job waiting for another shows "Waiting for the job before it".
- Each step is a normal task. It waits in the queue, runs one per agent, and falls back between providers as now.
- A job counts as going while it is planning, waiting for another job, running, or held for a check. Every other hold, a stopped step, done and ended let the next job in that project start.

### 6.2 From one step to the next

`Jobs` listens for `task.updated`. When a job's current step becomes `done`:

1. If the final message reports that the agent is blocked (§7.2), the job holds as `blocked`.
2. Otherwise, if it was the last step, the job is done.
3. Otherwise the checks in §6.3 run in order. The first that applies sets the hold, and nothing starts.
4. If none applies, the next step's task is created.

- The next task is created only if no task exists yet for a later step of the job. This makes the move safe to repeat after a second event, a second click or a restart.
- It runs after the event has reached every listener, so clients hear about the finished step first.
- Replying to an earlier step, after a later one has started, gets an answer but starts nothing.

### 6.3 Holds

| Hold | When | Shown as |
|---|---|---|
| `blocked` | The final message starts with `BLOCKED:` | "Stopped at step 2: the agent couldn't go on", with its message |
| `check` | The step was set to check | "Step 1 is ready for you to check" |
| `agent_gone` | The next step's agent has been fired | "Stopped before step 3: its agent left the team" |
| `folder_missing` | The project folder is missing | "Stopped before step 3: the project folder wasn't found" |
| `could_not_start` | Creating the task failed; the error is logged | "Step 3 couldn't start" |

### 6.4 What the owner can do

| Action | When | Effect |
|---|---|---|
| **Continue** | Any hold except `blocked` on the last step | Starts the next step. Continuing past `blocked` hands its message on like any result. |
| **Change the next steps** | Held, or waiting for a check | The step editor for the steps not yet started; saving keeps the hold. |
| **Retry, Resume, Reply** | On the current step's activity | The step runs again. When it is done, §6.2 applies again, so a step set to check asks again. Any hold is cleared. |
| **Stop** | On the current step's activity | The step stops, and with it the job. |
| **End** | Any time before done | Stops whatever is running in the job and ends it. |

### 6.5 Restarts

At start-up, after interrupted tasks are marked, `Jobs` finishes what was left:
- A planning task that was `done` but not read is read now.
- A job whose current step is `done`, with no hold, moves on (§6.2).
- A job waiting for another starts if its project is free.

Interrupted steps wait for the owner's Resume, as the owner's own tasks do. In a scheduled pipeline, part 1's single automatic resume applies (§8).

### 6.6 While the owner is away

- A CEO job's steps are the owner's own work. Their risky actions wait for the owner without a time limit, as in any task the owner gives.
- In the desktop app, the computer stays awake while a job's step is working, as it does for automation runs. It may sleep while a step waits for an answer or a check.

## 7. Handing work over

### 7.1 What each step receives

Each step's first prompt is built from the project brief, the step's instructions, and the handover:
- **The job**, in full. Scheduled pipelines have none.
- **Earlier results:** each earlier step's number, agent and final message. Each message is cut to 4,000 characters and all of them together to 12,000. The newest is kept first, and older ones are left out with a line that says so.
- A line saying that the files are in the project folder.
- The note in §7.2.

The handover is put together once and stored with the task, because the first prompt is rebuilt after a restart or a switch of provider. The sizes leave room within the 24,000-character limit of a provider switch. The task's own instructions stay as the plan wrote them.

### 7.2 The note

> This is step 2 of 3 of a job, and the owner may not be watching. If an action is declined, carry on without it. Another agent does the next step and sees only the project folder and your final message. End with what you did, which files you changed, and what is left to do. Don't end with a question: make a sensible choice and say what you chose. If the work can't go on, start your final message with "BLOCKED:" and give the reason.

The last step leaves out the sentence about another agent. `isBlocked(message)` ignores case, and any spaces or Markdown marks before the word.

**Known limit:** an agent may end with a question or forget to say it is blocked. The app can't tell, and the next step starts. Setting a step to check is the only sure guard, and the step editor says so.

## 8. Scheduled pipelines

- An automation can have 1 to 6 steps, all in its one project, each with "Check with me before the next step" except the last.
- A one-step automation runs exactly as in v0.2.0.
- Each run of a multi-step automation creates an approved job with the automation's steps and no CEO. The job runs as in §6, and the run shows its steps and the job's status.
- Its step tasks belong to the run, so part 1's rules apply to the current step: the 15-minute limit on risky actions, one automatic resume after a restart or sleep, and staying awake. These reset when each step starts.
- A run counts as still running, so the next one is skipped, while its job is going (§6.1).
- Firing an agent named in any step turns the automation off.
- Turning the automation off ends a run whose first step hasn't started. A run that has started goes on.
- Deleting old runs (200 per automation) also deletes their jobs.

## 9. In the app

### 9.1 API

| Route | Does |
|---|---|
| `GET /api/jobs?beforeId=` | CEO jobs, newest first, 50 at a time |
| `GET /api/jobs/:id` | One job with its steps |
| `POST /api/jobs` | `{ projectId, text }` |
| `POST /api/jobs/:id/reply` | `{ text }` to the CEO while a question or plan is shown. 409 while the CEO is still working on it |
| `POST /api/jobs/:id/approve` | `{ steps }` |
| `POST /api/jobs/:id/continue` | Optional `{ steps }` for the steps not yet started |
| `PATCH /api/jobs/:id` | `{ steps }`: change the steps not yet started while held |
| `POST /api/jobs/:id/end` | End |

- A job includes its status, hold, the CEO's plan or question, the approved steps with each one's task, status, cost and result, the planning task, and the total cost.
- `/api/state` includes every job that isn't done or ended, and the 20 newest CEO jobs that are. A `job.updated` event carries one job.
- Automations accept 1 to 6 steps with `checkAfter`, all naming one project (400 otherwise). A run gains `jobId` and `steps`.
- `Task` gains `jobId` and `jobStep`. The CEO's planning task has a `jobId` and no `jobStep`.

### 9.2 The CEO's office

- A new top floor above every department, under the roof, always there. Its sign says "CEO".
- An elegant executive suite built from the existing furniture: an executive desk with the CEO's chair facing the room, a credenza and bookshelves behind it, a meeting table, a lounge with a sofa and armchairs, plants, lamps and a chandelier. Deep navy walls, a walnut floor and gold accents.
- The CEO sits at its desk and never wanders. It shows its status like any agent.

### 9.3 Giving and following jobs

- A **CEO** button in the top bar opens the CEO's panel on its floor. It shows a dot when a job needs the owner: a question, a plan, a hold or a stopped step.
- The CEO's panel has the tabs **New job**, **Jobs**, **Activity** and **Profile**.
- **New job:** project, the job, and **Give to the CEO**.
- **Jobs:** each job with its status. Picking one shows the job: the owner's words, then the question, the plan with the step editor, or the steps with their agents, statuses and results. Holds show their sentence with Continue, Change the next steps and End. Picking a step opens its activity, where Retry, Resume and Reply work as usual.
- An agent working on a job step shows "Step 2 of 3" in its panel, with the job's first words.

### 9.4 Automations screen

- The form shows steps as numbered cards with **Add a step**, **Remove**, **Move up** and **Move down**, using the same step editor as the CEO's plans. With one step it looks as it does today.
- The list shows a pipeline's agents in order, such as "Maya → Leo → Iris".
- A multi-step run shows each step with its agent and status, and Continue and End when held.
- Leaving the form with unsaved changes asks first.

### 9.5 Desktop

- The tray icon shows attention when a job needs the owner.
- The computer stays awake while a job's step is working (§6.6).

## 10. Units

| Unit | Job |
|---|---|
| `shared/src/schemas.ts`, `constants.ts` | Job, plan, step and request shapes; `CEO_DIVISION`, limits |
| `server/src/ceo/ceo.ts` | Creating the CEO, its persona, `buildCeoBriefing`, `parsePlan` |
| `server/src/jobs/jobs.ts` | Create, reply, approve, continue, end, list; planning answers; order per project; recovery |
| `server/src/jobs/handover.ts` | Pure: `buildHandover`, `stepNote`, `isBlocked` |
| `server/src/team/team.ts` | The reserved department, no firing, no hiring into it |
| `server/src/runner/` | Read-only runs for the CEO |
| `server/src/tasks/scheduler.ts` | `create` takes a job, step and handover; replies can carry hidden text |
| `server/src/automations/automations.ts` | Several steps; multi-step runs create jobs |
| `web/src/office/` | The CEO floor, its plan and theme |
| `web/src/panels/ceo/` | New job, Jobs, job view, step editor |
| `desktop/src/background.ts` | Attention and staying awake for jobs |

## 11. Data

Migration `008_ceo_jobs.sql`:
- **`jobs`**: `id`, `project_id`, `text` (NULL for a scheduled pipeline), `automation_run_id`, `phase` (`planning`, `question`, `proposed`, `approved`, `done`, `ended`), `plan_json` (the CEO's latest answer), `plan_error`, `steps_json` (the approved steps), `hold`, `created_at`, `approved_at`, `ended_at`.
- **`tasks`**: `job_id`, `job_step` (NULL for a planning task), `handover`.
- **`automation_steps`**: `check_after`, default 0.

The CEO's agent row is created at start-up, not by the migration, because its persona lives in code. Jobs are kept like the owner's own tasks, except those of deleted automation runs.

## 12. Testing

Tests are written first, with the fake engine and injected clocks, so they use no plan.

- **Pure:** `parsePlan` (ids, nicknames, unknown and ambiguous agents, limits, questions, no block, several blocks), `buildHandover` (sizes, newest kept), `stepNote`, `isBlocked` (bold, lower case, "Unblocked:"), the job status.
- **CEO:** created once, survives restarts, can't be fired or given tasks, read-only options on both engines.
- **Jobs:** plan, question, unreadable twice, approve, each hold, Continue, Change the next steps, retry then the rest follows, reply to an earlier step, End while running, two jobs in one project, a crash at every step boundary, and a planning task read after a restart.
- **Scheduled pipelines:** a two-step run, still running while held for a check, per-step 15 minutes and resume, a fired agent in step 2, turning off, retention, and v0.2.0 data upgraded.
- **Browser:** give a job, approve a changed plan, check step 1, continue, read the result; a question answered; a failed step retried; a two-step automation; the top bar still fitting the smallest window.
- **Packaged app:** the release check also gives the CEO a job and runs it to the end, on Mac and Windows.
- **Live, with the owner's OK:** one real job planned by the CEO and run.

## 13. Build order

1. Jobs engine and the CEO on the server, with the API.
2. The CEO floor and the job screens.
3. Scheduled pipelines.
4. Release check and README.

Each is its own PR into `develop`. A release follows.

## 14. Out of scope

- The CEO starting work without approval, or reviewing the finished work.
- Branches, steps side by side, sending work back a step automatically, and skipping a failed step.
- Different projects in one job.
- Walking animations for handovers.
- Starts from files, GitHub or email (part 3).
