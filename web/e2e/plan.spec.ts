import { expect, test, type Page } from '@playwright/test';
import { createProject, enterFloorOf, hire, leaveToBuilding, setFakeAuth, setFakeChatgpt, setup, stopOwnTasks } from './helpers';

const HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };

test.afterEach(({ page }) => stopOwnTasks(page));

async function createTask(page: Page, instructions: string): Promise<number> {
  const agentId = await hire(page, 'engineering-frontend-developer');
  const projectId = await createProject(page, `Plan ${Date.now()}`);
  const res = await page.request.post('/api/tasks', { headers: HEADERS, data: { agentId, projectId, instructions } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as number;
}

async function statusOf(page: Page, id: number): Promise<string | undefined> {
  const state = await (await page.request.get('/api/state')).json();
  return state.tasks.find((t: { id: number }) => t.id === id)?.status;
}

test('Settings shows the sign-in and its command', async ({ page }) => {
  try {
    await setFakeAuth(page, 'signed_out');
    await setup(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByTestId('claude-status')).toHaveText('Not signed in');
    await expect(page.getByTestId('claude-command')).toHaveText('pnpm claude-login');

    await setFakeAuth(page, 'signed_in', { check: false });
    await page.getByTestId('claude-check').click();
    await expect(page.getByTestId('claude-status')).toHaveText('Signed in as you@example.com · Max plan');
  } finally {
    await setFakeAuth(page, 'signed_in');
  }
});

test('signed out: the office opens, the pill asks to sign in, and a new task waits', async ({ page }) => {
  try {
    await setFakeAuth(page, 'signed_out');
    await setup(page);
    const pill = page.getByTestId('topbar-plan');
    await expect(pill).toHaveText('Sign in to Claude');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in to Claude', exact: true })).toBeVisible();

    const id = await createTask(page, 'Waiting job [e2e:quick]');
    await page.waitForTimeout(1000);
    expect(await statusOf(page, id)).toBe('queued');

    await setFakeAuth(page, 'signed_in', { check: false });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('claude-check').click();
    await expect.poll(() => statusOf(page, id)).toBe('done');
  } finally {
    await setFakeAuth(page, 'signed_in');
  }
});

test('a scripted rate-limit step updates the pill', async ({ page }) => {
  await setup(page);
  await createTask(page, 'Report usage E2E-USAGE');
  await expect(page.getByTestId('topbar-plan')).toHaveText('Plan 42% · Week 18%');
});

// The limit is global to the server: while it is in force no other task starts. Specs run one at a time on one
// worker (playwright.config.ts), and this test only ends after the server has dropped the limit, so it cannot stall
// the rest. The work starts again a minute after the reset shown (M1), so this test takes about 75 s.
test('a scripted limit makes the work wait, then both tasks run', async ({ page }) => {
  test.setTimeout(180_000);
  await setup(page);
  const pill = page.getByTestId('topbar-plan');
  try {
    const a = await hire(page, 'engineering-frontend-developer');
    const b = await hire(page, 'design-ui-designer');
    const projectId = await createProject(page, `Limit ${Date.now()}`);
    const post = async (agentId: number, instructions: string): Promise<number> => {
      const res = await page.request.post('/api/tasks', { headers: HEADERS, data: { agentId, projectId, instructions } });
      expect(res.ok()).toBeTruthy();
      return (await res.json()).id as number;
    };
    // With ChatGPT out the task can't fall back (spec §6): it waits for Claude.
    await setFakeChatgpt(page, 'signed_out');
    const taskA = await post(a, 'Hit the limit E2E-LIMIT');

    await enterFloorOf(page, a);
    const rowA = page.getByTestId(`team-row-${a}`);
    await expect(rowA).toHaveAttribute('data-status', 'waiting_for_plan');
    await expect(rowA).toContainText('Waiting for plan · ');
    await expect(pill).toHaveText(/^Limit · resets /);
    await expect(page.getByTestId(`agent-plan-clock-${a}`)).toBeVisible();

    const taskB = await post(b, '[e2e:quick] after the limit');
    await page.waitForTimeout(1000);
    // b may sit on another floor (a floor holds only so many desks): the Team list shows its own floor.
    await leaveToBuilding(page);
    await enterFloorOf(page, b);
    await expect(page.getByTestId(`team-row-${b}`)).toHaveAttribute('data-status', 'queued');

    await expect.poll(() => statusOf(page, taskA), { timeout: 120_000 }).toBe('done');
    await expect.poll(() => statusOf(page, taskB), { timeout: 40_000 }).toBe('done');
    await expect(pill).not.toHaveText(/^Limit/);
  } finally {
    await setFakeChatgpt(page, 'signed_in');
    // Never leave the server limited for the next spec.
    await expect.poll(async () => (await (await page.request.get('/api/state')).json()).planUsage.limitedUntil, { timeout: 100_000 }).toBeNull();
  }
});
