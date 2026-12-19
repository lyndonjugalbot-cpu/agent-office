import { api } from '../api';
import { createOfficeSync } from './office-sync';
import { useOffice } from './store';

/** The app's one state sync: App wires it to the live socket; screens call `officeSync.refetch()` for fresh state. */
export const officeSync = createOfficeSync({
  fetchState: api.state,
  setSnapshot: (s) => useOffice.getState().setSnapshot(s),
  applyEvent: (e) => useOffice.getState().applyEvent(e),
  taskStatus: (id) => useOffice.getState().snapshot?.tasks.find((t) => t.id === id)?.status,
  onError: (err) => {
    console.error('State refetch failed:', err);
    useOffice.getState().setLoadFailed(true);
  },
});
