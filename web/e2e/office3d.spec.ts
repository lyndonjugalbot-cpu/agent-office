import type { Approval, StateSnapshot, Task } from '@agent-office/shared';
import { expect, test, type Page } from '@playwright/test';
import { createProject, hire, setup, stopOwnTasks } from './helpers';

const SLUG = 'engineering-frontend-developer';
const HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };

test.afterEach(({ page }) => stopOwnTasks(page));

/** Gives the agent a task through the API (in a project of its own) and returns the task id. */
async function giveTask(page: Page, agentId: number, instructions: string): Promise<number> {
  const projectId = await createProject(page, `Office ${Date.now()}`);
  const res = await page.request.post('/api/tasks', { headers: HEADERS, data: { agentId, projectId, instructions } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as Task).id;
}

interface CameraPose { x: number; z: number; dist: number; yaw: number; zoom: number; flying: boolean }

/** The camera pose from the dev-only hook, once the office is up and any flight has landed. */
async function settledCamera(page: Page): Promise<CameraPose> {
  const read = () =>
    page.evaluate(() => (window as unknown as { __agentOfficeCamera?: () => CameraPose }).__agentOfficeCamera?.() ?? null);
  await expect.poll(async () => (await read())?.flying).toBe(false);
  return (await read())!;
}

/** A point on the bare canvas (bottom-left corner, away from every label). */
async function canvasCorner(page: Page): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('office-3d').locator('canvas').boundingBox())!;
  return { x: box.x + 20, y: box.y + box.height - 20 };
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
  // Marketing: a division no other test hires into, so its room cannot exist before this hire.
  const slug = 'marketing-video-optimization-specialist';
  await setup(page);
  await expect(page.getByTestId('lobby-hiring-desk')).toBeVisible();
  await expect(page.getByTestId('room-sign-marketing')).toHaveCount(0);
  const id = await hire(page, slug);
  await expect(page.getByTestId('room-sign-marketing')).toBeVisible();
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'idle');
  const taskId = await giveTask(page, id, 'Write notes E2E-INSTALL');
  try {
    await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'waiting_for_you');
    await expect(page.getByTestId(`agent-flag-${id}`)).toBeVisible();
    // The speech bubble shows the current action, in the focused room only.
    await expect(page.getByTestId(`agent-bubble-${id}`)).toHaveCount(0);
    await page.getByTestId('room-sign-marketing').click();
    await expect(page.getByTestId(`agent-bubble-${id}`)).toBeVisible();
    await expect(page.getByTestId(`agent-bubble-${id}`)).not.toBeEmpty();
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

test('a queued task shows the clock', async ({ page }) => {
  await setup(page);
  const original = (await (await page.request.get('/api/settings', { headers: HEADERS })).json()).concurrency as number;
  const tasks: number[] = [];
  try {
    expect((await page.request.put('/api/settings', { headers: HEADERS, data: { concurrency: 1 } })).ok()).toBeTruthy();
    const a = await hire(page, SLUG);
    const b = await hire(page, SLUG);
    tasks.push(await giveTask(page, a, 'Hold the slot E2E-WAIT'));
    await expect(page.getByTestId(`agent-tag-${a}`)).toHaveAttribute('data-status', 'working');
    tasks.push(await giveTask(page, b, 'Wait in line E2E-WAIT'));
    await expect(page.getByTestId(`agent-tag-${b}`)).toHaveAttribute('data-status', 'queued');
    await expect(page.getByTestId(`agent-clock-${b}`)).toBeVisible();
  } finally {
    for (const t of tasks.reverse()) await page.request.post(`/api/tasks/${t}/stop`, { headers: HEADERS, data: {} });
    expect((await page.request.put('/api/settings', { headers: HEADERS, data: { concurrency: original } })).ok()).toBeTruthy();
  }
});

test('click a room then Overview', async ({ page }) => {
  await setup(page);
  await hire(page, SLUG);
  const office = page.getByTestId('office-3d');
  await expect(page.getByTestId('room-sign-engineering')).toBeVisible();
  const overview = await settledCamera(page);
  await page.getByTestId('room-sign-engineering').click();
  await expect(office).toHaveAttribute('data-focused', 'engineering');
  const room = await settledCamera(page);
  expect(room.dist).toBeLessThan(overview.dist);
  expect([room.x, room.z]).not.toEqual([overview.x, overview.z]);
  await expect(page.getByTestId('overview-button')).toBeVisible();
  await page.getByTestId('overview-button').click();
  await expect(office).toHaveAttribute('data-focused', '');
  const back = await settledCamera(page);
  expect(back.x).toBeCloseTo(overview.x);
  expect(back.z).toBeCloseTo(overview.z);
  expect(back.dist).toBeCloseTo(overview.dist);
});

test('Overview undoes a turn and a zoom even with no room focused', async ({ page }) => {
  await setup(page);
  await settledCamera(page);
  const at = await canvasCorner(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 150, at.y, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, 300);
  const turned = await settledCamera(page);
  expect(turned.yaw).not.toBe(0);
  expect(turned.zoom).toBeGreaterThan(1);
  await page.getByTestId('overview-button').click();
  const back = await settledCamera(page);
  expect(back.yaw).toBe(0);
  expect(back.zoom).toBe(1);
});

test('a drag whose button came up outside the window ends', async ({ page }) => {
  await setup(page);
  await settledCamera(page);
  const at = await canvasCorner(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 50, at.y, { steps: 2 });
  const before = (await settledCamera(page)).yaw;
  expect(before).not.toBe(0);
  // The window sees a move with no button held (the release happened outside it): the drag is over.
  await page.evaluate(({ x, y }) => window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 0, clientX: x, clientY: y })), {
    x: at.x + 60, y: at.y,
  });
  await page.mouse.move(at.x + 200, at.y, { steps: 3 });
  await page.mouse.up();
  expect((await settledCamera(page)).yaw).toBe(before);
});

test('clicking an agent tag opens its panel', async ({ page }) => {
  await setup(page);
  const nickname = `Tagged ${Date.now()}`;
  const res = await page.request.post('/api/team', { headers: HEADERS, data: { slug: SLUG, nickname } });
  expect(res.ok()).toBeTruthy();
  const id = (await res.json()).id as number;
  await page.getByTestId('room-sign-engineering').click();
  await page.getByTestId(`agent-tag-${id}`).click();
  await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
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
