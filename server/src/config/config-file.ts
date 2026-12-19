import { chmodSync, closeSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { AppPaths } from './paths.js';

export const REMOVED_KEY_LOG = 'Removed the stored API key: Agent Office now runs on your Claude subscription.';

/**
 * Drops a leftover `apiKey` from config.json (written by earlier versions), keeping every other field. Returns true
 * if a key was removed. A missing file, or one that is not a JSON object, is left untouched (P22).
 */
export function removeStoredApiKey(p: AppPaths): boolean {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(p.config, 'utf8'));
  } catch {
    return false;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data) || !('apiKey' in data)) return false;
  const { apiKey: _removed, ...rest } = data as Record<string, unknown>;
  writePrivate(p, JSON.stringify(rest));
  return true;
}

/** Writes config.json via a 0600 temp file + rename. */
function writePrivate(p: AppPaths, text: string): void {
  const tmp = join(p.root, `.config.${randomBytes(6).toString('hex')}.tmp`);
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    writeSync(fd, text);
  } catch (err) {
    closeSync(fd);
    try { unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
  closeSync(fd);
  try {
    renameSync(tmp, p.config);
  } catch (err) {
    try { unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
  chmodSync(p.config, 0o600);
}
