import { beforeEach, describe, expect, it } from 'vitest';
import { useOffice } from '../src/state/store';

const initial = useOffice.getState();
beforeEach(() => useOffice.setState(initial, true));
const s = useOffice.getState;

describe('leaving a form with unsaved changes', () => {
  it('waits for the owner before switching screens or showing an agent', () => {
    s().setScreen('automations');
    s().formUnsaved(1);
    s().setScreen('projects');
    expect(s().screen).toBe('automations');
    expect(s().pendingLeave).not.toBeNull();
    s().keepEditing();
    expect(s().pendingLeave).toBeNull();
    expect(s().screen).toBe('automations');
    s().showAgent(5);
    expect(s().screen).toBe('automations');
    expect(s().selectedAgentId).not.toBe(5);
    s().discardAndLeave();
    expect(s()).toMatchObject({ screen: 'office', selectedAgentId: 5, pendingLeave: null });
  });

  it('holds a step inside the screen too, while any of two forms has changes', () => {
    s().formUnsaved(1);
    s().formUnsaved(1);
    s().formUnsaved(-1);
    let went = false;
    s().guard(() => { went = true; });
    expect(went).toBe(false);
    s().discardAndLeave();
    expect(went).toBe(true);
  });

  it('goes at once with nothing unsaved', () => {
    s().setScreen('automations');
    s().setScreen('projects');
    expect(s().screen).toBe('projects');
    expect(s().pendingLeave).toBeNull();
  });
});
