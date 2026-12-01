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
| `toolNames.subagent` | `Agent` | The installed SDK names the subagent tool `Agent` (`Task` was the older name). The spike accepts either. |

These defaults are the safe direction: they cause more prompts or blocks, never fewer. Without the
recorded fixture, Task 12's `mapSdkMessage` tests use messages hand-built from the SDK types (Ruling R3's fallback).

## Running it later

From the repo root, with an API key in the environment only for that command:

```bash
read -s "k?Paste API key, then Return: " && ANTHROPIC_API_KEY=$k pnpm spike; unset k
```

It makes three short runs on `claude-haiku-5-5`, capped at $0.50 each. It writes
`server/spike/out/report.json` (git-ignored) and, after a clean first run, the sanitised SDK message
fixture `server/test/fixtures/sdk-messages.json`. An `INCONCLUSIVE` result keeps the defaults.

When recording a conclusive result:

- template the temp project path in `sandboxOption` (for example `<project>`); never commit a real path;
- note that only Read, Write, Bash and Glob are probed outside the folder. Edit, NotebookEdit, Grep and
  WebFetch are not measured, so they keep the gate's own path checks regardless of the result;
- set `verified: true` and un-skip the findings test.
