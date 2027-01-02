/**
 * Reusable server boot & shutdown lifecycle shared by the CLI entry (`main.ts`) and the Electron desktop shell.
 */
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { PORT } from '@agent-office/shared';
import { buildServer } from './api/server.js';
import { createApp, syncRoster, type AppDeps } from './app.js';
import { AutomationClock } from './automations/clock.js';
import { appPaths, ensureAppDirs } from './config/paths.js';
import type { SpikeFindings } from './gate/findings.js';
import { acquireLock, alreadyRunningMessage } from './lock.js';
import type { AgentEngine } from './runner/engine.js';
import { shutdown } from './shutdown.js';

export interface StartServerOptions {
  port?: number;
  dev?: boolean;
  webDist?: string;
  home?: string;
  bundledRosterDir?: string;
  syncRosterOnStart?: boolean;
  /** Required on every API request when set. Kept in memory only: never log it, save it or put it in the environment. */
  accessKey?: string;
  /**
   * Starts automations on time and resumes their interrupted runs. Off by default: it starts agents by itself, and a
   * development server shares the owner's data folder. An object sets shorter times, for tests.
   */
  automationClock?: boolean | { tickMs: number; pauseMs: number; pullsMs?: number };
  /** The gh the app ships. Without it, the one on PATH. */
  ghBin?: string;
  /** Test-only engine override (fake mode). */
  engine?: AgentEngine;
  /** Test-only: other recorded facts about the agent engine than the built-in ones. */
  findings?: SpikeFindings;
}

export interface RunningOfficeServer {
  url: string;
  port: number;
  deps: AppDeps;
  close(): Promise<void>;
}

/**
 * Starts the local Fastify server on 127.0.0.1, acquires the data-folder lockfile, recovers interrupted tasks,
 * kicks off background roster sync and provider checks, and returns a clean `close()` handle.
 */
export async function startOfficeServer(o: StartServerOptions = {}): Promise<RunningOfficeServer> {
  const dev = o.dev ?? false;
  const requestedPort = o.port ?? PORT;
  const paths = appPaths(o.home);
  ensureAppDirs(paths);

  const lockFile = join(paths.root, 'server.lock');
  const lock = acquireLock(lockFile);
  if (!lock.ok) {
    throw new Error(alreadyRunningMessage(lock.pid, lockFile));
  }

  let closed = false;
  const onExit = (): void => lock.release();
  process.on('exit', onExit);

  try {
    const deps = createApp({
      ...(o.home !== undefined ? { home: o.home } : {}),
      ...(o.bundledRosterDir !== undefined ? { bundledRosterDir: o.bundledRosterDir } : {}),
      ...(o.engine !== undefined ? { engine: o.engine } : {}),
      ...(o.findings !== undefined ? { findings: o.findings } : {}),
      ...(o.ghBin !== undefined ? { ghBin: o.ghBin } : {}),
      schedulesRun: Boolean(o.automationClock),
    });
    deps.copies.wipe(); // what a crash left; only with the lock held, as another copy of the app may be using them
    deps.scheduler.recoverOnStartup();
    deps.jobs.recover(); // after interrupted tasks are marked (CEO spec §6.5)
    if (o.syncRosterOnStart !== false) {
      void syncRoster(deps, 'ensure').catch((err: unknown) => console.error('Roster sync failed:', err));
    }

    const app = await buildServer(deps, {
      port: requestedPort,
      dev,
      ...(o.webDist !== undefined ? { webDist: o.webDist } : {}),
      ...(o.accessKey !== undefined ? { accessKey: o.accessKey } : {}),
    });
    await app.listen({ host: '127.0.0.1', port: requestedPort });
    const actualPort = (app.server.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${actualPort}`;

    const clock = o.automationClock
      ? new AutomationClock({
          automations: deps.automations, store: deps.store, scheduler: deps.scheduler, events: deps.events, reviews: deps.reviews,
          ...(o.automationClock === true ? {} : o.automationClock),
        })
      : null;
    clock?.start();
    deps.claude.start();
    deps.providerStatuses.start();

    const close = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      process.off('exit', onExit);
      clock?.stop(); // first: nothing new may start while the rest closes
      deps.automations.dispose(); // a folder still being listed then touches nothing
      deps.reviews.dispose(); // nor does an answer from GitHub still on its way
      deps.claude.stop();
      deps.providerStatuses.stop();
      deps.githubAccount.stop();
      await shutdown(deps, () => app.close(), { release: lock.release });
    };

    return { url, port: actualPort, deps, close };
  } catch (err) {
    process.off('exit', onExit);
    lock.release();
    throw err;
  }
}
