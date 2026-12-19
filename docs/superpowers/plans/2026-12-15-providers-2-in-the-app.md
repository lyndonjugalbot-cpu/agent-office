# Providers PR 2: Providers in the App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every agent has a provider (Claude, ChatGPT or Gemini). Settings shows a card for each provider and a fallback order the owner can rearrange. Hire and the agent panel offer the provider choice. Only Claude can run; ChatGPT and Gemini show as "Coming soon" until their engines land in PRs 3 and 4.

**Architecture:**
- **Shared:** the provider list, each provider's models and the fallback order live in shared constants and schemas.
- **Server:**
  - Agents keep their provider in a new column.
  - The fallback order is a key in the existing settings table.
  - A small `providers/` module checks whether ChatGPT and Gemini are installed and signed in. Claude's existing check feeds its card unchanged.
  - The Settings view carries all three statuses and the order.
- **Web:** pure helpers decide what each card and choice shows. The panels render them.

**Tech Stack:** TypeScript, Zod, Fastify, better-sqlite3 migrations, React 19, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-providers-design.md` (sections 4, 5 "Provider status", 7, 9 item 2), with `docs/superpowers/specs/2026-12-15-providers/findings.md` items 2, 6 and 7.

## Global Constraints

- `PROVIDERS = ['claude', 'chatgpt', 'gemini']`; labels "Claude", "ChatGPT", "Gemini". Default fallback order `['claude', 'chatgpt', 'gemini']`.
- Only providers in `RUNNABLE_PROVIDERS` (just `['claude']` in this PR) can be hired or switched to. The server refuses others with a 400 saying "<Label> agents are coming soon." The web shows them greyed out with "Coming soon".
- Existing agents become Claude agents (migration default). Claude's three models and default (`claude-opus-5-5`) are unchanged.
- No new process runs in tests or e2e: when `AGENT_OFFICE_FAKE_AUTH` is set, the ChatGPT and Gemini checks are fakes too (ChatGPT: installed, signed in; Gemini: installed, sign-in can't be checked).
- The status checks never use an API key and never start a run: ChatGPT is checked with `codex login status`, Gemini only by finding `agy` on `PATH` (it has no status command, findings item 7).
- Today's Claude card keeps every `data-testid` it has (`claude-status`, `claude-command`, `claude-held`, `claude-check`), so the existing tests stand.
- Public repo: no personal names, emails or local paths in code, tests or docs.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A stored `providerOrder` that is missing, malformed JSON, or not a permutation of all three (an older or hand-edited database): the server falls back to the default order, without crashing.
2. Editing an agent's model without its provider, to a model of another provider (`{ model: 'claude-haiku-5-5' }` on a ChatGPT agent once ChatGPT is runnable): a 400, not a mismatched pair saved.
3. `codex` present but hanging on `login status` (waiting on a browser): the check times out after `AUTH_CHECK_TIMEOUT_MS` and reads as `unavailable`, not a stuck Settings card.
4. An agent row whose provider is outside `PROVIDERS` (a future or hand-edited value): listing the team still works and shows it as Claude, not a 500 for the whole snapshot.
5. Reordering by keyboard: the up button on the first provider and the down button on the last are disabled, so the order can't get stuck mid-move.

---

## File Structure

- **Shared:**
  - Modify `shared/src/constants.ts`: providers, models per provider, runnable list, default order.
  - Modify `shared/src/schemas.ts`: `provider` on agents and bodies, `ProviderStatus`, `providerOrder` on Settings.
- **Server:**
  - Create `server/migrations/003_agent_provider.sql`.
  - Modify `server/src/store/store.ts` and `server/src/store/types.ts`: the `provider` column.
  - Modify `server/src/team/team.ts`: hire and edit with a provider.
  - Modify `server/src/config/settings.ts`: `providerOrder`, and `providers` on the view.
  - Create `server/src/providers/status.ts`: the ChatGPT and Gemini checks, their parsers and fakes, and `ProviderStatuses`.
  - Create `server/src/api/routes/providers.ts`: Check again for one provider.
  - Modify `server/src/app.ts`: wiring.
- **Web:**
  - Create `web/src/panels/providers.ts`: pure helpers for cards, choices and reordering.
  - Modify `web/src/panels/HiringScreen.tsx`, `web/src/panels/ProfileTab.tsx` and `web/src/panels/SettingsPanel.tsx`.
- **Tests:**
  - Shared: `shared/test/schemas.test.ts`.
  - Server: `server/test/team/team.test.ts`, `server/test/store/store.test.ts` (the migration case), and two new files, `server/test/config/settings.test.ts` and `server/test/providers/status.test.ts`.
  - Web: `web/test/providers.test.ts` (new); `web/e2e/hiring.spec.ts` and `web/e2e/plan.spec.ts`.

**Left for later PRs:** each run's provider in task history, per-provider limits on the cards, and the "sandboxed" activity tag come with the engines (PRs 3 and 4), since nothing but Claude runs before then.

---

### Task 1: Providers and models in shared

**Files:**
- Modify: `shared/src/constants.ts`, `shared/src/schemas.ts`
- Test: `shared/test/schemas.test.ts`

**Interfaces:**
- Produces:
  - `PROVIDERS`, `type Provider`, `PROVIDER_LABELS: Record<Provider, string>`.
  - `PROVIDER_MODELS: Record<Provider, readonly string[]>` = `{ claude: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], chatgpt: ['default'], gemini: ['default'] }`.
  - `DEFAULT_MODELS: Record<Provider, string>` = `{ claude: 'claude-opus-5-5', chatgpt: 'default', gemini: 'default' }`.
  - `RUNNABLE_PROVIDERS: readonly Provider[] = ['claude']`.
  - `DEFAULT_PROVIDER_ORDER: readonly Provider[] = ['claude', 'chatgpt', 'gemini']`.
  - `isModelOf(provider: Provider, model: string): boolean`.
  - `isProviderOrder(v: unknown): v is Provider[]`: true for exactly a permutation of all three.
  - `MODELS`, `Model` and `DEFAULT_MODEL` stay as Claude's (the Claude engine keeps its type).
  - Schemas:
    - `HiredAgent` gains `provider: Provider`, and its `model` becomes `z.string()`.
    - `HireBody` gains `provider` (default `'claude'`). Its `model` becomes optional and is refined: when present it must be a model of the provider.
    - `EditAgentBody` gains optional `provider`, and its `model` becomes optional `z.string()`.
    - New `ProviderStatus = { provider, installed: boolean, state: ClaudeState, detail: string | null, checkedAt: string | null, runnable: boolean }`.
    - `SettingsView` gains `providers: ProviderStatus[]` (in `PROVIDERS` order) and `providerOrder: Provider[]`.
    - `SettingsPutBody` gains `providerOrder` (optional), refined with `isProviderOrder`.

`'default'` is a ruling: Codex has no command that lists models, and `agy models` wasn't run (findings item 6). `'default'` means "the tool's own default model". The engines in PRs 3 and 4 leave `--model` off for it, and they can extend the lists then.

- [ ] **Step 1: Write the failing tests** in `shared/test/schemas.test.ts`:
  - `HireBody.parse({ slug: 'x' })` gives `provider: 'claude'` and no model.
  - `HireBody.safeParse({ slug: 'x', provider: 'chatgpt', model: 'claude-opus-5-5' }).success` is `false`.
  - `HireBody.parse({ slug: 'x', provider: 'gemini', model: 'default' }).model === 'default'`.
  - `isProviderOrder(['gemini', 'claude', 'chatgpt'])` is true; `isProviderOrder(['claude', 'claude', 'gemini'])`, `isProviderOrder(['claude'])` and `isProviderOrder('claude')` are false.
  - `SettingsPutBody.safeParse({ providerOrder: ['claude', 'chatgpt'] }).success` is `false`.
  - `isModelOf('claude', 'default')` is false; `isModelOf('chatgpt', 'default')` is true.
- [ ] **Step 2: Run them, expect FAIL.** `pnpm --filter @agent-office/shared test`. Expected: the new exports don't exist.
- [ ] **Step 3: Implement** the constants and schemas above.
- [ ] **Step 4: Run them, expect PASS.** Same command, all green. Then run `pnpm typecheck`. Expected: errors only in server and web where `model` widened or `provider` is now required (`team.ts`, store, `HiringScreen.tsx`, `ProfileTab.tsx`). Tasks 2 and 5 fix those; note them in the ledger.
- [ ] **Step 5: Commit** "feat(shared): providers, models per provider and the fallback order".

### Task 2: Agents keep a provider

**Files:**
- Create: `server/migrations/003_agent_provider.sql`
- Modify: `server/src/store/store.ts`, `server/src/store/types.ts`, `server/src/team/team.ts`
- Test: `server/test/team/team.test.ts`, `server/test/store/store.test.ts`

**Interfaces:**
- Consumes: Task 1's `Provider`, `DEFAULT_MODELS`, `isModelOf`, `RUNNABLE_PROVIDERS`, `PROVIDER_LABELS`.
- Produces:
  - `AgentRow.provider: string`.
  - `HiredAgent.provider`, read through `asProvider(v: string): Provider`, which gives `'claude'` for any unknown value (Review Focus 4).
  - `team.hire(b)` and `team.edit(id, b)` honour the provider.

The migration file is one statement: `ALTER TABLE hired_agents ADD COLUMN provider TEXT NOT NULL DEFAULT 'claude';`, with a comment like `002`'s.

- [ ] **Step 1: Write the failing tests:**
  - **Migration:** a store opened on a database at `user_version = 2` holding one agent reads that agent back with `provider: 'claude'`.
  - **Hire:**
    - `hire({ slug, provider: 'claude' })` saves `claude-opus-5-5`.
    - `hire({ slug, provider: 'chatgpt' })` throws a 400 (`ValidationError`) with "ChatGPT agents are coming soon."
  - **Edit:**
    - `edit(id, { provider: 'gemini' })` throws the same kind of error, naming Gemini.
    - `edit(id, { model: 'default' })` on a Claude agent throws a 400 (Review Focus 2).
    - `edit(id, { model: 'claude-haiku-5-5' })` saves.
  - **Unknown provider:** a row whose `provider` column holds `'llama'` lists as `provider: 'claude'`.
- [ ] **Step 2: Run them, expect FAIL.** `pnpm --filter @agent-office/server exec vitest run test/team test/store`.
- [ ] **Step 3: Implement:**
  - **Migration and store:** add the migration, and add `'provider'` to the agent column list in `store.ts`.
  - **Hire:** the provider must be in `RUNNABLE_PROVIDERS`. The model is `b.model ?? DEFAULT_MODELS[provider]`.
  - **Edit:**
    - Find the provider the agent will end up with: `b.provider ?? asProvider(row.provider)`.
    - A new provider must be runnable.
    - The model is `b.model`, or that provider's default when the provider changed, or else the current model. It must satisfy `isModelOf`.
- [ ] **Step 4: Run them, expect PASS,** then run the whole server suite. Expected: green, except tests that build a `HiredAgent` literal without `provider`; add `provider: 'claude'` there.
- [ ] **Step 5: Commit** "feat(server): agents keep a provider; only runnable providers can be hired".

### Task 3: The fallback order in Settings

**Files:**
- Modify: `server/src/config/settings.ts`
- Test: `server/test/config/settings.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's `isProviderOrder`, `DEFAULT_PROVIDER_ORDER`, `SettingsPutBody.providerOrder`.
- Produces:
  - `SettingsService.providerOrder(): Provider[]` (PRs 3 and 4 read it).
  - `view().providerOrder`.
  - `createSettings` takes `providers: () => ProviderStatus[]` (Task 4 supplies it; until then tests pass `() => []`).

