import type { Approval, StateSnapshot, Task } from '@agent-office/shared';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { treeSpots } from '../src/office/street';
import {
  createProject, enterFloor, enterFloorOf, floorOf, hire, look, renderInfo, setup, stopOwnTasks, street, waitUntilStill,
  type LookReading,
} from './helpers';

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

interface CameraPose { cx: number; cy: number; zoom: number; turn: number; gliding: boolean; moving: boolean; place: string }
interface WalkerPose { agentId: number; x: number; y: number; mode: 'seated' | 'walking' | 'staying' }

/** The wheel's levels up to the closest framing: the three furthest only by hand, past the overview. */
const ZOOMS = [5, 7, 11, 16, 24, 36, 54, 80];

/** The camera from the dev-only hook, right now (null until the office is up). */
const camera = (page: Page): Promise<CameraPose | null> =>
  page.evaluate(() => (window as unknown as { __agentOfficeCamera?: () => CameraPose }).__agentOfficeCamera?.() ?? null);

/** The camera from the dev-only hook, once the office is up and any glide, move or turn has finished. */
async function settledCamera(page: Page): Promise<CameraPose> {
  await expect.poll(async () => { const c = await camera(page); return c !== null && !c.gliding && !c.moving; }).toBe(true);
  return (await camera(page))!;
}

/**
 * Clicks the element with this test id from inside the page and reports, in the same breath, whether the camera is
 * moving: a move lasts well under a second, and a click through Playwright returns after it can have landed.
 */
const clickAndSeeMoving = (page: Page, testId: string): Promise<boolean> =>
  page.evaluate((id) => {
    (document.querySelector(`[data-testid="${id}"]`) as HTMLElement).click();
    return (window as unknown as { __agentOfficeCamera: () => { moving: boolean } }).__agentOfficeCamera().moving;
  }, testId);

/** Where the camera looks, without the motion flags and the place. */
const view = (c: CameraPose): Pick<CameraPose, 'cx' | 'cy' | 'zoom'> => ({ cx: c.cx, cy: c.cy, zoom: c.zoom });

/** Hires through the API with a nickname of its own and returns the id. */
async function hireNamed(page: Page, nickname: string, slug = SLUG): Promise<number> {
  const res = await page.request.post('/api/team', { headers: HEADERS, data: { slug, nickname } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as number;
}

/** Wheels one zoom step at a time, with the pointer on `at`, until the camera is at `zoom`. */
async function zoomTo(page: Page, at: () => Promise<{ x: number; y: number }>, zoom: number): Promise<void> {
  for (let i = 0; i < ZOOMS.length; i++) {
    const z = (await settledCamera(page)).zoom;
    if (z === zoom) return;
    const p = await at();
    await page.mouse.move(p.x, p.y);
    // A pause first, as a person's separate wheel turns have: the wheel steps at most once per 120 ms.
    await page.waitForTimeout(200);
    await page.mouse.wheel(0, z < zoom ? -100 : 100);
    await expect.poll(async () => (await settledCamera(page)).zoom).not.toBe(z);
  }
  expect((await settledCamera(page)).zoom).toBe(zoom);
}

/** Waits until the models are ready and the office is drawn (the loading note is gone). */
const officeReady = (page: Page): Promise<void> => expect(page.getByTestId('office-loading')).toBeHidden({ timeout: 30_000 });

const centreOf = async (loc: Locator): Promise<{ x: number; y: number }> => {
  const b = (await loc.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** The walkers from the dev-only hook. */
const walkers = (page: Page): Promise<WalkerPose[]> =>
  page.evaluate(() => (window as unknown as { __agentOfficeWalkers?: () => WalkerPose[] }).__agentOfficeWalkers?.() ?? []);

/** The agent's point in the viewport from the dev-only hook, or null. */
const screenPoint = (page: Page, id: number): Promise<{ x: number; y: number } | null> =>
  page.evaluate((agentId) => (window as unknown as { __agentOfficeScreenPoint?: (i: number) => { x: number; y: number } | null }).__agentOfficeScreenPoint?.(agentId) ?? null, id);

/** A point on the bare map (bottom-left corner, away from every label). */
async function canvasCorner(page: Page): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('office-map').locator('canvas').boundingBox())!;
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
  await enterFloor(page, 'lobby');
  await expect(page.getByTestId('lobby-hiring-desk')).toBeVisible();
  await page.getByTestId('floor-building').click();
  await expect(page.getByTestId('floor-sign-marketing')).toHaveCount(0);
  const id = await hire(page, slug);
  await expect(page.getByTestId('floor-sign-marketing')).toBeVisible();
  await enterFloorOf(page, id);
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'idle');
  const taskId = await giveTask(page, id, 'Write notes E2E-INSTALL');
  try {
    await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'waiting_for_you');
    await expect(page.getByTestId(`agent-flag-${id}`)).toBeVisible();
    // The speech bubble shows the current action of an agent waiting on the owner.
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
  await enterFloorOf(page, id);
  await giveTask(page, id, 'Quick job [e2e:quick]');
  await expect(page.getByTestId(`agent-tick-${id}`)).toBeVisible();
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'idle');
});

test('a failed task shows the red marker until the owner opens it', async ({ page }) => {
  await setup(page);
  const id = await hire(page, SLUG);
  await enterFloorOf(page, id);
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
  await enterFloorOf(page, id);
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
    await expect(page.getByTestId(`team-row-${a}`)).toHaveAttribute('data-status', 'working');
    tasks.push(await giveTask(page, b, 'Wait in line E2E-WAIT'));
    await expect(page.getByTestId(`team-row-${b}`)).toHaveAttribute('data-status', 'queued');
    // The two may share a floor or not (a floor holds only so many desks): go to b's own.
    await enterFloorOf(page, b);
    await expect(page.getByTestId(`agent-tag-${b}`)).toHaveAttribute('data-status', 'queued');
    await expect(page.getByTestId(`agent-clock-${b}`)).toBeVisible();
  } finally {
    for (const t of tasks.reverse()) await page.request.post(`/api/tasks/${t}/stop`, { headers: HEADERS, data: {} });
    expect((await page.request.put('/api/settings', { headers: HEADERS, data: { concurrency: original } })).ok()).toBeTruthy();
  }
});

