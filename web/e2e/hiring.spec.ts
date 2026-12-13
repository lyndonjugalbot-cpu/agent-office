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
