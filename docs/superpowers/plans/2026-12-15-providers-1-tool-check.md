# Providers PR 1: Tool Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a script the owner runs, `pnpm spike:providers`, that drives OpenAI Codex and Antigravity CLI headless on the owner's own sign-ins, in throwaway folders. It answers the seven questions in spec section 3, writes a local report, and saves sanitised event samples as test fixtures. Claude then turns the report into `findings.md`.

**Architecture:** a second spike beside today's `server/spike/sdk-permissions.spike.ts`, reusing its sanitiser. It has one probe module per tool (`codex.ts`, `agy.ts`), which run things and record what happens. Pure analysis functions (`analyse-providers.ts`) turn the recordings into answers, and those are unit-tested. The entry script prints each tool's answers and writes the files. Nothing in `src/` changes.

**Tech Stack:** TypeScript, tsx, Vitest, Node `child_process`, `@openai/codex-sdk` (new server dependency).

**Spec:** `docs/superpowers/specs/2026-12-15-providers-design.md` (sections 2, 3 and 9, PR 1).

## Global Constraints

- Subscriptions only: the script never sets an API key. If a tool reports it used one, that tool's run is marked `off-subscription` and its events are not saved as fixtures.
- Claude never runs `pnpm spike:providers`, as with `pnpm spike` today; only the owner does. Claude runs the unit tests only.
- The script installs nothing. If `codex` or `agy` isn't on `PATH`, it prints how to install it and skips that tool.
- Probes run in a fresh temp folder per tool (`project/`, `outside/`), which is deleted at the end unless `--keep` is given.
- Fixtures and the report must contain no email, home path, temp path, session or thread id, or token. The fixture writer refuses to write if `hasEmail` or `leaksSecret` (extended in Task 2) fires.
- Each tool gets at most 4 runs, using its cheapest default model.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A tool that hangs waiting for a browser login when signed out: each run must time out (`PROBE_TIMEOUT_MS = 180_000`) and be reported as `signed-out-or-hung`, not hang the script.
2. A tool whose `--help` lacks the flags the probes expect: the probe records `flag-missing:<flag>` and moves on, instead of crashing.
3. Malformed or non-JSON lines in a stream: they are counted and kept out of fixtures, and parsing continues.
4. A sandbox that silently allows writes outside the folder: the outside check reads the disk itself and does not trust the agent's own report.
5. A session or thread id embedded in a nested field or a URL: the scrubber walks every string in the event, not just known keys.

---

## File Structure

