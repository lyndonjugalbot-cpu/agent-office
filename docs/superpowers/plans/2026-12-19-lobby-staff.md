# Lobby Staff — Implementation Plan

Spec: [2026-12-19-lobby-staff-design.md](../specs/2026-12-19-lobby-staff-design.md)

## Tasks

1. **Shared constants (`shared/src/constants.ts`)**
   - Export `LOBBY_DIVISION = 'lobby'` and `LOBBY_MAX_AGENTS = 3`.

2. **Server team & scheduler (`server/src/team/team.ts`, `server/src/tasks/scheduler.ts`)**
   - TDD in `server/test/team/team.test.ts` and `server/test/api/api.test.ts`:
     - Allow `hire({ department: 'lobby', ... })` up to 3 active lobby agents (`deskIndex` 0, 1, 2).
     - Reject a 4th lobby hire with `ConflictError` (409).
     - Firing a lobby agent frees their seat index so a new hire reuses it.
     - Exclude `'lobby'` from `departments()`, and reject `editDepartment('lobby')` / `removeDepartment('lobby')` with `NotFoundError`.
     - `TaskScheduler.departmentLabel('lobby')` returns `'Lobby'`.

3. **Lobby floor plan & layout (`web/src/office/floorPlan.ts`, `web/src/office/layout.ts`, `web/src/office/OfficeMap.tsx`)**
   - TDD in `web/test/floor-plan.test.ts`, `web/test/layout-building.test.ts`, `web/test/team-on-floor.test.ts`:
     - Update `LOBBY_PLAN`: add reception `office-chair` (`blocks: 'chair'`), shift reception-side plant to `(7.5, 1.6)` so `(11, 1)` is reachable from the lift, and mark hiring-desk `office-chair` as `blocks: 'chair'` facing `'up'`.
     - Define `LOBBY_SEATS` (3 seats: reception counter, hiring desk, table by project board) in `layout.ts` and wire `lobbyFloor(lobbyAgents)` in `layoutBuilding`.
     - Keep `lobby.stations = []` and mark all 3 lobby seat tiles as `'chair'` and reachable from the lift.
     - Escalate lobby building window state to `'waiting'` / `'alert'` when lobby staff need attention, staying `'working'` otherwise.

4. **Hiring UI & Team panel (`web/src/panels/HiringScreen.tsx`, `web/src/panels/TeamList.tsx`)**
   - Add `"Works in the lobby"` checkbox (`data-testid="hire-lobby"`) with seat count (`n/3`), disabling department dropdown when checked and disabling the checkbox when full (`3/3`).
   - Update `TeamList.tsx` doc comment; `teamOnFloor` and `floorLabel` already render `"Lobby team"` automatically once `lobby.desks` is populated.

5. **Browser E2E (`web/e2e/`)**
   - Add an E2E test verifying hiring into the lobby via `"Works in the lobby"`, seeing the agent in `"Lobby team"` and on the lobby floor, hitting the 3-agent cap, and running a task on a lobby agent.

6. **Verification & PR**
   - Run `pnpm typecheck`, full unit test suites (`shared`, `server`, `web`, `desktop`), and Chrome Playwright E2E suite.
   - Commit, push, open PR into `develop`, and merge.
