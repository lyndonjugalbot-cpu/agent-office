import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StateSnapshot } from '@agent-office/shared';
import { expect, test, type Page } from '@playwright/test';
import { createProject, enterFloorOf, hire, setup, stopOwnTasks } from './helpers';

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

/** One agent and one project of the test's own, on the Automations screen, with the agent's floor in the team list. */
async function openAutomations(page: Page): Promise<{ agentId: number; projectId: number }> {
  await setup(page);
  const agentId = await hire(page, SLUG);
  const projectId = await createProject(page, `Automated ${Date.now()}`);
  await enterFloorOf(page, agentId);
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
  await expect(form.getByTestId('automation-budget')).toHaveCount(0);
  await expect(form.getByTestId('automation-sandboxed')).toHaveCount(0);
  await form.getByTestId('automation-agent').selectOption(String(chatgpt));
  await expect(form).toContainText("This agent works only inside the project folder and can't go online.");
  await expect(form.getByTestId('automation-budget')).toHaveCount(0);
});

/** Creates an automation through the form and returns its id. */
async function create(page: Page, name: string, instructions: string, ids: { agentId: number; projectId: number }): Promise<string> {
  await page.getByTestId('automation-new').click();
  const form = page.getByTestId('automation-form');
  await form.getByTestId('automation-name').fill(name);
  await form.getByTestId('automation-agent').selectOption(String(ids.agentId));
  await form.getByTestId('automation-project').selectOption(String(ids.projectId));
  await form.getByTestId('automation-instructions').fill(instructions);
  await form.getByTestId('automation-save').click();
  const row = page.locator('[data-testid^="automation-row-"]');
  await expect(row).toHaveCount(1);
  return (await row.getAttribute('data-testid'))!.slice('automation-row-'.length);
}

test('run now shows the result, and opening the run shows its activity', async ({ page }) => {
  const ids = await openAutomations(page);
  const id = await create(page, 'Quick check', 'Check the project [e2e:quick]', ids);
  await page.getByTestId(`automation-run-${id}`).click();
  await page.getByTestId(`automation-open-${id}`).click();
  const run = page.locator('[data-testid^="run-row-"]');
  await expect(run).toHaveCount(1);
  await expect(run).toContainText('Done');
  await expect(page.locator('[data-testid^="run-result-"]')).toHaveText('Starting the work.');
  await run.click();
  const details = page.getByTestId('run-details');
  await expect(details.getByTestId('task-status')).toHaveText('Done');
  await expect(details.getByTestId('activity-line').first()).toContainText('Starting the work.');
  // The agent's own history leaves the run out and points here.
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByTestId(`team-row-${ids.agentId}`).click();
  const panel = page.getByTestId('agent-panel');
  await panel.getByTestId('tab-history').click();
  await expect(panel).toContainText('No tasks yet.');
  await panel.getByTestId('history-automations').click();
  await expect(page.getByTestId(`automation-row-${id}`)).toBeVisible();
});

/** The folder on disk of a project this test made. */
async function folderOf(page: Page, projectId: number): Promise<string> {
  const state = (await (await page.request.get('/api/state')).json()) as StateSnapshot;
  return state.projects.find((p) => p.id === projectId)!.folderPath;
}

test('the ready-made file automation runs for the files in its folder and lists them', async ({ page }) => {
  const ids = await openAutomations(page);
  await page.getByTestId('automation-files').click();
  const form = page.getByTestId('automation-form');
  await expect(form.getByTestId('automation-name')).toHaveValue('Summarize files I drop in');
  await expect(form.getByTestId('automation-folder')).toHaveValue('Inbox');
  await form.getByTestId('automation-agent').selectOption(String(ids.agentId));
  await form.getByTestId('automation-project').selectOption(String(ids.projectId));
  const words = form.getByTestId('automation-instructions');
  await words.fill(`${await words.inputValue()} [e2e:quick]`);
  await form.getByTestId('automation-save').click();

  const row = page.locator('[data-testid^="automation-row-"]');
  await expect(row).toContainText('When files arrive in Inbox · Watching');
  const id = (await row.getAttribute('data-testid'))!.slice('automation-row-'.length);
  const inbox = join(await folderOf(page, ids.projectId), 'Inbox');
  expect(existsSync(inbox), 'saving it made the folder').toBe(true);

  await page.getByTestId(`automation-run-${id}`).click();
  await expect(row.getByRole('alert')).toHaveText('There are no files in Inbox.');

  writeFileSync(join(inbox, 'invoice 12.txt'), 'Total: 40');
  await page.getByTestId(`automation-run-${id}`).click();
  await expect(page.getByTestId(`automation-last-${id}`)).toContainText('Done');
  await expect(row.getByRole('alert')).toHaveCount(0);
  await page.getByTestId(`automation-open-${id}`).click();
  const run = page.locator('[data-testid^="run-row-"]');
  await expect(run).toHaveCount(1);
  await expect(run).toContainText('1 file');
  await run.click();
  await expect(page.getByTestId('run-files').getByRole('listitem')).toHaveText(['invoice 12.txt']);
  await expect(page.getByTestId('run-details').getByTestId('task-status')).toHaveText('Done');
});

