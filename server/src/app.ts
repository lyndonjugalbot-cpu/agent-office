import { homedir } from 'node:os';
import { join } from 'node:path';
import { PROVIDER_LABELS, type Provider, type RosterStatus } from '@agent-office/shared';
import { Approvals } from './approvals/approvals.js';
import { Automations } from './automations/automations.js';
import { appPaths, blockedRoots, ensureAppDirs, type AppPaths } from './config/paths.js';
import { ClaudeAuth, binaryProbe, fakeProbe, FAKE_AUTH_FILE, type AuthProbe } from './claude/auth-status.js';
import { resolveClaudeBinary } from './claude/binary.js';
import { REMOVED_KEY_LOG, removeStoredApiKey } from './config/config-file.js';
import { PlanUsageStore } from './claude/plan-usage.js';
import { SignInHold } from './claude/sign-in-hold.js';
import { createSettings, type SettingsService } from './config/settings.js';
import { CodexEngine, realCodexClient } from './providers/codex-engine.js';
import { codexMcpList, codexToolsOff } from './providers/codex-offline.js';
import { ProviderAuthRunner, fakeProviderAuthRunner, type ProviderAuth } from './providers/auth.js';
import { ProviderStatuses, fakeProviderProbes, onPath, realProviderProbes, resolveCodexBinary, type ProviderProbes } from './providers/status.js';
import { EventBus } from './events/bus.js';
import { SPIKE_FINDINGS, type SpikeFindings } from './gate/findings.js';
import { keepsCommands } from './gate/offline.js';
import { execGit } from './git.js';
import { GitHubAccount } from './github/account.js';
import type { GitHub } from './github/client.js';
import { FakeGitHub } from './github/fake.js';
import { GhClient } from './github/gh.js';
import { repoOf } from './github/repo.js';
import { Jobs } from './jobs/jobs.js';
import { Projects } from './projects/projects.js';
import { Copies } from './reviews/copy.js';
import { Reviews } from './reviews/reviews.js';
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
  automations: Automations;
  jobs: Jobs;
  reviews: Reviews;
  /** The folders that hold a pull request while an agent reviews it. */
  copies: Copies;
  /** Whether a clock starts automations on time. */
  schedulesRun: boolean;
  /** Whether a run without internet keeps its commands on this computer. */
  offlineCommands: boolean;
  settings: SettingsService;
  plan: PlanUsageStore;
  claude: ClaudeAuth;
  /** ChatGPT's and Gemini's sign-in status, and all three cards for Settings. */
  providerStatuses: ProviderStatuses;
  /** Launches a provider's subscription login or logout CLI from Settings. */
  providerAuth: ProviderAuth;
  /** Holds the queue after a sign-in failure; only the owner's Check again opens a latched one (R13, R22). */
  signInHold: SignInHold;
  github: GitHub;
  githubAccount: GitHubAccount;
}

const isFake = (o: { engine?: AgentEngine }): boolean => o.engine !== undefined || process.env.AGENT_OFFICE_ENGINE === 'fake';

/** Fake auth whenever the engine is fake (P3); otherwise the bundled binary answers. */
function pickProbe(o: { engine?: AgentEngine; authProbe?: AuthProbe }, paths: AppPaths): AuthProbe {
  if (o.authProbe) return o.authProbe;
  if (isFake(o)) {
    return fakeProbe({ envValue: process.env.AGENT_OFFICE_FAKE_AUTH, overrideFile: join(paths.root, FAKE_AUTH_FILE) });
  }
  return binaryProbe(paths.claudeConfigDir, resolveClaudeBinary());
}

function pickEngine(o: { engine?: AgentEngine }, paths: AppPaths, realHome: string, findings: SpikeFindings): AgentEngine {
  if (o.engine) return o.engine;
  if (process.env.AGENT_OFFICE_ENGINE === 'fake') {
    const file = process.env.AGENT_OFFICE_FAKE_SCRIPT;
    if (!file) throw new Error('AGENT_OFFICE_ENGINE=fake needs AGENT_OFFICE_FAKE_SCRIPT (a JSON file of fake scripts).');
    return FakeEngine.fromFile(file);
  }
  return new ClaudeAgentEngine({
    findings,
    claudeConfigDir: paths.claudeConfigDir,
    blockedRoots: blockedRoots(paths, realHome),
  });
}

