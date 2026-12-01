import fs from 'node:fs';
import { resolvePaths, UNRESOLVABLE } from '../paths.js';

/** Translation of shell globs to matchers, and expansion against the real filesystem. */

const MAX_GLOB_ENTRIES = 2000;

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
export function bracketClass(chars: string[], i: number): { cls: string; end: number } | 'literal' | 'bad' {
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
export function segmentRegex(seg: string): ((name: string) => boolean) | undefined {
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
export function expandGlob(pattern: string, cwd: string, home: string): string[] | undefined {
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