test('clicking an agent tag opens its panel', async ({ page }) => {
  await setup(page);
  const nickname = `Tagged ${Date.now()}`;
  const id = await hireNamed(page, nickname);
  await enterFloorOf(page, id);
  await page.getByTestId(`agent-tag-${id}`).click();
  await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
});

test('name tags show the emoji alone at the two smallest zoom levels', async ({ page }) => {
  await setup(page);
  const nickname = `Compact ${Date.now()}`;
  const id = await hireNamed(page, nickname);
  const tag = page.getByTestId(`agent-tag-${id}`);
  await officeReady(page);
  await enterFloorOf(page, id);
  const layer = page.getByTestId('office-map').locator('[data-compact]');
  // The name is always the tag's accessible name and tooltip.
  await expect(tag).toHaveAttribute('aria-label', nickname);
  await expect(tag).toHaveAttribute('title', nickname);
  await expect(tag).toBeVisible();
  await zoomTo(page, () => centreOf(tag), 24);
  await expect(layer).toHaveAttribute('data-compact', 'true');
  await expect(tag.getByText(nickname)).toBeHidden();
  await expect(tag).toHaveAttribute('data-status', 'idle');
  await zoomTo(page, () => centreOf(tag), 36);
  await expect(layer).toHaveAttribute('data-compact', 'false');
  await expect(tag.getByText(nickname)).toBeVisible();
  // Compact or not, the tag opens the panel.
  await zoomTo(page, () => centreOf(tag), 24);
  await tag.click();
  await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
});

test('firing a floor last agent removes it and takes you out', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const office = page.getByTestId('office-map');
  // Game development: no other test hires there but this one. Fire whoever is left, so this agent is the only one on
  // the floor.
  const state = (await (await page.request.get('/api/state', { headers: HEADERS })).json()) as StateSnapshot;
  for (const a of state.team.filter((t) => t.division === 'game-development' && t.firedAt === null)) {
    expect((await page.request.delete(`/api/team/${a.id}`, { headers: HEADERS })).ok()).toBeTruthy();
  }
  await expect(page.getByTestId('floor-sign-game-development')).toHaveCount(0);
  const id = await hire(page, 'unity-architect');
  await expect(page.getByTestId('floor-sign-game-development')).toBeVisible();
  expect(await enterFloorOf(page, id)).toBe('game-development');
  expect((await page.request.delete(`/api/team/${id}`, { headers: HEADERS })).ok()).toBeTruthy();
  await expect(office).toHaveAttribute('data-place', 'building');
  await waitUntilStill(page);
  await expect(page.getByTestId('overview-button')).toBeVisible();
  await expect(page.getByTestId('floor-sign-game-development')).toHaveCount(0);
  // The floor stays gone after a reload.
  await page.reload();
  await expect(page.getByTestId('floor-sign-lobby')).toBeVisible();
  await expect(page.getByTestId('floor-sign-game-development')).toHaveCount(0);
});

test('the building shows a sign for each floor', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const id = await hire(page, SLUG);
  const floor = await floorOf(page, id);
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
  await expect(page.getByTestId('floor-sign-lobby')).toBeVisible();
  await expect(page.getByTestId('floor-sign-lobby')).toHaveAttribute('data-windows', 'working');
  await expect(page.getByTestId(`floor-sign-${floor}`)).toBeVisible();
  await expect(page.getByTestId(`floor-sign-${floor}`)).toHaveAttribute('data-windows', /^(alert|waiting|working|idle)$/);
});

test('clicking a sign enters that floor', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const id = await hire(page, SLUG);
  const office = page.getByTestId('office-map');
  await enterFloor(page, 'lobby');
  await expect(page.getByTestId('floor-bar')).toContainText('G · Lobby');
  await page.getByTestId('floor-building').click();
  await expect(office).toHaveAttribute('data-place', 'building');
  await waitUntilStill(page);
  const floor = await enterFloorOf(page, id);
  await expect(office).toHaveAttribute('data-place', `floor:${floor}:0`);
  await expect(page.getByTestId('floor-bar')).toContainText(/\d+ · Engineering/);
});

test('the rotate buttons and Q/E turn the view', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  await enterFloor(page, 'lobby');
  const office = page.getByTestId('office-map');
  const turned = async (turn: number): Promise<void> => {
    await expect(office).toHaveAttribute('data-place', `floor:lobby:${turn}`);
    await waitUntilStill(page);
  };
  await page.getByTestId('floor-rotate-right').click();
  await turned(1);
  await page.keyboard.press('e');
  await turned(2);
  await page.keyboard.press('q');
  await turned(1);
  await page.getByTestId('floor-rotate-left').click();
  await turned(0);
});

test('Escape and the Building button leave the floor', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const office = page.getByTestId('office-map');
  await enterFloor(page, 'lobby');
  await expect(page.getByTestId('overview-button')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(office).toHaveAttribute('data-place', 'building');
  await waitUntilStill(page);
  await expect(page.getByTestId('overview-button')).toBeVisible();
  await enterFloor(page, 'lobby');
  await page.getByTestId('floor-building').click();
  await expect(office).toHaveAttribute('data-place', 'building');
  await waitUntilStill(page);
  await expect(page.getByTestId('overview-button')).toBeVisible();
});

test('floor up and down change floor and stop at the ends', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const office = page.getByTestId('office-map');
  const floorNumber = async (): Promise<number> => {
    const title = (await page.getByTestId('floor-bar').innerText()).match(/(\d+|G) · /)!;
    return title[1] === 'G' ? 0 : Number(title[1]);
  };
  await enterFloor(page, 'lobby');
  await expect(page.getByTestId('floor-down')).toBeDisabled();
  await expect(page.getByTestId('floor-up')).toBeEnabled();
  expect(await floorNumber()).toBe(0);
  let top = 0;
  for (let i = 0; i < 30 && (await page.getByTestId('floor-up').isEnabled()); i++) {
    await page.getByTestId('floor-up').click();
    await expect.poll(floorNumber).toBe(top + 1);
    await waitUntilStill(page);
    top += 1;
  }
  expect(top).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId('floor-up')).toBeDisabled();
  await expect(page.getByTestId('floor-down')).toBeEnabled();
  expect(await floorNumber()).toBe(top);
  await expect(office).not.toHaveAttribute('data-place', /^floor:lobby:/);
  for (let n = top; n > 0; n--) {
    await page.getByTestId('floor-down').click();
    await expect.poll(floorNumber).toBe(n - 1);
    await waitUntilStill(page);
  }
  await expect(office).toHaveAttribute('data-place', 'floor:lobby:0');
  await expect(page.getByTestId('floor-down')).toBeDisabled();
});

