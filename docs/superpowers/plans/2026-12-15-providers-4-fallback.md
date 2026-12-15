# Providers PR 4: Fallback Between Providers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** When a task's provider reaches its limit, the task continues on the next provider in the owner's fallback order, from a handoff prompt. When the agent's own provider resets, the task's next step goes back there. The agent's chosen provider never changes.

**Architecture:**
- **Run provider:** a task can now run on a provider other than its agent's. `tasks.run_provider` (migration 005) holds it, NULL meaning the agent's own. The scheduler uses it to pick, limit, park and go back; the runner runs on it with that provider's default model.
- **Handoff:** a pure builder turns the task's instructions, brief, timeline and the folder's uncommitted changes into the next provider's first prompt.
- **History:** a new event kind, `provider`, records "Continued on ChatGPT (Claude reached its limit)" and "Back on Claude". The owner's replies become `replied` events, so the handoff can carry them and Activity shows them.

**Tech Stack:** TypeScript, zod, better-sqlite3 migrations, Vitest, React 19, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-providers-design.md` §6, with §9 changed as below.

**Change to the spec's build order (ruling):** spec §9 put the Gemini engine and the fallback in one PR 4. The owner's Google quota is spent until about 2026-12-18, so the Antigravity check can't settle its sandbox and resume questions yet. PR 4 is therefore the fallback alone, working between Claude and ChatGPT; it already handles Gemini in the order, because Gemini is not runnable and is skipped. PR 5 is the Gemini engine, after the rerun.

## Global Constraints

- **Choosing the next provider:** the first in `providerOrder` that is not the one that just hit its limit, is runnable, is signed in, and is not limited. If none qualifies, the task waits for its provider, as today.
- **Fallback triggers:** a run that ends `waiting_for_plan` on its provider: its own limit, or parked for another run's paid overage on the same provider.
- **Handoff:** at most `HANDOFF_MAX_CHARS = 24_000` characters. It carries the instructions and brief; the conversation (owner replies, agent text, one line per action), newest kept, oldest dropped first behind a "(N earlier entries left out)" line; `git status --short` and `git diff --stat` when the folder is a git repo; and one line naming the provider before and why it stopped.
- **Going back:** at the next pump after the agent's own provider is signed in and not limited, a queued or waiting task on another provider goes back, from a handoff. A running run is never interrupted.
- **Never:** change the agent's provider; resume one provider's session on another (already enforced by the runner); start a provider that is not runnable.
- **Public repo:** no personal details in code, tests or docs. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Both providers limited:** a Claude task falls back to ChatGPT, which then hits its limit too. The task must wait (for the earlier reset), not bounce between them or fail.
2. **Gemini first in the order:** a not-runnable provider is skipped, never chosen.
3. **Going back while running:** the agent's own provider resets while the fallback run is working. The run finishes on the fallback provider; only the next step goes back.
4. **A very long task:** hundreds of events. The handoff stays under the cap, keeps the newest entries, and always keeps the instructions.
5. **A folder without git, or git failing:** the handoff says so and the run still starts.

## Tasks

### Task 1: Events and storage
- `shared/src/schemas.ts`: `TaskEventKind` gains `'replied'` and `'provider'`.
- `server/migrations/004…` already exists; add `005_task_run_provider.sql`: `ALTER TABLE tasks ADD COLUMN run_provider TEXT;`.
- `TaskRow.runProvider: string | null` (optional on insert); the task view strips it like `sessionProvider`, and exposes `runningOn: Provider | null` (shared `Task` gains `runningOn: z.string().nullable().optional()`): the run provider when it differs from the agent's.
- `reply()` appends a `replied` event with the owner's text.
- Tests: migration 005; a reply is recorded; the view shows `runningOn`.

### Task 2: The handoff builder
- `server/src/tasks/handoff.ts`: `buildHandoff(o: { instructions: string; brief: string; events: TaskEvent[]; changes: string | null; from: Provider; to: Provider; why: 'limit' | 'back'; maxChars?: number }): string` and `gitChanges(folder: string): Promise<string | null>` (`git status --short` and `git diff --stat`, 10 s timeout, null when not a repo or git fails).
- Tests: the instructions, brief and why-line are always present; replies, text and actions appear in order; with a tiny cap the newest entries stay and a "(N earlier entries left out)" line replaces the rest; `changes: null` says the folder has no git summary.

### Task 3: Falling back
- Scheduler `settings` gains `providerOrder: Provider[]`. `nextProvider(from)` applies the Global Constraints rule.
- `providerOf(t)` returns `t.runProvider ?? agent's provider`. The runner's `RunRequest` gains `provider?: Provider` and uses that provider's default model when it differs from the agent's.
- In `finish()`, a run that ends `waiting_for_plan` on provider P, unless the owner stopped it: if `nextProvider(P)` gives Q, the task is queued on Q with a handoff prompt (async: the git summary is read first), and a `provider` event "Continued on Q (P reached its limit)". Otherwise it waits, as today.
- Tests (scheduler, two fake engines): Claude limit → the task finishes on ChatGPT with a handoff prompt and the event; ChatGPT signed out → it waits; Gemini first in the order → skipped; both limited (Review Focus 1) → waits; the agent's provider is unchanged.

### Task 4: Going back
- In `pump()`, before picking: each queued or waiting task whose `runProvider` differs from its agent's provider, whose own provider is signed in and not limited, goes back: `runProvider` cleared, a handoff prompt ("back"), a `provider` event "Back on P".
- Tests: after Claude's reset the next step runs on Claude with the handoff and "Back on Claude"; a working fallback run is not interrupted (Review Focus 3).

### Task 5: The app
- Activity: a `provider` event line shows as a notice; a `replied` line as the owner's message; a task with `runningOn` shows a "Running on ChatGPT" chip (`task-running-on`).
- Agent panel header and team row: the chip when the agent's current task runs elsewhere.
- Tests: web unit for the chip text; e2e with the fake engine: a Claude task hits a scripted limit and continues on ChatGPT ("Continued on ChatGPT").

### Task 6: Final checks
- Full unit and e2e suites, a fresh whole-branch review against the Review Focus, then the PR.
