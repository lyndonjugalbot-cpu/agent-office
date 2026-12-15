# Desktop App, Mandatory Sign-In Onboarding & Custom Departments

**Status:** draft for the owner's review · **Date:** 2026-12-15

## 1. Intent & Why

Turn Agent Office from a developer-run local web server (`pnpm dev` / `pnpm start`) into a self-contained laptop application that macOS and Windows users can download, install, and open directly — with no terminal, Node, or pnpm required. On first launch (or whenever no runnable provider is signed in), the app guides the user to sign into at least one subscription provider before entering their office, where they start with the default building and can add or remove departments and hire or remove agents freely.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **One-step laptop install** for **macOS** (`.dmg`, Apple Silicon & Intel) and **Windows** (`.exe` NSIS installer, x64).
- **Mandatory provider sign-in gate:** users cannot enter or operate the office until at least one runnable provider (**Claude** or **ChatGPT**; **Gemini** shown as the 3rd provider and enabled as soon as a sandboxed runner exists) is signed in on their subscription.
- **Default building with customizable departments & agents:** the existing 3D building is the default HQ; users can add departments (picking name, floor layout/theme, and color), remove departments, and hire or fire agents into any department.
- **Zero-terminal auth:** signing in and signing out of providers works from inside the app UI (building on `POST /api/providers/:provider/login` and `/logout`).

### Non-Goals
- Multi-building management (users get one customizable default building).
- API-key billing (subscriptions only remains a hard invariant).
- Linux packaging in this milestone (architecture stays compatible, installers target macOS + Windows).
- Solving Gemini's `agy` sandbox block (Gemini remains the 3rd provider card, marked "Coming soon" until a sandboxed version passes `spike:agy-sandbox`).

### Anti-Goals
- Dropping users into an empty broken office when signed out, or asking non-technical users to run CLI commands in a terminal.
- Rewriting the Fastify server or React/Three.js frontend in another language.
- Breaking existing browser/dev workflows (`pnpm dev`, `pnpm test`, Playwright e2e) — web + server must continue to run standalone in dev and CI.

## 3. Constraints

- **Subscriptions only:** no API keys accepted or passed to any provider CLI (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `CODEX_API_KEY`, `GEMINI_API_KEY`, etc. remain stripped).
- **App data location:** remains outside the app bundle at `~/.agent-office` on macOS and `%USERPROFILE%\.agent-office` on Windows (using `os.homedir()`, with `AGENT_OFFICE_HOME` kept as a test override). *(Builder call: not overriding with Electron `userData` ensures existing `pnpm start` data, Claude sign-ins, `blockedRoots()`, and the Windows uninstaller all point to the same folder.)*
- **Public repo hygiene:** no personal paths, tokens, or signing certificates committed to git.
- **Existing tests stay green:** `pnpm typecheck`, `pnpm test` (`shared`, `server`, `web`), and Playwright e2e continue to pass with the fake engine.

## 4. Approaches Considered

1. **Electron (`electron` + `electron-builder`) — *Chosen***
   - Bundles Chromium + Node.js in one desktop app. Main process starts the existing Fastify server on a random `127.0.0.1` port, loads `web/dist` in a `BrowserWindow`, and packages macOS `.dmg` and Windows `.exe` installers.
   - **Why chosen:** Runs the existing Node + Fastify + `better-sqlite3` + Claude/Codex SDKs with zero rewrite, and guarantees identical Chromium WebGL / Three.js 60 fps rendering on macOS and Windows.
   - **Trade-offs:** Larger installer (~150–200 MB) and higher idle RAM than a native webview.
2. **Tauri v2 (Rust shell + OS WebView + Node sidecar) — *Not chosen***
   - Smaller base shell, but still requires bundling Node + `better-sqlite3` + provider CLIs (~100 MB+), adds a Rust toolchain, and introduces WebGL/Three.js rendering differences between macOS WKWebView and Windows WebView2.

## 5. Phase 1: Onboarding Sign-In Gate & Custom Departments

*Delivered first on the existing `shared` / `server` / `web` packages so every behavior is unit- and e2e-tested before wrapping in Electron.*

