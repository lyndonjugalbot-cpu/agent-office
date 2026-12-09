import { expect, test, type Page } from '@playwright/test';
import { createProject, hire, setFakeAuth, setup, stopOwnTasks } from './helpers';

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

test('Settings shows the sign-in and its command, with no API key field', async ({ page }) => {
  try {
    await setFakeAuth(page, 'signed_out');
    await setup(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByTestId('claude-status')).toHaveText('Not signed in');
    await expect(page.getByTestId('claude-command')).toHaveText('pnpm claude-login');
    await expect(page.getByTestId('settings-api-key')).toHaveCount(0);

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
    await expect(page.getByTestId('setup-message')).toHaveCount(0);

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
