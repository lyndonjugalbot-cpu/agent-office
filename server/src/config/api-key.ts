import { chmodSync, closeSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { ensureAppDirs, type AppPaths } from './paths.js';

/** Returns the stored key, or null if the file is missing, unreadable or malformed. */
export function readApiKey(p: AppPaths): string | null {
  try {
    const data: unknown = JSON.parse(readFileSync(p.config, 'utf8'));
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
    const key = (data as { apiKey?: unknown }).apiKey;
    return typeof key === 'string' && key.length > 0 ? key : null;
  } catch {
    return null;
  }
}

/** Writes {"apiKey": key} via a 0600 temp file + rename, so the key is never world-readable. */
export function writeApiKey(p: AppPaths, key: string): void {
  ensureAppDirs(p);
  const tmp = join(p.root, `.config.${randomBytes(6).toString('hex')}.tmp`);
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    writeSync(fd, JSON.stringify({ apiKey: key }));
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
