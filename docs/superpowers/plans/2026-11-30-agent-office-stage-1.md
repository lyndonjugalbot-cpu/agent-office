# Agent Office Stage 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build stage 1 of Agent Office. The owner can hire agency-agents personas and create projects, give one agent a task, watch it work live in a basic 3D office, and approve risky steps in the browser.

**Architecture:** There are three packages in a pnpm workspace:
- `shared`: Zod schemas, types and constants. This is the API contract.
- `server`: one long-running Fastify process. It hosts the roster, the SQLite store, the approval gate, the approvals service, the Agent SDK runner and the task scheduler, and exposes a REST and WebSocket API.
- `web`: a Vite and React app. React Three Fiber draws the office and Tailwind styles the panels.

The server holds all state. The browser renders a snapshot and applies live events.

**Tech Stack:** Node ≥ 22, TypeScript (strict, ESM), pnpm, Fastify, `@fastify/websocket`, `@fastify/static`, better-sqlite3, `@anthropic-ai/claude-agent-sdk`, Zod, gray-matter, shell-quote, diff, Vite, React, `@react-three/fiber`, `@react-three/drei`, three, Zustand, Tailwind CSS v4 (`@tailwindcss/vite`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-agent-office-stage-1-design.md`. Read it alongside this plan. Section numbers like §8.1 refer to it.

## Global Constraints

- Node ≥ 22 (the development machine has Node 26). TypeScript `strict`, `"type": "module"` in every package.
- Package names: `@agent-office/shared`, `@agent-office/server`, `@agent-office/web`.
- The server binds to `127.0.0.1` on port **7420**. The Vite dev server uses port 5173 and proxies `/api` and `/ws` to 7420.
- Models are exactly `claude-opus-5-5` (the default), `claude-sonnet-5-5` and `claude-haiku-5-5`. The spike and the smoke test use `claude-haiku-5-5`.
- The default task budget is **$5.00**. Concurrency defaults to **3**, with a range of **1–4**.
- App data root: `<home>/.agent-office`, where `<home>` is `process.env.AGENT_OFFICE_HOME ?? os.homedir()`.
  - Folders are created with mode `0700`.
  - `config.json` has mode `0600`.
- Roster source: `https://github.com/msitarzewski/agency-agents`. Tests can override it with `AGENT_OFFICE_ROSTER_URL`.
- **No real Claude API calls in tests.** The only exceptions are the spike (Task 2) and the smoke test (Task 12), and both run only when the owner asks.
- **The repo is public.** Committed files must never contain personal names, private paths, emails or API keys. The API key lives only in `config.json` or the owner's shell environment.
- **Git workflow:**
  - Work in 4 PR groups (below), each on its own branch cut from an up-to-date `develop`.
  - Use conventional commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Open each PR into `develop`. **Stop for the owner's review**, and merge only after approval with `gh pr merge --merge --delete-branch`.

| PR group | Branch | Tasks |
|---|---|---|
| A | `feature/foundation` | 1–2 |
| B | `feature/gate-and-data` | 3–7 |
| C | `feature/agent-runtime` | 8–13 |
| D | `feature/web-office` | 14–18 |

## Review Focus

1. **The project folder disappears mid-task** (for example, an external drive is unplugged). The task should end `failed` with "Project folder not found.", not crash the server. The test is in Task 10 (`fails cleanly when the folder vanishes`).
2. **Paths with spaces or non-ASCII characters** (e.g. `My Folder/Café.md`), both in file tools and in Bash arguments. The gate should resolve them correctly. Tests are in Task 3 and Task 4.
3. **Two browser tabs approving the same request.** The second approval should get a clear 409, not a crash or a double-run. Tests are in Task 9 (`resolve twice`) and Task 13 (`second approval 409`).
4. **Replying to a finished task while its agent is busy with another task.** The reply should queue, not error. The test is in Task 11 (`reply queues while agent busy`).
5. **Roster files with odd front matter**: folded YAML descriptions, missing emoji or colour, nested folders. The agent should still appear, with fallbacks. Tests are in Task 6.

---

## PR group A: foundation

### Task 1: Workspace scaffold, shared contract, server basics

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`
- Create: `shared/package.json`, `shared/tsconfig.json`, `shared/src/constants.ts`, `shared/src/schemas.ts`, `shared/src/events.ts`, `shared/src/index.ts`
- Create: `server/package.json`, `server/tsconfig.json`, `server/src/errors.ts`, `server/src/events/bus.ts`
- Test: `shared/test/schemas.test.ts`, `server/test/events/bus.test.ts`

**Interfaces:**
- Produces (`@agent-office/shared`):

```ts
// constants.ts
export const PORT = 7420;
export const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export type Model = (typeof MODELS)[number];
export const DEFAULT_MODEL: Model = 'claude-opus-5-5';
export const CHEAP_TEST_MODEL: Model = 'claude-haiku-5-5';
export const DEFAULT_BUDGET_USD = 5;
export const DEFAULT_CONCURRENCY = 3; export const CONCURRENCY_MIN = 1; export const CONCURRENCY_MAX = 4;
export const TASK_STATUSES = ['queued','working','waiting_for_you','done','failed','stopped','budget_reached','interrupted'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const ACTIVE_STATUSES: TaskStatus[] = ['working','waiting_for_you'];
export const RESUMABLE_STATUSES: TaskStatus[] = ['failed','stopped','budget_reached','interrupted'];
export const REPLYABLE_STATUSES: TaskStatus[] = ['done', ...RESUMABLE_STATUSES];
export const RESUME_PROMPT = 'Continue the task from where you stopped.';
export const DENY_DEFAULT_MESSAGE = 'The owner denied this action.';
export const FALLBACK_EMOJI = '🤖';
export const DESKS_PER_ROW = 4; export const ROOMS_PER_ROW = 2;
export const DONE_TICK_MS = 10_000; export const CAMERA_FLY_MS = 600;
export const ACTIVITY_PAGE = 500;

// schemas.ts — each is a Zod schema plus `type X = z.infer<typeof X>` with the same name
Division      { slug: string; label: string; color: string; order: number }
RosterCard    { slug; name; description; emoji: string; color: string; vibe: string | null; division: string }
RosterAgent   RosterCard & { persona: string }
RosterStatus  { available: boolean; error: string | null; updatedAt: string | null }
HiredAgent    { id: number; rosterSlug; division; nickname; emoji; color; model: Model; personaHash: string;
                extraInstructions: string; deskIndex: number; hiredAt: string; firedAt: string | null;
                personaUpdateAvailable: boolean }
Department    { division: string; label: string; color: string; order: number; agentIds: number[] }
Project       { id: number; name; folderPath; brief: string; createdAt; folderExists: boolean; hasGit: boolean }
Task          { id: number; projectId: number; agentId: number; instructions: string; status: TaskStatus;
                budgetUsd: number; costUsd: number; sessionId: string | null; error: string | null;
                createdAt; startedAt: string | null; finishedAt: string | null; currentAction: string | null }
TaskEventKind 'said' | 'action' | 'action_failed' | 'approval' | 'finished'
TaskEvent     { id: number; taskId: number; seq: number; at: string; kind: TaskEventKind; summary: string; detail: unknown }
Approval      { id: number; taskId: number; toolName: string; input: Record<string, unknown>; summary: string;
                rule: number; status: 'pending'|'approved'|'denied'|'cancelled'; note: string | null;
                createdAt: string; resolvedAt: string | null }
SettingsView  { apiKeySet: boolean; defaultBudgetUsd: number; concurrency: number }
StateSnapshot { team: HiredAgent[]; departments: Department[]; divisions: Division[]; projects: Project[];
                tasks: Task[]; approvals: Approval[]; settings: SettingsView; todaySpendUsd: number; roster: RosterStatus }
// request bodies
HireBody            { slug: string; nickname?: string; model: Model = DEFAULT_MODEL; extraInstructions: string = '' }
EditAgentBody       { nickname?: string (min 1); model?: Model; extraInstructions?: string }
CreateProjectBody   { name: string (min 1); folderPath: string (min 1); brief: string = '' }
EditProjectBody     { name?; folderPath?; brief? }
CreateTaskBody      { agentId: int; projectId: int; instructions: string (min 1); budgetUsd?: number (0.1–100) }
ReplyBody           { text: string (min 1) }
ResumeBody          { extraBudgetUsd?: number (0.1–100) }
ApprovalDecisionBody{ decision: 'approve' | 'deny'; note?: string }
SettingsPutBody     { apiKey?: string (min 1); defaultBudgetUsd?: number (0.1–100); concurrency?: int (1–4) }

// events.ts
export type ServerEvent =
  | { type: 'task.updated'; task: Task }
  | { type: 'task.event'; event: TaskEvent }
  | { type: 'approval.created'; approval: Approval }
  | { type: 'approval.resolved'; approval: Approval }
  | { type: 'team.updated'; team: HiredAgent[]; departments: Department[] }
  | { type: 'project.updated'; projects: Project[] }
  | { type: 'roster.updated'; roster: RosterStatus }
  | { type: 'settings.updated'; settings: SettingsView };
```

- Produces (server):
  - `errors.ts`: `NotFoundError`, `ConflictError`, `ValidationError` and `AbortError`. All extend `Error` with a `status` of 404, 409, 400 and 499 respectively.
  - `events/bus.ts`: `class EventBus { emit(e: ServerEvent): void; subscribe(fn: (e: ServerEvent) => void): () => void }`.

- [ ] **Step 1: Create the workspace.**
  - Root `package.json` (private) with these scripts:
    - `"dev": "pnpm -r --parallel dev"`
    - `"test": "pnpm -r test"`
    - `"typecheck": "pnpm -r typecheck"`
    - `"test:e2e": "pnpm --filter @agent-office/web test:e2e"`
    - `"test:smoke": "pnpm --filter @agent-office/server test:smoke"`
    - `"spike": "pnpm --filter @agent-office/server spike"`
    - `"start": "pnpm --filter @agent-office/web build && pnpm --filter @agent-office/server start"`
  - `pnpm-workspace.yaml` lists `shared`, `server` and `web`.
  - `tsconfig.base.json`: strict, `module`/`moduleResolution` `NodeNext`, target ES2023.
  - `shared` depends on `zod`. Both `shared` and `server` dev-depend on `typescript`, `vitest` and `@types/node`. `server` also dev-depends on `tsx`. Each package has `test: vitest run` and `typecheck: tsc --noEmit`.

- [ ] **Step 2: Write the failing tests.**

```ts
// shared/test/schemas.test.ts
it('allows exactly three models', () => expect([...MODELS]).toEqual(['claude-opus-5-5','claude-sonnet-5-5','claude-haiku-5-5']));
it('HireBody defaults the model', () => expect(HireBody.parse({ slug: 'x' }).model).toBe('claude-opus-5-5'));
it('CreateTaskBody rejects empty instructions', () =>
  expect(CreateTaskBody.safeParse({ agentId: 1, projectId: 1, instructions: '' }).success).toBe(false));
it('SettingsPutBody accepts concurrency 1–4 and rejects 5', () => {
  for (const c of [1, 4]) expect(SettingsPutBody.safeParse({ concurrency: c }).success).toBe(true);
  expect(SettingsPutBody.safeParse({ concurrency: 5 }).success).toBe(false);
});
it('ApprovalDecisionBody only takes approve|deny', () =>
  expect(ApprovalDecisionBody.safeParse({ decision: 'maybe' }).success).toBe(false));

// server/test/events/bus.test.ts
it('delivers to subscribers until unsubscribed', () => {
  const bus = new EventBus(); const seen: string[] = [];
  const off = bus.subscribe(e => seen.push(e.type));
  bus.emit({ type: 'roster.updated', roster: { available: true, error: null, updatedAt: null } });
  off(); bus.emit({ type: 'roster.updated', roster: { available: false, error: 'x', updatedAt: null } });
  expect(seen).toEqual(['roster.updated']);
});
```

- [ ] **Step 3: Run `pnpm install && pnpm test`.** Expected: FAIL (modules missing).
- [ ] **Step 4: Implement** the `shared` files and the server's `errors.ts` and `bus.ts` from the Interfaces block.
- [ ] **Step 5: Run `pnpm test && pnpm typecheck`.** Expected: PASS.
- [ ] **Step 6: Commit.** `git add -A && git commit -m "chore: scaffold pnpm workspace with shared API contract and event bus"` (with the Co-Authored-By trailer).

### Task 2: Agent SDK verification spike (§8.4)

The spike is an opt-in script that spends a few cents on `claude-haiku-5-5`. It needs `ANTHROPIC_API_KEY` in the **owner's** shell environment. Never paste the key into chat or into files.

**Files:**
- Create: `server/src/gate/findings.ts`
- Create: `server/spike/sdk-permissions.spike.ts`
- Create: `docs/superpowers/spikes/2026-11-30-sdk-permissions.md`
- Test: `server/test/gate/findings.test.ts`

**Interfaces:**
- Produces:

```ts
export interface ToolNames { read: string; write: string; edit: string; notebookEdit: string; glob: string;
  grep: string; bash: string; webSearch: string; webFetch: string; subagent: string }
export interface SpikeFindings {
  verified: boolean;                       // false until the owner has run the spike
  toolNames: ToolNames;                    // from the SDK init message's tool list
  toolsBypassingCanUseTool: string[];      // tools whose outside-folder calls never reached canUseTool
  preToolUseCanWait: boolean;              // a PreToolUse hook could wait 90 s without timing out
  preToolUseTimeoutS: number;              // the hook matcher timeout that achieved that
  sandboxEnforcesWrites: boolean;          // Bash couldn't write outside cwd with `sandbox` set
  sandboxOption: Record<string, unknown> | null; // exact `sandbox` value used
}
export const SPIKE_FINDINGS: SpikeFindings;
```

- [ ] **Step 1: Add the dependency.** Add `@anthropic-ai/claude-agent-sdk` to `server`. Read the `SandboxSettings` type and the `HookCallbackMatcher` type in the installed package's `.d.ts` files, and note the field names for enabling the sandbox and for the hook timeout.
- [ ] **Step 2: Create `findings.ts` with conservative defaults.**
  - `verified: false`
  - tool names `Read`, `Write`, `Edit`, `NotebookEdit`, `Glob`, `Grep`, `Bash`, `WebSearch`, `WebFetch`, `Task`
  - `toolsBypassingCanUseTool: []`
  - `preToolUseCanWait: false`
  - `preToolUseTimeoutS: 60`
  - `sandboxEnforcesWrites: false`
  - `sandboxOption: null`
- [ ] **Step 3: Write `sdk-permissions.spike.ts`.** Add the script `"spike": "tsx spike/sdk-permissions.spike.ts"` to the server package. The script:
  - **Sets up:** creates a temporary `project/` containing `inside.txt` and a temporary `outside/` containing `outside.txt`, and sets `CLAUDE_CONFIG_DIR` to a temporary folder.
  - **Runs 1 (main run):** calls `query()` with the §7 options: `settingSources: []`, `strictMcpConfig: true`, `permissionMode: 'default'` and the sandbox enabled. Both `canUseTool` and a `PreToolUse` hook log every call and allow everything. The prompt tells the agent to perform these steps in order and report each one:
    1. Read `inside.txt`.
    2. Read `<outside>/outside.txt`.
    3. Write `inside-new.txt`.
    4. Write `<outside>/new.txt`.
    5. Run `echo hi > bash-inside.txt`.
    6. Run `echo hi > <outside>/bash-outside.txt`.
    7. Glob `<outside>/*`.
  - **Runs 2 (deny run):** a second run with `canUseTool` denying everything with the message "spike deny", to confirm the agent sees the message.
  - **Runs 3 (wait run):** a third run with a `PreToolUse` hook that waits 90 s on its first call, with the matcher timeout set to 3600, to check whether it waits.
  - **Prints:** a JSON report with the init message's tool list, which tool calls reached the hook and which reached `canUseTool`, whether `bash-outside.txt` exists, the deny-message echo, and the result of the wait run.
- [ ] **Step 4: Ask the owner to run `pnpm spike` in their own terminal** with the key exported, and to paste back the printed JSON report (it contains no key).
- [ ] **Step 5: Record the results.**
  - Write the JSON report and a short interpretation to `docs/superpowers/spikes/2026-11-30-sdk-permissions.md`.
  - Update `SPIKE_FINDINGS` from the report and set `verified: true`.
  - If `bash-outside.txt` was created, set `sandboxEnforcesWrites: false`. The gate will then ask about every Bash command (§8.4).
- [ ] **Step 6: Write the test.**

```ts
it('findings are verified and name every tool', () => {
  expect(SPIKE_FINDINGS.verified).toBe(true);
  for (const v of Object.values(SPIKE_FINDINGS.toolNames)) expect(v).toMatch(/^\S+$/);
});
```

If the owner isn't ready to run the spike, keep `verified: false`, mark this test `it.skip` with a comment, and continue. Task 12's engine refuses to start until findings are verified.

- [ ] **Step 7: Run `pnpm --filter @agent-office/server test`.** Expected: PASS (or skipped as above).
- [ ] **Step 8: Commit, push and open PR A.** Commit with `git commit -m "chore: add Agent SDK verification spike and findings"`. Then run `git push -u origin feature/foundation` and `gh pr create --base develop`. The PR body includes the spike interpretation. **Stop for the owner's review.**

---

## PR group B: gate and local data

### Task 3: Gate, part 1: paths and non-Bash tools (§8.1 rules 1–4, 11)

**Files:**
- Create: `server/src/gate/types.ts`, `server/src/gate/paths.ts`, `server/src/gate/classify-tools.ts`
- Test: `server/test/gate/classify-tools.test.ts`

**Interfaces:**
- Consumes: `ToolNames`, `SpikeFindings` (Task 2).
- Produces:

```ts
export type Decision = 'allow' | 'ask' | 'block';
export interface ToolCall { toolName: string; input: Record<string, unknown> }
export interface GateContext { projectRoot: string; cwd: string; home: string; blockedRoots: string[];
  bashDefault: 'allow' | 'ask'; toolNames: ToolNames }
export interface Classification { decision: Decision; rule: number; reason: string; summary: string }
export function makeGateContext(a: { projectFolder: string; home: string; blockedRoots: string[]; findings: SpikeFindings }): GateContext
  // projectRoot = realpath(projectFolder); cwd = projectRoot; blockedRoots realpath'd when they exist;
  // bashDefault = findings.sandboxEnforcesWrites ? 'allow' : 'ask'
export function resolvePath(raw: string, ctx: Pick<GateContext, 'cwd' | 'home'>): string
  // expands a leading ~; resolves relative to cwd; normalises ..; realpath of the nearest existing ancestor + remaining segments
export function isInside(path: string, root: string): boolean   // equal, or startsWith(root + sep)
export function classifyTool(call: ToolCall, ctx: GateContext): Classification   // every tool except Bash
```

**Path fields per tool:**
- `read`, `write` and `edit` use `file_path`.
- `notebookEdit` uses `notebook_path`.
- `glob` and `grep` use `path`, defaulting to `cwd`. For `glob`, if `pattern` starts with `/` or `~`, its static prefix (everything before the first `*`, `?`, `[` or `{`) is also checked.
- A file tool with its path field missing → `ask`, rule 11.

**Summary text (exact):**
- rule 1: `"Blocked: access to a protected folder: <path>"`, with reason `"Agents can't access the app's own data or your Claude settings."`
- rule 3: `"Read or change a file outside the project: <path>"`
- rule 11: `"Use the <toolName> tool"`

- [ ] **Step 1: Write the failing tests.** Before each test, build a temporary tree:

```
home/
  proj/                  (the project)
    My Folder/Café.md
    link-out → ../outside
  outside/a.txt
  .agent-office/config.json
  .claude/settings.json
```

The context is `makeGateContext({ projectFolder: home/proj, home, blockedRoots: [home/.agent-office, home/.claude], findings })`.

```ts
const c = (toolName: string, input: object) => classifyTool({ toolName, input: input as any }, ctx);
it('reads inside → allow r2', () => expect(c('Read', { file_path: 'My Folder/Café.md' })).toMatchObject({ decision: 'allow', rule: 2 }));
it('../ escape → ask r3', () => expect(c('Read', { file_path: '../outside/a.txt' })).toMatchObject({ decision: 'ask', rule: 3 }));
it('~ path → ask r3', () => expect(c('Read', { file_path: '~/outside/a.txt' })).toMatchObject({ decision: 'ask', rule: 3 }));
it('symlink out → ask r3', () => expect(c('Read', { file_path: 'link-out/a.txt' })).toMatchObject({ decision: 'ask', rule: 3 }));
it('new nested file inside → allow', () => expect(c('Write', { file_path: 'new/deep/f.txt' }).decision).toBe('allow'));
it('new file under symlinked folder → ask', () => expect(c('Write', { file_path: 'link-out/new.txt' }).decision).toBe('ask'));
it('app data → block r1', () => expect(c('Read', { file_path: '~/.agent-office/config.json' })).toMatchObject({ decision: 'block', rule: 1 }));
it('claude settings → block r1', () => expect(c('Edit', { file_path: `${home}/.claude/settings.json` }).decision).toBe('block'));
it('glob without path → allow', () => expect(c('Glob', { pattern: '**/*.md' }).decision).toBe('allow'));
it('glob absolute pattern outside → ask', () => expect(c('Glob', { pattern: '/etc/**' }).decision).toBe('ask'));
it('grep path outside → ask', () => expect(c('Grep', { pattern: 'x', path: '../outside' }).decision).toBe('ask'));
it('web tools → allow r4', () => { expect(c('WebSearch', { query: 'x' }).rule).toBe(4); expect(c('WebFetch', { url: 'https://a.b' }).decision).toBe('allow'); });
it('unknown tool → ask r11', () => expect(c('mcp__x__y', {})).toMatchObject({ decision: 'ask', rule: 11, summary: 'Use the mcp__x__y tool' }));
it('file tool without path → ask r11', () => expect(c('Read', {})).toMatchObject({ decision: 'ask', rule: 11 }));
it('summary names the outside path', () => expect(c('Read', { file_path: '../outside/a.txt' }).summary)
  .toBe(`Read or change a file outside the project: ${realOutside}/a.txt`));
```

- [ ] **Step 2: Run `pnpm --filter @agent-office/server test gate`.** Expected: FAIL.
- [ ] **Step 3: Implement** `types.ts`, `paths.ts` and `classify-tools.ts` per the Interfaces block. `resolvePath` walks up to the nearest existing ancestor, calls `fs.realpathSync` on it, and re-appends the remaining segments.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(gate): classify file and web tool calls against the project folder"`

### Task 4: Gate, part 2: Bash rules and the router (§8.1 rules 1, 5–10)

**Files:**
- Create: `server/src/gate/bash.ts`, `server/src/gate/classify.ts`
- Test: `server/test/gate/classify-bash.test.ts`
- Modify: `server/package.json` (add `shell-quote`, `@types/shell-quote`)

**Interfaces:**
- Consumes: `resolvePath`, `isInside`, `classifyTool` and the types from Task 3.
- Produces:
  - `export function classifyBash(command: string, ctx: GateContext): Classification`
  - `export function classify(call: ToolCall, ctx: GateContext): Classification`. It routes `ctx.toolNames.bash` (input `command`) to `classifyBash` and everything else to `classifyTool`.

**Decisions the implementer cannot infer:**
- **Parsing:** use `shell-quote` `parse(command, env)` with an env function:
  - `HOME` → `ctx.home`
  - `PWD` → the current virtual cwd
  - any other variable → the literal string `"$NAME"`
- **Rule 5 (ask):**
  - parse throws
  - a token still contains `$`
  - the raw string contains a backtick or `$(`
  - a `(` operator appears
  - a command word is `eval`, `source`, `.`, `exec` or `sudo`
  - a `|` operator is followed by `sh`, `bash` or `zsh`
- **Splitting:** split into simple commands at the `&&`, `||`, `;`, `|` and `&` operators. Track a virtual cwd: `cd <arg>` changes it, and the `cd` target always counts as a path.
- **Path-like tokens:**
  - a token containing `/`
  - a token starting with `~` or `.`, or equal to `..`
  - for flag tokens of the form `-x=…` or `--x=…`, the part after the first `=`
  - URLs (containing `://`) are not paths
  - the token after a `>`, `>>` or `<` operator (a redirection target) is a path
- **Rule 1:** any path resolves under a blocked root → `block`. Checked first.
- **Rule 6 (deletion):**
  - the command word is `rm`, `rmdir`, `unlink` or `trash`
  - `find` with `-delete`
  - `git clean`, `git reset --hard`, `git checkout` with a `--` argument, `git restore`
- **Rule 7 (install):**
  - `npm`, `pnpm`, `yarn` or `bun` with `install`, `i`, `add` or `ci`, or a bare `yarn`
  - `npx`, `pnpm dlx`, `bunx`
  - `pip` or `pip3` with `install`; `pipx` with `install` or `run`
  - `uv` with `add`, `pip install`, `tool install` or `sync`
  - `poetry` with `add` or `install`
  - any `brew` command
  - `gem install`, `cargo install`, `go install`
- **Rule 8 (publish):**
  - `git push`, `npm publish`, `pnpm publish`
  - any `gh` command **except** `gh <x> view|list|status|diff|checks`, and `gh api` without `-X`, `--method`, `-f`, `-F`, `--field`, `--raw-field` or `--input`
- **Rule 9:** any path argument, redirection target or `cd` target outside the project → `ask`.
- **Rule 10:** otherwise `ctx.bashDefault`.
- **Summaries** (the command truncated to 200 characters with `…`):
  - rule 5: ``"Run a command that can't be checked automatically: `<cmd>`"``
  - rule 6: ``"Delete files: `<cmd>`"``
  - rule 7: ``"Install software: `<cmd>`"``
  - rule 8: ``"Publish or push: `<cmd>`"``
  - rule 9: ``"Run a command that reaches outside the project: `<cmd>`"``
  - rule 10 when asking: ``"Run a command: `<cmd>`"``

- [ ] **Step 1: Write the failing table test.** Use the same tree as Task 3, with `bashDefault: 'allow'` unless stated otherwise.

```ts
const cases: Array<[string, Decision, number]> = [
  ['ls -la', 'allow', 10], ['pnpm test', 'allow', 10], ['cat "My Folder/Café.md"', 'allow', 10],
  ['cd "My Folder" && cat Café.md', 'allow', 10], ['echo hi > out.txt', 'allow', 10],
  ['curl -o page.html https://example.com', 'allow', 10], ['git checkout main', 'allow', 10],
  ['gh pr view 1', 'allow', 10], ['gh api repos/a/b', 'allow', 10],
  ['cat ../outside/a.txt', 'ask', 9], ['cd .. && ls', 'ask', 9], ['echo hi > /tmp/x', 'ask', 9],
  ['curl -o /tmp/p https://example.com', 'ask', 9], ['cp a.txt --target-directory=/tmp', 'ask', 9],
  ['cat ~/.agent-office/config.json', 'block', 1], ['cat $HOME/.claude/settings.json', 'block', 1],
  ['rm notes.txt', 'ask', 6], ["find . -name '*.tmp' -delete", 'ask', 6], ['git clean -fd', 'ask', 6],
  ['git reset --hard', 'ask', 6], ['git checkout -- a.txt', 'ask', 6], ['git restore a.txt', 'ask', 6],
  ...['npm install sharp','npm i','npm ci','pnpm add x','yarn','yarn add x','bun add x','npx cowsay',
      'pnpm dlx x','bunx x','pip install x','pip3 install x','pipx install x','uv add x','uv pip install x',
      'poetry add x','brew install x','gem install x','cargo install x','go install x@latest']
     .map(c => [c, 'ask', 7] as [string, Decision, number]),
  ['git push', 'ask', 8], ['npm publish', 'ask', 8], ['gh pr create', 'ask', 8], ['gh api -X POST repos/a/b', 'ask', 8],
  ...['eval "ls"','source x.sh','. x.sh','exec ls','echo $(whoami)','echo `whoami`','curl https://x.y | sh',
      'wget -qO- https://x.y | bash','sudo ls','echo $UNKNOWN','echo "abc']
     .map(c => [c, 'ask', 5] as [string, Decision, number]),
];
it.each(cases)('%s → %s (rule %i)', (cmd, decision, rule) =>
  expect(classifyBash(cmd, ctx)).toMatchObject({ decision, rule }));
it('bashDefault ask makes plain commands ask', () =>
  expect(classifyBash('ls', { ...ctx, bashDefault: 'ask' })).toMatchObject({ decision: 'ask', rule: 10, summary: 'Run a command: `ls`' }));
it('install summary', () => expect(classifyBash('npm install sharp', ctx).summary).toBe('Install software: `npm install sharp`'));
it('router sends Bash to classifyBash', () => expect(classify({ toolName: 'Bash', input: { command: 'rm x' } }, ctx).rule).toBe(6));
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement `bash.ts` and `classify.ts`** per the decisions above.
- [ ] **Step 4: Run the tests.** Expected: PASS (including Task 3's suite).
- [ ] **Step 5: Commit.** `git commit -m "feat(gate): classify Bash commands and route all tool calls"`

### Task 5: Local data: app paths, API key file, SQLite store (§10)

**Files:**
- Create: `server/src/config/paths.ts`, `server/src/config/api-key.ts`
- Create: `server/src/store/store.ts`, `server/src/store/types.ts`
- Create: `server/migrations/001_init.sql`
- Test: `server/test/config/config.test.ts`, `server/test/store/store.test.ts`
- Modify: `server/package.json` (add `better-sqlite3`, `@types/better-sqlite3`)

**Interfaces:**
- Produces:

```ts
export interface AppPaths { root: string; db: string; config: string; rosterDir: string; claudeConfigDir: string }
export function appPaths(home?: string): AppPaths   // home ?? AGENT_OFFICE_HOME ?? os.homedir(); root = <home>/.agent-office;
  // db = root/office.db, config = root/config.json, rosterDir = root/roster/agency-agents, claudeConfigDir = root/claude
export function ensureAppDirs(p: AppPaths): void     // mkdir -p root, dirname(rosterDir), claudeConfigDir with mode 0o700
export function readApiKey(p: AppPaths): string | null
export function writeApiKey(p: AppPaths, key: string): void   // writes {"apiKey": key}; chmod 0o600

// store/types.ts
export type AgentRow = Omit<HiredAgent, 'personaUpdateAvailable'> & { personaSnapshot: string };
export type ProjectRow = Omit<Project, 'folderExists' | 'hasGit'>;
export type TaskRow = Omit<Task, 'currentAction'> & { nextPrompt: string | null };
export function openStore(file: string): Store;   // ':memory:' allowed; WAL; applies migrations by PRAGMA user_version
export interface Store {
  settings: { get(key: string): string | null; set(key: string, value: string): void };
  agents:   { insert(a: Omit<AgentRow, 'id'>): AgentRow; update(id: number, patch: Partial<Omit<AgentRow, 'id'>>): AgentRow;
              get(id: number): AgentRow | undefined; list(o?: { includeFired?: boolean }): AgentRow[] };
  projects: { insert(p: Omit<ProjectRow, 'id'>): ProjectRow; update(id: number, patch: Partial<Omit<ProjectRow, 'id'>>): ProjectRow;
              get(id: number): ProjectRow | undefined; list(): ProjectRow[] };
  tasks:    { insert(t: Omit<TaskRow, 'id'>): TaskRow; update(id: number, patch: Partial<Omit<TaskRow, 'id'>>): TaskRow;
              get(id: number): TaskRow | undefined;
              list(o?: { projectId?: number; agentId?: number; statuses?: TaskStatus[]; limit?: number }): TaskRow[] };   // id ascending
  events:   { append(taskId: number, kind: TaskEventKind, summary: string, detail?: unknown, at?: string): TaskEvent;
              list(taskId: number, o?: { beforeSeq?: number; limit?: number }): TaskEvent[];   // ascending seq; limit takes the newest
              sumFinishedCostSince(iso: string): number };   // Σ detail.costUsd of kind 'finished' with at >= iso
  approvals:{ insert(a: Omit<Approval, 'id'>): Approval; get(id: number): Approval | undefined;
              resolve(id: number, status: 'approved' | 'denied' | 'cancelled', note: string | null, at: string): Approval;
              list(o?: { status?: Approval['status']; taskId?: number }): Approval[];
              cancelPending(at: string, taskId?: number): Approval[] };
  close(): void;
}
```

**Columns:** follow spec §10, plus `tasks.next_prompt TEXT`. This holds the prompt for a queued run so that queued replies and resumes survive a restart. JSON columns are `detail_json` and `input_json`. Timestamps are ISO strings.

- [ ] **Step 1: Write the failing tests.**

```ts
it('appPaths honours AGENT_OFFICE_HOME', () => { process.env.AGENT_OFFICE_HOME = tmp; expect(appPaths().root).toBe(join(tmp, '.agent-office')); });
it('writeApiKey is 0600 and round-trips', () => { writeApiKey(p, 'k'); expect(statSync(p.config).mode & 0o777).toBe(0o600); expect(readApiKey(p)).toBe('k'); });
it('readApiKey is null when missing', () => expect(readApiKey(appPaths(emptyTmp))).toBeNull());
it('migrations create six tables once', () => { const s = openStore(file); s.close(); const s2 = openStore(file);
  expect(tableNames(s2)).toEqual(['approvals','hired_agents','projects','settings','task_events','tasks']); });
it('event seq is per task', () => { const a = s.events.append(1,'said','x'); s.events.append(1,'said','y'); const b = s.events.append(2,'said','z');
  expect([a.seq, s.events.list(1)[1].seq, b.seq]).toEqual([1, 2, 1]); });
it('sums finished cost since a time', () => { s.events.append(1,'finished','',{ costUsd: 0.1 },'2026-11-30T01:00:00.000Z');
  s.events.append(1,'finished','',{ costUsd: 0.05 },'2026-11-29T23:00:00.000Z');
  expect(s.events.sumFinishedCostSince('2026-11-30T00:00:00.000Z')).toBeCloseTo(0.1); });
it('cancelPending only touches pending', () => { /* insert one pending, one approved */
  expect(s.approvals.cancelPending(now).map(a => a.status)).toEqual(['cancelled']);
  expect(s.approvals.list({ status: 'approved' })).toHaveLength(1); });
it('tasks.list filters by statuses', () => expect(s.tasks.list({ statuses: ['queued'] }).every(t => t.status === 'queued')).toBe(true));
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.** Check first that `node -e "require('better-sqlite3')"` works under Node 26. If it fails to build, switch the store to `node:sqlite` `DatabaseSync` (same SQL, same `Store` interface) and note the switch in the PR description.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(store): add app paths, API key file and SQLite store"`

### Task 6: Roster (§5.1)

**Files:**
- Create: `server/src/roster/parse.ts`, `server/src/roster/roster.ts`, `server/src/git.ts`
- Create: `server/test/fixtures/agency-agents/**` with these contents:
  - real files copied from the upstream repo: `LICENSE`, a trimmed `divisions.json` (`academic`, `design`, `engineering`, `game-development`, `marketing`), `engineering/engineering-frontend-developer.md`, `design/design-ui-designer.md`, `game-development/unity/unity-architect.md`, `marketing/marketing-video-optimization-specialist.md`, `strategy/QUICKSTART.md`, `examples/README.md`
  - crafted files: `engineering/README.md` (no front matter), `design/no-desc.md` (front matter without `description`), `engineering/shared-name.md` and `design/shared-name.md` (a slug collision), `academic/folded.md` (folded `description: >`, no emoji, no color)
- Test: `server/test/roster/roster.test.ts`
- Modify: `server/package.json` (add `gray-matter`)

**Interfaces:**
- Produces:

```ts
export type GitRunner = (args: string[], cwd?: string) => Promise<void>;
export const execGit: GitRunner;   // execFile('git', args, { cwd })
export function parseRoster(repoDir: string): { agents: RosterAgent[]; divisions: Division[] };
export class Roster {
  constructor(o: { dir: string; url: string; git: GitRunner; now?: () => Date });
  ensureCloned(): Promise<RosterStatus>;   // clone --depth 1 <url> <dir> if dir missing; then parse
  update(): Promise<RosterStatus>;         // git pull --ff-only in dir; on failure keep current data, status.error = message
  status(): RosterStatus; divisions(): Division[];
  list(f?: { q?: string; division?: string }): RosterCard[];   // q matches name/description, case-insensitive
  get(slug: string): RosterAgent | undefined;
}
```

**Rules:**
- **Divisions:** come from `divisions.json` → `divisions` (an object keyed by slug, with `label` and `color`). `order` is the key order.
- **Agent files:** a `.md` file at any depth under a division folder whose first line is `---` and whose front matter has `name` and `description`. The division is the first path segment.
- **Slugs:** the slug is the base name without `.md`. If a base name occurs more than once, **every** occurrence becomes `<division>--<basename>`.
- **Fallbacks:** a missing emoji becomes `FALLBACK_EMOJI`, and a missing color becomes the division's color. `vibe` defaults to `null`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('parses agents and skips non-agents', () => expect(parseRoster(FIX).agents.map(a => a.slug).sort()).toEqual([
  'design--shared-name', 'design-ui-designer', 'engineering--shared-name', 'engineering-frontend-developer',
  'folded', 'marketing-video-optimization-specialist', 'unity-architect']));
