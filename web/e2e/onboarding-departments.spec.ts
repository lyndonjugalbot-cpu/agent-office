import { expect, test } from '@playwright/test';
import { setFakeAuth, setFakeChatgpt, setup } from './helpers';

test('locks the office when no runnable provider is signed in and unlocks once one signs in', async ({ page }) => {
  await setup(page);
  try {
    await setFakeAuth(page, 'signed_out');
    await setFakeChatgpt(page, 'signed_out');
    await expect(page.getByTestId('onboarding-gate')).toBeVisible();
    await expect(page.getByTestId('gate-provider-claude')).toBeVisible();
    await expect(page.getByTestId('gate-provider-chatgpt')).toBeVisible();
    await expect(page.getByTestId('gate-provider-gemini')).toBeVisible();
    await expect(page.getByTestId('gate-login-claude')).toBeVisible();
    await expect(page.getByTestId('topbar-plan')).toHaveCount(0);

    await setFakeAuth(page, 'signed_in');
    await expect(page.getByTestId('onboarding-gate')).toHaveCount(0);
    await expect(page.getByTestId('topbar-plan')).toBeVisible();
  } finally {
    await setFakeAuth(page, 'signed_in');
    await setFakeChatgpt(page, 'signed_in');
  }
});

test('adds a custom department, hires an agent into it, and removes it with confirmation', async ({ page }) => {
  await setup(page);
  const label = `Growth Lab ${Date.now()}`;
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  await page.getByTestId('open-departments').click();
  await page.getByTestId('dept-label').fill(label);
  await page.getByTestId('dept-template').selectOption('marketing');
  await page.getByTestId('dept-create').click();
  await expect(page.getByTestId(`dept-row-${slug}`)).toBeVisible();

  await page.getByTestId('open-hiring').click();
  await page.getByTestId('roster-search').fill('frontend');
  await page.getByTestId('roster-card-engineering-frontend-developer').click();
  await page.getByTestId('hire-department').selectOption(slug);
  await page.getByTestId('hire-submit').click();

  await page.getByTestId('open-departments').click();
  await expect(page.getByTestId(`dept-row-${slug}`)).toContainText('1 agent');
  await page.getByTestId(`dept-remove-${slug}`).click();
  await page.getByTestId(`dept-confirm-remove-${slug}`).click();
  await expect(page.getByTestId(`dept-row-${slug}`)).toHaveCount(0);
});