The order is stored as JSON under the settings key `providerOrder`.

- [ ] **Step 1: Write the failing tests:**
  - `update({ providerOrder: ['gemini', 'claude', 'chatgpt'] })` returns a view with that order, emits `settings.updated` and does not call `onLimitsChanged`.
  - With the stored value `'not json'`, `'["claude"]'` or nothing at all, `providerOrder()` is the default (Review Focus 1).
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Implement** `providerOrder()`: parse the stored value inside a try, and return it only if `isProviderOrder` holds, else a copy of the default. Add `providers` and `providerOrder` to `view()`, and write the key in `update`.
- [ ] **Step 4: Run them, expect PASS,** then the server suite.
- [ ] **Step 5: Commit** "feat(server): the provider fallback order is a setting".

### Task 4: Provider status

**Files:**
- Create: `server/src/providers/status.ts`, `server/src/api/routes/providers.ts`
- Modify: `server/src/app.ts`, `server/src/api/server.ts` (where `claudeRoutes` is registered)
- Test: `server/test/providers/status.test.ts`

**Interfaces:**
- Consumes:
  - `AUTH_CHECK_TIMEOUT_MS` and `AUTH_RECHECK_MS` from `claude/auth-status.ts`.
  - `SettingsService.announce()`.
  - Task 1's `ProviderStatus`, `RUNNABLE_PROVIDERS`.