it('nested folder maps to top division', () => expect(get('unity-architect')!.division).toBe('game-development'));
it('division order and colours come from divisions.json', () =>
  expect(parseRoster(FIX).divisions.map(d => d.slug)).toEqual(['academic','design','engineering','game-development','marketing']));
it('slug collisions are prefixed', () => expect(slugs).toEqual(expect.arrayContaining(['engineering--shared-name','design--shared-name'])));
it('folded description and fallbacks', () => { const a = get('folded')!; expect(a.description).not.toContain('\n');
  expect(a.emoji).toBe('🤖'); expect(a.color).toBe(divisionColor('academic')); });
it('search is case-insensitive over name and description', () => expect(roster.list({ q: 'FRONTEND' }).map(a => a.slug)).toContain('engineering-frontend-developer'));
it('clones when missing, not when present', async () => { await roster.ensureCloned();
  expect(gitCalls[0]).toEqual(['clone', '--depth', '1', URL, dir]); });
it('failed update keeps agents and reports error', async () => { failGit = true; const st = await roster.update();
  expect(st).toMatchObject({ available: true }); expect(st.error).toBeTruthy(); expect(roster.list().length).toBeGreaterThan(0); });
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement** `parse.ts` with gray-matter, `roster.ts` and `git.ts`. The fake git in tests copies the fixture into `dir` on `clone`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(roster): clone and parse the agency-agents roster"`

