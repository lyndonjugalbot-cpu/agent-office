import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'shell-quote';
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
const MAX_GLOB_ENTRIES = 2000;

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'ksh', 'csh', 'tcsh']);
const RULE5_WORDS = new Set([
  'eval', 'source', '.', 'exec', 'sudo', 'doas', 'su', 'pkexec', 'pushd', 'popd', 'shopt', 'setopt', 'trap', 'emulate', ...SHELLS,
]);
const RESERVED = new Set([
  '{', '}', '!', 'if', 'then', 'else', 'elif', 'fi', 'while', 'until', 'do', 'done', 'for', 'case', 'esac',
  'select', 'function', 'coproc', 'repeat', 'foreach', 'end', 'always',
]);
/** Commands that run another command; every later word is also checked as a command word. */
const WRAPPERS = new Set([
  'env', 'command', 'builtin', 'nohup', 'time', 'nice', 'timeout', 'xargs', 'stdbuf', 'ionice', 'setsid',
  'caffeinate', 'watch', 'chronic', 'unbuffer', 'parallel', 'strace', 'ltrace', 'script', 'flock', 'busybox',
  'chroot', 'taskset', 'cpulimit', 'trickle', 'corepack', 'noglob', 'nocorrect', '-',
]);
const DELETE_WORDS = new Set(['rm', 'rmdir', 'unlink', 'trash', 'shred', 'truncate']);
const INTERPRETERS = /^(python[\d.]*|node|perl|ruby|php|osascript|deno|bun|lua[\d.]*|pwsh|tclsh|rscript)$/;
const JS_PMS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const JS_INSTALL = new Set([
  'install', 'i', 'add', 'ci', 'dlx', 'create', 'init', 'update', 'upgrade', 'up', 'install-test', 'it', 'install-ci-test',
  'cit', 'link',
]);
const DOWNLOAD_RUN = new Set(['npx', 'bunx', 'pnpx', 'uvx']);
/** npm subcommands that take a script name, so a later `x` is not `npm x` (exec). */
const NPM_SCRIPT_RUNNERS = new Set(['run', 'run-script', 'rum', 'urn', 'test', 't', 'tst', 'start', 'stop', 'restart']);
const GH_READ = new Set(['view', 'list', 'status', 'diff', 'checks']);
const GH_API_WRITE = /^(-X|-f|-F|--method|--field|--raw-field|--input)/;
const GIT_ARG_FLAGS = new Set(['-C', '--git-dir', '--work-tree', '--namespace', '--super-prefix']);
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const RISKY_VARS = new RegExp(
  '^(HOME|PWD|OLDPWD|CDPATH|IFS|PATH|GIT_[A-Za-z0-9_]*|EDITOR|VISUAL|PAGER|SSH_ASKPASS|NODE_OPTIONS|BASH_ENV|ENV|GH_[A-Za-z0-9_]*|BROWSER|LESS[A-Za-z0-9_]*|MANPAGER|' +
    'PROMPT_COMMAND|PYTHONSTARTUP|PYTHONPATH|PERL5OPT|RUBYOPT|DYLD_[A-Za-z0-9_]*|LD_[A-Za-z0-9_]*)=',
);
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

