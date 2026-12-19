import { expect, test } from '@playwright/test';
import { setup } from './helpers';

// Runs first (the `first-run` project): it checks the fresh server opens the office with no setup step.
test('the office opens straight away, with no setup screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('banner')).toBeVisible();
  // The browser tests expect the GPU (Metal on macOS: see playwright.config.ts). Say so once if this run draws in
  // software instead, but don't fail: only the camera tests are too slow there.
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  });
  if (renderer.includes('SwiftShader')) {
    console.warn(
      `WARNING: Chromium is drawing in software (${renderer}), not on the GPU. The 3D street is very slow there, `
        + 'so the camera tests may time out. The browser tests use the GPU with Metal on macOS.',
    );
  }
});

test('dropped connection shows the banner, then recovers', async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId('reconnecting-banner')).toBeHidden();
  await page.evaluate(() => (window as unknown as { __agentOfficeDropLive: () => void }).__agentOfficeDropLive());
  await expect(page.getByTestId('reconnecting-banner')).toBeVisible();
  await expect(page.getByTestId('reconnecting-banner')).toBeHidden({ timeout: 5000 });
});
