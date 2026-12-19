# Running on the Claude Subscription Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents run only on the owner's Claude subscription through Claude Code's own sign-in: the API key goes, the sign-in status and plan usage reach the office, and at the plan's limit tasks wait for the reset instead of spending.

**Architecture:** A new server folder `server/src/claude/` holds the bundled-binary lookup, the sign-in status (parser, probes and the `ClaudeAuth` service), the login and logout command, the limit rules and the `PlanUsageStore`. The engine maps the SDK's init `apiKeySource` and its `rate_limit_event` into engine messages. The runner refuses a run that isn't on the subscription and turns a limit into a `waiting_for_plan` outcome. The scheduler starts nothing unless signed in and before `limitedUntil`, and resumes waiting tasks first. The web drops the setup screen and the spend pill for a Settings sign-in section and a plan pill, and shows waiting agents with a clock badge.

**Tech Stack:** Node 22 and TypeScript, Fastify, better-sqlite3, @anthropic-ai/claude-agent-sdk 0.3.332 (bundled Claude Code 2.1.332), zod 3 in `shared`, React 19, Zustand, Tailwind v4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-claude-subscription-design.md`

## Global Constraints

- Nothing is ever billed: no API key mode and no paid fallback at the limit (spec §2, §11).
- Public repo: no personal names, emails, private paths or keys in committed files. Test data uses `you@example.com` and placeholder ids.
- Never run `pnpm spike`, `pnpm test:smoke`, the real binary's login, or anything that uses the owner's Claude plan. Tests use the fake engine and fake auth only. Unit tests that need the status parser use recorded JSON samples. That also rules out `pnpm claude-login`, `pnpm claude-logout` and running the bundled `claude` binary at all. A test that reaches `createApp` with the real engine injects `authProbe`.
- The real engine stays locked: `SPIKE_FINDINGS.verified` stays `false`.
- Keep the approval gate, sandbox and agent isolation exactly as they are. That means `enforcedSandbox`, the PreToolUse hook, `canUseTool`, `settingSources: []`, the blocked roots and `OWNER_ENV_PATTERN`. The sandbox's `ANTHROPIC_API_KEY` deny stays as defence in depth (spec §4.4).
- Accessible names of existing controls don't change, except the spend pill becoming the plan pill (spec §6.4). §6.6 also renames the Settings budget field's label, and tests find that field by its test id (P7).
- Copy strings exactly as the spec gives them: straight apostrophes, `·` is U+00B7 and `≈` is U+2248.
- No new dependencies unless unavoidable (say why if so). This plan needs none.
- E2E and dev servers use fixed ports 7420/7421, shared with another build running in parallel. Every step that runs `pnpm test:e2e` or `pnpm dev` must first take the lock `<main checkout>/.superpowers/e2e.lock` (`until mkdir … 2>/dev/null; do sleep 20; done`) and release it with `rmdir` when the run ends (also on failure). This command does both. It finds the main checkout from any worktree (P27):

  ```bash
  ( LOCK="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)/.superpowers/e2e.lock"
    until mkdir "$LOCK" 2>/dev/null; do sleep 20; done
    trap 'rmdir "$LOCK"' EXIT
    pnpm test:e2e )
  ```

  Nothing in this plan runs `pnpm dev`. If a step ever needs it, it takes the same lock.
- Commits end with the trailer line: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Commands:
  - server tests: `pnpm --filter @agent-office/server test [filter]`
  - shared tests: `pnpm --filter @agent-office/shared test [filter]`
  - web unit tests: `pnpm --filter @agent-office/web test [filter]`
  - all unit tests: `pnpm test`
  - types: `pnpm typecheck`
  - browser tests: the lock command above (about 5 minutes)

## Plan rulings (where the spec was silent, ambiguous or wrong against the code)

| # | Ruling | Why |
|---|---|---|
| P1 | `rate_limit_info.utilization` is a fraction (usually 0–1, and above 1 when usage runs past a window). The store keeps `clamp(round(u × 100), 0, 100)`. The fake passes values through as the SDK would, so scripts use `0.42`, not the spec §7 example's `42`. | The bundled Claude Code 2.1.332 documents the field as "the fraction of the window used (usually 0-1 …)". |
| P2 | `resolveClaudeBinary()` copies the SDK 0.3.332 lookup. It uses `createRequire` from the SDK's own entry to find `@anthropic-ai/claude-agent-sdk-<platform>-<arch>/claude`, with `.exe` on Windows, musl first on musl Linux and `-linux-<arch>-android` on Android. The engine keeps the SDK default and does not set `pathToClaudeCodeExecutable`. | The SDK exports no resolver. Setting the option changes how the SDK starts Claude Code (`readsInitializeAtBoot`), which would touch the gate. |
| P3 | Fake auth is used whenever the engine is fake: an injected engine, or `AGENT_OFFICE_ENGINE=fake`. Its value is `AGENT_OFFICE_FAKE_AUTH` (default `signed_in`), overridden on every check by the file `<app root>/fake-auth` when that holds a valid state. An invalid env value stops start-up. The real engine always asks the binary. | Tests must never spawn the binary, and the browser tests must switch the state at run time. |
| P4 | `auth status --json` output on stdout is parsed even when the process exits non-zero. Only no output, a spawn error or the 15 s timeout make `unavailable`. | Claude Code may exit 1 when signed out. |
| P5 | `email` and `plan` are kept only when the state is `signed_in`. `plan` is `subscriptionType`. Settings shows it as "Max plan", with the first letter capitalised. | §4.3 shows them only for a subscription sign-in. |
| P6 | The SDK's init message has no `subscription_type` (it is on `accountInfo()` and in `auth status`). The spike records `apiKeySource` from each run's init, and `subscriptionType` from the sign-in check it makes before starting. | SDK 0.3.332 types. |
| P7 | The Settings budget field's label becomes "Task size cap (API-price estimate)", as §6.6 says. The task form's "Budget for this task (USD)", "Add (USD)" and "Continue with +$" keep their names. | §6.6 names only the Settings field. Every other name stays as it is. |
| P8 | The fake's `rateLimit` and `limit` steps also take `resetsInS` (seconds from the moment the step runs). A run that ends on `limit` keeps its remaining steps, and the next run resuming that session continues with them. | A committed script needs a short reset, and the resumed run's prompt (`RESUME_PROMPT`) matches no script. |
| P9 | The waiting text is a task event of a new kind, `waiting`. The scheduler writes it after setting `limitedUntil`, so it names the reset actually in force. | §6.2 fixes the text, not who writes it. |
| P10 | A reset time that is not in the future counts as missing, so the next rule applies. A clock time already past today means tomorrow. `resets Dec 12, 9am (Zone)` is read too. An unknown zone falls back to the server's local time. | This stops a task restarting straight into the limit. |
| P11 | `formatResetTime` gives "3:45pm" on the same local day, otherwise "Fri 3:45pm". It always shows minutes ("9:00am"). The server uses its own local time for the event text. The browser uses its local time. | §6.4 shows only the same-day form, but a weekly reset can be days away. |
| P12 | The limit phrases are the spec's six plus "hit your limit", Claude Code 2.1.332's generic form. Matching ignores case. | Found in the bundled binary. |
| P13 | "Check again" shows in every sign-in state. | The §10.2 flow presses it while signed out. |
| P14 | Plan pill: an unknown window shows "—" ("Plan 42% · Week —"), and its part of the name reads "weekly limit not known yet". With neither window known, it shows "Plan —". The hover title lists each window as "5-hour: 42%, resets 3:45pm", one per line. | §6.4 doesn't cover one window known. |
| P15 | `todaySpendUsd` stays in the snapshot, unread. | Removing it touches tests and the refetch for no visible gain. |
| P16 | A rejected or extra-usage `rate_limit` event, and an assistant `rate_limit` error while signed in, abort the run at once. An error text that matches a limit phrase decides only at the run's end. The `apiKeySource` check runs before the session id is saved. | §4.5 and §4.6 say "at once". The text arrives at the end. |
| P17 | A `waiting_for_plan` agent stays seated (it is in the wander engine's busy set). Its screen is off and its floor windows read idle. `statusTask` prefers a waiting task over a newer queued one. | §6.5: it sits at its desk, idle, and the badge must show. |
| P18 | `SettingsPutBody` is `.strict()`, so any unknown field, `apiKey` included, is a 400. | §10.1: "Settings rejects an `apiKey` field". |
| P19 | A sign-in re-check after a run is decided by the error message (`isSignInFailure`), as today's key-rejected check is. Claude Code's "Not logged in" text maps to `NOT_SIGNED_IN_MESSAGE`. All three messages live in `explain-error.ts`. `claude-engine.ts` re-exports `NOT_SIGNED_IN_MESSAGE`. | This keeps the SDK import out of the scheduler's path. |
| P20 | The root scripts are `pnpm --dir server claude-login` and `pnpm --dir server claude-logout`. | A single-package run keeps the terminal attached. A `--filter` run may prefix output. |
| P21 | The smoke test takes the real app paths before it stubs `HOME`. It checks the sign-in with the same environment the agent gets. It writes its `CLAUDE.md` marker into the app's Claude folder only if none is there, and removes it afterwards. | The sign-in lives in the app's real folder. A temp folder has none. |
| P22 | `removeStoredApiKey` runs in `createApp`. A `config.json` that isn't valid JSON is left alone. | Start-up. Never destroy a file it can't read. |
| P23 | Usage wording: the Activity header reads "≈ $0.42 usage of $5.00 cap", the finished line "Done · ≈ $0.01 usage · 1 turn", and the history row "Done · ≈ $0.42 usage". The `/^Done · \$/` assertion in `tasks.spec.ts` changes on purpose. | §6.6. "of $2.50" stays, so that e2e assertion holds. |
| P24 | The Settings advice line is the README sentence: "Keep extra usage turned off in your Claude account settings." | §4.6 gives no exact Settings copy. |
| P25 | The banners: login prints "Signing in to Claude for Agent Office, in <folder>. Your browser will finish the sign-in on Anthropic's page." Logout prints "Signing out of Claude for Agent Office, in <folder>." | §4.2 gives no exact copy, and logout opens no browser. |
| P26 | `ClaudeAuth` starts `unavailable` with `checkedAt: null`. `main.ts` starts it after `listen`, and its first result kicks the queue. | Nothing must run before the server is up or before a sign-in is known. |
| P27 | The lock command finds the main checkout through `git rev-parse --git-common-dir` and doesn't name its absolute path. | The repo is public. |

## Review Focus

1. **A reset time that is already past.** A stale `resetsAt`, "resets 9am" read at noon, or clock skew must not restart the task straight into the limit. It means the next occurrence, or 30 minutes from now. Pinned in Task 6 (`limits.test.ts` and a scheduler test).
2. **A server restart while limited.** Waiting tasks stay `waiting_for_plan` through `recoverOnStartup`. Nothing starts before the saved `limitedUntil`, and the waiting tasks resume at it. A saved time already past resumes them at once. Pinned in Task 6 (scheduler).
3. **A sign-in check that hangs, or a missing binary.** It reads `unavailable` after 15 s, and "Check again" starts a fresh check rather than waiting on the stuck one. A missing binary is `unavailable` at once. Pinned in Task 2.
4. **Utilization over 100%, or only other windows known.** The pill never shows more than 100% or a blank number. Only `seven_day_opus` known reads "Plan —". Pinned in Task 5 (`toPercent`) and Task 9 (the pill).
5. **A subscription sign-in with no email or plan in its status.** It is still `signed_in`, and Settings shows "Signed in" without the missing parts. Pinned in Task 2 (the parser) and Task 8 (the text).

---

## File map

| File | Task | Kind |
|---|---|---|
| `server/src/redact.ts`, `server/src/runner/{claude-engine,engine,runner,explain-error}.ts`, `server/src/approvals/approvals.ts`, `server/src/tasks/scheduler.ts`, `server/src/app.ts`, `server/spike/{options,sdk-permissions.spike}.ts`, `server/test/smoke/smoke.test.ts` | 1 | No key, pattern redaction |
| `shared/src/{constants,schemas}.ts`, `server/src/claude/{binary,auth-status,auth-cli}.ts`, `server/test/fixtures/auth-status/*.json`, `server/package.json`, root `package.json` | 2 | New |
| `server/src/config/{settings,config-file}.ts` (delete `api-key.ts`), `server/src/api/routes/claude.ts`, `server/src/{app,main}.ts`, `server/src/tasks/scheduler.ts`, `server/src/runner/explain-error.ts`, `web/src/{App,api}.tsx/.ts`, `web/src/panels/SettingsPanel.tsx` (delete `SetupScreen.tsx`), `web/e2e/{helpers,setup.spec}.ts`, `web/playwright.config.ts` | 3 | The key goes |
| `server/src/runner/{engine,claude-engine,fake-engine,runner,explain-error}.ts` | 4 | Subscription check, usage events |
| `shared/src/{schemas,events,time,index}.ts`, `server/src/claude/plan-usage.ts`, `server/src/api/routes/state.ts`, `server/src/app.ts`, `web/src/state/reduce.ts` | 5 | Plan usage |
| `shared/src/{constants,schemas}.ts`, `server/src/claude/limits.ts`, `server/src/runner/{runner,fake-engine}.ts`, `server/src/tasks/scheduler.ts`, `server/src/team/team.ts`, `web/src/panels/{status,controls}.ts` | 6 | Waiting for the plan |
| `server/spike/*.ts`, `server/test/spike/*.test.ts`, `server/test/smoke/smoke.test.ts`, `docs/superpowers/spikes/2026-11-30-sdk-permissions.md` | 7 | Spike and smoke |
| `web/src/panels/{claudeStatus.ts,SettingsPanel.tsx}`, `web/e2e/{helpers.ts,plan.spec.ts}` | 8 | Settings |
| `web/src/panels/{planPill.ts,TopBar.tsx}`, `web/e2e/{helpers,office.spec,plan.spec}.ts`, `web/e2e/fake-script.json` | 9 | Plan pill |
| `web/src/panels/{status,budget,activity}.ts`, `TeamList.tsx`, `ActivityTab.tsx`, `HistoryTab.tsx`, `web/src/office/{visual.ts,OfficeMap.tsx,Labels.tsx}`, `web/e2e/{helpers,tasks.spec,plan.spec}.ts`, `web/e2e/fake-script.json` | 10 | Waiting agents, usage wording |
| `README.md` | 11 | Docs |

---

### Task 1: Agents run without a key, and secrets are redacted by pattern

**Files:**
- Create: `server/src/redact.ts`, `server/test/redact.test.ts`
- Modify: `server/src/runner/claude-engine.ts`, `server/src/runner/engine.ts`, `server/src/runner/runner.ts`, `server/src/runner/explain-error.ts`, `server/src/approvals/approvals.ts`, `server/src/tasks/scheduler.ts`, `server/src/app.ts`, `server/spike/options.ts`, `server/spike/sdk-permissions.spike.ts` (call site only), `server/test/smoke/smoke.test.ts` (Runner deps only)
- Test: `server/test/runner/claude-engine.test.ts`, `runner.test.ts`, `fake-engine.test.ts`, `server/test/approvals/approvals.test.ts`, `server/test/tasks/scheduler.test.ts`, `server/test/spike/options.test.ts`

**Interfaces:**
- Produces:
  - `redactSecrets<T>(v: T): T` in `server/src/redact.ts`. It walks strings, arrays and plain objects and replaces every match of `SECRET_PATTERN = /sk-ant-[A-Za-z0-9_-]+/g` with `[redacted]`.
  - `agentEnv(claudeConfigDir: string): Record<string, string | undefined>`.
  - `NOT_SIGNED_IN_MESSAGE = 'Sign in to Claude first: run pnpm claude-login.'` in `explain-error.ts`, re-exported by `claude-engine.ts` (P19). `NO_API_KEY_MESSAGE` goes.
  - `spikeWhere(cwd: string, configDir: string)`.
  - `EngineRunParams` loses `apiKey`. `Runner`, `Approvals` and `TaskScheduler` lose their `apiKey` deps.

- [ ] **Step 1: Write the failing tests.**
  - `redact.test.ts`:

    ```ts
    it('replaces Anthropic secrets anywhere in a value', () => {
      expect(redactSecrets('key sk-ant-api03-AbC_d-9 end')).toBe('key [redacted] end');
      expect(redactSecrets({ a: ['x sk-ant-oat01-Z9'], n: 3, b: null })).toEqual({ a: ['x [redacted]'], n: 3, b: null });
      expect(redactSecrets('sk-test-not-anthropic')).toBe('sk-test-not-anthropic');
    });
    ```

  - `claude-engine.test.ts`:
    - Replace the API-key assertions with this test:

      ```ts
      it('agentEnv never passes on a credential or a provider switch (§10.1)', () => {
        for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK',
          'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'ANTHROPIC_ANYTHING', 'CLAUDE_ANYTHING']) vi.stubEnv(k, 'owner');
        const env = agentEnv('/app/claude');
        expect(Object.fromEntries(Object.entries(env).filter(([k]) => /^(ANTHROPIC_|CLAUDE_)/.test(k)))).toEqual({
          CLAUDE_CONFIG_DIR: '/app/claude', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
          CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: '1', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
        });
        expect(Object.values(env)).not.toContain('owner');
      });
      ```

    - In "removes every ANTHROPIC_* and CLAUDE_* variable", drop `ANTHROPIC_API_KEY` from the expected list.
    - "agentEnv is the env buildQueryOptions passes" uses `agentEnv(deps.claudeConfigDir)`.
    - Delete both "refuses … without an API key" tests. The sandbox `ANTHROPIC_API_KEY` deny test stays.
  - `runner.test.ts` (the M5 tests): an event "my key is sk-ant-api03-xyz ok" is stored as "my key is [redacted] ok". A Grep pattern `sk-ant-api03-xyz` gives the current action `Searched files for “[redacted]”`. A thrown "bad sk-ant-api03-xyz" gives the error "bad [redacted]".
  - `approvals.test.ts`: the redaction test drops the `apiKey` dep. A summary holding `sk-ant-api03-secret` reads `[redacted]` in both events.
  - `scheduler.test.ts`, "redacts the api key from a rejected run error": the engine throws `'bad sk-ant-api03-abc token'`, and the error is `'bad [redacted] token'`.
  - `options.test.ts`: `spikeWhere('/p', '/c').env` equals `agentEnv('/c')`.
- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/server test redact claude-engine runner approvals scheduler options`. Expected: FAIL (`redactSecrets` and the one-argument `agentEnv` don't exist yet).
- [ ] **Step 3: Implement.**
  - `agentEnv` drops its `apiKey` parameter and the `ANTHROPIC_API_KEY` line.
  - `buildQueryOptions` loses its key check.
  - Update `OWNER_CREDENTIAL_ENV`'s comment: an agent uses only the app folder's Claude sign-in.
  - `Runner.redact`, `Approvals.taskEvent` and the scheduler's catch path use `redactSecrets`. Remove the `apiKey` deps and the call sites in `app.ts`, the spike and the smoke test. The smoke test is otherwise untouched until Task 7.
- [ ] **Step 4: Run them.** Run the same command. Expected: PASS. Then `pnpm test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(server): agents run without an API key; secrets are redacted by pattern"`

### Task 2: Sign-in status and the sign-in commands

**Files:**
- Create:
  - `server/src/claude/binary.ts`, `server/src/claude/auth-status.ts`, `server/src/claude/auth-cli.ts`
  - `server/test/claude/binary.test.ts`, `auth-status.test.ts`, `auth-cli.test.ts`
  - `server/test/fixtures/auth-status/signed-out.json`, `claude-ai.json`, `api-key.json`
- Modify: `shared/src/constants.ts`, `shared/src/schemas.ts`, `server/package.json`, root `package.json`

**Interfaces:**
- Produces, in `shared`:
  - `CLAUDE_STATES = ['signed_in', 'signed_out', 'wrong_method', 'unavailable'] as const`, and `type ClaudeState`.
  - `ClaudeStatus = z.object({ state: z.enum(CLAUDE_STATES), email, plan, expiresAt, checkedAt })`. The last four are `z.string().nullable()`.
- Produces, in `server/src/claude/binary.ts`:
  - `claudeBinaryCandidates(platform: string, arch: string, preferMusl: boolean): string[]`
  - `resolveClaudeBinary(o?: { platform?: string; arch?: string; preferMusl?: boolean; resolve?: (id: string) => string; exists?: (p: string) => boolean }): string | null` (P2)
- Produces, in `server/src/claude/auth-status.ts`:
  - `type AuthReading = Omit<ClaudeStatus, 'checkedAt'>` and `type AuthProbe = () => Promise<AuthReading>`
  - `parseAuthStatus(stdout: string): AuthReading`
  - `binaryProbe(claudeConfigDir: string, binary: string | null): AuthProbe`
  - `fakeProbe(o: { envValue: string | undefined; overrideFile: string }): AuthProbe`
  - `requireSignedIn(probe: AuthProbe): Promise<AuthReading>`
  - `AUTH_CHECK_TIMEOUT_MS = 15_000`, `AUTH_RECHECK_MS = 600_000`, `FAKE_AUTH_FILE = 'fake-auth'`
  - `class ClaudeAuth`:
    - `constructor(d: { probe: AuthProbe; onChange?: (s: ClaudeStatus) => void; now?: () => Date; timeoutMs?: number; recheckMs?: number })`
    - `status(): ClaudeStatus`, `signedIn(): boolean`, `check(): Promise<ClaudeStatus>`, `start(): void`, `stop(): void`
- Produces, in `server/src/claude/auth-cli.ts`:
  - `authCommand(action: 'login' | 'logout', o: { claudeConfigDir: string; binary: string | null }): { file: string; args: string[]; env: Record<string, string | undefined>; banner: string }`
- Consumes: `agentEnv(claudeConfigDir)` (Task 1), `NOT_SIGNED_IN_MESSAGE` (Task 1), `appPaths`, `ensureAppDirs`.

- [ ] **Step 1: Write the recorded samples.** They use the fields Claude Code 2.1.332 prints, with placeholder values:
  - `signed-out.json`: `{"loggedIn":false,"authMethod":"none","apiProvider":"firstParty","loginExpiresAt":null}`
  - `claude-ai.json`: `{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty","email":"you@example.com","orgId":"00000000-0000-4000-8000-000000000000","orgName":"Example Org","subscriptionType":"max","planTier":"example-tier","loginExpiresAt":null}`
  - `api-key.json`: `{"loggedIn":true,"authMethod":"api_key","apiProvider":"firstParty","loginExpiresAt":null}`

- [ ] **Step 2: Write the failing tests.**
  - `auth-status.test.ts`, parser:

    ```ts
    const sample = (f: string) => readFileSync(join(FIX, 'auth-status', f), 'utf8');
    it.each([
      ['signed-out.json', { state: 'signed_out', email: null, plan: null, expiresAt: null }],
      ['claude-ai.json', { state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null }],
      ['api-key.json', { state: 'wrong_method', email: null, plan: null, expiresAt: null }],
    ])('%s', (f, want) => expect(parseAuthStatus(sample(f))).toEqual(want));
    it.each(['not json', '[]', '{"loggedIn":"yes"}', ''])('%j is unavailable', (s) => expect(parseAuthStatus(s).state).toBe('unavailable'));
    it('keeps only the five fields', () => expect(JSON.stringify(parseAuthStatus(sample('claude-ai.json')))).not.toMatch(/Example Org|example-tier|0000-4000/));
    it('a subscription sign-in without email or plan is still signed in (Review Focus 5)', () =>
      expect(parseAuthStatus('{"loggedIn":true,"authMethod":"claude.ai"}')).toEqual({ state: 'signed_in', email: null, plan: null, expiresAt: null }));
    it.each([['2026-12-31T00:00:00Z', '2026-12-31T00:00:00.000Z'], [1798675200000, '2026-12-31T00:00:00.000Z'],
      [1798675200, '2026-12-31T00:00:00.000Z'], ['soon', null]])('loginExpiresAt %j', (v, want) =>
      expect(parseAuthStatus(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: v })).expiresAt).toBe(want));
    ```

  - `auth-status.test.ts`, `ClaudeAuth`, with `vi.useFakeTimers()`:
    - **One check at a time.** Two `check()` calls while the probe is pending call the probe once, and both resolve to the same status. `checkedAt` is `now().toISOString()`, and `onChange` gets each result.
    - **Hang (Review Focus 3).** A probe that never resolves gives `unavailable` after `advanceTimersByTime(15_000)`. A following `check()` calls the probe again.
    - **Recheck.** After `start()` gives `signed_out`, advancing 10 minutes calls the probe again. Once a check gives `signed_in`, no further timed calls happen. `stop()` clears the timer.
    - **Initial state.** `status()` is `{ state: 'unavailable', email: null, plan: null, expiresAt: null, checkedAt: null }`.
  - `auth-status.test.ts`, probes:
    - **Fake probe.** With the env value unset, `fakeProbe` gives `signed_in` with `you@example.com` and `max`. `'signed_out'` gives `signed_out` with nulls. An override file holding `wrong_method\n` beats the env value. An override file holding `nonsense` is ignored. `fakeProbe({ envValue: 'maybe', … })` throws "AGENT_OFFICE_FAKE_AUTH must be one of signed_in, signed_out, wrong_method, unavailable."
    - **Missing binary.** `binaryProbe(dir, null)()` resolves `unavailable`.
    - **Exit code (P4).** `binaryProbe(dir, script)()` uses a temp shell script, not Claude Code. The script prints `{"loggedIn":false,"authMethod":"none"}` and `exit 1`, and the probe resolves `signed_out`.
    - **Refusal.** `requireSignedIn` on a `signed_out` probe rejects with `/^Sign in to Claude first: run pnpm claude-login\./`.
  - `binary.test.ts`:
    - **Candidates.** `darwin/arm64` gives `['@anthropic-ai/claude-agent-sdk-darwin-arm64/claude']`. `linux/x64` gives the glibc path first, or the musl path first when `preferMusl` is set. `win32/x64` gives `…-win32-x64/claude.exe`. `android/arm64` gives `…-linux-arm64-android/claude`.
    - **Resolver.** `resolveClaudeBinary` with stubs returns the first candidate that exists, or `null` when none does.
    - **On this machine.** `resolveClaudeBinary()` matches `` new RegExp(`claude-agent-sdk-${process.platform}-${process.arch}(-musl)?/claude(\\.exe)?$`) `` and the file exists.
  - `auth-cli.test.ts`:
    - **Login.** `authCommand('login', { claudeConfigDir: '/x', binary: '/b/claude' })` gives:
      - `file` `/b/claude` and `args` `['auth', 'login', '--claudeai']`;
      - `env.CLAUDE_CONFIG_DIR === '/x'`, and no `ANTHROPIC_API_KEY` even when it is stubbed;
      - the banner, exactly as P25 gives it.
    - **Logout.** Logout gives `['auth', 'logout']` and its own banner.
    - **No binary.** `binary: null` throws "The Claude Code binary bundled with the Agent SDK is missing. Run pnpm install."
- [ ] **Step 3: Run them.** `pnpm --filter @agent-office/server test claude/`. Expected: FAIL (the modules are missing).
- [ ] **Step 4: Implement.**
  - **`ClaudeStatus`.** Add it to `shared`.
  - **`parseAuthStatus`.**
    - `loggedIn === false` gives `signed_out`.
    - `loggedIn === true` with `authMethod === 'claude.ai'` gives `signed_in`.
    - `loggedIn === true` with any other method gives `wrong_method`.
    - Anything else gives `unavailable`.
    - It reads only `loggedIn`, `authMethod`, `email`, `subscriptionType` and `loginExpiresAt`.
    - For `loginExpiresAt`, a number under 1e12 is seconds, otherwise milliseconds. A string must parse as a date.
  - **`binaryProbe`.** It uses `execFile(binary, ['auth', 'status', '--json'], { env: agentEnv(dir), timeout: AUTH_CHECK_TIMEOUT_MS, maxBuffer: 65536 })` and parses `stdout`, or `err.stdout` on a non-zero exit.
  - **`ClaudeAuth.check()`.**
    - It races the probe against `timeoutMs`, and keeps one in-flight promise that clears when it settles.
    - After each result, if the service is started, it arms the `recheckMs` timer while the state isn't `signed_in` and clears it otherwise. Timers are `unref()`'d.
  - **`auth-cli.ts`'s main block.** It runs only when the file is the entry point (`import.meta.url === pathToFileURL(process.argv[1]).href`). It:
    - takes `paths = appPaths()` and calls `ensureAppDirs(paths)`;
    - prints the banner;
    - spawns `file` with `args`, `{ env, stdio: 'inherit' }`;
    - exits with the child's code (1 if it has none, or if the binary is missing).
  - **Scripts.**
    - `server/package.json`: `"claude-login": "tsx src/claude/auth-cli.ts login"` and `"claude-logout": "tsx src/claude/auth-cli.ts logout"`.
    - root: `"claude-login": "pnpm --dir server claude-login"` and `"claude-logout": "pnpm --dir server claude-logout"` (P20).
- [ ] **Step 5: Run them.** Run the same command, then `pnpm test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(server): read the Claude sign-in status, and pnpm claude-login and claude-logout"`

### Task 3: The API key goes away, and the queue waits for a sign-in

**Files:**
- Create: `server/src/config/config-file.ts`, `server/src/api/routes/claude.ts`
- Delete: `server/src/config/api-key.ts`, `web/src/panels/SetupScreen.tsx`
- Modify:
  - shared: `shared/src/schemas.ts`
  - server: `server/src/config/settings.ts`, `server/src/tasks/scheduler.ts`, `server/src/runner/explain-error.ts`, `server/src/runner/runner.ts` (re-exports), `server/src/app.ts`, `server/src/main.ts`, `server/src/api/server.ts`, `server/src/api/routes/settings.ts` (comment)
  - web: `web/src/App.tsx`, `web/src/api.ts`, `web/src/panels/SettingsPanel.tsx` (the key field goes; nothing else yet)
  - browser tests: `web/e2e/helpers.ts`, `web/e2e/setup.spec.ts`, `web/playwright.config.ts`
- Test:
  - `shared/test/schemas.test.ts`
  - `server/test/config/config.test.ts`, `server/test/api/api.test.ts`, `server/test/tasks/scheduler.test.ts`, `server/test/runner/helpers.test.ts`
  - `web/test/reduce.test.ts`, `web/test/live.test.ts` (fixtures)

**Interfaces:**
- Consumes: `ClaudeAuth`, `binaryProbe`, `fakeProbe`, `resolveClaudeBinary`, `FAKE_AUTH_FILE` and `type AuthProbe` (Task 2).
- Produces, in `shared`:
  - `SettingsView = { defaultBudgetUsd: number; concurrency: number; claude: ClaudeStatus }`
  - `SettingsPutBody` without `apiKey`, and `.strict()` (P18)
- Produces, in `server`:
  - `removeStoredApiKey(p: AppPaths): boolean` and `REMOVED_KEY_LOG = 'Removed the stored API key: Agent Office now runs on your Claude subscription.'`
  - `createSettings(d: { store: Store; events: EventBus; claude: () => ClaudeStatus; onLimitsChanged: () => void })`. `SettingsService` loses `apiKey()` and `markKeyRejected()`, and gains `announce(): void`, which emits `settings.updated` with `view()`.
  - In `explain-error.ts`:
    - `SIGN_IN_EXPIRED_MESSAGE = 'Your Claude sign-in has expired or was refused. Run pnpm claude-login.'`
    - `isSignInFailure(message: string | null): boolean`
    - `API_KEY_REJECTED_MESSAGE` and `BILLING_MESSAGE` go.
  - `TaskScheduler` deps lose `apiKey`, `onApiKeyRejected` and `paused`, and gain `signedIn: () => boolean` and `onSignInFailed?: () => void`. `apiKeyChanged()` goes.
  - `createApp(o: { home?: string; realHome?: string; engine?: AgentEngine; authProbe?: AuthProbe })`. `AppDeps` gains `claude: ClaudeAuth`.
  - `POST /api/claude/status` returns `ClaudeStatus` (from `d.claude.check()`).
- Produces, in `web`: `api.checkClaude(): Promise<ClaudeStatus>`.

- [ ] **Step 1: Write the failing tests.**
  - **`schemas.test.ts`.** Replace M9 with: `SettingsPutBody.safeParse({ apiKey: 'sk-ant-api03-' + 'x'.repeat(20) }).success` is `false`, and `{ concurrency: 2 }` still parses.
  - **`config.test.ts`.** Replace the `writeApiKey` tests:
    - **Key present.** `{"apiKey":"k","other":1}` returns `true`. The file then reads `{"other":1}`, and `statSync(p.config).mode & 0o777` is `0o600`.
    - **Nothing to remove.** `{}` returns `false` and leaves the file byte-identical. A missing file returns `false`. `not json` returns `false` and leaves the file unchanged (P22).
  - **`helpers.test.ts` (explain-error).**
    - Every assertion that expected "The API key was rejected. Check it in Settings." now expects `SIGN_IN_EXPIRED_MESSAGE`. That covers `401 authentication_error`, `401 and rate_limit`, `invalid x-api-key`, `authentication_failed` and `{ status: 401 }`.
    - `explainResultError` gives `SIGN_IN_EXPIRED_MESSAGE` for `{ code }` of `authentication_failed`, `oauth_org_not_allowed` or `billing_error`, and for `{ text: 'Login expired · Please run /login' }`.
    - `explainError('Not logged in · Please run /login')` gives `NOT_SIGNED_IN_MESSAGE`.
    - `isSignInFailure` is true for those two messages and false for `null` or `'x'`.
  - **`scheduler.test.ts`.** `build()` passes `signedIn: () => signedIn` (`let signedIn = true`) and `onSignInFailed`. Delete the key-pause tests (M2, the `apiKeyChanged` ones and `onApiKeyRejected`). Add:
    - **Not signed in.** "starts nothing while not signed in": with `signedIn = false`, a task stays `queued`. Set it to `true` and call `kick()`, and the task finishes `done`.
    - **Sign-in failure.** "a sign-in failure asks for a re-check": a step `{ throw: 'authentication_failed' }` ends `failed` with `SIGN_IN_EXPIRED_MESSAGE`, and calls `onSignInFailed` once.
  - **`api.test.ts`.**
    - **Set-up.** `beforeEach` builds `createApp({ …, authProbe: () => Promise.resolve(auth) })` with `let auth: AuthReading = { state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null }`, then `await deps.claude.check()`. Drop the key `put`.
    - **Settings view.** `GET /api/settings` equals `{ defaultBudgetUsd: 5, concurrency: 3, claude: { ...auth, checkedAt: expect.any(String) } }`. `PUT /api/settings { apiKey: … }` is a 400.
    - **Check again.** With `auth` set to `signed_out`, `POST /api/claude/status` returns `state: 'signed_out'`, and a `settings.updated` event with `claude.state === 'signed_out'` was emitted. A task created now stays `queued` for 50 ms. Set `auth` back to `signed_in` and POST again, and the task reaches `done`.
    - **Bad key.** The `BADKEY` script ends `failed` with `SIGN_IN_EXPIRED_MESSAGE`, and the probe is called again.
    - **Stored key.** A home whose `config.json` holds `{"apiKey":"sk-test"}` has it removed by `createApp`, and `console.log` gets `REMOVED_KEY_LOG` once.
    - **M3 rewrite.** "Nothing starts before the first sign-in check": in a fresh `createApp`, a created task stays `queued` until `await claude.check()`, then reaches `done`.
    - **D4.** The existing test drops its `settings.update({ apiKey })` and calls `await other.claude.check()` before it creates the task. `AGENT_OFFICE_ENGINE=fake` uses fake auth: `check()` gives `signed_in` with no probe passed. With `AGENT_OFFICE_FAKE_AUTH=signed_out` it gives `signed_out`. Writing `signed_in` to `<root>/fake-auth` makes the next check `signed_in`. `AGENT_OFFICE_FAKE_AUTH=maybe` makes `createApp` throw.
    - **State shape.** The test is unchanged apart from the settings shape.
- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/shared test && pnpm --filter @agent-office/server test config api scheduler helpers`. Expected: FAIL.
- [ ] **Step 3: Implement the server.**
  - **Settings and config.** `settings.ts` reads no key, and its view is `{ defaultBudgetUsd, concurrency, claude: d.claude() }`. `config-file.ts` reuses today's temp-file-and-rename write (0600) to rewrite the object without `apiKey`.
  - **Scheduler.**
    - `pump()` returns unless `signedIn()`.
    - `finish()` calls `onSignInFailed` when `isSignInFailure(outcome.error)`.
    - The `paused` flag goes.
  - **`createApp`.**
    - Call `removeStoredApiKey`, and log `REMOVED_KEY_LOG` when it returns `true`.
    - Pick the probe: `o.authProbe`, else `fakeProbe({ envValue: process.env.AGENT_OFFICE_FAKE_AUTH, overrideFile: join(paths.root, FAKE_AUTH_FILE) })` when the engine is fake (P3), else `binaryProbe(paths.claudeConfigDir, resolveClaudeBinary())`.
    - `claude = new ClaudeAuth({ probe, onChange: (s) => { settings.announce(); if (s.state === 'signed_in') sched().kick(); } })`.
    - Wire the scheduler with `signedIn: () => claude.signedIn()` and `onSignInFailed: () => void claude.check()`.
  - **`main.ts` (P26).** After `listen`, call `deps.claude.start()`. In `onSignal`, call `deps.claude.stop()` before `shutdown`.
  - **Route.** Register `claudeRoutes` in `server.ts`.
- [ ] **Step 4: Implement the web part.**
  - `App.tsx` renders the office as soon as the snapshot has loaded.
  - Delete `SetupScreen.tsx` and the Settings key field. Save sends only the budget and concurrency.
  - Add `api.checkClaude`.
  - Update the web test fixtures' `settings` to the new shape.
- [ ] **Step 5: Update the browser tests.**
  - **`helpers.setup`.** It no longer reads or puts a key. It opens `/` and waits for `topbar-spend`.
  - **`setup.spec.ts`.** The first test becomes "the office opens straight away, with no setup screen". It opens `/`, expects `getByRole('banner')` to be visible, and expects a count of 0 for `setup-message`. The reconnect test stays.
  - **`playwright.config.ts`.** The server env gains `AGENT_OFFICE_FAKE_AUTH: 'signed_in'`. Update the `first-run` comment: it now checks the fresh server opens the office.
- [ ] **Step 6: Run the checks.** `pnpm test && pnpm typecheck`, then the browser tests (Global Constraints). Expected: all pass. The e2e count is unchanged.
- [ ] **Step 7: Commit.** `git commit -m "feat: the API key goes; the queue waits for a Claude sign-in"`

### Task 4: The subscription check on every run, and usage events

**Files:**
- Modify: `server/src/runner/engine.ts`, `server/src/runner/claude-engine.ts`, `server/src/runner/fake-engine.ts`, `server/src/runner/runner.ts`, `server/src/runner/explain-error.ts`
- Test: `server/test/runner/claude-engine.test.ts`, `fake-engine.test.ts`, `runner.test.ts`

**Interfaces:**
- Produces, in `engine.ts`:
  - `{ kind: 'session'; sessionId: string; apiKeySource: string }`
  - `{ kind: 'rate_limit'; status: 'allowed' | 'allowed_warning' | 'rejected'; rateLimitType: string | null; utilization: number | null; resetsAt: number | null; overage: boolean }`, exported as `type RateLimitMessage`
- Produces, in `explain-error.ts`: `SUBSCRIPTION_ONLY_MESSAGE = 'Agent Office runs only on your Claude subscription. Run pnpm claude-login.'`. `isSignInFailure` includes it.
- Produces, in the runner: deps gain `onRateLimit?: (m: RateLimitMessage) => void`.
- Produces, in the fake engine:
  - New `FakeStep` kinds:
    - `{ init: { apiKeySource: string } }`
    - `{ rateLimit: { status: RateLimitMessage['status']; rateLimitType?: string; utilization?: number; resetsAt?: number; resetsInS?: number; isUsingOverage?: boolean; overageInUse?: boolean } }`
    - `{ authError: true }`
  - `new FakeEngine(scripts, o?: { now?: () => number /* ms */ })`.

- [ ] **Step 1: Write the failing tests.**
  - **`claude-engine.test.ts`.**
    - Its init fixture uses `apiKeySource: 'none'`.
    - `mapSdkMessage` of an init gives `[{ kind: 'session', sessionId, apiKeySource: 'none' }]`.
    - A `rate_limit_event` with `{ status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.42, resetsAt: 1765300000, isUsingOverage: false }` gives `[{ kind: 'rate_limit', status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.42, resetsAt: 1765300000, overage: false }]`.
    - `overageInUse: true` gives `overage: true`. Missing optional fields give `null`.
  - **`fake-engine.test.ts`.**
    - The session message carries `apiKeySource: 'none'` when the script has no `init` step, or the `init` step's value when it has one. The `init` step yields nothing.
    - With `now: () => 1_000_000`, `{ rateLimit: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.42, resetsInS: 60 } }` yields `resetsAt: 1060`.
    - `{ authError: true }` yields `{ kind: 'error', code: 'authentication_failed', text: 'Login expired' }` and ends the run, so later steps don't run.
  - **`runner.test.ts`.**
    - **Wrong source.** `[{ init: { apiKeySource: 'ANTHROPIC_API_KEY' } }, { say: 'hello' }, { result: { costUsd: 0 } }]` gives `{ status: 'failed', error: SUBSCRIPTION_ONLY_MESSAGE }`, with no `said` event and the task's `sessionId` unchanged.
    - **Right source.** The same script with `'none'` gives `done`.
    - **Usage events.** An `allowed` `rateLimit` step reaches `onRateLimit` once, with the mapped message.
    - **Sign-in error.** `[{ authError: true }]` gives `failed` with `SIGN_IN_EXPIRED_MESSAGE`.
- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/server test claude-engine fake-engine runner`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`mapSdkMessage`.** Map `system`/`init` and `rate_limit_event`.
  - **The runner (P16).** On `session`:
    - If `apiKeySource !== 'none'`, mark the run refused, abort its controller and leave the stream loop, before saving the session.
    - A refused run returns the failure above, ahead of the stopped check.
  - **Forwarding.** The runner hands `rate_limit` to `onRateLimit`.
  - **The fake.** It uses `o.now ?? Date.now` for `resetsInS`.