test('a Team list click lands on the agent floor with the panel open', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const nickname = `Listed ${Date.now()}`;
  const id = await hireNamed(page, nickname);
  const floor = await floorOf(page, id);
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
  await page.getByTestId(`team-row-${id}`).click();
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', `floor:${floor}:0`);
  await waitUntilStill(page);
  await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
});

test('an agent waiting for approval turns their floor windows amber', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  // Design: fire whoever earlier tests left there (a 409 for one that still has work is fine), so no other agent's
  // alert or waiting status colours the floor.
  const state = (await (await page.request.get('/api/state', { headers: HEADERS })).json()) as StateSnapshot;
  for (const a of state.team.filter((t) => t.division === 'design' && t.firedAt === null)) {
    await page.request.delete(`/api/team/${a.id}`, { headers: HEADERS });
  }
  const id = await hire(page, 'design-ui-designer');
  const floor = await floorOf(page, id);
  const sign = page.getByTestId(`floor-sign-${floor}`);
  await expect(sign).toHaveAttribute('data-windows', 'idle');
  const taskId = await giveTask(page, id, 'Write notes E2E-INSTALL');
  try {
    await expect(sign).toHaveAttribute('data-windows', 'waiting');
  } finally {
    await approveTask(page, taskId);
  }
  // The agent may work for a moment more before it is idle again.
  await expect(sign).toHaveAttribute('data-windows', 'idle', { timeout: 15_000 });
});

test('keys typed in a text field neither turn nor leave', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const id = await hire(page, SLUG);
  const floor = await enterFloorOf(page, id);
  const office = page.getByTestId('office-map');
  await page.getByTestId(`team-row-${id}`).click();
  const box = page.getByTestId('task-instructions');
  await expect(box).toBeVisible();
  await waitUntilStill(page);
  const place = `floor:${floor}:0`;
  await expect(office).toHaveAttribute('data-place', place);
  await box.focus();
  await page.keyboard.type('qe');
  await page.keyboard.press('Escape');
  await expect(box).toHaveValue('qe');
  await expect(office).toHaveAttribute('data-place', place);
  await waitUntilStill(page);
  await expect(office).toHaveAttribute('data-place', place);
});

