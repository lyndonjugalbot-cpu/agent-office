import { expect, test } from '@playwright/test';
import { enterFloorOf, leaveToBuilding, setup } from './helpers';

test('hire three agents from two divisions', async ({ page }) => {
  await setup(page);
  const ids: number[] = [];
  for (const slug of ['engineering-frontend-developer', 'design-ui-designer', 'unity-architect']) {
    await page.getByTestId('open-hiring').click();
    await page.getByTestId(`roster-card-${slug}`).click();
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/team') && r.request().method() === 'POST'),
      page.getByTestId('hire-submit').click(),
    ]);
    expect(res.ok()).toBeTruthy();
    ids.push((await res.json()).id as number);
  }
  expect(new Set(ids).size).toBe(3);
  // The server is shared by all tests, so assert only on the rows this test created. The Team list shows one floor.
  for (const id of ids) {
    await enterFloorOf(page, id);
    await expect(page.getByTestId(`team-row-${id}`)).toHaveAttribute('data-status', 'idle');
    await leaveToBuilding(page);
  }
});

test('search filters roster cards', async ({ page }) => {
  await setup(page);
  await page.getByTestId('open-hiring').click();
  await page.getByTestId('roster-search').fill('unity');
  await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(1);
});

test('settings saves the default budget', async ({ page }) => {
  await setup(page);
  const original = (await (await page.request.get('/api/settings')).json()).defaultBudgetUsd as number;
  try {
    await page.getByTestId('open-settings').click();
    await page.getByTestId('settings-budget').fill('7');
    await page.getByTestId('settings-save').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    expect((await (await page.request.get('/api/settings')).json()).defaultBudgetUsd).toBe(7);
  } finally {
    const restored = await page.request.put('/api/settings', {
      headers: { origin: 'http://localhost:7421', 'content-type': 'application/json' },
      data: { defaultBudgetUsd: original },
    });
    expect(restored.ok()).toBeTruthy();
  }
});

test('hiring offers the providers; ChatGPT can be picked, Gemini is coming soon', async ({ page }) => {
  await setup(page);
  await page.getByTestId('open-hiring').click();
  await page.getByTestId('roster-card-engineering-frontend-developer').click();
  const provider = page.getByTestId('hire-provider');
  await expect(provider).toHaveValue('claude');
  await expect(provider.locator('option[value="chatgpt"]')).toBeEnabled();
  await expect(provider.locator('option[value="chatgpt"]')).toHaveText('ChatGPT');
  await expect(provider.locator('option[value="gemini"]')).toBeDisabled();
  await expect(provider.locator('option[value="gemini"]')).toHaveText('Gemini · Coming soon');
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/team') && r.request().method() === 'POST'),
    page.getByTestId('hire-submit').click(),
  ]);
  expect(res.ok()).toBeTruthy();
  expect(await res.json()).toMatchObject({ provider: 'claude', model: 'claude-opus-5-5' });
});

test('settings shows a card per provider and keeps a reordered fallback order', async ({ page }) => {
  await setup(page);
  try {
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('claude-status')).toBeVisible();
    await expect(page.getByTestId('provider-status-chatgpt')).toHaveText('Signed in · ChatGPT plan');
    await expect(page.getByTestId('provider-status-gemini')).toHaveText('Antigravity has no sign-in check yet');
    await expect(page.getByTestId('provider-up-claude')).toBeDisabled();
    await expect(page.getByTestId('provider-down-gemini')).toBeDisabled();
    await page.getByTestId('provider-up-gemini').click();
    await expect(page.getByTestId('provider-order').locator('li').first()).not.toContainText('Gemini');
    await page.getByTestId('provider-up-gemini').click();
    await expect(page.getByTestId('provider-order').locator('li')).toContainText(['Gemini', 'Claude', 'ChatGPT']);
    await page.reload();
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('provider-order').locator('li')).toContainText(['Gemini', 'Claude', 'ChatGPT']);
  } finally {
    await page.request.put('/api/settings', {
      headers: { origin: 'http://localhost:7421', 'content-type': 'application/json' },
      data: { providerOrder: ['claude', 'chatgpt', 'gemini'] },
    });
  }
});