test('the form asks for a folder when files start it, and warns about the internet', async ({ page }) => {
  const ids = await openAutomations(page);
  await page.getByTestId('automation-new').click();
  const form = page.getByTestId('automation-form');
  await form.getByTestId('automation-name').fill('Sort my files');
  await form.getByTestId('automation-agent').selectOption(String(ids.agentId));
  await form.getByTestId('automation-project').selectOption(String(ids.projectId));
  await form.getByTestId('automation-instructions').fill('Sort them');
  const kind = form.getByTestId('automation-schedule-kind');
  await kind.selectOption('files');
  await expect(form.getByTestId('automation-time')).toHaveCount(0);
  await expect(form.getByTestId('automation-next')).toHaveCount(0);
  await expect(form).toContainText('New files in this folder start a run. Files already there are left alone.');
  await expect(form.getByTestId('automation-save')).toBeEnabled();

  await form.getByTestId('automation-folder').fill('../x');
  await expect(form.getByTestId('automation-folder-problem')).toHaveText('Use a folder inside the project, such as Inbox.');
  await expect(form.getByTestId('automation-save')).toBeDisabled();
  await form.getByTestId('automation-folder').fill('Clients/Inbox');
  await expect(form.getByTestId('automation-save')).toBeEnabled();

  await expect(form.getByTestId('automation-internet')).not.toBeChecked();
  await expect(form.getByTestId('automation-internet-warning')).toHaveCount(0);
  await form.getByTestId('automation-internet').check();
  await expect(form.getByTestId('automation-internet-warning')).toContainText('A file can contain hidden instructions.');

  await kind.selectOption('daily');
  await expect(form.getByTestId('automation-folder')).toHaveCount(0);
  await expect(form.getByTestId('automation-time')).toHaveValue('09:00');
});

test('a failed run needs attention until a later one succeeds', async ({ page }) => {
  const ids = await openAutomations(page);
  const id = await create(page, 'Shaky check', 'Check the project E2E-FAIL', ids);
  await expect(page.getByTestId('automations-dot')).toHaveCount(0);
  await page.getByTestId(`automation-run-${id}`).click();
  await expect(page.getByTestId(`automation-problem-${id}`)).toHaveText('The last run failed.');
  await expect(page.getByTestId('automations-dot')).toBeVisible();
  await expect(page.getByTestId(`team-row-${ids.agentId}`)).toHaveAttribute('data-status', 'failed');

  await page.getByTestId(`automation-edit-${id}`).click();
  await page.getByTestId('automation-instructions').fill('Check the project [e2e:quick]');
  await page.getByTestId('automation-save').click();
  await page.getByTestId(`automation-run-${id}`).click();
  await expect(page.getByTestId(`automation-last-${id}`)).toContainText('Done');
  await expect(page.getByTestId(`automation-problem-${id}`)).toHaveCount(0);
  await expect(page.getByTestId('automations-dot')).toHaveCount(0);
  await expect(page.getByTestId(`team-row-${ids.agentId}`)).toHaveAttribute('data-status', 'idle');
});

