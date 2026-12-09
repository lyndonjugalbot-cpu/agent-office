import { expect, test } from '@playwright/test';
import { setup } from './helpers';

// Runs first (the `first-run` project): it checks the fresh server opens the office with no setup step.
test('the office opens straight away, with no setup screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByTestId('setup-message')).toHaveCount(0);
});

test('dropped connection shows the banner, then recovers', async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId('reconnecting-banner')).toBeHidden();
  await page.evaluate(() => (window as unknown as { __agentOfficeDropLive: () => void }).__agentOfficeDropLive());
  await expect(page.getByTestId('reconnecting-banner')).toBeVisible();
  await expect(page.getByTestId('reconnecting-banner')).toBeHidden({ timeout: 5000 });
});