### 5.1 Mandatory Provider Sign-In Gate
- **Rule:** The app is **locked on a full-screen Welcome / Sign-In screen** whenever **zero runnable providers** are signed in (`providers.some((p) => p.runnable && p.state === 'signed_in')` is `false`), after the initial status check completes (`checkedAt !== null`).
- **While checking:** Show a clean loading state ("Checking your provider sign-ins…") — never flash the locked screen before the first check resolves.
- **What the Sign-In Gate shows:**
  - App title and short value line ("Sign in with at least one AI subscription to open your office. Subscriptions only — no API keys.").
  - All three provider cards in order:
    1. **Claude** — status + **Sign in** button (opens Anthropic OAuth in the user's browser; automatically unlocks once signed in).
    2. **ChatGPT** — status + **Sign in** button (opens ChatGPT OAuth via Codex; if `codex` is not installed yet, shows clear install guidance + Check again).
    3. **Gemini** — shown with "Coming soon" badge and explanation (disabled until sandboxed).
  - Once at least one runnable provider reaches `signed_in`, a primary **Enter Office** button activates (or transitions automatically after a brief confirmation).
- **If the user signs out of their last provider in Settings:** The app returns to the Sign-In Gate cleanly so the invariant ("at least one signed-in provider to operate") holds at all times.
- **E2E compatibility:** In fake mode (`AGENT_OFFICE_ENGINE=fake`), fake auth defaults to signed-in so existing Playwright tests enter the office as before; new e2e tests toggle fake auth to signed-out to verify the gate blocks entry and unlocks on sign-in.

### 5.2 Default Building & First-Class Departments
- **Current building as default:** The existing 3D tower on the floating island is the user's default building. Building name (default `"Agent Office"`) is stored in `settings` (`building_name`) and editable in a **Building / Departments** modal or Settings.
- **SQLite migration (`006_departments.sql`):**
  - New `departments` table:
    - `slug TEXT PRIMARY KEY` (unique identifier, e.g. `engineering`, `design`, or user-created slug like `growth-lab`)
    - `label TEXT NOT NULL` (display name, e.g. `"Engineering"`, `"Growth Lab"`)
    - `color TEXT NOT NULL` (hex accent color)
    - `template TEXT NOT NULL` (floor layout & theme slug: one of the 9 designed department templates — `academic`, `design`, `engineering`, `finance`, `game-development`, `healthcare`, `marketing`, `paid-media`, `support` — or `'default'` for the shared plan)
    - `sort_order INTEGER NOT NULL`
    - `created_at TEXT NOT NULL`
  - **Backward-compatible migration:** On migration, any existing hired agents' `division` values are automatically seeded into `departments` (using their roster division label, color, template = slug if known else `'default'`, and order) so existing offices lose nothing.
  - **Fresh install:** A brand-new database starts with the Lobby + **0 departments** (or users click **+ Add Department** from the Building / TopBar to add their first floor, and hiring an agent from a roster division without a department can either let them pick an existing department or auto-create that division's department).
- **Server API (`server/src/api/routes/departments.ts`):**
  - `GET /api/departments` — lists all departments (including empty ones with `agentIds: []`), ordered by `sort_order`.
  - `POST /api/departments` — `{ label, template, color? }` → generates a unique slug, inserts into `departments`, broadcasts `team.updated` (with updated `departments` array).
  - `PATCH /api/departments/:slug` — rename (`label`), change `color`, change `template`, or reorder (`sortOrder`).
  - `DELETE /api/departments/:slug` — removes a department:
    - If the department has active (unfired) agents, requires `{ force: true }` (or fires/stops their tasks cleanly after user confirmation in the UI; running tasks are stopped first). Rejects with `409 Conflict` if agents are still hired and `force` is not set.
- **Hiring into any department:**
  - `HireBody` gains an optional `department?: string` (defaults to the roster card's `division`; if that department doesn't exist yet, auto-creates it in `departments` with the roster division's label/color/template).
  - The Hire screen lets the user pick **which department** the agent joins (defaulting to the agent's matching department if it exists, or creating it).
  - Removing (firing) an agent works as today from the Agent Panel, and empty departments remain as floors in the building until the user explicitly removes the department.
- **3D Layout & Floor Plans:**
  - `Department` schema in `shared/src/schemas.ts` gains `template?: string`.
  - `planFor(dept.template ?? dept.division)` and `themeFor` use `template` first so a custom-named department (e.g. `"Growth Lab"` using the `marketing` template) renders the Marketing floor plan and theme!
  - Empty departments (`agentIds: []`) still appear as a floor in the building with 12 unoccupied desks ready for hiring.
- **Web UI (Building / Departments manager):**
  - Accessible from a **Departments** (or **Building**) button in `TopBar` (and an empty-building prompt in the Lobby when the user has 0 departments: `"Your building is ready — add your first department"`).
  - Lists current departments with agent counts, floor template badge, **+ Add Department** form (Name, Floor style/template, Color), and **Remove** button (with confirmation when agents are inside).

## 6. Phase 2: Windows Compatibility & Electron Desktop App

*Delivered after Phase 1 is merged and verified.*

### 6.1 Cross-Platform Server Hardening (macOS + Windows)
- **Binary resolution:**
  - Replace `/usr/bin/which` in `server/src/providers/status.ts` with a cross-platform resolver (`which` on POSIX, `where.exe` on `win32`, plus checking `@openai/codex-sdk`'s bundled platform binary if present so Windows/Mac users don't have to install `codex` globally).
  - Claude binary already uses `claudeBinaryCandidates` with `win32` (`claude.exe`) support in `server/src/claude/binary.ts`.
- **Paths, gate & permissions:**
  - `server/src/config/paths.ts`: handle Windows paths cleanly (`%USERPROFILE%\.agent-office` via `os.homedir()`), guard POSIX-only `chmod(0o700)` calls on Windows, and handle case-insensitive Windows drive paths in `blockedRoots` and the folder browser (`GET /api/fs/dirs` listing drive roots on Windows).
  - `server/src/gate/paths.ts`: make path normalization and `isInside` checks Windows-aware (drive letters, backslashes, case-insensitivity).
  - **Windows sandboxing & shell gate (pending owner call):** `gate/bash/` currently parses POSIX shell and `claude-engine.ts` enforces `sandbox.failIfUnavailable: true` based on `SPIKE_FINDINGS`. Phase 2's Windows security bar (strict verified Windows OS sandbox vs. macOS-first + Windows approval-gate-only until verified) will be locked in before Phase 2 planning.
- **Process spawning:**
  - Ensure `spawn` / `execFile` for `claude`, `codex`, and `git` work without shell injection on Windows (handling `.cmd`/`.exe` resolution safely).
- **Git / Roster:**
  - *(Builder call)* Fetch `DEFAULT_ROSTER_URL` (`msitarzewski/agency-agents`) at desktop packaging/CI time into git-ignored Electron `extraResources/roster/` (never committed to this public repo). If `git` is missing or offline on first launch, the server seeds `~/.agent-office/roster` from the bundled snapshot so new users can hire agents immediately.

### 6.2 Electron Shell (`desktop/` workspace package)
- **Structure:** New `desktop/` workspace package in the pnpm monorepo (`desktop/src/main.ts`, `desktop/src/preload.ts`, `desktop/electron-builder.yml`).
- **Startup lifecycle:**
  1. Single-instance lock (`app.requestSingleInstanceLock()`).
  2. Start the existing Fastify server on `127.0.0.1` port `0` (OS-assigned free port) serving `web/dist`, using the default `~/.agent-office` (`%USERPROFILE%\.agent-office` on Windows) app-data folder.
  3. Open `BrowserWindow` (`1280 × 800`, min `960 × 640`, dark background `#0f101a` to avoid white flash) pointing at `http://127.0.0.1:<port>`.
  4. External OAuth links (`claude.ai`, `auth.openai.com`, etc.) open in the system default browser (`shell.openExternal`), never inside Electron.
  5. On app quit, cleanly shut down the Fastify server, stop any running agent tasks, and close SQLite.
- **Native modules & packaging (`electron-builder`):**
  - Rebuild `better-sqlite3` against the Electron Node ABI (`@electron/rebuild`).
  - Unpack native binaries (`asarUnpack`) for `better-sqlite3`, `@anthropic-ai/claude-agent-sdk-*`, and `@openai/codex-sdk` binaries so `spawn` can execute them.
  - **macOS target:** `.dmg` (arm64 + x64), hardened runtime, entitlements for JIT/unsigned-executable-memory (V8/WebGL) and child-process spawning; notarization hook via env vars in CI.
  - **Windows target:** NSIS `.exe` installer (x64), Start Menu + Desktop shortcut, clean uninstaller (preserving `~/.agent-office` user data by default).
- **CI build workflow:** GitHub Actions workflow building macOS and Windows artifacts on release tags (or manual dispatch), with optional code-signing secrets when available.

## 7. Testing Strategy

- **Phase 1:**
  - Unit tests (`shared`, `server`, `web`): `departments` CRUD + migration + `409` guard, `HireBody.department` auto-creation, onboarding gate predicate (`requiresSignIn`), empty department floor layout & template resolution.
  - Playwright e2e: signed-out user hits Sign-In Gate and cannot access office; signing in unlocks office; creating a custom department adds a floor; hiring into it seats an agent; removing the department removes the floor.
- **Phase 2:**
  - Unit tests for cross-platform `onPath` / Windows path handling / bundled fallback roster.
  - Electron smoke test: launches packaged/dev Electron app, verifies server binds `127.0.0.1`, window loads WebGL canvas + API `/api/state`, and clean exit leaves no orphan process.

## 8. Left to the Builder

- Exact Tailwind styling and copy polish for the Sign-In Gate and Departments modal (matching existing dark theme tokens in `web/src/panels/`).
- Exact Electron menu bar items and tray/window-state persistence.
- Choice of `electron-builder` vs. Electron Forge (spec recommends `electron-builder` for straightforward `.dmg` + NSIS `.exe` config).
- Whether `codex` is bundled via `@openai/codex-sdk`'s platform binary or guided install if the SDK doesn't ship a standalone Windows binary at build time.