test.describe('camera, with motion', () => {
  // The rest of the suite runs with reduced motion, where every glide is a jump; these tests need the glides.
  test.use({ reducedMotion: 'no-preference' });

  test('enter a floor then Building', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const id = await hire(page, SLUG);
    const office = page.getByTestId('office-map');
    const floor = await floorOf(page, id);
    await expect(page.getByTestId(`floor-sign-${floor}`)).toBeVisible();
    const overview = await settledCamera(page);
    // The glide takes 600 ms: the camera is moving, then it lands on the floor.
    expect(await clickAndSeeMoving(page, `floor-sign-${floor}`)).toBe(true);
    await expect(office).toHaveAttribute('data-place', `floor:${floor}:0`);
    const inside = await settledCamera(page);
    expect(inside.zoom > overview.zoom || inside.cx !== overview.cx || inside.cy !== overview.cy).toBeTruthy();
    await expect(page.getByTestId('floor-bar')).toBeVisible();
    await page.getByTestId('floor-building').click();
    await expect(office).toHaveAttribute('data-place', 'building');
    const back = await settledCamera(page);
    expect(view(back)).toEqual(view(overview));
    await expect(page.getByTestId('overview-button')).toBeVisible();
  });

  test('Overview undoes a pan and a zoom even with no room focused', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const first = await settledCamera(page);
    const at = await canvasCorner(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 150, at.y, { steps: 5 });
    await page.mouse.up();
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await settledCamera(page)).zoom).not.toBe(first.zoom);
    const moved = await settledCamera(page);
    expect(moved.cx).not.toBe(first.cx);
    await page.getByTestId('overview-button').click();
    await expect.poll(async () => (await settledCamera(page)).zoom).toBe(first.zoom);
    const back = await settledCamera(page);
    expect(back.cx).toBe(first.cx);
    expect(back.cy).toBe(first.cy);
  });

  test('a drag whose button came up outside the window ends', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const first = await settledCamera(page);
    const at = await canvasCorner(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 50, at.y, { steps: 2 });
    const before = (await settledCamera(page)).cx;
    expect(before).not.toBe(first.cx);
    // The window sees a move with no button held (the release happened outside it): the drag is over.
    await page.evaluate(({ x, y }) => window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 0, clientX: x, clientY: y })), {
      x: at.x + 60, y: at.y,
    });
    await page.mouse.move(at.x + 200, at.y, { steps: 3 });
    await page.mouse.up();
    expect((await settledCamera(page)).cx).toBe(before);
  });

  test('a drag during a glide lands on a zoom level, and the wheel steps from there', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const id = await hire(page, SLUG);
    await enterFloorOf(page, id);
    await settledCamera(page);
    const at = await canvasCorner(page);
    // The agent panel opening slides the view: a glide inside the floor.
    await page.getByTestId(`team-row-${id}`).click();
    expect((await camera(page))?.gliding).toBe(true);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y, { steps: 4 });
    await page.mouse.up();
    const landed = await settledCamera(page);
    expect(ZOOMS).toContain(landed.zoom);
    await page.mouse.wheel(0, 100);
    const out = ZOOMS[Math.max(0, ZOOMS.indexOf(landed.zoom) - 1)];
    await expect.poll(async () => (await settledCamera(page)).zoom).toBe(out);
  });

  test('the Building overview button returns to the overview after a pan', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const id = await hire(page, SLUG);
    const overview = await settledCamera(page);
    await enterFloorOf(page, id);
    const framed = await settledCamera(page);
    const at = await canvasCorner(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 60, at.y - 20, { steps: 4 });
    await page.mouse.up();
    expect((await settledCamera(page)).cx).not.toBe(framed.cx);
    await page.getByTestId('floor-building').click();
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
    expect(view(await settledCamera(page))).toEqual(view(overview));
    await page.getByTestId('overview-button').click();
    expect(view(await settledCamera(page))).toEqual(view(overview));
  });

  test('clicking an agent on the map opens its panel', async ({ page }) => {
    // The walk in from the entrance to a far desk takes a while.
    test.setTimeout(60_000);
    await setup(page);
    // Fire the agents earlier tests left behind (a 409 for one that still has work is fine), so no wandering agent can
    // pass in front of this one. Like the wander test, this assumes later tests hire their own agents.
    const state = (await (await page.request.get('/api/state', { headers: HEADERS })).json()) as StateSnapshot;
    for (const a of state.team) await page.request.delete(`/api/team/${a.id}`, { headers: HEADERS });
    const nickname = `Walker ${Date.now()}`;
    const id = await hireNamed(page, nickname);
    await enterFloorOf(page, id);
    // A new hire walks in from the entrance first.
    const me = async () => (await walkers(page)).find((w) => w.agentId === id);
    await expect.poll(async () => (await me())?.mode, { timeout: 40_000 }).toBe('seated');
    await officeReady(page);
    await settledCamera(page);
    // The agent's screen point from the dev-only hook, polled until its model is placed.
    await expect.poll(() => screenPoint(page, id)).not.toBeNull();
    const p = (await screenPoint(page, id))!;
    expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName, [p.x, p.y])).toBe('CANVAS');
    await page.mouse.click(p.x, p.y);
    await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
  });

  test('a wheel zoom survives the agent panel opening and closing', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const id = await hireNamed(page, `Zoomed ${Date.now()}`);
    await enterFloorOf(page, id);
    const first = await settledCamera(page);
    const box = (await page.getByTestId('office-map').locator('canvas').boundingBox())!;
    // The view centre: the wheel keeps that map point still, so only the zoom changes.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => (await settledCamera(page)).zoom).toBe(ZOOMS[ZOOMS.indexOf(first.zoom) + 1]);
    const zoomed = await settledCamera(page);
    await page.getByTestId(`team-row-${id}`).click();
    const panel = page.getByTestId('agent-panel');
    await expect(panel).toBeVisible();
    // Same zoom; the view slid right by half the panel, so the same point is now centred in the uncovered part.
    await expect.poll(async () => (await camera(page))?.gliding).toBe(false);
    const opened = (await camera(page))!;
    expect(opened.zoom).toBe(zoomed.zoom);
    // The camera's axes run along the isometric floor diagonals, so a slide to the right on screen of 224 / zoom
    // (zoom-1 units) moves the centre by 224 / zoom / sqrt(2) along +x and the same along -y.
    const slide = 224 / zoomed.zoom / Math.SQRT2;
    expect(opened.cx).toBeCloseTo(zoomed.cx + slide, 6);
    expect(opened.cy).toBeCloseTo(zoomed.cy - slide, 6);
    await panel.getByRole('button', { name: 'Close panel' }).click();
    await expect(panel).toHaveCount(0);
    await expect.poll(async () => (await camera(page))?.gliding).toBe(false);
    const closed = (await camera(page))!;
    expect(closed.zoom).toBe(zoomed.zoom);
    expect(closed.cx).toBeCloseTo(zoomed.cx, 6);
    expect(closed.cy).toBeCloseTo(zoomed.cy, 6);
  });

  test('the view frames beside the agent panel, and back when it closes', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const nickname = `Beside ${Date.now()}`;
    const id = await hireNamed(page, nickname);
    await enterFloorOf(page, id);
    const framed = await settledCamera(page);
    // The team list opens the panel (the agent's own tag moves while it walks in).
    await page.getByTestId(`team-row-${id}`).click();
    const panel = page.getByTestId('agent-panel');
    await expect(panel).toBeVisible();
    const beside = await settledCamera(page);
    expect(view(beside)).not.toEqual(view(framed));
    // The floor sits in the part of the map the panel leaves: the agent's tag is not under the panel.
    const panelBox = (await panel.boundingBox())!;
    const t = await centreOf(page.getByTestId(`agent-tag-${id}`));
    expect(t.x).toBeLessThan(panelBox.x);
    await panel.getByRole('button', { name: 'Close panel' }).click();
    await expect(panel).toHaveCount(0);
    expect(view(await settledCamera(page))).toEqual(view(framed));
  });

  test('input during an enter glide is ignored', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const id = await hire(page, SLUG);
    const floor = await floorOf(page, id);
    // All inside the page, so every input lands while the glide runs: the click, then Escape, Q, and a click on the
    // lobby sign (still in the page, or gone; either way it must do nothing).
    const during = await page.evaluate((f) => {
      const w = window as unknown as { __agentOfficeCamera: () => { moving: boolean; place: string } };
      (document.querySelector(`[data-testid="floor-sign-${f}"]`) as HTMLElement).click();
      const started = w.__agentOfficeCamera().moving;
      for (const key of ['Escape', 'q']) window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      (document.querySelector('[data-testid="floor-sign-lobby"]') as HTMLElement | null)?.click();
      return { started, stillMoving: w.__agentOfficeCamera().moving };
    }, floor);
    expect(during).toEqual({ started: true, stillMoving: true });
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', `floor:${floor}:0`);
    await waitUntilStill(page);
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', `floor:${floor}:0`);
  });

  test('a Team list click during a move lands after it', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    const nickname = `Queued ${Date.now()}`;
    const id = await hireNamed(page, nickname);
    const floor = await floorOf(page, id);
    // Both clicks inside the page, so the Team click lands inside the enter move. A microtask later React has handled
    // it (the panel is open, its effects have run) and no frame has run, so the move cannot have landed: the jump to
    // the agent's floor waits, and the office is still headed for the lobby. (Frames are no clock here: the first
    // frame inside a floor can take most of the move.)
    const during = await page.evaluate(async (agentId) => {
      const cam = (window as unknown as { __agentOfficeCamera: () => { moving: boolean; place: string } }).__agentOfficeCamera;
      (document.querySelector('[data-testid="floor-sign-lobby"]') as HTMLElement).click();
      const before = cam().moving;
      (document.querySelector(`[data-testid="team-row-${agentId}"]`) as HTMLElement).click();
      await Promise.resolve();
      const panel = document.querySelector('[data-testid="agent-panel"]') !== null;
      return { before, after: cam().moving, panel, place: cam().place };
    }, id);
    expect(during).toEqual({ before: true, after: true, panel: true, place: 'floor:lobby:0' });
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', new RegExp(`^floor:${floor}:\\d$`));
    await waitUntilStill(page);
    await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
  });

  test('a quarter turn keeps the centre and zoom', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await enterFloor(page, 'lobby');
    const before = await settledCamera(page);
    await page.keyboard.press('e');
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'floor:lobby:1');
    const after = await settledCamera(page);
    expect(after.turn).toBe(1);
    expect(after.zoom).toBe(before.zoom);
    expect(after.cx).toBeCloseTo(before.cx, 6);
    expect(after.cy).toBeCloseTo(before.cy, 6);
  });

  test('the floor labels fade in with the floor and take no clicks until it lands', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    // Inside the page, so the layer is read right after the move's first frame (the office's frame callback runs
    // before this one, which was asked for later). One frame only: the first frame inside a floor can take most of
    // the 600 ms move.
    const during = await page.evaluate(async () => {
      (document.querySelector('[data-testid="floor-sign-lobby"]') as HTMLElement).click();
      await new Promise((r) => requestAnimationFrame(r));
      const layer = document.querySelector('[data-testid="office-labels"]') as HTMLElement;
      const moving = (window as unknown as { __agentOfficeCamera: () => { moving: boolean } }).__agentOfficeCamera().moving;
      return { moving, mode: layer.dataset.mode, inert: layer.inert, opacity: layer.style.opacity };
    });
    expect(during.moving).toBe(true);
    expect(during).toMatchObject({ mode: 'floor', inert: true });
    expect(Number(during.opacity)).toBeLessThan(1);
    await waitUntilStill(page);
    const layer = page.getByTestId('office-labels');
    expect(await layer.evaluate((el: HTMLElement) => ({ inert: el.inert, opacity: el.style.opacity }))).toEqual({ inert: false, opacity: '' });
    // The floor bar is not part of the layer: it never fades.
    await expect(page.getByTestId('floor-bar')).toHaveCSS('opacity', '1');
  });

  test('a drag that starts just before a turn does not freeze the floor', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await enterFloor(page, 'lobby');
    await settledCamera(page);
    const at = await canvasCorner(page);
    // The button goes down before the turn and the pointer moves while it runs.
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.keyboard.press('e');
    await page.mouse.move(at.x + 30, at.y, { steps: 3 });
    await page.mouse.up();
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'floor:lobby:1');
    await waitUntilStill(page);
    expect((await settledCamera(page)).turn).toBe(1);
    // Still answers: Escape leaves.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
    await waitUntilStill(page);
  });
});

