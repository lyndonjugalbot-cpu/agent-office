import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, session, shell, type IpcMainInvokeEvent } from 'electron';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKGROUND_CHANNELS, type BackgroundView } from '@agent-office/shared';
import { startOfficeServer, type RunningOfficeServer } from '../../server/src/boot.js';
import { giveKeyToWindow, newAccessKey } from './access-key.js';
import {
  BACKGROUND_ARG, closeAction, crashAction, loginOn, loginOptions, loginProblem, needsAttention, parseBackgroundPatch, quitsWithLastWindow,
  shouldStayAwake, startsHidden,
} from './background.js';
import { bundledGh } from './gh.js';
import { isExternalHttpUrl, isLocalAppUrl } from './navigation.js';
import { createTray, type OfficeTray } from './tray.js';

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

const KEEP_RUNNING = 'desktop.keepRunning';
const TRAY_NOTICE_SHOWN = 'desktop.trayNoticeShown';
const STILL_RUNNING = 'Agent Office is still running, so your automations can start. Quit it from this icon.';

let server: RunningOfficeServer | null = null;
let mainWindow: BrowserWindow | null = null;
/** Kept here for as long as the app runs: a tray icon that nothing refers to disappears. */
let tray: OfficeTray | null = null;
let quitting = false;
let closingServer = false;

/** On unless the owner turned it off in Settings. */
const keepRunning = (): boolean => server?.deps.store.settings.get(KEEP_RUNNING) !== '0';

function hideWindow(win: BrowserWindow): void {
  // Hiding a full-screen window on macOS leaves its empty space behind, so it leaves full screen first.
  if (win.isFullScreen()) {
    win.once('leave-full-screen', () => win.hide());
    win.setFullScreen(false);
  } else {
    win.hide();
  }
  const settings = server?.deps.store.settings;
  if (settings && process.platform === 'win32' && settings.get(TRAY_NOTICE_SHOWN) === null) {
    settings.set(TRAY_NOTICE_SHOWN, '1');
    tray?.notice(STILL_RUNNING);
  }
}

/** Opens the window, or brings the one there is to the front. Does nothing until the server is up. */
function showWindow(): void {
  if (!server) return;
  if (!mainWindow) {
    mainWindow = createWindow(server.url);
    return;
  }
  if (mainWindow.webContents.isCrashed()) mainWindow.webContents.reload();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** Keeps the tray icon's dot in step with what waits for the owner. */
function watchAttention({ deps }: RunningOfficeServer): void {
  const update = (): void =>
    tray?.setAttention(needsAttention({ pendingApprovals: deps.approvals.pending().length, automations: deps.automations.list(), jobs: deps.jobs.snapshot() }));
  deps.events.subscribe((e) => {
    if (e.type === 'approval.created' || e.type === 'approval.resolved' || e.type === 'automation.updated' || e.type === 'job.updated') update();
  });
  update();
}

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
  win.on('close', (event) => {
    // While quitting the settings may already be closed, so they aren't read.
    if (closeAction({ keepRunning: !quitting && keepRunning(), quitting }) === 'close') return;
    event.preventDefault();
    hideWindow(win);
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  let lastReloadAt: number | null = null;
  win.webContents.on('render-process-gone', () => {
    if (crashAction({ visible: win.isVisible(), lastReloadAt, now: Date.now() }) === 'wait') return;
    lastReloadAt = Date.now();
    win.webContents.reload();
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

/** Keeps the computer from dozing off while an automation's run or a CEO job's task is going. The screen can still turn off. */
function stayAwakeDuringRuns({ deps }: RunningOfficeServer): void {
  let blocker: number | null = null;
  deps.events.subscribe((e) => {
    if (e.type !== 'task.updated' || (e.task.automationRunId == null && e.task.jobId == null)) return;
    const awake = shouldStayAwake(deps.scheduler.snapshotTasks(), (id) => deps.automations.unattended(id) !== null);
    if (awake && blocker === null) {
      blocker = powerSaveBlocker.start('prevent-app-suspension');
    } else if (!awake && blocker !== null) {
      powerSaveBlocker.stop(blocker);
      blocker = null;
    }
  });
}

/** Answers the Background section in Settings. Only the app's own page is answered. */
function serveBackgroundSettings({ deps, url }: RunningOfficeServer): void {
  /** Starting at login was asked for since the app opened, so the owner hears about it when it didn't take. */
  let wantsLogin = false;
  const view = (): BackgroundView => {
    const login = app.getLoginItemSettings(loginOptions(process.platform, true));
    const openAtLogin = loginOn(process.platform, login);
    return {
      keepRunning: keepRunning(),
      openAtLogin,
      loginProblem: loginProblem({ platform: process.platform, wanted: wantsLogin, openAtLogin, status: login.status }),
    };
  };
  const fromApp = (e: IpcMainInvokeEvent): void => {
    if (!isLocalAppUrl(e.senderFrame?.url ?? '', url)) throw new Error('Not allowed');
  };
  ipcMain.handle(BACKGROUND_CHANNELS.get, (e) => {
    fromApp(e);
    return view();
  });
  ipcMain.handle(BACKGROUND_CHANNELS.set, (e, x: unknown) => {
    fromApp(e);
    const patch = parseBackgroundPatch(x);
    if (!patch) throw new Error('Unknown background setting');
    if (patch.keepRunning !== undefined) deps.store.settings.set(KEEP_RUNNING, patch.keepRunning ? '1' : '0');
    if (patch.openAtLogin !== undefined) {
      wantsLogin = patch.openAtLogin;
      app.setLoginItemSettings(loginOptions(process.platform, patch.openAtLogin));
    }
    return view();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (!argv.includes(BACKGROUND_ARG)) showWindow();
  });

  app.whenReady().then(async () => {
    try {
      const webDist = resolveWebDist();
      const bundledRosterDir = resolveBundledRoster();
      const ghBin = bundledGh({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, platform: process.platform });
      const accessKey = newAccessKey();
      server = await startOfficeServer({
        port: 0,
        dev: false,
        webDist,
        accessKey,
        automationClock: true,
        ...(bundledRosterDir ? { bundledRosterDir } : {}),
        ...(ghBin ? { ghBin } : {}),
      });
      // Before the first page load, so the window's first request already carries the key.
      giveKeyToWindow(session.defaultSession, server.url, accessKey);
      tray = createTray({ iconDir: join(HERE, 'tray'), onOpen: showWindow, onQuit: () => app.quit() });
      watchAttention(server);
      stayAwakeDuringRuns(server);
      serveBackgroundSettings(server);
      const { wasOpenedAtLogin } = app.getLoginItemSettings();
      if (!startsHidden({ platform: process.platform, argv: process.argv, wasOpenedAtLogin })) showWindow();
    } catch (err) {
      dialog.showErrorBox('Agent Office failed to start', err instanceof Error ? err.message : String(err));
      app.quit();
    }
  });

  app.on('activate', showWindow);

  app.on('window-all-closed', () => {
    // While quitting the settings may already be closed, so they aren't read.
    if (quitsWithLastWindow({ platform: process.platform, keepRunning: !quitting && keepRunning(), quitting })) app.quit();
  });

  app.on('before-quit', (event) => {
    quitting = true; // first: from here on, closing the window really closes it
    if (!server || closingServer) return;
    event.preventDefault();
    closingServer = true;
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
