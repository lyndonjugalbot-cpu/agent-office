import { readdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { ValidationError } from '../errors.js';
import { isInside, resolvePath } from '../gate/paths.js';

export const OFF_LIMITS_MESSAGE = 'That folder is off limits.';

/**
 * The folder browser: the directories inside `path` (default: home). Refuses anything inside a blocked root (the
 * app's data and the owner's Claude settings, R41), judged on the resolved path so a symlink cannot get around it.
 */
export function listDirs(
  path: string | undefined,
  home: string,
  blockedRoots: string[] = [],
): { path: string; parent: string | null; dirs: string[]; shortcuts: string[] } {
  const raw = path ?? home;
  if (!isAbsolute(raw)) throw new ValidationError('Folder not found or not a directory');
  const ctx = { cwd: '/', home };
  const resolved = resolvePath(raw, ctx);
  if (blockedRoots.some((b) => isInside(resolved, resolvePath(b, ctx)))) throw new ValidationError(OFF_LIMITS_MESSAGE);
  let names: string[];
  try {
    if (!statSync(resolved).isDirectory()) throw new Error('not a directory');
    names = readdirSync(resolved, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.'))
      .filter((e) => {
        if (e.isDirectory()) return true;
        if (!e.isSymbolicLink()) return false;
        try {
          return statSync(join(resolved, e.name)).isDirectory();
        } catch {
          return false;
        }
      })
      .map((e) => e.name);
  } catch {
    throw new ValidationError('Folder not found or not a directory');
  }
  names.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()) || a.localeCompare(b));
  return {
    path: resolved,
    parent: dirname(resolved) === resolved ? null : dirname(resolved),
    dirs: names,
    shortcuts: process.platform === 'darwin' ? [home, '/Volumes'] : [home],
  };
}
