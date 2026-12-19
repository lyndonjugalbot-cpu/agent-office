import { describe, expect, it } from 'vitest';
import type { Department, HiredAgent } from '@agent-office/shared';
import { teamOnFloor } from '../src/panels/teamOnFloor';

const agent = (id: number, division: string, firedAt: string | null = null): HiredAgent => ({
  id, rosterSlug: `${division}-${id}`, division, nickname: `Agent ${id}`, emoji: '🙂', color: 'green',
  provider: 'claude', model: 'claude-opus-5-5', personaHash: 'x', extraInstructions: '', deskIndex: 0,
  hiredAt: '2026-12-14T00:00:00.000Z', firedAt, personaUpdateAvailable: false,
});
const dept = (division: string, order: number, agentIds: number[]): Department =>
  ({ division, label: division, color: '#123456', order, agentIds });

describe('teamOnFloor', () => {
  const team = [agent(1, 'design'), agent(2, 'design'), agent(3, 'support'), agent(4, 'design', '2026-12-14T01:00:00.000Z')];
  const departments = [dept('design', 1, [1, 2, 4]), dept('support', 2, [3])];

  it('lists only the agents working on that floor, leaving out fired ones', () => {
    expect(teamOnFloor('design', departments, team).map((a) => a.id)).toEqual([1, 2]);
    expect(teamOnFloor('support', departments, team).map((a) => a.id)).toEqual([3]);
  });
  it('lists no one for the lobby or a floor that is gone', () => {
    expect(teamOnFloor('lobby', departments, team)).toEqual([]);
    expect(teamOnFloor('marketing', departments, team)).toEqual([]);
  });
  it('lists active lobby staff in seat order for the lobby', () => {
    const lobbyTeam = [
      ...team,
      { ...agent(20, 'lobby'), deskIndex: 2 },
      { ...agent(21, 'lobby'), deskIndex: 0 },
      { ...agent(22, 'lobby', '2026-12-14T01:00:00Z'), deskIndex: 1 },
    ];
    expect(teamOnFloor('lobby', departments, lobbyTeam).map((a) => a.id)).toEqual([21, 20]);
  });
  it('splits a big department across its overflow floors', () => {
    const big = Array.from({ length: 14 }, (_, i) => agent(i + 10, 'engineering'));
    const d = [dept('engineering', 0, big.map((a) => a.id))];
    expect(teamOnFloor('engineering', d, big)).toHaveLength(12);
    expect(teamOnFloor('engineering:2', d, big).map((a) => a.id)).toEqual([22, 23]);
  });
});
