import { rmSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createProject, freshFolder, hire, setup } from './helpers';

const SLUG = 'engineering-frontend-developer';

/** Hires an agent and a project, opens the agent's panel and gives it a task. Returns the ids. */
async function startTask(page: Page, instructions: string): Promise<{ agentId: number; projectId: number }> {
  await setup(page);
  const agentId = await hire(page, SLUG);
  const projectId = await createProject(page, `Project ${Date.now()}`);
  await page.getByTestId(`team-row-${agentId}`).click();
  const panel = page.getByTestId('agent-panel');
  await panel.getByTestId('task-project').selectOption(String(projectId));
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
  await expect(panel.getByTestId('activity-line').last()).toContainText('$0.01');
});

test('deny with a note reaches the agent', async ({ page }) => {
  await startTask(page, 'Write notes E2E-INSTALL');
  const panel = page.getByTestId('agent-panel');
  const card = panel.locator('[data-testid^="approval-"]').first();
  await expect(card).toContainText('npm install left-pad');
  await card.locator('[data-testid^="deny-note-"]').fill('use pnpm');
  await card.locator('[data-testid^="deny-"]:not([data-testid^="deny-note-"])').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');
  await expect(panel.getByTestId('activity-line').filter({ hasText: 'use pnpm' }).first()).toBeVisible();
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
  await expect(panel.getByTestId('activity-line').filter({ hasText: /^Done · \$/ })).toHaveCount(2);
});

test('approvals list decides an approval without opening the agent', async ({ page }) => {
  const { agentId } = await startTask(page, 'Write notes E2E-INSTALL');
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'waiting_for_you');
  await page.getByTestId('overview-button').click();
  await page.getByTestId('topbar-approvals').click();
  const list = page.getByTestId('approvals-list');
  const card = list.locator('[data-testid^="approval-"]').filter({ hasText: 'npm install left-pad' }).first();
  await expect(card).toBeVisible();
  await card.locator('[data-testid^="approve-"]').click();
  // A finished task no longer counts toward the agent's status, so the row goes back to idle.
  await expect(page.getByTestId(`team-row-${agentId}`)).toHaveAttribute('data-status', 'idle');
  await expect(card).toBeHidden();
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
  await page.getByTestId('open-projects').click();
  const row = page.getByTestId(`project-row-${id}`);
  // The snapshot is refreshed on events only; reopen so the missing folder is seen.
  await page.reload();
  await page.getByTestId('open-projects').click();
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