- Produces:
  - `type ProviderReading = { installed: boolean; state: ClaudeState; detail: string | null }`.
  - `parseCodexLoginStatus(code: number | null, text: string): ProviderReading`:
    - exit 0 with `/Logged in using ChatGPT/i` → `signed_in`, detail `'ChatGPT plan'`;
    - text matching `/api key/i` → `wrong_method`;
    - any other non-zero exit → `signed_out`;
    - `null` (timeout) → `unavailable`.
  - `codexProbe(bin: string | null): () => Promise<ProviderReading>`: runs `codex login status` with `execFile`, the timeout above, and an environment without `OPENAI_API_KEY`/`CODEX_API_KEY`.
  - `agyProbe(bin: string | null)`: installed → `unavailable` with detail `'Antigravity has no sign-in check yet'`; missing → `installed: false`, `unavailable`.
  - `fakeProviderProbes()`: ChatGPT installed and `signed_in`; Gemini installed and `unavailable`.
  - `class ProviderStatuses { constructor({ probes, now, onChange }); statuses(claude: ClaudeView): ProviderStatus[]; check(p: 'chatgpt' | 'gemini'): Promise<ProviderStatus>; start(): void; stop(): void }`.
    - It keeps the last reading per provider, checks both at `start()` and every `AUTH_RECHECK_MS`, and calls `onChange` when a reading changes.
    - `statuses()` builds Claude's entry from the Claude view: installed is `state !== 'unavailable'`; detail is the email and plan, or null.
    - `runnable` is `RUNNABLE_PROVIDERS.includes(provider)`.
  - `POST /api/providers/:provider/status`: Check again for `chatgpt` or `gemini`. It returns the `ProviderStatus`. For `claude` it calls the existing `signInHold.ownerCheck()` and returns Claude's entry. Anything else is a 404.
  - Binaries come from `PATH` (`which codex`, `which agy`), looked up once at start.