test('the lobby hiring desk and project board open their screens', async ({ page }) => {
  await setup(page);
  await enterFloor(page, 'lobby');
  await page.getByTestId('lobby-hiring-desk').click();
  await expect(page.getByTestId('roster-search')).toBeVisible();
  // Someone hired while the office is covered gets a desk (and a placed tag) when the office comes back.
  const id = await hire(page, SLUG);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('lobby-hiring-desk')).toBeVisible();
  await page.getByTestId('floor-building').click();
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
  await enterFloorOf(page, id);
  await expect(page.getByTestId(`agent-tag-${id}`)).toBeVisible();
  await page.getByTestId('floor-building').click();
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
  await enterFloor(page, 'lobby');
  await page.getByTestId('lobby-project-board').click();
  await expect(page.getByTestId('project-new')).toBeVisible();
});

test.describe('wandering', () => {
  // The suite runs with reduced motion (agents sit still); this test needs them to walk.
  test.use({ reducedMotion: 'no-preference' });

  test('an idle agent wanders and returns', async ({ page }) => {
    test.setTimeout(90_000);
    await setup(page);
    // At most a third of the idle agents are away at once. Fire the ones earlier tests left behind (a 409 for one that
    // still has work is fine) so this agent does not compete for a place with a crowd.
    const state = (await (await page.request.get('/api/state', { headers: HEADERS })).json()) as StateSnapshot;
    // Assumes no later test relies on agents hired by earlier tests (every test hires its own).
    for (const a of state.team) await page.request.delete(`/api/team/${a.id}`, { headers: HEADERS });
    const id = await hire(page, SLUG);
    await page.goto('/?wander=fast');
    await enterFloorOf(page, id);
    await expect(page.getByTestId(`agent-tag-${id}`)).toBeVisible();
    const modeOf = async () => (await walkers(page)).find((w) => w.agentId === id)?.mode;
    // Registered and seated first, so a missing walker cannot pass for one that left.
    await expect.poll(modeOf).toBe('seated');
    await expect.poll(async () => { const m = await modeOf(); return m === 'walking' || m === 'staying'; }, { timeout: 10_000 }).toBe(true);
    // The round trip to the farthest spot (30+ tiles each way at 3 tiles/s) takes well over 15 s, so allow a minute.
    await expect.poll(modeOf, { timeout: 60_000 }).toBe('seated');
  });
});

const UNAVAILABLE = "The office couldn't be drawn. Your team is still in the Team list.";