interface Signals {
  r5?: string;
  r6: boolean;
  r7: boolean;
  r8: boolean;
  r9: boolean;
  blocked?: string;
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

/** `file:` URLs are local paths: returns the decoded path, 'bad' for a remote host or bad escapes, or undefined. */
function fileUrlPath(s: string): string | 'bad' | undefined {
  const m = /^file:(\/\/)?/i.exec(s);
  if (!m) return undefined;
  let rest = s.slice(m[0].length);
  if (m[1]) {
    const slash = rest.indexOf('/');
    const host = slash === -1 ? rest : rest.slice(0, slash);
    if (host !== '' && host.toLowerCase() !== 'localhost') return 'bad';
    rest = rest.slice(host.length);
  }
  try {
    return decodeURIComponent(rest);
  } catch {
    return 'bad';
  }
}

function isPathLike(s: string): boolean {
  if (s.includes('://')) return false;
  return s.includes('/') || s.startsWith('~') || s.startsWith('.');
}

/** Paths a value may refer to: itself, a file: URL, an `@file` / `<file` upload, or the part after `name@`. */
function valueCands(v: string, bad: () => void): string[] {
  const f = fileUrlPath(v);
  if (f === 'bad') {
    bad();
    return [];
  }
  if (f !== undefined) return [f];
  const out: string[] = [];
  if (isPathLike(v)) out.push(v);
  if ((v.startsWith('@') || v.startsWith('<')) && v.length > 1) {
    const r = v.slice(1);
    out.push(r, ...valueCands(r, bad));
    // curl accepts f=@"file";type=x, so also try the file name without quotes and options.
    if (r.startsWith('"') || r.startsWith("'")) {
      let q = r.slice(1);
      const cut = q.search(/["'](;|$)/);
      if (cut !== -1) q = q.slice(0, cut);
      out.push(q, ...valueCands(q, bad));
    }
  }
  const at = v.indexOf('@', 1);
  if (at > 0 && at < v.length - 1) out.push(...valueCands(v.slice(at + 1), bad));
  return out;
}

/** Candidate path strings a single word may refer to. `forced` marks cd targets and redirect targets. */
function candidatesOf(s: string, forced: boolean, bad: () => void): string[] {
  const out: string[] = [];
  if (/^-/.test(s)) {
    const eq = s.indexOf('=');
    if (eq !== -1) out.push(...valueCands(s.slice(eq + 1), bad));
    const attached = s.replace(/^-+[A-Za-z]/, '');
    if (attached !== s && attached !== '') out.push(...valueCands(attached, bad));
    if (!s.includes('://') && s.includes('/')) out.push(s.slice(s.indexOf('/')));
    return out;
  }
  const m = ASSIGN.exec(s);
  if (m) return valueCands(s.slice(m[0].length), bad);
  out.push(...valueCands(s, bad));
  if (forced && fileUrlPath(s) === undefined && !out.includes(s)) out.push(s);
  return out;
}

/**
 * Paths hidden behind a `:` (docker -v src:dst, PATH-style lists, rsync host:path): each part of the word and of
 * its candidates. These are only checked against blocked roots (rule 1); the whole word keeps its usual checks.
 */
function colonParts(s: string, cands: string[]): string[] {
  const out: string[] = [];
  for (const c of [s, ...cands]) {
    if (!c.includes(':')) continue;
    for (const part of c.split(':')) if (part !== '') out.push(...valueCands(part, () => {}));
  }
  return out;
}

const REGEX_CLASS_SPECIAL = /[\\\]^\-[]/gu;
const escClass = (ch: string) => ch.replace(REGEX_CLASS_SPECIAL, '\\$&');
/** Range endpoint pairs whose members do not depend on the locale's collation order beyond case and non-ASCII. */
const SAFE_RANGE = /^(?:[0-9]{2}|[a-z]{2}|[A-Z]{2})$/u;

/**
 * POSIX bracket expression starting at chars[i] === '[' (R26). After `[` an optional `!` or `^` negates, a `]` in
 * first position is a literal member, and the class ends at the next `]`. Returns the JS regex class and the index
 * of the closing `]`; 'literal' when the `[` is unterminated (it then matches itself); 'bad' when it cannot be
 * translated with confidence ([:class:], [=x=], [.x.], backslashes, ranges other than 0-9, a-z or A-Z in order).
 * A positive class with a range also matches every non-ASCII character, since a locale may collate them in.
 */
function bracketClass(chars: string[], i: number): { cls: string; end: number } | 'literal' | 'bad' {
  let j = i + 1;
  const neg = chars[j] === '!' || chars[j] === '^';
  if (neg) j++;
  const members: string[] = [];
  if (chars[j] === ']') members.push(chars[j++] as string);
  for (; j < chars.length && chars[j] !== ']'; j++) members.push(chars[j] as string);
  if (j >= chars.length) return 'literal';
  if (members.includes('\\') || /\[[:=.]/u.test(members.join(''))) return 'bad';
  let cls = '';
  let ranged = false;
  for (let k = 0; k < members.length; k++) {
    const lo = members[k] as string;
    const hi = members[k + 2];
    if (members[k + 1] === '-' && hi !== undefined) {
      if (!SAFE_RANGE.test(lo + hi) || lo > hi) return 'bad';
      cls += `${lo}-${hi}`;
      ranged = true;
      k += 2;
    } else cls += escClass(lo);
  }
  if (ranged && !neg) cls += '\\u{80}-\\u{10FFFF}';
  return { cls: `[${neg ? '^' : ''}${cls}]`, end: j };
}

/**
 * Segment glob → name matcher; braces match everything (over-approximation); undefined for a bracket R26 cannot
 * translate. Matching is per character (not UTF-16 unit) and includes line breaks. A name matches when the
 * case-sensitive pattern (what the shell does) or the case-insensitive one matches: the second over-approximates
 * positive parts, but alone it would miss names a negated class lets through ([!X] matches x).
 */
function segmentRegex(seg: string): ((name: string) => boolean) | undefined {
  if (seg.includes('{')) return () => true;
  const chars = Array.from(seg);
  let re = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i] as string;
    if (ch === '*') re += '.*';
    else if (ch === '?') re += '.';
    else if (ch === '[') {
      const b = bracketClass(chars, i);
      if (b === 'bad') return undefined;
      if (b === 'literal') re += '\\[';
      else {
        re += b.cls;
        i = b.end;
      }
    } else re += ch.replace(/[.+^${}()|[\]\\/]/gu, '\\$&');
  }
  try {
    const cs = new RegExp(`^${re}$`, 'su');
    const ci = new RegExp(`^${re}$`, 'isu');
    return (name) => cs.test(name) || ci.test(name);
  } catch {
    return undefined;
  }
}

/**
 * Real directory entries a glob could match, expanding every wildcard segment in turn so symlinked and
 * protected folders show up at any depth. Returns undefined when it cannot be checked (`**`, an untranslatable
 * bracket or too many).
 */
function expandGlob(pattern: string, cwd: string, home: string): string[] | undefined {
  const segs = pattern.split('/');
  const w = segs.findIndex((s) => /[*?[{]/.test(s));
  if (w === -1) return [];
  if (segs.some((s) => s.includes('**'))) return undefined;
  const prefix = segs.slice(0, w).join('/');
  let current = [prefix === '' ? (pattern.startsWith('/') ? '/' : '.') : prefix];
  let total = 0;
  for (const seg of segs.slice(w)) {
    if (!/[*?[{]/.test(seg)) {
      current = current.map((c) => `${c}/${seg}`);
      continue;
    }
    const match = segmentRegex(seg);
    if (match === undefined) return undefined;
    const dotOk = seg.startsWith('.') || seg.includes('{');
    const next: string[] = [];
    for (const c of current) {
      for (const dir of resolvePaths(c, { cwd, home })) {
        if (dir === UNRESOLVABLE) continue;
        let names: string[];
        try {
          names = fs.readdirSync(dir);
          // A pattern starting with . can match . and .. in some shells (macOS bash 3.2).
          if (seg.startsWith('.')) names.push('.', '..');
        } catch {
          continue;
        }
        for (const n of names) {
          if (!match(n) || (n.startsWith('.') && !dotOk)) continue;
          next.push(`${dir}/${n}`);
          if (++total > MAX_GLOB_ENTRIES) return undefined;
        }
      }
    }
    current = next;
  }
  return current;
}

function isSymlink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Command-word analysis (rules 5-8) of `ws`, which starts at or before the command word. */
function analyze(ws: string[], sig: Signals, nested: boolean, piped = false): void {
  let i = 0;
  while (i < ws.length && ASSIGN.test(ws[i] as string)) i++;
  if (i >= ws.length) return;
  const word = ws[i] as string;
  const base = path.basename(word).toLowerCase();
  const args = ws.slice(i + 1);
  const r5 = (why: string): void => {
    sig.r5 ??= why;
  };

  if (RESERVED.has(word)) return r5(`Shell keyword "${word}" hides the real command.`);
  if (RULE5_WORDS.has(base)) return r5(`"${base}" runs code that cannot be checked.`);
  if (piped && INTERPRETERS.test(base)) return r5(`Piping into "${base}" runs downloaded or generated code.`);
  if (nested && base === 'cd') return r5('cd inside a wrapper changes the working folder in a way that cannot be tracked.');

  if (WRAPPERS.has(base)) {
    if (nested) return;
    if (base === 'env' && args.some((a) => /^(-S|-C|--split-string|--chdir)/.test(a))) {
      return r5('env -S/-C runs a string or changes folder in a way that cannot be checked.');
    }
    for (let j = 0; j < args.length; j++) if (j === 0 || args[j] !== '.') analyze(args.slice(j), sig, true, piped);
    return;
  }

  if (DELETE_WORDS.has(base)) sig.r6 = true;
  else if (base === 'find') {
    if (args.some((a) => ['-exec', '-execdir', '-ok', '-okdir'].includes(a))) r5('find -exec runs another command.');
    if (args.includes('-delete')) sig.r6 = true;
  } else if (base === 'git') analyzeGit(args, sig);
  else if (base === 'gh') analyzeGh(args, sig);
  else if (JS_PMS.has(base)) {
    const x = args.indexOf('x');
    if (args.some((a) => JS_INSTALL.has(a)) || ((base === 'npm' || base === 'pnpm') && args.includes('exec')) ||
      (base === 'bun' && x !== -1) ||
      (base === 'npm' && x !== -1 && !args.slice(0, x).some((a) => NPM_SCRIPT_RUNNERS.has(a)))) sig.r7 = true;
    if (base === 'yarn' && !args.some((a) => !a.startsWith('-'))) sig.r7 = true;
    if (args.includes('publish')) sig.r8 = true;
  } else if (DOWNLOAD_RUN.has(base) || base === 'brew') sig.r7 = true;
  else if (/^pip[\d.]*$/.test(base)) {
    if (args.includes('install')) sig.r7 = true;
  } else if (/^python[\d.]*$/.test(base)) {
    const m = args.indexOf('-m');
    if (m !== -1 && /^pip[\d.]*$/.test(args[m + 1] ?? '') && args.includes('install')) sig.r7 = true;
  } else if (base === 'deno') {
    if (args.includes('install') || args.some((a) => /^(npm:|jsr:|https?:\/\/)/i.test(a))) sig.r7 = true;
  } else if (base === 'pipx') {
    if (args.some((a) => a === 'install' || a === 'run')) sig.r7 = true;
  } else if (base === 'uv') {
    if (args.some((a) => a === 'add' || a === 'sync' || a === 'install')) sig.r7 = true;
    const tool = args.indexOf('tool');
    if (tool !== -1 && args.slice(tool + 1).includes('run')) sig.r7 = true;
  } else if (base === 'poetry') {
    if (args.some((a) => a === 'add' || a === 'install')) sig.r7 = true;
  } else if (base === 'gem' || base === 'cargo') {
    if (args.includes('install')) sig.r7 = true;
  } else if (base === 'go') {
    if (args.some((a) => a === 'install' || a === 'get')) sig.r7 = true;
    // go run pkg@version downloads and builds a module.
    const run = args.indexOf('run');
    if (run !== -1 && args.slice(run + 1).some((a) => !a.startsWith('-') && a.includes('@'))) sig.r7 = true;
  }
}

function analyzeGit(args: string[], sig: Signals): void {
  let i = 0;
  while (i < args.length && (args[i] as string).startsWith('-')) {
    const a = args[i] as string;
    if (a === '-c' || a.startsWith('--config-env')) {
      sig.r5 ??= 'git -c can define a command that cannot be checked.';
      return;
    }
    i += GIT_ARG_FLAGS.has(a) ? 2 : 1;
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (sub === undefined) return;
  if (sub === 'push') sig.r8 = true;
  else if (sub === 'clean' || sub === 'restore') sig.r6 = true;
  else if (sub === 'rm') sig.r6 = true;
  else if (sub === 'branch' && rest.some((a) => a === '--delete' || /^-[A-Za-z]*[dD][A-Za-z]*$/.test(a))) sig.r6 = true;
  else if (sub === 'stash' && (rest[0] === 'drop' || rest[0] === 'clear')) sig.r6 = true;
  else if (sub === 'worktree' && (rest[0] === 'remove' || rest[0] === 'prune')) sig.r6 = true;
  else if (sub === 'config') {
    const positional = rest.filter((a) => !a.startsWith('-'));
    if (positional.length >= 2 || rest.some((a) => ['--add', '--replace-all', '--edit', '-e'].includes(a))) {
      sig.r5 ??= 'git config can set an alias or command that cannot be checked.';
    }
  } else if (sub === 'reset' && rest.includes('--hard')) sig.r6 = true;
  else if (sub === 'checkout' && rest.includes('--')) sig.r6 = true;
  else if (sub === 'rebase' && rest.some((a) => a === '-x' || a.startsWith('--exec'))) sig.r5 ??= 'git rebase --exec runs another command.';
  else if (sub === 'submodule' && rest.includes('foreach')) sig.r5 ??= 'git submodule foreach runs another command.';
  else if (sub === 'bisect' && rest.includes('run')) sig.r5 ??= 'git bisect run runs another command.';
}

function analyzeGh(args: string[], sig: Signals): void {
  const positional = args.filter((a) => !a.startsWith('-'));
  if (positional[0] === 'auth') {
    if (positional[1] === 'token' || (positional[1] === 'status' && args.some((a) => a.startsWith('--show-token') || /^-[A-Za-z]*t[A-Za-z]*$/.test(a)))) {
      sig.r5 ??= 'This gh auth command prints a credential.';
      return;
    }
  }
  if (positional[0] === 'api') {
    if (args.some((a) => GH_API_WRITE.test(a))) sig.r8 = true;
    return;
  }
  if (positional.length >= 2 && GH_READ.has(positional[1] as string)) return;
  sig.r8 = true;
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
    blockOnly.push(...colonParts(w.s, cands));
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
