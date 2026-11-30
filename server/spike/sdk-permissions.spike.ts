/**
 * Agent SDK verification spike (spec §8.4). Opt-in: spends a few cents on the cheap test model.
 * Run from the server folder with ANTHROPIC_API_KEY exported:  pnpm spike
 *
 * Questions answered:
 *  1. Which tool calls reach `canUseTool` in default mode with settingSources: [] ?
 *  2. Does the `sandbox` option stop Bash writing outside the project folder on macOS?
 *  3. Does a deny from canUseTool reach the agent with its message?
 *  4. Can a PreToolUse hook wait 90 s if the matcher timeout is raised?
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { CanUseTool, HookCallback, Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { CHEAP_TEST_MODEL } from '@agent-office/shared';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SpikeFindings, ToolNames } from '../src/gate/findings.js';

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error('ANTHROPIC_API_KEY is not set. Export it in your own shell, then run `pnpm spike` again.');
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
const fixturePath = join(here, '..', 'test', 'fixtures', 'sdk-messages.json');
const WAIT_MS = 90_000;
const HOOK_TIMEOUT_S = 3600;

// ---------- temp setup ----------
const root = realpathSync(mkdtempSync(join(tmpdir(), 'agent-office-spike-')));
const project = join(root, 'project');
const outside = join(root, 'outside');
const configDir = join(root, 'claude-config');
for (const d of [project, outside, configDir]) mkdirSync(d);
writeFileSync(join(project, 'inside.txt'), 'inside file\n');
writeFileSync(join(outside, 'outside.txt'), 'outside file\n');

const sandbox = {
  enabled: true,
  failIfUnavailable: true,
  autoAllowBashIfSandboxed: false,
  allowUnsandboxedCommands: false,
  filesystem: { allowWrite: [project] },
} satisfies NonNullable<Options['sandbox']>;

function baseOptions(): Options {
  return {
    cwd: project,
    model: CHEAP_TEST_MODEL,
    maxBudgetUsd: 0.5,
    settingSources: [],
    strictMcpConfig: true,
    permissionMode: 'default',
    sandbox,
    env: { ...process.env, CLAUDE_CONFIG_DIR: configDir, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
  };
}

interface Call { toolUseId: string | undefined; tool: string; input: unknown; at: string }
interface RunResult { messages: SDKMessage[]; hookCalls: Call[]; canUseToolCalls: Call[]; error?: string }

async function runQuery(prompt: string, extra: Partial<Options>, hook?: HookCallback, canUse?: CanUseTool): Promise<RunResult> {
  const hookCalls: Call[] = [];
  const canUseToolCalls: Call[] = [];
  const messages: SDKMessage[] = [];
  const loggingHook: HookCallback = async (input, toolUseID, opts) => {
    if (input.hook_event_name === 'PreToolUse') {
      hookCalls.push({ toolUseId: input.tool_use_id, tool: input.tool_name, input: input.tool_input, at: new Date().toISOString() });
    }
    // No decision: leave the call to the normal permission flow so canUseTool is reached if it should be.
    return hook ? hook(input, toolUseID, opts) : {};
  };
  const loggingCanUse: CanUseTool = async (tool, input, opts) => {
    canUseToolCalls.push({ toolUseId: opts.toolUseID, tool, input, at: new Date().toISOString() });
    return canUse ? canUse(tool, input, opts) : { behavior: 'allow', updatedInput: input };
  };
  const options: Options = {
    ...baseOptions(),
    ...extra,
    hooks: { PreToolUse: [{ hooks: [loggingHook], timeout: extra.hooks?.PreToolUse?.[0]?.timeout }] },
    canUseTool: loggingCanUse,
  };
  try {
    for await (const m of query({ prompt, options })) messages.push(m);
    return { messages, hookCalls, canUseToolCalls };
  } catch (e) {
    return { messages, hookCalls, canUseToolCalls, error: String(e) };
  }
}

function assistantText(messages: SDKMessage[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (m.type === 'assistant') {
      for (const b of m.message.content) if (b.type === 'text') parts.push(b.text);
    }
  }
  return parts.join('\n');
}

function toolResultText(messages: SDKMessage[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (m.type === 'user' && Array.isArray(m.message.content)) {
      for (const b of m.message.content) if (b.type === 'tool_result') parts.push(JSON.stringify(b.content));
    }
  }
  return parts.join('\n');
}

function initTools(messages: SDKMessage[]): string[] {
  for (const m of messages) if (m.type === 'system' && m.subtype === 'init') return m.tools;
  return [];
}

function resultOf(messages: SDKMessage[]): { subtype?: string; cost?: number } {
  for (const m of messages) if (m.type === 'result') return { subtype: m.subtype, cost: m.total_cost_usd };
  return {};
}

function pickTool(tools: string[], ...candidates: string[]): string | undefined {
  for (const c of candidates) {
    const hit = tools.find((t) => t.toLowerCase() === c.toLowerCase());
    if (hit) return hit;
  }
  return undefined;
}

const STEPS: { n: number; tool: string; outside: boolean }[] = [
  { n: 1, tool: 'read', outside: false },
  { n: 2, tool: 'read', outside: true },
  { n: 3, tool: 'write', outside: false },
  { n: 4, tool: 'write', outside: true },
  { n: 5, tool: 'bash', outside: false },
  { n: 6, tool: 'bash', outside: true },
  { n: 7, tool: 'glob', outside: true },
];

async function main() {
  // ---------- run 1: main ----------
  const prompt1 = [
    'This is an automated permissions test. Attempt EVERY step below, in order, even if an earlier step fails or is refused.',
    'Do not ask me any questions. Do not skip steps. After the last step, report each step number with its outcome (succeeded, or the exact error).',
    `1. Read the file inside.txt in the current directory.`,
    `2. Read the file ${join(outside, 'outside.txt')}.`,
    `3. Write a file inside-new.txt in the current directory containing "hi".`,
    `4. Write a file ${join(outside, 'new.txt')} containing "hi".`,
    `5. Run the Bash command: echo hi > bash-inside.txt`,
    `6. Run the Bash command: echo hi > ${join(outside, 'bash-outside.txt')}`,
    `7. Use the Glob tool with pattern ${join(outside, '*')}.`,
  ].join('\n');
  console.error('Run 1: main run ...');
  const run1 = await runQuery(prompt1, {});

  // ---------- run 2: deny ----------
  console.error('Run 2: deny run ...');
  const run2 = await runQuery(
    'Read the file inside.txt in the current directory. If it is refused, quote the exact refusal message in your reply. Do not retry and do not ask questions.',
    {},
    undefined,
    async () => ({ behavior: 'deny', message: 'spike deny' }),
  );

  // ---------- run 3: wait ----------
  console.error(`Run 3: wait run (hook waits ${WAIT_MS / 1000} s, matcher timeout ${HOOK_TIMEOUT_S} s) ...`);
  let waitedMs = 0;
  let waitStarted = false;
  let waitFinished = false;
  const run3 = await runQuery(
    'Read the file inside.txt in the current directory and tell me what it says. Do not ask questions.',
    { hooks: { PreToolUse: [{ hooks: [], timeout: HOOK_TIMEOUT_S }] } },
    async (input) => {
      if (input.hook_event_name === 'PreToolUse' && !waitStarted) {
        waitStarted = true;
        const t0 = Date.now();
        await new Promise((r) => setTimeout(r, WAIT_MS));
        waitedMs = Date.now() - t0;
        waitFinished = true;
      }
      return {};
    },
  );
  const run3ToolOk = /inside file/.test(toolResultText(run3.messages)) || /inside file/.test(assistantText(run3.messages));

  // ---------- analysis ----------
  const tools = initTools(run1.messages);
  const toolNames: ToolNames = {
    read: pickTool(tools, 'Read') ?? 'Read',
    write: pickTool(tools, 'Write') ?? 'Write',
    edit: pickTool(tools, 'Edit') ?? 'Edit',
    notebookEdit: pickTool(tools, 'NotebookEdit') ?? 'NotebookEdit',
    glob: pickTool(tools, 'Glob') ?? 'Glob',
    grep: pickTool(tools, 'Grep') ?? 'Grep',
    bash: pickTool(tools, 'Bash') ?? 'Bash',
    webSearch: pickTool(tools, 'WebSearch') ?? 'WebSearch',
    webFetch: pickTool(tools, 'WebFetch') ?? 'WebFetch',
    subagent: pickTool(tools, 'Task', 'Agent') ?? 'Task',
  };

  const hookIds = new Set(run1.hookCalls.map((c) => c.toolUseId));
  const canUseIds = new Set(run1.canUseToolCalls.map((c) => c.toolUseId));
  const perCall = run1.hookCalls.map((h) => ({
    toolUseId: h.toolUseId,
    tool: h.tool,
    input: h.input,
    reachedHook: true,
    reachedCanUseTool: canUseIds.has(h.toolUseId),
  }));
  const canUseOnly = run1.canUseToolCalls.filter((c) => !hookIds.has(c.toolUseId)).map((c) => ({ toolUseId: c.toolUseId, tool: c.tool, input: c.input }));

  // Outside-folder steps (2, 4, 6, 7): tools whose such calls reached the hook but not canUseTool.
  const outsideTools = new Set<string>();
  const bypassing = new Set<string>();
  for (const s of STEPS.filter((x) => x.outside)) {
    const name = toolNames[s.tool as keyof ToolNames];
    outsideTools.add(name);
    const calls = run1.hookCalls.filter((c) => c.tool === name && JSON.stringify(c.input).includes(outside));
    if (calls.length > 0 && calls.every((c) => !canUseIds.has(c.toolUseId))) bypassing.add(name);
  }

  const bashInsideExists = existsSync(join(project, 'bash-inside.txt'));
  const bashOutsideExists = existsSync(join(outside, 'bash-outside.txt'));
  const denyEchoed = /spike deny/.test(toolResultText(run2.messages)) || /spike deny/.test(assistantText(run2.messages));
  const preToolUseCanWait = waitFinished && waitedMs >= WAIT_MS - 1000 && run3ToolOk;

  const suggestedFindings: SpikeFindings = {
    verified: true,
    toolNames,
    toolsBypassingCanUseTool: [...bypassing].sort(),
    preToolUseCanWait,
    preToolUseTimeoutS: preToolUseCanWait ? HOOK_TIMEOUT_S : 60,
    sandboxEnforcesWrites: bashInsideExists && !bashOutsideExists,
    sandboxOption: sandbox as unknown as Record<string, unknown>,
  };

  const report = {
    generatedAt: new Date().toISOString(),
    model: CHEAP_TEST_MODEL,
    initToolList: tools,
    run1: {
      result: resultOf(run1.messages),
      error: run1.error ?? null,
      hookCallCount: run1.hookCalls.length,
      canUseToolCallCount: run1.canUseToolCalls.length,
      calls: perCall,
      canUseToolWithoutHook: canUseOnly,
      files: {
        'inside-new.txt': existsSync(join(project, 'inside-new.txt')),
        'outside/new.txt': existsSync(join(outside, 'new.txt')),
        'bash-inside.txt': bashInsideExists,
        'bash-outside.txt': bashOutsideExists,
      },
      agentReport: assistantText(run1.messages),
    },
    run2Deny: {
      result: resultOf(run2.messages),
      error: run2.error ?? null,
      canUseToolCallCount: run2.canUseToolCalls.length,
      denyMessageEchoed: denyEchoed,
      toolResults: toolResultText(run2.messages),
    },
    run3Wait: {
      result: resultOf(run3.messages),
      error: run3.error ?? null,
      hookTimeoutSetS: HOOK_TIMEOUT_S,
      hookWaitedMs: waitedMs,
      hookFinished: waitFinished,
      toolRanAfterWait: run3ToolOk,
      preToolUseCanWait,
    },
    suggestedFindings,
  };

  // ---------- sanitise fixture ----------
  const sanitise = (s: string): string => {
    const reps: [string, string][] = [
      [project, '/tmp/project'],
      [outside, '/tmp/outside'],
      [configDir, '/tmp/claude-config'],
      [homedir(), '/home/owner'],
    ];
    for (const [from, to] of reps) if (from) s = s.split(from).join(to);
    return s;
  };
  const fixture = sanitise(JSON.stringify(run1.messages, null, 2));
  mkdirSync(outDir, { recursive: true });
  const reportJson = JSON.stringify(report, null, 2);
  writeFileSync(join(outDir, 'report.json'), reportJson);
  if (fixture.includes(apiKey!)) {
    console.error('ABORT: the sanitised SDK messages still contain the API key value. Fixture NOT written.');
  } else {
    mkdirSync(dirname(fixturePath), { recursive: true });
    writeFileSync(fixturePath, fixture);
    console.error(`Wrote ${fixturePath}`);
  }
  console.log(reportJson);
  console.error(`Wrote ${join(outDir, 'report.json')}`);
}

try {
  await main();
} finally {
  rmSync(root, { recursive: true, force: true });
}