test("office shows a message when it can't be drawn", async ({ page }) => {
  await page.route('**/assets/kenney/**', (r) => r.abort());
  await setup(page);
  await expect(page.getByTestId('office-unavailable')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('office-unavailable')).toHaveText(UNAVAILABLE);
  const nickname = `Listed ${Date.now()}`;
  const id = await hireNamed(page, nickname);
  await expect(page.getByTestId('team-list').getByTestId(`team-row-${id}`)).toBeVisible();
  await page.getByTestId(`team-row-${id}`).click();
  await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
  // With no office to go into, the Team click stays in the building view and Overview stays.
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
  await expect(page.getByTestId('overview-button')).toBeVisible();
  // Hiring still works while the office is unavailable.
  await page.getByTestId('open-hiring').click();
  await expect(page.getByTestId('roster-search')).toBeVisible();
});

test('no WebGL shows the message', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type === 'webgl' || type === 'webgl2') return null;
      return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await setup(page);
  await expect(page.getByTestId('office-unavailable')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('office-unavailable')).toHaveText(UNAVAILABLE);
  await expect(page.getByTestId('office-map').locator('canvas')).toHaveCount(0);
  await expect(page.getByTestId('team-list')).toBeVisible();
});

test('the building view shows the street', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  await expect.poll(async () => (await street(page)).opacity).toBe(1);
  await expect.poll(async () => (await street(page)).cars).toBeGreaterThanOrEqual(1);
  await expect.poll(async () => (await street(page)).people).toBeGreaterThanOrEqual(1);
});

test('entering a floor hides the street and leaving shows it again', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  await expect.poll(async () => (await street(page)).cars).toBeGreaterThanOrEqual(1);
  await enterFloor(page, 'lobby');
  await expect.poll(() => street(page)).toMatchObject({ opacity: 0, cars: 0, people: 0 });
  await page.getByTestId('floor-building').click();
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
  await waitUntilStill(page);
  await expect.poll(async () => (await street(page)).opacity).toBe(1);
  await expect.poll(async () => (await street(page)).cars).toBeGreaterThanOrEqual(1);
});

test('with reduced motion the street stands still', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const first = await street(page);
  expect(first.frozen).toBe(true);
  // One second of page time (not a sleep on the test side): rAF frames keep running while t must not advance.
  await page.evaluate(() => new Promise<void>((done) => {
    const start = performance.now();
    const tick = (): void => (performance.now() - start >= 1000 ? done() : void requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  }));
  const second = await street(page);
  expect(second.frozen).toBe(true);
  expect(second.t).toBe(first.t);
});

test('a street model that fails to load leaves the office working', async ({ page }) => {
  await page.route(/\/assets\/(kenney\/(car-kit|city-kit-roads|nature-kit)|office-look\/(tree|car)-)/, (r) => r.abort());
  await setup(page);
  await officeReady(page);
  await expect(page.getByTestId('office-unavailable')).toHaveCount(0);
  const office = page.getByTestId('office-map');
  await enterFloor(page, 'lobby');
  await page.keyboard.press('Escape');
  await expect(office).toHaveAttribute('data-place', 'building');
  await waitUntilStill(page);
  // Back in the building view the street is drawn: its people (Mini Characters, not blocked) walk, but no car does.
  await expect.poll(async () => (await street(page)).people).toBeGreaterThanOrEqual(1);
  expect((await street(page)).cars).toBe(0);
  const nickname = `Street ${Date.now()}`;
  const id = await hireNamed(page, nickname);
  const floor = await floorOf(page, id);
  await page.getByTestId(`team-row-${id}`).click();
  await expect(office).toHaveAttribute('data-place', `floor:${floor}:0`);
  await waitUntilStill(page);
  await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
});

/** Wheel angles are written per slot, only for cars drawn: slots never drawn are holes. These compare like slots only. */
const drawnWheels = (w: readonly (number | undefined)[]): number => w.filter((a) => a != null).length;
const turned = (a: readonly (number | undefined)[], b: readonly (number | undefined)[]): boolean =>
  a.some((v, i) => v != null && b[i] != null && b[i] !== v);
const heldStill = (a: readonly (number | undefined)[], b: readonly (number | undefined)[]): boolean => {
  const shared = a.map((v, i) => [v, b[i]] as const).filter(([x, y]) => x != null && y != null);
  return shared.length >= 1 && shared.every(([x, y]) => x === y);
};

test.describe('the street, with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('the street moves', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await street(page)).opacity).toBe(1);
    const first = await street(page);
    expect(first.frozen).toBe(false);
    await expect.poll(async () => (await street(page)).t - first.t).toBeGreaterThan(0.8);
    expect((await street(page)).frozen).toBe(false);
  });

  test('the street fades during an enter', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await street(page)).opacity).toBe(1);
    // Sample every frame from before the click until the street is gone (or a safety bound of 10 s).
    const sampled = page.evaluate(() => new Promise<{ mid: boolean; ended: number }>((done) => {
      const read = (): { opacity: number } => (window as unknown as { __agentOfficeStreet: () => { opacity: number } }).__agentOfficeStreet();
      const start = performance.now();
      let mid = false;
      const tick = (): void => {
        const { opacity } = read();
        if (opacity > 0 && opacity < 1) mid = true;
        if ((mid && opacity === 0) || performance.now() - start > 10_000) return done({ mid, ended: opacity });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    await page.getByTestId('floor-sign-lobby').click();
    const result = await sampled;
    expect(result.mid).toBe(true);
    expect(result.ended).toBe(0);
  });

  test('switching reduced motion on freezes the street at once', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await street(page)).frozen).toBe(false);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(async () => (await street(page)).frozen).toBe(true);
    expect((await street(page)).t).toBe(2);
  });

  test('trees sway and wheels turn', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).settled.trees).toBe('loaded');
    await expect.poll(async () => (await look(page)).settled.cars).toBe('loaded');
    await expect.poll(async () => (await street(page)).cars).toBeGreaterThanOrEqual(1);
    await expect.poll(async () => (await street(page)).wind).not.toBeNull();
    await expect.poll(async () => drawnWheels((await street(page)).wheels)).toBeGreaterThanOrEqual(1);
    const first = await street(page);
    await expect.poll(async () => (await street(page)).wind! - first.wind!, { timeout: 1_500 }).toBeGreaterThan(0.8);
    await expect.poll(async () => turned(first.wheels, (await street(page)).wheels)).toBe(true);
  });

  test('switching Reduce Motion on stills trees and wheels at once', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).settled.trees).toBe('loaded');
    await expect.poll(async () => (await look(page)).settled.cars).toBe('loaded');
    await expect.poll(async () => (await street(page)).wind).not.toBeNull();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(async () => (await street(page)).wind).toBe(2);
    await expect.poll(async () => drawnWheels((await street(page)).wheels)).toBeGreaterThanOrEqual(1);
    const first = await street(page);
    await page.waitForTimeout(500);
    expect(heldStill(first.wheels, (await street(page)).wheels)).toBe(true);
  });
});

