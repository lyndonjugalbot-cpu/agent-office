import { rmSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createProject, enterFloorOf, freshFolder, hire, setup, stopOwnTasks } from './helpers';

const SLUG = 'engineering-frontend-developer';

test.afterEach(({ page }) => stopOwnTasks(page));

/** Hires an agent and a project, opens the agent's panel and gives it a task. Returns the ids. */
async function startTask(page: Page, instructions: string): Promise<{ agentId: number; projectId: number }> {
  await setup(page);
  const agentId = await hire(page, SLUG);
  const projectId = await createProject(page, `Project ${Date.now()}`);
  await enterFloorOf(page, agentId);
  await page.getByTestId(`team-row-${agentId}`).click();
  const panel = page.getByTestId('agent-panel');
  await panel.getByTestId('task-project').selectOption(String(projectId));
  await expect(panel.getByTestId('task-budget')).toHaveCount(0);
  await panel.getByTestId('task-instructions').fill(instructions);
  await panel.getByTestId('task-submit').click();
  return { agentId, projectId };
}

test('give a task, approve the install, finish', async ({ page }) => {
  const { agentId } = await startTask(page, 'Write notes E2E-INSTALL');
  const panel = page.getByTestId('agent-panel');
  const card = panel.locator('[data-testid^="approval-"]').first();
  await expect(card).toContainText('Install software: `npm install left-pad`');
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'waiting_for_you');
  await card.locator('[data-testid^="approve-"]').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  await expect(panel.getByTestId('activity-line').last()).toHaveText('Done · 1 step');
  await expect(panel).not.toContainText('$');
});

test('an agent waiting on an approval keeps its flag and card when another task is queued for it', async ({ page }) => {
  const { agentId, projectId } = await startTask(page, 'Write notes E2E-INSTALL');
  const panel = page.getByTestId('agent-panel');
  const approve = panel.locator('[data-testid^="approve-"]');
  await expect(approve).toBeVisible();
  const id = (await approve.getAttribute('data-testid'))!.slice('approve-'.length);
  // The server runs one task per agent, so this one waits in the queue behind the approval.
  const queued = await page.request.post('/api/tasks', {
    headers: { origin: 'http://localhost:7421', 'content-type': 'application/json' },
    data: { agentId, projectId, instructions: 'Next job [e2e:quick]' },
  });
  expect(queued.ok()).toBeTruthy();
  const queuedId = (await queued.json()).id as number;
  await expect.poll(async () => {
    const state = await (await page.request.get('/api/state')).json();
    return state.tasks.find((t: { id: number }) => t.id === queuedId)?.status;
  }).toBe('queued');
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'waiting_for_you');
  await expect(page.getByTestId(`agent-flag-${agentId}`)).toBeVisible();
  // Reopened, the panel shows the waiting task with its approval card, not the queued one.
  await panel.getByRole('button', { name: 'Close panel' }).click();
  await page.getByTestId(`team-row-${agentId}`).click();
  await expect(panel.getByTestId('task-status')).toHaveText('Waiting for you');
  await expect(panel.getByTestId(`approve-${id}`)).toBeVisible();
  await panel.getByTestId(`approve-${id}`).click();
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'idle');
});

test('deny with a note reaches the agent', async ({ page }) => {
  const { agentId } = await startTask(page, 'Write notes E2E-INSTALL');
  const panel = page.getByTestId('agent-panel');
  const card = panel.locator('[data-testid^="approval-"]').first();
  await expect(card).toContainText('npm install left-pad');
  await card.locator('[data-testid^="deny-note-"]').fill('use pnpm');
  await card.locator('[data-testid^="deny-"]:not([data-testid^="deny-note-"])').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  // The note is the message of the denied tool call, which the server logs as an action_failed line.
  await expect(panel.locator('[data-testid="activity-line"][data-kind="action_failed"]')).toContainText('use pnpm');
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'idle');
});

test('stop a running task', async ({ page }) => {
  await startTask(page, 'Wait for me E2E-WAIT');
  const panel = page.getByTestId('agent-panel');
  await expect(panel.getByTestId('task-status')).toHaveText('Working');
  await panel.getByTestId('task-stop').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Stopped');
  await expect(panel.getByTestId('task-resume')).toBeVisible();
  await expect(panel.getByTestId('task-stop')).toHaveCount(0);
});

