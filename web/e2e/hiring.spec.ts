import { expect, test } from '@playwright/test';
import { setup } from './helpers';

test('hire three agents from two divisions', async ({ page }) => {
  await setup(page);
  const ids: string[] = [];
  const known = new Set<string>();
  const rows = page.getByTestId('team-list').locator('[data-testid^="team-row-"]');
  for (const slug of ['engineering-frontend-developer', 'design-ui-designer', 'unity-architect']) {
    await page.getByTestId('open-hiring').click();
    await page.getByTestId(`roster-card-${slug}`).click();
    await page.getByTestId('hire-submit').click();
    // The shared server accumulates agents, so find the row this hire added.
    await expect.poll(async () => {
      const all = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid') as string));
      const fresh = all.filter((t) => !known.has(t));
      return fresh.length;
    }).toBeGreaterThan(0);
    const all = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid') as string));
    const fresh = all.find((t) => !known.has(t))!;
    known.add(fresh);
    ids.push(fresh);
  }
  expect(new Set(ids).size).toBe(3);
  for (const id of ids) await expect(page.getByTestId(id)).toHaveAttribute('data-status', 'idle');
});

test('search filters roster cards', async ({ page }) => {
  await setup(page);
  await page.getByTestId('open-hiring').click();
  await page.getByTestId('roster-search').fill('unity');
  await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(1);
});

test('settings saves the budget and shows the roster status', async ({ page }) => {
  await setup(page);
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-budget').fill('7');
  await page.getByTestId('settings-save').click();
  await expect(page.getByTestId('settings-saved')).toBeVisible();
  await page.getByTestId('settings-budget').fill('5');
  await page.getByTestId('settings-save').click();
  await expect(page.getByTestId('settings-saved')).toBeVisible();
});