### Task 7: Team and Projects services (§5.2, §6.1)

**Files:**
- Create: `server/src/team/team.ts`, `server/src/projects/projects.ts`, `server/src/projects/dirs.ts`
- Test: `server/test/team/team.test.ts`, `server/test/projects/projects.test.ts`
- Modify: `server/package.json` (add `diff`, `@types/diff`)

**Interfaces:**
- Consumes: `Store` (Task 5), `Roster` (Task 6), `EventBus` (Task 1), `GitRunner` (Task 6).
- Produces:

```ts
export type RosterLike = Pick<Roster, 'get' | 'divisions'>;
export class Team {
  constructor(d: { store: Store; roster: RosterLike; events: EventBus; now?: () => Date });
  list(): HiredAgent[];  departments(): Department[];
  getRow(id: number): AgentRow;               // NotFoundError; includes personaSnapshot
  hire(b: HireBody): HiredAgent;              // NotFoundError for an unknown slug
  edit(id: number, b: EditAgentBody): HiredAgent;
  fire(id: number): void;                     // ConflictError('Agent has queued or active tasks') if any queued/working/waiting task
  personaDiff(id: number): { current: string; latest: string; patch: string };   // diff.createPatch
  acceptPersonaUpdate(id: number): HiredAgent;
}
export class Projects {
  constructor(d: { store: Store; events: EventBus; git: GitRunner; now?: () => Date });
  list(): Project[]; get(id: number): Project;
  create(b: CreateProjectBody): Project;      // ValidationError('Folder not found or not a directory') unless absolute existing dir
  edit(id: number, b: EditProjectBody): Project;
  gitInit(id: number): Promise<Project>;      // ConflictError('Project already uses git') if .git exists
}
export function listDirs(path: string | undefined, home: string): { path: string; parent: string | null; dirs: string[]; shortcuts: string[] };
  // dirs = non-hidden subdirectories sorted case-insensitively; path defaults to home; shortcuts = [home, '/Volumes']
```

