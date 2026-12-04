import type { Approval, StateSnapshot, Task } from '@agent-office/shared';
import { expect, test, type Locator, type Page } from '@playwright/test';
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

interface CameraPose { cx: number; cy: number; zoom: number; gliding: boolean }
interface WalkerPose { agentId: number; x: number; y: number; mode: 'seated' | 'walking' | 'staying' }

const ZOOMS = [16, 24, 36, 54, 80];

/** The camera from the dev-only hook, right now (null until the office is up). */
const camera = (page: Page): Promise<CameraPose | null> =>
  page.evaluate(() => (window as unknown as { __agentOfficeCamera?: () => CameraPose }).__agentOfficeCamera?.() ?? null);

/** The camera from the dev-only hook, once the office is up and any glide has finished. */
async function settledCamera(page: Page): Promise<CameraPose> {
  await expect.poll(async () => (await camera(page))?.gliding).toBe(false);
  return (await camera(page))!;
}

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
  await expect(page.getByTestId('lobby-hiring-desk')).toBeVisible();
  await expect(page.getByTestId('room-sign-marketing')).toHaveCount(0);
  const id = await hire(page, slug);
  await expect(page.getByTestId('room-sign-marketing')).toBeVisible();
  await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'idle');
  const taskId = await giveTask(page, id, 'Write notes E2E-INSTALL');
  try {
    await expect(page.getByTestId(`agent-tag-${id}`)).toHaveAttribute('data-status', 'waiting_for_you');
    await expect(page.getByTestId(`agent-flag-${id}`)).toBeVisible();
    // The speech bubble shows the current action: in the overview for an agent waiting on the owner, and in a focused room.
    await expect(page.getByTestId(`agent-bubble-${id}`)).toBeVisible();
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

test('clicking an agent tag opens its panel', async ({ page }) => {
  await setup(page);
  const nickname = `Tagged ${Date.now()}`;
  const id = await hireNamed(page, nickname);
  await page.getByTestId('room-sign-engineering').click();
  await page.getByTestId(`agent-tag-${id}`).click();
  await expect(page.getByTestId('agent-panel').getByRole('heading', { name: nickname })).toBeVisible();
});

test('name tags show the emoji alone at the two smallest zoom levels', async ({ page }) => {
  await setup(page);
  const nickname = `Compact ${Date.now()}`;
  const id = await hireNamed(page, nickname);
  const tag = page.getByTestId(`agent-tag-${id}`);
  await officeReady(page);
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

test('firing the last agent of the focused room goes back to Overview', async ({ page }) => {
  await setup(page);
  await officeReady(page);
  const office = page.getByTestId('office-map');
  // Game development: fire whoever earlier tests hired there, so this agent is the room's only one.
  const state = (await (await page.request.get('/api/state', { headers: HEADERS })).json()) as StateSnapshot;
  for (const a of state.team.filter((t) => t.division === 'game-development' && t.firedAt === null)) {
    expect((await page.request.delete(`/api/team/${a.id}`, { headers: HEADERS })).ok()).toBeTruthy();
  }
  const id = await hire(page, 'unity-architect');
  await page.getByTestId('room-sign-game-development').click();
  await expect(office).toHaveAttribute('data-focused', 'game-development');
  await settledCamera(page);
  expect((await page.request.delete(`/api/team/${id}`, { headers: HEADERS })).ok()).toBeTruthy();
  await expect(page.getByTestId('room-sign-game-development')).toHaveCount(0);
  await expect(office).toHaveAttribute('data-focused', '');
  const after = await settledCamera(page);
  // The same office loaded fresh opens at Overview: the camera went there.
  await page.reload();
  await expect(page.getByTestId('lobby-hiring-desk')).toBeVisible();
  expect(await settledCamera(page)).toEqual(after);
});

test.describe('camera, with motion', () => {
  // The rest of the suite runs with reduced motion, where every glide is a jump; these tests need the glides.
  test.use({ reducedMotion: 'no-preference' });

  test('click a room then Overview', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await hire(page, SLUG);
    const office = page.getByTestId('office-map');
    await expect(page.getByTestId('room-sign-engineering')).toBeVisible();
    const overview = await settledCamera(page);
    await page.getByTestId('room-sign-engineering').click();
    await expect(office).toHaveAttribute('data-focused', 'engineering');
    const room = await settledCamera(page);
    expect(room.zoom > overview.zoom || room.cx !== overview.cx || room.cy !== overview.cy).toBeTruthy();
    await expect(page.getByTestId('overview-button')).toBeVisible();
    await page.getByTestId('overview-button').click();
    await expect(office).toHaveAttribute('data-focused', '');
    const back = await settledCamera(page);
    expect(back).toEqual(overview);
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
    await hire(page, SLUG);
    await expect(page.getByTestId('room-sign-engineering')).toBeVisible();
    await settledCamera(page);
    const at = await canvasCorner(page);
    await page.getByTestId('room-sign-engineering').click();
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

  test('a second click on the focused room frames it again', async ({ page }) => {
    await setup(page);
    await officeReady(page);
    await hire(page, SLUG);
    const sign = page.getByTestId('room-sign-engineering');
    await sign.click();
    await expect(page.getByTestId('office-map')).toHaveAttribute('data-focused', 'engineering');
    const framed = await settledCamera(page);
    const at = await canvasCorner(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 60, at.y - 20, { steps: 4 });
    await page.mouse.up();
    expect((await settledCamera(page)).cx).not.toBe(framed.cx);
    await sign.click();
    await expect.poll(() => camera(page)).toEqual(framed);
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
    await page.getByTestId('room-sign-engineering').click();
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
    const sign = page.getByTestId('room-sign-engineering');
    await sign.click();
    const framed = await settledCamera(page);
    // The team list opens the panel (the agent's own tag moves while it walks in).
    await page.getByTestId(`team-row-${id}`).click();
    const panel = page.getByTestId('agent-panel');
    await expect(panel).toBeVisible();
    const beside = await settledCamera(page);
    expect(beside).not.toEqual(framed);
    // The room (its sign is centred over it) sits in the middle of the part of the map the panel leaves. The sign is not
    // at the room outline's screen centre: it sits about 1.06 x zoom px right of it for a one-band room and 2.12 x zoom
    // for two, so allow a quarter of the uncovered width either way.
    const canvas = (await page.getByTestId('office-map').locator('canvas').boundingBox())!;
    const panelBox = (await panel.boundingBox())!;
    const s = await centreOf(sign);
    const uncovered = panelBox.x - canvas.x;
    expect(Math.abs(s.x - (canvas.x + uncovered / 2))).toBeLessThanOrEqual(uncovered / 4);
    await panel.getByRole('button', { name: 'Close panel' }).click();
    await expect(panel).toHaveCount(0);
    expect(await settledCamera(page)).toEqual(framed);
  });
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