/** Fires every agent of a division, so no earlier test's status colours its floor (a 409 for one with work is fine). */
async function clearDivision(page: Page, division: string): Promise<void> {
  const state = (await (await page.request.get('/api/state', { headers: HEADERS })).json()) as StateSnapshot;
  for (const a of state.team.filter((t) => t.division === division && t.firedAt === null)) {
    await page.request.delete(`/api/team/${a.id}`, { headers: HEADERS });
  }
}

/** The storey index of a floor sign: the signs come in storey order. */
const storeyOf = (page: Page, floor: string): Promise<number> =>
  page.evaluate(
    (id) => [...document.querySelectorAll('[data-testid^="floor-sign-"]')].findIndex((e) => e.getAttribute('data-testid') === `floor-sign-${id}`),
    floor,
  );

/** A floor sign's state marker: its background colour and its animation, right now. */
const markerOf = async (page: Page, floor: string): Promise<{ colour: string; animation: string }> =>
  page.getByTestId(`floor-sign-${floor}`).locator('[data-marker]').evaluate((el) => {
    const s = getComputedStyle(el);
    return { colour: s.backgroundColor, animation: s.animationName };
  });

/** Hires a designer into an empty Design floor, gives them a task that waits for approval, and returns what the test needs. */
async function waitingFloor(page: Page): Promise<{ floor: string; approve: () => Promise<void> }> {
  await setup(page);
  await officeReady(page);
  await clearDivision(page, 'design');
  const id = await hire(page, 'design-ui-designer');
  const floor = await floorOf(page, id);
  const sign = page.getByTestId(`floor-sign-${floor}`);
  await expect(sign).toHaveAttribute('data-windows', 'idle');
  const taskId = await giveTask(page, id, 'Write notes E2E-INSTALL');
  await expect(sign).toHaveAttribute('data-windows', 'waiting');
  return { floor, approve: () => approveTask(page, taskId) };
}

