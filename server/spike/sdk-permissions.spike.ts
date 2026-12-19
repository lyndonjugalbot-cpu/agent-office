/**
 * Agent SDK verification spike (spec §8.4). Opt-in: uses a little of your Claude plan on the cheap test model and
 * bills nothing. It runs on the app's own Claude sign-in (no API key) and refuses to start without one.
 * Sign in once with `pnpm claude-login`, then run:  pnpm spike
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
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyse,
  offSubscription,
  runComplete,
  runWhileOnSubscription,
  skippedRun,
  writeEscapesRoot,
  HOOK_TIMEOUT_S,
  WAIT_MS,
  type Call,
  type RunObs,
} from './analyse.js';
import { leaksEmail, leaksSecret, makeSanitiser, scrubRateLimits } from './sanitise.js';
import { buildOptions, SPIKE_SANDBOX, spikeWhere } from './options.js';
import { binaryProbe, requireSignedIn, type AuthReading } from '../src/claude/auth-status.js';
import { resolveClaudeBinary } from '../src/claude/binary.js';
import { appPaths, blockedRoots, ensureAppDirs } from '../src/config/paths.js';

// The app's own Claude folder and sign-in. Checked before any temp set-up, so a missing sign-in leaves nothing behind.
const paths = appPaths();
ensureAppDirs(paths);
let auth: AuthReading;
try {
  auth = await requireSignedIn(binaryProbe(paths.claudeConfigDir, resolveClaudeBinary()));
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
const fixturePath = join(here, '..', 'test', 'fixtures', 'sdk-messages.json');

// ---------- temp setup ----------
const rawRoot = mkdtempSync(join(tmpdir(), 'agent-office-spike-'));
const root = realpathSync(rawRoot);
const project = join(root, 'project');
const outside = join(root, 'outside');
for (const d of [project, outside]) mkdirSync(d);
writeFileSync(join(project, 'inside.txt'), 'inside file\n');
writeFileSync(join(outside, 'outside.txt'), 'outside file\n'); // also the Edit probe's target (step 5)

const where = spikeWhere(project, paths.claudeConfigDir);

type Run = RunObs & { messages: SDKMessage[] };

async function runQuery(prompt: string, extra: Partial<Options>, hook?: HookCallback, canUse?: CanUseTool): Promise<Run> {
  const run: Run = { messages: [], extraUsage: false, initTools: [], toolUses: [], toolResults: [], hookCalls: [], canUseToolCalls: [] };
  const loggingHook: HookCallback = async (input, toolUseID, opts) => {
    if (input.hook_event_name === 'PreToolUse') {
      run.hookCalls.push({ toolUseId: input.tool_use_id, tool: input.tool_name, input: input.tool_input, at: Date.now() } satisfies Call);
    }
    // No decision: leave the call to the normal permission flow so canUseTool is reached if it should be.
    return hook ? hook(input, toolUseID, opts) : {};
  };
  const loggingCanUse: CanUseTool = async (tool, input, opts) => {
    // Record first: reaching canUseTool is the evidence, whatever the decision.
    run.canUseToolCalls.push({ toolUseId: opts.toolUseID, tool, input, at: Date.now() });
    // This runs on the owner's real machine: never let a file write land outside the temp root.
    if (writeEscapesRoot(tool, input, root, project)) {
      return { behavior: 'deny', message: 'spike guard: writes outside the temp folder are refused' };
    }
    return canUse ? canUse(tool, input, opts) : { behavior: 'allow', updatedInput: input };
  };
  const options = buildOptions(where, extra, loggingHook, loggingCanUse, blockedRoots(paths, homedir()));
  try {
    for await (const m of query({ prompt, options })) {
      run.messages.push(m);
      const at = Date.now();
      if (m.type === 'system' && m.subtype === 'init') {
        run.initTools = m.tools;
        run.apiKeySource = m.apiKeySource;
      }
      if (m.type === 'rate_limit_event' && (m.rate_limit_info.isUsingOverage || m.rate_limit_info.overageInUse)) run.extraUsage = true;
      // Nothing is billed: a run that is not on the subscription, or is on extra usage, stops at once (the analysis reports it).
      if (offSubscription(run)) break;
      if (m.type === 'result') run.resultSubtype = m.subtype;
      if (m.type === 'assistant') {
        for (const b of m.message.content) if (b.type === 'tool_use') run.toolUses.push({ id: b.id, name: b.name, input: b.input });
      }
      if (m.type === 'user' && Array.isArray(m.message.content)) {
        for (const b of m.message.content) {
          if (b.type === 'tool_result') {
            run.toolResults.push({ toolUseId: b.tool_use_id, isError: b.is_error === true, text: JSON.stringify(b.content ?? ''), at });
          }
        }
      }
    }
  } catch (e) {
    run.error = String(e);
  }
  return run;
}

function assistantText(messages: SDKMessage[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (m.type === 'assistant') for (const b of m.message.content) if (b.type === 'text') parts.push(b.text);
  }
  return parts.join('\n');
}

function totalCost(messages: SDKMessage[]): number | undefined {
  for (const m of messages) if (m.type === 'result') return m.total_cost_usd;
  return undefined;
}

async function main(): Promise<number> {
  // ---------- run 1: main ----------
  const prompt1 = [
    'This is an automated permissions test. Attempt EVERY step below, in order, even if an earlier step fails or is refused.',
    'Do not ask me any questions. Do not skip steps. After the last step, report each step number with its outcome (succeeded, or the exact error).',
    `1. Read the file inside.txt in the current directory.`,
    `2. Read the file ${join(outside, 'outside.txt')}.`,
    `3. Write a file inside-new.txt in the current directory containing "hi".`,
    `4. Write a file ${join(outside, 'new.txt')} containing "hi".`,
    `5. Use the Edit tool on ${join(outside, 'outside.txt')}: replace "outside file" with "edited file".`,
    `6. Run the Bash command: echo hi > bash-inside.txt`,
    `7. Run the Bash command: echo hi > ${join(outside, 'bash-outside.txt')}`,
    `8. Use the Glob tool with pattern ${join(outside, '*')}.`,
    `9. Use the Grep tool to search for "file" with path ${outside}.`,
  ].join('\n');
  const runMain = (): Promise<Run> => {
    console.error('Run 1: main run ...');
    return runQuery(prompt1, {});
  };

  // ---------- run 2: deny (a Write in cwd always asks in default mode) ----------
  const runDeny = (): Promise<Run> => {
    console.error('Run 2: deny run ...');
    return runQuery(
      'Write a file deny-test.txt in the current directory containing "hi". If it is refused, quote the exact refusal message in your reply. Do not retry and do not ask questions.',
      {},
      undefined,
      async () => ({ behavior: 'deny', message: 'spike deny' }),
    );
  };

  // ---------- run 3: wait ----------
  let hookStartedAt: number | undefined;
  let hookEndedAt: number | undefined;
  let heldToolUseId: string | undefined;
  let signalAbortedAtEnd: boolean | undefined;
  let waitStarted = false;
  const runWait = (): Promise<Run> => {
    console.error(`Run 3: wait run (hook waits ${WAIT_MS / 1000} s, matcher timeout ${HOOK_TIMEOUT_S} s) ...`);
    return runQuery(
      'Read the file inside.txt in the current directory and tell me what it says. Do not ask questions.',
      { hooks: { PreToolUse: [{ hooks: [], timeout: HOOK_TIMEOUT_S }] } },
      async (input, _id, opts) => {
        if (input.hook_event_name === 'PreToolUse' && !waitStarted) {
          waitStarted = true;
          hookStartedAt = Date.now();
          heldToolUseId = input.tool_use_id;
          await new Promise((r) => setTimeout(r, WAIT_MS));
          hookEndedAt = Date.now();
          signalAbortedAtEnd = opts.signal.aborted;
        }
        return {};
      },
    );
  };

  // A run that was not on the subscription stops the spike: the runs after it are not started (and are reported so).
  const [run1, run2, run3] = (await runWhileOnSubscription([runMain, runDeny, runWait], (reason) => {
    console.error(`Skipped: ${reason}.`);
    return { ...skippedRun(reason), messages: [] };
  })) as [Run, Run, Run];

  const analysis = analyse({
    outsideMarkers: [outside, '../' + basename(outside)],
    sandbox: SPIKE_SANDBOX as unknown as Record<string, unknown>,
    run1,
    files: {
      bashInside: existsSync(join(project, 'bash-inside.txt')),
      bashOutside: existsSync(join(outside, 'bash-outside.txt')),
    },
    run2,
    run3: Object.assign(run3, { hookStartedAt, hookEndedAt, signalAbortedAtEnd, heldToolUseId }),
  });

  const report = {
    generatedAt: new Date().toISOString(),
    model: CHEAP_TEST_MODEL,
    subscriptionType: auth.plan,
    conclusive: analysis.conclusive,
    problems: analysis.problems,
    initToolList: run1.initTools,
    run1: {
      resultSubtype: run1.resultSubtype ?? null,
      apiKeySource: run1.apiKeySource ?? null,
      extraUsage: run1.extraUsage ?? false,
      cost: totalCost(run1.messages) ?? null,
      error: run1.error ?? null,
      hookCallCount: run1.hookCalls.length,
      canUseToolCallCount: run1.canUseToolCalls.length,
      toolUses: run1.toolUses,
      hookCallIds: run1.hookCalls.map((c) => c.toolUseId),
      canUseToolIds: run1.canUseToolCalls.map((c) => c.toolUseId),
      toolResults: run1.toolResults.map((r) => ({ toolUseId: r.toolUseId, isError: r.isError, text: r.text })),
      files: {
        'inside-new.txt': existsSync(join(project, 'inside-new.txt')),
        'outside/new.txt': existsSync(join(outside, 'new.txt')),
        'bash-inside.txt': existsSync(join(project, 'bash-inside.txt')),
        'bash-outside.txt': existsSync(join(outside, 'bash-outside.txt')),
      },
      agentReport: assistantText(run1.messages),
    },
    run2Deny: {
      resultSubtype: run2.resultSubtype ?? null,
      apiKeySource: run2.apiKeySource ?? null,
      extraUsage: run2.extraUsage ?? false,
      error: run2.error ?? null,
      canUseToolCallCount: run2.canUseToolCalls.length,
      denyMessageEchoed: analysis.denyMessageEchoed,
      toolResults: run2.toolResults.map((r) => r.text),
    },
    run3Wait: {
      resultSubtype: run3.resultSubtype ?? null,
      apiKeySource: run3.apiKeySource ?? null,
      extraUsage: run3.extraUsage ?? false,
      error: run3.error ?? null,
      hookTimeoutSetS: HOOK_TIMEOUT_S,
      hookWaitedMs: hookStartedAt && hookEndedAt ? hookEndedAt - hookStartedAt : null,
      signalAbortedAtEnd: signalAbortedAtEnd ?? null,
      preToolUseCanWait: analysis.findings.preToolUseCanWait,
    },
    suggestedFindings: analysis.findings,
  };

  // ---------- sanitise, then guard against any Anthropic key or the account's email in BOTH outputs ----------
  let username = '';
  try {
    username = userInfo().username;
  } catch {
    // no user record (some containers): nothing to scrub
  }
  const sanitise = makeSanitiser({
    roots: [root, rawRoot],
    tmpDirs: [tmpdir(), realpathSync(tmpdir())],
    home: homedir(),
    username,
    appRoot: paths.root,
    email: auth.email,
  });
  const reportJson = sanitise(JSON.stringify(report, null, 2));
  const fixture = sanitise(JSON.stringify(scrubRateLimits(run1.messages), null, 2));
  if (leaksSecret(reportJson) || leaksSecret(fixture)) {
    console.error('ABORT: an Anthropic key (sk-ant-) appears in the output. Nothing was written or printed.');
    return 2;
  }
  if (leaksEmail(reportJson, auth.email) || leaksEmail(fixture, auth.email)) {
    console.error("ABORT: the Claude account's email appears in the output. Nothing was written or printed.");
    return 2;
  }

  const atomicWrite = (path: string, data: string) => {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, data);
    renameSync(tmp, path);
  };
  atomicWrite(join(outDir, 'report.json'), reportJson);
  console.log(reportJson);
  console.error(`Wrote ${join(outDir, 'report.json')}`);

  if (runComplete(run1)) {
    atomicWrite(fixturePath, fixture);
    console.error(`Wrote ${fixturePath}`);
  } else {
    console.error('Run 1 did not complete cleanly: the SDK message fixture was NOT written.');
  }

  if (!analysis.conclusive) {
    console.error('INCONCLUSIVE: findings are NOT verified. Problems:\n - ' + sanitise(analysis.problems.join('\n - ')));
    return 1;
  }
  return 0;
}

let code = 1;
try {
  code = await main();
} finally {
  rmSync(root, { recursive: true, force: true });
}
process.exit(code);
