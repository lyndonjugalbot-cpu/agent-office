import type { ServerEvent, StateSnapshot, TaskEvent } from '@agent-office/shared';
import { create } from 'zustand';
import { initialState, mergeEvents, reduce, type OfficeState, type Screen } from './reduce';

interface OfficeActions {
  setSnapshot(snapshot: StateSnapshot): void;
  applyEvent(e: ServerEvent): void;
  setConnected(connected: boolean): void;
  /** Merges a fetched page of a task's events (deduplicated by seq). */
  addEvents(taskId: number, events: TaskEvent[]): void;
  selectAgent(id: number | null): void;
  selectProject(id: number | null): void;
  focusDivision(division: string | null): void;
  setScreen(screen: Screen): void;
}

export const useOffice = create<OfficeState & OfficeActions>((set) => ({
  ...initialState,
  setSnapshot: (snapshot) => set({ snapshot }),
  applyEvent: (e) => set((s) => reduce(s, e)),
  setConnected: (connected) => set({ connected }),
  addEvents: (taskId, events) => set((s) => ({ events: { ...s.events, [taskId]: mergeEvents(s.events[taskId], events) } })),
  selectAgent: (selectedAgentId) => set({ selectedAgentId }),
  selectProject: (selectedProjectId) => set({ selectedProjectId }),
  focusDivision: (focusedDivision) => set({ focusedDivision }),
  setScreen: (screen) => set({ screen }),
}));
