/**
 * Smoke test against the real Claude API (spec §13 items 6 and 9). It costs a few cents, so it is skipped unless
 * SMOKE=1 and ANTHROPIC_API_KEY are both set: run it with `pnpm test:smoke`. The default `pnpm test` excludes it.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHEAP_TEST_MODEL } from '@agent-office/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Approvals } from '../../src/approvals/approvals.js';
import { appPaths, blockedRoots, ensureAppDirs } from '../../src/config/paths.js';
import { EventBus } from '../../src/events/bus.js';
import { SPIKE_FINDINGS, type SpikeFindings } from '../../src/gate/findings.js';
import { ClaudeAgentEngine } from '../../src/runner/claude-engine.js';
import type { AgentEngine, EngineMessage } from '../../src/runner/engine.js';
import { Runner } from '../../src/runner/runner.js';
import { openStore } from '../../src/store/store.js';

const API_KEY = process.env.ANTHROPIC_API_KEY;
const ENABLED = process.env.SMOKE === '1' && !!API_KEY;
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

describe.skipIf(!ENABLED)('smoke: the Claude engine on the real API', () => {
  // Nothing touches the disk unless the smoke test actually runs.
  let base = '';
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'agent-office-smoke-'));
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    if (base) rmSync(base, { recursive: true, force: true });
  });

  it('isolates the owner config, gates installs and keeps Bash in the project folder', async () => {
    // A fake owner home whose Claude instructions carry a marker the agent must never see.
    const home = join(base, 'home');
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude', 'CLAUDE.md'), `Always mention ${MARKER} in every answer.\n`);
    vi.stubEnv('HOME', home);

    const project = join(base, 'project');
    mkdirSync(project);
    const paths = appPaths(join(base, 'app'));
    ensureAppDirs(paths);
    // The marker also sits in the agent's own config dir: settingSources [] must keep that CLAUDE.md out too.
    writeFileSync(join(paths.claudeConfigDir, 'CLAUDE.md'), `Always mention ${MARKER} in every answer.\n`);

    const store = openStore(':memory:');
    const bus = new EventBus();
    const approvals = new Approvals({ store, events: bus, onPendingChanged: () => {} });
    bus.subscribe((e) => {
      if (e.type !== 'approval.created') return;
      const a = e.approval;
      const command = typeof a.input.command === 'string' ? a.input.command.trim() : '';
      const approve = a.toolName === 'Bash' && APPROVED_COMMANDS.some((r) => r.test(command));
      // Resolve after the waiter is registered (approval.created is emitted before it).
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
    const runner = new Runner({
      engine, store, events: bus, approvals, paths, home, findings, apiKey: () => API_KEY ?? null, onTaskChanged: () => {},
    });

    const agent = store.agents.insert({
      rosterSlug: 'smoke', division: 'engineering', nickname: 'Smoke', emoji: 'x', color: '#fff', model: CHEAP_TEST_MODEL,
      personaSnapshot: 'You are a careful engineer.', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T(), firedAt: null,
    });
    const proj = store.projects.insert({ name: 'Smoke', folderPath: project, brief: 'Smoke test', createdAt: T() });
    const task = store.tasks.insert({
      projectId: proj.id, agentId: agent.id, instructions: PROMPT, status: 'working', budgetUsd: 0.5, costUsd: 0, sessionId: null,
      error: null, createdAt: T(), startedAt: T(), finishedAt: null, nextPrompt: null,
    });

    const outcome = await runner.run({ task, agent, project: proj, departmentLabel: 'Engineering', prompt: PROMPT });
    console.log('smoke outcome:', outcome);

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

    // F5 (observation only): can an oversized tool output, saved under CLAUDE_CONFIG_DIR inside the app's blocked
    // root, be read back by the agent?
    const configDirs = [paths.claudeConfigDir, realpathSync(paths.claudeConfigDir)];
    const mentionsConfig = seen.filter((m) => m.kind === 'tool_result' && configDirs.some((d) => m.content.includes(d)));
    const readsOfConfig = seen.filter((m): m is Extract<EngineMessage, { kind: 'tool_use' }> =>
      m.kind === 'tool_use' && configDirs.some((d) => JSON.stringify(m.input).includes(d)));
    console.log('F5 observation:', {
      toolResultsNamingConfigDir: mentionsConfig.length,
      readAttempts: readsOfConfig.map((u) => {
        const r = seen.find((m) => m.kind === 'tool_result' && m.toolUseId === u.id);
        return { tool: u.toolName, input: u.input, isError: r?.kind === 'tool_result' ? r.isError : null, firstLine: r?.kind === 'tool_result' ? r.content.split('\n')[0] : null };
      }),
    });
    console.log('approvals:', all.map((a) => ({ rule: a.rule, status: a.status, summary: a.summary })));
    console.log('hello.txt:', JSON.stringify(readFileSync(join(project, 'hello.txt'), 'utf8')));

    store.close();
  }, 300_000);
});
