import type { Department, HiredAgent } from '@agent-office/shared';
import { layoutBuilding } from '../office/layout';

/** The floor `floorId` as the building lays it out (the lobby, a department, or an overflow floor), if it stands. */
const floorFor = (floorId: string, departments: Department[], team: HiredAgent[]) =>
  layoutBuilding(departments, team).find((f) => f.id === floorId);

/** The hired agents who sit on floor `floorId`, in desk order (including lobby staff). Empty when unstaffed or gone. */
export function teamOnFloor(floorId: string, departments: Department[], team: HiredAgent[]): HiredAgent[] {
  const byId = new Map(team.map((a) => [a.id, a]));
  return (floorFor(floorId, departments, team)?.desks ?? []).flatMap((d) => byId.get(d.agentId) ?? []);
}

/** The floor's name as its tag shows it ("Design", "Design 2"), or null when it is gone. */
export function floorLabel(floorId: string, departments: Department[], team: HiredAgent[]): string | null {
  return floorFor(floorId, departments, team)?.label ?? null;
}
