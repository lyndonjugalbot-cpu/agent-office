# Lobby Staff — Design Spec

## 1. Intent

Let the owner hire up to 3 agents directly into the **Lobby** (ground floor `G`) so the reception counter, hiring desk, and project-board table can be staffed by real working agents — not just empty props.

## 2. Requirements

1. **Three lobby seats** (`LOBBY_MAX_AGENTS = 3`), mapped to fixed `deskIndex` values `0..2`:
   - `0` — **Reception counter:** behind the reception desk (`chair: { x: 11, y: 1 }`, `seat: { x: 11.5, y: 1.9 }`, `facing: 'down'`). An `office-chair` is placed at `area(11.2, 1.55, 0.6, 0.6)` facing `'up'` (so the chair model's front faces `'down'` toward the counter), and the nearby north plant shifts from `(8.4, 1.6)` to `(7.5, 1.6)` so `(8, 1)` stays open and `(11, 1)` is reachable from the lift.
   - `1` — **Hiring desk:** behind the hiring desk (`chair: { x: 4, y: 2 }`, `seat: { x: 4.45, y: 2.7 }`, `facing: 'down'`), reusing the existing `office-chair` (`blocks: 'chair'`, facing `'up'` toward the desk).
   - `2` — **Table by the project board:** at the middle stool of the standing table (`chair: { x: 19, y: 4 }`, `seat: { x: 19.4, y: 4.8 }`, `facing: 'up'`).
2. **Hiring option ("Works in the lobby"):**
   - The hiring form adds a `"Works in the lobby"` checkbox (`data-testid="hire-lobby"`) showing current seat usage (`n/3 seats`).
   - Checking it hires the agent with `department: 'lobby'` and disables the department selector.
   - When 3 active agents already work in the lobby, the checkbox is disabled and the server enforces `ConflictError` (HTTP 409).
   - Firing a lobby agent frees their seat (`deskIndex`) immediately; remaining lobby agents keep their existing seats.
3. **Lobby team panel & floor integration:**
   - The lobby's `FloorMap.desks` contains the seated lobby agents (0–3). `FloorMap.stations` remains empty so no duplicate desks, chairs, or monitor screens are drawn over the bespoke lobby furniture.
   - `teamOnFloor('lobby', departments, team)` returns active lobby agents in seat order, so `TeamList` displays **"Lobby team"** whenever at least one agent works in the lobby (and stays hidden when empty).
   - Lobby agents receive tasks, approvals, replies, name tags, bubbles, and status icons identically to department agents. Clicking a lobby agent or opening them from the team list selects them (`showAgent` flies to floor 0).
   - In the building view, the lobby stays warm-lit (`'working'`) when empty or idle, and escalates to `'waiting'` (amber) or `'alert'` (red) if a lobby agent needs approval or attention.
   - `'lobby'` is never listed as a removable/editable department in `Team.departments()` or `DepartmentsScreen`, and `TaskScheduler.departmentLabel('lobby')` resolves to `'Lobby'`.

## 3. Approaches Considered

- **Approach A (Selected): Reuse `hired_agents.division = 'lobby'` with fixed `LOBBY_SEATS` on `lobbyFloor()`.**
  - Zero DB migration needed (`'lobby'` is already reserved in `Team.createDepartment`).
  - `Team.hire` validates `department === 'lobby'` against `LOBBY_MAX_AGENTS = 3`.
  - `Team.departments()` excludes `'lobby'` so no extra tower storey or removable department row is created.
  - `lobbyFloor()` maps lobby agents directly to `LOBBY_SEATS` in `FloorMap.desks`, keeping `stations = []` so bespoke lobby props are preserved without duplicate desk geometry.
- **Approach B (Rejected): Add a `location` column on `hired_agents` via migration `007`.**
  - Adds unnecessary schema/API surface when `division` already holds the agent's floor assignment and `'lobby'` is already a reserved slug.
- **Approach C (Rejected): Put 3 `StationPlan` entries into `LOBBY_PLAN.stations`.**
  - `floorParts()` draws a generic desk, chair, and monitor screen for every station, colliding visually with the custom reception counter, hiring desk, and standing table.

## 4. Non-Goals

- Moving existing hired agents between departments and the lobby after hiring.
- Adding wander spots to the lobby (lobby staff stay at their posts).
- Allowing more than 3 lobby agents or lobby overflow floors.
