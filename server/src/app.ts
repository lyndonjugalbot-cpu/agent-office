import { homedir } from 'node:os';
import type { RosterStatus } from '@agent-office/shared';
import { Approvals } from './approvals/approvals.js';
import { appPaths, blockedRoots, ensureAppDirs, type AppPaths } from './config/paths.js';
import { createSettings, type SettingsService } from './config/settings.js';
import { EventBus } from './events/bus.js';
import { SPIKE_FINDINGS } from './gate/findings.js';
import { execGit } from './git.js';
import { Projects } from './projects/projects.js';
import { Roster } from './roster/roster.js';
import { ClaudeAgentEngine } from './runner/claude-engine.js';
import type { AgentEngine } from './runner/engine.js';
import { FakeEngine } from './runner/fake-engine.js';
import { Runner } from './runner/runner.js';
import { openStore } from './store/store.js';
import type { Store } from './store/types.js';
import { TaskScheduler } from './tasks/scheduler.js';
import { Team } from './team/team.js';

export type { SettingsService } from './config/settings.js';

export const DEFAULT_ROSTER_URL = 'https://github.com/msitarzewski/agency-agents';

export interface AppDeps {
  paths: AppPaths;
  /** The owner's real home folder: the gate's, Projects' and the folder browser's home (R31). */
  home: string;
  store: Store;
  events: EventBus;
  roster: Roster;
  team: Team;
  projects: Projects;
  approvals: Approvals;
  runner: Runner;
  scheduler: TaskScheduler;
  settings: SettingsService;
}

function pickEngine(o: { engine?: AgentEngine }, paths: AppPaths, realHome: string): AgentEngine {
  if (o.engine) return o.engine;
  if (process.env.AGENT_OFFICE_ENGINE === 'fake') {
    const file = process.env.AGENT_OFFICE_FAKE_SCRIPT;
    if (!file) throw new Error('AGENT_OFFICE_ENGINE=fake needs AGENT_OFFICE_FAKE_SCRIPT (a JSON file of fake scripts).');
    return FakeEngine.fromFile(file);
  }
  return new ClaudeAgentEngine({
    findings: SPIKE_FINDINGS,
    claudeConfigDir: paths.claudeConfigDir,
    blockedRoots: blockedRoots(paths, realHome),
  });
}

/**
 * The composition root: builds every server service and wires them together.
 * `home` is the app-data base (its `.agent-office` folder; AGENT_OFFICE_HOME, else the home folder).
 * `realHome` is the owner's real home, used by the gate, Projects and the folder browser (R31).
 */
export function createApp(o: { home?: string; realHome?: string; engine?: AgentEngine } = {}): AppDeps {
  const paths = appPaths(o.home);
  const realHome = o.realHome ?? homedir();
  ensureAppDirs(paths); // before openStore: the store's folder must exist, owner-only
  const store = openStore(paths.db);
  const events = new EventBus();
  const roster = new Roster({ dir: paths.rosterDir, url: process.env.AGENT_OFFICE_ROSTER_URL ?? DEFAULT_ROSTER_URL, git: execGit });
  const team = new Team({ store, roster, events });
  const projects = new Projects({ store, events, git: execGit, blockedRoots: blockedRoots(paths, realHome), home: realHome });

  // Approvals, the runner and settings call back into the scheduler, which needs them first: bind late.
  let scheduler: TaskScheduler | undefined;
  const sched = (): TaskScheduler => {
    if (!scheduler) throw new Error('The task scheduler is not ready yet.');
    return scheduler;
  };
  const approvals = new Approvals({
    store,
    events,
    onPendingChanged: (taskId, n) => sched().onPendingChanged(taskId, n),
    // Bound late too: settings is created below, and is only read when an approval event is written.
    apiKey: () => settings.apiKey(),
  });
  const settings = createSettings({
    store,
    paths,
    events,
    onApiKeySaved: () => sched().apiKeyChanged(),
    onLimitsChanged: () => sched().kick(),
  });
  const runner = new Runner({
    engine: pickEngine(o, paths, realHome),
    store,
    events,
    approvals,
    paths,
    home: realHome,
    findings: SPIKE_FINDINGS,
    apiKey: () => settings.apiKey(),
    onTaskChanged: (taskId) => events.emit({ type: 'task.updated', task: sched().view(taskId) }),
  });
  scheduler = new TaskScheduler({
    store,
    runner,
    approvals,
    events,
    team,
    projects,
    settings: () => ({ concurrency: settings.concurrency(), defaultBudgetUsd: settings.defaultBudgetUsd() }),
    apiKey: () => settings.apiKey(),
    onApiKeyRejected: () => settings.markKeyRejected(),
    // No usable key (none saved, or the saved one was rejected): queued tasks wait until a key is saved.
    paused: !settings.view().apiKeySet,
  });

  return { paths, home: realHome, store, events, roster, team, projects, approvals, runner, scheduler, settings };
}

/** Clones (`ensure`) or pulls (`update`) the roster, then tells clients: the roster and the team's persona flags. */
export async function syncRoster(deps: Pick<AppDeps, 'roster' | 'team' | 'events'>, mode: 'ensure' | 'update'): Promise<RosterStatus> {
  const status = mode === 'ensure' ? await deps.roster.ensureCloned() : await deps.roster.update();
  deps.events.emit({ type: 'roster.updated', roster: status });
  deps.events.emit({ type: 'team.updated', team: deps.team.list(), departments: deps.team.departments() });
  return status;
}