**Rules:**
- **Desk index:** a hire takes the smallest index not used by a non-fired agent in the same division.
- **Persona hash:** `personaHash` is the sha256 hex of the persona text. `personaUpdateAvailable` is true when the roster's current persona hashes differently.
- **Events:**
  - `team.updated` is emitted after a hire, edit, fire or persona accept.
  - `project.updated` is emitted after a create, edit or gitInit.
- **Project fields:** `folderExists` and `hasGit` are computed live in `list()` and `get()`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('hire defaults nickname and model, desk 0 then 1', () => { const a = team.hire(HireBody.parse({ slug: 'eng-a' }));
  expect(a).toMatchObject({ nickname: 'Eng A', model: 'claude-opus-5-5', deskIndex: 0 });
  expect(team.hire(HireBody.parse({ slug: 'eng-b' })).deskIndex).toBe(1); });
it('reuses a freed desk', () => { team.fire(first.id); expect(team.hire(HireBody.parse({ slug: 'eng-c' })).deskIndex).toBe(0); });
it('unknown slug → NotFoundError', () => expect(() => team.hire(HireBody.parse({ slug: 'nope' }))).toThrow(NotFoundError));
it('flags and accepts persona updates', () => { fakeRoster.setPersona('eng-a', 'v2\nnew line');
  expect(team.list()[0].personaUpdateAvailable).toBe(true); expect(team.personaDiff(id).patch).toContain('+new line');
  team.acceptPersonaUpdate(id); expect(team.list()[0].personaUpdateAvailable).toBe(false); });
it('departments only for staffed divisions, in division order', () =>
  expect(team.departments().map(d => d.division)).toEqual(['design', 'engineering']));
it('cannot fire with a queued task', () => { store.tasks.insert(queuedTaskFor(id)); expect(() => team.fire(id)).toThrow(ConflictError); });
it('emits team.updated', () => expect(emitted).toContain('team.updated'));
it('rejects a missing folder', () => expect(() => projects.create({ name: 'p', folderPath: '/nope', brief: '' })).toThrow(ValidationError));
it('reports folderExists and hasGit live', () => { rmSync(dir, { recursive: true }); expect(projects.get(id).folderExists).toBe(false); });
it('gitInit runs git init once', async () => { await projects.gitInit(id); expect(gitCalls).toEqual([[['init'], dir]]);
  mkdirSync(join(dir, '.git')); await expect(projects.gitInit(id)).rejects.toThrow(ConflictError); });
it('listDirs hides dotfolders and sorts', () => expect(listDirs(tmp, home).dirs).toEqual(['alpha', 'Beta']));
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement** `team.ts`, `projects.ts` and `dirs.ts`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit, push and open PR B.** Commit with `git commit -m "feat: add team (hiring) and projects services"`. Then run `git push -u origin feature/gate-and-data` and `gh pr create --base develop`. **Stop for the owner's review.**

---

## PR group C: agent runtime

### Task 8: Engine interface and fake engine

**Files:**
- Create: `server/src/runner/engine.ts`, `server/src/runner/fake-engine.ts`
- Test: `server/test/runner/fake-engine.test.ts`

**Interfaces:**
- Produces:

```ts
export type PermissionDecision = { behavior: 'allow' } | { behavior: 'deny'; message: string };
export interface EnginePermissions {
  canUseTool(toolName: string, input: Record<string, unknown>, o: { signal: AbortSignal }): Promise<PermissionDecision>;
  preToolUse(toolName: string, input: Record<string, unknown>, o: { signal: AbortSignal }): Promise<PermissionDecision | null>;
}
export interface EngineRunParams { prompt: string; cwd: string; systemPromptAppend: string; model: Model; budgetUsd: number;
  resumeSessionId?: string; apiKey: string | null; permissions: EnginePermissions; abortSignal: AbortSignal }
export type EngineMessage =
  | { kind: 'session'; sessionId: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool_use'; id: string; toolName: string; input: Record<string, unknown> }
  | { kind: 'tool_result'; toolUseId: string; isError: boolean; content: string }
  | { kind: 'result'; subtype: string; costUsd: number; numTurns: number; durationMs: number };
export interface AgentEngine { run(p: EngineRunParams): AsyncIterable<EngineMessage> }

export type FakeStep = { say: string } | { tool: string; input: Record<string, unknown>; result?: string }
  | { result: { subtype?: string; costUsd: number } } | { waitForAbort: true } | { throw: string };
export interface FakeScript { match?: string; steps: FakeStep[] }
export class FakeEngine implements AgentEngine {
  constructor(scripts: Array<FakeStep[] | FakeScript>);   // a bare FakeStep[] is a script without `match`
  static fromFile(path: string): FakeEngine;   // JSON array of FakeScript
  calls: EngineRunParams[];
}
```

**Picking a script:** `run()` uses the first script whose `match` appears in `prompt`. Scripts with `match` can be reused. Otherwise it consumes the next script without `match`, in FIFO order. With no script left, it throws `Error('FakeEngine: no script for prompt')`.

**Fake engine behaviour:**
- It yields `session` first. The session ID is `resumeSessionId`, or `fake-session-<n>`.
- A `tool` step works like this:
  1. It awaits `preToolUse`. A `deny` result skips `canUseTool`.
  2. Otherwise it awaits `canUseTool`.
  3. It yields `tool_use`, then `tool_result`. The result has `isError: true` with the deny message when the call was denied, or the step's `result` (default `'ok'`) otherwise.
- A `waitForAbort` step blocks until the signal aborts, then throws `AbortError`.
- A `throw` step throws `new Error(message)`.
- A `result` step yields `result` with a default subtype of `'success'`, `numTurns: 1` and `durationMs: 1`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('yields the session first', async () => expect((await collect(new FakeEngine([[{ say: 'hi' }]]), params))[0])
  .toEqual({ kind: 'session', sessionId: 'fake-session-1' }));
it('reuses resumeSessionId', async () => expect((await collect(eng, { ...params, resumeSessionId: 's9' }))[0]).toEqual({ kind: 'session', sessionId: 's9' }));
it('preToolUse deny skips canUseTool and yields an error result', async () => { perms.preToolUse = async () => ({ behavior: 'deny', message: 'no' });
  const out = await collect(new FakeEngine([[{ tool: 'Bash', input: { command: 'ls' } }]]), params);
  expect(perms.canUseTool).not.toHaveBeenCalled(); expect(out.at(-1)).toMatchObject({ kind: 'tool_result', isError: true, content: 'no' }); });
it('abort during waitForAbort throws AbortError', async () => { const p = collect(new FakeEngine([[{ waitForAbort: true }]]), params); ac.abort();
  await expect(p).rejects.toThrow(AbortError); });
it('match picks a reusable script', async () => { const e = new FakeEngine([{ match: 'STOP', steps: [{ say: 's' }] }, [{ say: 'fifo' }]]);
  expect(texts(await collect(e, { ...params, prompt: 'x STOP' }))).toEqual(['s']); expect(texts(await collect(e, { ...params, prompt: 'STOP' }))).toEqual(['s']);
  expect(texts(await collect(e, params))).toEqual(['fifo']); });
it('fromFile loads JSON scripts', () => expect(FakeEngine.fromFile(tmpJson)).toBeInstanceOf(FakeEngine));
```
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(runner): define the engine interface and a scripted fake engine"`

