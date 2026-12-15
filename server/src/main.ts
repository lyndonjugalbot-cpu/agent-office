import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT } from '@agent-office/shared';
import { devMode } from './api/guards.js';
import { buildServer } from './api/server.js';
import { createApp, syncRoster } from './app.js';
import { appPaths, ensureAppDirs } from './config/paths.js';
import { acquireLock, alreadyRunningMessage } from './lock.js';
import { shutdown } from './shutdown.js';

const WEB_DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');

async function main(): Promise<void> {
  const dev = devMode();

  // 1. App folders (owner-only) before anything opens the database or the lock.
  const paths = appPaths();
  ensureAppDirs(paths);
  // One server per data folder (R39): a second one must not recover or run the first one's tasks.
  const lockFile = join(paths.root, 'server.lock');
  const lock = acquireLock(lockFile);
  if (!lock.ok) {
    console.error(alreadyRunningMessage(lock.pid, lockFile));
    process.exit(1);
  }
  process.on('exit', lock.release);
  // 2. Every service, wired.
  const deps = createApp();
  // 3. Tasks left working by a previous run become interrupted; their approvals are cancelled. Nothing starts yet.
  deps.scheduler.recoverOnStartup();
  // 4. Clone the roster in the background; clients hear `roster.updated` when it is done.
  void syncRoster(deps, 'ensure').catch((err: unknown) => console.error('Roster sync failed:', err));
  // 5. Listen on loopback only.
  const app = await buildServer(deps, { port: PORT, dev, ...(dev ? {} : { webDist: WEB_DIST }) });
  await app.listen({ host: '127.0.0.1', port: PORT });
  console.log(`Agent Office is running at http://localhost:${PORT}`);
  // 6. Only now look at the Claude sign-in: its first result starts the tasks left queued (recovery starts nothing,
  // so a failed start runs no agent), and while signed out it is re-checked every few minutes.
  deps.claude.start();
  deps.providerStatuses.start();

  // 7. Shutdown: stop the running agents, sweep pending approvals, then close (bounded by a short grace).
  let closing = false;
  const onSignal = (signal: string): void => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received, shutting down…`);
    deps.claude.stop();
    deps.providerStatuses.stop();
    void shutdown(deps, () => app.close(), { release: lock.release }).finally(() => process.exit(0));
  };
  process.on('SIGINT', () => onSignal('SIGINT'));
  process.on('SIGTERM', () => onSignal('SIGTERM'));
}

main().catch((err: unknown) => {
  console.error('Agent Office failed to start:', err);
  process.exit(1);
});
