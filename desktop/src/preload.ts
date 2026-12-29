import { contextBridge, ipcRenderer } from 'electron';
// Straight from its file: the package's index would bundle the whole of zod into this script.
import { BACKGROUND_CHANNELS, type BackgroundBridge } from '../../shared/src/desktop.js';

const background: BackgroundBridge = {
  get: () => ipcRenderer.invoke(BACKGROUND_CHANNELS.get),
  set: (patch) => ipcRenderer.invoke(BACKGROUND_CHANNELS.set, patch),
};

contextBridge.exposeInMainWorld('agentOfficeDesktop', {
  platform: process.platform,
  background,
});
