# Automations 2: Pipelines — Design Spec

- **Date:** 2026-12-29
- **Status:** Draft for owner review
- **Scope:** Part 2 of 3. Part 1, core and schedules, shipped in v0.2.0 ([spec](2026-12-29-automations-schedules-design.md)). Part 3 is triggers.

## 1. Intent

Let one agent's finished work start the next agent, so a job can pass through several departments without the owner moving it along.

**First pipeline to prove it:** the owner types "build a contact page". Design plans it, Engineering builds it and Testing checks it.

**Agreed with the owner**
- A pipeline is an automation with more than one step. It uses the same screen, history, budgets and safety rules.
- Steps run one after another, in one project folder.
- It can run on a schedule, or start by hand with a new brief each time.
- The owner can choose to check a step's work before the next step starts. This is off by default.
- If a step fails, the pipeline stops there. Once that step is resumed and done, the rest follows.
- Risky steps keep part 1's rule: 15 minutes for the owner, then declined.

**Success criteria**
1. The owner builds a pipeline of 2 to 6 steps in the app, starts it with a brief, and every step runs in order with no further input.
2. Each agent after the first receives the brief and the earlier steps' final messages, including after a restart or a switch of provider.
3. No step starts twice, and none is skipped, when the app closes or crashes at any point.
4. A step marked for checking never lets the next one start before the owner presses Continue.
5. A step that fails, reaches its budget, is stopped or reports that it can't go on never starts the next one.
6. The app never starts or continues a run while another run of the same automation is going. Only the owner can, by resuming an older run's step.
7. Automations made in v0.2.0 keep working unchanged.

## 2. Terms

| Term | Meaning |
|---|---|
| **Step** | An agent, instructions, a budget, and whether to check with the owner afterwards. |
| **Pipeline** | An automation with two or more steps. The code has no separate type for it. |
| **Brief** | What the owner types when starting a run by hand. |
| **Current step** | The step of the run's newest task. |
| **Hold** | Why a run stopped between steps (§5.2). |

## 3. Approaches considered

- **A (selected): several steps in an automation.** `automation_steps` already holds an ordered list, and a run can already own several tasks.
- **B (rejected): a separate Pipelines feature.** It would need its own copy of the history, budgets, approval limit and recovery.
- **C (rejected): a lead agent that hands out work.** More flexible, but it costs more, is harder to predict, and an agent would need the power to start other agents.

## 4. Data

Migration `008_pipelines.sql` only adds columns.

| Column | Notes |
|---|---|
| `automations.asks_brief` | 0 or 1, default 0. Only with the `manual` schedule. |
| `automation_steps.check_after` | 0 or 1, default 0. Ignored on the last step. |
| `automation_runs.steps_json` | The steps as they were when the run started, so editing the automation doesn't change a run. NULL on older runs, which had one step. |
| `automation_runs.brief` | NULL when there was none. |
| `automation_runs.hold` | NULL or a reason from §5.2. |
| `tasks.automation_step` | The step's position. NULL counts as 0. |
| `tasks.handover` | What the task was given besides its instructions (§6.1). NULL for the owner's own tasks and one-step automations without a brief. |

**Schedule:** a fifth kind, `manual`, has no fields. `nextRun` returns `null` for it, and `next_run_at` stays NULL.

**Limits:** 1 to 6 steps. A brief is at most 4,000 characters. Every step must name the same project; the API returns 400 otherwise.

`resumed`, `unattended` and `asks_closed` now describe the run's current step. All three are reset when a step starts, so each step can be resumed once by itself, and each gives the owner 15 minutes for its first risky action.

Retention is unchanged: 200 runs per automation, and never one that is going.

## 5. Running

### 5.1 From one step to the next

`Automations` already listens for `task.updated`. When a run's current step becomes `done`:

1. If it is the last step and the agent didn't report that it is blocked, the run is done.
2. Otherwise the checks in §5.2 run in order. The first that applies sets `hold`, and nothing starts.
3. If none applies, the next step's task is created.

- The next task is created only if the run's newest task is still the finished one. This makes the move safe to repeat: a second event, a second click on Continue or a restart can't start a step twice.
- It happens after the event has reached every listener, so clients hear about the finished step first.
- Each step is a normal task. It waits in the queue, runs one per agent, and falls back between providers as now.
- Replying to an **earlier** step, after a later one has started, gets an answer but starts nothing. It doesn't change the run's `unattended` or `asks_closed`, and that task's own approvals wait for the owner without a limit.

### 5.2 Holds

| `hold` | When | Shown as |
|---|---|---|
| `blocked` | The final message starts with `BLOCKED:` (§6.2). Also applies to the last step | "Stopped at step 2: the agent couldn't go on", with its message |
| `check` | `check_after` is on | "Step 1 is ready for you to check" |
| `other_run` | Another run of this automation is going or waiting for a check | "Waiting for another run of this automation" |
| `agent_gone` | The next step's agent has been fired | "Stopped before step 3: its agent left the team" |
| `folder_missing` | The project folder is missing | "Stopped before step 3: the project folder wasn't found" |
| `could_not_start` | Creating the task failed; the error is logged | "Step 3 couldn't start" |

