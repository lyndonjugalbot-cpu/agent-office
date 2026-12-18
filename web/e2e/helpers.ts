import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ClaudeState, StateSnapshot, TaskStatus } from '@agent-office/shared';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { prepareE2eEnv } from './prepare';

/** Opens the office. The e2e server runs with fake auth signed in, so nothing needs setting up first. */
export async function setup(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('topbar-plan')).toBeVisible();
}

const API_HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };

/** The agents the running test hired through `hire`, so `stopOwnTasks` can clean up after it. */
const hiredByThisTest = new Set<number>();

/** Hires an agent through the API (nickname defaults to the persona name) and returns its id. */
export async function hire(from: Page | APIRequestContext, slug: string, provider?: 'claude' | 'chatgpt'): Promise<number> {
  const request = 'request' in from ? from.request : from;
  const res = await request.post('/api/team', { headers: API_HEADERS, data: provider ? { slug, provider } : { slug } });
  expect(res.ok()).toBeTruthy();
  const id = (await res.json()).id as number;
  hiredByThisTest.add(id);
  return id;
}

/**
 * Stops every task of the agents this test hired that is still queued, working or waiting for the owner. Use it in
 * an afterEach: the server is shared by all tests, so a test that fails half-way must not leave tasks holding
 * concurrency slots (or the queue) for the tests after it. Queued tasks are stopped first, so none starts meanwhile.
 */
export async function stopOwnTasks(page: Page): Promise<void> {
  const agents = new Set(hiredByThisTest);
  hiredByThisTest.clear();
  if (agents.size === 0) return;
  const state = (await (await page.request.get('/api/state', { headers: API_HEADERS })).json()) as StateSnapshot;
  const unfinished: TaskStatus[] = ['queued', 'working', 'waiting_for_you', 'waiting_for_plan'];
  const live = state.tasks.filter((t) => agents.has(t.agentId) && unfinished.includes(t.status));
  live.sort((a, b) => (a.status === 'queued' ? 0 : 1) - (b.status === 'queued' ? 0 : 1));
  // A task can finish between the read and the stop; that 409 is fine.
  for (const t of live) await page.request.post(`/api/tasks/${t.id}/stop`, { headers: API_HEADERS, data: {} });
}

/** A fresh, empty (no git) folder inside the e2e home, so every test works in a folder of its own. */
export function freshFolder(prefix = 'proj'): string {
  return mkdtempSync(join(prepareE2eEnv().home, `${prefix}-`));
}

/** Creates a project in a fresh folder through the API and returns its id. */
export async function createProject(from: Page | APIRequestContext, name: string): Promise<number> {
  const request = 'request' in from ? from.request : from;
  const res = await request.post('/api/projects', { headers: API_HEADERS, data: { name, folderPath: freshFolder() } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as number;
}

type Hooks = { __agentOfficeFloorOf?: (id: number) => string | null; __agentOfficeCamera?: () => { moving: boolean } };

/** The floor id of a present agent, from the dev hook (polls until the office is up). */
export async function floorOf(page: Page, agentId: number): Promise<string> {
  let floor: string | null = null;
  await expect
    .poll(async () => {
      floor = await page.evaluate((id) => (window as unknown as Hooks).__agentOfficeFloorOf?.(id) ?? null, agentId);
      return floor;
    }, { message: `agent ${agentId} has a floor` })
    .not.toBeNull();
  return floor!;
}

/** Waits until no move or turn is running (the dev hook's `moving`). */
export async function waitUntilStill(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Hooks).__agentOfficeCamera?.().moving ?? true))
    .toBe(false);
}

/** From the building view: clicks a floor's sign and waits until data-place is that floor (at turn 0) and nothing is moving. */
export async function enterFloor(page: Page, floorId: string): Promise<void> {
  await page.getByTestId(`floor-sign-${floorId}`).click();
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', `floor:${floorId}:0`);
  await waitUntilStill(page);
}

/** Escape back to the building view from a floor, and wait until nothing is moving. */
export async function leaveToBuilding(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', 'building');
  await waitUntilStill(page);
}

/** Clicks the agent's floor sign and waits until data-place is that floor and nothing is moving. */
export async function enterFloorOf(page: Page, agentId: number): Promise<string> {
  const floor = await floorOf(page, agentId);
  await enterFloor(page, floor);
  return floor;
}

export interface StreetReading {
  opacity: number; cars: number; people: number; frozen: boolean; t: number; wind: number | null; wheels: number[];
  /** How many of today's trees stand in for the look's: 0 unless the look's trees failed. */
  standInTrees: number;
}

/** The street's live state from the dev hook (polls until the office is up). Counts are 0 while models still load. */
export async function street(page: Page): Promise<StreetReading> {
  let reading: StreetReading | null = null;
  await expect
    .poll(async () => {
      reading = await page.evaluate(
        () => (window as unknown as { __agentOfficeStreet?: () => StreetReading }).__agentOfficeStreet?.() ?? null,
      );
      return reading;
    }, { message: 'the street hook exists' })
    .not.toBeNull();
  return reading!;
}

export type LookKind = 'tower' | 'windows' | 'base' | 'props' | 'lamps' | 'trees' | 'cars';
export interface LookReading {
  loaded: boolean; fallback: boolean; bloom: boolean; storeys: number; trims: number[];
  /** Each storey's drawn alpha. */
  shown: number[];
  settled: Record<LookKind, 'loading' | 'loaded' | 'failed'>;
}

/** The office look's state from the dev hook (polls until the office is up). */
export async function look(page: Page): Promise<LookReading> {
  let reading: LookReading | null = null;
  await expect
    .poll(async () => {
      reading = await page.evaluate(
        () => (window as unknown as { __agentOfficeLook?: () => LookReading }).__agentOfficeLook?.() ?? null,
      );
      return reading;
    }, { message: 'the look hook exists' })
    .not.toBeNull();
  return reading!;
}

interface FrameReading { calls: number; triangles: number; leavesDrawn: boolean }

/** What the last whole frame drew (every pass, shadows included), from the dev hook; null until the hook exists. */
export async function renderInfo(page: Page): Promise<FrameReading> {
  let reading: FrameReading | null = null;
  await expect
    .poll(async () => {
      reading = await page.evaluate(
        () => (window as unknown as { __agentOfficeRenderInfo?: () => FrameReading }).__agentOfficeRenderInfo?.() ?? null,
      );
      return reading;
    }, { message: 'the render info hook exists' })
    .not.toBeNull();
  return reading!;
}

/** Signs the e2e server's fake ChatGPT in or out (it reads this file on every check) and has it check now. */
export async function setFakeChatgpt(page: Page, state: 'signed_in' | 'signed_out'): Promise<void> {
  const dir = join(prepareE2eEnv().home, '.agent-office');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'fake-chatgpt'), state);
  const res = await page.request.post('/api/providers/chatgpt/status', { headers: API_HEADERS, data: {} });
  expect(res.ok()).toBeTruthy();
  expect((await res.json()).state).toBe(state);
}

/**
 * Sets the fake sign-in state the e2e server reports (the server reads this file on every check). Unless `check` is
 * false it also asks the server to check now and expects that state back.
 */
export async function setFakeAuth(page: Page, state: ClaudeState, o: { check?: boolean } = {}): Promise<void> {
  const dir = join(prepareE2eEnv().home, '.agent-office');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'fake-auth'), state);
  if (o.check === false) return;
  const res = await page.request.post('/api/claude/status', { headers: API_HEADERS, data: {} });
  expect(res.ok()).toBeTruthy();
  expect((await res.json()).state).toBe(state);
}
