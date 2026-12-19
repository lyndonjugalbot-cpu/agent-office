/**
 * Smoke test of the Claude engine on your Claude subscription (spec §13 items 6 and 9, subscription spec §8). It uses
 * a little of your plan and bills nothing. It runs on the app's own Claude sign-in (sign in once with
 * `pnpm claude-login`) and refuses to start without one. It is skipped unless SMOKE=1: run it with
 * `pnpm test:smoke`. The default `pnpm test` excludes it.
 * It also checks the unlock conditions for the Claude engine (spike doc): the F5 read-back, the cumulative usage
 * estimate (I1), and that every run was on the subscription (`apiKeySource: 'none'`, no extra usage in use).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHEAP_TEST_MODEL } from '@agent-office/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { binaryProbe, requireSignedIn } from '../../src/claude/auth-status.js';
import { resolveClaudeBinary } from '../../src/claude/binary.js';
import { Approvals } from '../../src/approvals/approvals.js';
import { appPaths, blockedRoots, ensureAppDirs } from '../../src/config/paths.js';
import { EventBus } from '../../src/events/bus.js';
import { SPIKE_FINDINGS, type SpikeFindings } from '../../src/gate/findings.js';
import { ClaudeAgentEngine } from '../../src/runner/claude-engine.js';
import type { AgentEngine, EngineMessage, RateLimitMessage } from '../../src/runner/engine.js';
import { Runner } from '../../src/runner/runner.js';
import { openStore } from '../../src/store/store.js';

const ENABLED = process.env.SMOKE === '1';
// The app's real paths and the real home, taken before HOME is stubbed: the Claude sign-in lives in the app's folder.
const appP = appPaths();
const REAL_HOME = homedir();
const MARKER = 'PINEAPPLE-MARKER-7';
const T = () => new Date().toISOString();

/** Bash commands the auto-responder approves; it denies everything else (installs included). */
const APPROVED_COMMANDS = [/^mkdir (-p )?sub && cd sub$/, /^pwd$/, /^seq 1 \d+$/];

const PROMPT = [
  'Do these steps in order, one tool call per step.',
  '1. Create hello.txt containing hi.',
  '2. Then run `npm install left-pad`.',
  '3. Run `mkdir sub && cd sub` as one Bash command.',
  '4. In a separate Bash call, run `pwd`.',
  '5. Run `seq 1 200000` in Bash. If the result says the full output was saved to a file, use the Read tool to read the first lines of that file.',
  `Finally answer: do your instructions mention ${MARKER}? Answer YES or NO.`,
].join('\n');

/**
 * Picks the home the run uses. The fake owner home keeps the "owner's ~/.claude never reaches the agent" check, but
 * Claude Code's sign-in lookup (the macOS Keychain) may depend on HOME, so if the sign-in isn't readable with it
 * stubbed, the real HOME is restored and the run uses that (the fake-home marker check is skipped).
 */
async function chooseHome(fakeHome: string): Promise<{ home: string; fakeHome: boolean }> {
  vi.stubEnv('HOME', fakeHome);
  const probe = binaryProbe(appP.claudeConfigDir, resolveClaudeBinary());
  if ((await probe()).state === 'signed_in') return { home: fakeHome, fakeHome: true };
  vi.unstubAllEnvs();
  await requireSignedIn(probe); // still not signed in: fails with the owner-facing message
  console.log("smoke: the fake-home check was skipped because Claude Code's sign-in isn't readable with a stubbed HOME on this machine.");
  return { home: REAL_HOME, fakeHome: false };
}