### 5.3 Whether a run is going

| State | When | Blocks a new run |
|---|---|---|
| Going | Any of its tasks hasn't ended, or it is between steps with no hold | Yes |
| Waiting for a check | `hold` is `check` | Yes |
| Stopped | Its current step ended without being `done`, or it has any other hold | No |
| Done | Its last step is `done` with no hold | No |

Part 1 looked only at the automation's newest task. Now every run counts, because the owner can resume an older one. A scheduled run that is blocked is skipped as `still_running`; Run now returns 409 with the reason.

A stopped run doesn't hold up the next scheduled one, as in part 1. The next run then starts with whatever the stopped one left in the folder.

### 5.4 What the owner can do

| Action | Where | Effect |
|---|---|---|
| **Stop** | The current step | The run stops there. |
| **Retry, Resume, Reply** | The current step | The step becomes the owner's and its approvals have no limit (part 1 §6.3). Any hold is cleared. When it is done, §5.1 applies again, so a step marked for checking asks again. |
| **Continue** | The run, with any hold except `agent_gone` and `ended`, or left between steps by a restart | Starts the next step. 409 if another run is going or waiting for a check, or there is no next step. |
| **End** | The run, while `hold` is `check` | The run is over and no longer blocks others. Stored as the hold `ended`. |

Continuing past `blocked` hands the agent's message to the next step like any other result.

Turning a scheduled automation off lets a run that has started go through all its steps. It only stops one whose **first** step hasn't started. Deleting is refused while any run is going or waiting for a check.

### 5.5 Restarts and sleep

At its first check after a start, the clock also looks for a run whose current step is `done`, with steps left and no hold, and starts the next step. The conditions are part 1's: the automation is on, or the run was started by hand. Interrupted and sleep-broken steps resume as in part 1 §6.2.

As in part 1, this needs the clock, so it happens only in the desktop app. Under `pnpm start` such a run shows Continue instead.

If a step finishes while the app is closing, the next one is queued and starts at the next launch.

### 5.6 A fired agent

Firing an agent named in **any** step turns the automation off at once with `agent_fired`. A run already going continues until it reaches that agent's step, then holds as `agent_gone`. That run can't go on; the owner chooses another agent and starts again.

An automation with the `manual` schedule has no on/off switch. Saving it with agents who are on the team turns it back on.

## 6. Handing work over

### 6.1 What each step receives

The first prompt is built from, in order: the project brief, the step's instructions, the handover, and the note in §6.2. The handover holds:

- **The owner's brief**, in full.
- **Earlier results:** each earlier step's number, agent and final message.
  - Each message is cut to 4,000 characters, and all of them together to 12,000. The newest is kept first, and older ones are left out with a line that says so.
- A line saying that the files are in the project folder.

It is put together once and stored in `tasks.handover`, because the first prompt is rebuilt after a restart or a switch of provider. The sizes leave room for the conversation in a provider switch, which is capped at 24,000 characters. The task's own `instructions` stay the owner's words.

Agents don't share a conversation. Nothing is committed between steps, so each agent sees the folder as the last one left it.

### 6.2 The note

One-step automations keep part 1's note. In a pipeline, a step gets:

> This is step 2 of 3 in an automated pipeline, and the owner may be away. If an action is declined, carry on without it. Another agent does the next step and sees only the project folder and your final message. End with what you did, which files you changed, and what is left to do. Don't end with a question: make a sensible choice and say what you chose. If the work can't go on, start your final message with "BLOCKED:" and give the reason.

The last step's note leaves out the sentence about another agent.

`isBlocked(message)` is a pure function. It ignores case, and any spaces or Markdown marks before the word.

**Known limit:** an agent may still end with a question, or forget to say it is blocked. The app can't tell, and the next step starts. Checking a step is the only sure guard, and the form says so.

### 6.3 Budgets

Each step has its own budget, and there is no separate cap for the run. The form shows the total for the Claude steps. As now, the dollar cap applies only to Claude; ChatGPT stops at its step limit.

## 7. In the app

### 7.1 API

| Route | Change |
|---|---|
| `POST`, `PATCH /api/automations` | 1 to 6 steps, each with `checkAfter`; `asksBrief`; the `manual` schedule |
| `POST /api/automations/:id/run` | Takes `brief`. 400 when it is asked for and missing, or sent and not asked for |
| `POST /api/automations/:id/runs/:runId/continue` | New (§5.4) |
| `POST /api/automations/:id/runs/:runId/end` | New (§5.4) |

