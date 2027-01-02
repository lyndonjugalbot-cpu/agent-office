import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { check, release, VERSION } from '../scripts/gh-release.mjs';

test("names the Mac's and the Windows release of GitHub's tool", () => {
  expect(VERSION).toBe('2.102.0');
  expect(release('darwin', 'arm64')).toEqual({
    url: 'https://github.com/cli/cli/releases/download/v2.102.0/gh_2.102.0_macOS_arm64.zip',
    sha256: 'da922c20d1792e5b2cbf375593d7a658acf034c12c84e007e71c76ef959c337e',
    file: 'gh',
  });
  expect(release('win32', 'x64')).toEqual({
    url: 'https://github.com/cli/cli/releases/download/v2.102.0/gh_2.102.0_windows_amd64.zip',
    sha256: 'ae64e556ecc240b200f7eba60d550e4bb60d78e860e69dd88c449405b86067f4',
    file: 'gh.exe',
  });
});

test.each([['linux', 'x64'], ['darwin', 'x64'], ['win32', 'arm64']])('has no release for %s %s', (platform, arch) => {
  expect(() => release(platform, arch)).toThrow(`No release of gh is set for ${platform} ${arch}`);
});

test('refuses a download that is not the one that was checked', () => {
  const bytes = Buffer.from('the release');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  expect(() => check(bytes, sha256)).not.toThrow();
  expect(() => check(Buffer.from('something else'), sha256)).toThrow('The download of gh has the wrong checksum');
});
