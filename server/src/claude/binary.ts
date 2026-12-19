import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const PREFIX = '@anthropic-ai/claude-agent-sdk-';
const SDK = '@anthropic-ai/claude-agent-sdk';

/** True on Linux with musl libc (Alpine and similar), which has no glibc runtime version in its process report. */
function runsOnMusl(): boolean {
  if (process.platform !== 'linux') return false;
  const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined;
  return !report?.header?.glibcVersionRuntime;
}

/** The SDK's own lookup order (SDK 0.3.332): platform packages that may hold the bundled Claude Code binary. */
export function claudeBinaryCandidates(platform: string, arch: string, preferMusl: boolean): string[] {
  if (platform === 'win32') return [`${PREFIX}win32-${arch}/claude.exe`];
  if (platform === 'android') return [`${PREFIX}linux-${arch}-android/claude`];
  if (platform === 'linux') {
    const glibc = `${PREFIX}linux-${arch}/claude`;
    const musl = `${PREFIX}linux-${arch}-musl/claude`;
    return preferMusl ? [musl, glibc] : [glibc, musl];
  }
  return [`${PREFIX}${platform}-${arch}/claude`];
}

/** Rewrites an Electron `app.asar` path to `app.asar.unpacked` so `child_process.spawn` can execute unpacked binaries. */
export function asUnpackedPath(p: string): string {
  return p.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
}

/**
 * Finds the Claude Code binary bundled with the Agent SDK, or null. The SDK exports no resolver, so this copies its
 * lookup with `createRequire` from the SDK's own entry. Nothing is imported or run, and the engine keeps the SDK default.
 */
export function resolveClaudeBinary(
  o: {
    platform?: string;
    arch?: string;
    preferMusl?: boolean;
    resolve?: (id: string) => string;
    exists?: (p: string) => boolean;
  } = {},
): string | null {
  const exists = o.exists ?? existsSync;
  const resolve =
    o.resolve ??
    ((id: string) => createRequire(createRequire(import.meta.url).resolve(SDK)).resolve(id));
  const candidates = claudeBinaryCandidates(
    o.platform ?? process.platform,
    o.arch ?? process.arch,
    o.preferMusl ?? runsOnMusl(),
  );
  for (const id of candidates) {
    try {
      const path = asUnpackedPath(resolve(id));
      if (exists(path)) return path;
    } catch {
      // Not installed for this platform: try the next candidate.
    }
  }
  return null;
}
