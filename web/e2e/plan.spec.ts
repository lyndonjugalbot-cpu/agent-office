import { expect, test } from '@playwright/test';
import { setFakeAuth, setup } from './helpers';

test('Settings shows the sign-in and its command, with no API key field', async ({ page }) => {
  try {
    await setFakeAuth(page, 'signed_out');
    await setup(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByTestId('claude-status')).toHaveText('Not signed in');
    await expect(page.getByTestId('claude-command')).toHaveText('pnpm claude-login');
    await expect(page.getByTestId('settings-api-key')).toHaveCount(0);

    await setFakeAuth(page, 'signed_in', { check: false });
    await page.getByTestId('claude-check').click();
    await expect(page.getByTestId('claude-status')).toHaveText('Signed in as you@example.com · Max plan');
  } finally {
    await setFakeAuth(page, 'signed_in');
  }
});