- [ ] **Step 1: Write the failing tests:**
  - **The ChatGPT parser:**
    - `parseCodexLoginStatus(0, 'Logged in using ChatGPT')` reads `signed_in`.
    - `(0, 'Logged in using an API key')` reads `wrong_method`.
    - `(1, 'Not logged in')` reads `signed_out`.
    - `(null, '')` reads `unavailable`.
  - **The Gemini probe:** `agyProbe(null)()` resolves `installed: false`.
  - **The hang:** `codexProbe('/bin/sleep')` with the timeout shortened through an optional `timeoutMs` argument resolves `unavailable` in under 2 s (Review Focus 3).
  - **`ProviderStatuses`:**
    - With fake probes, `statuses(claudeView)` returns three entries in `PROVIDERS` order, and only Claude is `runnable: true`.
    - `check('chatgpt')` after the fake flips calls `onChange` once.
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Implement** the module, the route and the wiring:
  - In `app.ts`, use the fakes when `AGENT_OFFICE_FAKE_AUTH` is set, the real probes otherwise.
  - Pass `providers: () => statuses.statuses(claudeView())` to `createSettings`.
  - `onChange` is `settings.announce`, started and stopped with the app as `ClaudeAuth` is.
- [ ] **Step 4: Run them, expect PASS,** then the whole server suite and `pnpm typecheck`.
- [ ] **Step 5: Commit** "feat(server): ChatGPT and Gemini status in Settings".

### Task 5: Provider choice when hiring and in the agent panel

**Files:**
- Create: `web/src/panels/providers.ts`
- Modify: `web/src/panels/HiringScreen.tsx`, `web/src/panels/ProfileTab.tsx`
- Test: `web/test/providers.test.ts`

**Interfaces:**
- Consumes: Task 1's constants; `snapshot.settings.providers`.
- Produces:
  - `modelLabel(model: string): string`: `'default'` → `'Tool default'`, otherwise the id.
  - `providerChoice(s: ProviderStatus): { disabled: boolean; reason: string | null }`. The first rule that applies wins:
    1. not runnable → `'Coming soon'`;
    2. not installed → `'Not installed'`;
    3. `signed_out` or `wrong_method` → `'Not signed in'`;
    4. otherwise enabled.

  The UI pieces:
  - **Hire:** a provider `<select data-testid="hire-provider">` above the model select. Each option reads its label, plus ` · <reason>` and is `disabled` when `providerChoice` says so. The model options are `PROVIDER_MODELS[provider]`, shown with `modelLabel`. Changing the provider resets the model to `DEFAULT_MODELS[provider]`. The body sends `provider` and `model`.
  - **Agent panel:** the same pair as `profile-provider` and `profile-model`, starting from the agent's own values. The save sends `provider` only if it changed.

- [ ] **Step 1: Write the failing tests:**
  - `providerChoice` for each case: not runnable; runnable but not installed; signed out; signed in.
  - Two statuses that are both not runnable and not installed give `'Coming soon'`, since being runnable wins.
  - `modelLabel('default')` is `'Tool default'`.
