import type { StateSnapshot } from '@agent-office/shared';
import { expect, test, type Page } from '@playwright/test';
import { createProject, setup, stopOwnTasks } from './helpers';

const SLUG = 'engineering-frontend-developer';
const API_HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };

test.afterEach(async ({ page }) => {
  await stopOwnTasks(page);
  // A job left open would keep its CEO task or its steps going for the tests after it.
  const state = (await (await page.request.get('/api/state')).json()) as StateSnapshot;
  for (const j of state.jobs.filter((x) => x.status !== 'done' && x.status !== 'ended')) {
    await page.request.post(`/api/jobs/${j.id}/end`, { headers: API_HEADERS, data: {} });
  }
});

/** Hires an agent with a nickname the fake CEO's plans name. */
async function hireAs(page: Page, nickname: string): Promise<number> {
  const res = await page.request.post('/api/team', { headers: API_HEADERS, data: { slug: SLUG, nickname } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as number;
}

/** Opens the CEO's panel from the top bar and gives it a job in the project; returns the panel. */
async function giveJob(page: Page, projectId: number, text: string) {
  await page.getByTestId('open-ceo').click();
  const panel = page.getByTestId('agent-panel');
  await expect(panel).toHaveAttribute('data-ceo', 'true');
  await panel.getByTestId('tab-new').click();
  await panel.getByTestId('job-project').selectOption(String(projectId));
  await panel.getByTestId('job-text').fill(text);
  await panel.getByTestId('job-submit').click();
  await expect(panel.getByTestId('job-view')).toBeVisible();
  return panel;
}

test('give the CEO a job, approve a changed plan, check step 1, continue and read the result', async ({ page }) => {
  await setup(page);
  await hireAs(page, 'Jobmaya');
  await hireAs(page, 'Jobleo');
  const projectId = await createProject(page, `CEO job ${Date.now()}`);
  const panel = await giveJob(page, projectId, 'E2E-JOB build the contact page');

  await expect(panel.getByTestId('job-status')).toHaveText('A plan is ready for you');
  await expect(page.getByTestId('ceo-dot')).toBeVisible();
  await expect(panel.getByTestId('job-plan-summary')).toHaveText('Design the page, then build it.');
  await expect(panel.getByTestId('plan-steps-check-0')).toBeChecked();
  await panel.getByTestId('plan-steps-instructions-1').fill('E2E-STEP-TWO build the contact page with a thank-you note');
  await panel.getByTestId('job-approve').click();

  await expect(panel.getByTestId('job-status')).toHaveText('Step 1 is ready for you to check');
  await panel.getByTestId('job-step-0').getByText('Result').click();
  await expect(panel.getByTestId('job-step-result-0')).toContainText('Designed the page');
  await expect(panel.getByTestId('job-step-1')).toContainText('with a thank-you note');
  await panel.getByTestId('job-continue').click();

  await expect(panel.getByTestId('job-status')).toHaveText('Done');
  await expect(page.getByTestId('ceo-dot')).toHaveCount(0);
  await panel.getByTestId('job-step-1').getByText('Result').click();
  await expect(panel.getByTestId('job-step-result-1')).toHaveText('Built the page.');
  // The step's activity opens in the CEO's panel.
  await panel.getByTestId('job-step-open-1').click();
  await expect(panel.getByTestId('ceo-activity-owner')).toContainText('Jobleo · Step 2 of 2');
});

test("answer the CEO's question, then approve its plan", async ({ page }) => {
  await setup(page);
  await hireAs(page, 'Askmaya');
  const projectId = await createProject(page, `CEO question ${Date.now()}`);
  const panel = await giveJob(page, projectId, 'E2E-ASK change the page');

  await expect(panel.getByTestId('job-question')).toHaveText('Which page should change?');
  await panel.getByTestId('job-answer-text').fill('The contact page E2E-ANSWERED');
  await panel.getByTestId('job-answer-send').click();
  await expect(panel.getByTestId('job-status')).toHaveText('A plan is ready for you');
  await panel.getByTestId('job-approve').click();
  await expect(panel.getByTestId('job-status')).toHaveText('Done');
});

test('a failed step is retried from its activity and the job finishes', async ({ page }) => {
  await setup(page);
  await hireAs(page, 'Failmaya');
  const projectId = await createProject(page, `CEO retry ${Date.now()}`);
  const panel = await giveJob(page, projectId, 'E2E-FAILJOB fix the footer');

  await expect(panel.getByTestId('job-status')).toHaveText('A plan is ready for you');
  await panel.getByTestId('job-approve').click();
  await expect(panel.getByTestId('job-status')).toHaveText('Step 1 stopped');
  await panel.getByTestId('job-open-stopped').click();
  await panel.getByTestId('reply-text').fill('Try again [e2e:quick]');
  await panel.getByTestId('reply-submit').click();
  await expect(panel.getByTestId('task-status')).toHaveText('Done');

  await panel.getByTestId('tab-jobs').click();
  const row = panel.locator('[data-testid^="job-row-"]').first();
  await expect(row).toHaveAttribute('data-status', 'done');
});

test('the CEO floor stands on top and the CEO button fits the smallest window', async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId('floor-sign-ceo')).toBeVisible();
  await page.setViewportSize({ width: 960, height: 700 });
  const box = (await page.getByTestId('open-ceo').boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(960);
  await page.getByTestId('open-ceo').click();
  await expect(page.getByTestId('office-map')).toHaveAttribute('data-place', /^floor:ceo:/);
});
