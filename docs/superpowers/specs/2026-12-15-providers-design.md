# More providers: ChatGPT and Gemini subscriptions

**Status:** design, awaiting the owner's review.
**Goal:** an agent can run on the owner's ChatGPT or Gemini subscription as well as on Claude. The provider is chosen per agent. When a provider hits its usage limit, the agent's task falls back to the next provider in an order the owner sets.

## 1. What the owner asked for

- **Providers:** add a ChatGPT subscription and a Gemini subscription next to the existing Claude subscription.
- **Choosing one:** per agent. Each agent picks its provider and model at hire, and can change them in its panel. One office can mix all three.
- **Limits:** when an agent's provider hits its usage limit, the task falls back to another provider instead of waiting.
- **Fallback order:** the default is Claude, then ChatGPT, then Gemini. The owner can rearrange it in Settings.
- **Safety:** ChatGPT and Gemini agents act sandboxed. They can edit files and run commands only inside the task's project folder, with no network, and get no approval cards. Every action shows in their activity afterwards.

## 2. Ground rules carried over

- **Subscriptions only.** No API keys for any provider, as the Claude engine already enforces (it refuses a run whose credential is not the sign-in). A run that reports an API key or other paid-per-use credential is refused, with the same message style as Claude's refusal.
- **Official tools only.** Each provider is driven by its own company's agent tool, signed in with the owner's account:
  - **Claude:** the Claude Agent SDK (today's engine, unchanged).
  - **ChatGPT:** OpenAI Codex through `@openai/codex-sdk`, which drives the `codex` CLI. Codex is included in ChatGPT plans and signs in with the ChatGPT account.
  - **Gemini:** Antigravity CLI (`agy`). Gemini CLI stopped serving personal accounts, including Google AI Pro and Ultra, on 18 June 2026; Antigravity CLI replaces it. It is run headless (`-p`) with streamed JSON output.
- **No real provider calls in tests.** The unit and browser suites use recorded event streams and the existing fake engine.
- **Sign-in is the owner's.** Logging in to any provider is done by the owner, through that tool's own login, as with `pnpm claude-login` today. Agents never see credentials.

## 3. Unknowns settled by the first PR

Public sources disagree on, or don't document, some of the details below. PR 1 (section 9) settles them on the owner's Mac, with the owner's sign-ins, and records the answers in `docs/superpowers/specs/2026-12-15-providers/findings.md`. Later PRs build only from those findings.

For each of `codex` and `agy`:
1. **Run headless and stream events:** the exact command or SDK call, and the event types with their fields.
2. **Detect the credential:** how a run shows whether it used the subscription sign-in or an API key.
3. **Detect the limit:** the event or error that means "usage limit reached", and whether it gives a reset time.
4. **Sandbox:** the options that keep writes inside the working folder and turn off network.
5. **Continue a conversation:** whether a later run can resume the same conversation (Codex threads; `agy --continue` or a session id).
6. **List models:** which model ids each tool accepts on a subscription.
7. **Check sign-in status:** a command that answers "signed in, and with what" without starting a run.

**If a tool can't be sandboxed** (item 4 has no answer), that provider is shown in Settings as unavailable, with a note saying why. No agent can use it until a later version can sandbox it.

## 4. Data

- **`PROVIDERS = ['claude', 'chatgpt', 'gemini']`** in `shared/src/constants.ts`, with `Provider` as its type.
- **Models per provider:**
  - `MODELS` becomes a map from provider to its model ids.
  - Claude keeps today's three models.
  - ChatGPT's and Gemini's lists come from findings item 6.
  - Each provider has a default model.
- **Agents:**
  - An agent gains `provider`.
  - Its `model` must be one of that provider's models; the schema checks the pair.
  - Existing agents get `provider: 'claude'` on migration.
  - `HireBody` and `EditAgentBody` take an optional `provider`. Changing it without a `model` takes that provider's default.
- **Settings:** `providerOrder: Provider[]`, a permutation of all three, defaulting to `['claude', 'chatgpt', 'gemini']`.
- **Task runs:** each run records the provider it ran on, so history can show "continued on ChatGPT".

## 5. Server

- **Provider status** (`server/src/providers/`):
  - One module per provider answers three questions:
    - `available()`: is the tool installed and runnable;
    - `signIn()`: signed in, signed out, wrong method or unavailable (today's `CLAUDE_STATES`);
    - `limit()`: limited, and until when, if known.
  - Claude's existing `claude/` code becomes the Claude module behind this interface.
  - The Settings snapshot carries all three statuses.
- **Engines:**
  - `ClaudeEngine` is unchanged.
  - **`CodexEngine`** uses `@openai/codex-sdk`. It runs in the task's folder with the sandbox from findings item 4 and keeps one thread per task for resume.
  - **`AntigravityEngine`** spawns `agy` with the headless and stream flags from findings item 1, under the same sandbox. It continues the task's conversation if findings item 5 allows; otherwise each run starts from a handoff (section 6).
  - Both new engines translate their events into the existing `EngineMessage` kinds, so the activity log, speech bubbles and task history work unchanged.
  - They report no cost. Their run ends with `costUsd: 0`.
- **The runner:**
  - It picks the engine by the agent's provider.
  - For ChatGPT and Gemini, `permissions` is never consulted, since nothing asks. The approval queue stays Claude-only.
- **Turn cap:** a ChatGPT or Gemini task stops at `PROVIDER_TURN_CAP` turns, in place of the dollar budget, which needs a cost. The cap is a shared constant, default 60. A capped task ends as `budget_reached` and can be resumed with more turns.
- **Limits per provider:** the scheduler's plan-limit hold (`plan.limit`, the reset timer, `parkOthers`) is kept per provider. A limit on ChatGPT parks or waits only ChatGPT runs.

## 6. Fallback

- **When it triggers:** a run ends as `waiting_for_plan` (its provider's limit), or with paid overage, which today parks the other runs.
- **Choosing the next provider:** the first one in `providerOrder` that isn't the one that just hit its limit, is available, is signed in and is not limited.
  - The task's next run goes to that provider, using that provider's default model.
  - If none qualifies, the task waits, as today.
- **The handoff:** a conversation can't move between companies, so the next provider's first run starts from a prompt the server builds from:
  - the task's instructions and the project brief;
  - the conversation so far: the owner's messages and replies, and the agent's text. Tool calls are summarised as one line each (the tool and its target). The newest turns are kept, and the oldest are summarised first, to fit `HANDOFF_MAX_CHARS` (default 24,000);
  - the uncommitted changes in the project folder (`git status --short` and `git diff --stat`). The full diff is left out; the new agent can read the files itself;
  - one line saying which provider worked on it before and why it stopped.
- **Going back:**
  - When the agent's own provider resets, the task's next step runs there again.
  - "Next step" means the next run after the current one ends. A running run is never interrupted to switch back.
  - The return also starts from a handoff, unless the own provider can resume its earlier conversation. In that case the handoff is added as the new user turn.
- **What the owner sees:**
  - The task's history shows "Continued on ChatGPT (Claude reached its limit)" and "Back on Claude".
  - The agent's card shows the provider it is running on now.
  - Fallback never changes the agent's chosen provider.

## 7. Web

- **Hire screen:** a provider choice (Claude, ChatGPT or Gemini) above the model choice. A provider that's unavailable or signed out is shown greyed out, with the reason. The model list follows the provider.
- **Agent panel:** provider and model can be changed. The change applies from the agent's next run.
- **Settings, providers section:** one card per provider, showing:
  - whether it's installed and signed in, and what plan;
  - whether it's limited, and until when;
  - the command to run to sign in, with a Check again button. Today's Claude card becomes the first of the three.
  - Below the cards, the fallback order is a short list. It can be reordered by dragging, with up and down buttons as the keyboard-accessible way, and is saved as you change it.
- **Activity:**
  - Tool actions from ChatGPT and Gemini agents show in the activity log like Claude's, with a small "sandboxed" tag in place of an approval.
  - Each run's provider shows in the task history.

## 8. Errors

- **Tool not installed:** the provider shows as unavailable; it can't be chosen at hire and is skipped by fallback. Agents already on it wait, with "ChatGPT isn't installed on this Mac".
- **Signed out or wrong method:** that provider's sign-in hold, like Claude's today. Fallback skips it.
- **The tool's process dies or emits something unreadable:** the run fails with the tool's last error text, as a Claude crash does today. A single malformed event is logged and skipped. The run fails only if the tool exits without a result.
- **A sandbox option is rejected by a newer tool version:** the run fails and is not retried without the sandbox. The provider is marked unavailable with the tool's message.

## 9. Build order

Four PRs, each into develop:

1. **Tool check (findings).** A small script, run by the owner, that drives each tool with a harmless prompt in a throwaway folder and writes down the answers to section 3. It records event samples as test fixtures, with no personal details or session ids. Like `pnpm spike` today, Claude never runs it; the owner does.
2. **Providers in the app.** The data (section 4), provider status, the Settings section and fallback order, and the Hire and panel choices. Only Claude can actually run; the others show as "coming soon" until their engine lands.
3. **ChatGPT engine.** `CodexEngine`, the turn cap, and per-provider limits.
4. **Gemini engine and fallback.** `AntigravityEngine`, the handoff, choosing the next provider, and going back.

## 10. Testing

- **Engine translation:** recorded event streams from PR 1 are fed through each engine's translator and checked against the expected `EngineMessage` list. That covers text, tool use, tool results, errors, results, limit events, and API-key refusals.
- **Fallback choice:** a table test covering order, signed-out providers, limited providers, unavailable providers, all limited, and going back.
- **Handoff:** the size cap is held, the newest turns are kept, tool calls are summarised to one line, and the git summary is included.
- **Migration:** existing agents get `claude`, and a mismatched pair (a ChatGPT model on Claude) is rejected.
- **Browser tests:** they use the fake engine with a provider field. The Hire provider choice, the Settings cards and the reordering are tested, along with a fake limit that shows "Continued on ChatGPT".

## 11. Out of scope

- API-key billing for any provider.
- Approval cards for ChatGPT and Gemini actions.
- Moving a live conversation between providers in the middle of a run.
- Cost tracking for ChatGPT and Gemini subscriptions.
- Other providers. The provider-status and engine interfaces leave room for them.
