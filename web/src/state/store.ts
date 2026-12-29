import type { ServerEvent, StateSnapshot, TaskEvent } from '@agent-office/shared';
import { create } from 'zustand';
import { initialState, mergeEvents, reduce, type OfficeState, type Screen } from './reduce';
import { loadSeen, saveSeen, type SeenAlerts } from './seen';

export type Turn = 0 | 1 | 2 | 3;
/** Looking at the whole building, or inside one floor at a quarter-turn rotation. */
export type Place = { kind: 'building' } | { kind: 'floor'; floorId: string; turn: Turn };

interface OfficeActions {
  setSnapshot(snapshot: StateSnapshot): void;
  applyEvent(e: ServerEvent): void;
  setConnected(connected: boolean): void;
  /** True when the first state could not be loaded (server unreachable); cleared by the next snapshot. */
  setLoadFailed(failed: boolean): void;
  /** Merges a fetched page of a task's events (deduplicated by seq). */
  addEvents(taskId: number, events: TaskEvent[]): void;
  selectAgent(id: number | null): void;
  selectProject(id: number | null): void;
  /** Overview: back to the building view, and the camera glides back to the building framing. */
  resetCamera(): void;
  setScreen(screen: Screen): void;
  /** From the building: turn 0; from another floor: keeps the turn. */
  enterFloor(floorId: string): void;
  leaveFloor(): void;
  /** No-op in the building. */
  setTurn(turn: Turn): void;
  /** Selects the agent, shows the office and bumps `agentShown` so the view goes to their floor. */
  showAgent(id: number): void;
  /** The owner opened this task that failed, was interrupted or reached its step limit: its red marker goes until it ends that way again. */
  markAlertSeen(taskId: number, finishedAt: string | null): void;
  /** A form on screen gained (1) or lost (-1) changes not saved yet (CEO spec §9.4): leaving it asks first. */
  formUnsaved(delta: 1 | -1): void;
  /** Runs `go` now, or, with a form's changes unsaved, keeps it as `pendingLeave` until the owner decides. */
  guard(go: () => void): void;
  keepEditing(): void;
  discardAndLeave(): void;
}

interface ClientState {
  loadFailed: boolean;
  /** Kept in localStorage (when the browser allows it) so markers stay cleared across reloads. */
  seenAlerts: SeenAlerts;
  /** Bumped by resetCamera; the camera reframes on every change, even when it is already in the building view. */
  cameraReset: number;
  place: Place;
  /** Bumped by showAgent, even for the same agent twice. */
  agentShown: { id: number; n: number } | null;
  /** The 3D office can't be drawn (no WebGL, or the scene failed): the Team list then lists everyone. */
  officeUnavailable: boolean;
  setOfficeUnavailable(unavailable: boolean): void;
  /** How many forms on screen have changes not saved yet. */
  unsavedForms: number;
  /** Where the owner asked to go while a form had unsaved changes. */
  pendingLeave: (() => void) | null;
}

export const useOffice = create<OfficeState & OfficeActions & ClientState>((set, get) => ({
  ...initialState,
  loadFailed: false,
  seenAlerts: loadSeen(),
  cameraReset: 0,
  place: { kind: 'building' },
  agentShown: null,
  officeUnavailable: false,
  unsavedForms: 0,
  pendingLeave: null,
  setSnapshot: (snapshot) => set({ snapshot, loadFailed: false }),
  setLoadFailed: (loadFailed) => set({ loadFailed }),
  applyEvent: (e) => set((s) => reduce(s, e)),
  setConnected: (connected) => set({ connected }),
  addEvents: (taskId, events) => set((s) => ({ events: { ...s.events, [taskId]: mergeEvents(s.events[taskId], events) } })),
  selectAgent: (selectedAgentId) => set({ selectedAgentId }),
  selectProject: (selectedProjectId) => set({ selectedProjectId }),
  resetCamera: () => set((s) => ({ place: { kind: 'building' }, cameraReset: s.cameraReset + 1 })),
  setScreen: (screen) => get().guard(() => set({ screen })),
  setOfficeUnavailable: (officeUnavailable) => set({ officeUnavailable }),
  enterFloor: (floorId) => set((s) => ({ place: { kind: 'floor', floorId, turn: s.place.kind === 'floor' ? s.place.turn : 0 } })),
  leaveFloor: () => set({ place: { kind: 'building' } }),
  setTurn: (turn) => set((s) => (s.place.kind === 'floor' ? { place: { ...s.place, turn } } : s)),
  showAgent: (id) => get().guard(() => set((s) => ({ selectedAgentId: id, screen: 'office', agentShown: { id, n: (s.agentShown?.n ?? 0) + 1 } }))),
  markAlertSeen: (taskId, finishedAt) =>
    set((s) => {
      const key = finishedAt ?? '';
      if (s.seenAlerts[taskId] === key) return s;
      const seenAlerts = { ...s.seenAlerts, [taskId]: key };
      saveSeen(seenAlerts);
      return { seenAlerts };
    }),
  formUnsaved: (delta) => set((s) => {
    const unsavedForms = Math.max(0, s.unsavedForms + delta);
    return unsavedForms > 0 ? { unsavedForms } : { unsavedForms, pendingLeave: null };
  }),
  guard: (go) => (get().unsavedForms > 0 ? set({ pendingLeave: go }) : go()),
  keepEditing: () => set({ pendingLeave: null }),
  // The forms go away as the owner leaves, and take their counts with them.
  discardAndLeave: () => {
    const go = get().pendingLeave;
    set({ pendingLeave: null });
    go?.();
  },
}));
