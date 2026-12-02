import type { Approval, StateSnapshot, Task } from '@agent-office/shared';
import { expect, test, type Page } from '@playwright/test';
import { createProject, hire, setup } from './helpers';

const SLUG = 'engineering-frontend-developer';
const HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };

/** Gives the agent a task through the API (in a project of its own) and returns the task id. */
async function giveTask(page: Page, agentId: number, instructions: string): Promise<number> {
  const projectId = await createProject(page, `Office ${Date.now()}`);
  const res = await page.request.post('/api/tasks', { headers: HEADERS, data: { agentId, projectId, instructions } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as Task).id;
}

/** Approves this task's pending approval so the task finishes and does not hold a concurrency slot. */
async function approveTask(page: Page, taskId: number): Promise<void> {
  const state = (await (await page.request.get('/api/state', { headers: HEADERS })).json()) as StateSnapshot;
  const pending = state.approvals.filter((a: Approval) => a.taskId === taskId);
  for (const a of pending) {
    const res = await page.request.post(`/api/approvals/${a.id}`, { headers: HEADERS, data: { decision: 'approve' } });
    expect(res.ok()).toBeTruthy();
  }
}

test('hiring creates a room and the agent shows its status', async ({ page }) => {
  await setup(page);
  const id = await hire(page, SLUG);
  await expect(page.getByTestId('room-sign-engineering')).toBeVisible();
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'idle');
  const taskId = await giveTask(page, id, 'Write notes E2E-INSTALL');
  try {
    await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'waiting_for_you');
    await expect(page.getByTestId(`agent-flag-${id}`)).toBeVisible();
  } finally {
    await approveTask(page, taskId);
  }
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'idle');
});

test('a finished task shows the green tick', async ({ page }) => {
  await setup(page);
  const id = await hire(page, SLUG);
  await giveTask(page, id, 'Quick job [e2e:quick]');
  await expect(page.getByTestId(`agent-tick-${id}`)).toBeVisible();
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'idle');
});

test('a failed task shows the red marker until the owner opens it', async ({ page }) => {
  await setup(page);
  const id = await hire(page, SLUG);
  await giveTask(page, id, 'Break E2E-FAIL');
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'failed');
  await expect(page.getByTestId(`agent-alert-${id}`)).toBeVisible();
  await page.getByTestId(`team-row-${id}`).click();
  await page.getByTestId('agent-panel').getByTestId('tab-activity').click();
  await expect(page.getByTestId('agent-panel').getByTestId('task-status')).toHaveText('Failed');
  await expect(page.getByTestId(`agent-alert-${id}`)).toHaveCount(0);
  // The status itself is unchanged, and the marker stays cleared after a reload.
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'failed');
  await page.reload();
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'failed');
  await expect(page.getByTestId(`agent-alert-${id}`)).toHaveCount(0);
});

test('click a room then Overview', async ({ page }) => {
  await setup(page);
  await hire(page, SLUG);
  const office = page.getByTestId('office-3d');
  await page.getByTestId('room-sign-engineering').click();
  await expect(office).toHaveAttribute('data-focused', 'engineering');
  await expect(page.getByTestId('overview-button')).toBeVisible();
  await page.getByTestId('overview-button').click();
  await expect(office).toHaveAttribute('data-focused', '');
});

test('clicking an agent tag opens its panel', async ({ page }) => {
  await setup(page);
  const id = await hire(page, SLUG);
  await page.getByTestId('room-sign-engineering').click();
  await page.getByTestId(`agent-tag-${id}`).click();
  await expect(page.getByTestId('agent-panel')).toBeVisible();
  await expect(page.getByTestId(`team-row-${id}`)).toHaveClass(/bg-slate-800/);
});

test('the lobby hiring desk and project board open their screens', async ({ page }) => {
  await setup(page);
  await page.getByTestId('lobby-hiring-desk').click();
  await expect(page.getByTestId('roster-search')).toBeVisible();
  // Someone hired while the office is covered gets a desk (and a placed tag) when the office comes back.
  const id = await hire(page, SLUG);
  await page.getByTestId('overview-button').click();
  await expect(page.getByTestId(`agent-tag-${id}`)).toBeVisible();
  await page.getByTestId('lobby-project-board').click();
  await expect(page.getByTestId('project-new')).toBeVisible();
});

test('without WebGL the office says so and the panels still work', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type.startsWith('webgl')) return null;
      return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await setup(page);
  const id = await hire(page, SLUG);
  await expect(page.getByTestId('office-3d-unavailable')).toBeVisible();
  await page.getByTestId(`team-row-${id}`).click();
  await expect(page.getByTestId('agent-panel')).toBeVisible();
  await page.getByTestId('open-hiring').click();
  await expect(page.getByTestId('roster-search')).toBeVisible();
});
