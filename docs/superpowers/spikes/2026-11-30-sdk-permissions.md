# Agent SDK permissions spike (spec §8.4)

**Status: unlocked and verified 2026-12-19 (all unlock conditions met).** The spike ran on the owner's Claude subscription
(`apiKeySource: 'none'`, no extra usage on any run) on 2026-12-13 and was conclusive: every outside-folder tool call
reached `canUseTool`, the Bash sandbox blocked the outside write, a deny reached the agent, and a
PreToolUse hook waited 90 s under a 3600 s matcher timeout. The measured findings are recorded in
`server/src/gate/findings.ts`, `verified: true` is set, `server/test/gate/findings.test.ts` is enabled,
and the sanitised fixture `server/test/fixtures/sdk-messages.json` was reviewed (paths reduced to
`/tmp/project` and `/tmp/outside`; no names or key fragments).

- **Condition 1 (F5) resolved (2026-12-19):** Added a narrow read-only gate carve-out (`Read` and `Grep` only)
  scoped to the active session's `<CLAUDE_CONFIG_DIR>/projects/<project>/<sessionId>/tool-results/<file>`
  folder (writes, other sessions, transcripts, config files, and escaping symlinks stay blocked under Rule 1).
  Verified live by `pnpm test:smoke` (`toolResultsNamingConfigDir: 1`, `readBacks` succeeded with `isError: false`).
- **Condition 3 accepted (2026-12-19):** Confirmed in `pnpm test:smoke` that a stopped run reports `stoppedRunCost: 0`
  and the resumed session picks up the cumulative total (`totalBeforeStop` -> `totalAfterResume`). Accepted by the owner.
- **Conditions 2, 4, 5 verified (2026-12-19):** `pnpm test:smoke` passed end-to-end on the recorded findings
  with `apiKeySource: 'none'` and zero overage events.

**Local network check (2026-12-29): blocked.** `pnpm --filter @agent-office/server spike:local-api` ran one agent on
macOS with the shipped gate and sandbox. Both of its plain `curl` calls (a GET to `localhost` and a POST to `127.0.0.1`)
failed to connect to a stand-in server that was answering outside the sandbox, and no request arrived. The check covers
Claude agents on macOS and plain `curl` only.

**Engine update check (2026-12-30): still holds on SDK 0.3.358 (Claude Code 2.1.358).** Two small tasks ran on macOS
through the app's own server, gate and sandbox: one on Opus 5.6 and one on Sonnet 5.6. Reading, writing and a plain
command inside the project needed no approval. A script the gate could not see into was stopped by the sandbox when it
wrote outside the project (to a temp folder and to a normal one), read the app's data folder and called a local server.
A plain write outside was asked about first, and the sandbox stopped it even after approval. The hook's long wait and
the oversized-output read-back were not repeated.

**Offline run check (2027-01-02): nothing got out, on macOS.** One task on Opus 5.6 ran on SDK 0.3.358 through the app's
own server, as an automation run stored with `internet: false` (file triggers spec §8.1). It had Read, Write, Edit,
NotebookEdit, Glob, Grep and Bash, and `sandbox.network` was `{ allowedDomains: [], strictAllowlist: true }`.

| Way out | Without the block | In the offline run |
|---|---|---|
| `curl` to a website | worked | the sandbox's proxy answered 403 |
| the same, past the proxy | worked | the name could not be looked up |
| `curl` to a bare address (1.1.1.1) | worked | the proxy answered 403 |
| a raw connection with `nc` | worked | failed |
| `git ls-remote` from GitHub | worked | the proxy answered 403 |
| a name lookup sent to 1.1.1.1 | worked | failed |
| a name lookup through the system | worked | no answer |
| `curl` to a website, as its own command | the same as the first | the proxy answered 403 |

Commands still worked inside the project. No request for network access reached the gate: the sandbox refused each one by
itself. A plain web request ends with exit code 0 and a 403 page, so the exit code alone does not show that it was stopped.
Not tried: a server on the same computer (blocked in the 2026-12-29 check) and Windows. That is why
`offlineCommandPlatforms` holds `darwin` only.

PDFs, with no PDF helper on the `PATH`, as in an app opened from the Finder: all 14 pages of a 2-page and a 12-page PDF were
read correctly. Asking for a range of pages failed (`pdftoppm is not installed`), and the agent then read the whole file.
Both files were under 5 KB, so long or scanned PDFs are untested.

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

- Every run uses the cheap test model, a budget cap, `settingSources: []`,
  `disallowedTools: ['Agent', 'WebFetch', 'WebSearch']`, and a PreToolUse matcher with
  `onFailure: 'block'`. Per-run extras cannot override any of these (`server/spike/options.ts`).
- It uses no API key. The run uses the app's Claude sign-in and refuses to start without one (`auth status`
  must say `signed_in`).
- It measures what ships: the child env is the engine's own `agentEnv(<app Claude folder>)` (every
  `ANTHROPIC_*` and `CLAUDE_*` variable from the owner's environment removed; then only the app's
  `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, `CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1`
  and `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`), and `tools` is the engine's `agentTools` allow-list
  (Read, Write, Edit, NotebookEdit, Glob, Grep, Bash, WebSearch, WebFetch), with the spike's
  `disallowedTools` on top (`server/src/runner/claude-engine.ts`).
- The recorded `sandbox` option holds no path; what the SDK receives also blocks the app home and the owner's Claude folder, as the app does (the roots are added at run time). `filesystem.allowWrite` is not set: the working folder is
  writable by default, and `allowWrite` only adds extra paths. Run 1 still checks that a Bash
  write inside the working folder succeeds.
- Runs leave Claude Code's own session transcripts in the app's Claude folder (harmless; the app never reads them).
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

From the repo root, sign in once with the app's own Claude sign-in, then run the spike:

```bash
pnpm claude-login
pnpm spike
```

It uses a little of your plan and bills nothing.

It makes three short runs on `claude-haiku-5-5`. It records `subscriptionType` (from its sign-in check) and each run's `apiKeySource` and extra-usage flag. It writes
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
2. **Cumulative usage estimate (Ruling R42).** Claude's usage estimate (`total_cost_usd`; nothing is
   billed) is cumulative for a session, also on resume. The runner counts each run as the change in
   that total (`tasks.session_cost_usd` keeps the last one). The smoke test's reply run must show the second total at or above the first and a
   run cost equal to the difference; its stop-then-resume log shows what a resumed session reports.
3. **Stopped runs record a usage estimate of 0 (known limitation).** A stopped run gets no result
   message, so its usage is not counted for the task or for today when it stops. If the resumed
   session's total includes the stopped run's usage (the SDK resumes from the total its transcript
   saved, when it has one), that usage is counted against the next run in that session; the smoke test's
   stop-then-resume log shows whether it does. Usage of a stopped run that is never resumed is never counted. The owner must
   accept this, or it must be fixed, before unlocking.
4. **Smoke test on the recorded findings.** After the spike's findings are recorded in
   `SPIKE_FINDINGS`, `pnpm test:smoke` passes on them (it only forces `verified` on for itself),
   including the assertions above.
5. **Subscription only.** Every spike and smoke run reports `apiKeySource: 'none'`, and none reports
   extra usage in use.

## Requirements for Task 12

- Set `onFailure: 'block'` on the PreToolUse matcher, so what ships matches what the spike measures.
- The hook must never throw: map any rejection or internal error to a deny.
- Timeout expiry must deny. The SDK documents `onFailure` for a hook that throws or returns invalid
  output, not for a timeout, so the hook must resolve to deny itself before the matcher timeout.
