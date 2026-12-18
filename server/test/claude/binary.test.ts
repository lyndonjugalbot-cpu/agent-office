import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { asUnpackedPath, claudeBinaryCandidates, resolveClaudeBinary } from '../../src/claude/binary.js';

const P = '@anthropic-ai/claude-agent-sdk-';

describe('claudeBinaryCandidates', () => {
  it('darwin/arm64', () => expect(claudeBinaryCandidates('darwin', 'arm64', false)).toEqual([`${P}darwin-arm64/claude`]));
  it('linux/x64 puts glibc first, or musl first when preferred', () => {
    expect(claudeBinaryCandidates('linux', 'x64', false)).toEqual([`${P}linux-x64/claude`, `${P}linux-x64-musl/claude`]);
    expect(claudeBinaryCandidates('linux', 'x64', true)).toEqual([`${P}linux-x64-musl/claude`, `${P}linux-x64/claude`]);
  });
  it('win32/x64', () => expect(claudeBinaryCandidates('win32', 'x64', false)).toEqual([`${P}win32-x64/claude.exe`]));
  it('android/arm64', () => expect(claudeBinaryCandidates('android', 'arm64', false)).toEqual([`${P}linux-arm64-android/claude`]));
});

describe('resolveClaudeBinary', () => {
  it('returns the first candidate that exists', () => {
    const got = resolveClaudeBinary({
      platform: 'linux',
      arch: 'x64',
      resolve: (id) => `/r/${id}`,
      exists: (p) => p.includes('musl'),
    });
    expect(got).toBe(`/r/${P}linux-x64-musl/claude`);
  });
  it('skips candidates that do not resolve, and returns null when none exists', () => {
    expect(resolveClaudeBinary({ platform: 'darwin', arch: 'arm64', resolve: () => { throw new Error('nope'); }, exists: () => true })).toBeNull();
    expect(resolveClaudeBinary({ platform: 'darwin', arch: 'arm64', resolve: (id) => id, exists: () => false })).toBeNull();
  });
  it('on this machine finds the bundled binary without running it', () => {
    const p = resolveClaudeBinary();
    expect(p).toMatch(new RegExp(`claude-agent-sdk-${process.platform}-${process.arch}(-musl)?/claude(\\.exe)?$`));
    expect(existsSync(p as string)).toBe(true);
  });
  it('rewrites Electron app.asar paths to app.asar.unpacked for child_process.spawn', () => {
    expect(asUnpackedPath('/App/Resources/app.asar/node_modules/pkg/claude')).toBe('/App/Resources/app.asar.unpacked/node_modules/pkg/claude');
    expect(asUnpackedPath('C:\\App\\resources\\app.asar\\node_modules\\pkg\\claude.exe')).toBe('C:\\App\\resources\\app.asar.unpacked\\node_modules\\pkg\\claude.exe');
    expect(asUnpackedPath('/usr/local/bin/claude')).toBe('/usr/local/bin/claude');
    const got = resolveClaudeBinary({
      platform: 'darwin',
      arch: 'arm64',
      resolve: (id) => `/App/Resources/app.asar/node_modules/${id}`,
      exists: (p) => p.includes('app.asar.unpacked'),
    });
    expect(got).toBe(`/App/Resources/app.asar.unpacked/node_modules/${P}darwin-arm64/claude`);
  });
});
