/**
 * The release of GitHub's own tool (github.com/cli/cli, MIT) that the app ships, and the checksums GitHub published for it.
 * To move to a newer one, change the version and take both checksums from that release's checksums file.
 */
import { createHash } from 'node:crypto';

export const VERSION = '2.102.0';

const RELEASES = {
  'darwin arm64': { archive: 'macOS_arm64', sha256: 'da922c20d1792e5b2cbf375593d7a658acf034c12c84e007e71c76ef959c337e', file: 'gh' },
  'win32 x64': { archive: 'windows_amd64', sha256: 'ae64e556ecc240b200f7eba60d550e4bb60d78e860e69dd88c449405b86067f4', file: 'gh.exe' },
};

export function release(platform, arch) {
  const found = RELEASES[`${platform} ${arch}`];
  if (!found) throw new Error(`No release of gh is set for ${platform} ${arch}`);
  return {
    url: `https://github.com/cli/cli/releases/download/v${VERSION}/gh_${VERSION}_${found.archive}.zip`,
    sha256: found.sha256,
    file: found.file,
  };
}

/** Throws unless these bytes are the release whose checksum is written here. */
export function check(bytes, sha256) {
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== sha256) throw new Error(`The download of gh has the wrong checksum: ${actual}`);
}
