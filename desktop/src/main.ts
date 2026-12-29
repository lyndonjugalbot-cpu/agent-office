import { app, BrowserWindow, dialog, session, shell } from 'electron';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startOfficeServer, type RunningOfficeServer } from '../../server/src/boot.js';
import { giveKeyToWindow, newAccessKey } from './access-key.js';
import { isExternalHttpUrl, isLocalAppUrl } from './navigation.js';

const HERE = dirname(fileURLToPath(import.meta.url));

function resolveWebDist(): string {
  // Packaged app: extraResources/web; dev run from repo: ../web/dist.
  const packaged = join(process.resourcesPath, 'web');
  if (app.isPackaged && existsSync(packaged)) return packaged;
  return join(HERE, '..', '..', 'web', 'dist');
}

function resolveBundledRoster(): string | undefined {
  const packaged = join(process.resourcesPath, 'roster');
  if (app.isPackaged && existsSync(join(packaged, 'divisions.json'))) return packaged;
  const local = join(HERE, '..', 'resources', 'roster');
  return existsSync(join(local, 'divisions.json')) ? local : undefined;
}

let server: RunningOfficeServer | null = null;
let mainWindow: BrowserWindow | null = null;
let quitting = false;

function createWindow(appUrl: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: 'Agent Office',
    backgroundColor: '#0f101a',
    show: false,
    webPreferences: {
      preload: join(HERE, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  // External links (OAuth pages, docs, etc.) always open in the user's system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalHttpUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isLocalAppUrl(url, appUrl)) {
      event.preventDefault();
      if (isExternalHttpUrl(url)) void shell.openExternal(url);
    }
  });

  void win.loadURL(appUrl);
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const webDist = resolveWebDist();
      const bundledRosterDir = resolveBundledRoster();
      const accessKey = newAccessKey();
      server = await startOfficeServer({
        port: 0,
        dev: false,
        webDist,
        accessKey,
        automationClock: true,
        ...(bundledRosterDir ? { bundledRosterDir } : {}),
      });
      // Before the first page load, so the window's first request already carries the key.
      giveKeyToWindow(session.defaultSession, server.url, accessKey);
      mainWindow = createWindow(server.url);
    } catch (err) {
      dialog.showErrorBox('Agent Office failed to start', err instanceof Error ? err.message : String(err));
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && server) {
      mainWindow = createWindow(server.url);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', (event) => {
    if (!server || quitting) return;
    event.preventDefault();
    quitting = true;
    void server.close().finally(() => {
      server = null;
      app.quit();
    });
  });

  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      app.quit();
    });
  }
}