test.describe('the office look', () => {
  test('the trees and cars load, within the draw budget', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).settled.trees).toBe('loaded');
    await expect.poll(async () => (await look(page)).settled.cars).toBe('loaded');
    await expect.poll(async () => (await street(page)).cars).toBeGreaterThanOrEqual(1);
    // The building overview, every pass of one frame, within spec §7's budgets of 600 draw calls and 2.5 M triangles.
    // 0.8 M or more shows the trees are drawn, not all culled.
    let info = { calls: 0, triangles: 0 };
    await expect.poll(async () => (info = await renderInfo(page)).triangles).toBeGreaterThanOrEqual(800_000);
    expect(info.calls).toBeLessThanOrEqual(600);
    expect(info.triangles).toBeLessThanOrEqual(2_500_000);
  });

  test("with the Draco decoder blocked, today's trees and cars stand in", async ({ page }) => {
    await page.route('**/draco/**', (r) => r.abort());
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).settled.trees).toBe('failed');
    await expect.poll(async () => (await look(page)).settled.cars).toBe('failed');
    await expect.poll(async () => (await look(page)).settled.tower).toBe('loaded');
    await expect.poll(async () => (await look(page)).settled.props).toBe('loaded');
    await expect.poll(async () => (await street(page)).cars).toBeGreaterThanOrEqual(1);
    // One of today's trees stands at every tree spot.
    await expect.poll(async () => (await street(page)).standInTrees).toBe(treeSpots().length);
    expect((await street(page)).wind).toBeNull();
  });

  test("with every look asset blocked, today's cars still drive", async ({ page }) => {
    await page.route('**/assets/office-look/**', (r) => r.abort());
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).settled.trees).toBe('failed');
    await expect.poll(async () => (await look(page)).settled.cars).toBe('failed');
    await expect.poll(async () => (await street(page)).cars).toBeGreaterThanOrEqual(1);
    expect((await street(page)).wind).toBeNull();
  });

  test('under Reduce Motion the trees and wheels hold still', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).settled.trees).toBe('loaded');
    await expect.poll(async () => (await look(page)).settled.cars).toBe('loaded');
    await expect.poll(async () => (await street(page)).wind).toBe(2);
    await expect.poll(async () => drawnWheels((await street(page)).wheels)).toBeGreaterThanOrEqual(1);
    const first = await street(page);
    await page.waitForTimeout(1000);
    const second = await street(page);
    expect(second.wind).toBe(2);
    expect(second.wind).toBe(first.wind);
    expect(heldStill(first.wheels, second.wheels)).toBe(true);
  });

  test('the look loads', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).loaded).toBe(true);
    const reading = await look(page);
    expect(reading.fallback).toBe(false);
    expect(typeof reading.bloom).toBe('boolean');
    await expect(page.getByTestId('floor-sign-lobby')).toBeVisible();
    await expect.poll(async () => (await look(page)).storeys).toBe(await page.locator('[data-testid^="floor-sign-"]').count());
  });

  test.describe('with motion', () => {
    test.use({ reducedMotion: 'no-preference' });

    test("a waiting floor's sign marker turns amber and pulses, then returns to the department colour", async ({ page }) => {
      const { floor, approve } = await waitingFloor(page);
      const sign = page.getByTestId(`floor-sign-${floor}`);
      await expect.poll(async () => (await markerOf(page, floor)).colour).toBe('rgb(245, 158, 11)');
      expect((await markerOf(page, floor)).animation).toBe('sign-pulse');
      await approve();
      await expect(sign).not.toHaveAttribute('data-windows', 'waiting');
      await expect.poll(async () => (await markerOf(page, floor)).animation).toBe('none');
      await expect.poll(async () => (await markerOf(page, floor)).colour).not.toBe('rgb(245, 158, 11)');
    });

    test('entering a floor fades the street and the other storeys away', async ({ page }) => {
      await setup(page);
      await officeReady(page);
      const id = await hire(page, SLUG);
      const floor = await floorOf(page, id);
      await expect(page.getByTestId(`floor-sign-${floor}`)).toBeVisible();
      await expect.poll(async () => (await street(page)).opacity).toBe(1);
      const target = await storeyOf(page, floor);
      // Clicked inside the page, and read after every frame while the move runs. Each frame's staging comes from the
      // time read at its start, so every frame between the click and the landing draws the other storeys strictly
      // between 0 and 1. That holds for the first frame too, however long it stalls (the time is read before the
      // render), so at least one reading falls inside, whatever the frame rate. Two polls a set time apart would not be
      // sure to land inside the 600 ms move: the first frame inside a floor can take most of it.
      const during = await page.evaluate(async (f) => {
        const w = window as unknown as { __agentOfficeCamera: () => { moving: boolean }; __agentOfficeLook: () => LookReading };
        (document.querySelector(`[data-testid="floor-sign-${f}"]`) as HTMLElement).click();
        const readings: number[][] = [];
        for (let i = 0; i < 1000; i++) {
          await new Promise((r) => requestAnimationFrame(r));
          if (!w.__agentOfficeCamera().moving) break;
          readings.push([...w.__agentOfficeLook().shown]);
        }
        return readings;
      }, floor);
      expect(during.length).toBeGreaterThan(0);
      expect(during.some((shown) => shown.some((alpha, i) => i !== target && alpha > 0 && alpha < 1))).toBe(true);
      await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', `floor:${floor}:0`);
      await waitUntilStill(page);
      // Inside the floor the whole tower is hidden: at rest the staging draws every storey at 0, the one entered too
      // (once landed it is no longer the move's target).
      const storeys = (await look(page)).storeys;
      await expect.poll(async () => (await look(page)).shown).toEqual(Array(storeys).fill(0));
      // The street fades with the other storeys (the same staging drives both).
      await expect.poll(async () => (await street(page)).opacity).toBe(0);
    });
  });

  test("under Reduce Motion a waiting floor's marker is amber and still", async ({ page }) => {
    const { floor, approve } = await waitingFloor(page);
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect.poll(async () => (await markerOf(page, floor)).colour).toBe('rgb(245, 158, 11)');
      expect((await markerOf(page, floor)).animation).toBe('none');
    } finally {
      await approve();
    }
  });

  test('with every look asset blocked, the plain office stands in', async ({ page }) => {
    await page.route('**/assets/office-look/**', (r) => r.abort());
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).fallback).toBe(true);
    await expect.poll(async () => (await look(page)).loaded).toBe(true);
    await expect.poll(async () => (await look(page)).settled.tower).toBe('failed');
    await expect(page.getByTestId('office-unavailable')).toHaveCount(0);
    await expect(page.getByTestId('floor-sign-lobby')).toBeVisible();
    // A floor can be entered and left.
    await enterFloor(page, 'lobby');
    await page.getByTestId('floor-building').click();
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
    await waitUntilStill(page);
    // The Team list still works.
    const nickname = `Blocked ${Date.now()}`;
    const id = await hireNamed(page, nickname);
    const floor = await floorOf(page, id);
    await page.getByTestId(`team-row-${id}`).click();
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', `floor:${floor}:0`);
    await waitUntilStill(page);
    await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
  });

  test('with only the pictures blocked, the signs keep their status', async ({ page }) => {
    await page.route(/\/assets\/office-look\/.*\.png/, (r) => r.abort());
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).fallback).toBe(true);
    await expect.poll(async () => (await look(page)).loaded).toBe(true);
    await expect.poll(async () => (await look(page)).settled.windows).toBe('failed');
    await expect.poll(async () => (await look(page)).settled.tower).toBe('loaded');
    await expect(page.getByTestId('floor-sign-lobby')).toHaveAttribute('data-windows', 'working');
    const id = await hire(page, SLUG);
    const floor = await floorOf(page, id);
    await expect(page.getByTestId(`floor-sign-${floor}`)).toHaveAttribute('data-windows', /^(alert|waiting|working|idle)$/);
  });

  test('the tower grows with a new department and shrinks when it empties', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await expect.poll(async () => (await look(page)).loaded).toBe(true);
    // Game development: no other test hires there but this one.
    await clearDivision(page, 'game-development');
    await expect(page.getByTestId('floor-sign-game-development')).toHaveCount(0);
    await expect.poll(async () => (await look(page)).storeys).toBe(await page.locator('[data-testid^="floor-sign-"]').count());
    const before = (await look(page)).storeys;
    const id = await hire(page, 'unity-architect');
    await expect(page.getByTestId('floor-sign-game-development')).toBeVisible();
    await expect.poll(async () => (await look(page)).storeys).toBe(before + 1);
    expect((await page.request.delete(`/api/team/${id}`, { headers: HEADERS })).ok()).toBeTruthy();
    await expect(page.getByTestId('floor-sign-game-development')).toHaveCount(0);
    await expect.poll(async () => (await look(page)).storeys).toBe(before);
  });

  test("the top bar's controls keep their accessible names", async ({ page }) => {
    await setup(page);
    const bar = page.getByRole('banner');
    await expect(bar.getByRole('button', { name: 'Overview', exact: true })).toBeVisible();
    await expect(bar.getByRole('combobox', { name: 'Project' })).toBeVisible();
    // The approvals button keeps its name from before the icons: a flag glyph, a space and the count.
    const count = (await bar.getByTestId('topbar-approvals').innerText()).trim();
    await expect(bar.getByRole('button', { name: `⚑ ${count}`, exact: true })).toBeVisible();
    for (const name of ['Projects', 'Hire', 'Settings']) {
      await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
    }
    // The plan pill is the only new name (it replaced the spend pill).
    await expect(bar.getByRole('button', { name: /^(Plan usage: |Plan limit reached, resets at )/ })).toBeVisible();
  });
});
