/**
 * Providers tool check (spec 2026-12-15-providers §3 and §9, PR 1). Run by the owner, never by Claude: it uses a
 * little of the owner's ChatGPT and Google plans, through each tool's own sign-in (no API keys).
 *
 *   1. Install and sign in: `npm i -g @openai/codex` then `codex login`; Antigravity CLI (`agy`) and its Google sign-in.
 *   2. pnpm spike:providers          (--keep leaves the temp folders; --only codex|agy checks one tool)
 *
 * Writes spike/out/providers-report.md (git-ignored) and test/fixtures/providers/{codex,agy}-events.jsonl.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hasEmail, leaksSecret, makeSanitiser, scrubIds } from '../sanitise.js';
import { probeAgy } from './agy.js';
import { probeCodex, type ToolReport } from './codex.js';
import { makeDirs, type ProbeDirs } from './shell.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'out');
const fixtureDir = join(here, '..', '..', 'test', 'fixtures', 'providers');
const keep = process.argv.includes('--keep');
const EMAIL_ANY = /[\w.+-]+@[\w-]+\.[\w.-]+/g;

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const probes = ([['codex', probeCodex], ['agy', probeAgy]] as [ToolReport['tool'], (d: ProbeDirs) => Promise<ToolReport>][])
  .filter(([tool]) => !only || tool === only);
const sections: string[] = [];
const table: string[] = [];

for (const [tool, probe] of probes) {
  const dirs = makeDirs(tool);
  const clean = makeSanitiser({
    roots: [dirs.root], tmpDirs: [tmpdir(), realpathSync(tmpdir())], home: homedir(), username: userInfo().username,
  });
  // The report is local, but may be pasted: paths, usernames and any email are masked there too.
  const mask = (s: string): string => clean(s).replace(EMAIL_ANY, 'you@example.com');
  let r: ToolReport;
  try {
    r = await probe(dirs);
  } catch (e) {
    r = { tool, installed: true, version: null, answers: [], fixture: [], offSubscription: false, notes: [`The probe crashed: ${e instanceof Error ? e.message : String(e)}`], help: '' };
  }

  // The fixture: ids scrubbed, paths masked, then refused whole if anything secret or an email is left.
  let fixtureNote = 'no events';
  if (r.offSubscription) fixtureNote = 'not written: the run reported an API key, not the sign-in';
  else if (r.fixture.length) {
    const lines = r.fixture.map((e) => clean(JSON.stringify(scrubIds(e))));
    const all = lines.join('\n');
    if (leaksSecret(all)) fixtureNote = 'not written: something shaped like a token was left after scrubbing';
    else if (hasEmail(all)) fixtureNote = 'not written: an email address was left after scrubbing';
    else {
      mkdirSync(fixtureDir, { recursive: true });
      writeFileSync(join(fixtureDir, `${tool}-events.jsonl`), `${all}\n`);
      fixtureNote = `written: test/fixtures/providers/${tool}-events.jsonl (${lines.length} events)`;
    }
  }

  const answer = (q: number): string => r.answers.find((a) => a.question === q)?.answer ?? '-';
  table.push(`${tool.padEnd(6)} installed=${r.installed} signed-in=${answer(7)} | Q1 ${answer(1)} | Q2 ${answer(2)} | Q3 ${answer(3)} | Q4 ${answer(4)} | Q5 ${answer(5)} | Q6 ${answer(6)}`);
  sections.push(mask([
    `## ${tool}${r.version ? ` (${r.version})` : ''}`,
    `Installed: ${r.installed}. Off subscription: ${r.offSubscription}. Fixture: ${fixtureNote}.`,
    '',
    ...[...r.answers].sort((a, b) => a.question - b.question).map((a) => `- **Q${a.question}:** ${a.answer}${a.evidence ? `\n  - ${a.evidence}` : ''}`),
    '',
    ...(r.notes.length ? ['Notes:', ...r.notes.map((n) => `- ${n}`), ''] : []),
    '<details><summary>Help text</summary>', '', '```', r.help, '```', '</details>', '',
  ].join('\n')));

  if (keep) console.log(`${tool}: kept ${dirs.root}`);
  else rmSync(dirs.root, { recursive: true, force: true });
}

mkdirSync(outDir, { recursive: true });
const reportPath = join(outDir, 'providers-report.md');
writeFileSync(reportPath, `# Providers tool check\n\nQuestions: spec 2026-12-15-providers §3.\n\n${sections.join('\n')}`);
console.log(table.join('\n'));
console.log(`\nReport: ${reportPath}`);
