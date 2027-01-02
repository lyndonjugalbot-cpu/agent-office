import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseOrigin, repoOf } from '../../src/github/repo.js';

describe('which repo an address belongs to', () => {
  it.each([
    'https://github.com/o/r', 'https://github.com/o/r.git', 'https://github.com/o/r/', 'https://github.com/o/r.git/', 'https://user:token@github.com/o/r.git',
    'https://token@github.com/o/r', 'http://github.com/o/r', 'HTTPS://GitHub.com/o/r', 'https://www.github.com/o/r', 'https://github.com:443/o/r',
    'git@github.com:o/r.git', 'git@github.com:o/r', 'github.com:o/r.git', 'git@github.com:/o/r.git',
    'ssh://git@github.com/o/r.git', 'ssh://git@github.com:22/o/r', 'ssh://git@ssh.github.com:443/o/r.git', 'git+ssh://git@github.com/o/r.git', 'git://github.com/o/r', ' https://github.com/o/r\n',
  ])('%s', (url) => expect(parseOrigin(url)).toBe('o/r'));
  it('keeps dots, dashes and capitals in a name', () => {
    expect(parseOrigin('https://github.com/My-Org/site.github.io.git')).toBe('My-Org/site.github.io');
    expect(parseOrigin('git@github.com:a/.github.git')).toBe('a/.github');
  });
  it.each([
    'https://gitlab.com/o/r', 'git@gitlab.com:o/r.git', 'https://github.com.evil.com/o/r', 'https://evil.com/github.com/o/r', 'https://github.com@evil.com/o/r', 'https://gist.github.com/o/r',
    'git@evil.com:github.com/o/r', 'file:///github.com/o/r', '/Users/ada/github.com/o/r', '../o/r', 'C:\\code\\r', '', ' ', 'https://github.com', 'https://github.com/o', 'https://github.com/o/r/extra',
    'https://github.com/o/..', 'https://github.com/o/.', 'https://github.com/o/r%20x', 'https://github.com/o/r?x=1', 'https://github.com/-o/r', 'https://github.com/o/r\nx', 'ext::sh -c x', 'https://github.com/o/.git',
  ])('not %j', (url) => expect(parseOrigin(url)).toBeNull());
});

describe('which repo a folder belongs to', () => {
  let dir: string;
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'ao-repo-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]): void => void execFileSync('git', args, { cwd: dir, stdio: 'ignore' });

  it('reads the origin, from a folder inside the repo too', async () => {
    git('init', '-q');
    expect(await repoOf(dir)).toBeNull(); // no origin yet
    git('remote', 'add', 'upstream', 'https://github.com/other/one.git');
    git('remote', 'add', 'origin', 'https://github.com/acme/shop.git');
    mkdirSync(join(dir, 'packages', 'web'), { recursive: true });
    expect(await repoOf(dir)).toBe('acme/shop');
    expect(await repoOf(join(dir, 'packages', 'web'))).toBe('acme/shop');
  });
  it('is null without a repo or a folder', async () => {
    expect(await repoOf(dir)).toBeNull();
    expect(await repoOf(join(dir, 'gone'))).toBeNull();
  });
  it('runs nothing that the repo set up', async () => {
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/acme/shop.git');
    const mark = join(dir, 'mark');
    const program = join(dir, 'run.sh');
    writeFileSync(program, `#!/bin/sh\ntouch '${mark}'\n`);
    chmodSync(program, 0o755);
    for (const key of ['core.fsmonitor', 'core.sshCommand', 'core.pager', 'core.editor', 'credential.helper', 'remote.origin.uploadpack', 'alias.remote']) git('config', key, program);
    expect(await repoOf(dir)).toBe('acme/shop');
    expect(existsSync(mark)).toBe(false);
  });
});
