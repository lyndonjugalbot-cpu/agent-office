import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('agentOfficeDesktop', {
  platform: process.platform,
});
