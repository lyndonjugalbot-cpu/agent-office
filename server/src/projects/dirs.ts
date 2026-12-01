import { readdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { ValidationError } from '../errors.js';
import { resolvePath } from '../gate/paths.js';

export function listDirs(
  path: string | undefined,
  home: string,
): { path: string; parent: string | null; dirs: string[]; shortcuts: string[] } {
  const raw = path ?? home;
  if (!isAbsolute(raw)) throw new ValidationError('Folder not found or not a directory');
  const resolved = resolvePath(raw, { cwd: '/', home });
  let names: string[];
  try {
    if (!statSync(resolved).isDirectory()) throw new Error('not a directory');
    names = readdirSync(resolved, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.'))
      .filter((e) => {
        if (e.isDirectory()) return true;
        if (!e.isSymbolicLink()) return false;
        try {
          return statSync(`${resolved === '/' ? '' : resolved}/${e.name}`).isDirectory();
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
    parent: resolved === '/' ? null : dirname(resolved),
    dirs: names,
    shortcuts: [home, '/Volumes'],
  };
}
