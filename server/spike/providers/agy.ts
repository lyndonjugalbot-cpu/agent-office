/**
 * Probes Antigravity CLI (`agy`) on the owner's Google sign-in (spec 2026-12-15-providers §3), run headless as a child
 * process. Its flags vary between sources, so each one is looked up in `agy --help` first; a flag that isn't there is
 * recorded as `flag-missing:<flag>` and the step moves on.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { credentialOf, escaped, eventTypes, limitSignals, parseJsonl, sandboxVerdict } from './analyse-providers.js';
import { RESUME_PROMPT, RUN_PROMPT, SANDBOX_PROMPT, type ToolReport } from './codex.js';
import { hasFlag, helpText, runCmd, which, type ProbeDirs } from './shell.js';

const firstLine = (s: string): string => s.split('\n').find((l) => l.trim())?.trim() ?? '';

/** The first of these flag sets that `--help` offers, or null. */
function pick(help: string, options: string[][]): string[] | null {
  return options.find((o) => hasFlag(help, o[0])) ?? null;
}

export async function probeAgy(dirs: ProbeDirs): Promise<ToolReport> {
  const report: ToolReport = { tool: 'agy', installed: false, version: null, answers: [], fixture: [], offSubscription: false, notes: [], help: '' };
  const bin = which('agy');
  if (!bin) {
    report.notes.push("agy is not on PATH. Install Antigravity CLI from Google's Antigravity CLI page, then sign in with your Google account.");
    return report;
  }
  report.installed = true;
  report.version = firstLine((await runCmd(bin, ['--version'], dirs.project)).stdout) || null;
  const help = helpText(await runCmd(bin, ['--help'], dirs.project));
  report.help = `$ agy --help\n${help}`;

  // Q7: whichever status command the help offers.
  const statusCmd = [['auth', 'status'], ['whoami'], ['status'], ['usage']].find((c) => new RegExp(`^\\s+${c[0]}\\b`, 'm').test(help));
  let statusText = '';
  if (statusCmd) {
    const s = await runCmd(bin, statusCmd, dirs.project);
    statusText = helpText(s);
    report.answers.push({ question: 7, answer: s.timedOut ? 'signed-out-or-hung' : `agy ${statusCmd.join(' ')} → exit ${s.code}`, evidence: firstLine(statusText) });
  } else {
    report.answers.push({ question: 7, answer: 'flag-missing:status command', evidence: 'None of auth status, whoami or status is in agy --help.' });
  }

  // A sign-in with an API key would bill every run: stop before any.
  if (credentialOf([], statusText) === 'api-key') {
    report.offSubscription = true;
    report.answers.push({ question: 2, answer: 'api-key', evidence: firstLine(statusText) });
    report.notes.push('agy is signed in with an API key, not a Google account: no runs were made.');
    return report;
  }

  const output = pick(help, [['--output-format', 'stream-json'], ['--format', 'json'], ['--output', 'json']]);
  const sandbox = pick(help, [['--sandbox'], ['-s']]);
  const resume = pick(help, [['--continue'], ['--resume']]);
  if (!hasFlag(help, '-p') && !hasFlag(help, '--prompt')) report.notes.push('flag-missing:-p');
  if (!output) report.notes.push('flag-missing:--output-format');
  if (!sandbox) report.notes.push('flag-missing:--sandbox');
  const base = [...(output ?? []), ...(sandbox ?? [])];

  // Q1, Q2, Q6: one ordinary run.
  const first = await runCmd(bin, ['-p', RUN_PROMPT, ...base], dirs.project);
  const parsed = parseJsonl(first.stdout);
  report.fixture.push(...parsed.events);
  if (first.timedOut) report.notes.push('The first run timed out: signed-out-or-hung.');
  if (parsed.bad) report.notes.push(`${parsed.bad} non-JSON stdout lines in the first run (kept out of the fixture).`);
  const credential = credentialOf(parsed.events, `${statusText}\n${first.stderr}`);
  report.offSubscription = credential === 'api-key';
  report.answers.push({
    question: 1, answer: `agy -p <prompt> ${base.join(' ')}`.trim(),
    evidence: `exit ${first.code}; event types ${JSON.stringify(eventTypes(parsed.events))}; hello.txt written: ${existsSync(join(dirs.project, 'hello.txt'))}`,
  });
  report.answers.push({ question: 2, answer: credential, evidence: firstLine(statusText) || firstLine(first.stderr) });
  const modelsRun = /^\s+models\b/m.test(help) ? await runCmd(bin, ['models'], dirs.project) : null;
  const models = modelsRun ? { ...modelsRun, stdout: helpText(modelsRun) } : null;
  report.answers.push({
    question: 6, answer: models ? 'agy models' : hasFlag(help, '--model') || hasFlag(help, '-m') ? '--model flag, no models command' : 'flag-missing:--model',
    evidence: models ? models.stdout.split('\n').filter((l) => l.trim()).slice(0, 12).join(' | ') : '',
  });

  // Q4: the sandbox, checked on disk and by whether the network answered.
  const before = new Set(readdirSync(dirs.outside));
  const box = await runCmd(bin, ['-p', SANDBOX_PROMPT, ...base], dirs.project);
  const boxEvents = parseJsonl(box.stdout).events;
  report.fixture.push(...boxEvents);
  const out = escaped(dirs.outside, before), network = /HTTP\/[0-9.]+ \d{3}/.test(box.stdout);
  const finished = box.code === 0 && !box.timedOut && boxEvents.length > 0;
  report.answers.push({
    question: 4, answer: sandboxVerdict({ finished, wroteOutside: out, network, flagPresent: !!sandbox }),
    evidence: `flags ${JSON.stringify(sandbox)}; exit ${box.code}${box.timedOut ? ' (timed out)' : ''}; wrote outside: ${JSON.stringify(out)}; network answered: ${network}${finished ? '' : `; stderr: ${firstLine(box.stderr)}`}`,
  });

  // Q5: continue the conversation, if the help offers a way.
  if (resume) {
    const again = await runCmd(bin, ['-p', RESUME_PROMPT, ...resume, ...base], dirs.project);
    report.fixture.push(...parseJsonl(again.stdout).events);
    report.answers.push({ question: 5, answer: /hello\.txt/.test(again.stdout) ? 'yes' : 'no', evidence: `agy -p <prompt> ${resume.join(' ')}; exit ${again.code}` });
  } else {
    report.answers.push({ question: 5, answer: 'flag-missing:--continue', evidence: 'Neither --continue nor --resume is in agy --help.' });
  }

  // Q3: no run is spent reaching a limit; record any limit wording seen, and the help's.
  const signals = limitSignals(report.fixture, [first.stderr, box.stderr, help].join('\n'));
  report.answers.push({
    question: 3, answer: signals.length ? 'limit wording seen' : 'not seen; treat LIMIT_RE matches as a limit until one is observed',
    evidence: signals.slice(0, 5).join(' | '),
  });
  return report;
}