test('every top bar button fits the smallest window', async ({ page }) => {
  const projectId = await createProject(page, `A project with quite a long name, longer than the top bar has room for ${Date.now()}`);
  await setup(page);
  await page.getByTestId('topbar-project').selectOption(String(projectId));
  for (const width of [960, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    const box = (await page.getByTestId('open-settings').boundingBox())!;
    expect(box.x + box.width, `Settings at ${width} px`).toBeLessThanOrEqual(width);
    const heights = await page.locator('header button').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height));
    expect(Math.max(...heights) - Math.min(...heights), `nothing wraps at ${width} px`).toBeLessThan(2);
  }
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('an older run shows how it ended after the owner replies to it', async ({ page }) => {
  const ids = await openAutomations(page);
  const id = await create(page, 'Shaky check', 'Check the project E2E-FAIL', ids);
  await page.getByTestId(`automation-run-${id}`).click();
  await expect(page.getByTestId(`automation-problem-${id}`)).toBeVisible();
  await page.getByTestId(`automation-edit-${id}`).click();
  await page.getByTestId('automation-instructions').fill('Check the project [e2e:quick]');
  await page.getByTestId('automation-save').click();
  await page.getByTestId(`automation-run-${id}`).click();
  await expect(page.getByTestId(`automation-last-${id}`)).toContainText('Done');

  await page.getByTestId(`automation-open-${id}`).click();
  const older = page.locator('[data-testid^="run-row-"]').nth(1);
  await expect(older).toContainText('Failed');
  await older.click();
  const details = page.getByTestId('run-details');
  await details.getByTestId('reply-text').fill('Try again [e2e:quick]');
  await details.getByTestId('reply-submit').click();
  await expect(details.getByTestId('task-status')).toHaveText('Done');
  await page.getByRole('button', { name: 'All runs' }).click();
  await expect(older).toContainText('Done');
});

test('the days in the list move on overnight while the screen stays open', async ({ page }) => {
  const ids = await openAutomations(page);
  const id = await create(page, 'Morning check', 'Check the project', ids);
  // No clock starts automations here, and the screen says so instead of only promising a time.
  await expect(page.getByTestId('automations-by-hand')).toHaveText('Automations start by themselves only in the desktop app. Run now works here.');
  const state = (await (await page.request.get('/api/state')).json()) as StateSnapshot;
  const next = new Date(state.automations.find((a) => a.id === Number(id))!.nextRunAt!).getTime();
  const row = page.getByTestId(`automation-row-${id}`);
  const at = async (time: number): Promise<void> => {
    await page.clock.setFixedTime(time);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // as when the window is opened again
  };
  const hour = 3_600_000;
  await at(next - 25 * hour);
  await expect(row).toContainText('Next run: Tomorrow at 9:00 AM');
  await at(next - hour);
  await expect(row).toContainText('Next run: Today at 9:00 AM');
  await at(next + 24 * hour);
  await expect(row).toContainText('Due since yesterday at 9:00 AM');
});

test('a two-step automation waits for the owner to check step 1, then runs step 2', async ({ page }) => {
  const ids = await openAutomations(page);
  const second = await hire(page, SLUG);
  await page.getByTestId('automation-new').click();
  const form = page.getByTestId('automation-form');
  await form.getByTestId('automation-name').fill('Review then fix');
  await form.getByTestId('automation-agent').selectOption(String(ids.agentId));
  await form.getByTestId('automation-project').selectOption(String(ids.projectId));
  await form.getByTestId('automation-instructions').fill('Review the project [e2e:quick]');
  await form.getByTestId('automation-steps-add').click();
  await form.getByTestId('automation-steps-agent-0').selectOption(String(second));
  await form.getByTestId('automation-steps-instructions-0').fill('Fix the top problem [e2e:quick]');
  await form.getByTestId('automation-check').check();
  await form.getByTestId('automation-save').click();
  const row = page.locator('[data-testid^="automation-row-"]');
  await expect(row).toHaveCount(1);
  const id = (await row.getAttribute('data-testid'))!.slice('automation-row-'.length);
  await expect(page.getByTestId(`automation-agents-${id}`)).toContainText(' → ');

  await page.getByTestId(`automation-run-${id}`).click();
  await page.getByTestId(`automation-open-${id}`).click();
  await page.locator('[data-testid^="run-row-"]').first().click();
  await expect(page.getByTestId('run-job-status')).toHaveText('Step 1 is ready for you to check');
  await expect(page.getByTestId('run-step-0')).toHaveAttribute('data-status', 'done');
  await page.getByTestId('run-continue').click();
  await expect(page.getByTestId('run-job-status')).toHaveText('Done');
  await expect(page.getByTestId('run-step-1')).toHaveAttribute('data-status', 'done');
});

test('leaving the form with unsaved changes asks first', async ({ page }) => {
  await openAutomations(page);
  await page.getByTestId('automation-new').click();
  const form = page.getByTestId('automation-form');
  await form.getByTestId('automation-name').fill('Half done');
  await form.getByTestId('automation-cancel').click();
  await expect(page.getByTestId('automation-leave')).toBeVisible();
  await page.getByTestId('automation-discard').click();
  await expect(form).toHaveCount(0);
});

test("leaving the screen with a form's changes unsaved asks first", async ({ page }) => {
  await openAutomations(page);
  await page.getByTestId('automation-new').click();
  const form = page.getByTestId('automation-form');
  await form.getByTestId('automation-name').fill('Half done');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('screen-leave')).toBeVisible();
  await page.getByTestId('screen-leave-keep').click();
  await expect(form.getByTestId('automation-name')).toHaveValue('Half done');
  await page.getByTestId('open-projects').click();
  await expect(page.getByTestId('screen-leave')).toBeVisible();
  await page.getByTestId('screen-leave-discard').click();
  await expect(page.getByTestId('project-new')).toBeVisible();
});