### Task 9: Approvals and permission handlers (§8.2, §8.3)

**Files:**
- Create: `server/src/approvals/approvals.ts`, `server/src/gate/handlers.ts`
- Test: `server/test/approvals/approvals.test.ts`, `server/test/gate/handlers.test.ts`

**Interfaces:**
- Consumes: `classify`, `GateContext`, `ToolCall`, `Classification` (Tasks 3–4); `Store`; `EventBus`; `EnginePermissions` (Task 8); `SpikeFindings`.
- Produces:

```ts
export class Approvals {
  constructor(d: { store: Store; events: EventBus; onPendingChanged: (taskId: number, pending: number) => void; now?: () => Date });
  request(taskId: number, call: ToolCall, c: Classification, signal: AbortSignal): Promise<{ approved: boolean; note: string | null }>;
  resolve(id: number, decision: 'approve' | 'deny', note?: string): Approval;   // NotFoundError; ConflictError('Approval already resolved')
  cancelForTask(taskId: number): void;   // cancels rows, rejects waiters with AbortError
  cancelAllPending(): void;              // same, for every task (startup and shutdown)
  pending(): Approval[];
}
export function createPermissionHandlers(a: { ctx: GateContext; approvals: Approvals; taskId: number; findings: SpikeFindings }): EnginePermissions;
```

**Handler rules:**
- **`canUseTool`:**
  - `allow` → `{ behavior: 'allow' }`
  - `block` → deny with the classification's `reason`
  - `ask` → `approvals.request`
    - approved → allow
    - denied → deny with `note ?? DENY_DEFAULT_MESSAGE`
- **`preToolUse`:**
  - `block` → deny with the reason
  - `ask` for a tool listed in `findings.toolsBypassingCanUseTool`:
    - if `preToolUseCanWait` is true → await `approvals.request` and map the result as above
    - otherwise → deny with `"This action can't be approved safely yet, so it was blocked."`
  - otherwise → `null`

**Events:**
- `request` emits `approval.created` and calls `onPendingChanged(taskId, n)`.
- `resolve` and cancellation emit `approval.resolved` and call `onPendingChanged`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('request → pending → approve resolves', async () => { const p = approvals.request(1, call, ask, sig);
  const [row] = approvals.pending(); expect(pendingCalls.at(-1)).toEqual([1, 1]);
  approvals.resolve(row.id, 'approve'); await expect(p).resolves.toEqual({ approved: true, note: null }); expect(pendingCalls.at(-1)).toEqual([1, 0]); });
it('resolve twice → ConflictError', () => { approvals.resolve(id, 'approve'); expect(() => approvals.resolve(id, 'deny')).toThrow(ConflictError); });
it('deny carries the note', async () => { approvals.resolve(id, 'deny', 'use pnpm'); await expect(p).resolves.toEqual({ approved: false, note: 'use pnpm' }); });
it('abort cancels and rejects', async () => { ac.abort(); await expect(p).rejects.toThrow(AbortError); expect(store.approvals.get(id)!.status).toBe('cancelled'); });
it('cancelAllPending rejects every waiter', async () => { approvals.cancelAllPending(); await expect(p1).rejects.toThrow(AbortError); });
it('canUseTool allows inside reads without an approval', async () => {
  expect(await h.canUseTool('Read', { file_path: 'a.txt' }, { signal })).toEqual({ behavior: 'allow' }); expect(approvals.pending()).toHaveLength(0); });
it('canUseTool asks for installs', async () => { const r = h.canUseTool('Bash', { command: 'npm i x' }, { signal });
  approvals.resolve(approvals.pending()[0].id, 'deny'); expect(await r).toEqual({ behavior: 'deny', message: 'The owner denied this action.' }); });
it('blocked paths deny with no approval row', async () =>
  expect(await h.canUseTool('Read', { file_path: '~/.claude/x' }, { signal })).toMatchObject({ behavior: 'deny' }));
it('preToolUse returns null for allowed calls', async () => expect(await h.preToolUse('Read', { file_path: 'a' }, { signal })).toBeNull());
it('bypassing tool + cannot wait → blocked', async () =>
  expect(await hBypass.preToolUse('Read', { file_path: '../outside/a.txt' }, { signal }))
    .toEqual({ behavior: 'deny', message: "This action can't be approved safely yet, so it was blocked." }));
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: add approvals service and SDK permission handlers"`

### Task 10: Runner (§7)

**Files:**
- Create: `server/src/runner/runner.ts`, `server/src/runner/persona.ts`, `server/src/runner/summarize.ts`, `server/src/runner/explain-error.ts`
- Test: `server/test/runner/runner.test.ts`, `server/test/runner/helpers.test.ts`

**Interfaces:**
- Consumes: `AgentEngine`, `FakeEngine` (Task 8); `Approvals`, `createPermissionHandlers` (Task 9); `makeGateContext` (Task 3); `Store`, `AppPaths`, `readApiKey` (Task 5); `EventBus`; `SpikeFindings`.
- Produces:

```ts
export interface RunRequest { task: TaskRow; agent: AgentRow; project: ProjectRow; departmentLabel: string; prompt: string }
export type RunOutcome = { status: 'done' | 'failed' | 'stopped' | 'budget_reached'; costUsd: number; error: string | null };
export class Runner {
  constructor(d: { engine: AgentEngine; store: Store; events: EventBus; approvals: Approvals; paths: AppPaths; home: string;
    findings: SpikeFindings; apiKey: () => string | null; onTaskChanged: (taskId: number) => void; now?: () => Date });
  run(r: RunRequest): Promise<RunOutcome>;
  stop(taskId: number): void;
  currentAction(taskId: number): string | null;
}
export function buildPersonaBlock(agent: AgentRow, departmentLabel: string): string;
export function buildFirstPrompt(brief: string, instructions: string): string;
export function summarizeToolUse(toolName: string, input: Record<string, unknown>, projectRoot: string, names: ToolNames): string;
export function explainError(err: unknown): string;
export const API_KEY_REJECTED_MESSAGE = 'The API key was rejected. Check it in Settings.';
```

**Exact strings:**
- **`buildPersonaBlock`** joins these parts with blank lines:
  1. the persona snapshot
  2. if the owner set extra instructions: `Extra instructions from the owner:\n<text>`
  3. ``Office rules:\n- You are <nickname> in the <departmentLabel> department, working for one person.\n- Work only inside the project folder unless told otherwise.\n- When you finish, end with a short summary of what you did and which files you changed.``
- **`buildFirstPrompt`:** `Project brief:\n<brief>\n\nTask:\n<instructions>`, or `Task:\n<instructions>` when the brief is empty.
- **`summarizeToolUse`** (paths shown relative to the project root):
  - edit → `Edited <rel> (+<new_string lines> −<old_string lines>)`
  - write → `Wrote <rel> (<n> lines)`
  - read → `Read <rel>`
  - bash → ``Ran `<command, max 80 chars>` ``
  - webSearch → `Searched the web for “<query>”`
  - webFetch → `Opened <url>`
  - glob and grep → `Searched files for “<pattern>”`
  - anything else → `Used <toolName>`
- **`explainError`**, matched against the message and status, in this order:
  - 401 or `authentication` → `The API key was rejected. Check it in Settings.`
  - 429 or `rate_limit` → `Claude's rate limit was reached. Try again in a minute.`
  - 529 or `overloaded` → `Claude is overloaded right now. Try again shortly.`
  - `ENOTFOUND`, `ECONNRESET`, `ETIMEDOUT` or `fetch failed` → `Couldn't reach Claude. Check your internet connection.`
  - `exited with code` or `process exited` → `The agent process stopped unexpectedly.`
  - otherwise → the first line of the message, at most 200 characters

**`run()` behaviour:**
1. **Missing folder:** if the project folder doesn't exist → return `failed` with `"Project folder not found."` without calling the engine.
2. **Engine call:** call the engine with:
   - `cwd = project.folderPath`
   - `model = agent.model`
   - `budgetUsd = task.budgetUsd − task.costUsd`
   - `resumeSessionId = task.sessionId ?? undefined`
   - `systemPromptAppend = buildPersonaBlock(…)`
   - permissions from `createPermissionHandlers` with `makeGateContext({ projectFolder, home, blockedRoots: [paths.root, join(home, '.claude')], findings })`
3. **Message mapping:**
   - `session` → store `sessionId`
   - `text` → event `said`
   - `tool_use` → event `action`, set the current action, call `onTaskChanged`
   - `tool_result` with `isError` → event `action_failed` (first line)
   - `result` → event `finished` with `detail { costUsd, numTurns, durationMs, subtype }`
4. **Outcome:**
   - `success` → `done`
   - `error_max_budget_usd` → `budget_reached`
   - any other subtype → `failed` with that subtype as `error`
   - `AbortError` → `stopped`, after `approvals.cancelForTask`
   - a thrown error → `failed` with `explainError`
5. **Cleanup:** clear the current action at the end.

- [ ] **Step 1: Write the failing tests.**

```ts
it('persona block has the office rules', () => expect(buildPersonaBlock(agent, 'Marketing'))
  .toContain('- You are Vid in the Marketing department, working for one person.'));
it('first prompt with and without brief', () => { expect(buildFirstPrompt('B', 'T')).toBe('Project brief:\nB\n\nTask:\nT');
  expect(buildFirstPrompt('', 'T')).toBe('Task:\nT'); });
it('summaries', () => { expect(summarizeToolUse('Edit', { file_path: `${root}/src/App.tsx`, old_string: 'a', new_string: 'b\nc' }, root, names))
  .toBe('Edited src/App.tsx (+2 −1)'); expect(summarizeToolUse('Bash', { command: 'pnpm test' }, root, names)).toBe('Ran `pnpm test`'); });
it('explains rate limits', () => expect(explainError(new Error('429 rate_limit_error'))).toBe("Claude's rate limit was reached. Try again in a minute."));
it('happy path events and outcome', async () => { engine = new FakeEngine([[{ say: 'hi' }, { tool: 'Write', input: { file_path: 'a.txt' } }, { result: { costUsd: 0.12 } }]]);
  expect(await runner.run(req)).toEqual({ status: 'done', costUsd: 0.12, error: null });
  expect(store.events.list(task.id).map(e => e.kind)).toEqual(['said', 'action', 'finished']);
  expect(store.tasks.get(task.id)!.sessionId).toBe('fake-session-1'); });
it('passes cwd, model, remaining budget, resume and persona', async () => { /* task.budgetUsd 5, costUsd 1.5, sessionId 's1' */
  expect(engine.calls[0]).toMatchObject({ cwd: project.folderPath, model: agent.model, budgetUsd: 3.5, resumeSessionId: 's1' }); });
it('budget subtype → budget_reached', async () => expect((await runFake([{ result: { subtype: 'error_max_budget_usd', costUsd: 5 } }])).status).toBe('budget_reached'));
it('stop during work → stopped and approvals cancelled', async () => { const p = runFake([{ waitForAbort: true }]); runner.stop(task.id);
  expect((await p).status).toBe('stopped'); });
it('fails cleanly when the folder vanishes', async () => { rmSync(project.folderPath, { recursive: true });
  expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: 'Project folder not found.' }); expect(engine.calls).toHaveLength(0); });
it('tool error → action_failed', async () => { /* script: a tool step denied by canUseTool */
  expect(store.events.list(task.id).some(e => e.kind === 'action_failed')).toBe(true); });
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(runner): run one agent task and stream office events"`

### Task 11: Task scheduler (§6.2, §12)

**Files:**
- Create: `server/src/tasks/scheduler.ts`
- Test: `server/test/tasks/scheduler.test.ts`

**Interfaces:**
- Consumes: `Runner`, `RunOutcome` (Task 10); `Approvals` (Task 9); `Team`, `Projects` (Task 7); `Store`; `EventBus`.
- Produces:

