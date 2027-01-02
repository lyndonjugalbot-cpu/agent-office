import type { ChangedFile, PullDetail } from '../github/client.js';
import { named, quoted } from './quote.js';

/** As much as an agent can read in one go: its reading tool stops at 25,000 tokens. */
export const PART_CHARS = 40_000;
/** With more parts than this, the agent is told to choose: a run has 60 steps. */
export const PARTS_READABLE = 40;
export const CHANGES_MAX_CHARS = 5_000_000;
/** GitHub's comparison of two versions never lists more files. */
const COMPARE_FILES = 300;

/** The part that holds a file's changes, or why none does. `none`: nothing changed in it, as when it only moved. */
export type Where = number | 'not_shown' | 'too_much' | 'none';
/** What isn't in `code/`, by why. */
export interface LeftOut { links: number; media: number; big: number; more: number; other: number }

const diff = (f: ChangedFile): string => [
  `diff --git ${named(`a/${f.was ?? f.path}`)} ${named(`b/${f.path}`)}`,
  `--- ${f.status === 'added' ? '/dev/null' : named(`a/${f.was ?? f.path}`)}`,
  `+++ ${f.status === 'removed' ? '/dev/null' : named(`b/${f.path}`)}`,
  f.patch, '',
].join('\n');

/** The diff files, split between changed files, and for each of those the one it is in or why it isn't there. */
export function changeParts(files: ChangedFile[], max = CHANGES_MAX_CHARS): { parts: string[]; where: Map<string, Where> } {
  const parts: string[] = [];
  const where = new Map<string, Where>();
  let total = 0;
  for (const f of files) {
    if (f.patch === null) {
      where.set(f.path, f.was !== null && f.additions + f.deletions === 0 ? 'none' : 'not_shown');
      continue;
    }
    const text = diff(f);
    if (total + text.length > max) {
      where.set(f.path, 'too_much');
      continue;
    }
    total += text.length;
    const last = parts.length - 1;
    if (last >= 0 && parts[last]!.length + text.length <= PART_CHARS) parts[last] += text;
    else parts.push(text);
    where.set(f.path, parts.length);
  }
  return { parts, where };
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function fileLine(f: ChangedFile, where: Where | undefined): string {
  const what = f.was === null ? f.status : `${f.status} from ${named(f.was)}`;
  const lines = `+${f.additions} -${f.deletions}`;
  const at = typeof where === 'number' ? `${lines}, in changes-${where}.diff`
    : where === 'none' ? 'no lines changed'
    : where === 'too_much' ? `${lines}, its changes were left out because there were too many in all`
    : `${lines}, GitHub doesn't show its changes`;
  return `- ${named(f.path)}: ${what}, ${at}`;
}

function leftOut(l: LeftOut): string | null {
  const all = [
    l.links && count(l.links, 'link'),
    l.media && count(l.media, "image or other file that isn't text", "images and other files that aren't text"),
    l.big && `${count(l.big, 'file')} over 1 MB`,
    l.more && `${count(l.more, 'file')} beyond the limit`,
    l.other && `${count(l.other, 'file')} with a name that can't be used here`,
  ].filter(Boolean);
  return all.length > 0 ? `Left out of code/: ${all.join(', ')}.` : null;
}

/**
 * What the agent reads first. The author's own words come last, so nothing in them can pass for a line of the app's.
 * `sha`: the version in the folder. `earlier`: the pull request has a newer one.
 */
export function pullRequestFile(o: {
  pull: PullDetail; repo: string; sha: string; files: ChangedFile[]; where: ReadonlyMap<string, Where>; parts: number; left: LeftOut; earlier: boolean;
}): string {
  const { pull, files } = o;
  const added = files.reduce((n, f) => n + f.additions, 0);
  const removed = files.reduce((n, f) => n + f.deletions, 0);
  const notes = [
    o.earlier && `The pull request has changed since. This is the version you reviewed, compared with the base branch.${
      files.length >= COMPARE_FILES ? ` GitHub shows at most ${COMPARE_FILES} changed files for that, so some may be missing.` : ''}`,
    !o.earlier && pull.changedFiles > files.length && `GitHub listed ${files.length} of its ${pull.changedFiles} changed files.`,
    o.parts > PARTS_READABLE
      && `There are ${o.parts} change files, more than you can read in one review. Choose the most important ones, and say in the review what you didn't read.`,
    leftOut(o.left),
  ].filter(Boolean);
  return [
    `# Pull request #${pull.number} in ${o.repo}`, '',
    `Title: ${quoted(pull.title)}`,
    `Author: ${named(pull.author)}`,
    `From ${named(pull.head)} into ${named(pull.base)}`,
    `Version: ${o.sha}`, '',
    `${count(files.length, 'changed file')}, ${count(added, 'line')} added, ${removed} removed.`, '',
    ...notes.flatMap((n) => [n, '']),
    '## Changed files', '',
    ...(files.length > 0 ? files.map((f) => fileLine(f, o.where.get(f.path))) : ['None.']), '',
    "## Description, in the author's words", '',
    pull.body.trim() || 'No description.', '',
  ].join('\n');
}