- [ ] **Step 4: Run them.** Run the same command, then `pnpm test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(server): every run must be on the subscription; usage events reach the runner"`

### Task 5: Plan usage reaches the browser

**Files:**
- Create: `shared/src/time.ts`, `shared/test/time.test.ts`, `server/src/claude/plan-usage.ts`, `server/test/claude/plan-usage.test.ts`
- Modify:
  - shared: `shared/src/schemas.ts`, `shared/src/events.ts`, `shared/src/index.ts`
  - server: `server/src/api/routes/state.ts`, `server/src/app.ts`
  - web: `web/src/state/reduce.ts`
- Test: `server/test/api/api.test.ts`, `web/test/reduce.test.ts`, `web/test/live.test.ts` (fixtures)

**Interfaces:**
- Consumes: `RateLimitMessage` and the runner's `onRateLimit` (Task 4).
- Produces, in `shared`:
  - `PlanWindow = z.object({ utilization: z.number(), resetsAt: z.string().nullable() })`, with utilization 0–100.
  - `PlanUsage = z.object({ windows: z.record(z.string(), PlanWindow), limitedUntil: z.string().nullable(), updatedAt: z.string().nullable() })`.
  - `StateSnapshot.planUsage`.
  - `ServerEvent` gains `{ type: 'plan.usage'; usage: PlanUsage }`.
  - `formatResetTime(at: Date, now: Date, timeZone?: string): string` (P11).
