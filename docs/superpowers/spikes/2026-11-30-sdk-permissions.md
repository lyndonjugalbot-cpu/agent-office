# Agent SDK permissions spike (spec §8.4)

**Status: not run yet.** The owner chose to defer the real-API run. `server/src/gate/findings.ts`
keeps its conservative defaults (`verified: false`) and `server/test/gate/findings.test.ts` stays
skipped until it runs.

## What the defaults mean

| Finding | Default | Effect on the gate |
|---|---|---|
| `verified` | `false` | The real Claude engine refuses to start (`EngineNotVerifiedError`, Task 12). The app and its tests run on the fake engine until the spike is recorded. |
| `toolsBypassingCanUseTool` | `[]` | No tool is assumed to bypass `canUseTool`. The PreToolUse hook still blocks rule violations as a second line. |
| `preToolUseCanWait` | `false` | If a tool were found to bypass `canUseTool`, its "ask" calls would be blocked rather than held for approval. |
| `preToolUseTimeoutS` | `60` | Hook matcher timeout. |
| `sandboxEnforcesWrites` | `false` | Bash is not trusted to stay inside the project folder, so Bash calls ask (spec §8.1). |
| `sandboxOption` | `null` | No `sandbox` option is passed to the SDK. |
| `toolNames.subagent` | `Agent` | The installed SDK names the subagent tool `Agent` (`Task` was the older name). The spike can no longer detect it: the `tools` allow-list leaves it out of the session, so it stays `Agent`. The allow-list is the primary line; `disallowedTools` is the second. |

What makes these defaults safe is `verified: false`: it locks the real engine, so nothing runs on
the other values until the spike is recorded. Some of them would not be safe on their own (for
example `toolsBypassingCanUseTool: []` assumes no tool bypasses `canUseTool`). Without the recorded
fixture, Task 12's `mapSdkMessage` tests use the fallback: messages hand-built from the SDK types.

## What the spike runs

- Every run uses the cheap test model, a $0.50 budget cap, `settingSources: []`,
  `disallowedTools: ['Agent', 'WebFetch', 'WebSearch']`, and a PreToolUse matcher with
  `onFailure: 'block'`. Per-run extras cannot override any of these (`server/spike/options.ts`).
- It measures what ships: the child env is the engine's own `agentEnv` (every `ANTHROPIC_*` and
  `CLAUDE_*` variable from the owner's environment removed; then only the API key, the temp
  `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, `CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1`
  and `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`), and `tools` is the engine's `agentTools` allow-list
  (Read, Write, Edit, NotebookEdit, Glob, Grep, Bash, WebSearch, WebFetch), with the spike's
  `disallowedTools` on top (`server/src/runner/claude-engine.ts`).
- The `sandbox` option holds no path (`filesystem.allowWrite` is not set: the working folder is
  writable by default, and `allowWrite` only adds extra paths). Run 1 still checks that a Bash
  write inside the working folder succeeds.
- Run 1 probes Read, Write, Edit, Bash, Glob and Grep on a folder outside the project. Every call
  is recorded when it reaches `canUseTool`; that record is the evidence. Because this runs on the
  owner's real machine, `canUseTool` then denies any Write, Edit or NotebookEdit whose target is
  outside the spike's temp folder (a `~` or missing path counts as outside).
- The analysis is conclusive only with positive evidence: a probe that was never attempted, a
  deny message that never reached the agent, or a missing init tool list makes it inconclusive.
  Disallowed tools are not required to appear in the init tool list. Any init tool outside the
  shipped `tools` allow-list (for example `Agent`, `Task` or `TodoWrite`) also makes it
  inconclusive: it means the allow-list did not take effect.

## Running it later

From the repo root, with an API key in the environment only for that command (zsh syntax):

```bash
read -s "k?Paste API key, then Return: " && ANTHROPIC_API_KEY=$k pnpm spike; unset k
```

In bash, the first part is `read -s -p "Paste API key: " k` instead.

It makes three short runs on `claude-haiku-5-5`, capped at $0.50 each. It writes
`server/spike/out/report.json` (git-ignored) and, after a clean first run, the sanitised SDK message
fixture `server/test/fixtures/sdk-messages.json`. An `INCONCLUSIVE` result keeps the defaults.

When recording a conclusive result:

- review the diff of `server/test/fixtures/sdk-messages.json` before committing it (no paths,
  names or key fragments should survive the sanitiser);
- copy `sandboxOption` verbatim; it contains no path;
- only WebFetch, WebSearch and NotebookEdit are not measured. The open question for them is whether
  their ask reaches `canUseTool` at all (delivery), not how a path is classified. The analysis lists
  NotebookEdit as bypassing whenever Write or Edit bypasses; WebFetch and WebSearch keep the gate's
  own checks regardless of the result;
- set `verified: true` and un-skip the findings test, but only once every unlock condition below holds.

## Unlock conditions

A conclusive spike is necessary but not enough. `verified: true` may be set only when all of these
hold (Ruling R43):

1. **Oversized output read-back (F5).** When a tool output is too large, the SDK saves it to a file
   under `CLAUDE_CONFIG_DIR`, which sits inside the app's blocked root, and the agent is told to read
   it. The smoke test asserts that the agent, after `seq 1 200000`, reads the saved output back and
   every read succeeds. If the gate or the sandbox blocks it, agents lose large outputs: that needs a
   measured fix (no carve-out for the tool-results folder is added before it is measured).
2. **Cumulative cost (Ruling R42).** The SDK's `total_cost_usd` is cumulative for a session, also
   on resume. The runner charges each run the change in that total (`tasks.session_cost_usd` keeps
   the last one). The smoke test's reply run must show the second total at or above the first and a
   run cost equal to the difference; its stop-then-resume log shows what a resumed session reports.
3. **Stopped runs record $0 (known limitation).** A stopped run gets no result message, so its spend
   is not charged to the task or to today's spend when it stops. If the resumed session's total
   includes the stopped run's spend (the SDK resumes from the total its transcript saved, when it
   has one), the next run in that session is charged it; the smoke test's stop-then-resume log shows
   whether it does. Spend of a stopped run that is never resumed is never counted. The owner must
   accept this, or it must be fixed, before unlocking.
4. **Smoke test on the recorded findings.** After the spike's findings are recorded in
   `SPIKE_FINDINGS`, `pnpm test:smoke` passes on them (it only forces `verified` on for itself),
   including the assertions above.

## Requirements for Task 12

- Set `onFailure: 'block'` on the PreToolUse matcher, so what ships matches what the spike measures.
- The hook must never throw: map any rejection or internal error to a deny.
- Timeout expiry must deny. The SDK documents `onFailure` for a hook that throws or returns invalid
  output, not for a timeout, so the hook must resolve to deny itself before the matcher timeout.