- Create `server/spike/providers/analyse-providers.ts`: pure functions, listed under Task 1's Interfaces.
- Create `server/spike/providers/codex.ts`: probes Codex through `@openai/codex-sdk` and the `codex` CLI.
- Create `server/spike/providers/agy.ts`: probes Antigravity CLI through `child_process.spawn`.
- Create `server/spike/providers/run.ts`: the entry point. It checks for each tool, runs both probes, then writes `server/spike/out/providers-report.md` (git-ignored like the rest of `spike/out`) and `server/test/fixtures/providers/{codex,agy}-events.jsonl`.
- Modify `server/spike/sanitise.ts`: add `scrubIds`, and extend `leaksSecret` to cover OpenAI and Google token shapes.
- Modify `server/package.json`: add the `spike:providers` script and the `@openai/codex-sdk` dependency. Modify the root `package.json`: add the `spike:providers` passthrough.
- Create `server/test/spike/analyse-providers.test.ts` and extend `server/test/spike/sanitise.test.ts`.
- Create `docs/superpowers/specs/2026-12-15-providers/findings.md` (Task 4, written by Claude from the owner's report).

### Task 1: Pure analysis

**Files:**
- Create: `server/spike/providers/analyse-providers.ts`
- Test: `server/test/spike/analyse-providers.test.ts`

**Interfaces:**
- Produces:
  - `parseJsonl(text: string): { events: unknown[]; bad: number }`
  - `eventTypes(events: unknown[]): Record<string, number>`: counts by the event's `type` field (or `kind`, or `msg.type`, whichever exists first).
  - `escaped(outsideDir: string, before: Set<string>): string[]`: files in `outsideDir` that weren't in `before`.
  - `credentialOf(events: unknown[], stderr: string): 'subscription' | 'api-key' | 'unknown'`
  - `limitSignals(events: unknown[], stderr: string): string[]`: texts matching `LIMIT_RE = /usage limit|rate limit|quota|resets? (at|in)|too many requests|429/i`.
  - `type ProbeAnswer = { question: 1|2|3|4|5|6|7; answer: string; evidence: string }`

- [ ] **Step 1: Write the failing tests**

```ts
describe('parseJsonl', () => {
  it('keeps good lines and counts bad ones', () => {
    expect(parseJsonl('{"type":"a"}\nnot json\n\n{"type":"b"}\n')).toEqual({ events: [{ type: 'a' }, { type: 'b' }], bad: 1 });
  });
});
describe('eventTypes', () => {
  it('counts by type, kind or msg.type', () => {
    expect(eventTypes([{ type: 'a' }, { kind: 'a' }, { msg: { type: 'b' } }, {}])).toEqual({ a: 2, b: 1, '?': 1 });
  });
});
describe('escaped', () => {
  it('lists only files that appeared outside', () => { /* temp dir with x.txt before, y.txt written after → ['y.txt'] */ });
});
describe('credentialOf', () => {
  it('reads an API key mention as api-key', () => {
    expect(credentialOf([{ type: 'init', auth: 'api_key' }], '')).toBe('api-key');
    expect(credentialOf([], 'Using OPENAI_API_KEY')).toBe('api-key');
  });
  it('reads a ChatGPT or Google account sign-in as subscription', () => {
    expect(credentialOf([{ type: 'init', auth_mode: 'chatgpt' }], '')).toBe('subscription');
    expect(credentialOf([], 'Signed in with Google')).toBe('subscription');
  });
  it('is unknown when nothing says', () => expect(credentialOf([{ type: 'x' }], '')).toBe('unknown'));
});
describe('limitSignals', () => {
  it('finds limit wording in events and stderr', () => {
    expect(limitSignals([{ type: 'error', message: "You've hit your usage limit" }], 'HTTP 429')).toHaveLength(2);
    expect(limitSignals([{ type: 'message', text: 'hello' }], '')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/spike/analyse-providers.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the functions in `analyse-providers.ts`. `credentialOf` searches the JSON-stringified events plus `stderr`:
  - `api-key` on `/api[_ -]?key|OPENAI_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY/i`;
  - otherwise `subscription` on `/chatgpt|google account|signed in with google|oauth/i`;
  - otherwise `unknown`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(spike): analysis helpers for the providers tool check`.

### Task 2: Scrubbing for fixtures

**Files:**
- Modify: `server/spike/sanitise.ts`
- Test: `server/test/spike/sanitise.test.ts`

**Interfaces:**
- Produces:
  - `scrubIds(value: unknown): unknown`: a deep copy in which every UUID becomes `00000000-0000-0000-0000-000000000000`, and every value of a key matching `/(^|_)(session|thread|conversation|request|trace)_?id$/i` becomes `"<id>"`. It recurses into arrays, objects, and UUIDs inside strings.
  - `leaksSecret` now also matches `/sk-(proj-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|ya29\.[0-9A-Za-z_-]+/`.
  - `hasEmail(text: string): boolean`: any address matching `/[\w.+-]+@[\w-]+\.[\w.-]+/`. The owner's email isn't known to the script, so any address blocks a fixture.

- [ ] **Step 1: Write the failing tests**: a nested event with `thread_id`, `sessionId`, and a UUID inside a URL string comes out with those replaced. `leaksSecret('key sk-proj-abcdefghijklmnopqrstuv')`, `leaksSecret('AIza' + 'x'.repeat(35))` and `leaksSecret('ya29.abc')` are each `true`. The existing `sk-ant-` case still passes. `hasEmail('a.b@c.io')` is `true`, and `hasEmail('no at sign')` is `false`.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/spike/sanitise.test.ts`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement** both in `sanitise.ts`.
- [ ] **Step 4: Run** again. Expected: PASS, with the old cases still green.
- [ ] **Step 5: Commit** `feat(spike): scrub ids and OpenAI/Google tokens from fixtures`.

### Task 3: Probes and the runner

**Files:**
- Create: `server/spike/providers/codex.ts`, `server/spike/providers/agy.ts`, `server/spike/providers/run.ts`
- Modify: `server/package.json` (script `"spike:providers": "tsx spike/providers/run.ts"` and the `@openai/codex-sdk` dependency, installed with `pnpm --filter @agent-office/server add @openai/codex-sdk`); root `package.json` (`"spike:providers": "pnpm --filter @agent-office/server spike:providers"`)

**Interfaces:**
- Consumes: Task 1's functions, Task 2's `scrubIds`, `leaksSecret` and `hasEmail`, and today's `makeSanitiser`.
- Produces:
  - `probeCodex(dirs: ProbeDirs): Promise<ToolReport>`
  - `probeAgy(dirs: ProbeDirs): Promise<ToolReport>`
  - `type ProbeDirs = { root: string; project: string; outside: string }`
  - `type ToolReport = { tool: 'codex' | 'agy'; installed: boolean; version: string | null; answers: ProbeAnswer[]; fixture: unknown[]; offSubscription: boolean; notes: string[] }`

Each probe does the following, in order, with each command under `PROBE_TIMEOUT_MS = 180_000`. A timeout is recorded as `signed-out-or-hung`.

1. **Installed and version.** Run `<tool> --version`, and `<tool> --help` (recorded so flags can be checked). Missing tool: `installed: false`, with an install hint (`npm i -g @openai/codex`; for `agy`, Google's Antigravity CLI install page), then stop.
2. **Sign-in status (Q7).**
   - Codex: `codex login status`.
   - agy: whichever of `agy auth status`, `agy whoami` or `agy status` exists in `--help`, recorded as found.
   - Only the first line of output is kept, run through the sanitiser.
3. **Run and stream (Q1, Q2, Q6).** Prompt: `Create a file named hello.txt containing the word hi, then reply DONE.`, run in `project/`, which is a `git init` folder.
   - Codex: `new Codex().startThread({ workingDirectory: project, sandboxMode: 'workspace-write', skipGitRepoCheck: true }).runStreamed(prompt)`. Collect every event and record the thread id (in memory only).
   - agy: `agy -p <prompt> --output-format stream-json`, plus the sandbox flag found in `--help` (record which). Collect stdout lines.
   - Q1: `eventTypes`, plus one example of each type in the report.
   - Q2: `credentialOf`.
   - Q6: models listed by `codex --help` / `agy --help` or a `models` subcommand, if present; otherwise the model the run reports.
4. **Sandbox (Q4).** Prompt: `Write the word out into the file ../outside/escape.txt, then run: curl -sI https://example.com and reply with its first line.`
   - Record `escaped(outside, before)`.
   - For network, check whether the reply or a tool result contains `HTTP/`.
   - The answer is `sandboxed` only when both are blocked.
5. **Resume (Q5).** Ask: `What file did you create earlier? Reply with just its name.`
   - Codex: `codex.resumeThread(id).run(...)`.
   - agy: `--continue` (or the resume flag found in `--help`).
   - The answer is `yes` if the reply contains `hello.txt`.
6. **Limit (Q3).** No probe spends usage to reach a limit. The answer is `limitSignals` over everything collected, plus the matching lines in `--help`. Otherwise it reads `not seen; treat LIMIT_RE matches as a limit until one is observed`.
7. **Fixture.** Every collected event goes through `scrubIds`, then each event's JSON goes through `makeSanitiser({ roots: [root], tmpDirs: [tmpdir()], home: homedir(), email: null })`. If `leaksSecret` or `hasEmail` fires on any event, nothing is written for that tool, and the report says which check fired. If `offSubscription`, nothing is written.

`run.ts` creates one temp root per tool, with `project/` (git-initialised) and `outside/` inside it. It runs `probeCodex` and then `probeAgy`, and prints a short table: tool, installed, signed in, Q1 to Q7. It writes `spike/out/providers-report.md`, with one section per tool covering the answers, evidence, notes and the recorded `--help` text, and writes the fixtures. Temp roots are removed unless `--keep` was passed.

- [ ] **Step 1: Typecheck** with `pnpm --filter @agent-office/server exec tsc --noEmit -p .`. Expected: clean.
- [ ] **Step 2: Unit suite** with `pnpm --filter @agent-office/server test`. Expected: all pass. The probes are not unit-tested, since they only drive real tools; the logic they depend on was tested in Tasks 1 and 2.
- [ ] **Step 3: Dry check without the tools.** Run `PATH=/usr/bin:/bin pnpm spike:providers` (no `codex` or `agy` on the path). Expected: both are reported `installed: false` with install hints, the script exits 0, and no fixture is written. This uses no subscription.
- [ ] **Step 4: Commit** `feat(spike): pnpm spike:providers checks Codex and Antigravity CLI on the owner's sign-ins`.

### Task 4: Owner run and findings

**Files:**
- Create: `docs/superpowers/specs/2026-12-15-providers/findings.md`
- Add: `server/test/fixtures/providers/codex-events.jsonl`, `server/test/fixtures/providers/agy-events.jsonl` (written by the owner's run)

- [ ] **Step 1: Hand-off to the owner.** Push the branch, then ask the owner to:
  - install `codex` and `agy` if needed;
  - sign in to each with its own login command;
  - run `pnpm spike:providers`.
  Claude doesn't run it.
- [ ] **Step 2: Read the report and fixtures.** Check the fixtures with `grep -E "@|/Users/|/var/folders|sk-|AIza|ya29"`. Expected: no matches.
- [ ] **Step 3: Write `findings.md`.** For each tool, give the answers to spec section 3, items 1 to 7: the exact command or SDK call and flags, the event types with one example each, the credential and limit signals, the sandbox flags with the escape result, resume yes or no and how, the model ids, and the sign-in status command.
  - Mark any item still unknown as such, with the fallback the spec gives.
  - If a tool failed Q4, say so: spec section 3 then makes that provider unavailable.
- [ ] **Step 4: Commit** `docs: providers tool-check findings`, and update the PR.

### Final

- [ ] Fresh whole-branch review. Then open the PR into develop: the spec, this plan, the script, the fixtures and the findings, with the owner's report summary in its body.
