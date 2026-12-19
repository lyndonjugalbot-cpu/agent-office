import { beforeEach, describe, expect, it } from 'vitest';
import { useOffice } from '../src/state/store';

const initial = useOffice.getState();
beforeEach(() => useOffice.setState(initial, true));

describe('place', () => {
  it('starts in the building', () => {
    expect(useOffice.getState().place).toEqual({ kind: 'building' });
  });
  it('enters at turn 0 and keeps the turn between floors', () => {
    useOffice.getState().enterFloor('engineering');
    expect(useOffice.getState().place).toEqual({ kind: 'floor', floorId: 'engineering', turn: 0 });
    useOffice.getState().setTurn(2);
    useOffice.getState().enterFloor('design');
    expect(useOffice.getState().place).toEqual({ kind: 'floor', floorId: 'design', turn: 2 });
  });
  it('setTurn does nothing in the building', () => {
    useOffice.getState().setTurn(1);
    expect(useOffice.getState().place).toEqual({ kind: 'building' });
  });
  it('leaves and resets to the building', () => {
    useOffice.getState().enterFloor('engineering');
    useOffice.getState().leaveFloor();
    expect(useOffice.getState().place).toEqual({ kind: 'building' });
    useOffice.getState().enterFloor('engineering');
    useOffice.getState().resetCamera();
    expect(useOffice.getState().place).toEqual({ kind: 'building' });
  });
  it('showAgent selects, shows the office and bumps agentShown', () => {
    useOffice.getState().setScreen('settings');
    useOffice.getState().showAgent(7);
    let s = useOffice.getState();
    expect(s.selectedAgentId).toBe(7);
    expect(s.screen).toBe('office');
    expect(s.agentShown).toEqual({ id: 7, n: 1 });
    useOffice.getState().showAgent(7);
    s = useOffice.getState();
    expect(s.agentShown).toEqual({ id: 7, n: 2 });
  });
});