- [ ] **Step 2: Run them, expect FAIL.** `pnpm --filter @agent-office/web exec vitest run test/providers.test.ts`.
- [ ] **Step 3: Implement** the helper and both panels.
- [ ] **Step 4: Run them, expect PASS,** then the web suite and `pnpm typecheck` (now clean across the workspace).
- [ ] **Step 5: Commit** "feat(web): choose an agent's provider when hiring and in its panel".

### Task 6: Provider cards and the fallback order in Settings

**Files:**
- Modify: `web/src/panels/providers.ts`, `web/src/panels/SettingsPanel.tsx`
- Test: `web/test/providers.test.ts`

**Interfaces:**
- Consumes:
  - Task 4's route.
  - Task 3's `providerOrder`.
  - The existing `claudeStatusView` (Claude's card is today's section, unchanged, under a "Providers" heading).
- Produces:
  - `providerCard(s: ProviderStatus): { line: string; command: string | null }`, for ChatGPT and Gemini:
    - `signed_in` → `'Signed in · ChatGPT plan'` (the detail after a dot, when there is one);
    - `signed_out` → `'Not signed in'` with command `codex login` (ChatGPT) or `agy login` (Gemini);
    - `wrong_method` → `'This sign-in bills the API. Sign in with your ChatGPT plan instead.'` with `codex login`;
    - `unavailable` → `'Not installed'` with no command when `installed` is false, else the detail, or `"Couldn't check the sign-in"`;
    - `checkedAt === null` → `'Checking…'`.

    A card whose provider isn't runnable adds a "Coming soon" tag.
  - `move(order: Provider[], p: Provider, delta: -1 | 1): Provider[]`: a new array with `p` moved one place. It is unchanged at the ends.
  - `reorder(order: Provider[], from: number, to: number): Provider[]`.
  - **The cards:** each is a section with `data-testid="provider-card-<p>"` holding `provider-status-<p>`, `provider-command-<p>` and a Check again button `provider-check-<p>`, which posts to `/api/providers/<p>/status`.
  - **The order:** an ordered list `data-testid="provider-order"`. Each item `provider-order-<p>` is `draggable` and has buttons `provider-up-<p>` and `provider-down-<p>`, with aria-labels "Move <Label> up/down". The first item's up and the last item's down are disabled (Review Focus 5). Each change is sent at once as `PUT /api/settings { providerOrder }`.

- [ ] **Step 1: Write the failing tests:**
  - **Cards:** `providerCard` for each state on both providers.
  - **Moving:**
    - `move(['claude','chatgpt','gemini'], 'claude', -1)` is unchanged;
    - `move(…, 'gemini', -1)` gives `['claude','gemini','chatgpt']`;
    - `move(…, 'gemini', 1)` is unchanged.
  - **Dragging:** `reorder(['claude','chatgpt','gemini'], 2, 0)` gives `['gemini','claude','chatgpt']`.
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Implement** the helpers and the Settings section, using the panel's existing `field` and button styles.
- [ ] **Step 4: Run them, expect PASS,** then the web suite.
- [ ] **Step 5: Commit** "feat(web): provider cards and the fallback order in Settings".

### Task 7: End to end, review, PR

**Files:**
- Modify: `web/e2e/hiring.spec.ts`, `web/e2e/plan.spec.ts`

- [ ] **Step 1: Write the e2e tests:**
  - **Hiring:**
    - The `hire-provider` select has ChatGPT and Gemini options disabled, each reading "Coming soon".
    - Hiring with the default provider still works, and the new agent's panel shows Claude.
  - **Settings:**
    - Three provider cards show. ChatGPT reads "Signed in" (fake) and Gemini "Antigravity has no sign-in check yet".
    - Pressing `provider-up-gemini` twice makes the order Gemini, Claude, ChatGPT, and it stays that way after a reload.
- [ ] **Step 2: Run the full e2e suite** with the dev server stopped and the e2e lock taken. Expected: all green, the existing Settings and hiring tests included.
- [ ] **Step 3: Run the full check:** `pnpm typecheck && pnpm test`. Expected: green.
- [ ] **Step 4: Look at it in the app.** Open Settings and Hire in the dev server, take screenshots, and check the console has no errors.
- [ ] **Step 5: Final review:** a fresh whole-branch review covering the Review Focus list. Fix Critical and Important findings with tests. Then open the PR into develop, listing every ruling and deferred minor.