test('reply to a finished task', async ({ page }) => {
  await startTask(page, 'Quick job [e2e:quick]');
  const panel = page.getByTestId('agent-panel');
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  await panel.getByTestId('reply-text').fill('Thanks, one more thing [e2e:quick]');
  await panel.getByTestId('reply-submit').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  await expect(panel.getByTestId('activity-line').filter({ hasText: /^Done · 1 step$/ })).toHaveCount(2);
});

test('an old task outside the snapshot shows its live status after a reply ends it again', async ({ page }) => {
  test.setTimeout(90_000);
  const headers = { origin: 'http://localhost:7421', 'content-type': 'application/json' };
  const taskView = async (id: number) => (await (await page.request.get(`/api/tasks/${id}`)).json()).task as { status: string; costUsd: number };
  await setup(page);
  const agentId = await hire(page, SLUG);
  const projectId = await createProject(page, `Old ${Date.now()}`);
  const create = async (agent: number, instructions: string): Promise<number> => {
    const res = await page.request.post('/api/tasks', { headers, data: { agentId: agent, projectId, instructions } });
    expect(res.ok()).toBeTruthy();
    return (await res.json()).id as number;
  };
  const old = await create(agentId, 'Old job [e2e:quick]');
  await expect.poll(async () => (await taskView(old)).status).toBe('done');
  // The snapshot keeps only the 50 newest finished tasks: push this one out with quick tasks for three other agents.
  const fillers = [await hire(page, SLUG), await hire(page, SLUG), await hire(page, SLUG)];
  const filled: number[] = [];
  for (let i = 0; i < 51; i++) filled.push(await create(fillers[i % 3]!, `Filler ${i} [e2e:quick]`));
  const inSnapshot = async (): Promise<boolean> =>
    ((await (await page.request.get('/api/state')).json()).tasks as Array<{ id: number }>).some((t) => t.id === old);
  await expect.poll(async () => (await taskView(filled.at(-1)!)).status, { timeout: 60_000 }).toBe('done');
  await expect.poll(inSnapshot, { timeout: 30_000 }).toBe(false);

  await enterFloorOf(page, agentId);
  await page.getByTestId(`team-row-${agentId}`).click();
  const panel = page.getByTestId('agent-panel');
  await panel.getByTestId('tab-history').click();
  await panel.getByTestId(`history-task-${old}`).click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  // The reply fails at once, so the task ends failed and leaves the snapshot again.
  await panel.getByTestId('reply-text').fill('Now break E2E-FAIL');
  await panel.getByTestId('reply-submit').click();
  await expect.poll(async () => (await taskView(old)).status).toBe('failed');
  await expect.poll(inSnapshot).toBe(false);
  // The tab keeps the last live row it saw, not the view it loaded first (which said Done).
  await expect(panel.getByTestId('task-status')).toHaveText('Failed');
  await expect(panel.getByTestId('task-resume')).toBeVisible();
});

test('approvals list decides an approval without opening the agent', async ({ page }) => {
  const { agentId } = await startTask(page, 'Write notes E2E-INSTALL');
  const panel = page.getByTestId('agent-panel');
  // This test's own approval, found by its id.
  const approve = panel.locator('[data-testid^="approve-"]');
  await expect(approve).toBeVisible();
  const id = (await approve.getAttribute('data-testid'))!.slice('approve-'.length);
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'waiting_for_you');
  await page.getByTestId('topbar-approvals').click();
  const card = page.getByTestId('approvals-list').getByTestId(`approval-${id}`);
  await expect(card).toContainText('npm install left-pad');
  await card.getByTestId(`approve-${id}`).click();
  // The decided card stays in its place for a moment, showing the answer, before the list closes up.
  await expect(card.getByTestId(`approval-answered-${id}`)).toHaveText('Approved');
  // A finished task no longer counts toward the agent's status, so the row goes back to idle.
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'idle');
  await expect(card).toBeHidden();
});

