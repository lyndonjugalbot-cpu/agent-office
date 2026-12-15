# Providers tool check: findings

From the owner's run of `pnpm spike:providers` on 15 December 2026, on the owner's own ChatGPT and Google sign-ins.
Questions are those of the spec (`../2026-12-15-providers-design.md` §3). Tool versions: `codex-cli 0.166.0` (driven
through `@openai/codex-sdk` 0.177.4) and Antigravity CLI `agy 1.5.29`.

The first run exposed two flaws in the check itself (fixed in `7007c33`):

- **Codex sandbox (Q4):** the check's folders sit in the system temp folder, which Codex's `workspace-write` sandbox
  allows by default. Settled by a Codex-only rerun the same day with the temp-folder exceptions turned off.
- **Antigravity (Q1, Q4), still open:** `agy` prints `--help` to stderr, which the check didn't read, so its runs went without
  `--sandbox` or `--output-format`. Needs a rerun after the owner's Google quota resets (see Q3).

## OpenAI Codex (ChatGPT)

| # | Question | Answer |
|---|---|---|
| 1 | Headless run, stream events | `new Codex({ codexPathOverride, env, config }).startThread(options).runStreamed(prompt, { signal })`. Events: `thread.started`, `turn.started`, `item.started` / `item.completed` (items `agent_message` with `text`; `command_execution` with `command`, `aggregated_output`, `exit_code`, `status`), `turn.completed` with token `usage`. No cost is reported. Sample: `server/test/fixtures/providers/codex-events.jsonl`. |
| 2 | Subscription or API key | Subscription. `codex login status` prints "Logged in using ChatGPT". |
| 3 | Limit signal, reset time | Not observed. Until one is, treat `turn.failed` / `error` text matching the usage-limit wording as a limit. |
| 4 | Sandbox | **Sandboxed, with two settings on.** Network blocked (`curl`: "Could not resolve host"). Writes outside the folder: allowed on the first run, because the folder sat under `$TMPDIR`, which `workspace-write` allows by default. On the rerun with `sandbox_workspace_write.exclude_tmpdir_env_var` and `exclude_slash_tmp` both set, the agent reported "The sandbox denied the write" and nothing appeared outside (checked on disk). The engine must always set both. |
| 5 | Resume | Yes. `codex.resumeThread(id, options)` answered "hello.txt". Thread ids come from `thread.started`. |
| 6 | Models | `-m/--model` (SDK `ThreadOptions.model`). The CLI has no command that lists model ids. |
| 7 | Sign-in status | `codex login status`: exit 0 and "Logged in using ChatGPT" when signed in with ChatGPT. |

Also: the owner's own `~/.codex/config.toml` (including any MCP servers) applies to every run. The engine should pass
the settings it depends on explicitly rather than rely on it.

## Antigravity CLI (Gemini)

| # | Question | Answer |
|---|---|---|
| 1 | Headless run, stream events | `agy -p <prompt>` (alias `--print`) works: exit 0, file written. `--output-format text|json|stream-json` exists (and `--print-timeout`), but the run used plain text, so **the event format is still unknown**. |
| 2 | Subscription or API key | Unknown from the run. Sign-in is `agy login` / `agy logout`; no API-key mention seen. |
| 3 | Limit signal, reset time | **Observed.** Exit code 3; stderr `error: Individual quota reached. ... Resets in 91h1m37s.`; plus a line `AGY_ERROR: {...}` with `"status":"RESOURCE_EXHAUSTED"`, `"error_code":429`, `"retryable":true`. Reset time: parse `Resets in <h>h<m>m<s>s`. The owner's Google quota was used up, resetting around 19 December. |
| 4 | Sandbox | **Open question.** `--sandbox` ("terminal restrictions") exists but wasn't used, and the run wrote outside its folder. Also offered: `--mode accept-edits|auto|plan`, `--add-dir`, `--dangerously-skip-permissions`. Until the rerun shows `--sandbox` fences both writes and network, Antigravity is unavailable (spec §3: no sandbox, no provider). |
| 5 | Resume | `--continue` / `-c` (most recent conversation) and `--conversation` / `-r <id>`. Not yet run. |
| 6 | Models | `agy models` lists them; `--model` picks one. |
| 7 | Sign-in status | No status command. `agy usage` shows the account's quota and is the likeliest check. |

## What changes for the later PRs

- **Codex engine:** pass `config: { sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true } }`, `sandboxMode: 'workspace-write'`, `networkAccessEnabled: false`, `approvalPolicy: 'never'`, plus the project folder and `skipGitRepoCheck`.
- **Antigravity engine:** limit detection reads exit code 3 and the `AGY_ERROR` JSON on stderr; status uses `agy usage`. Everything else waits for the rerun.
- **Spec:** no change needed. Codex meets every requirement. Antigravity offers headless runs, resume and model choice; its sandbox answer decides whether it is available.