/** GitHub through gh: the one the app ships, else the computer's own. A JSON file stands in whenever the engine is fake. */
function pickGitHub(o: { engine?: AgentEngine; github?: GitHub; ghBin?: string }, paths: AppPaths): GitHub {
  if (o.github) return o.github;
  if (isFake(o)) return new FakeGitHub(join(paths.root, 'fake-github.json'));
  let found: string | null = null;
  return new GhClient({ bin: () => o.ghBin ?? (found ??= onPath('gh')), cwd: paths.root });
}

/**
 * The composition root: builds every server service and wires them together.
 * `home` is the app-data base (its `.agent-office` folder; AGENT_OFFICE_HOME, else the home folder).
 * `realHome` is the owner's real home, used by the gate, Projects and the folder browser (R31).
 */
export function createApp(o: { home?: string; realHome?: string; bundledRosterDir?: string; engine?: AgentEngine; authProbe?: AuthProbe; providerProbes?: ProviderProbes; providerAuth?: ProviderAuth; schedulesRun?: boolean; findings?: SpikeFindings; github?: GitHub; ghBin?: string } = {}): AppDeps {
  const findings = o.findings ?? SPIKE_FINDINGS;
  const paths = appPaths(o.home);
  const realHome = o.realHome ?? homedir();
  ensureAppDirs(paths); // before openStore: the store's folder must exist, owner-only
  const probe = pickProbe(o, paths); // before the store opens: an invalid AGENT_OFFICE_FAKE_AUTH stops start-up here
  if (removeStoredApiKey(paths)) console.log(REMOVED_KEY_LOG);
  const store = openStore(paths.db);
  const events = new EventBus();
  const bundledDir = o.bundledRosterDir ?? process.env.AGENT_OFFICE_BUNDLED_ROSTER;
  const roster = new Roster({
    dir: paths.rosterDir,
    url: process.env.AGENT_OFFICE_ROSTER_URL ?? DEFAULT_ROSTER_URL,
    git: execGit,
    ...(bundledDir ? { bundledDir } : {}),
  });
  const team = new Team({ store, roster, events });
  team.ensureCeo(); // the one CEO exists from the first start (CEO spec §4)
  const projects = new Projects({ store, events, git: execGit, blockedRoots: blockedRoots(paths, realHome), home: realHome });

  // Approvals, the runner and settings call back into the scheduler, and approvals into automations, which need them first: bind late.
  let scheduler: TaskScheduler | undefined;
  const sched = (): TaskScheduler => {
    if (!scheduler) throw new Error('The task scheduler is not ready yet.');
    return scheduler;
  };
  let automations: Automations | undefined;
  let jobs: Jobs | undefined;
  let reviews: Reviews | undefined;
  const approvals = new Approvals({
    store,
    events,
    onPendingChanged: (taskId, n) => sched().onPendingChanged(taskId, n),
    unattended: (taskId) => automations?.unattended(taskId) ?? null,
  });
  // The settings view reads the sign-in status; the status's onChange announces it and starts the queue.
  let settingsRef: SettingsService | undefined;
  const claude = new ClaudeAuth({
    probe,
    onChange: (st) => {
      try {
        settingsRef?.announce();
        if (st.state === 'signed_in') sched().kick();
      } catch (err) {
        console.error('Claude sign-in change handler failed:', err);
      }
    },
  });
  // R13, R22: from a sign-in failure until the re-check settles the queue starts nothing, and a refusal the check
  // can't see keeps it closed until the owner's Check again.
  // Fake status checks whenever the engine is fake, as for Claude's (P3): tests and e2e start no tool.
  const providerStatuses = new ProviderStatuses({
    probes: o.providerProbes ?? (isFake(o) ? fakeProviderProbes(join(paths.root, 'fake-chatgpt')) : realProviderProbes()),
    // A provider that becomes signed in may start its waiting work.
    onChange: () => {
      settingsRef?.announce();
      if (scheduler) scheduler.kick();
    },
  });
  const signInHold = new SignInHold({ claude, announce: () => settingsRef?.announce(), kick: () => sched().kick() });
  const github = pickGitHub(o, paths);
  const githubAccount = new GitHubAccount({
    github,
    onChange: () => {
      settingsRef?.announce();
      automations?.announce(); // a sign-in solves what a review automation waits for
    },
  });
  const settings = createSettings({
    store,
    events,
    claude: () => ({ ...claude.status(), held: signInHold.held() }),
    providers: () => providerStatuses.statuses({ ...claude.status(), held: signInHold.held() }),
    github: () => githubAccount.status(),
    onLimitsChanged: () => sched().kick(),
  });
  settingsRef = settings;
  const plan = new PlanUsageStore({ store, events });
  const claudeEngine = pickEngine(o, paths, realHome, findings);
  // With a fake engine every provider runs on it (tests, e2e: no tool is ever started). Otherwise ChatGPT runs through
  // the `codex` on PATH, on the owner's ChatGPT sign-in only (spec §5).
  const codexBin = isFake(o) ? null : resolveCodexBinary();
  const providerAuth: ProviderAuth = o.providerAuth ?? (isFake(o)
    ? fakeProviderAuthRunner()
    : new ProviderAuthRunner({ claudeConfigDir: paths.claudeConfigDir, claudeBin: resolveClaudeBinary, codexBin: resolveCodexBinary }));
  const chatgptEngine = isFake(o) ? claudeEngine : new CodexEngine({
    client: (settings) => realCodexClient(codexBin, settings),
    toolsOff: (cwd, settings) => codexToolsOff(codexMcpList(codexBin, cwd), settings),
    credential: () => (providerStatuses.signedIn('chatgpt') ? 'none' : `chatgpt-${providerStatuses.state('chatgpt')}`),
  });
  const engineFor = (p: Provider): AgentEngine => {
    if (p === 'chatgpt') return chatgptEngine;
    if (p === 'claude') return claudeEngine;
    throw new Error(`${PROVIDER_LABELS[p]} agents are coming soon.`);
  };
  const runner = new Runner({
    engineFor,
    store,
    events,
    approvals,
    paths,
    home: realHome,
    findings,
    onTaskChanged: (taskId) => events.emit({ type: 'task.updated', task: sched().view(taskId) }),
    onRateLimit: (m) => plan.record(m),
    // An assistant rate_limit error is the plan's limit only with a good sign-in (spec §6.2).
    signedIn: (p) => (p === 'claude' ? claude.signedIn() : providerStatuses.signedIn(p)),
  });
  scheduler = new TaskScheduler({
    store,
    runner,
    approvals,
    events,
    team,
    projects,
    settings: () => ({ concurrency: settings.concurrency(), providerOrder: settings.providerOrder() }),
    plan,
    // Nothing starts until a sign-in is known, nor while a sign-in failure holds the queue.
    // A provider's work starts only once its sign-in is known good: Claude's through the sign-in hold (R13, R22).
    signedIn: (p) => (p === 'claude' ? signInHold.open() : providerStatuses.signedIn(p)),
    onSignInFailed: (message) => signInHold.failed(message),
    beforeRequeue: (row) => jobs?.beforeRequeue(row),
    workplace: (task, signal) => {
      if (!reviews) throw new Error('The reviews are not ready yet');
      return reviews.workplace(task, signal);
    },
  });
  automations = new Automations({
    store, scheduler, projects, events,
    pipelines: () => {
      if (!jobs) throw new Error('The jobs are not ready yet');
      return jobs;
    },
    reviews: () => {
      if (!reviews) throw new Error('The reviews are not ready yet');
      return reviews;
    },
  });
  const copies = new Copies({ root: paths.reviewsDir, github });
  reviews = new Reviews({ store, github, account: githubAccount, repoOf, projects, automations, copies });
  jobs = new Jobs({ store, scheduler, team, projects, events, roster });

  return { paths, home: realHome, store, events, roster, team, projects, approvals, runner, scheduler, automations, jobs, reviews, copies, schedulesRun: o.schedulesRun ?? false, offlineCommands: keepsCommands(findings), settings, plan, claude, providerStatuses, providerAuth, signInHold, github, githubAccount };
}

/** Clones (`ensure`) or pulls (`update`) the roster, then tells clients: the roster and the team's persona flags. */
export async function syncRoster(deps: Pick<AppDeps, 'roster' | 'team' | 'events'>, mode: 'ensure' | 'update'): Promise<RosterStatus> {
  const status = mode === 'ensure' ? await deps.roster.ensureCloned() : await deps.roster.update();
  deps.events.emit({ type: 'roster.updated', roster: status });
  deps.events.emit({ type: 'team.updated', team: deps.team.list(), departments: deps.team.departments() });
  return status;
}
