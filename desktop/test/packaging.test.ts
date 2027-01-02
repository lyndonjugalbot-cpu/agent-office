import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('local and release builds invoke the desktop script explicitly to avoid pnpm pack tarballs', () => {
  const { scripts } = JSON.parse(read('../../package.json'));
  const workflow = read('../../.github/workflows/desktop-release.yml');
  const command = 'pnpm --filter @agent-office/desktop run pack';
  expect(scripts['desktop:pack'].split(' && ').at(-1)).toBe(command);
  expect(workflow.split('\n').filter(line => line.trim().startsWith(command))).toHaveLength(2);
  expect(workflow.split('\n').filter(line => line.includes('CSC_IDENTITY_AUTO_DISCOVERY=false'))).toHaveLength(2);
  expect(workflow.split('\n').filter(line => line.includes('--publish never'))).toHaveLength(2);
});

test('desktop packaging ships custom macOS and Windows icons and publishes both on v* tag releases', () => {
  for (const icon of ['../build/icon.png', '../build/icon.icns', '../build/icon.ico']) {
    expect(existsSync(new URL(icon, import.meta.url)), icon).toBe(true);
  }
  const builder = read('../electron-builder.yml');
  expect(builder).toContain('icon: build/icon.icns');
  expect(builder).toContain('icon: build/icon.ico');

  const workflow = read('../../.github/workflows/desktop-release.yml');
  expect(workflow).toContain("startsWith(github.ref, 'refs/tags/v')");
  expect(workflow).toContain('publish-release:');
  expect(workflow).toContain('gh release create "$TAG" release-assets/* --repo "$GITHUB_REPOSITORY"');
});

test('the tray icons exist and the build ships them', () => {
  for (const icon of ['trayTemplate.png', 'trayTemplate@2x.png', 'trayAttentionTemplate.png', 'trayAttentionTemplate@2x.png', 'tray.png', 'tray-attention.png']) {
    expect(existsSync(new URL(`../build/tray/${icon}`, import.meta.url)), icon).toBe(true);
  }
  expect(read('../scripts/build.mjs')).toContain("cpSync(join(ROOT, 'build', 'tray'), join(DIST, 'tray'), { recursive: true });");
});

test('opens each packaged app before its installer is uploaded', () => {
  const workflow = read('../../.github/workflows/desktop-release.yml');
  const [mac = '', windows = ''] = workflow.split('  build-windows:');
  for (const [job, app] of [[mac, 'mac-arm64/Agent Office.app/Contents/MacOS/Agent Office'], [windows, 'win-unpacked/Agent Office.exe']] as const) {
    const check = job.indexOf(`node desktop/scripts/smoke.mjs "desktop/release/${app}"`);
    expect(check).toBeGreaterThan(job.indexOf('--publish never'));
    expect(check).toBeLessThan(job.indexOf('uses: actions/upload-artifact'));
  }
});

test("ships GitHub's tool: each system bundles it before it packs", () => {
  const workflow = read('../../.github/workflows/desktop-release.yml');
  const [mac = '', windows = ''] = workflow.split('  build-windows:');
  for (const job of [mac, windows]) {
    const bundle = job.indexOf('run: pnpm --filter @agent-office/desktop bundle-gh');
    expect(bundle).toBeGreaterThan(0);
    expect(bundle).toBeLessThan(job.indexOf('--publish never'));
  }
  expect(read('../electron-builder.yml')).toContain('  - from: resources/gh\n    to: gh\n');
  expect(JSON.parse(read('../package.json')).scripts['bundle-gh']).toBe('node scripts/bundle-gh.mjs');
  expect(JSON.parse(read('../../package.json')).scripts['desktop:pack'].split(' && ')).toContain('pnpm --filter @agent-office/desktop bundle-gh');
});
