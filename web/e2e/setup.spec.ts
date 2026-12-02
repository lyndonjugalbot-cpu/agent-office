import { expect, test } from '@playwright/test';
import { E2E_API_KEY, setup } from './helpers';

// Runs first (the `first-run` project): it needs the fresh server that has no API key yet.
test('first run asks for the API key, then shows the office', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('setup-message')).toContainText('to get started');
  await page.getByTestId('setup-api-key').fill(E2E_API_KEY);
  await page.getByTestId('setup-save').click();
  await expect(page.getByTestId('topbar-spend')).toBeVisible();
});

test('dropped connection shows the banner, then recovers', async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId('reconnecting-banner')).toBeHidden();
  await page.evaluate(() => (window as unknown as { __agentOfficeDropLive: () => void }).__agentOfficeDropLive());
  await expect(page.getByTestId('reconnecting-banner')).toBeVisible();
  await expect(page.getByTestId('reconnecting-banner')).toBeHidden({ timeout: 5000 });
});
