import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT } from '@agent-office/shared';
import { buildServer } from './api/server.js';
import { createApp, syncRoster } from './app.js';
import { appPaths, ensureAppDirs } from './config/paths.js';

const SHUTDOWN_GRACE_MS = 3000;
const WEB_DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');

async function main(): Promise<void> {
  const dev = process.env.NODE_ENV !== 'production';

  // 1. App folders (owner-only) before anything opens the database.
  ensureAppDirs(appPaths());
  // 2. Every service, wired.
  const deps = createApp();
  // 3. Tasks left working by a previous run become interrupted; their approvals are cancelled.
  deps.scheduler.recoverOnStartup();
  // 4. Clone the roster in the background; clients hear `roster.updated` when it is done.
  void syncRoster(deps, 'ensure').catch((err: unknown) => console.error('Roster sync failed:', err));
  // 5. Listen on loopback only.
  const app = await buildServer(deps, { port: PORT, dev, ...(dev ? {} : { webDist: WEB_DIST }) });
  await app.listen({ host: '127.0.0.1', port: PORT });
  console.log(`Agent Office is running at http://localhost:${PORT}`);

  // 6. Shutdown: cancel pending approvals, stop the running agents, then close (after a short grace at most).
  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received, shutting down…`);
    try {
      deps.approvals.cancelAllPending();
      deps.scheduler.stopAll();
      const deadline = Date.now() + SHUTDOWN_GRACE_MS;
      while (deps.scheduler.activeCount() > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      await Promise.race([app.close(), new Promise((r) => setTimeout(r, SHUTDOWN_GRACE_MS))]);
      deps.store.close();
    } catch (err) {
      console.error('Shutdown failed:', err);
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  console.error('Agent Office failed to start:', err);
  process.exit(1);
});