- Produces, in `server/src/claude/plan-usage.ts`:
  - `toPercent(utilization: number): number` (P1)
  - `class PlanUsageStore`:
    - `constructor(d: { store: Store; events: EventBus; now?: () => Date })`
    - `view(): PlanUsage`, `record(m: RateLimitMessage): void`, `limitedUntil(): Date | null`, `limit(until: Date): Date`, `clearLimit(): void`
- Produces, in `server`: `AppDeps` gains `plan: PlanUsageStore`.

- [ ] **Step 1: Write the failing tests.**
  - **`time.test.ts`.**

    ```ts
    const now = new Date('2026-12-09T12:00:00Z'); // a Wednesday
    it('same day', () => expect(formatResetTime(new Date('2026-12-09T15:45:00Z'), now, 'Europe/London')).toBe('3:45pm'));
    it('another day has its weekday', () => expect(formatResetTime(new Date('2026-12-11T09:00:00Z'), now, 'UTC')).toBe('Fri 9:00am'));
    it('past midnight is the next day', () =>
      expect(formatResetTime(new Date('2026-12-10T00:30:00Z'), new Date('2026-12-09T23:00:00Z'), 'UTC')).toBe('Thu 12:30am'));
    ```

  - **`plan-usage.test.ts`.**
    - **Percent (Review Focus 4).** `toPercent(0.42)` is 42, `toPercent(1.04)` is 100 and `toPercent(-0.1)` is 0.
    - **Windows.**
      - Recording `five_hour` at 0.42 with `resetsAt` 1765300000 gives `windows.five_hour = { utilization: 42, resetsAt: '2025-12-09T17:06:40.000Z' }`.
      - A later `five_hour` event without utilization keeps 42.
      - Recording `seven_day` at 0.18 adds it.
      - A `rateLimitType: null` event changes no window.
      - Each record sets `updatedAt` and emits one `plan.usage` with `view()`.
    - **Never shortened.** `limit(t1)` then `limit(t0 < t1)` returns and keeps `t1`. `limit(t2 > t1)` gives `t2`.
    - **Persistence.** A new store on the same `Store` reads `limitedUntil` back from the settings key `limitedUntil`. `clearLimit()` makes it `null` and persists that. An unparsable saved value reads as `null`.
  - **`api.test.ts`.**
    - The state shape adds `'planUsage'`.
    - A script `RATE` of `[{ rateLimit: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.42 } }, { result: { costUsd: 0 } }]` leaves `GET /api/state` with `planUsage.windows.five_hour.utilization === 42`, and emits `plan.usage`.
  - **`reduce.test.ts`.** `plan.usage` replaces `snapshot.planUsage`.
- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/shared test time && pnpm --filter @agent-office/server test plan-usage api && pnpm --filter @agent-office/web test reduce`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`formatResetTime`.** Use `Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone })`, lowercased, with every space removed (ICU puts U+202F before "AM"). Add the `weekday: 'short'` prefix when the calendar date in that zone differs from `now`'s.
  - **`PlanUsageStore`.**
    - `record` creates a window only when `utilization` is a number. It updates only the fields that are present.
    - `resetsAt` is epoch seconds, stored as ISO.
    - The limit lives in the settings key `limitedUntil` (`''` when cleared). Every change emits `plan.usage`.
  - **`createApp`.** Build `plan` and pass `onRateLimit: (m) => plan.record(m)` to the runner. `state.ts` adds `planUsage: d.plan.view()`.
  - **`reduce`.** It gets a `plan.usage` case.
- [ ] **Step 4: Run them.** Run the same commands, then `pnpm test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: plan usage from Claude's rate-limit events reaches the office"`

### Task 6: Waiting for the plan

**Files:**
- Create: `server/src/claude/limits.ts`, `server/test/claude/limits.test.ts`
- Modify:
  - shared: `shared/src/constants.ts`, `shared/src/schemas.ts`
  - server: `server/src/runner/runner.ts`, `server/src/runner/fake-engine.ts`, `server/src/tasks/scheduler.ts`, `server/src/team/team.ts`, `server/src/app.ts`
  - web: `web/src/panels/status.ts`, `web/src/panels/controls.ts`