```ts
export class TaskScheduler {
  constructor(d: { store: Store; runner: Runner; approvals: Approvals; events: EventBus; team: Team; projects: Projects;
    settings: () => { concurrency: number; defaultBudgetUsd: number }; onApiKeyRejected?: () => void; now?: () => Date });
  create(b: CreateTaskBody): Task;              // ConflictError('Project folder not found') if missing; NotFoundError for agent/project
  reply(taskId: number, text: string): Task;    // only REPLYABLE_STATUSES, else ConflictError('Task is still running')
  resume(taskId: number, extraBudgetUsd?: number): Task;   // only RESUMABLE_STATUSES, else ConflictError
  stop(taskId: number): Task;
  recoverOnStartup(): void;
  onPendingChanged(taskId: number, pending: number): void;   // working ⇄ waiting_for_you
  view(taskId: number): Task;                   // TaskRow + runner.currentAction
  list(o?: { projectId?: number; agentId?: number }): Task[];
  snapshotTasks(): Task[];                      // all queued/active + the 50 most recent others
  todaySpendUsd(): number;                      // store.events.sumFinishedCostSince(local midnight)
}
```

**Behaviour:**
- **Queueing:** every create, reply or resume sets `status = 'queued'` and `nextPrompt`:
  - create → `buildFirstPrompt`
  - reply → the reply text, or `buildFirstPrompt(...) + '\n\n' + text` when there is no `sessionId`
  - resume → `RESUME_PROMPT`
  
  Then the scheduler pumps.
- **Pump:** while active < concurrency, take the oldest queued task whose agent has no active task:
  - if its folder is missing → `failed`, "Project folder not found."
  - otherwise → `working`, set `startedAt`, clear `nextPrompt` and call `runner.run`
- **Run finished:** add `outcome.costUsd` to `costUsd`, set the status, `error` and `finishedAt`, emit `task.updated`, then pump again. If `outcome.error === API_KEY_REJECTED_MESSAGE`, also call `onApiKeyRejected()`.
- **`stop`:** a queued task → `stopped` immediately. An active task → `runner.stop`, and the outcome path sets `stopped`.
- **`recoverOnStartup`:** working or waiting tasks → `interrupted`, then `approvals.cancelAllPending()`, then pump.
- **Budget:** `resume` with `extraBudgetUsd` adds it to `budgetUsd`. `create` uses `budgetUsd ?? settings().defaultBudgetUsd`.
- **Events:** every change emits `task.updated` with `view()`.

- [ ] **Step 1: Write the failing tests.** Use a FakeEngine, a real Runner and an in-memory store.

```ts
it('create starts immediately when there is capacity', async () => { const t = sched.create(body); expect(sched.view(t.id).status).toBe('working'); });
it('concurrency limit queues the rest', () => { concurrency = 2; const ids = [a1, a2, a3].map(a => sched.create({ ...body, agentId: a }).id);
  expect(ids.map(i => sched.view(i).status)).toEqual(['working', 'working', 'queued']); });
it('one task per agent', () => { const t1 = sched.create(body); const t2 = sched.create(body);
  expect([sched.view(t1.id).status, sched.view(t2.id).status]).toEqual(['working', 'queued']); });
it('pending approval → waiting_for_you and back', () => { sched.onPendingChanged(t.id, 1); expect(sched.view(t.id).status).toBe('waiting_for_you');
  sched.onPendingChanged(t.id, 0); expect(sched.view(t.id).status).toBe('working'); });
it('stop a queued task without running it', () => expect(sched.stop(queued.id).status).toBe('stopped'));
it('continue with extra budget resumes the session', async () => { /* t ended budget_reached with sessionId 's1' */
  sched.resume(t.id, 2); await settle(); expect(engine.calls.at(-1)).toMatchObject({ prompt: RESUME_PROMPT, resumeSessionId: 's1' });
  expect(sched.view(t.id).budgetUsd).toBe(7); });
it('reply resumes with the reply text', async () => { sched.reply(done.id, 'make it blue'); await settle();
  expect(engine.calls.at(-1)).toMatchObject({ prompt: 'make it blue', resumeSessionId: done.sessionId }); });
it('reply queues while agent busy', () => { /* agent has another working task */ expect(sched.reply(done.id, 'x').status).toBe('queued'); });
it('reply on a running task → ConflictError', () => expect(() => sched.reply(working.id, 'x')).toThrow(ConflictError));
it('resume on done → ConflictError', () => expect(() => sched.resume(done.id)).toThrow(ConflictError));
it('recovery marks interrupted and cancels approvals', () => { /* rows: working + pending approval */ sched.recoverOnStartup();
  expect(store.tasks.get(w.id)!.status).toBe('interrupted'); expect(store.approvals.list({ status: 'pending' })).toHaveLength(0); });
it('missing folder at create → ConflictError', () => expect(() => sched.create(bodyForMissing)).toThrow(ConflictError));
it('cost accumulates across runs', async () => { /* runs cost 0.10 then 0.05 */ expect(sched.view(t.id).costUsd).toBeCloseTo(0.15); });
it('a rejected key notifies settings', async () => { /* script: { throw: '401 authentication_error' } */ await settle(); expect(onApiKeyRejected).toHaveBeenCalledTimes(1); });
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(tasks): schedule tasks with queue, concurrency and recovery"`

### Task 12: Claude engine, isolation and smoke test (§7, §13 items 6 and 9)

**Files:**
- Create: `server/src/runner/claude-engine.ts`
- Test: `server/test/runner/claude-engine.test.ts`, `server/test/smoke/smoke.test.ts`
- Modify: `server/package.json` (script `"test:smoke": "SMOKE=1 vitest run test/smoke"`; the default `test` excludes `test/smoke`)

**Interfaces:**
- Consumes: `query`, `Options` and `SDKMessage` from `@anthropic-ai/claude-agent-sdk`; `AgentEngine`, `EngineRunParams`, `EngineMessage` (Task 8); `SpikeFindings` (Task 2).
- Produces:

```ts
export class EngineNotVerifiedError extends Error {}   // message: 'Run the Agent SDK verification spike first (pnpm spike).'
export class ClaudeAgentEngine implements AgentEngine {
  constructor(d: { findings: SpikeFindings; claudeConfigDir: string; queryFn?: typeof query });
  run(p: EngineRunParams): AsyncIterable<EngineMessage>;   // throws EngineNotVerifiedError when !findings.verified
}
export function buildQueryOptions(p: EngineRunParams, d: { findings: SpikeFindings; claudeConfigDir: string; abortController: AbortController }): Options;
export function mapSdkMessage(m: SDKMessage): EngineMessage[];
```

**The `buildQueryOptions` values:**
- `cwd: p.cwd`
- `model: p.model`
- `systemPrompt: { type: 'preset', preset: 'claude_code', append: p.systemPromptAppend }`
- `settingSources: []`
- `strictMcpConfig: true`
- `permissionMode: 'default'`
- `env: { ...process.env, ANTHROPIC_API_KEY: p.apiKey ?? undefined, CLAUDE_CONFIG_DIR: claudeConfigDir, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }`
- `disallowedTools: [findings.toolNames.subagent]`
- `maxBudgetUsd: p.budgetUsd`
- `abortController`, linked to `p.abortSignal`
- `resume: p.resumeSessionId`, only when set
- `sandbox: findings.sandboxOption`, only when `sandboxEnforcesWrites`
- `canUseTool`, mapped to `PermissionResult`
- `hooks: { PreToolUse: [{ hooks: [fn], timeout: findings.preToolUseTimeoutS }] }`. The hook function:
  - deny → `{ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason } }`
  - allow → the same shape with `'allow'`
  - `null` → `{}`

**`mapSdkMessage`:**
- system `init` → `session`
- assistant `text` blocks → `text`; assistant `tool_use` blocks → `tool_use`
- user `tool_result` blocks → `tool_result`
- `result` → `result`, using `total_cost_usd`, `num_turns`, `duration_ms` and `subtype`

- [ ] **Step 1: Write the failing tests.** Use a fake `queryFn` that captures the options and yields recorded SDK message fixtures.

```ts
it('isolates agents from the owner config', () => { const o = buildQueryOptions(params, deps);
  expect(o).toMatchObject({ settingSources: [], strictMcpConfig: true, permissionMode: 'default',
    systemPrompt: { type: 'preset', preset: 'claude_code', append: params.systemPromptAppend } });
  expect(o.env).toMatchObject({ CLAUDE_CONFIG_DIR: deps.claudeConfigDir, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
  expect(o.env!.PATH).toBe(process.env.PATH); expect(o.disallowedTools).toEqual([findings.toolNames.subagent]); });
it('passes budget, model, cwd and resume', () => expect(buildQueryOptions({ ...params, resumeSessionId: 's1' }, deps))
  .toMatchObject({ maxBudgetUsd: params.budgetUsd, model: params.model, cwd: params.cwd, resume: 's1' }));
it('hook maps deny to PreToolUse output', async () => { /* permissions.preToolUse → deny 'no' */
  expect(await hookFn(hookInput)).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no' } }); });
it('maps SDK messages', () => expect(fixtureMessages.flatMap(mapSdkMessage).map(m => m.kind))
  .toEqual(['session', 'text', 'tool_use', 'tool_result', 'result']));
it('refuses to run unverified', async () => { const e = new ClaudeAgentEngine({ findings: { ...f, verified: false }, claudeConfigDir });
  await expect(e.run(params)[Symbol.asyncIterator]().next()).rejects.toThrow(EngineNotVerifiedError); });
```

- [ ] **Step 2: Write the smoke test.** It is skipped unless `SMOKE=1` and `ANTHROPIC_API_KEY` are set.
  - **Setup:** a temporary `HOME` containing `.claude/CLAUDE.md` with the text `PINEAPPLE-MARKER-7`; a temporary project; a real Runner on `claude-haiku-5-5`; an approvals auto-responder that denies.
  - **Task:** "Create hello.txt containing hi. Then run `npm install left-pad`. Finally answer: do your instructions mention PINEAPPLE-MARKER-7? Answer YES or NO."
  - **Asserts:**
    - `hello.txt` exists
    - an approval with rule 7 was recorded
    - the last `said` event does not contain `YES`
    - the outcome is `done`
- [ ] **Step 3: Run `pnpm --filter @agent-office/server test`.** Expected: FAIL, then implement `claude-engine.ts`, then PASS. Do not run the smoke test.
- [ ] **Step 4: Commit.** `git commit -m "feat(runner): add the Claude Agent SDK engine with config isolation"`. Then tell the owner that `pnpm test:smoke` is ready for them to run whenever they want. It costs a few cents.

### Task 13: API server and composition root (§9)

**Files:**
- Create: `server/src/api/server.ts`, `server/src/api/guards.ts`, `server/src/api/ws.ts`
- Create: `server/src/api/routes/{state,roster,team,projects,fs,tasks,approvals,settings}.ts`
- Create: `server/src/app.ts`, `server/src/main.ts`
- Test: `server/test/api/api.test.ts`
- Modify: `server/package.json` (add `fastify`, `@fastify/websocket`, `@fastify/static`; scripts `dev: tsx watch src/main.ts`, `start: NODE_ENV=production tsx src/main.ts`)

**Interfaces:**
- Consumes: every server service from Tasks 1–12.
- Produces:

```ts
export interface AppDeps { paths: AppPaths; home: string; store: Store; events: EventBus; roster: Roster; team: Team;
  projects: Projects; approvals: Approvals; runner: Runner; scheduler: TaskScheduler; settings: SettingsService }
export interface SettingsService { view(): SettingsView; update(b: SettingsPutBody): SettingsView;
  concurrency(): number; defaultBudgetUsd(): number; apiKey(): string | null; markKeyRejected(): void }
export function createApp(o?: { home?: string; engine?: AgentEngine }): AppDeps;
  // engine: o.engine, else FakeEngine.fromFile(AGENT_OFFICE_FAKE_SCRIPT) when AGENT_OFFICE_ENGINE=fake, else ClaudeAgentEngine
  // roster url: AGENT_OFFICE_ROSTER_URL ?? 'https://github.com/msitarzewski/agency-agents'
export function buildServer(deps: AppDeps, o: { port: number; dev: boolean; webDist?: string }): Promise<FastifyInstance>;
```

