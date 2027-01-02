import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CreateAutomationBody, Schedule, ServerEvent, Start } from '@agent-office/shared';
import { Approvals } from '../../src/approvals/approvals.js';
import { Automations, type ReviewInfo } from '../../src/automations/automations.js';
import { PlanUsageStore } from '../../src/claude/plan-usage.js';
import { appPaths } from '../../src/config/paths.js';
import { EventBus } from '../../src/events/bus.js';
import { GitHubAccount } from '../../src/github/account.js';
import { FakeGitHub, type FakePull } from '../../src/github/fake.js';
import { Jobs } from '../../src/jobs/jobs.js';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { Projects } from '../../src/projects/projects.js';
import type { AgentEngine, EngineRunParams } from '../../src/runner/engine.js';
import { FakeEngine, type FakeStep } from '../../src/runner/fake-engine.js';
import { Copies } from '../../src/reviews/copy.js';
import { Reviews } from '../../src/reviews/reviews.js';
import { Runner } from '../../src/runner/runner.js';
import { openStore } from '../../src/store/store.js';
import type { Store, TaskRow } from '../../src/store/types.js';
import { TaskScheduler, type Workplace } from '../../src/tasks/scheduler.js';
import { Team } from '../../src/team/team.js';

export const HOLD: FakeStep[] = [{ waitForAbort: true }];
export const DONE: FakeStep[] = [{ say: 'All good' }, { result: { costUsd: 0.01 } }];
export const FAIL: FakeStep[] = [{ throw: 'boom' }];
/** A run that stops at its step limit. */
export const LIMIT: FakeStep[] = [{ say: 'Still going.' }, { result: { costUsd: 0.01, subtype: 'error_max_turns' } }];
export const DAILY: Schedule = { kind: 'daily', time: '09:00' };
export const FILES: Start = { kind: 'files', folder: 'Inbox', internet: false };
export const MINE: Start = { kind: 'pull_request', authors: 'mine' };
export const EVERYONE: Start = { kind: 'pull_request', authors: 'everyone' };

const T = '2026-12-01T10:00:00.000Z';
const roster = { get: () => undefined, divisions: () => [{ slug: 'engineering', label: 'Engineering', color: '#fff', order: 0 }] };

/** Everything automations run on, around one in-memory database and the fake engine. Tuesday 29 December 2026, 08:00. */
export class Harness {
  readonly base = mkdtempSync(join(tmpdir(), 'automations-'));
  readonly folder = join(this.base, 'proj');
  readonly store: Store = openStore(':memory:');
  readonly calls: EngineRunParams[] = [];
  readonly agents: number[];
  readonly projectId: number;
  readonly events: ServerEvent[] = [];
  now = new Date(2026, 11, 29, 8, 0);
  concurrency = 3;
  signedIn = true;
  bus!: EventBus;
  sched!: TaskScheduler;
  approvals!: Approvals;
  team!: Team;
  automations!: Automations;
  jobs!: Jobs;
  /** GitHub as a test's file says it is, and the repo of any project's folder. */
  readonly github = new FakeGitHub(join(this.base, 'github.json'));
  repo: string | null = 'acme/shop';
  account!: GitHubAccount;
  reviews!: Reviews;
  /** What a test puts in place of the reviews' own answers, and of where a review works. */
  reviewInfo: ReviewInfo | null = null;
  place: ((task: TaskRow, signal: AbortSignal) => Promise<Workplace>) | null = null;
  /** The next runs' scripts, in order. Until some are given, every run holds until it is stopped. */
  private engine: AgentEngine = new FakeEngine([{ match: '', steps: HOLD }]);

  constructor(private readonly o: { waitMs?: number } = {}) {
    mkdirSync(join(this.base, 'home'));
    mkdirSync(this.folder);
    this.agents = [0, 1].map((i) =>
      this.store.agents.insert({
        rosterSlug: `a${i}`, division: 'engineering', nickname: `Agent${i}`, emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-5',
        personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: i, hiredAt: T, firedAt: null,
      }).id);
    this.projectId = this.store.projects.insert({ name: 'P', folderPath: this.folder, brief: '', createdAt: T }).id;
    this.wire();
  }