- Test:
  - `server/test/runner/runner.test.ts`, `fake-engine.test.ts`, `server/test/tasks/scheduler.test.ts`, `server/test/team/team.test.ts`
  - `web/test/status.test.ts`, `web/test/controls.test.ts`

**Interfaces:**
- Consumes:
  - `PlanUsageStore` (Task 5): `limitedUntil()`, `limit()`, `clearLimit()`
  - `formatResetTime` (Task 5)
  - `RateLimitMessage` (Task 4)
  - `ClaudeAuth.signedIn` (Task 2)
- Produces, in `shared`: `TASK_STATUSES` gains `'waiting_for_plan'` after `'waiting_for_you'`. It is not added to `ACTIVE_STATUSES`, `RESUMABLE_STATUSES` or `REPLYABLE_STATUSES`. `TaskEventKind` gains `'waiting'` (P9).
- Produces, in `server/src/claude/limits.ts`:
  - `LIMIT_PHRASES = ['hit your session limit', 'hit your weekly limit', 'hit your Opus limit', 'hit your Sonnet limit', 'hit your limit', 'usage limit', 'limit reached']` (P12)
  - `isLimitText(text: string): boolean`
  - `limitResetAt(src: { resetsAt?: number | null; text?: string | null }, now: Date): Date`
  - `LIMIT_FALLBACK_MS = 30 * 60_000`
- Produces, in the runner:
  - `RunOutcome.status` gains `'waiting_for_plan'`, and the outcome gains `resetsAt?: Date`.
  - Deps gain `signedIn?: () => boolean` (default: always true).
- Produces, in the scheduler: deps gain `plan: PlanUsageStore`.
- Produces, in the fake engine: `FakeStep` gains `{ limit: { resetsAt?: number; resetsInS?: number } }` (P8).
- Produces, in the web: `statusLabel('waiting_for_plan') === 'Waiting for plan'`.

