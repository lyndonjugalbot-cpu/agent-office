import type { StateSnapshot } from '@agent-office/shared';
import { expect, test, type Page } from '@playwright/test';
import { createProject, hire, setup, stopOwnTasks } from './helpers';

const SLUG = 'engineering-frontend-developer';
const API_HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };

test.afterEach(async ({ page }) => {
  await stopOwnTasks(page);
  // An automation can't be deleted while its run is still ending, so this waits for each delete to be accepted.
  const state = (await (await page.request.get('/api/state')).json()) as StateSnapshot;
  for (const a of state.automations) {
    await expect.poll(async () => (await page.request.delete(`/api/automations/${a.id}`, { headers: API_HEADERS, data: {} })).status()).toBe(204);
  }
});

/** The office with one agent and one project of the test's own, on the Automations screen. */
async function openAutomations(page: Page): Promise<{ agentId: number; projectId: number }> {
  await setup(page);
  const agentId = await hire(page, SLUG);
  const projectId = await createProject(page, `Automated ${Date.now()}`);
  await page.getByTestId('open-automations').click();
  return { agentId, projectId };
}

test('create the daily report, switch it off, rename it and delete it', async ({ page }) => {
  const { agentId, projectId } = await openAutomations(page);
  await page.getByTestId('automation-report').click();
  const form = page.getByTestId('automation-form');
  await expect(form.getByTestId('automation-name')).toHaveValue('Daily project report');
  await expect(form.getByTestId('automation-next')).toContainText('at 9:00 AM');
  await expect(form.getByTestId('automation-save')).toBeDisabled();
  await form.getByTestId('automation-agent').selectOption(String(agentId));
  await form.getByTestId('automation-project').selectOption(String(projectId));
  await form.getByTestId('automation-save').click();

  const row = page.locator('[data-testid^="automation-row-"]');
  await expect(row).toHaveCount(1);
  const id = (await row.getAttribute('data-testid'))!.slice('automation-row-'.length);
  await expect(row).toContainText('Every day at 9:00 AM');
  await expect(row).toContainText('Next run');

  const toggle = page.getByTestId(`automation-toggle-${id}`);
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(row).not.toContainText('Next run');

  await page.getByTestId(`automation-edit-${id}`).click();
  await form.getByTestId('automation-name').fill('Morning report');
  await form.getByTestId('automation-save').click();
  await expect(row).toContainText('Morning report');
  // Renaming it didn't switch it back on.
  await expect(toggle).toHaveAttribute('aria-checked', 'false');

  await page.getByTestId(`automation-delete-${id}`).click();
  await expect(row).toHaveCount(1);
  await page.getByTestId(`automation-delete-confirm-${id}`).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId('automation-report')).toBeVisible();
});

test('the form follows the schedule and says what a ChatGPT agent can do', async ({ page }) => {
  await openAutomations(page);
  const chatgpt = await hire(page, 'design-ui-designer', 'chatgpt');
  await page.getByTestId('automation-new').click();
  const form = page.getByTestId('automation-form');
  await form.getByTestId('automation-schedule-kind').selectOption('hours');
  await form.getByTestId('automation-every').selectOption('1');
  await expect(form).toContainText("This runs 24 times a day and counts against your plan's limits.");
  await form.getByTestId('automation-schedule-kind').selectOption('weekly');
  await form.getByTestId('automation-day').selectOption('5');
  await form.getByTestId('automation-time').fill('18:30');
  await expect(form.getByTestId('automation-next')).toContainText('at 6:30 PM');
  await form.getByTestId('automation-time').fill('');
  await expect(form.getByTestId('automation-next')).toHaveCount(0);
  await expect(form.getByTestId('automation-budget')).toBeVisible();
  await form.getByTestId('automation-agent').selectOption(String(chatgpt));
  await expect(form).toContainText("This agent works only inside the project folder and can't go online.");
  await expect(form.getByTestId('automation-budget')).toHaveCount(0);
});
