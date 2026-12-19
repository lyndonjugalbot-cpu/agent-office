import path from 'node:path';

/** Command words and command-word analysis (rules 5-8) for the Bash classifier. */

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'ksh', 'csh', 'tcsh']);
const RULE5_WORDS = new Set([
  'eval', 'source', '.', 'exec', 'sudo', 'doas', 'su', 'pkexec', 'pushd', 'popd', 'shopt', 'setopt', 'trap', 'emulate', 'chdir', ...SHELLS,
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
export const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
export const RISKY_VARS = new RegExp(
  '^(HOME|PWD|OLDPWD|CDPATH|IFS|PATH|GIT_[A-Za-z0-9_]*|EDITOR|VISUAL|PAGER|SSH_ASKPASS|NODE_OPTIONS|BASH_ENV|ENV|GH_[A-Za-z0-9_]*|BROWSER|LESS[A-Za-z0-9_]*|MANPAGER|' +
    'PROMPT_COMMAND|PYTHONSTARTUP|PYTHONPATH|PERL5OPT|RUBYOPT|DYLD_[A-Za-z0-9_]*|LD_[A-Za-z0-9_]*)=',
);

export interface Signals {
  r5?: string;
  r6: boolean;
  r7: boolean;
  r8: boolean;
  r9: boolean;
  blocked?: string;
}

/** Command-word analysis (rules 5-8) of `ws`, which starts at or before the command word. */
export function analyze(ws: string[], sig: Signals, nested: boolean, piped = false): void {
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