- [ ] **Step 1: Write the failing tests.**
  - **`limits.test.ts`.** `now = new Date('2026-12-09T12:00:00Z')`.

    ```ts
    it('uses a future resetsAt', () => expect(limitResetAt({ resetsAt: 1796846400 }, now)).toEqual(new Date(1796846400_000)));
    it('a past resetsAt counts as missing (Review Focus 1)', () =>
      expect(limitResetAt({ resetsAt: 1765000000 }, now).getTime()).toBe(now.getTime() + LIMIT_FALLBACK_MS));
    it.each([
      ["You've hit your session limit · resets 3:45pm (Europe/London)", '2026-12-09T15:45:00.000Z'],
      ["You've hit your weekly limit · resets 9am (Europe/London)", '2026-12-10T09:00:00.000Z'], // already past today
      ["You've hit your Opus limit · resets Dec 12, 9am (America/New_York)", '2026-12-12T14:00:00.000Z'],
      ['Claude AI usage limit reached|1796846400', '2026-12-09T20:00:00.000Z'],
      ['Claude AI usage limit reached|1765000000', '2026-12-09T12:30:00.000Z'], // past epoch: fallback
      ['something else', '2026-12-09T12:30:00.000Z'],
    ])('%s', (text, iso) => expect(limitResetAt({ text }, now).toISOString()).toBe(iso));
    it.each(LIMIT_PHRASES)('knows %s', (p) => expect(isLimitText(`You've ${p.toUpperCase()} · resets 3pm`)).toBe(true));
    it.each(["Claude's rate limit was reached. Try again in a minute.", 'Request failed'])('not a limit: %s', (t) =>
      expect(isLimitText(t)).toBe(false));
    ```

  - **`fake-engine.test.ts`.** With `now: () => 1_000_000`, `{ limit: { resetsInS: 5 } }` yields `{ kind: 'rate_limit', status: 'rejected', rateLimitType: 'five_hour', utilization: null, resetsAt: 1005, overage: false }` and ends the run. A second `run` with `resumeSessionId` set to that session and the prompt `RESUME_PROMPT`, which matches no script, continues with the steps after `limit`.
  - **`runner.test.ts`.**
    - **Rejected.** `[{ limit: { resetsAt: E } }, { say: 'never' }]` gives `{ status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0, error: null }`, and no `said` event.
    - **Extra usage.** A `rateLimit` step with `status: 'allowed', isUsingOverage: true` also gives `waiting_for_plan`.
    - **Assistant `rate_limit` error.** A script whose engine yields `{ kind: 'error', code: 'rate_limit', text: 'x' }` gives `waiting_for_plan` at the 30-minute fallback while signed in. With `signedIn: () => false` it gives `failed` with `RATE_LIMIT_MESSAGE`. Use a hand-written `AgentEngine` stub for the raw error.
    - **Limit text.** `{ result: { subtype: 'success', costUsd: 0, isError: true, errorText: "You've hit your weekly limit · resets 3:45pm (UTC)" } }` gives `waiting_for_plan` at that time.
  - **`scheduler.test.ts`.**
    - **Set-up.** `build()` creates `plan = new PlanUsageStore({ store, events: bus, now: () => nowDate })`. The runner and the scheduler both use `() => nowDate`. Use `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })`.
    - **Limit.** Task A runs `[{ limit: { resetsAt: E } }, { result: { costUsd: 0.01 } }]`. It ends `waiting_for_plan` with its `sessionId` kept and `costUsd` unchanged. `plan.limitedUntil()` equals `new Date(E * 1000)`. Its last event has kind `waiting` and summary `` `Waiting for your Claude plan · resets ${formatResetTime(new Date(E * 1000), nowDate)}` ``. `activeCount()` is 0. Task B, created after, stays `queued`.
    - **Reset.** With concurrency 1, set `nowDate` to E and run the armed timer with `await vi.advanceTimersByTimeAsync(E * 1000 - armedAt)`, where `armedAt` is `nowDate.getTime()` when A finished. No `kick()` call: the timer alone must restart the work.
      - A starts first: its engine call has `prompt === RESUME_PROMPT` and `resumeSessionId` equal to A's session.
      - B starts only after A is `done`. Both end `done`, and `plan.limitedUntil()` is `null`.
    - **Stop.** Stop moves a waiting task to `stopped`. After the reset, it is still `stopped`.
    - **Past reset (Review Focus 1).** A `limit` step whose `resetsAt` is before `nowDate` leaves the task waiting, with `limitedUntil` 30 minutes ahead. The engine is not called again before then.
    - **Restart (Review Focus 2).** A second `TaskScheduler` on the same store, built while A waits:
      - `recoverOnStartup()` leaves A `waiting_for_plan`;
      - `kick()` before E starts nothing;
      - at E, A resumes;
      - with the saved `limitedUntil` already past, `kick()` resumes A at once and clears it.
  - **`team.test.ts`.** Firing an agent whose only task is `waiting_for_plan` throws the existing `ConflictError` "Agent has queued or active tasks".
  - **`status.test.ts` and `controls.test.ts`.** Add the `waiting_for_plan` row ('Waiting for plan'). It can be stopped only.
- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/server test limits fake-engine runner scheduler team && pnpm --filter @agent-office/web test status controls`. Expected: FAIL.
- [ ] **Step 3: Implement `limits.ts`.**
  - **Order.** `resetsAt` if it is in the future, then the text, then a trailing `|<epoch s>` if it is in the future, then `now + LIMIT_FALLBACK_MS`.
  - **The text.** `/resets (?:([A-Z][a-z]{2}) (\d{1,2}), )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?: \(([^)]+)\))?/i` is a wall time in the named zone, or the server's zone. With no date, it is the next such time after `now`. With a date, it is that date in the year of `now`, or the next year if that is past. Convert it by finding the zone's offset with `Intl.DateTimeFormat` and checking the offset again at the result, for DST. An invalid zone uses local time (P10).
- [ ] **Step 4: Implement the runner (P16).**
  - **Rejected or extra usage.** A `rate_limit` with `status === 'rejected'` or `overage` calls `onRateLimit`. It then records `limitAt = limitResetAt({ resetsAt: m.resetsAt }, now)`, aborts and leaves the loop.
  - **Assistant error.** An `error` with code `rate_limit` while `signedIn()` does the same with `{ text: m.text }`.
  - **Limit outcome.** A recorded `limitAt` returns `waiting_for_plan`, ahead of the stopped check.
  - **End of the run.** A failure whose text (`resultError.text`, else `apiError.text`, else the thrown message) passes `isLimitText` returns `waiting_for_plan` with `limitResetAt({ text }, now)`.
- [ ] **Step 5: Implement the fake.** After it yields the limit message, the fake stores the remaining steps under the session id and returns. A run whose `resumeSessionId` has stored steps uses them, and they are removed once used.
- [ ] **Step 6: Implement the scheduler.**
  - **Snapshot.** `LIVE` gains `'waiting_for_plan'`.
  - **`stop()`.** It treats `waiting_for_plan` as it treats `queued`.
  - **`pump()`.**
    - It returns when halted or not signed in.
    - If `plan.limitedUntil()` is in the future, it arms one `unref()`'d timer for it (replacing any earlier one) and returns. A past one is cleared with `clearLimit()`.
    - Candidates are `waiting_for_plan` tasks by id ascending, then `queued` ones, with the same folder, fired and busy-agent checks.
  - **`finish()` for `waiting_for_plan`.**
    - `until = plan.limit(outcome.resetsAt!)`.
    - Update the task: `status: 'waiting_for_plan'`, `costUsd: row.costUsd + outcome.costUsd`, `error: null`, `nextPrompt: this.promptFor(row)`, `finishedAt: null`.
    - Append and emit the `waiting` event `` `Waiting for your Claude plan · resets ${formatResetTime(until, this.now())}` `` with detail `{ resetsAt: until.toISOString() }`.
  - **`stopAll()`.** It clears the timer.
  - **`createApp`.** It passes `plan` to the scheduler and `signedIn: () => claude.signedIn()` to the runner.
  - **`Team.fire`.** Its busy list gains `'waiting_for_plan'`, because a waiting task resumes by itself.
- [ ] **Step 7: Implement the web.** Add `waiting_for_plan` to `LABELS` and to `taskControls`' stop.
- [ ] **Step 8: Run them.** Run the same commands, then `pnpm test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 9: Commit.** `git commit -m "feat(server): at the plan's limit, tasks wait for the reset and resume in their own session"`

### Task 7: The spike, the smoke test and the unlock conditions on the subscription

**Files:**
- Modify:
  - spike: `server/spike/sdk-permissions.spike.ts`, `server/spike/options.ts`, `server/spike/sanitise.ts`, `server/spike/analyse.ts`
  - server: `server/src/runner/claude-engine.ts` (export `enforcedSandbox` only)
  - tests: `server/test/smoke/smoke.test.ts`
  - docs: `docs/superpowers/spikes/2026-11-30-sdk-permissions.md`
- Test: `server/test/spike/options.test.ts`, `sanitise.test.ts`, `analyse.test.ts`

**Interfaces:**
- Consumes:
  - `requireSignedIn`, `binaryProbe` and `resolveClaudeBinary` (Task 2)
  - the `session` message's `apiKeySource` and the `rate_limit` message's `overage` (Task 4)
  - `appPaths`, `blockedRoots`, `ensureAppDirs`
- Produces:
  - `leaksSecret(text: string): boolean`, which is `/sk-ant-/.test(text)`. It replaces `leaksKey`.
  - `buildOptions(where, extra, hook, canUseTool, blockedRoots: string[])`. The SDK gets `sandbox: enforcedSandbox(SPIKE_SANDBOX, blockedRoots)`. `SPIKE_SANDBOX` stays pathless.
  - `RunObs` gains `apiKeySource?: string` and `extraUsage?: boolean`.

- [ ] **Step 1: Write the failing tests.**
  - **`sanitise.test.ts`.** `leaksSecret('x sk-ant-api03-abc')` is true. `leaksSecret('sk-test-1')` and `leaksSecret('nothing')` are false.
  - **`options.test.ts`.**
    - `buildOptions(where, {}, hook, can, ['/app/.agent-office', '/h/.claude']).sandbox.filesystem.denyRead` contains both roots, and `JSON.stringify(SPIKE_SANDBOX)` still contains no `/`.
    - The extra-cannot-override test also covers `sandbox`.
  - **`analyse.test.ts`.**
    - `good()`'s runs carry `apiKeySource: 'none'`, and it stays conclusive.
    - Run 2 with `apiKeySource: 'ANTHROPIC_API_KEY'` makes it inconclusive, with the problem `run 2 used apiKeySource ANTHROPIC_API_KEY, not the subscription`.
    - Run 1 with `extraUsage: true` adds `run 1 reported extra usage in use`.
    - A run with no `apiKeySource` adds `run 3 reported no apiKeySource`.
- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/server test spike/`. Expected: FAIL.
- [ ] **Step 3: Implement the spike.**
  - **Start.**
    - Delete the `ANTHROPIC_API_KEY` read.
    - Take `paths = appPaths()` and call `ensureAppDirs(paths)`.
    - `const auth = await requireSignedIn(binaryProbe(paths.claudeConfigDir, resolveClaudeBinary()))`. On failure, print the error and exit 1, before the temp set-up.
  - **Runs.**
    - The env is `spikeWhere(project, paths.claudeConfigDir)`. The temp `claude-config` folder goes.
    - `buildOptions` gets `blockedRoots(paths, homedir())`.
    - `runQuery` records `apiKeySource` from the init message. It sets `extraUsage` when a `rate_limit_event` has `isUsingOverage` or `overageInUse`.
  - **Report.** It adds `subscriptionType: auth.plan` (P6), plus each run's `apiKeySource` and `extraUsage`. The leak guard becomes `leaksSecret(reportJson) || leaksSecret(fixture)`.
  - **Wording.** The header comment says it uses a little of the plan and bills nothing.
