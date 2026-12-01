import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'shell-quote';
import { candidatesOf, colonParts, commaParts } from './bash/candidates.js';
import { analyze, ASSIGN, RISKY_VARS, type Signals } from './bash/commands.js';
import { expandGlob } from './bash/glob.js';
import { blockedResult, firstBlocked } from './blocked.js';
import { isInside, resolvePath, resolvePaths, UNRESOLVABLE } from './paths.js';
import type { Classification, GateContext } from './types.js';

/**
 * Bash rules 1 and 5-10 of spec §8.1. When in doubt, this asks.
 *
 * Known residuals: these are not modelled here and are covered only by the sandbox and by `bashDefault` (ask
 * until the spike shows the sandbox enforces writes):
 * - interpreter one-liners that reach files or run commands themselves (`python3 -c`, `node -e`, `perl -e`,
 *   `osascript -e`, `awk 'BEGIN { system(...) }'`);
 * - commands that follow symlinks while recursing (`grep -R`, `cp -rL`, `rsync -L`, `find -L`), which can reach a
 *   blocked root through a link deeper in the tree than any path argument names;
 * - the fixed-cwd assumption: every call is classified as starting in the project root, which holds only because
 *   the Claude engine (Task 12) sets CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR;
 * - the owner's shell aliases and functions, which can give any command word a different meaning.
 */

const MAX_CWDS = 16;

const BRACE_EXPANSION = /\{[^{}]*(,|\.\.)[^{}]*\}/;
const CMD_SEPARATORS = new Set(['&&', '||', ';', '|', '&']);
const REDIRECTS = new Set(['>', '>>', '<', '&>', '&>>', '>|', '<>']);
const FD_DUP = new Set(['>&', '<&']);
/** Exact-string redirection targets that are never a file the agent could damage (R19). */
const SAFE_SINKS = new Set(['/dev/null', '/dev/stdout', '/dev/stderr']);

interface Word {
  s: string;
  glob: boolean;
}

export const summarize = (cmd: string) => (cmd.length > 200 ? `${cmd.slice(0, 200)}…` : cmd);

/** Detects unbalanced quotes (shell-quote is lenient about them) and unquoted line breaks. */
function scanQuotes(raw: string): { unbalanced: boolean; lineBreak: boolean; oddHash: boolean } {
  let q = '';
  let lineBreak = false;
  let oddHash = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i] as string;
    if (q === "'") {
      if (ch === "'") q = '';
    } else if (q === '"') {
      if (ch === '\\') i++;
      else if (ch === '"') q = '';
    } else if (ch === '\\') {
      if (i + 1 >= raw.length) return { unbalanced: true, lineBreak, oddHash };
      if (raw[i + 1] === '\n' || raw[i + 1] === '\r') lineBreak = true;
      i++;
    } else if (ch === "'" || ch === '"') {
      q = ch;
    } else if (ch === '#' && i > 0 && !/[\s;&|()]/.test(raw[i - 1] as string)) {
      // shell-quote starts a comment here, but a shell only does so at the start of a word.
      oddHash = true;
    } else if (ch === '\n' || ch === '\r') {
      lineBreak = true;
    }
  }
  return { unbalanced: q !== '', lineBreak, oddHash };
}

