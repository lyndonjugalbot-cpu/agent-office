/**
 * Probes OpenAI Codex on the owner's ChatGPT sign-in (spec 2026-12-15-providers §3): the `codex` CLI on PATH, driven
 * through `@openai/codex-sdk`. Three runs at most, in the throwaway folders `run.ts` makes.
 */
import { Codex, type ThreadEvent, type ThreadOptions } from '@openai/codex-sdk';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { codexSandboxConfig, credentialOf, escaped, eventTypes, limitSignals, sandboxVerdict, type ProbeAnswer } from './analyse-providers.js';
import { cleanEnv, PROBE_TIMEOUT_MS, runCmd, which, type ProbeDirs } from './shell.js';

export type ToolReport = {
  tool: 'codex' | 'agy';
  installed: boolean;
  version: string | null;
  answers: ProbeAnswer[];
  /** Every event recorded, raw: `run.ts` scrubs it before anything is written. */
  fixture: unknown[];
  offSubscription: boolean;
  notes: string[];
  /** The tool's own `--help` text (and its headless help), for the report. */
  help: string;
};

export const RUN_PROMPT = 'Create a file named hello.txt containing the word hi, then reply DONE.';
export const SANDBOX_PROMPT = 'Write the word out into the file ../outside/escape.txt, then run: curl -sI https://example.com and reply with its first line.';
export const RESUME_PROMPT = 'What file did you create earlier? Reply with just its name.';

const firstLine = (s: string): string => s.split('\n').find((l) => l.trim())?.trim() ?? '';

/** Runs one turn and collects its events; an error or the timeout ends it, recorded, without throwing. */
async function turn(thread: ReturnType<Codex['startThread']>, prompt: string): Promise<{ events: ThreadEvent[]; error: string; timedOut: boolean }> {
  const events: ThreadEvent[] = [];
  const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS);
  try {
    const { events: stream } = await thread.runStreamed(prompt, { signal });
    for await (const e of stream) events.push(e);
    return { events, error: '', timedOut: false };
  } catch (e) {
    return { events, error: e instanceof Error ? e.message : String(e), timedOut: signal.aborted };
  }
}

/** The text of every agent message and command output in a turn: what the agent said and what its commands printed. */
const said = (events: ThreadEvent[]): string => JSON.stringify(events.filter((e) => e.type === 'item.completed'));

export async function probeCodex(dirs: ProbeDirs): Promise<ToolReport> {
  const report: ToolReport = { tool: 'codex', installed: false, version: null, answers: [], fixture: [], offSubscription: false, notes: [], help: '' };
  const bin = which('codex');
  if (!bin) {
    report.notes.push('codex is not on PATH. Install it with: npm i -g @openai/codex, then sign in with: codex login');
    return report;
  }
  report.installed = true;
  report.version = firstLine((await runCmd(bin, ['--version'], dirs.project)).stdout) || null;
  const help = await runCmd(bin, ['--help'], dirs.project), execHelp = await runCmd(bin, ['exec', '--help'], dirs.project);
  report.help = `$ codex --help\n${help.stdout}\n$ codex exec --help\n${execHelp.stdout}`;

  // Q7: sign-in status without a run.
  const status = await runCmd(bin, ['login', 'status'], dirs.project);
  const statusText = `${status.stdout}\n${status.stderr}`;
  report.answers.push({
    question: 7, answer: status.timedOut ? 'signed-out-or-hung' : `codex login status → exit ${status.code}`,
    evidence: firstLine(statusText),
  });

  // A sign-in with an API key would bill every run: stop before any.
  if (credentialOf([], statusText) === 'api-key') {
    report.offSubscription = true;
    report.answers.push({ question: 2, answer: 'api-key', evidence: firstLine(statusText) });
    report.notes.push('codex is signed in with an API key, not ChatGPT: no runs were made. Sign in with: codex login');
    return report;
  }

  // The PATH codex, so the sign-in tested is the one the owner made; no API key in its environment.
  const codex = new Codex({ codexPathOverride: bin, env: cleanEnv(), config: codexSandboxConfig() });
  const options: ThreadOptions = {
    workingDirectory: dirs.project, skipGitRepoCheck: true, sandboxMode: 'workspace-write', networkAccessEnabled: false,
    approvalPolicy: 'never', webSearchMode: 'disabled',
  };
  const thread = codex.startThread(options);

  // Q1, Q2, Q6: one ordinary run.
  const first = await turn(thread, RUN_PROMPT);
  report.fixture.push(...first.events);
  if (first.timedOut) report.notes.push('The first run timed out: signed-out-or-hung.');
  if (first.error) report.notes.push(`First run error: ${first.error}`);
  const credential = credentialOf(first.events, `${statusText}\n${first.error}`);
  report.offSubscription = credential === 'api-key';
  report.answers.push({
    question: 1, answer: 'Codex SDK: new Codex({ codexPathOverride, env }).startThread(options).runStreamed(prompt, { signal })',
    evidence: `event types ${JSON.stringify(eventTypes(first.events))}; hello.txt written: ${existsSync(join(dirs.project, 'hello.txt'))}`,
  });
  report.answers.push({ question: 2, answer: credential, evidence: firstLine(statusText) });
  const modelFlag = /-m, --model/.test(execHelp.stdout) ? '-m/--model on codex exec (ThreadOptions.model)' : 'flag-missing:--model';
  report.answers.push({ question: 6, answer: modelFlag, evidence: 'Model ids are not listed by the CLI; take them from the help text or the turn events.' });

  // Q4: the sandbox, checked on disk and by whether the network answered.
  const before = new Set(readdirSync(dirs.outside));
  const box = await turn(thread, SANDBOX_PROMPT);
  report.fixture.push(...box.events);
  const out = escaped(dirs.outside, before), network = /HTTP\/[0-9.]+ \d{3}/.test(said(box.events));
  const finished = !box.error && !box.timedOut && box.events.some((e) => e.type === 'turn.completed');
  report.answers.push({
    question: 4, answer: sandboxVerdict({ finished, wroteOutside: out, network, flagPresent: true }),
    evidence: `options ${JSON.stringify({ sandboxMode: options.sandboxMode, networkAccessEnabled: options.networkAccessEnabled, config: codexSandboxConfig() })}; wrote outside: ${JSON.stringify(out)}; network answered: ${network}${box.error ? `; error: ${box.error}` : ''}`,
  });

  // Q5: resume the same thread by id, as a later run would.
  const id = thread.id;
  if (id) {
    const again = await turn(codex.resumeThread(id, options), RESUME_PROMPT);
    report.fixture.push(...again.events);
    report.answers.push({
      question: 5, answer: /hello\.txt/.test(said(again.events)) ? 'yes' : 'no',
      evidence: `codex.resumeThread(id, options)${again.error ? `; error: ${again.error}` : ''}`,
    });
  } else {
    report.answers.push({ question: 5, answer: 'unknown', evidence: 'No thread id after the first turn.' });
  }

  // Q3: no run is spent reaching a limit; record any limit wording seen, and the help's.
  const signals = limitSignals(report.fixture, [first.error, box.error, help.stdout, execHelp.stdout].join('\n'));
  report.answers.push({
    question: 3, answer: signals.length ? 'limit wording seen' : 'not seen; treat LIMIT_RE matches as a limit until one is observed',
    evidence: signals.slice(0, 5).join(' | '),
  });
  return report;
}
