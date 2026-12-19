import { expect, test, type Page } from '@playwright/test';
import { createProject, enterFloorOf, hire, setup, stopOwnTasks } from './helpers';

const HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };
const SLUG = 'engineering-frontend-developer';

test.afterEach(({ page }) => stopOwnTasks(page));

async function giveTask(page: Page, agentId: number, instructions: string): Promise<number> {
  const projectId = await createProject(page, `Providers ${Date.now()}`);
  const res = await page.request.post('/api/tasks', { headers: HEADERS, data: { agentId, projectId, instructions } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as number;
}
async function view(page: Page, id: number): Promise<{ task: { status: string; runningOn?: string | null }; events: { summary: string }[] }> {
  return (await page.request.get(`/api/tasks/${id}`)).json();
}

test('a ChatGPT agent works in its sandbox: no approval, a sandboxed tag, no cost', async ({ page }) => {
  await setup(page);
  const agentId = await hire(page, SLUG, 'chatgpt');
  const projectId = await createProject(page, `ChatGPT ${Date.now()}`);
  await enterFloorOf(page, agentId);
  await page.getByTestId(`team-row-${agentId}`).click();
  const panel = page.getByTestId('agent-panel');
  await panel.getByTestId('task-project').selectOption(String(projectId));
  await panel.getByTestId('task-instructions').fill('Write notes E2E-CHATGPT');
  await expect(panel.getByTestId('task-budget')).toHaveCount(0);
  await expect(panel.getByTestId('task-step-cap')).toHaveText('ChatGPT reports no cost: each run stops after 60 steps.');
  await panel.getByTestId('task-submit').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  await expect(panel.getByTestId('task-size')).toHaveText('Up to 60 steps per run');
  await expect(panel.getByTestId('activity-sandboxed')).toHaveCount(1);
  await expect(panel.locator('[data-testid^="approval-"]')).toHaveCount(0);
  await expect(panel.getByTestId('activity-line').last()).toHaveText('Done · 1 turn');
});

// Last in this file: the ChatGPT limit it sets holds ChatGPT work for a minute after its reset.
test('a ChatGPT limit moves the task to Claude, which finishes it', async ({ page }) => {
  await setup(page);
  const other = await giveTask(page, await hire(page, SLUG, 'claude'), 'Independent E2E-WAIT');
  await expect.poll(async () => (await view(page, other)).task.status).toBe('working');

  const agentId = await hire(page, SLUG, 'chatgpt');
  const gpt = await giveTask(page, agentId, 'Limited E2E-LIMIT');
  await expect.poll(async () => (await view(page, gpt)).task.status).toBe('done');
  const v = await view(page, gpt);
  expect(v.events.map((e) => e.summary)).toContain('Continued on Claude (ChatGPT reached its limit)');
  expect(v.events.map((e) => e.summary)).toContain('Back after the reset');
  expect(v.task.runningOn).toBe('claude');
  expect((await view(page, other)).task.status).toBe('working');

  await enterFloorOf(page, agentId);
  await page.getByTestId(`team-row-${agentId}`).click();
  const panel = page.getByTestId('agent-panel');
  await panel.getByTestId('tab-activity').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  await expect(panel.getByTestId('task-running-on')).toHaveCount(0);
});