- [ ] **Step 4: Update the smoke test (P21).**
  - **Enabling.** `ENABLED = process.env.SMOKE === '1'`.
  - **Paths.** At module load, `const appP = appPaths()` (before `HOME` is stubbed). The engine and runner use `appP.claudeConfigDir`, with blocked roots `blockedRoots(appP, home)`.
  - **Sign-in.** After stubbing `HOME`: `await requireSignedIn(binaryProbe(appP.claudeConfigDir, resolveClaudeBinary()))`, then `ensureAppDirs(appP)`.
  - **Marker.** Write the `CLAUDE.md` marker into `appP.claudeConfigDir` only if none exists, and remove it in `afterAll`.
  - **Runner.** It gets `onRateLimit: (m) => rateLimits.push(m)`.
  - **New assertions.** Every `session` message in `seen` has `apiKeySource === 'none'`, and no collected `rate_limit` has `overage`.
  - **Header.** It talks about the usage estimate, not cents.
- [ ] **Step 5: Update the spike doc.**
  - **Status and "What the spike runs".** No API key. The child env is `agentEnv(<app Claude folder>)`. The run uses the app's sign-in and refuses to start without one.
  - **"Running it later".** The two commands are `pnpm claude-login`, then `pnpm spike`. It uses a little of the plan and bills nothing.
  - **Unlock conditions 2 and 3.** These conditions, and the "$0" note, talk about Claude's usage estimate.
  - **New condition 5.** "Subscription only. Every spike and smoke run reports `apiKeySource: 'none'`, and none reports extra usage in use."
- [ ] **Step 6: Run the checks.** `pnpm --filter @agent-office/server test && pnpm typecheck`. Expected: PASS. Do not run `pnpm spike` or `pnpm test:smoke`.
- [ ] **Step 7: Commit.** `git commit -m "feat(server): the spike and smoke test run on the subscription and check for it"`

### Task 8: Settings shows the sign-in, the size cap and the shared plan

**Files:**
- Create: `web/src/panels/claudeStatus.ts`, `web/test/claude-status.test.ts`, `web/e2e/plan.spec.ts`
- Modify: `web/src/panels/SettingsPanel.tsx`, `web/e2e/helpers.ts`

**Interfaces:**
- Consumes: `snapshot.settings.claude` and `api.checkClaude()` (Task 3).
- Produces:
  - `type Segment = string | { code: string }`
  - `claudeStatusView(s: ClaudeStatus): { line: Segment[]; command: string | null }`
  - e2e `setFakeAuth(page: Page, state: ClaudeState, o?: { check?: boolean }): Promise<void>`. It writes `join(prepareE2eEnv().home, '.agent-office', 'fake-auth')`. Unless `check` is false, it posts `/api/claude/status` and expects that state back.

- [ ] **Step 1: Write the failing test** `claude-status.test.ts`. Join the segments, taking `code` text inline:

  ```ts
  const text = (s: ClaudeStatus) => claudeStatusView(s).line.map((p) => (typeof p === 'string' ? p : p.code)).join('');
  const st = (o: Partial<ClaudeStatus>): ClaudeStatus => ({ state: 'signed_in', email: null, plan: null, expiresAt: null, checkedAt: null, ...o });
  it('signed in', () => expect(text(st({ email: 'you@example.com', plan: 'max' }))).toBe('Signed in as you@example.com · Max plan'));
  it('signed in without email or plan (Review Focus 5)', () => expect(text(st({}))).toBe('Signed in'));
  it('signed out', () => { expect(text(st({ state: 'signed_out' }))).toBe('Not signed in');
    expect(claudeStatusView(st({ state: 'signed_out' })).command).toBe('pnpm claude-login'); });
  it('wrong method', () => expect(text(st({ state: 'wrong_method' }))).toBe(
    'This sign-in bills the API. Sign out, then sign in with your Claude subscription: pnpm claude-logout, then pnpm claude-login.'));
  it('unavailable', () => expect(text(st({ state: 'unavailable' }))).toBe("Couldn't check the Claude sign-in"));
  ```

  The wrong-method line marks both commands as `{ code }`. Only `signed_out` has a `command`.
- [ ] **Step 2: Run it.** `pnpm --filter @agent-office/web test claude-status`. Expected: FAIL.
- [ ] **Step 3: Implement `claudeStatusView`.** Expected: PASS.
- [ ] **Step 4: Update `SettingsPanel`.**
  - **Claude section.** A new "Claude" section above the form shows:
    - `data-testid="claude-status"` with `data-state`, rendering code segments as `<code>`;
    - `data-testid="claude-command"`, as `<code>` when `command` is set;
    - the line "Keep extra usage turned off in your Claude account settings." (P24);
    - a "Check again" button (`data-testid="claude-check"`) in every state (P13). It is disabled while a check runs, and a failure shows `role="alert"` "Could not check the sign-in".
  - **Budget field.** Its label becomes "Task size cap (API-price estimate)" (P7). Help text below it: "Nothing is billed. This is Claude's own estimate, used to stop a runaway task."
  - **Concurrency.** Its help text: "Every running agent uses the same Claude plan as your own Claude Code."
  - **Unchanged.** Keep every test id.
- [ ] **Step 5: Write the browser test** in `plan.spec.ts`, "Settings shows the sign-in and its command, with no API key field":
  1. `setFakeAuth(page, 'signed_out')`, `setup(page)`, then open Settings.
  2. `claude-status` has the text "Not signed in", `claude-command` has "pnpm claude-login", and `settings-api-key` has count 0.
  3. `setFakeAuth(page, 'signed_in', { check: false })`, then click `claude-check`.
  4. `claude-status` has the text "Signed in as you@example.com · Max plan".

  In `finally`, run `setFakeAuth(page, 'signed_in')`.
- [ ] **Step 6: Run the checks.** `pnpm test && pnpm typecheck`, then the browser tests (Global Constraints). Expected: all pass.
- [ ] **Step 7: Commit.** `git commit -m "feat(web): Settings shows the Claude sign-in, the size cap and the shared plan"`

### Task 9: The plan pill

**Files:**
- Create: `web/src/panels/planPill.ts`, `web/test/plan-pill.test.ts`
- Modify: `web/src/panels/TopBar.tsx`, `web/e2e/helpers.ts`, `web/e2e/office.spec.ts`, `web/e2e/plan.spec.ts`, `web/e2e/fake-script.json`

**Interfaces:**
- Consumes: `snapshot.planUsage` and `formatResetTime` (Task 5), `snapshot.settings.claude` (Task 3), `setFakeAuth` (Task 8).
- Produces: `planPill(usage: PlanUsage, claude: ClaudeStatus, now: Date, timeZone?: string): { text: string; name: string; tone: 'neutral' | 'accent'; title: string }`.

- [ ] **Step 1: Write the failing test** `plan-pill.test.ts`. Use `now = 2026-12-09T12:00:00Z` and time zone `'UTC'`:

  ```ts
  const w = (utilization: number, resetsAt: string | null = null) => ({ utilization, resetsAt });
  const usage = (windows = {}, limitedUntil: string | null = null) => ({ windows, limitedUntil, updatedAt: null });
  it.each([
    [usage({ five_hour: w(42), seven_day: w(18) }), 'Plan 42% · Week 18%', 'Plan usage: 42% of 5-hour limit, 18% of weekly limit'],
    [usage(), 'Plan —', 'Plan usage: not known yet'],
    [usage({ seven_day_opus: w(90) }), 'Plan —', 'Plan usage: not known yet'], // Review Focus 4
    [usage({ five_hour: w(42) }), 'Plan 42% · Week —', 'Plan usage: 42% of 5-hour limit, weekly limit not known yet'],
    [usage({ seven_day: w(18) }), 'Plan — · Week 18%', 'Plan usage: 5-hour limit not known yet, 18% of weekly limit'],
    [usage({ five_hour: w(100) }, '2026-12-09T15:45:00Z'), 'Limit · resets 3:45pm', 'Plan limit reached, resets at 3:45pm'],
    [usage({ five_hour: w(42), seven_day: w(18) }, '2026-12-09T11:00:00Z'), 'Plan 42% · Week 18%', 'Plan usage: 42% of 5-hour limit, 18% of weekly limit'],
  ])('signed in: %j', (u, text, name) => expect(planPill(u, SIGNED_IN, now, 'UTC')).toMatchObject({ text, name, tone: 'neutral' }));
  it.each(['signed_out', 'wrong_method', 'unavailable'] as const)('%s asks to sign in, even when limited', (state) =>
    expect(planPill(usage({}, '2026-12-09T15:45:00Z'), { ...SIGNED_IN, state }, now, 'UTC'))
      .toMatchObject({ text: 'Sign in to Claude', name: 'Sign in to Claude', tone: 'accent' }));
  it('hover lists each known window with its reset', () =>
    expect(planPill(usage({ seven_day: w(18, '2026-12-11T09:00:00.000Z'), five_hour: w(42, '2026-12-09T15:45:00.000Z') }), SIGNED_IN, now, 'UTC').title)
      .toBe('5-hour: 42%, resets 3:45pm\nWeekly: 18%, resets Fri 9:00am'));
  ```

  - **Hover order.** `five_hour`, `seven_day`, `seven_day_opus`, `seven_day_sonnet`, then the rest alphabetically.
  - **Labels.** `5-hour`, `Weekly`, `Weekly Opus` and `Weekly Sonnet`. Any other window shows its key.
  - **Nothing known.** The title is "Plan usage not known yet".
