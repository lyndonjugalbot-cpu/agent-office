# Cross-Platform Hardening & Electron Desktop App — Implementation Plan (Phase 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the server for cross-platform execution (macOS + Windows) and wrap Agent Office in an installable Electron desktop application (`desktop/` workspace package) with macOS `.dmg` and Windows NSIS `.exe` packaging and a GitHub Actions release workflow.

**Architecture:**
- **Cross-platform server hardening (`server/`):**
  - Replace `/usr/bin/which` with a cross-platform `onPath` (`which` on POSIX, `where.exe` on Windows, plus `@openai/codex-sdk` bundled binary lookup).
  - Guard POSIX-only `chmodSync(0o700)` on `win32` in `config/paths.ts`, and make `gate/paths.ts` Windows-aware (drive roots, backslashes, case-insensitive `isInside` on `win32`).
  - Support a bundled offline roster fallback (`bundledRosterDir`) in `Roster.ensureCloned()` so laptops without `git` or internet still get the full roster on first launch.
  - Extract a reusable `startOfficeServer(opts)` from `server/src/main.ts` that binds `127.0.0.1` on port `0` (or `PORT`), serves `webDist`, and returns `{ url, port, close() }`.
- **Electron desktop shell (`desktop/` workspace package):**
  - Main process acquires single-instance lock, starts `startOfficeServer({ port: 0, dev: false, webDist, bundledRosterDir })`, opens a dark-themed `BrowserWindow` (`1280 × 800`), opens external OAuth URLs (`claude.ai`, `auth.openai.com`, etc.) in the system browser via `shell.openExternal`, and cleanly shuts down the server on quit.
  - `electron-builder.yml` packages macOS `.dmg` (arm64 + x64, hardened runtime entitlements) and Windows NSIS `.exe` (x64, preserving `%USERPROFILE%\.agent-office` on uninstall), unpacking native addons/binaries (`better-sqlite3`, `@anthropic-ai/claude-agent-sdk-*`, `@openai/codex-sdk`).
  - `desktop/scripts/bundle-roster.mjs` fetches `agency-agents` at packaging time into git-ignored `desktop/resources/roster/` (never committed to git).
  - `.github/workflows/desktop-release.yml` builds macOS and Windows installers on tag push or manual dispatch.

**Tech Stack:** TypeScript, Node 22+, Fastify, better-sqlite3, Electron, electron-builder, Vitest, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-15-desktop-onboarding-design.md` (§6 Phase 2).

## Global Constraints

- **Subscriptions only:** no API keys accepted or passed anywhere.
- **User data folder:** `~/.agent-office` on macOS and `%USERPROFILE%\.agent-office` on Windows via `os.homedir()` (never overridden with Electron `userData`).
- **Strict Windows security parity:** Windows `.exe` release requires verified Windows sandboxing before public release; macOS `.dmg` can ship first while the Windows sandbox spike is completed on a Windows machine.
- **Public repo hygiene:** never commit bundled roster files (`desktop/resources/roster/`), signing certs, tokens, or local paths.
- **Git workflow:** branch `feature/electron-desktop-app` from `develop`, PR into `develop`, merge only after owner approval.

## Review Focus

1. **Cross-platform `onPath` & `chmodSync`:** works on both macOS/Linux (`which`) and Windows (`where.exe`), never throws `ENOTSUP` on `win32` directory creation (Task 1 pins it).
2. **Windows-aware `gate/paths.ts`:** handles backslashes, drive roots (`C:\`), and case-insensitive `isInside` on Windows without breaking any POSIX symlink/traversal tests (Task 1 pins it).
3. **Offline / git-less roster fallback:** if `git clone` fails (or `git` is missing) and `bundledRosterDir` exists, `Roster.ensureCloned()` copies it into `paths.rosterDir` so hiring works immediately (Task 2 pins it).
4. **Clean server lifecycle & zero orphan processes:** `startOfficeServer` binds `127.0.0.1` port `0`, exposes `url` and `close()`, and releases the lockfile + closes SQLite cleanly on shutdown (Task 3 pins it).
5. **External OAuth opens in system browser, never inside Electron:** `setWindowOpenHandler` and `will-navigate` deny non-localhost navigation and open external `https://` URLs via `shell.openExternal` (Task 4 pins it).

---

### Task 1: Cross-platform binary lookup, paths, and Windows-aware gate

**Files:**
- Modify:
  - `server/src/providers/status.ts` (cross-platform `onPath` using `which` / `where.exe`)
  - `server/src/config/paths.ts` (skip `chmodSync` on `win32`)
  - `server/src/gate/paths.ts` (handle Windows drive roots, backslashes, and case-insensitive `isInside` when `process.platform === 'win32'`)
- Test: `server/test/providers/status.test.ts`, `server/test/config/config.test.ts`, `server/test/gate/paths.test.ts` (or existing gate tests)

**Interfaces:**
- Produces:
  - `onPath(cmd: string, platform?: NodeJS.Platform): string | null`
  - `ensureAppDirs(p: AppPaths, platform?: NodeJS.Platform): void`
  - `isInside(target: string, root: string, caseInsensitive?: boolean): boolean`