  /** A fresh set of services on the same database, as after the app restarts. */
  wire(): void {
    this.automations?.dispose();
    this.jobs?.stop();
    this.reviews?.dispose();
    const { store } = this;
    const home = join(this.base, 'home');
    const now = () => this.now;
    const bus = (this.bus = new EventBus());
    bus.subscribe((e) => this.events.push(e));
    this.approvals = new Approvals({
      store, events: bus, now, onPendingChanged: (id, n) => this.sched.onPendingChanged(id, n),
      unattended: (id) => this.automations.unattended(id), ...(this.o.waitMs === undefined ? {} : { waitMs: this.o.waitMs }),
    });
    const plan = new PlanUsageStore({ store, events: bus, now });
    const runner = new Runner({
      engine: { run: (p) => { this.calls.push(p); return this.engine.run(p); } }, store, events: bus, approvals: this.approvals, paths: appPaths(home), home,
      findings: SPIKE_FINDINGS, onTaskChanged: (id) => bus.emit({ type: 'task.updated', task: this.sched.view(id) }), onRateLimit: (m) => plan.record(m), now,
    });
    this.team = new Team({ store, roster, events: bus, now });
    const projects = new Projects({ store, events: bus, git: async () => {}, blockedRoots: [], home });
    this.sched = new TaskScheduler({
      store, runner, approvals: this.approvals, events: bus, team: this.team, projects, plan, now, signedIn: () => this.signedIn,
      settings: () => ({ concurrency: this.concurrency, providerOrder: [] }),
      beforeRequeue: (row) => this.jobs.beforeRequeue(row), workplace: (t, signal) => (this.place ? this.place(t, signal) : this.reviews.workplace(t, signal)),
    });
    this.automations = new Automations({
      store, scheduler: this.sched, projects, events: bus, now, pipelines: () => this.jobs, reviews: () => this.reviewInfo ?? this.reviews,
    });
    this.account = new GitHubAccount({ github: this.github, now });
    this.reviews = new Reviews({
      store, github: this.github, account: this.account, repoOf: async () => this.repo, projects, automations: this.automations,
      copies: new Copies({ root: join(this.base, 'reviews'), github: this.github }), now,
    });
    this.jobs = new Jobs({ store, scheduler: this.sched, team: this.team, projects, events: bus, roster, now });
  }

  /** Quits the app, which interrupts whatever runs, and opens it again. */
  async restart(): Promise<void> {
    this.sched.stopAll();
    await this.until(() => this.sched.activeCount() === 0);
    this.wire();
    this.sched.recoverOnStartup();
    this.jobs.recover();
  }

  script(...runs: FakeStep[][]): void {
    this.engine = new FakeEngine(runs, { now: () => this.now.getTime() });
  }

  body(o: Partial<CreateAutomationBody> & { agent?: number; instructions?: string } = {}): CreateAutomationBody {
    const { agent = 0, instructions = 'Write the report', ...rest } = o;
    return { name: 'Daily report', start: DAILY, enabled: true, steps: [{ agentId: this.agents[agent]!, projectId: this.projectId, instructions }], ...rest };
  }

  /** Puts a file in the project's Inbox, as the owner does. */
  drop(name: string, text = 'x'): void {
    mkdirSync(join(this.folder, 'Inbox'), { recursive: true });
    writeFileSync(join(this.folder, 'Inbox', name), text);
  }

  /** What GitHub holds from now on: `ada` is signed in, and acme/shop has these. */
  hub(pulls: FakePull[], o: object = {}): void {
    writeFileSync(join(this.base, 'github.json'), JSON.stringify({ login: 'ada', repos: { 'acme/shop': { pulls } }, ...o }));
  }

  /** The newest run's task. */
  task(automationId: number): TaskRow {
    return this.store.automationRuns.latestTask(automationId)!;
  }

  async until(ok: () => boolean): Promise<void> {
    for (let i = 0; i < 1_000; i++) {
      if (ok()) return;
      await new Promise((r) => setTimeout(r, 1));
    }
    throw new Error('until: it never happened');
  }

  ended(taskId: number): Promise<void> {
    return this.until(() => !['queued', 'working', 'waiting_for_you', 'waiting_for_plan'].includes(this.store.tasks.get(taskId)!.status));
  }

  async close(): Promise<void> {
    this.reviews.dispose();
    this.account.stop();
    this.automations.dispose();
    this.jobs.stop();
    for (const t of this.store.tasks.list({ statuses: ['queued', 'working', 'waiting_for_you', 'waiting_for_plan'] })) this.sched.stop(t.id);
    await this.until(() => this.sched.activeCount() === 0);
    this.store.close();
    rmSync(this.base, { recursive: true, force: true });
  }
}
