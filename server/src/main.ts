import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT } from '@agent-office/shared';
import { devMode } from './api/guards.js';
import { startOfficeServer } from './boot.js';

const WEB_DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');

async function main(): Promise<void> {
  const dev = devMode();
  const srv = await startOfficeServer({
    port: PORT,
    dev,
    // This server has no access key and shares the desktop app's data, so scheduled work starts only when asked for.
    automationClock: process.env.AGENT_OFFICE_AUTOMATIONS === '1',
    ...(dev ? {} : { webDist: WEB_DIST }),
  });
  console.log(`Agent Office is running at http://localhost:${srv.port}`);

  let closing = false;
  const onSignal = (signal: string): void => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received, shutting down…`);
    void srv.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', () => onSignal('SIGINT'));
  process.on('SIGTERM', () => onSignal('SIGTERM'));
}

main().catch((err: unknown) => {
  console.error('Agent Office failed to start:', err);
  process.exit(1);
});