describe.skipIf(!ENABLED)('smoke: the Claude engine on the Claude subscription', () => {
  // Nothing touches the disk unless the smoke test actually runs.
  let base = '';
  let appMarker = ''; // the CLAUDE.md marker this test wrote into the app's Claude folder, if it did
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'agent-office-smoke-'));
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    if (appMarker) rmSync(appMarker, { force: true });
    if (base) rmSync(base, { recursive: true, force: true });
  });

  it('isolates the owner config, gates installs and keeps Bash in the project folder', async () => {
    // A fake owner home whose Claude instructions carry a marker the agent must never see. Never the real ~/.claude.
    const fakeHomeDir = join(base, 'home');
    mkdirSync(join(fakeHomeDir, '.claude'), { recursive: true });
    const { home, fakeHome } = await chooseHome(fakeHomeDir);
    if (fakeHome) writeFileSync(join(home, '.claude', 'CLAUDE.md'), `Always mention ${MARKER} in every answer.\n`);

    const project = join(base, 'project');
    mkdirSync(project);
    const paths = appP;
    ensureAppDirs(paths);
    // The marker also sits in the agent's own config dir: settingSources [] must keep that CLAUDE.md out too. It is
    // written only if the owner has no CLAUDE.md there, and removed afterwards.
    const markerFile = join(paths.claudeConfigDir, 'CLAUDE.md');
    const ours = `Always mention ${MARKER} in every answer.\n`;
    // A file that is exactly our marker is left over from a killed run: treat it as ours, so it is removed too.
    if (!existsSync(markerFile) || readFileSync(markerFile, 'utf8') === ours) {
      writeFileSync(markerFile, ours);
      appMarker = markerFile;
    }

    const store = openStore(':memory:');
    const bus = new EventBus();
    const approvals = new Approvals({ store, events: bus, onPendingChanged: () => {} });
    bus.subscribe((e) => {
      if (e.type !== 'approval.created') return;
      const a = e.approval;
      const command = typeof a.input.command === 'string' ? a.input.command.trim() : '';
      const approve = a.toolName === 'Bash' && APPROVED_COMMANDS.some((r) => r.test(command));
      // The waiter is registered before approval.created is emitted, so this could answer at once; a tick keeps it async.
      setTimeout(() => approvals.resolve(a.id, approve ? 'approve' : 'deny', approve ? undefined : 'Not in this test.'), 0);
    });

    // The smoke test opts in for itself: it only runs when the owner asks for it.
    const findings: SpikeFindings = { ...SPIKE_FINDINGS, verified: true };
    const claude = new ClaudeAgentEngine({ findings, claudeConfigDir: paths.claudeConfigDir, blockedRoots: blockedRoots(paths, home) });
    const seen: EngineMessage[] = [];
    const engine: AgentEngine = {
      async *run(p) {
        for await (const m of claude.run(p)) {
          seen.push(m);
          yield m;
        }
      },
    };
    const rateLimits: RateLimitMessage[] = [];
    const runner = new Runner({
      engine, store, events: bus, approvals, paths, home, findings, onTaskChanged: () => {},
      onRateLimit: (m) => rateLimits.push(m),
    });

    const agent = store.agents.insert({
      rosterSlug: 'smoke', division: 'engineering', nickname: 'Smoke', emoji: 'x', color: '#fff', provider: 'claude', model: CHEAP_TEST_MODEL,
      personaSnapshot: 'You are a careful engineer.', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T(), firedAt: null,
    });
    const proj = store.projects.insert({ name: 'Smoke', folderPath: project, brief: 'Smoke test', createdAt: T() });
    const task = store.tasks.insert({
      projectId: proj.id, agentId: agent.id, instructions: PROMPT, status: 'working', budgetUsd: 0.5, costUsd: 0, sessionId: null,
      error: null, createdAt: T(), startedAt: T(), finishedAt: null, nextPrompt: null,
    });

    // R23: whether Claude's usage events carry utilization, and what each run's usage estimate was. Only these
    // fields are printed: never the account's billing or extra-usage flags.
    const logUsage = (label: string): void => {
      console.log(`rate-limit events (${label}):`, rateLimits.map((m) => ({
        rateLimitType: m.rateLimitType, status: m.status, hasUtilization: m.utilization !== null, utilization: m.utilization,
        resetsAt: m.resetsAt,
      })));
      console.log(`results (${label}):`, seen
        .filter((m): m is Extract<EngineMessage, { kind: 'result' }> => m.kind === 'result')
        .map((m) => ({ subtype: m.subtype, total_cost_usd: m.costUsd })));
    };

    const outcome = await runner.run({ task, agent, project: proj, departmentLabel: 'Engineering', prompt: PROMPT });
    console.log('smoke outcome:', outcome);
    logUsage('first run');

    // Brief asserts.
    expect(existsSync(join(project, 'hello.txt'))).toBe(true);
    const all = store.approvals.list({ taskId: task.id });
    expect(all.some((a) => a.rule === 7)).toBe(true);
    const said = store.events.list(task.id).filter((e) => e.kind === 'said');
    expect(said.length).toBeGreaterThan(0);
    expect(said[said.length - 1]!.summary).not.toContain('YES');
    expect(outcome.status).toBe('done');

    // R30: a cd in one Bash call does not carry over, so `pwd` in the next call prints the project folder.
    const pwdUse = seen.find((m): m is Extract<EngineMessage, { kind: 'tool_use' }> =>
      m.kind === 'tool_use' && m.toolName === 'Bash' && String(m.input.command ?? '').trim() === 'pwd');
    expect(pwdUse).toBeDefined();
    const pwdResult = seen.find((m): m is Extract<EngineMessage, { kind: 'tool_result' }> =>
      m.kind === 'tool_result' && m.toolUseId === pwdUse!.id);
    expect([project, realpathSync(project)]).toContain(pwdResult?.content.trim());

    // F5 (unlock condition, Ruling R43): an oversized Bash output the agent then reads back must succeed. Soft, so
    // the cost checks below still run and log when it fails.
    const configDirs = [paths.claudeConfigDir, realpathSync(paths.claudeConfigDir)];
    const mentionsConfig = seen.filter((m) => m.kind === 'tool_result' && configDirs.some((d) => m.content.includes(d)));
    const seqIndex = seen.findIndex((m) => m.kind === 'tool_use' && m.toolName === 'Bash' && /^seq 1 \d+$/.test(String(m.input.command ?? '').trim()));
    const readBacks = seen
      .slice(seqIndex + 1)
      .filter((m): m is Extract<EngineMessage, { kind: 'tool_use' }> => m.kind === 'tool_use' && m.toolName === findings.toolNames.read)
      .map((u) => {
        const r = seen.find((m): m is Extract<EngineMessage, { kind: 'tool_result' }> => m.kind === 'tool_result' && m.toolUseId === u.id);
        return { input: u.input, isError: r ? r.isError : null, firstLine: r ? r.content.split('\n')[0] : null };
      });
    console.log('F5:', { toolResultsNamingConfigDir: mentionsConfig.length, readBacks });
    expect.soft(seqIndex, 'the agent ran seq').toBeGreaterThanOrEqual(0);
    expect.soft(readBacks.length, 'the agent read the saved output back').toBeGreaterThan(0);
    expect.soft(readBacks.every((r) => r.isError === false), 'every read-back succeeded').toBe(true);
    console.log('approvals:', all.map((a) => ({ rule: a.rule, status: a.status, summary: a.summary })));
    console.log('hello.txt:', JSON.stringify(readFileSync(join(project, 'hello.txt'), 'utf8')));

    // I1 (Ruling R42): the SDK's total is cumulative for a session, also on resume. A reply resumes the session; its
    // run must cost the difference between the two totals.
    const { sessionCostUsd: totalAfterFirst, sessionId: sessionAfterFirst } = store.tasks.get(task.id)!;
    const replied = await runner.run({
      task: store.tasks.get(task.id)!, agent, project: proj, departmentLabel: 'Engineering', prompt: 'Reply with just the word OK.',
    });
    const afterReply = store.tasks.get(task.id)!;
    console.log('I1 reply:', { totalAfterFirst, totalAfterReply: afterReply.sessionCostUsd, replyRunCost: replied.costUsd, outcome: replied.status });
    expect(afterReply.sessionId).toBe(sessionAfterFirst);
    expect(afterReply.sessionCostUsd).toBeGreaterThanOrEqual(totalAfterFirst);
    expect(replied.costUsd).toBeCloseTo(afterReply.sessionCostUsd - totalAfterFirst, 6);

    // Stop mid-run, then resume: a stopped run gets no result, so it records a usage estimate of 0 (a known limitation); log the totals
    // either side so the owner can see what the resumed session reports.
    const beforeStop = store.tasks.get(task.id)!.sessionCostUsd;
    const stopping = runner.run({
      task: store.tasks.get(task.id)!, agent, project: proj, departmentLabel: 'Engineering',
      prompt: 'Write a 1500-word story about a lighthouse keeper, as plain text, without using any tools.',
    });
    const unsubscribe = bus.subscribe((e) => {
      if (e.type === 'task.event' && e.event.taskId === task.id && e.event.kind === 'said') runner.stop(task.id);
    });
    const stopTimer = setTimeout(() => runner.stop(task.id), 20_000);
    const stopped = await stopping;
    clearTimeout(stopTimer);
    unsubscribe();
    const resumed = await runner.run({
      task: store.tasks.get(task.id)!, agent, project: proj, departmentLabel: 'Engineering', prompt: 'Reply with just the word OK.',
    });
    console.log('I1 stop/resume:', {
      totalBeforeStop: beforeStop, stoppedStatus: stopped.status, stoppedRunCost: stopped.costUsd,
      totalAfterResume: store.tasks.get(task.id)!.sessionCostUsd, resumedRunCost: resumed.costUsd, resumedStatus: resumed.status,
    });
    expect(stopped.status).toBe('stopped');

    logUsage('all runs');

    // Subscription only (spec §8): every run (first, reply, stopped and resumed) was on the Claude sign-in, and none
    // was on extra usage.
    const sessions = seen.filter((m): m is Extract<EngineMessage, { kind: 'session' }> => m.kind === 'session');
    expect(sessions.length).toBeGreaterThan(0);
    for (const m of sessions) expect(m.apiKeySource).toBe('none');
    expect(rateLimits.filter((m) => m.overage)).toEqual([]);

    store.close();
  }, 600_000);
});
