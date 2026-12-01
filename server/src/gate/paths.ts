import fs from 'node:fs';
import path from 'node:path';
import type { GateContext } from './types.js';

/**
 * Resolve a path argument: expand a leading ~, resolve against cwd, normalise `..`,
 * then realpath the nearest existing ancestor and re-append the remaining segments.
 */
export function resolvePath(raw: string, ctx: Pick<GateContext, 'cwd' | 'home'>): string {
  let p = raw;
  if (p === '~') p = ctx.home;
  else if (p.startsWith('~/')) p = path.join(ctx.home, p.slice(2));
  const abs = path.resolve(ctx.cwd, p);

  const rest: string[] = [];
  let cur = abs;
  for (;;) {
    try {
      const real = fs.realpathSync(cur);
      return rest.length ? path.join(real, ...rest.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
}

export function isInside(p: string, root: string): boolean {
  return p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}