- A run gains `brief`, `hold`, `canContinue` and `steps`: each step's agent, task, status, cost and declined count. Its `taskId`, `status` and `result` are the current step's; `costUsd` and `declined` still cover the whole run.
- `problem` also covers a run that is waiting for a check, or stopped at a hold other than `ended`. Its sentences name the step when there is more than one. The top bar dot and the tray icon follow from it.
- `/api/state` returns the tasks of each automation's newest run, instead of only its newest task. The client drops the finished tasks of older runs, not of earlier steps.

### 7.2 Automations screen

**Form**
- Steps appear as numbered cards with agent, instructions and budget. **Add a step**, **Remove**, **Move up** and **Move down** change the list. With one step it looks as it does today.
- Every card except the last has the switch "Check with me before the next step".
- One project is chosen for the whole automation.
- The schedule list gains **Only when I start it**, with "Ask me for a brief each time", which starts on.
- The form replaces the list while it is open. Leaving it with unsaved changes asks first. This fixes a known problem from part 1 that matters more with several sets of instructions.

**List:** a pipeline shows its agents in order, such as "Maya → Leo → Iris". **Run now** opens the brief box when a brief is asked for.

**Runs**
- A pipeline's run shows its brief, and each step with its agent and status. Picking a step opens its activity, as picking a run does today.
- **Continue** and **End** appear on the run when they apply, below the current step's final message.

**Ready-made pipeline:** "Design, build and test" starts by hand and asks for a brief. The owner picks the project and the three agents.

| Step | Instructions | Check |
|---|---|---|
| 1 | Read the brief and plan the work. Write the plan as a short Markdown file in designs/: what to build, how it should look and behave, and the wording to use. Don't write code. | On |
| 2 | Build what the plan in designs/ describes. Follow the way this project is already written, and run its tests if it has any. | Off |
| 3 | Check the finished work against the brief and the plan. Run the project's tests and try the main cases. Don't fix anything: list what works and what doesn't. If something important doesn't work, report that you are blocked. | – |

Step 1 is checked because correcting a plan costs far less than rebuilding the work.

### 7.3 The office

- An agent working on a pipeline step shows "Step 2 of 3" under its name tag, and in its panel with the automation's name. When zoomed out, where tags show only an emoji, it is in the tag's label.
- The client works this out from the automations it already has. `Task` doesn't change.

## 8. Units

| Unit | Job |
|---|---|
| `shared/src/schedule.ts`, `schemas.ts` | The `manual` kind; step, run and request shapes |
| `server/src/automations/automations.ts` | Create, edit, start, skip, list. Keeps its job |
| `server/src/automations/pipeline.ts` (new) | Moving a run on: checks, holds, Continue, End |
| `server/src/automations/handover.ts` (new) | Pure: `buildHandover`, `stepNote`, `isBlocked` |
| `server/src/automations/clock.ts` | Also continues runs left between steps |
| `server/src/runner/persona.ts` | First prompt includes the handover |
| `web/src/panels/automations/` | Step cards, brief box, run steps, Continue and End |

`TaskScheduler.create` takes the step's position and handover beside the run id. Nothing else in the queue changes. `desktop/` doesn't change: with a run waiting for a check no task is going, so the computer may sleep.

## 9. Testing

Tests are written first, with the fake engine and an injected clock, so they use no plan.

- **Handover:** the brief kept in full, the newest results kept first, both size limits, one-step prompts unchanged, and the handover still there after a restart and a switch of provider.
- **`isBlocked`:** plain, bold, lower case, in the middle of a message, and words such as "Unblocked:".
- **Moving on:** order, each hold and its priority, repeated events, two quick Continues, a crash after a step ends and before the next is created, and a step finishing during shutdown.
- **Owner actions:** retry then the rest follows, reply then check again, reply to an earlier step, End, Stop, and continuing an older run while another is going.
- **Part 1's rules, per step:** one automatic resume each, 15 minutes each, turning off mid-run, deleting, a fired agent in a later step, and retention.
- **Upgrade:** a v0.2.0 database with automations and runs, including one in progress.
- **API:** limits, mixed projects, brief rules and 409 cases.
- **Browser:** build the ready-made pipeline, start it with a brief, check step 1, continue, and read the result; a failed step retried; unsaved changes; the office label.
- **Packaged app:** the release check also runs a two-step pipeline on Mac and Windows.
- **Live, with the owner's OK:** one real three-step run.

## 10. Build order

1. Engine: data, handover, moving on, recovery and API.
2. Screen, office label, README and release check.

Each is its own PR into `develop`. A release follows when the owner asks for one.

## 11. Out of scope

- Branches, steps side by side, conditions, and sending work back a step automatically.
- Skipping a failed step, or starting a run from a chosen step.
- Different projects in one pipeline.
- Agents that start other agents.
- Saving the owner's own pipelines as templates.
- Walking animations for handovers.
- Starts from files, GitHub or email (part 3).
