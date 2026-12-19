# Agent Office: Running on the Claude Subscription

Date: 2026-12-09. Status: design approved in chat, section by section.

## 1. Purpose

Today the real engine signs in to Claude with an Anthropic API key, and the API bills every token. The engine
has never run yet. It is locked until the owner runs the verification spike (stage 1 spec §8.4), and the spike
needs that paid key too.

The owner wants the agents to run on their own Claude subscription instead, so Agent Office never bills
anything. The owner's other agent project already works this way: it runs Claude Code signed in with a claude.ai
account, removes every API key from its environment, and refuses any call that isn't on the subscription.

Agent Office's agents already run through Claude Code, by way of the Agent SDK. This spec changes how that Claude
Code signs in. Everything else about the agents stays as it is: the tools, the approval gate, the sandbox and the
office.

### 1.1 What this changes in earlier specs

- **Stage 1 §3, Billing.** That decision ("pay-as-you-go API key; a claude.ai login is not permitted for Agent SDK
  apps") is replaced; see §3 below.
- **Stage 1 §8.4 and the spike doc's unlock conditions.** The spike and the smoke test run on the subscription.
  The checks on dollar totals become checks on Claude's usage estimate, and one condition is added (§8).
- **Stage 1 §9 and §10.** The API key leaves `/api/settings` and `config.json`. The settings view reports the
  Claude sign-in status instead (§4.3).
- **Stage 1 §11.4.** The first-run key screen goes away, and Settings loses the key field (§5).
- **Stage 1 §12.** The row "the API key is missing or invalid" becomes "not signed in, or the sign-in has
  expired" (§6.3).
- **Spec 1 (building) and spec 3 (look).** The top bar's spend pill becomes a plan-usage pill (§6.4). Agents
  waiting for the plan get a clock badge (§6.5).

## 2. Key decisions

| Topic | Decision | Why |
|---|---|---|
| How agents pay | Only through the owner's Claude subscription. The API key is removed completely. | The owner doesn't want API spend. |
| At the plan's limit | Tasks wait for the reset, then continue in the same session. There is no fallback to paid use. | Nothing can be billed. |
| Paid extra usage | Treated exactly like reaching the limit: the run stops and waits (§4.6). | Some plans can buy extra usage past the limit, and that is spending money. |
| Where the sign-in lives | In the app's own Claude Code folder (`<app home>/claude`, already used today), separate from the owner's everyday Claude Code. | Keeps the agents isolated from the owner's personal settings, hooks, MCP servers and history (stage 1 §13 items 6 and 9). |
| How to sign in | Claude Code's own login, started from a terminal command (`pnpm claude-login`). The browser finishes on Anthropic's page. | The app never sees, stores or relays the credential (§3). |
| Engine | Keep the Agent SDK `query()`. | The approval gate depends on the SDK's in-process `canUseTool` and `PreToolUse` hook. The other project's `claude -p` call has neither, and that project's agents use no tools at all. |
| Check on every run | The run stops before any work unless Claude Code reports a subscription sign-in (§4.5). | Fails closed: an API key can never be used by accident. |
| Top bar | A plan-usage pill ("Plan 42% · Week 18%") replaces the spend pill. | Dollars no longer mean anything to the owner. |
| Task budget | Kept as a size cap, measured by Claude's own API-price estimate and worded as usage, never as money. | Stops one runaway task from using up the whole allowance. |
| First-run screen | Removed. The office always opens, and the top bar says "Sign in to Claude" until there's a sign-in. | The office no longer needs anything from the owner before it can be shown. |

## 3. Policy boundaries

Anthropic's usage policy for Claude Code (code.claude.com/docs/en/legal-and-compliance) says the Pro, Max and Ultra
plan limits assume ordinary, individual use of Claude Code and the Agent SDK. Anthropic does not allow developers
to:

- offer claude.ai login inside their own products;
- route other people's requests through plan credentials;
- collect, store or intermediate claude.ai credentials or session tokens.

Sign-in must go through Anthropic's own flow. The Agent SDK overview (code.claude.com/docs/en/agent-sdk/overview)
says the same about third-party products.

Agent Office stays inside those lines:

- **One owner.** The app runs on the owner's own machine, for the owner's own work, on the owner's own
  subscription. Nobody else signs in to it, and it serves nobody else.
- **No token handling.** Agent Office never reads, stores, logs, relays or asks for a Claude credential.
  - Claude Code's own `auth login` signs in, and Claude Code keeps the credential. On macOS that is in the Keychain
    entry Claude Code keys to the app's Claude folder.
  - Agent Office only reads the sign-in status (§4.3), which contains no secret.
- **The README says so** (§9): this mode is for personal use on your own machine with your own subscription. Don't
  host Agent Office for other people.
- **Shared limits.** Agents draw from the same plan limits as the owner's everyday Claude Code use. Settings says
  this next to the concurrency setting (§6.6).

## 4. Signing in

### 4.1 Where the sign-in lives

The app already gives agents their own Claude Code folder: `paths.claudeConfigDir`, which is `<app home>/claude`
(`AGENT_OFFICE_HOME` moves it, as today). Every agent run sets `CLAUDE_CONFIG_DIR` to that folder, so the sign-in
lives there too. The folder is inside the app home, which is already one of the agents' blocked folders. No agent
can read it, and on macOS the credential isn't in it anyway.

### 4.2 The sign-in commands

There are two new root scripts. Each runs a small server script:

- **`pnpm claude-login`** runs `claude auth login --claudeai`.
- **`pnpm claude-logout`** runs `claude auth logout`.

Both scripts:

- use the Claude Code binary bundled with the Agent SDK, the same one the agents run;
- set `CLAUDE_CONFIG_DIR` to the app's Claude folder;
- build the environment the same way as agents (`agentEnv`, §4.4), so nothing from the owner's own shell setup
  leaks in;
- run in the owner's terminal with the terminal attached, so the login can open the browser and ask its own
  questions;
- print one line before starting, saying which folder they sign in to and that the browser will finish on
  Anthropic's page;
- exit with Claude Code's exit code.

The server doesn't run these. Only the owner does, from a terminal.

### 4.3 Sign-in status

The server learns the sign-in status by running the bundled binary with `auth status --json`, using the same folder
and environment.

**When it runs:**
- at start-up;
- when Settings asks for it with "Check again" (`POST /api/claude/status`);
- after any run ends with an authentication error;
- every 10 minutes while the status isn't `signed_in`.

There is at most one check in flight, with a 15 s timeout.

**What it reads.** Only these fields: `loggedIn`, `authMethod`, `email`, `subscriptionType` and `loginExpiresAt`.
It never reads or keeps anything else.

**The `claude` part of the settings view.** The view is `{ state, email, plan, expiresAt, checkedAt }`. Its state
is one of:

| State | When | What the owner sees |
|---|---|---|
| `signed_in` | `loggedIn` is true and `authMethod` is `"claude.ai"` | "Signed in as you@example.com · Max plan" |
| `signed_out` | `loggedIn` is false | "Not signed in", plus the command `pnpm claude-login` |
| `wrong_method` | Signed in some other way, for example a Console sign-in that bills the API | "This sign-in bills the API. Sign out, then sign in with your Claude subscription: `pnpm claude-logout`, then `pnpm claude-login`." |
| `unavailable` | The binary is missing or the check failed or timed out | "Couldn't check the Claude sign-in", plus "Check again" |

`email` and `plan` are shown only in Settings. They are never written to task events or logs.

### 4.4 The agents' environment

`agentEnv(claudeConfigDir)` loses its `apiKey` parameter. Otherwise it behaves as today:

- **Stripped from the server's environment:** every `ANTHROPIC_*`, `CLAUDE_*` and `CCR_*` variable, plus
  `CLAUDECODE`, `AI_AGENT` and the cloud credential variables (`OWNER_CREDENTIAL_ENV`).
- **Then set by the app:** `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`,
  `CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1` and `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`.

So these never reach an agent: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, an
`apiKeyHelper`, and the Bedrock, Vertex and Foundry switches. A unit test pins each of them (§10.1). The sandbox
and approval-gate rule that denies `ANTHROPIC_API_KEY` to subprocesses stays as defence in depth.

### 4.5 The check on every run

The scheduler starts a run only while the cached status is `signed_in`.

When the run starts, the SDK's first system message (`subtype: 'init'`) carries `apiKeySource`. If it isn't
`'none'`:

- the runner aborts the run at once, before its first model turn;
- the task ends `failed` with "Agent Office runs only on your Claude subscription. Run pnpm claude-login.";
- the status is re-checked.

`'none'` means no API key is in use. With every token and cloud variable stripped (§4.4), the only credential left
is the claude.ai sign-in.

### 4.6 Never into paid extra usage

A `rate_limit_event` whose `rate_limit_info` has `isUsingOverage` or `overageInUse` set to true means the plan's
own limit is used up and the account has started buying extra usage. The runner aborts the run at once and treats
it exactly like reaching the limit (§6.2). The task waits instead of spending.

One request may already have been counted as extra usage before that event arrives. Settings therefore advises
keeping extra usage turned off in the Claude account settings, and the README says so too.

## 5. The API key goes away

- **Settings and API.** `PUT /api/settings` no longer takes `apiKey`, and the settings view loses `apiKeySet`. The
  view gains the `claude` status (§4.3).
- **Server code.** `server/src/config/api-key.ts`, the "key rejected" flag and its pause go. So does the runner's
  key redaction.
  - In its place, every event, error and log the runner writes redacts anything that looks like an Anthropic
    secret: `sk-ant-` followed by token characters.
  - That is defence in depth. The app never holds one.
- **Removing a stored key.** At start-up, if `config.json` still has an `apiKey` field, the server rewrites the
  file without it (mode 0600, atomic rename as today). It logs one line: "Removed the stored API key: Agent
  Office now runs on your Claude subscription."
- **Messages.** `NO_API_KEY_MESSAGE` becomes `NOT_SIGNED_IN_MESSAGE`: "Sign in to Claude first: run pnpm
  claude-login."
- **Explaining errors.** `explainError` maps the SDK's `authentication_failed`, `oauth_org_not_allowed` and
  `billing_error` errors, and a "Login expired" message, to "Your Claude sign-in has expired or was refused. Run
  pnpm claude-login." Each of these also triggers a status re-check (§4.3).
- **First-run screen.** `SetupScreen` is removed. The office always opens once the state has loaded.
- **Scripts and tests.** Nothing reads `ANTHROPIC_API_KEY` any more: not the spike, not the smoke test, not the
  e2e helpers.

## 6. Limits, waiting and usage

### 6.1 Reading plan usage

The runner forwards every `rate_limit_event` to a small in-server `PlanUsage` store. It keeps:

- the latest `utilization` and `resetsAt` for each `rateLimitType` it has seen (`five_hour`, `seven_day`,
  `seven_day_opus`, `seven_day_sonnet`, …);
- `limitedUntil`, an ISO time or null;
- `updatedAt`.

The SDK sends utilization as a fraction of the window (usually 0–1, above 1 past a window). The store keeps it as a whole percentage, clamped to 0–100. `limitedUntil` is also saved in the
settings table, so a restart remembers a limit. The rest is rebuilt from the next event.

The store reaches the browser in the state snapshot and as a `plan.usage` event. The SDK's experimental
`/usage` call is not used.

### 6.2 Reaching the limit

A run has reached the limit when any of these happens:

- a `rate_limit_event` arrives with `status: 'rejected'`, or with extra usage in use (§4.6);
- an assistant message arrives with `error: 'rate_limit'` while the status is `signed_in`;
- the run ends with an error whose text is one of Claude Code's limit messages: "hit your session limit", "hit
  your weekly limit", "hit your Opus limit", "hit your Sonnet limit", "hit your limit", "usage limit" or "limit reached".

**What happens then:**

1. **The task.** It moves to a new status, `waiting_for_plan`. This is not a failure: it keeps its session id,
   and its retries and cost aren't touched.
2. **The reset time.**
   - **Normally:** `limitedUntil` becomes the reset time from the event's `resetsAt`.
   - **Otherwise from the message:** "resets 3:45pm (Europe/London)", or a trailing `|<epoch seconds>`.
   - **Failing both:** 30 minutes from now.
   - **Never shortened:** a later limit can only push `limitedUntil` later.
3. **Other tasks.** No new run starts until `limitedUntil`. Runs already in progress carry on. Each one waits too
   if it hits the limit itself.
4. **After the reset.** At `limitedUntil` the scheduler clears it. It starts the `waiting_for_plan` tasks first,
   oldest first, each resuming its own session with `RESUME_PROMPT`, then the queue as usual. If the limit is
   hit again straight away, they simply wait again.

**`waiting_for_plan` and the task rules:**
- It doesn't hold a concurrency slot, and it isn't in `ACTIVE_STATUSES`.
- Stop moves it to `stopped`.
- It isn't in `RESUMABLE_STATUSES`, because it resumes by itself.
- Its event text is "Waiting for your Claude plan · resets 3:45pm".

### 6.3 Not signed in, or the sign-in expired

While the status isn't `signed_in`, nothing new starts. Queued tasks stay `queued`. A run that fails
authentication ends `failed` with the §5 message, and the owner can resume it once they've signed in. When a
status check (Check again, or the 10-minute check) finds `signed_in`, the queue moves again.

### 6.4 The plan pill in the top bar

The spend pill (`$0.00`) becomes a plan pill:

| Situation | Text | Style | Accessible name |
|---|---|---|---|
| Signed in, with usage known | "Plan 42% · Week 18%" (the `five_hour` and `seven_day` windows) | neutral | "Plan usage: 42% of 5-hour limit, 18% of weekly limit" |
| Signed in, before any event | "Plan —" | neutral | "Plan usage: not known yet" |
| Limit reached | "Limit · resets 3:45pm" | neutral, never amber or red (those mean "waiting for you" and "alert") | "Plan limit reached, resets at 3:45pm" |
| Not signed in, wrong method or unavailable | "Sign in to Claude" | accent | "Sign in to Claude" |

- **Hover** shows each known window with its reset time.
- **Clicking the pill** opens Settings.
- **Times** are shown in the browser's local time.
- **One window known.** The unknown window shows "—" ("Plan 42% · Week —"). With neither known, the pill shows "Plan —".
- **Naming test.** The top-bar accessible-names test (look spec R18 and R19) changes on purpose for this pill.
  The Settings budget field's label also changes (§6.6). Every other control's name stays the same.

### 6.5 Agents waiting for the plan

An agent whose task is `waiting_for_plan`:

- **In the office:** sits at its desk, idle, with a small clock badge above its head. It has no tint, and its
  floor band and window wash don't change. Amber and red stay reserved for "waiting for you" and "alert".
- **In the team list and agent panel:** shows "Waiting for plan · 3:45pm".
- **Counting:** isn't counted as working in the top bar's "N working" count.

### 6.6 Task size cap and concurrency

- **What stays.** The per-task budget keeps its machinery, numbers and limits: `maxBudgetUsd`, `budget_reached`,
  "continue with more", and the default of $5 within $0.10 to $100. The cumulative-cost rule (spike ruling R42)
  stays too.
- **Settings wording.** The field is "Task size cap (API-price estimate)". Its help text: "Nothing is billed. This
  is Claude's own estimate, used to stop a runaway task."
- **Task display.** Tasks show "≈ $0.42 usage", never a charge.
- **Status label.** `budget_reached` is shown as "Reached its size cap".
- **Concurrency.** The "agents at once" setting stays (1–4, default 3). Its help text adds: "Every running agent
  uses the same Claude plan as your own Claude Code."

## 7. Fake engine

The fake engine (`AGENT_OFFICE_ENGINE=fake`) learns the new parts, so every test runs without the real binary or
the owner's plan:

- **Script steps:**
  - `{ "init": { "apiKeySource": "none" } }`. The fake sends `'none'` when a script doesn't say.
  - `{ "rateLimit": { "status": "allowed", "rateLimitType": "five_hour", "utilization": 0.42, "resetsAt": <epoch s> } }`
  - `{ "limit": { "resetsAt": <epoch s> } }`, which ends the run as a limit.
  - `{ "authError": true }`
- **Fake sign-in status:** `AGENT_OFFICE_FAKE_AUTH=signed_in|signed_out|wrong_method|unavailable`, default
  `signed_in`. Whenever the engine is fake, the status check uses this value instead of running the binary. A `<app root>/fake-auth` file holding a valid state overrides it on each check, so browser tests can switch states. The real engine always asks the binary.

## 8. The verification spike and the smoke test

- **No key.** `pnpm spike` and `pnpm test:smoke` no longer need or read `ANTHROPIC_API_KEY`. They use the app's
  Claude folder and its sign-in, and refuse to start unless `auth status` says `signed_in`.
- **The spike's setup.** It keeps its own temporary project and outside folders. Its Claude folder is the app's,
  and it blocks the app home exactly as the app does. So the oversized-output check (F5) still tests the folder
  agents really use.
- **Recorded facts.** The spike records `apiKeySource` from each run's init message, and the plan (`subscriptionType`) from the sign-in check it makes before starting. The init message carries no plan. Its leak
  check looks for any `sk-ant-` string in the report and fixture.
- **Unlock conditions** (`docs/superpowers/spikes/2026-11-30-sdk-permissions.md`):
  - The cumulative-cost condition (R42) and the "stopped runs record $0" note now talk about Claude's usage
    estimate, not money.
  - A new condition: every spike and smoke run reports `apiKeySource: 'none'`, and none reports extra usage in use.
- **Who runs them.** Only the owner, from their own terminal, after `pnpm claude-login`. They cost nothing and use
  a little of the plan. Until then the real engine stays locked (`verified: false`), as today.

## 9. README

The setup section changes from "add an API key" to:

1. sign in with `pnpm claude-login`;
2. run `pnpm spike` and `pnpm test:smoke` to unlock the real engine.

A new short section, "Runs on your Claude subscription", says:

- Agent Office runs on your own Claude subscription through Claude Code's own sign-in, and never bills the API.
- It's for your own use on your own machine. Don't host it for other people (link to Anthropic's usage policy).
- Agents share your plan's limits with your own Claude Code use.
- Keep extra usage turned off in your Claude account settings.
- At the limit, work waits for the reset.

## 10. Testing

### 10.1 Unit tests

- `agentEnv` never passes on any of these, even when the server's environment has them: `ANTHROPIC_API_KEY`,
  `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`,
  `CLAUDE_CODE_USE_FOUNDRY`, or any other `ANTHROPIC_*` or `CLAUDE_*` variable. It still sets the four app values.
- The status parser maps each `auth status` example to the right state: signed out, claude.ai, Console API key,
  bad JSON and timeout. It keeps only the five fields.
- An init message with `apiKeySource` other than `'none'` aborts the run before the first model turn. `'none'` lets
  it go on.
- A `rate_limit_event` with `rejected`, or with extra usage in use, aborts the run, moves the task to
  `waiting_for_plan` and sets `limitedUntil`.
- The reset time is read correctly from `resetsAt`, from "resets 3:45pm (Zone)", from a trailing `|epoch`, and
  falls back to 30 minutes otherwise. `limitedUntil` is never shortened.
- The scheduler:
  - starts nothing while not signed in, or while limited;
  - resumes `waiting_for_plan` tasks first, in their own sessions, at `limitedUntil`;
  - lets Stop move a waiting task to `stopped`;
  - doesn't count waiting tasks in concurrency.
- Settings rejects an `apiKey` field. A stored `apiKey` is removed from `config.json` at start-up, and the file
  stays at mode 0600.
- Event redaction removes `sk-ant-…` strings.
- The plan pill's text and accessible name are right for each row of §6.4.

### 10.2 End-to-end tests (fake engine)

- Settings shows the sign-in status and the `pnpm claude-login` command, and has no API key field. "Check again"
  updates the status.
- With fake auth `signed_out`, the office opens (no setup screen), the pill says "Sign in to Claude", and a new
  task stays queued. Switching to `signed_in` and pressing Check again starts it.
- A scripted rate-limit step updates the pill to "Plan 42% · Week 18%".
- A scripted limit:
  - the task waits, the agent shows the clock badge and the pill shows "Limit · resets …";
  - another task doesn't start;
  - once the scripted reset time passes (a short one in the script), both run.
- The top-bar names test with the new pill name, every other name unchanged.
- The existing e2e suite passes with the helpers' API key step removed.

### 10.3 Not tested automatically

The real sign-in, the real `auth status` output and real limits. The owner checks these through the spike and the
smoke test (§8).

## 11. Out of scope

- API key mode, and any paid fallback at the limit.
- Bedrock, Vertex and Foundry.
- More than one Claude account.
- Waiting separately per model limit. Any limit pauses everything until its reset.
- Signing in from the browser. Sign-in happens only through the terminal command.
- Reading the SDK's experimental usage call.