- [ ] **Step 2: Run it.** `pnpm --filter @agent-office/web test plan-pill`. Expected: FAIL.
- [ ] **Step 3: Implement `planPill`.** Expected: PASS.
- [ ] **Step 4: Update `TopBar`.**
  - **The pill.** `topbar-spend` becomes `<button data-testid="topbar-plan" data-tone={tone} aria-label={name} title={title} onClick={() => setScreen('settings')}>{text}</button>`. Neutral uses the bar's `btn` classes. Accent uses `` `${base} border-accent bg-accent-strong text-white` ``. The `money` colours are no longer used there.
  - **Time.** Times use the browser's zone: `planPill(…, new Date())`.
  - **Working count.** "N working" stays `ACTIVE_STATUSES` only (§6.5).
- [ ] **Step 5: Update the browser tests.**
  - **`helpers.setup`.** It waits for `topbar-plan`.
  - **Names test (`office.spec.ts`).** Also expect `bar.getByRole('button', { name: /^(Plan usage: |Plan limit reached, resets at )/ })` to be visible, alongside every existing name.
  - **`fake-script.json`.** Add `{ "match": "E2E-USAGE", "steps": [{ "rateLimit": { "status": "allowed", "rateLimitType": "five_hour", "utilization": 0.42, "resetsInS": 3600 } }, { "rateLimit": { "status": "allowed", "rateLimitType": "seven_day", "utilization": 0.18, "resetsInS": 259200 } }, { "result": { "costUsd": 0.01 } }] }`.
  - **`plan.spec.ts`, "signed out: the office opens, the pill asks to sign in, and a new task waits":**
    1. `setFakeAuth(page, 'signed_out')` and `setup(page)`. The pill has the text and the accessible name "Sign in to Claude", and `setup-message` has count 0.
    2. Create a `[e2e:quick]` task through the API. After 1 s it is still `queued`.
    3. `setFakeAuth(page, 'signed_in', { check: false })`, open Settings and click `claude-check`. The task reaches `done`.
    4. In `finally`, run `setFakeAuth(page, 'signed_in')`.
  - **`plan.spec.ts`, "a scripted rate-limit step updates the pill":** a task `Report usage E2E-USAGE` makes the pill read "Plan 42% · Week 18%".
- [ ] **Step 6: Run the checks.** `pnpm test && pnpm typecheck`, then the browser tests. Expected: all pass. The names test passes with only the pill's name new.
- [ ] **Step 7: Commit.** `git commit -m "feat(web): the plan pill replaces the spend pill"`

### Task 10: Agents waiting for the plan, and usage wording

**Files:**
- Modify:
  - panels: `web/src/panels/status.ts`, `budget.ts`, `activity.ts`, `TeamList.tsx`, `ActivityTab.tsx`, `HistoryTab.tsx`
  - office: `web/src/office/visual.ts`, `OfficeMap.tsx`, `Labels.tsx`
  - browser tests: `web/e2e/helpers.ts`, `web/e2e/tasks.spec.ts`, `web/e2e/plan.spec.ts`, `web/e2e/fake-script.json`
- Test: `web/test/status.test.ts`, `budget.test.ts`, `activity.test.ts`, `visual.test.ts`, `tower.test.ts`, `look.test.ts`

**Interfaces:**
- Consumes: `formatResetTime` and `snapshot.planUsage.limitedUntil` (Task 5), and `waiting_for_plan` (Task 6).
- Produces:
  - `statusText(status: AgentStatus, limitedUntil: string | null, now: Date, timeZone?: string): string`
  - `usageText(usd: number): string`
  - `isSeated(v: AgentVisual): boolean`
  - the office test id `agent-plan-clock-<agentId>`

- [ ] **Step 1: Write the failing tests.**
  - **`status.test.ts`.**
    - **`statusText`.** `statusText('waiting_for_plan', '2026-12-09T15:45:00Z', new Date('2026-12-09T12:00:00Z'), 'UTC')` is 'Waiting for plan · 3:45pm'. With `limitedUntil` null it is 'Waiting for plan'. `statusText('working', …)` is 'Working'.
    - **Label.** The `budget_reached` label is 'Reached its size cap'.
    - **`statusTask` (P17).** A waiting task beats a newer queued one.
  - **`budget.test.ts`.** `usageText(0.4199)` is '≈ $0.42 usage'.
  - **`activity.test.ts`.** A finished event with `{ subtype: 'success', costUsd: 0.01, numTurns: 1 }` reads 'Done · ≈ $0.01 usage · 1 turn'. A `waiting` event reads as its summary.
  - **`visual.test.ts`, `tower.test.ts` and `look.test.ts` (P17).**
    - `isSeated` is true for `waiting_for_plan`, `queued`, `working`, `waiting_for_you` and an alert, and false for `idle` and `done`.
    - `floorWindows([1], [task(1, 'waiting_for_plan')], {}, T0)` is 'idle'.
    - `screenState(agentVisual(1, [task(1, 'waiting_for_plan')], {}, T0))` is 'off'.
- [ ] **Step 2: Run them.** `pnpm --filter @agent-office/web test status budget activity visual tower look`. Expected: FAIL.
- [ ] **Step 3: Implement the helpers.** Expected: PASS.
- [ ] **Step 4: Update the components.**
  - **`TeamList`.** The row shows `statusText(status, snapshot.planUsage.limitedUntil, new Date())`.
  - **`ActivityTab`.** `task-status` uses `statusText`, and the header reads `` `${usageText(task.costUsd)} of $${task.budgetUsd.toFixed(2)} cap` `` (P23).
  - **`HistoryTab`.** It shows `` `${statusLabel(t.status)} · ${usageText(t.costUsd)}` ``.
  - **`OfficeMap`.** `busyKey` filters with `isSeated`.
  - **`Labels`.** `waiting_for_plan` shows `<StatusIcon testId={`agent-plan-clock-${id}`} title="Waiting for your Claude plan" name="iconClock" />`. There is no tint and no pulse.
- [ ] **Step 5: Update the browser tests.**
  - **`helpers.stopOwnTasks`.** Its `unfinished` list gains `'waiting_for_plan'`, so a test that leaves a waiting task cleans it up.
  - **`tasks.spec.ts`.** The reply test's filter becomes `/^Done · ≈ \$/` (P23).
  - **`fake-script.json`.** Add `{ "match": "E2E-LIMIT", "steps": [{ "say": "Starting" }, { "limit": { "resetsInS": 15 } }, { "say": "Back after the reset" }, { "result": { "costUsd": 0.01 } }] }`.
  - **`plan.spec.ts`, "a scripted limit makes the work wait, then both tasks run"** (`test.setTimeout(90_000)`). Hire agents a and b. Give a the task `Hit the limit E2E-LIMIT`. Then:
    - **Agent a.** `team-row-a` has `data-status="waiting_for_plan"` and the text `Waiting for plan · `.
    - **The pill.** It starts with "Limit · resets ".
    - **The badge.** `enterFloorOf(page, a)`, and `agent-plan-clock-a` is visible.
    - **Agent b.** Give b a `[e2e:quick] after the limit` task, and `team-row-b` stays `queued`.
    - **After the reset.** Both tasks reach `done` (poll up to 40 s), and the pill no longer starts with "Limit".
- [ ] **Step 6: Run the checks.** `pnpm test && pnpm typecheck`, then the browser tests. Expected: all pass.
- [ ] **Step 7: Commit.** `git commit -m "feat(web): agents waiting for the plan wear a clock; costs read as usage"`

### Task 11: README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update the README.**
  - **Requirements.** "An Anthropic API key (entered on the first-run setup screen)" becomes "A Claude Pro, Max or Ultra subscription".
  - **Setup.** Under "Run it", add the setup steps (§9):
    1. sign in with `pnpm claude-login`;
    2. run `pnpm spike` and `pnpm test:smoke` to unlock the real engine.
  - **Status.** The status line keeps the unlock link.
  - **Tests table.** `pnpm test` reads "(no network, no Claude sign-in)". `pnpm test:smoke` reads "Opt-in. One real run on your Claude subscription, after `pnpm claude-login`. It uses a little of your plan".
  - **New section, "Runs on your Claude subscription"**, with these bullets:
    - Agent Office runs on your own Claude subscription through Claude Code's own sign-in, and never bills the API.
    - It's for your own use on your own machine. Don't host it for other people (see [Anthropic's usage policy](https://code.claude.com/docs/en/legal-and-compliance)).
    - Agents share your plan's limits with your own Claude Code use.
    - Keep extra usage turned off in your Claude account settings.
    - At the limit, work waits for the reset.
  - **The section's closing line.** `pnpm claude-logout` signs the app's Claude folder out. The sign-in lives in `~/.agent-office/claude`, separate from your own Claude Code.
- [ ] **Step 2: Check.** `grep -n "API key" README.md`. Expected: only the "never bills the API" line and the policy mention, and no setup step that asks for a key.
- [ ] **Step 3: Commit.** `git commit -m "docs: Agent Office runs on your Claude subscription"`
