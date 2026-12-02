import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { prepareE2eEnv } from './prepare';

export const E2E_API_KEY = 'sk-test-e2e-000000000000';

/** Saves the API key through the API if the fresh server has none yet, then opens the office. Later tasks add helpers here. */
export async function setup(page: Page): Promise<void> {
  const headers = { origin: 'http://localhost:7421', 'content-type': 'application/json' };
  const settings = await (await page.request.get('/api/settings', { headers })).json();
  if (!settings.apiKeySet) {
    const res = await page.request.put('/api/settings', { headers, data: { apiKey: E2E_API_KEY } });
    expect(res.ok()).toBeTruthy();
  }
  await page.goto('/');
  await expect(page.getByTestId('topbar-spend')).toBeVisible();
}

const API_HEADERS = { origin: 'http://localhost:7421', 'content-type': 'application/json' };

/** Hires an agent through the API (nickname defaults to the persona name) and returns its id. */
export async function hire(from: Page | APIRequestContext, slug: string): Promise<number> {
  const request = 'request' in from ? from.request : from;
  const res = await request.post('/api/team', { headers: API_HEADERS, data: { slug } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as number;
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