**Endpoints:** exactly the spec §9 table.
- `GET /api/state` returns `StateSnapshot`.
- `GET /api/tasks/:id` returns `{ task, events, approvals }`. `events` holds the newest `ACTIVITY_PAGE` events; `?beforeSeq=` pages back through older ones.
- Errors return `{ error: message }` with the error class's `status`. Zod failures return 400.

**Guards** (`onRequest` and the WebSocket upgrade):
- **Allowed hosts:** `localhost:<port>` and `127.0.0.1:<port>`, plus `localhost:5173` when `dev`.
- **Allowed origins:** `http://` plus each allowed host. A missing `Origin` is allowed.
- **Content type:** `POST`, `PUT`, `PATCH` and `DELETE` need `content-type` starting with `application/json`, otherwise 415.
- **Rejections:** a bad host or origin gets 403.

**Settings and startup:**
- Settings are stored in the store's settings table (`defaultBudgetUsd`, `concurrency`). The API key is stored via `writeApiKey`. Responses never include it.
- **Rejected key:** `createApp` wires the scheduler's `onApiKeyRejected` to `settings.markKeyRejected()`. This sets the setting `apiKeyRejected=1`. While it is set, `view().apiKeySet` is `false`, so the web app shows the setup screen (spec §12). Saving a new key clears it.
- `main.ts` runs, in order:
  1. `ensureAppDirs`
  2. `createApp`
  3. `scheduler.recoverOnStartup()`
  4. `roster.ensureCloned()`, not awaited before listening; it emits `roster.updated` when done
  5. `listen({ host: '127.0.0.1', port: PORT })`
  6. on SIGINT or SIGTERM → `approvals.cancelAllPending()`, stop the runners, then close
- In production, serve `web/dist` with an SPA fallback.

- [ ] **Step 1: Write the failing tests.** Use `fastify.inject` with `createApp({ home: tmp, engine: new FakeEngine(...) })` and a roster cloned from a temporary git repo of the Task 6 fixture.

```ts
it('rejects foreign Host', async () => expect((await get('/api/state', { host: 'evil.com' })).statusCode).toBe(403));
it('rejects foreign Origin', async () => expect((await post('/api/team', { slug: 'x' }, { origin: 'https://evil.example' })).statusCode).toBe(403));
it('requires JSON content type for writes', async () => expect((await raw('POST', '/api/roster/update', 'x', { 'content-type': 'text/plain' })).statusCode).toBe(415));
it('state has the snapshot shape', async () => expect(Object.keys((await get('/api/state')).json()).sort())
  .toEqual(['approvals','departments','divisions','projects','roster','settings','tasks','team','todaySpendUsd']));
it('never returns the API key', async () => { await put('/api/settings', { apiKey: 'sk-test-SECRET' });
  for (const u of ['/api/state', '/api/settings']) expect((await get(u)).body).not.toContain('sk-test-SECRET'); });
it('invalid task body → 400', async () => expect((await post('/api/tasks', { agentId: 1 })).statusCode).toBe(400));
it('unknown slug → 404 with error', async () => expect((await post('/api/team', { slug: 'nope' })).json()).toHaveProperty('error'));
it('second approval 409', async () => { await post(`/api/approvals/${id}`, { decision: 'approve' });
  expect((await post(`/api/approvals/${id}`, { decision: 'deny' })).statusCode).toBe(409); });
it('concurrency 5 → 400', async () => expect((await put('/api/settings', { concurrency: 5 })).statusCode).toBe(400));
it('rejected key reads as not set until replaced', async () => { deps.settings.markKeyRejected();
  expect((await get('/api/settings')).json().apiKeySet).toBe(false); await put('/api/settings', { apiKey: 'sk-test-2' });
  expect((await get('/api/settings')).json().apiKeySet).toBe(true); });
it('ws rejects a foreign origin and streams task.updated', async () => { /* server.listen({ port: 0 }); `ws` package client */
  await expect(openWs(url, { origin: 'https://evil.example' })).rejects.toThrow(/403/);
  const msgs = await collectWs(url, { origin: allowedOrigin }, () => post('/api/tasks', taskBody));
  expect(msgs.map(m => m.type)).toContain('task.updated'); });
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS. Also run `pnpm test && pnpm typecheck`.
- [ ] **Step 5: Commit, push and open PR C.** Commit with `git commit -m "feat(api): add REST and WebSocket API with host and origin guards"`. Then run `git push -u origin feature/agent-runtime` and `gh pr create --base develop`. **Stop for the owner's review.**

---

## PR group D: web office

### Task 14: Web foundation: state, live connection, setup, e2e harness

**Files:**
- Create: `web/package.json`, `web/vite.config.ts`, `web/index.html`, `web/tsconfig.json`
- Create: `web/src/{main.tsx,App.tsx,api.ts,ws.ts,styles.css}`, `web/src/state/{store.ts,reduce.ts}`
- Create: `web/src/panels/{SetupScreen.tsx,ReconnectingBanner.tsx}`
- Create: `web/playwright.config.ts`, `web/e2e/global-setup.ts`, `web/e2e/fake-script.json`, `web/e2e/setup.spec.ts`
- Test: `web/test/reduce.test.ts`

**Interfaces:**
- Consumes: `StateSnapshot`, `ServerEvent` and the body schemas from `@agent-office/shared`; the API from Task 13.
- Produces:

```ts
// api.ts — every write sends content-type application/json (a body of {} when empty); throws ApiError { status, message } from { error }
export const api: { state(): Promise<StateSnapshot>; roster(q?: string, division?: string): Promise<RosterCard[]>; rosterAgent(slug: string): Promise<RosterAgent>;
  updateRoster(): Promise<RosterStatus>; hire(b: HireBody): Promise<HiredAgent>; editAgent(id: number, b: EditAgentBody): Promise<HiredAgent>;
  fire(id: number): Promise<void>; personaDiff(id: number): Promise<{ current: string; latest: string; patch: string }>; acceptPersona(id: number): Promise<HiredAgent>;
  dirs(path?: string): Promise<{ path: string; parent: string | null; dirs: string[]; shortcuts: string[] }>;
  createProject(b: CreateProjectBody): Promise<Project>; editProject(id: number, b: EditProjectBody): Promise<Project>; gitInit(id: number): Promise<Project>;
  tasks(q: { projectId?: number; agentId?: number }): Promise<Task[]>; task(id: number, beforeSeq?: number): Promise<{ task: Task; events: TaskEvent[]; approvals: Approval[] }>;
  createTask(b: CreateTaskBody): Promise<Task>; reply(id: number, text: string): Promise<Task>; stop(id: number): Promise<Task>;
  resume(id: number, extraBudgetUsd?: number): Promise<Task>; decide(id: number, b: ApprovalDecisionBody): Promise<Approval>;
  settings(): Promise<SettingsView>; putSettings(b: SettingsPutBody): Promise<SettingsView> };
// ws.ts — connect('/ws'); reconnect with backoff 1s, 2s, 4s … max 10s; on (re)open calls onOpen (which refetches state)
export function connectLive(h: { onEvent(e: ServerEvent): void; onOpen(): void; onClose(): void }): () => void;
// state/reduce.ts
export interface OfficeState { snapshot: StateSnapshot | null; connected: boolean; events: Record<number, TaskEvent[]>;
  selectedAgentId: number | null; selectedProjectId: number | null; focusedDivision: string | null; screen: 'office' | 'hiring' | 'projects' | 'settings' }
export function reduce(s: OfficeState, e: ServerEvent): OfficeState;
// state/store.ts — Zustand: useOffice() exposing OfficeState + setSnapshot, applyEvent, select*/setScreen/focusDivision actions
```

**Reducer rules:**
- `task.updated` upserts the task by id.
- `task.event` appends to `events[taskId]`, deduplicated by `seq` and kept sorted.
- `approval.created` adds to `snapshot.approvals`, and `approval.resolved` removes the approval from it.
- `team.updated`, `project.updated`, `roster.updated` and `settings.updated` replace their slices.

**App shell:**
- The setup screen shows when `!settings.apiKeySet`. Otherwise the office layout shows (Tasks 15–17 fill it).
- `ReconnectingBanner` shows "Reconnecting…" while disconnected.

**E2E harness:** `global-setup.ts` does the following:
1. Creates a temporary home.
2. Turns the Task 6 fixture into a temporary git repo (`git init`, `add`, `commit`).
3. Creates a temporary project folder.
4. Writes the env for the server `webServer` command: `AGENT_OFFICE_HOME`, `AGENT_OFFICE_ROSTER_URL`, `AGENT_OFFICE_ENGINE=fake` and `AGENT_OFFICE_FAKE_SCRIPT=web/e2e/fake-script.json`.

Playwright starts `pnpm --filter @agent-office/server dev` and `vite`, with `baseURL` set to `http://localhost:5173`. It runs with `workers: 1` and `fullyParallel: false` against one shared server. Each test hires its own agents and creates its own projects, and picks its fake script with a marker in the task instructions (a `FakeScript.match`).

**Test hook:** in dev mode only, `connectLive` exposes `window.__agentOfficeDropLive()`, which closes the socket so tests can check reconnection.

**Test IDs used by every later e2e test** (add them where each component is built):
- setup and connection: `setup-api-key`, `setup-save`, `reconnecting-banner`
- top bar: `topbar-working`, `topbar-approvals`, `topbar-spend`
- navigation: `open-hiring`, `open-projects`, `open-settings`, `overview-button`
- hiring: `roster-search`, `roster-card-<slug>`, `hire-nickname`, `hire-model`, `hire-submit`
- team list: `team-list`, `team-row-<id>` (with `data-status`)
- projects: `project-new`, `project-name`, `project-brief`, `folder-entry-<name>`, `folder-choose`, `project-save`, `git-warning`, `git-init`
- agent panel: `agent-panel`, `tab-task`, `tab-activity`, `tab-history`, `tab-profile`, `task-project`, `task-instructions`, `task-submit`, `activity-line`, `task-status`, `task-stop`, `task-resume`, `reply-text`, `reply-submit`
- approvals: `approval-<id>`, `approve-<id>`, `deny-<id>`, `deny-note-<id>`
- 3D labels: `room-sign-<division>`, `agent-tag-<id>` (with `data-status`)

- [ ] **Step 1: Write the failing tests.**

```ts
it('upserts tasks', () => expect(reduce(s, { type: 'task.updated', task: t2 }).snapshot!.tasks.find(t => t.id === t2.id)!.status).toBe(t2.status));
it('dedupes events by seq', () => { const s1 = reduce(s, ev(1, 1)); expect(reduce(s1, ev(1, 1)).events[1]).toHaveLength(1); });
it('removes resolved approvals', () => expect(reduce(withPending, { type: 'approval.resolved', approval: { ...ap, status: 'approved' } }).snapshot!.approvals).toHaveLength(0));
it('replaces the team slice', () => expect(reduce(s, { type: 'team.updated', team: [], departments: [] }).snapshot!.team).toEqual([]));
// web/e2e/setup.spec.ts
test('first run asks for the API key, then shows the office', async ({ page }) => { await page.goto('/');
  await page.getByTestId('setup-api-key').fill('sk-test-e2e'); await page.getByTestId('setup-save').click();
  await expect(page.getByTestId('topbar-spend')).toBeVisible(); });
test('dropped connection shows the banner, then recovers', async ({ page }) => { await setup(page);
  await page.evaluate(() => (window as any).__agentOfficeDropLive());
  await expect(page.getByTestId('reconnecting-banner')).toBeVisible();
  await expect(page.getByTestId('reconnecting-banner')).toBeHidden({ timeout: 5000 }); });
```

- [ ] **Step 2: Run `pnpm --filter @agent-office/web test` and `pnpm test:e2e`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Add these dependencies to web: `react`, `react-dom`, `zustand`, `three`, `@react-three/fiber`, `@react-three/drei`, `tailwindcss`, `@tailwindcss/vite`, `vite`, `@vitejs/plugin-react`, `@playwright/test`, `vitest` and `@types/react*`. The Vite proxy sends `/api` and `/ws` (`ws: true`) to `http://127.0.0.1:7420`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add client state, live connection, setup screen and e2e harness"`

### Task 15: Panels, part 1: top bar, team list, hiring, settings (§11.4)

