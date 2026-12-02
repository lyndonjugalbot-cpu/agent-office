import type { ServerEvent, StateSnapshot, TaskEvent } from '@agent-office/shared';
import { create } from 'zustand';
import type { SeenAlerts } from '../office3d/visual';
import { initialState, mergeEvents, reduce, type OfficeState, type Screen } from './reduce';
import { loadSeen, saveSeen } from './seen';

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
  focusDivision(division: string | null): void;
  setScreen(screen: Screen): void;
  /** The owner opened this failed, over-budget or interrupted task: its red marker goes until it ends that way again. */
  markAlertSeen(taskId: number, finishedAt: string | null): void;
}

interface ClientState {
  loadFailed: boolean;
  /** Kept in localStorage (when the browser allows it) so markers stay cleared across reloads. */
  seenAlerts: SeenAlerts;
}

export const useOffice = create<OfficeState & OfficeActions & ClientState>((set) => ({
  ...initialState,
  loadFailed: false,
  seenAlerts: loadSeen(),
  setSnapshot: (snapshot) => set({ snapshot, loadFailed: false }),
  setLoadFailed: (loadFailed) => set({ loadFailed }),
  applyEvent: (e) => set((s) => reduce(s, e)),
  setConnected: (connected) => set({ connected }),
  addEvents: (taskId, events) => set((s) => ({ events: { ...s.events, [taskId]: mergeEvents(s.events[taskId], events) } })),
  selectAgent: (selectedAgentId) => set({ selectedAgentId }),
  selectProject: (selectedProjectId) => set({ selectedProjectId }),
  focusDivision: (focusedDivision) => set({ focusedDivision }),
  setScreen: (screen) => set({ screen }),
  markAlertSeen: (taskId, finishedAt) =>
    set((s) => {
      const key = finishedAt ?? '';
      if (s.seenAlerts[taskId] === key) return s;
      const seenAlerts = { ...s.seenAlerts, [taskId]: key };
      saveSeen(seenAlerts);
      return { seenAlerts };
    }),
}));
