import { ASSIGN } from './commands.js';

/** Candidate path strings that a Bash word may refer to. */

/** `file:` URLs are local paths: returns the decoded path, 'bad' for a remote host or bad escapes, or undefined. */
export function fileUrlPath(s: string): string | 'bad' | undefined {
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
export function valueCands(v: string, bad: () => void): string[] {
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
export function candidatesOf(s: string, forced: boolean, bad: () => void): string[] {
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
export function colonParts(s: string, cands: string[]): string[] {
  const out: string[] = [];
  for (const c of [s, ...cands]) {
    if (!c.includes(':')) continue;
    for (const part of c.split(':')) if (part !== '') out.push(...valueCands(part, () => {}));
  }
  return out;
}

/**
 * Paths inside comma-separated key=value lists (R32: docker --mount type=bind,source=~/.claude,target=/c): each
 * comma part and the text after each `=` in it. Like colonParts, only checked against blocked roots (rule 1).
 */
export function commaParts(s: string, cands: string[]): string[] {
  const out: string[] = [];
  for (const c of [s, ...cands]) {
    if (!c.includes(',')) continue;
    for (const part of c.split(',')) {
      const vals = [part];
      for (let i = part.indexOf('='); i !== -1; i = part.indexOf('=', i + 1)) vals.push(part.slice(i + 1));
      for (const v of vals) if (v !== '') out.push(...valueCands(v, () => {}));
    }
  }
  return out;
}
