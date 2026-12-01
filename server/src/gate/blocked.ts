import { isInside } from './paths.js';
import type { Classification, GateContext } from './types.js';

/** Rule 1: the result for a path that resolves under a blocked root. */
export const blockedResult = (p: string): Classification => ({
  decision: 'block',
  rule: 1,
  reason: "Agents can't access the app's own data or your Claude settings.",
  summary: `Blocked: access to a protected folder: ${p}`,
});

/** The first already-resolved path that is under a blocked root, if any. */
export function firstBlocked(resolved: string[], ctx: Pick<GateContext, 'blockedRoots'>): string | undefined {
  return resolved.find((p) => ctx.blockedRoots.some((b) => isInside(p, b)));
}
