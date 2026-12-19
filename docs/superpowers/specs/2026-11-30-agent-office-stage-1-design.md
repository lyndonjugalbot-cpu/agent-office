# Agent Office: Stage 1 Design (Engine + Basic Office)

- **Date:** 2026-11-30
- **Status:** Draft for owner review
- **Scope:** Stage 1 of 4. Each stage gets its own spec → plan → build cycle.

## 1. Purpose

Agent Office is a personal web app for one person (the owner). It shows a 3D office whose departments are staffed with AI agents hired from the open-source [agency-agents](https://github.com/msitarzewski/agency-agents) roster (MIT, ~280 persona prompts across ~20 divisions).

Agents do real work inside project folders on the owner's Mac: they read and write files, run commands and search the web. They run on the Claude Agent SDK. The server runs on the owner's Mac. A later stage adds access from the owner's phone.

**Long-term goal:** the owner gives a project brief and watches agents across departments pass the work along in the 3D office (e.g. Design → Engineering → Testing). The owner approves risky steps from a phone and ends up with real files in the project folder.

## 2. Stages

| Stage | Delivers |
|---|---|
| **1. Engine + basic office (this spec)** | Hiring, projects, single-agent tasks, live activity, approvals in the browser, basic 3D office. Mac only. |
| 2. Collaboration | Pipelines and handoffs between agents across departments, shown in the office. |
| 3. Phone | Private access over Tailscale (HTTPS), passcode, installable PWA, push notifications for approvals, touch controls, bottom-sheet panels. |
| 4. Polish | Art and animation, cost tracking per agent and project, saved pipeline templates. |

Collaboration comes before phone access because it is the core of the product and depends on a solid stage 1. Until stage 3, approvals happen in the browser on the Mac.

### 2.1 Out of scope for stage 1

- Handoffs and pipelines between agents (stage 2).
- Access from any device other than the Mac running the server; any login or passcode (stage 3).
- Push notifications (stage 3).
- Cost reporting beyond "today's estimated spend" in the top bar (stage 4).
- Multiple users.

### 2.2 Stage 1 success criteria

1. The owner hires at least 3 agents from at least 2 divisions, and their department rooms appear in the 3D office.
2. The owner creates a project that points at an existing folder, with a brief.
3. The owner gives an agent a task. Its status and current action show live in the 3D office and in the Team list, and its activity log streams.
4. An action outside the project folder, a deletion or an install creates an approval. Approve lets it run. Deny with a note returns the note to the agent.
5. A reply continues the same session with full memory. Stop cancels the task. The budget cap stops it.
6. Restarting the server mid-task marks the task `interrupted`, and Resume continues it.
7. Agents do not load the owner's personal Claude Code configuration (verified by an automated test).
8. All automated tests pass, and one real end-to-end smoke run passes.

## 3. Key decisions

| Topic | Decision | Reason |
|---|---|---|
| Agent engine | Claude Agent SDK for TypeScript (`@anthropic-ai/claude-agent-sdk`). | Claude Code's built-in tools, permissions and sessions as a library, running on the machine where the files are. Not beta. |
| Alternative: Managed Agents with a self-hosted worker | Not used. | Beta. Bills session runtime on top of tokens. Tool inputs/outputs pass through Anthropic's servers and session history is stored there until deleted. More moving parts (worker, environment key). |
| Alternative: Messages API with our own tools | Not used. | It would rebuild and re-secure what Claude Code already provides. |
| Billing | Pay-as-you-go Anthropic API key (`ANTHROPIC_API_KEY`). | A claude.ai subscription login is not permitted for Agent SDK apps. |
| Models | `claude-opus-5-5` by default. Each hired agent can be switched to `claude-sonnet-5-5` or `claude-haiku-5-5`. | The owner chooses per agent whether quality or cost matters more. |
| Language and runtime | TypeScript throughout, Node 22 or newer, pnpm workspace. | One language across server and client. |
| Server | Fastify (`@fastify/websocket`, `@fastify/static`) in one long-running Node process. | Agents run for minutes and stream events, which a long-lived server handles more simply than a serverless-style framework. |
| Storage | SQLite via `better-sqlite3`, one file in `~/.agent-office/`. | A single file, no database server, outside every project folder. |
| Web client | Vite, React, React Three Fiber with drei, Zustand for client state, Tailwind for the 2D panels. | |
| Validation | Zod schemas in a `shared` package, used by both server and client. | |
| Tests | Vitest for logic and server code. Playwright for browser flows. | |
| Network (stage 1) | The server binds to `127.0.0.1` only. | No login exists until stage 3. |

## 4. Architecture

```
 Browser on the Mac                           Agent Office server (Node, on the Mac)
 ┌──────────────────────────┐                ┌───────────────────────────────────────────────┐
 │ 3D office (React Three)  │  REST + live   │ Roster     local clone of agency-agents       │
 │ Panels: hiring, projects,│◄──────────────►│ Store      SQLite in ~/.agent-office/         │
 │ agent panel, approvals,  │  WebSocket     │ Scheduler  task lifecycle, queue, limits      │
 │ team list, top bar       │                │ Runner     Agent SDK sessions                 │
 └──────────────────────────┘                │ Gate       allow / ask / block for each call  │
                                             │ Approvals  pending asks, awaits the owner     │
                                             │ Events     bus → WebSocket                    │
                                             └───────────────┬────────────────┬──────────────┘
                                                Claude API (API key)   Project folders on disk
```

The server holds the true state. The browser holds none of it: on connect or reconnect it fetches a snapshot, then applies live events. Closing the browser never stops work that is in progress.

### 4.1 Units

Each unit has one job and can be tested on its own.

| Unit | Job | Interface | Depends on |
|---|---|---|---|
| `server/roster` | Keep a local clone of agency-agents and parse its agent files. | `listAgents(filter)`, `getAgent(slug)`, `update()` | git, filesystem |
| `server/store` | Persist settings, team, projects, tasks, events and approvals. Run migrations. | Typed repository functions per table | SQLite |
| `server/gate` | Classify one tool call as allow, ask or block. | `classify(call, ctx) → { decision, rule, reason, summary }`. A pure function; path resolution is injected. | — |
| `server/approvals` | Turn an `ask` into a pending approval and wait for the owner's decision. | `request(taskId, call, classification) → Promise<Decision>`, `resolve(id, decision, note?)`, `cancelAllPending()` | store, events |
| `server/runner` | Run one agent on one task in one folder. Turn SDK messages into office events. | `start(task)`, `reply(taskId, text)`, `stop(taskId)`, `resume(taskId, opts)` | `AgentEngine` adapter, gate, approvals, events |
| `server/runner/engine` | `AgentEngine` adapter around the Agent SDK `query()`, plus a fake engine that replays scripted message streams and sends its simulated tool calls through the real gate. | `run(params) → AsyncIterable<EngineMessage>`, `abort()` | Agent SDK (real) / none (fake) |
| `server/tasks` | Task lifecycle, concurrency limit, FIFO queue, restart recovery. | `create`, `stop`, `resume`, `reply`, `onRunnerExit` | store, runner, events |
| `server/events` | In-process event bus, broadcast over WebSocket. | `emit(event)`, `subscribe(fn)` | — |
| `server/api` | REST and WebSocket endpoints, Zod validation, origin and host checks. | HTTP (§9) | all server units |
| `web/state` | Client store, fed by the REST snapshot and WebSocket events. | Zustand store | API |
| `web/office3d` | Floor plan, rooms, desks, agents, status visuals, camera. | Props from `web/state` | React Three Fiber, drei |
| `web/panels` | Hiring screen, projects screen, agent panel, approvals, team list, top bar, setup and settings. | `web/state` plus API calls | API |
| `shared` | Zod schemas and TypeScript types for the API and events. | Imports | Zod |

## 5. Roster and hiring

### 5.1 Roster

- On first run, clone `https://github.com/msitarzewski/agency-agents` into `~/.agent-office/roster/agency-agents`.
- **Update roster** runs `git pull --ff-only`. On failure (for example offline), keep the existing copy and show a notice.
- **What counts as an agent file:** a `.md` file inside a division folder listed in the repo's `divisions.json`, whose YAML front matter has at least `name` and `description`. Everything else is skipped: READMEs, strategy, examples, integrations and scripts.
- **Parsed fields:**
  - `slug`: the file name without `.md`
  - `name`, `description`, `emoji`, `color`, `vibe`
  - `division`: from the folder
  - `persona`: the Markdown body

### 5.2 Hiring

- **Hiring screen:** the owner browses or searches roster cards grouped by division, reads the full persona and hires an agent.
- **Hire form:**
  - nickname (defaults to the roster name)
  - model (defaults to `claude-opus-5-5`)
  - optional extra instructions
- **Persona snapshot:** hiring saves a copy of the persona text together with a content hash. Persona text becomes instructions for an agent that has file access, so it never changes silently.
- **Persona updates:** when a roster update changes a hired agent's persona, the agent shows "update available". The owner can view a diff and accept or ignore it.
- **Firing:** allowed only when the agent has no queued or active task. Its past tasks stay in history.
- **Departments:** a department is a division with at least one hired, non-fired agent. Desks are numbered in hire order within each department.

## 6. Projects and tasks

### 6.1 Projects

- A project is a name, an absolute folder path (which must exist and be a directory), and a brief in free text (may be empty). Every agent working on the project receives the brief.
- **Choosing the folder:** the owner uses a server-provided folder browser. It lists directories only, starts in the home folder, and can also navigate to `/Volumes`.
- **Git warning:** if the folder has no `.git`, the project shows a warning: "Agents' changes can't be undone." It offers **Set up git**, which runs `git init` in the folder. Git is never required.
- **Missing folder:** if the folder disappears (for example, an external drive is unplugged), the project shows "folder not found" and its tasks cannot start.

### 6.2 Tasks

- A task is one hired agent, one project, the owner's instructions, and a budget.
  - The budget defaults to $5.00 and is editable per task.
  - The global default budget lives in settings.
- **One task per agent:** an agent has at most one task in `working` or `waiting_for_you` at a time. Further tasks for that agent wait in the queue. This keeps the desk metaphor and the 3D status unambiguous.
- **Concurrency limit:** at most N tasks are active (`working` or `waiting_for_you`) at once. N defaults to 3; settings allow 1–4. Other tasks wait in a FIFO queue.

States:

```
queued ──► working ◄──► waiting_for_you
working ──► done | failed | stopped | budget_reached | interrupted
done | failed | stopped | budget_reached | interrupted ──► queued   (reply / retry / continue / resume)
```

- **`waiting_for_you`:** the task has at least one pending approval.
- **Reply:** resumes the same SDK session using the stored session ID, with the owner's text as the prompt.
- **Retry and Resume:** resume the stored session with the prompt "Continue the task from where you stopped."
- **Continue with +$X:** raises the task's budget by X, then resumes.
- **Stop:** aborts the run and moves the task to `stopped`.

## 7. Agent runner

Each run calls the SDK's `query({ prompt, options })` with these options:

| Option | Value | Purpose |
|---|---|---|
| `cwd` | The project folder | The agent works there. |
| `systemPrompt` | `{ type: "preset", preset: "claude_code", append: <persona block> }` | Keeps Claude Code's tool guidance and built-in safety, and adds the role. |
| `settingSources` | `[]` | Load no user, project or local Claude Code settings, CLAUDE.md, rules, skills, agents or hooks. |
| `strictMcpConfig` | `true` | Load none of the owner's connected MCP servers or connectors. |
| `env` | `{ ...process.env, ANTHROPIC_API_KEY, CLAUDE_CONFIG_DIR: "~/.agent-office/claude", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" }` (`~` expanded) | Keeps sessions, config files and memory out of the owner's `~/.claude`. |
| `model` | The hired agent's model | |
| `permissionMode` | `"default"` | Calls that need permission reach the gate. |
| `hooks.PreToolUse` | The gate's hook (§8.3) | Enforces `block` in every permission mode. |
| `canUseTool` | The gate's approval handler (§8.3) | Allows calls or turns them into approvals. |
| `disallowedTools` | The SDK's subagent-spawning tool | In stage 1, one agent is one visible worker. |
| `maxBudgetUsd` | The task's budget minus what earlier runs of this task already spent | Spending cap across the whole task, based on the SDK's own cost estimate. A task's `cost_usd` is the sum of each run's `total_cost_usd`. |
| `abortController` | One per task | Stop. |
| `resume` | The stored session ID | Reply, retry, resume, continue. |
| `sandbox` | The macOS sandbox, configured to limit Bash writes to the project folder | Enforcement at the operating-system level (§8.4). |

**Persona block**, appended to the system prompt, in this order:

1. The persona snapshot.
2. The owner's extra instructions for this agent, if any.
3. The office rules:
   - "You are `<nickname>` in the `<department>` department, working for one person."
   - "Work only inside the project folder unless told otherwise."
   - "When you finish, end with a short summary of what you did and which files you changed."

**User prompt on the first run:** the project brief, followed by the task instructions.

**SDK messages → office events:**

| SDK message | Event kind | Shown as |
|---|---|---|
| Assistant text | `said` | The agent's message in the activity log. |
| Tool use | `action` | One line, e.g. "Edited src/App.tsx (+12 −3)", "Ran `pnpm test`", "Searched the web for …". Also drives the agent's speech bubble in 3D. |
| Tool result with an error | `action_failed` | One line with the error's first line. |
| Approval created or resolved | `approval` | An inline approval card. |
| Result message | `finished` | Outcome, `total_cost_usd` (an estimate), `num_turns`, `duration_ms`. Subtype `error_max_budget_usd` maps to `budget_reached`. |

The `session_id` from the SDK's init or result message is stored on the task as soon as it is seen.

## 8. Approval gate

### 8.1 Classification

`classify(call, ctx)` is a pure function.

- **`ctx`:**
  - the project folder (real path)
  - the blocked roots: `~/.agent-office` and `~/.claude`
  - the home folder
- **Path resolution:**
  - expand `~` and resolve relative paths against the working directory
  - normalise `..`
  - resolve symlinks, using the real path of the nearest existing ancestor for files that don't exist yet
- **"Inside the project":** the resolved path equals the project's real path or is under it.

Rules (the first match wins):

| # | Condition | Decision |
|---|---|---|
| 1 | Any path argument resolves under a blocked root | block |
| 2 | A file tool (read, write, edit, glob, grep, notebook edit) with every path inside the project | allow |
| 3 | A file tool with any path outside the project | ask |
| 4 | Web search or web fetch | allow |
| 5 | Bash: the command does not parse; or it uses `eval`, `source`, `exec`, backticks or `$( )`; or it pipes into a shell (`\| sh`, `\| bash`, `\| zsh`); or it uses `sudo` | ask |
| 6 | Bash deletion: `rm`, `rmdir`, `unlink`, `trash`, `find … -delete`, `git clean`, `git reset --hard`, `git checkout -- …`, `git restore` | ask |
| 7 | Bash install or download-and-run: `npm`/`pnpm`/`yarn`/`bun` with `install`/`i`/`add`; `npx`, `pnpm dlx`, `bunx`; `pip`/`pipx`/`uv`/`poetry` with `install`/`add`; `brew`; `gem install`; `cargo install`; `go install` | ask |
| 8 | Bash publish: `git push`; `npm publish`/`pnpm publish`; `gh` commands that create or change anything | ask |
| 9 | Bash: any path argument, output redirection target, or `cd` target outside the project | ask |
| 10 | Any other Bash command | allow |
| 11 | Any other tool | ask |

Every classification carries:
- `rule`: the rule number
- `reason`: a technical reason
- `summary`: a plain-English sentence for the owner, e.g. "Vid wants to install a package: `npm install sharp`."

### 8.2 Approvals

- **Record:** an approval stores the task, the tool name, the tool input, the summary, the rule and a status (`pending` / `approved` / `denied` / `cancelled`).
- **Waiting:** while an approval is pending, the task is `waiting_for_you` and the agent's desk shows the amber flag. Approvals never time out.
- **Approve:** the call runs.
- **Deny:** the agent receives the owner's note, or "The owner denied this action." if there is no note.
- **Restart:** a server restart cancels pending approvals. After the task is resumed, the agent requests again if it still needs to.

### 8.3 Wiring into the SDK

- **`PreToolUse` hook:** when `classify` returns `block`, deny with the reason. Hook denials apply in every permission mode.
- **`canUseTool`:**
  - `allow`: return `{ behavior: "allow" }`.
  - `ask`: create an approval, set the task to `waiting_for_you` and await the decision. Approve returns `allow`; deny returns `{ behavior: "deny", message }`.
  - `block`: return a deny.

### 8.4 Verification spike (the first build step)

The first build step runs the real SDK against a throwaway folder to confirm two things.

1. **Which tool calls reach `canUseTool`** in `default` mode with `settingSources: []`.
   - If a call class that `classify` marks as `ask` never reaches `canUseTool`, the `PreToolUse` hook handles that class instead: it awaits the approval itself, with the hook's timeout raised to cover human response time.
   - If the hook cannot wait that long, that class is blocked.
2. **Whether the `sandbox` option limits Bash writes** to the project folder on macOS.
   - If it doesn't, rule 10 changes from allow to ask (every command asks) until a working OS-level boundary exists.

**Known limitation:** Bash classification is best effort. A program that a command runs can touch paths the command never names. The OS sandbox is the real boundary for writes. The classification rules mainly decide what to ask about.

## 9. Server API

All endpoints use JSON validated with Zod schemas from `shared`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/state` | Snapshot: team, projects, active and queued tasks, pending approvals, a settings summary, today's estimated spend. |
| GET | `/api/roster?q=&division=` | Roster cards. |
| GET | `/api/roster/:slug` | One roster agent, including its persona. |
| POST | `/api/roster/update` | Pull the latest roster. |
| POST | `/api/team` | Hire: `{ slug, nickname?, model?, extraInstructions? }`. |
| PATCH | `/api/team/:id` | Edit nickname, model or extra instructions. |
| GET | `/api/team/:id/persona-diff` | Diff between the snapshot and the roster's current persona. |
| POST | `/api/team/:id/persona-update` | Accept the roster's current persona. |
| DELETE | `/api/team/:id` | Fire. |
| GET | `/api/fs/dirs?path=` | Folder browser (directories only). |
| POST | `/api/projects` | Create: `{ name, folderPath, brief? }`. |
| PATCH | `/api/projects/:id` | Edit name, brief or folder. |
| POST | `/api/projects/:id/git-init` | Run `git init` in the project folder. |
| GET | `/api/tasks?projectId=&agentId=` | Task list. |
| POST | `/api/tasks` | Create: `{ agentId, projectId, instructions, budgetUsd? }`. |
| GET | `/api/tasks/:id` | Task plus its events. |
| POST | `/api/tasks/:id/reply` | `{ text }`. |
| POST | `/api/tasks/:id/stop` | Stop. |
| POST | `/api/tasks/:id/resume` | Retry, resume or continue: `{ extraBudgetUsd? }`. |
| POST | `/api/approvals/:id` | `{ decision: "approve" \| "deny", note? }`. |
| GET, PUT | `/api/settings` | API key (write-only; reads return only "set" or "not set"), default budget, concurrency limit. |

**WebSocket `/ws`**, server to client: `task.updated`, `task.event`, `approval.created`, `approval.resolved`, `team.updated`, `project.updated`, `roster.updated`, `settings.updated`. After reconnecting, the client fetches `/api/state` again.

**Security in stage 1:**
- **Bind address:** the server binds to `127.0.0.1`.
- **Host check:** requests whose `Host` is not `localhost:<port>` or `127.0.0.1:<port>` are rejected. This guards against DNS rebinding.
- **Origin check:** requests with an `Origin` other than the app's own are rejected, and so are WebSocket upgrades. This stops other websites open in the browser from driving agents.
- **Content type:** requests that change state must use `Content-Type: application/json`.
- **API key:** never sent to the browser.

## 10. Data model

All data lives in `~/.agent-office/office.db`. Migrations are numbered SQL files, applied at startup.

| Table | Columns |
|---|---|
| `settings` | `key` (PK), `value` |
| `hired_agents` | `id`, `roster_slug`, `division`, `nickname`, `emoji`, `color`, `model`, `persona_snapshot`, `persona_hash`, `extra_instructions`, `desk_index`, `hired_at`, `fired_at` (null while employed) |
| `projects` | `id`, `name`, `folder_path`, `brief`, `created_at` |
| `tasks` | `id`, `project_id`, `agent_id`, `instructions`, `status`, `budget_usd`, `cost_usd`, `session_id`, `error`, `created_at`, `started_at`, `finished_at` |
| `task_events` | `id`, `task_id`, `seq`, `at`, `kind`, `summary`, `detail_json` |
| `approvals` | `id`, `task_id`, `tool_name`, `input_json`, `summary`, `rule`, `status`, `note`, `created_at`, `resolved_at` |

Other files in `~/.agent-office/`:
- `config.json`: the API key, file mode `0600`
- `roster/`: the agency-agents clone
- `claude/`: the agents' SDK config directory and sessions

## 11. 3D office and screens

> **Superseded in part:** the 3D office (§11.1, §11.3, §11.5 and the look in §11.2) is replaced by the [pixel office design](2026-12-04-pixel-office-design.md). §11.4 panels still apply.

### 11.1 Floor plan and look

- **Style:** low-poly, built from simple shapes with shared geometries and materials. No 3D model files.
- **Lobby:** at the front of the floor. It holds the hiring desk, which opens the hiring screen, and the project board, which opens the projects screen.
- **Department rooms:**
  - laid out in a grid two rooms wide, ordered as in the roster's `divisions.json`
  - floors tinted with the division's colour, with a sign naming the department
  - fixed room width; room depth grows in rows of 4 desks
- **Agents:**
  - a simple figure at a desk, tinted with the agent's colour
  - the agent's emoji and nickname float above it

### 11.2 Status visuals

| Status | Visual |
|---|---|
| Idle (no active task) | Seated, monitor dim. |
| `queued` | Seated, small clock icon. |
| `working` | Monitor glows, subtle typing motion. A speech bubble shows the latest `action` summary. |
| `waiting_for_you` | Pulsing amber ⚑ above the agent. |
| `done` | Green tick for 10 seconds, then idle. |
| `failed`, `budget_reached`, `interrupted` | Red marker until the owner opens the task. |
| `stopped` | Back to idle. |

### 11.3 Camera

- **Overview (the default):** a perspective camera at roughly a 45° pitch, framing every room like a dollhouse.
- **Rotate and zoom:** dragging rotates the view up to ±45°. Scroll or pinch zooms between set limits.
- **Room view:** tapping a room flies the camera in over about 600 ms with easing, framing that room. **Overview** flies back out.
- **Agents:** tapping an agent opens the agent panel.

### 11.4 Panels

The panels are flat 2D screens drawn over the 3D view.

- **Top bar:** the current project selector, the number of agents working, pending approvals (⚑ with a count) and today's estimated spend. Today's spend is the sum of `total_cost_usd` for every run that finished since local midnight. Costs of runs still in progress are added when those runs finish.
- **Agent panel** (on the right):
  - **Task:** pick a project and write instructions.
  - **Activity:** the live log. Tool steps are folded into one line each, and approval cards appear inline with Approve and Deny (with an optional note).
  - **History:** past tasks; open one to read its log or reply to it.
  - **Profile:** persona, model, extra instructions, Fire, and persona-update review.
- **Hiring screen:** roster cards grouped by division, search, the full persona text and the hire form.
- **Projects screen:** the list of projects, create and edit with the folder browser, the git warning and Set up git.
- **Approvals list:** every pending approval across all agents.
- **Team list:** a plain 2D list of every hired agent with its status and current action. Clicking an agent opens its agent panel. It is a fast way to find someone, and the fallback whenever 3D is awkward.
- **Setup and Settings:** first-run API key entry and roster clone; afterwards, API key replacement, default budget, concurrency limit and roster update.

### 11.5 Performance

- **Target:** 60 fps on an Apple-silicon Mac with 40 hired agents.
- **Techniques:** instancing for desks and chairs, and no real-time shadows in stage 1.

## 12. Error handling

| What happens | What the owner sees | Recovery |
|---|---|---|
| Claude API error, overload or network drop (after the SDK's own retries) | Task `failed`, with a plain-English reason | **Retry** resumes the session. |
| The SDK process crashes | Task `failed`, with "the agent process stopped unexpectedly" | **Retry**. |
| The budget cap is reached | Task `budget_reached` ($X.XX) | **Continue with +$X**. |
| The server restarts or the Mac sleeps mid-task | On startup, tasks found in `working` or `waiting_for_you` become `interrupted`, and their pending approvals are cancelled | **Resume**. |
| The project folder is missing | Project shows "folder not found"; tasks can't start | Reconnect the drive or relink the folder. |
| The API key is missing or invalid | The setup screen instead of the office | Enter a new key. |
| A roster clone or update fails | Existing copy kept, plus a notice. On first run, the hiring screen explains that the roster could not be downloaded. | Try again. |
| The browser disconnects | A "reconnecting…" banner | Automatic reconnect, then a fresh snapshot. |

## 13. Testing

New code is written test-first. **Vitest** covers logic and server code; **Playwright** covers browser flows. Every test except the smoke run uses the fake engine and makes no API calls.

1. **Gate.** A table-driven suite: each tool call has an expected decision and rule. It covers:
   - `../` escapes, `~`, absolute paths
   - symlinks that point outside the project
   - new files under symlinked folders
   - every deletion, install and publish form in §8.1
   - subshells, `eval` and piping to a shell
   - redirection targets
   - attempts to reach `~/.agent-office` or `~/.claude`
2. **Verification spike** (§8.4). Run once with the real SDK at the start of the build, and kept as an opt-in test.
3. **Roster parser.** Run against a pinned fixture copy of real agency-agents files, including files that must be skipped.
4. **Task lifecycle.** Every state transition, the per-agent single-task rule, the concurrency limit and queue, and restart recovery.
5. **Runner with the fake engine.** Event normalisation, approvals end to end (approve, and deny with a note), Stop, budget reached, reply and resume using the session ID.
6. **Isolation.** With a temporary `HOME` that contains a `~/.claude/CLAUDE.md` holding a marker phrase, check that the SDK options produced by the runner load no setting sources, and that the opt-in real run never shows the marker.
7. **API.** Validation errors, host and origin rejection, and that the API key never appears in any response.
8. **Browser flows (Playwright).**
   - first-run setup
   - hire → the room appears
   - create a project
   - give a task → the status shows in 3D and in the Team list
   - approve and deny
   - stop
   - reconnect
9. **Smoke run (opt-in, real API).** `claude-haiku-5-5` on a throwaway folder, with a task that creates one file and asks to run one install command. It costs a few cents and runs only when explicitly requested.

## 14. Repository layout and commands

```
agent-office/
  package.json              # pnpm workspace root
  pnpm-workspace.yaml
  shared/src/               # Zod schemas and types
  server/src/
    roster/ store/ gate/ approvals/ runner/ tasks/ events/ api/
  server/migrations/        # numbered SQL files
  server/test/fixtures/     # pinned agency-agents sample
  web/src/
    state/ office3d/ panels/
  web/e2e/                  # Playwright
  docs/superpowers/specs/
```

- `pnpm dev`: runs the server and the Vite dev server together.
- `pnpm start`: builds the web client, and the server serves it at `http://localhost:7420`.
- `pnpm test`: runs the Vitest suites.
- `pnpm test:e2e`: runs Playwright.
- `pnpm test:smoke`: runs the opt-in real-API smoke test.