function isSymlink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function processCommand(
  words: Word[],
  targets: Word[],
  state: { cwds: string[]; cdSeen?: boolean },
  sig: Signals,
  ctx: GateContext,
  piped: boolean,
): void {
  const cwds = state.cwds;
  const raws: string[] = [];
  const blockOnly: string[] = [];
  const expandInto = (pattern: string) => {
    const segs = pattern.split('/');
    const first = segs.findIndex((s) => /[*?[{]/.test(s));
    if (segs.slice(first + 1).includes('..')) sig.r5 ??= 'A glob followed by .. cannot be checked.';
    for (const cwd of cwds) {
      const ex = expandGlob(pattern, cwd, ctx.home);
      if (ex === undefined) sig.r5 ??= 'A glob with **, an unusual [...] bracket or too many matches cannot be checked.';
      else raws.push(...ex);
    }
  };
  const add = (w: Word, forced: boolean) => {
    if (w.glob) {
      raws.push(w.s);
      if (/\{/.test(w.s) || /[*?[]/.test(w.s)) expandInto(w.s);
      return;
    }
    // shell-quote leaves bracket-only globs (and anything quoted) as plain strings: any `[` with a later `]`
    // may be a glob (R26), so over-expand them.
    if (!w.s.startsWith('-') && /\[.*\]/.test(w.s)) expandInto(w.s);
    // ~user, ~+ and ~- also expand after = or : inside a word (zsh, and bash in assignments).
    if (/(^|[=:])~[^/]/.test(w.s)) sig.r5 ??= 'A ~user, ~+ or ~- path cannot be checked.';
    const cands = candidatesOf(w.s, forced, () => {
      sig.r5 ??= 'A file: URL with a remote host or bad escapes cannot be checked.';
    });
    raws.push(...cands);
    blockOnly.push(...colonParts(w.s, cands), ...commaParts(w.s, cands));
    if (BRACE_EXPANSION.test(w.s) && (cands.length > 0 || w.s.includes('..'))) sig.r5 ??= 'A brace expansion cannot be checked.';
    if (cands.length === 0 && !w.s.startsWith('-') && w.s !== '' && !w.s.includes('\0')) {
      for (const cwd of cwds) if (isSymlink(path.join(cwd, w.s))) raws.push(w.s);
    }
  };

  const plain = words.map((w) => w.s);
  for (const s of plain) if (RISKY_VARS.test(s) || /^npm_config_[^=]*=/i.test(s)) sig.r5 ??= 'Setting HOME, PWD, PATH, GIT_*, EDITOR, PAGER, LD_* or similar variables can run code or change paths.';
  for (const t of targets) add(t, true);

  let ci = 0;
  while (ci < words.length && ASSIGN.test((words[ci] as Word).s)) ci++;
  const cmdWord = words[ci];
  let cdTarget: Word | undefined;
  let cdNoArg = false;
  if (cmdWord !== undefined) {
    if (cmdWord.glob) sig.r5 ??= 'The command name is a glob.';
    analyze(plain, sig, false, piped);
    if (path.basename(cmdWord.s).toLowerCase() === 'cd' && cmdWord.s === 'cd') {
      // Options only count before the first other argument (zsh reads a later -P as a second argument).
      let k = ci + 1;
      while (k < words.length && /^-[LPe@]+$/.test((words[k] as Word).s)) k++;
      if (words[k]?.s === '--') k++;
      const args = words.slice(k);
      if (args[0] === undefined) cdNoArg = true;
      else if (args[0].s === '-') sig.r5 ??= 'cd - goes to an unknown previous folder.';
      else if (args.length > 1) sig.r5 ??= 'cd with two arguments substitutes text in the working folder path.';
      else if (/^[-+]/.test(args[0].s)) sig.r5 ??= 'A cd option or directory-stack entry cannot be tracked.';
      else if (args[0].glob || /[*?[]/.test(args[0].s)) sig.r5 ??= 'A cd target with a glob cannot be tracked.';
      else cdTarget = args[0];
      state.cdSeen = true;
    }
  }
  for (const w of words) add(w, w === cdTarget);

  // Resolve every candidate under every possible cwd (a cd may or may not have taken effect).
  for (const cwd of cwds) {
    for (const raw of raws) {
      const res = resolvePaths(raw, { cwd, home: ctx.home });
      sig.blocked ??= firstBlocked(res, ctx);
      if (res.some((p) => !isInside(p, ctx.projectRoot))) sig.r9 = true;
    }
    for (const raw of blockOnly) sig.blocked ??= firstBlocked(resolvePaths(raw, { cwd, home: ctx.home }), ctx);
  }

  if (cdNoArg || cdTarget !== undefined) {
    const next = new Set(cwds);
    for (const cwd of cwds) {
      const raw = cdTarget === undefined ? '~' : cdTarget.s;
      if (cdNoArg) sig.r9 = true;
      for (const p of resolvePaths(raw, { cwd, home: ctx.home })) {
        if (p === UNRESOLVABLE) sig.r5 ??= 'A cd target cannot be resolved.';
        else next.add(p);
      }
      const phys = resolvePath(raw, { cwd, home: ctx.home });
      if (phys !== UNRESOLVABLE) next.add(phys);
    }
    if (next.size > MAX_CWDS) sig.r5 ??= 'Too many possible working folders to track.';
    else state.cwds = [...next];
  }
}

/** Classify a Bash command (spec §8.1 rules 1 and 5-10). Pure apart from reading the filesystem. */
export function classifyBash(command: string, ctx: GateContext): Classification {
  const cmd = summarize(command);
  const sig: Signals = { r6: false, r7: false, r8: false, r9: false };

  const q = scanQuotes(command);
  if (q.unbalanced) sig.r5 = 'The command has an unbalanced quote.';
  else if (q.lineBreak) sig.r5 = 'The command has a line break that separates commands.';
  else if (q.oddHash) sig.r5 = 'A # inside a word hides the rest of the line from the parser.';
  else if (/[`]|\$\(|\$['"]/.test(command)) sig.r5 = 'The command uses backticks, $( ) or $\'…\' quoting.';

  let usedPwd = false;
  let entries: ReturnType<typeof parse> | undefined;
  try {
    entries = parse(command, (name) => (name === 'HOME' ? ctx.home : name === 'PWD' ? ((usedPwd = true), ctx.cwd) : `$${name}`));
  } catch {
    sig.r5 ??= 'The command does not parse.';
  }

  if (entries !== undefined) {
    const state: { cwds: string[]; cdSeen?: boolean } = { cwds: [ctx.cwd] };
    let words: Word[] = [];
    let targets: Word[] = [];
    let pendingRedirect = false;
    let pendingDup = false;
    let piped = false;
    const flush = () => {
      if (pendingRedirect) sig.r5 ??= 'A redirection has no target.';
      pendingRedirect = false;
      pendingDup = false;
      if (words.length > 0 || targets.length > 0) processCommand(words, targets, state, sig, ctx, piped);
      piped = false;
      words = [];
      targets = [];
    };
    for (const e of entries) {
      if (typeof e === 'string' || (typeof e === 'object' && 'op' in e && e.op === 'glob')) {
        const w: Word = typeof e === 'string' ? { s: e, glob: false } : { s: (e as { pattern: string }).pattern, glob: true };
        if (w.s.includes('$')) sig.r5 ??= 'The command uses a variable that cannot be resolved.';
        if (pendingRedirect) {
          const isFd = pendingDup && !w.glob && /^(\d+|-)$/.test(w.s);
          if (!isFd && !(!w.glob && SAFE_SINKS.has(w.s))) targets.push(w);
        } else words.push(w);
        pendingRedirect = false;
        pendingDup = false;
      } else if ('comment' in e) {
        continue;
      } else if ('op' in e) {
        const op = e.op as string;
        if (CMD_SEPARATORS.has(op)) {
          flush();
          piped = op === '|';
        } else if (REDIRECTS.has(op) || FD_DUP.has(op)) {
          if (words.length === 1 && /^\d+$/.test((words[0] as Word).s)) words = [];
          pendingRedirect = true;
          pendingDup = FD_DUP.has(op);
        } else sig.r5 ??= `The operator "${op}" cannot be checked.`;
      } else sig.r5 ??= 'The command has a token that cannot be checked.';
    }
    flush();
    if (usedPwd && state.cdSeen) sig.r5 ??= '$PWD after a cd cannot be tracked.';
  }

  if (sig.blocked !== undefined) return blockedResult(sig.blocked);
  if (sig.r5 !== undefined) {
    return {
      decision: 'ask',
      rule: 5,
      reason: sig.r5,
      summary: `Run a command that can't be checked automatically: \`${cmd}\``,
    };
  }
  if (sig.r6) return { decision: 'ask', rule: 6, reason: 'The command deletes or discards files.', summary: `Delete files: \`${cmd}\`` };
  if (sig.r7) return { decision: 'ask', rule: 7, reason: 'The command installs or downloads software.', summary: `Install software: \`${cmd}\`` };
  if (sig.r8) return { decision: 'ask', rule: 8, reason: 'The command publishes or changes something remote.', summary: `Publish or push: \`${cmd}\`` };
  if (sig.r9) {
    return {
      decision: 'ask',
      rule: 9,
      reason: 'A path argument, redirection or cd target is outside the project folder.',
      summary: `Run a command that reaches outside the project: \`${cmd}\``,
    };
  }
  return {
    decision: ctx.bashDefault,
    rule: 10,
    reason: 'No rule objects to this command.',
    summary: `Run a command: \`${cmd}\``,
  };
}
