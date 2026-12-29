import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JobStep, ServerEvent } from '@agent-office/shared';
import { Approvals } from '../../src/approvals/approvals.js';
import { PlanUsageStore } from '../../src/claude/plan-usage.js';
import { appPaths } from '../../src/config/paths.js';
import { EventBus } from '../../src/events/bus.js';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { Jobs } from '../../src/jobs/jobs.js';
import { Projects } from '../../src/projects/projects.js';
import { FakeEngine, type FakeStep } from '../../src/runner/fake-engine.js';
import { Runner } from '../../src/runner/runner.js';
import { openStore } from '../../src/store/store.js';
import type { Store } from '../../src/store/types.js';
import { Team } from '../../src/team/team.js';
import { TaskScheduler } from '../../src/tasks/scheduler.js';

export const T = '2026-12-29T10:00:00.000Z';
const ROSTER = new Map([
  ['designer', { slug: 'designer', name: 'UI Designer', description: 'Makes interfaces', emoji: 'D', color: '#111', vibe: null, division: 'design', persona: 'p' }],
  ['frontend', { slug: 'frontend', name: 'Frontend Developer', description: 'Builds pages', emoji: 'F', color: '#222', vibe: null, division: 'engineering', persona: 'p' }],
  ['tester', { slug: 'tester', name: 'QA Tester', description: 'Checks the work', emoji: 'Q', color: '#333', vibe: null, division: 'engineering', persona: 'p' }],
]);
const roster = {
  get: (slug: string) => ROSTER.get(slug),
  divisions: () => [{ slug: 'design', label: 'Design', color: '#111', order: 0 }, { slug: 'engineering', label: 'Engineering', color: '#222', order: 1 }],
};

/** Says a message and ends: one run of a fake agent. */
export const says = (text: string, costUsd = 0.5): FakeStep[] => [{ say: text }, { result: { costUsd } }];
/** The CEO's answer: prose, then one json block. */
export const answers = (body: unknown, costUsd = 0.2): FakeStep[] => says(`Here is what I think.\n\n\`\`\`json\n${JSON.stringify(body)}\n\`\`\``, costUsd);
export const HOLD: FakeStep[] = [{ waitForAbort: true }];
export const FAIL: FakeStep[] = [{ result: { costUsd: 0.1, isError: true, subtype: 'error_during_execution', errorText: 'boom' } }];
/** A run that stops at its step limit. */
export const LIMIT: FakeStep[] = [{ say: 'Still going.' }, { result: { costUsd: 0.1, subtype: 'error_max_turns' } }];

/** A job service on a real store, scheduler and fake engine. `restart` builds new services on the same store. */
export class JobsHarness {
  readonly base = mkdtempSync(join(tmpdir(), 'jobs-'));
  readonly home = join(this.base, 'home');
  readonly folder = join(this.base, 'proj');
  readonly folder2 = join(this.base, 'proj2');
  readonly store: Store = openStore(':memory:');
  readonly bus = new EventBus();
  readonly emitted: ServerEvent[] = [];
  engine!: FakeEngine;
  sched!: TaskScheduler;
  team!: Team;
  jobs!: Jobs;
  readonly projectId: number;
  readonly project2: number;
  /** Maya (designer), Leo (frontend), Iris (tester). */
  readonly agents: { maya: number; leo: number; iris: number };
  readonly ceo: number;

  constructor(scripts: FakeStep[][] = []) {
    mkdirSync(this.home);
    mkdirSync(this.folder);
    mkdirSync(this.folder2);
    this.bus.subscribe((e) => this.emitted.push(e));
    this.wire(scripts);
    this.ceo = this.team.ensureCeo().id;
    const hire = (slug: string, nickname: string) => this.team.hire({ slug, nickname, provider: 'claude', extraInstructions: '' }).id;
    this.agents = { maya: hire('designer', 'Maya'), leo: hire('frontend', 'Leo'), iris: hire('tester', 'Iris') };
    this.projectId = this.store.projects.insert({ name: 'Site', folderPath: this.folder, brief: 'A small site.', createdAt: T }).id;
    this.project2 = this.store.projects.insert({ name: 'Other', folderPath: this.folder2, brief: '', createdAt: T }).id;
  }

  private wire(scripts: FakeStep[][]): void {
    this.engine = new FakeEngine(scripts);
    const approvals = new Approvals({ store: this.store, events: this.bus, onPendingChanged: (id, n) => this.sched.onPendingChanged(id, n) });
    const plan = new PlanUsageStore({ store: this.store, events: this.bus });
    const runner = new Runner({
      engine: this.engine, store: this.store, events: this.bus, approvals, paths: appPaths(this.home), home: this.home, findings: SPIKE_FINDINGS,
      onTaskChanged: () => {},
    });
    this.team = new Team({ store: this.store, roster, events: this.bus });
    const projects = new Projects({ store: this.store, events: this.bus, git: async () => {}, blockedRoots: [], home: this.home });
    this.sched = new TaskScheduler({
      store: this.store, runner, approvals, events: this.bus, team: this.team, projects, plan,
      settings: () => ({ concurrency: 3, providerOrder: [] }), signedIn: () => true,
      beforeRequeue: (row) => this.jobs.beforeRequeue(row),
    });
    this.jobs = new Jobs({ store: this.store, scheduler: this.sched, team: this.team, projects, events: this.bus, roster });
  }

  /** As after a restart: running tasks are interrupted, new services read the same store, and jobs recover. */
  restart(scripts: FakeStep[][]): void {
    this.jobs.stop();
    this.wire(scripts);
    this.sched.recoverOnStartup();
    this.jobs.recover();
  }

  step(agent: keyof JobsHarness['agents'], instructions = `Work as ${agent}`, o: Partial<JobStep> = {}): JobStep {
    return { agentId: this.agents[agent], instructions, checkAfter: false, ...o };
  }

  /** Waits (macrotask turns, no fixed sleep) until no task or job has changed for a few turns. A held run counts as settled. */
  async settle(): Promise<void> {
    const state = () => JSON.stringify([
      this.store.tasks.list().map((t) => [t.id, t.status, t.costUsd]),
      this.store.jobs.list().map((j) => [j.id, j.phase, j.hold, j.planError]),
      this.store.events.list(0).length,
    ]);
    let idle = 0;
    let last = state();
    for (let i = 0; i < 2000 && idle < 8; i++) {
      await new Promise((r) => setImmediate(r));
      const now = state();
      idle = now === last ? idle + 1 : 0;
      last = now;
    }
    if (idle < 8) throw new Error('settle: still changing');
  }

  tasksOf(jobId: number) {
    return this.store.tasks.list({ jobId });
  }

  async close(): Promise<void> {
    for (const t of this.store.tasks.list({ statuses: ['queued', 'working', 'waiting_for_you', 'waiting_for_plan'] })) this.sched.stop(t.id);
    await this.settle();
    this.jobs.stop();
    this.store.close();
    rmSync(this.base, { recursive: true, force: true });
  }
}
