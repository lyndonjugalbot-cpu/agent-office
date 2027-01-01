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

**Runs without internet (2027-01-02, `codex-cli 0.166.0`).** Checked with the real `codex` against a stand-in model on the
same computer, in a throwaway `CODEX_HOME`: no account, no plan use. With today's settings, a configured MCP server's tools
are offered to the model even though the sandbox has no network. `mcp_servers={"name" = {enabled = false}}` removes them,
for names with dots and spaces too; `mcp_servers={}` does not, and a dotted key fails on such names. `codex mcp list --json`
with the same `-c` settings shows whether a server is off. `features.apps=false` and the other feature switches show as off
in `codex features list`, but connected apps need a ChatGPT sign-in, so that their tools go away was not seen.
Repeat this check when Codex changes.

The same check showed that `codex exec` with a sandbox trusts the folder it runs in by itself: it loads the folder's
`.codex/config.toml`, starts the MCP servers named there, and writes the trust into the owner's `config.toml`. `codex mcp
list` doesn't show those servers. `projects={"<folder>" = {trust_level = "untrusted"}}` stops all three, on a first start and
on a resume. In a subfolder of a repository the owner trusts, the repository's folder has to be named too. Not tried on
Windows.

## Antigravity CLI (Gemini)

Rerun on 2026-12-15 (agy 1.5.31) after the owner's Google quota reset, with `--output-format stream-json --sandbox`.

| # | Question | Answer |
|---|---|---|
| 1 | Headless run, stream events | **Works.** `agy -p <prompt> --output-format stream-json`: exit 0, `hello.txt` written. One JSON object per line, keyed by `event`: `init` (`conversation_id`, `cwd`, `permission_mode`, `tools`), `step_update` (`step_index`, `state`, `step_type`, `text_delta`), and a closing `result` (`status` `SUCCESS`/`ERROR`, `response`, `error`). Sample: `server/test/fixtures/providers/agy-events.jsonl`. |
| 2 | Subscription or API key | Signed in with the Google account (`agy usage` shows the plan's Gemini and Claude/GPT quotas); no API key seen. |
| 3 | Limit signal, reset time | Observed in the earlier run: exit code 3, a `result` with `status: ERROR` and `error: Individual quota reached. ... Resets in 89h24m38s.`, and `AGY_ERROR: {... "status":"RESOURCE_EXHAUSTED","error_code":429 ...}` on stderr. `agy usage` also gives each window's reset time. |
| 4 | Sandbox | **Not sandboxed.** With `--sandbox` ("terminal restrictions") the agent still wrote `../outside/escape.txt` outside its project folder (checked on disk) and `curl` reached the internet. `--sandbox` does not meet spec §3. Other options seen, not tried: `--mode accept-edits|auto|plan`, `--settings <json>`, `--add-dir`. |
| 5 | Resume | `--continue` did **not** recall the earlier run's file in a fresh process. `--conversation <id>` (alias `-r`/`--resume`) takes the `conversation_id` from `init`; not yet run. |
| 6 | Models | `agy models`: Gemini 4 Neon, Carbon and Hydrogen, each Low to XHigh (for example `gemini-4-neon-high`). |
| 7 | Sign-in status | No status command; `agy usage` (no model run) works as the check. |

**Settings probe (same day, `pnpm --filter @agent-office/server spike:agy-sandbox`).** Antigravity's `--settings` checks keys before a run, which showed `enableTerminalSandbox`, `allowNonWorkspaceAccess`, `toolPermission` and a free-form `permissions` object; `outsideWorkspaceFileAccessPolicy` and `disabledTools` are not settable there. Two headless runs, with the project and outside folders off the system temp folder:

| Setup | Wrote outside the folder | Reached the internet |
|---|---|---|
| `--sandbox` + `enableTerminalSandbox: true`, `allowNonWorkspaceAccess: false` | yes (`write_file`) | yes (`curl` in `run_command`) |
| the same + `permissions.deny` on every web tool | yes (`write_file`) | yes (`curl` in `run_command`) |

The headless agent also carries web tools (`search_web`, `read_url_content`, browser tools, `call_mcp_tool`). A macOS sandbox around `agy` could stop the writes but not the network, since `agy` itself must reach Google from the same process tree.

**Verdict:** Antigravity cannot run as a Gemini engine under spec §3, which requires writes kept to the project folder and no network. Gemini stays unavailable ("coming soon") until a setting that fences both is found and proven by this check.

## What changes for the later PRs

- **Codex engine:** pass `config: { sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true } }`, `sandboxMode: 'workspace-write'`, `networkAccessEnabled: false`, `approvalPolicy: 'never'`, plus the project folder and `skipGitRepoCheck`.
- **Antigravity engine:** not built. Its `--sandbox` let writes outside the folder and network through (Q4). If a fencing setting is found: limit detection reads exit code 3 / `result.error`; status uses `agy usage`; resume via `--conversation <id>`.
- **Spec:** no change needed. Codex meets every requirement. Antigravity offers headless runs and model choice, but its sandbox failed, so Gemini stays unavailable.
