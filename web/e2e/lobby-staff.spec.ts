import { expect, test } from '@playwright/test';
import { enterFloorOf, leaveToBuilding, setup } from './helpers';

const JSON_HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };

test('hires up to 3 lobby staff, lists them in Lobby team, enforces the cap, and cleans up', async ({ page }) => {
  await setup(page);
  const hiredIds: number[] = [];
  try {
    for (const [index, nickname] of ['Lobby Reception', 'Lobby Hiring', 'Lobby Board'].entries()) {
      await page.getByTestId('open-hiring').click();
      await page.getByTestId('roster-card-engineering-frontend-developer').click();
      await page.getByTestId('hire-nickname').fill(nickname);
      const lobbyCheckbox = page.getByTestId('hire-lobby');
      await expect(lobbyCheckbox).toBeEnabled();
      await lobbyCheckbox.check();
      await expect(page.getByTestId('hire-department')).toBeDisabled();
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/team') && r.request().method() === 'POST'),
        page.getByTestId('hire-submit').click(),
      ]);
      expect(res.ok()).toBeTruthy();
      const body = await res.json();
      expect(body).toMatchObject({ division: 'lobby', deskIndex: index, nickname });
      hiredIds.push(body.id as number);
    }

    // With 3 lobby staff seated, the UI option is disabled and the server refuses a 4th lobby hire with 409.
    await page.getByTestId('open-hiring').click();
    await page.getByTestId('roster-card-engineering-frontend-developer').click();
    await expect(page.getByTestId('hire-lobby')).toBeDisabled();
    const overflow = await page.request.post('/api/team', {
      headers: JSON_HEADERS,
      data: { slug: 'engineering-frontend-developer', nickname: 'Overflow', department: 'lobby', provider: 'claude' },
    });
    expect(overflow.status()).toBe(409);

    // Return to the office and enter the lobby via the first lobby agent.
    await page.getByRole('button', { name: 'Close' }).click();
    await enterFloorOf(page, hiredIds[0]);
    const list = page.getByTestId('team-list');
    await expect(list).toBeVisible();
    await expect(list).toContainText('Lobby team');
    for (const id of hiredIds) {
      await expect(page.getByTestId(`team-row-${id}`)).toBeVisible();
      await expect(page.getByTestId(`agent-tag-${id}`)).toBeVisible();
    }

    // Selecting a lobby agent opens their panel.
    await page.getByTestId(`team-row-${hiredIds[0]}`).click();
    await expect(page.getByTestId('agent-panel')).toBeVisible();
    await expect(page.getByTestId('agent-panel')).toContainText('Lobby Reception');
    await leaveToBuilding(page);
  } finally {
    for (const id of hiredIds) {
      await page.request.delete(`/api/team/${id}`, { headers: JSON_HEADERS });
    }
  }
});
