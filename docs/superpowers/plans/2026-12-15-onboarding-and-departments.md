# Onboarding Sign-In Gate & Custom Departments — Implementation Plan (Phase 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a mandatory provider sign-in onboarding gate and first-class customizable departments (add/remove departments, hire/remove agents into any department) on the default building, building directly on the in-app provider sign-in endpoints.

**Architecture:**
- **Shared schemas:** `Department` gains `template?: string`; `HireBody` gains `department?: string`; new `CreateDepartmentBody`, `EditDepartmentBody`, and `DEPARTMENT_TEMPLATES` constants.
- **Server:** SQLite migration `006_departments.sql` adds a `departments` table (auto-seeding any existing hired agents' divisions). `Team` reads and mutates `departments` directly, exposes `createDepartment`, `editDepartment`, `removeDepartment` (with `409` guard unless `force: true`), and `hire` accepts an optional target `department`. New `server/src/api/routes/departments.ts` exposes `GET/POST/PATCH/DELETE /api/departments`.
- **Web:** A full-screen `OnboardingGate` blocks entry in `App.tsx` whenever zero runnable providers are signed in (after the initial check completes). A new `DepartmentsScreen` (accessible from `TopBar`) lets users add departments (name, floor template, color) and remove departments (with confirmation if agents are inside). `HiringScreen` lets users pick the target department; `layoutBuilding` and `themeFor` honor `dept.template` and render empty departments as unoccupied floors.

**Tech Stack:** TypeScript, Zod, Fastify, better-sqlite3, React 19, Zustand, React Three Fiber, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-desktop-onboarding-design.md` (§5 Phase 1).

## Global Constraints

- **Subscriptions only:** no API keys accepted or passed anywhere.
- **Three providers shown:** Claude, ChatGPT, Gemini (Gemini marked "Coming soon", disabled until sandboxed).
- **Mandatory sign-in gate:** requires at least one runnable provider (`runnable && state === 'signed_in'`) to enter/operate; never flashes while initial status checks are still pending (`checkedAt === null`).
- **Default building:** single building (the existing tower), customizable via add/remove departments and hire/fire agents.
- **Backward compatibility:** existing databases with hired agents automatically migrate their divisions into `departments`; existing unit & e2e tests keep passing.
- **Public repo hygiene:** no personal names, emails, local paths, or tokens.
- **Git workflow:** branch `feature/onboarding-and-departments` from `fix/settings-provider-login` (or `develop` once merged), PR into `develop`, merge only after owner approval.

## Review Focus

1. **No sign-in gate flash during startup:** while `providers.some((p) => p.runnable && p.checkedAt === null)` and none is `signed_in` yet, show the loading state — never show the locked gate prematurely (Task 4 pins it).
2. **Signing out of the last provider re-locks the app:** if the user signs out of their only signed-in provider in Settings, `requiresSignIn` immediately becomes `true` and returns them to the Sign-In Gate (Task 4 pins it).
3. **Removing a non-empty department without `force` returns 409; with `force: true` stops active tasks and fires its agents cleanly:** prevents orphan agents or zombie tasks (Task 2 pins it).
4. **Custom-named departments use their chosen floor template & theme:** a department named `"Growth Lab"` with `template: 'marketing'` renders the Marketing floor plan and theme, not the shared fallback (Task 5 pins it).
5. **Empty departments render as floors with 12 unoccupied desks:** `layoutBuilding` includes departments with `agentIds: []` so users immediately see their newly created floor in the 3D building (Task 5 pins it).

---

### Task 1: Shared schemas and department templates

**Files:**
- Modify: `shared/src/constants.ts`, `shared/src/schemas.ts`, `shared/src/index.ts` (if exports need updating)
- Test: `shared/test/schemas.test.ts`

**Interfaces:**
- Produces in `shared/src/constants.ts`:
  - `export const DEPARTMENT_TEMPLATES = ['default', 'academic', 'design', 'engineering', 'finance', 'game-development', 'healthcare', 'marketing', 'paid-media', 'support'] as const;`
  - `export type DepartmentTemplate = (typeof DEPARTMENT_TEMPLATES)[number];`
  - `export const DEPARTMENT_TEMPLATE_LABELS: Record<DepartmentTemplate, string>`
- Produces in `shared/src/schemas.ts`:
  - `Department` gains `template: z.string().optional()` (backward-compatible).
  - `HireBody` gains `department: z.string().trim().min(1).max(60).optional()`.
  - `CreateDepartmentBody = z.object({ label: z.string().trim().min(1).max(40), template: z.enum(DEPARTMENT_TEMPLATES).default('default'), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() })`
  - `EditDepartmentBody = z.object({ label: z.string().trim().min(1).max(40).optional(), template: z.enum(DEPARTMENT_TEMPLATES).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), order: z.number().int().min(0).optional() })`

- [ ] **Step 1: Write failing tests** in `shared/test/schemas.test.ts`:
  - `CreateDepartmentBody` parses `{ label: 'Growth Lab', template: 'marketing', color: '#c65d7b' }`, defaults `template` to `'default'`, rejects empty label and invalid hex color.
  - `EditDepartmentBody` accepts partial updates and rejects unknown `template`.
  - `HireBody` accepts optional `department`.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/shared exec vitest run test/schemas.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** constants and schemas in `shared/src/constants.ts` and `shared/src/schemas.ts`.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/shared test` and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add department CRUD schemas and floor templates to shared`.

---

### Task 2: SQLite `departments` table, migration, and `Team` CRUD

**Files:**
- Create: `server/migrations/006_departments.sql`
- Modify:
  - `server/src/store/types.ts` (add `DepartmentRow` and `store.departments` CRUD interface)
  - `server/src/store/store.ts` (implement `store.departments`)
  - `server/src/team/team.ts` (update `departments()`, `hire()`, add `createDepartment()`, `editDepartment()`, `removeDepartment()`)
- Test: `server/test/store/store.test.ts`, `server/test/team/team.test.ts`

**Interfaces:**
- Consumes: `CreateDepartmentBody`, `EditDepartmentBody`, `DepartmentTemplate` from `@agent-office/shared`.
- Produces:
  - `DepartmentRow`: `{ slug: string; label: string; color: string; template: string; sortOrder: number; createdAt: string }`
  - `store.departments`: `{ list(): DepartmentRow[]; get(slug: string): DepartmentRow | undefined; insert(d: DepartmentRow): DepartmentRow; update(slug: string, patch: Partial<Omit<DepartmentRow, 'slug' | 'createdAt'>>): DepartmentRow; remove(slug: string): void }`
  - `Team.createDepartment(body: CreateDepartmentBody): Department` (slugifies `label`, guarantees uniqueness with `-2`, `-3` suffix, emits `team.updated`).
  - `Team.editDepartment(slug: string, body: EditDepartmentBody): Department` (updates fields, throws `NotFoundError` if missing, emits `team.updated`).
  - `Team.removeDepartment(slug: string, o?: { force?: boolean; onBeforeFire?: (agentId: number) => void }): void` (throws `NotFoundError` if missing; throws `ConflictError` if active agents exist and `!o?.force`; when `force: true`, calls `onBeforeFire` and fires each agent, deletes department, emits `team.updated`).
  - `Team.hire(body: HireBody)`: uses `body.department ?? card.division` as target division; if that slug is not yet in `store.departments`, auto-inserts it using the roster division's label/color/template (or sensible defaults).
  - `Team.departments()`: returns all rows in `store.departments` (including empty ones with `agentIds: []`), plus any legacy hired-agent divisions not yet in `departments` (backfilled on first read or migration).

- [ ] **Step 1: Write failing tests** in `server/test/store/store.test.ts` and `server/test/team/team.test.ts`:
  - Migration `006_departments.sql` creates `departments` table and backfills existing active agents' divisions.
  - `Team.createDepartment` creates an empty department (`agentIds: []`) and emits `team.updated`; duplicate labels get unique slugs.
  - `Team.hire` with `department: 'growth-lab'` places the agent in `growth-lab` (not the roster card's default division) and assigns deskIndex 0 on that department.
  - `Team.removeDepartment` removes an empty department; throws `ConflictError` on a non-empty department without `force`; with `force: true`, fires agents and deletes the department.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/store/store.test.ts test/team/team.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `006_departments.sql`, `store.departments`, and `Team` methods.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/server exec vitest run test/store/store.test.ts test/team/team.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: persist first-class departments in SQLite with Team CRUD`.