- [ ] **Step 1: Write failing tests** for `onPath` platform command selection (`which` vs `where.exe`), `ensureAppDirs` skipping `chmod` on `win32`, and case-insensitive `isInside` / Windows path normalization.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/providers/status.test.ts test/config/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the cross-platform updates in `status.ts`, `paths.ts`, and `gate/paths.ts`.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/server test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: cross-platform binary lookup, app dirs, and Windows-aware path gate`.

---

### Task 2: Bundled offline roster fallback

**Files:**
- Modify:
  - `server/src/roster/roster.ts` (accept optional `bundledDir?: string`; when `ensureCloned()` fails to clone via git or git is unavailable, copy `bundledDir` into `dir` if present and reload)
  - `server/src/app.ts` (pass `bundledRosterDir` option / `AGENT_OFFICE_BUNDLED_ROSTER` env var into `Roster`)
- Test: `server/test/roster/roster.test.ts`

**Interfaces:**
- Produces: `Roster` constructor option `bundledDir?: string`; `createApp` option `bundledRosterDir?: string`.

- [ ] **Step 1: Write failing test** in `server/test/roster/roster.test.ts`: when `git` throws `ENOENT` (not installed) and `bundledDir` contains a valid roster tree, `ensureCloned()` copies it and returns `available: true` with agents loaded.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/roster/roster.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `bundledDir` fallback in `roster.ts` and wire `bundledRosterDir` in `app.ts`.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/server exec vitest run test/roster/roster.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: support bundled offline roster fallback when git is unavailable`.

---

### Task 3: Reusable `startOfficeServer` boot module

**Files:**
- Create: `server/src/boot.ts`
- Modify: `server/src/main.ts` (delegate to `startOfficeServer`), `server/package.json` (add `build` script + export `dist/boot.js` for Electron)
- Test: `server/test/boot.test.ts`

**Interfaces:**
- Produces: `export async function startOfficeServer(o: { port?: number; dev?: boolean; webDist?: string; home?: string; bundledRosterDir?: string }): Promise<{ url: string; port: number; close(): Promise<void> }>`

- [ ] **Step 1: Write failing test** in `server/test/boot.test.ts`: `startOfficeServer({ port: 0, dev: false, home: tmpDir })` binds a loopback port, answers `GET /api/state` with 200, and `close()` releases the lockfile cleanly so a second start succeeds.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/boot.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `server/src/boot.ts` and refactor `server/src/main.ts` to call it; add `build` (`tsc`) script to `shared` and `server` so Electron can import compiled JS without `tsx`.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/server exec vitest run test/boot.test.ts && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: extract reusable startOfficeServer boot lifecycle for desktop and CLI`.

---

### Task 4: Electron desktop shell (`desktop/` workspace package)

**Files:**
- Modify: `pnpm-workspace.yaml` (add `desktop` + allow `electron`), `.gitignore` (ignore `desktop/dist`, `desktop/release`, `desktop/resources/roster`), root `package.json` (add `desktop:dev`, `desktop:build`, `desktop:pack` scripts)
- Create:
  - `desktop/package.json`
  - `desktop/tsconfig.json`
  - `desktop/src/main.ts` (single-instance lock, `startOfficeServer({ port: 0, ... })`, `BrowserWindow`, external link guard via `shell.openExternal`, clean shutdown on `before-quit`)
  - `desktop/src/preload.ts` (minimal `contextBridge` exposing `platform`)
  - `desktop/src/navigation.ts` (pure helper `isLocalAppUrl(targetUrl, appOrigin)` for unit testing external-link vs in-app navigation)
  - `desktop/scripts/bundle-roster.mjs` (fetches `agency-agents` into git-ignored `desktop/resources/roster/` for packaging)
  - `desktop/electron-builder.yml` (macOS `.dmg` arm64+x64 + entitlements, Windows NSIS `.exe` x64, `asarUnpack` for native binaries)
  - `desktop/build/entitlements.mac.plist` (hardened runtime entitlements for V8 JIT + child processes)
- Test: `desktop/test/navigation.test.ts`

**Interfaces:**
- Consumes: `startOfficeServer` from `@agent-office/server`, built `web/dist`.
- Produces: runnable `pnpm desktop:dev` and packager `pnpm desktop:pack`.

- [ ] **Step 1: Write failing unit test** in `desktop/test/navigation.test.ts` for `isLocalAppUrl` (allows same `127.0.0.1:<port>` origin, rejects `https://claude.ai/...`, `https://auth.openai.com/...`, `file://...`, and foreign ports).
- [ ] **Step 2: Implement** `desktop/` package, install `electron` and `electron-builder` via `pnpm install`, and verify `desktop/test/navigation.test.ts` passes.
- [ ] **Step 3: Run** `pnpm --filter @agent-office/desktop typecheck && pnpm --filter @agent-office/desktop test`. Expected: PASS.
- [ ] **Step 4: Commit** `feat: add Electron desktop shell and macOS/Windows packaging config`.

---

### Task 5: GitHub Actions release workflow & verification

**Files:**
- Create: `.github/workflows/desktop-release.yml` (matrix build on `macos-latest` and `windows-latest`, runs `bundle-roster.mjs`, builds `shared`/`server`/`web`/`desktop`, packages `.dmg` and `.exe`, uploads artifacts)
- Verify:
  - `pnpm typecheck`, `pnpm test` across all workspace packages.
  - Local macOS unpackaged/dir smoke build (`pnpm --filter @agent-office/desktop pack:dir`) to verify `electron-builder` assembles the `.app` bundle cleanly on this Mac.
- [ ] **Step 1: Create** `.github/workflows/desktop-release.yml`.
- [ ] **Step 2: Run** `pnpm typecheck && pnpm test` and local macOS pack verification.
- [ ] **Step 3: Commit** `ci: add macOS and Windows Electron desktop release workflow`.
- [ ] **Step 4: Fresh whole-branch review**, fix any Critical/Important findings, push `feature/electron-desktop-app`, and open PR into `develop`.
