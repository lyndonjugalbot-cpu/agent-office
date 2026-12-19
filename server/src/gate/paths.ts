import fs from 'node:fs';
import path from 'node:path';
import type { GateContext } from './types.js';

type PathCtx = Pick<GateContext, 'cwd' | 'home'>;

/** Guaranteed to be outside every root, so a call that resolves here always asks. */
export const UNRESOLVABLE = '/\0unresolvable';
const MAX_HOPS = 40;

/**
 * Expand a leading `~` / `~/`. `~user/` is intentionally not expanded: it is treated
 * as a relative name, which stays inside cwd or fails to exist.
 */
function expand(raw: string, ctx: PathCtx): string {
  if (raw === '~') return ctx.home;
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(ctx.home, raw.slice(2));
  return raw;
}

/**
 * Physically resolve an absolute path, left to right. Every existing segment is lstat'd:
 * symlinks (including dangling ones) are followed, and `..` applies to the link target's
 * parent. Missing segments are appended as-is.
 */
function walk(abs: string): string {
  const root = path.parse(abs).root || '/';
  const rel = abs.slice(root.length);
  const queue = rel.split(/[\\/]+/).filter((s) => s !== '');
  let cur = root;
  let hops = 0;
  while (queue.length) {
    const seg = queue.shift() as string;
    if (seg === '.') continue;
    if (seg === '..') {
      cur = path.dirname(cur);
      continue;
    }
    const next = path.join(cur, seg);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(next);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        cur = next;
        continue;
      }
      return UNRESOLVABLE;
    }
    if (!st.isSymbolicLink()) {
      cur = next;
      continue;
    }
    if (++hops > MAX_HOPS) return UNRESOLVABLE;
    let target: string;
    try {
      target = fs.readlinkSync(next);
    } catch {
      return UNRESOLVABLE;
    }
    if (path.isAbsolute(target)) {
      const tRoot = path.parse(target).root || '/';
      cur = tRoot;
      queue.unshift(...target.slice(tRoot.length).split(/[\\/]+/).filter((s) => s !== ''));
    } else {
      queue.unshift(...target.split(/[\\/]+/).filter((s) => s !== ''));
    }
  }
  return cur;
}

/**
 * Canonicalise (filesystem case, etc.) with realpath.native on the nearest existing
 * ancestor, then re-append the remaining segments. The re-append is leaf-first while
 * walking up, so the collected segments are reversed before joining.
 */
function canonical(p: string): string {
  if (p === UNRESOLVABLE) return p;
  const rest: string[] = [];
  let cur = p;
  for (;;) {
    try {
      const real = fs.realpathSync.native(cur);
      return rest.length ? path.join(real, ...rest.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return p;
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
}

/**
 * All resolutions of a path argument: the lexical one (spec order: `..` normalised first,
 * then symlinks) and the physical one (`..` applied after following symlinks). Callers
 * must treat the call as the strictest outcome across all of them.
 */
export function resolvePaths(raw: string, ctx: PathCtx): string[] {
  const p = expand(raw, ctx);
  const lexicalAbs = path.resolve(ctx.cwd, p);
  const physicalAbs = path.isAbsolute(p) ? p : ctx.cwd + '/' + p;
  return [...new Set([canonical(walk(lexicalAbs)), canonical(walk(physicalAbs))])];
}

/** The physical resolution (symlinks followed before `..`). */
export function resolvePath(raw: string, ctx: PathCtx): string {
  const all = resolvePaths(raw, ctx);
  return all[all.length - 1];
}

export function isInside(p: string, root: string, caseInsensitive: boolean = process.platform === 'win32'): boolean {
  // The sentinel is never inside anything (and nothing is inside it), so it cannot fail open.
  if (p === UNRESOLVABLE || root === UNRESOLVABLE) return false;
  if (caseInsensitive) {
    const norm = (s: string) => s.replace(/\\/g, '/').toLowerCase();
    const np = norm(p);
    const nr = norm(root);
    return np === nr || np.startsWith(nr.endsWith('/') ? nr : nr + '/');
  }
  return p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}