test('a Claude task that reaches its step limit shows Continue, and Continue picks it up', async ({ page }) => {
  const { agentId } = await startTask(page, 'Big job E2E-MAXTURNS');
  const panel = page.getByTestId('agent-panel');
  await expect(panel.getByTestId('task-status')).toHaveText('Reached its step limit');
  await expect(panel.getByTestId('task-size')).toHaveText('Up to 60 steps per run');
  await expect(panel.getByTestId('activity-line').last()).toHaveText('Reached its step limit · 1 step');
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'limit_reached');
  // Nothing to add first: no budget field, one button.
  await expect(panel.getByTestId('continue-budget')).toHaveCount(0);
  await expect(panel.getByTestId('task-continue')).toHaveCount(0);
  await expect(panel).not.toContainText('$');
  await expect(panel.getByTestId('task-resume')).toHaveText('Continue');
  await panel.getByTestId('task-resume').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  await expect(panel.getByTestId('activity-line').filter({ hasText: 'Picked up where I stopped.' })).toHaveCount(1);
});

test('create a project with the folder browser and see the git warning', async ({ page }) => {
  await setup(page);
  const folder = freshFolder('browse');
  const name = folder.split('/').pop()!;
  await page.getByTestId('open-projects').click();
  await page.getByTestId('project-new').click();
  await page.getByTestId('project-name').fill(`Browsed ${name}`);
  await page.getByTestId(`folder-entry-${name}`).click();
  await expect(page.getByTestId('folder-path')).toHaveText(folder);
  await page.getByTestId('folder-choose').click();
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/projects') && r.request().method() === 'POST'),
    page.getByTestId('project-save').click(),
  ]);
  expect(res.ok()).toBeTruthy();
  const row = page.getByTestId(`project-row-${(await res.json()).id}`);
  await expect(row.getByTestId('git-warning')).toBeVisible();
  await row.getByTestId('git-init').click();
  await expect(row.getByTestId('git-warning')).toBeHidden();
});

test('edit a project: rename and relink a missing folder', async ({ page }) => {
  await setup(page);
  const gone = freshFolder('gone');
  const created = await page.request.post('/api/projects', {
    headers: { origin: 'http://localhost:7421', 'content-type': 'application/json' },
    data: { name: `Relink ${Date.now()}`, folderPath: gone },
  });
  const id = (await created.json()).id as number;
  rmSync(gone, { recursive: true });
  const target = freshFolder('relinked');
  const targetName = target.split('/').pop()!;
  // No event says the folder went; opening the Projects screen loads fresh flags.
  await page.getByTestId('open-projects').click();
  const row = page.getByTestId(`project-row-${id}`);
  await expect(row.getByTestId('folder-missing')).toBeVisible();
  await row.getByTestId(`project-edit-${id}`).click();
  const form = page.getByTestId(`project-edit-form-${id}`);
  await form.getByTestId('project-name').fill('Renamed project');
  await form.getByTestId('folder-change').click();
  await form.getByTestId(`folder-entry-${targetName}`).click();
  await form.getByTestId('folder-choose').click();
  await form.getByTestId('project-save').click();
  await expect(row).toContainText('Renamed project');
  await expect(row).toContainText(target);
  await expect(row.getByTestId('folder-missing')).toHaveCount(0);
});

test('rename a project whose folder is missing without relinking', async ({ page }) => {
  await setup(page);
  const gone = freshFolder('gone');
  const created = await page.request.post('/api/projects', {
    headers: { origin: 'http://localhost:7421', 'content-type': 'application/json' },
    data: { name: `Rename ${Date.now()}`, folderPath: gone },
  });
  const id = (await created.json()).id as number;
  rmSync(gone, { recursive: true });
  await page.getByTestId('open-projects').click();
  const row = page.getByTestId(`project-row-${id}`);
  await expect(row.getByTestId('folder-missing')).toBeVisible();
  await row.getByTestId(`project-edit-${id}`).click();
  await page.getByTestId(`project-edit-form-${id}`).getByTestId('project-name').fill('Renamed only');
  await page.getByTestId(`project-edit-form-${id}`).getByTestId('project-save').click();
  await expect(row).toContainText('Renamed only');
  await expect(row.getByTestId('folder-missing')).toBeVisible();
});
