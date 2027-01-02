/**
 * Puts GitHub's own tool in git-ignored `desktop/resources/gh/` at packaging/CI time, so automations can look at pull
 * requests on computers where nobody installed it. The download must be the exact release named in gh-release.mjs.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, release, VERSION } from './gh-release.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'gh');
/** The system's own tar, which opens zip files. Another one may come first on the PATH, and GNU's doesn't. */
const TAR = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : '/usr/bin/tar';

const { url, sha256, file } = release(process.platform, process.arch);
const res = await fetch(url);
if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${url}`);
const bytes = Buffer.from(await res.arrayBuffer());
check(bytes, sha256);

const temp = mkdtempSync(join(tmpdir(), 'agent-office-gh-'));
try {
  writeFileSync(join(temp, 'gh.zip'), bytes);
  execFileSync(TAR, ['-xf', 'gh.zip'], { cwd: temp, stdio: 'inherit' });
  // The Mac's archive has everything in one folder, and the Windows one doesn't.
  const folder = join(temp, basename(url, '.zip'));
  const from = existsSync(folder) ? folder : temp;
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  copyFileSync(join(from, 'bin', file), join(OUT, file));
  copyFileSync(join(from, 'LICENSE'), join(OUT, 'LICENSE'));
  chmodSync(join(OUT, file), 0o755);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log(`Bundled gh ${VERSION} into ${OUT}`);