---

### Task 3: Departments REST API routes

**Files:**
- Create: `server/src/api/routes/departments.ts`
- Modify: `server/src/api/server.ts` (register `departmentRoutes`)
- Test: `server/test/api/api.test.ts`

**Interfaces:**
- Consumes: `Team.departments()`, `Team.createDepartment()`, `Team.editDepartment()`, `Team.removeDepartment()`, `TaskScheduler.stopForAgent` (or stop active tasks on force-delete).
- Produces:
  - `GET /api/departments` → `200 Department[]`
  - `POST /api/departments` → `201 Department`
  - `PATCH /api/departments/:slug` → `200 Department` (`404` if missing)
  - `DELETE /api/departments/:slug` (optional `?force=1` or `{ force: true }`) → `204` (`404` if missing, `409` if agents inside and not forced)

- [ ] **Step 1: Write failing API tests** in `server/test/api/api.test.ts`:
  - `POST /api/departments` creates a department visible in `GET /api/departments` and `GET /api/state`.
  - `PATCH /api/departments/:slug` renames and updates template.
  - Hiring with `department` seats the agent in that department; `DELETE` without `force` returns `409`; `DELETE ?force=1` returns `204` and removes the department and fires the agent.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/server exec vitest run test/api/api.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `server/src/api/routes/departments.ts` and register it in `server/src/api/server.ts`.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/server exec vitest run test/api/api.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add /api/departments REST endpoints`.

---

### Task 4: Mandatory Provider Sign-In Onboarding Gate (Web)

**Files:**
- Create: `web/src/panels/OnboardingGate.tsx`
- Modify:
  - `web/src/panels/providers.ts` (add `onboardingState(providers: readonly ProviderStatus[]): 'checking' | 'locked' | 'ready'`)
  - `web/src/App.tsx` (render `OnboardingGate` when `onboardingState` is `'checking'` or `'locked'`)
- Test: `web/test/providers.test.ts`

**Interfaces:**
- Produces:
  - `export function onboardingState(providers: readonly ProviderStatus[]): 'checking' | 'locked' | 'ready'`:
    - `'ready'` if any provider has `p.runnable && p.state === 'signed_in'`.
    - `'checking'` if no runnable provider is signed in yet AND any runnable provider has `p.checkedAt === null`.
    - `'locked'` otherwise.
  - `<OnboardingGate providers={snapshot.settings.providers} />`:
    - When `'checking'`: centered spinner/message `"Checking your provider sign-ins…"`.
    - When `'locked'`: full-screen welcome card listing all three providers (**Claude**, **ChatGPT**, **Gemini**) with their status, **Sign in** buttons (`api.loginProvider(p)`), fallback CLI commands, **Check again**, and clear "Coming soon" explanation on Gemini. Automatically unlocks as soon as any runnable provider reaches `signed_in` (and broadcasts `settings.updated`).

- [ ] **Step 1: Write failing unit tests** in `web/test/providers.test.ts`:
  - `onboardingState` returns `'ready'` when Claude or ChatGPT is `signed_in` (even if the other is `signed_out` or `checking`).
  - `onboardingState` returns `'checking'` when no runnable provider is signed in and at least one runnable provider has `checkedAt: null`.
  - `onboardingState` returns `'locked'` when all runnable providers have been checked and none is `signed_in` (even if Gemini is `signed_in` with `runnable: false`).
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web exec vitest run test/providers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `onboardingState` in `web/src/panels/providers.ts`, create `web/src/panels/OnboardingGate.tsx`, and wire it in `web/src/App.tsx`.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/web test` and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: require at least one signed-in provider via OnboardingGate`.

---

### Task 5: Custom Departments UI, Empty Floors & Template Routing (Web)

**Files:**
- Create: `web/src/panels/DepartmentsScreen.tsx`
- Modify:
  - `web/src/api.ts` (add `createDepartment`, `editDepartment`, `removeDepartment`)
  - `web/src/state/reduce.ts` (add `'departments'` to `Screen`)
  - `web/src/panels/TopBar.tsx` (add **Departments** button `data-testid="open-departments"`)
  - `web/src/panels/HiringScreen.tsx` (add target department selector so users can hire into any existing department or auto-create the agent's roster division)
  - `web/src/office/layout.ts` (`layoutBuilding`: render empty departments as 1 floor with 12 unoccupied desks, pass `dept.template ?? dept.division` to `planFor`)
  - `web/src/office/theme.ts` (`themeFor`: check `floor.template ?? floor.division` first)
  - `web/src/App.tsx` (render `DepartmentsScreen` when `screen === 'departments'`)
- Test: `web/test/layout-building.test.ts`, `web/test/theme.test.ts` (or existing theme test)

**Interfaces:**
- Consumes: `CreateDepartmentBody`, `DEPARTMENT_TEMPLATES`, `DEPARTMENT_TEMPLATE_LABELS`, `/api/departments` endpoints.
- Produces:
  - `FloorMap` carries `template?: string` from `Department`.
  - `layoutBuilding` builds 1 floor for a department with `agentIds: []` (0 occupied desks, 12 unoccupied stations) and uses `planFor(dept.template ?? dept.division)`.
  - `DepartmentsScreen`: lists all departments with agent count, floor style badge, **+ Add Department** form (Label, Floor style dropdown of `DEPARTMENT_TEMPLATES`, Color picker), and **Remove** button (prompts confirmation when `agentIds.length > 0`, calls `removeDepartment(slug, true)`).

- [ ] **Step 1: Write failing tests** in `web/test/layout-building.test.ts`:
  - A department with `agentIds: []` produces 1 department floor with 12 unoccupied stations and 0 desks.
  - A custom-named department (`division: 'growth-lab'`, `template: 'engineering'`) uses `planFor('engineering')` and `themeFor` resolves to the `engineering` theme.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web exec vitest run test/layout-building.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `layout.ts`, `theme.ts`, `api.ts`, `reduce.ts`, `DepartmentsScreen.tsx`, `TopBar.tsx`, `HiringScreen.tsx`, and `App.tsx`.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/web test` and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add Departments manager UI, empty floors, and department template routing`.

---

### Task 6: Verification, E2E tests, and PR

**Files:**
- Create: `web/e2e/onboarding-departments.spec.ts`

- [ ] **Step 1:** Write Playwright e2e tests in `web/e2e/onboarding-departments.spec.ts`:
  - Signed-out state (`setFakeAuth` + `setFakeChatgpt('signed_out')`) shows `onboarding-gate` and hides the office; signing in unlocks the office.
  - Creating a custom department via `open-departments` adds a floor to the building; hiring an agent into it succeeds; removing the department removes the floor.
- [ ] **Step 2:** Run `pnpm typecheck`, `pnpm test`, and the full Playwright suite (`playwright.chrome.config.ts`, holding `.superpowers/e2e.lock`). Expected: all pass.
- [ ] **Step 3:** Commit `test: e2e coverage for onboarding gate and custom departments`.
- [ ] **Step 4:** Push branch and open PR into `develop` (or present for review before merging).