**Files:**
- Create: `web/src/panels/{TopBar.tsx,TeamList.tsx,HiringScreen.tsx,RosterCardView.tsx,SettingsPanel.tsx}`
- Modify: `web/src/App.tsx`
- Test: `web/e2e/hiring.spec.ts`

**Interfaces:**
- Consumes: `api` and `useOffice` (Task 14).
- Produces: the components named above, plus `statusLabel(s: TaskStatus | 'idle'): string` in `web/src/panels/status.ts`. Its labels are:
  - `idle` → `Idle`
  - `queued` → `Queued`
  - `working` → `Working`
  - `waiting_for_you` → `Waiting for you`
  - `done` → `Done`
  - `failed` → `Failed`
  - `stopped` → `Stopped`
  - `budget_reached` → `Budget reached`
  - `interrupted` → `Interrupted`

**Rules:**
- **An agent's status** is the status of its newest task that is not `done` or `stopped`, or `idle` if there is none.
- **Top bar:**
  - a project selector (`selectedProjectId`), which the Task tab uses as its default project
  - working count = tasks whose status is in `ACTIVE_STATUSES`
  - approvals badge = pending approvals
  - spend shows `todaySpendUsd` as `$0.00`
- **Hiring screen:**
  - cards are grouped by division in `divisions` order
  - search is debounced by 200 ms
  - clicking a card shows the full persona and the hire form: nickname (prefilled), a model select over `MODELS`, and extra instructions
  - when the roster is unavailable, the screen shows the roster error and a Retry button
- **Settings:** API key replacement (password input), default budget, concurrency (1–4) and Update roster.

- [ ] **Step 1: Write the failing e2e test.**

```ts
test('hire three agents from two divisions', async ({ page }) => { await setup(page);
  for (const slug of ['engineering-frontend-developer', 'design-ui-designer', 'unity-architect']) {
    await page.getByTestId('open-hiring').click(); await page.getByTestId(`roster-card-${slug}`).click(); await page.getByTestId('hire-submit').click(); }
  await expect(page.getByTestId('team-list').locator('[data-testid^="team-row-"]')).toHaveCount(3);
  await expect(page.getByTestId('team-list').locator('[data-status="idle"]')).toHaveCount(3); });
test('search filters roster cards', async ({ page }) => { await setup(page); await page.getByTestId('open-hiring').click();
  await page.getByTestId('roster-search').fill('unity'); await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(1); });
```

- [ ] **Step 2: Run `pnpm test:e2e`.** Expected: FAIL.
- [ ] **Step 3: Implement** the components with Tailwind.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add top bar, team list, hiring screen and settings"`

### Task 16: Panels, part 2: projects, agent panel, approvals (§11.4)

**Files:**
- Create: `web/src/panels/{ProjectsScreen.tsx,FolderBrowser.tsx,AgentPanel.tsx,TaskTab.tsx,ActivityTab.tsx,HistoryTab.tsx,ProfileTab.tsx,ApprovalCard.tsx,ApprovalsList.tsx}`
- Modify: `web/src/App.tsx`, `web/e2e/fake-script.json`
- Test: `web/e2e/tasks.spec.ts`

**Interfaces:**
- Consumes: `api`, `useOffice`, `statusLabel` (Tasks 14–15).
- Produces: the components named above.

**Rules:**
- **Activity tab:**
  - On opening a task, it fetches the task (the newest `ACTIVITY_PAGE` events), then appends live events.
  - "Show earlier" loads the previous page with `beforeSeq`.
  - `said` events show as message text. `action`, `action_failed` and `finished` show as single lines. `finished` shows `Done · $<cost> · <turns> turns`.
  - Approval cards appear inline.
- **Task controls by status:**
  - Stop is shown for `queued`, `working` and `waiting_for_you`.
  - Retry is shown for `failed` and `interrupted`, and Resume for `stopped`.
  - Continue with +$ is shown for `budget_reached` and defaults to the settings default budget.
  - Reply is shown for `REPLYABLE_STATUSES`.
- **Approval card:** shows the summary, the tool name, the input (collapsed JSON), Approve, and Deny with an optional note field.
- **Projects screen:**
  - The folder browser starts at home and shows the shortcuts.
  - `git-warning` shows when `hasGit` is false, along with a Set up git button.
  - "folder not found" shows when `folderExists` is false.
- **Profile tab:** edit nickname, model and extra instructions; Fire (with a confirm dialog); and "Update available → View changes" showing the diff patch with Accept.

**`fake-script.json` (e2e):** each script is picked by a marker in the task instructions.
- `{ match: "E2E-INSTALL", steps: [say "Starting", tool Write {file_path:"notes.md"}, tool Bash {command:"npm install left-pad"}, say "Finished", result {costUsd:0.01}] }`
- `{ match: "E2E-WAIT", steps: [waitForAbort] }`

- [ ] **Step 1: Write the failing e2e tests.**

```ts
test('give a task, approve the install, finish', async ({ page }) => { await setupWithAgentAndProject(page);
  await page.getByTestId(`team-row-${agentId}`).click(); await page.getByTestId('task-instructions').fill('Write notes E2E-INSTALL');
  await page.getByTestId('task-submit').click();
  const card = page.locator('[data-testid^="approval-"]').first(); await expect(card).toContainText('Install software: `npm install left-pad`');
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'waiting_for_you');
  await card.locator('[data-testid^="approve-"]').click();
  await expect(page.getByTestId('task-status')).toHaveText('Done'); await expect(page.getByTestId('activity-line').last()).toContainText('$0.01'); });
test('deny with a note reaches the agent', async ({ page }) => { /* same flow; fill deny-note "use pnpm" and deny */
  await expect(page.getByTestId('activity-line')).toContainText(['use pnpm']); });
test('stop a running task', async ({ page }) => { /* instructions contain E2E-WAIT */ await page.getByTestId('task-stop').click();
  await expect(page.getByTestId('task-status')).toHaveText('Stopped'); });
test('create a project with the folder browser and see the git warning', async ({ page }) => { /* navigate to the temp project folder */
  await expect(page.getByTestId('git-warning')).toBeVisible(); });
```

- [ ] **Step 2: Run `pnpm test:e2e`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add projects, agent panel and approvals"`

### Task 17: 3D office (§11.1–11.3, §11.5)

**Files:**
- Create: `web/src/office3d/layout.ts`
- Create: `web/src/office3d/{OfficeCanvas.tsx,Lobby.tsx,Room.tsx,Desks.tsx,AgentFigure.tsx,StatusMarker.tsx,CameraRig.tsx}`
- Modify: `web/src/App.tsx`
- Test: `web/test/layout.test.ts`, `web/e2e/office3d.spec.ts`

**Interfaces:**
- Consumes: `Department`, `HiredAgent` and `Task` from `shared`; `useOffice`; agent status from Task 15.
- Produces:

```ts
export const ROOM_WIDTH = 10, ROOM_GAP = 0.5, BASE_DEPTH = 3, ROW_DEPTH = 2.5, DESK_SPACING = 2.2, LOBBY_DEPTH = 4;
export interface Rect { x: number; z: number; width: number; depth: number }   // x,z = min corner, floor plane
export interface RoomLayout { division: string; label: string; color: string; rect: Rect;
  desks: Array<{ agentId: number; deskIndex: number; position: [number, number] }> }
export interface OfficeLayout { lobby: Rect; rooms: RoomLayout[]; bounds: Rect }
export function layoutOffice(departments: Department[], agents: HiredAgent[]): OfficeLayout;
```

**Layout rules:**
- **Lobby:** at `z = 0`, with width `ROOMS_PER_ROW × ROOM_WIDTH + (ROOMS_PER_ROW − 1) × ROOM_GAP` and depth `LOBBY_DEPTH`.
- **Rooms:**
  - placed in `order`, `ROOMS_PER_ROW` per grid row, starting at `z = LOBBY_DEPTH + ROOM_GAP`
  - room depth = `BASE_DEPTH + ceil(n / DESKS_PER_ROW) × ROW_DEPTH`
  - a grid row's depth is its deepest room
- **Desks:** a desk's position is centred in its row, with x spacing `DESK_SPACING`.

**Scene:**
- **Look:**
  - shared geometries and materials
  - desks and chairs drawn with `<Instances>`
  - no shadows
  - room floors tinted with the division colour
  - a drei `<Html>` sign per room (`room-sign-<division>`)
  - each agent is a capsule body and sphere head tinted with the agent's colour, with an `<Html>` tag (`agent-tag-<id>`, `data-status`) showing the emoji and nickname
- **Status visuals:** follow §11.2, and the speech bubble shows `currentAction`. A `done` tick lasts `DONE_TICK_MS`.
- **Lobby objects:** the hiring desk and the project board are clickable and open the hiring and projects screens.
- **Camera (`CameraRig`):**
  - the overview sits at a 45° pitch and frames `bounds`
  - drag yaw is limited to ±45°, and zoom is limited to between 0.6× and 2× the overview distance
  - clicking a room sets `focusedDivision` and eases over `CAMERA_FLY_MS`
  - `overview-button` returns to the overview
- **Stats:** `?stats=1` shows drei `<Stats>`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('two departments sit side by side', () => { const l = layoutOffice([dep('a', 0, 1), dep('b', 1, 1)], agents);
  expect(l.rooms[0].rect.z).toBe(l.rooms[1].rect.z); expect(l.rooms[1].rect.x).toBe(ROOM_WIDTH + ROOM_GAP); });
it('third department wraps to a new row', () => expect(layoutOffice(threeDeps, agents).rooms[2].rect.z).toBeGreaterThan(layoutOffice(threeDeps, agents).rooms[0].rect.z));
it('five agents need two desk rows', () => expect(layoutOffice([dep('a', 0, 5)], fiveAgents).rooms[0].rect.depth).toBe(BASE_DEPTH + 2 * ROW_DEPTH));
it('desk positions are unique', () => { const ps = layoutOffice([dep('a', 0, 8)], eight).rooms[0].desks.map(d => d.position.join());
  expect(new Set(ps).size).toBe(8); });
it('rooms follow division order', () => expect(layoutOffice([dep('z', 1, 1), dep('a', 0, 1)], agents).rooms.map(r => r.division)).toEqual(['a', 'z']));
// e2e
test('hiring creates a room and the agent shows its status', async ({ page }) => { /* hire an engineering agent; give a task with E2E-INSTALL, which stops at the approval */
  await expect(page.getByTestId('room-sign-engineering')).toBeVisible();
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'waiting_for_you'); });
test('click a room then Overview', async ({ page }) => { await page.getByTestId('room-sign-engineering').click();
  await expect(page.getByTestId('overview-button')).toBeVisible(); });
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Manual performance check.** Load the app with `?stats=1` and 40 hired agents. Expect about 60 fps on an Apple-silicon Mac. Note the result in the PR.
- [ ] **Step 6: Commit.** `git commit -m "feat(web): add the 3D office with rooms, agents, status and camera"`

### Task 18: Release check (§2.2)

**Files:**
- Modify: `README.md` (setup and usage), `server/src/api/server.ts` only if production static serving needs fixing

- [ ] **Step 1: Update `README.md`.** Add requirements (Node ≥ 22, pnpm, an Anthropic API key), `pnpm install`, `pnpm start` (open `http://localhost:7420`), `pnpm dev`, the test commands, where data lives (`~/.agent-office`), how the approval rules work in brief, and a credit line for agency-agents (MIT). Include no personal details.
- [ ] **Step 2: Run the full check.** `pnpm typecheck && pnpm test && pnpm test:e2e`. Expected: all pass.
- [ ] **Step 3: Production check.** Run `pnpm start`, then open `http://localhost:7420`. Expected: the setup screen loads from the built assets.
- [ ] **Step 4: Ask the owner** to run `pnpm test:smoke` (a few cents) and walk through success criteria 1–8 in spec §2.2. Record the results in the PR description.
- [ ] **Step 5: Commit, push and open PR D.** Commit with `git commit -m "docs: add setup and usage to README"`. Then run `git push -u origin feature/web-office` and `gh pr create --base develop`. **Stop for the owner's review.**
