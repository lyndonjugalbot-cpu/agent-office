import { defineConfig } from '@playwright/test';
import { prepareE2eEnv } from './e2e/prepare';

const env = prepareE2eEnv();

// On macOS the browser draws with the real GPU (Metal). Headless Chromium otherwise draws in software (SwiftShader),
// and the street's realistic trees make that many times slower than any real machine, so every step of a test waits
// on frames no user would see.
const gpu = process.platform === 'darwin' ? { launchOptions: { args: ['--use-angle=metal'] } } : {};

// Both servers use fixed ports (the API server's 7420, Vite's 7421: the API only trusts that origin in dev mode) and
// reuseExistingServer is false on purpose: if the owner's real app is already running, this run fails loudly
// instead of pointing the tests at real data.
export default defineConfig({
  testDir: 'e2e',
  // One worker, tests in order: every test shares the one API server above (its data, its concurrency setting, its
  // task queue). Tests assert only on what they created, put settings back in a finally, and stop their own unfinished
  // tasks in an afterEach (stopOwnTasks), but they still assume nothing else runs against the server at the same time.
  workers: 1,
  fullyParallel: false,
  reporter: 'list',
  // Reduced motion: agents sit still and the office holds steady, so clicks land on what the tests aim at.
  use: { baseURL: 'http://localhost:7421', reducedMotion: 'reduce' },
  projects: [
    // The "first run" test checks that the fresh server opens the office, so it goes first.
    { name: 'first-run', testMatch: 'setup.spec.ts', use: { browserName: 'chromium', ...gpu } },
    {
      name: 'office', testIgnore: 'setup.spec.ts', dependencies: ['first-run'], use: { browserName: 'chromium', ...gpu },
    },
  ],
  webServer: [
    {
      // tsx directly (not `pnpm dev`, which watches files): the server sees a temporary HOME as well as
      // AGENT_OFFICE_HOME, so the project gate and folder browser never touch the owner's real home.
      command: './node_modules/.bin/tsx src/main.ts',
      cwd: '../server',
      url: 'http://127.0.0.1:7420/api/state',
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        HOME: env.home,
        AGENT_OFFICE_HOME: env.home,
        AGENT_OFFICE_DEV: '1',
        AGENT_OFFICE_ROSTER_URL: `file://${env.rosterRepo}`,
        AGENT_OFFICE_ENGINE: 'fake',
        AGENT_OFFICE_FAKE_AUTH: 'signed_in',
        AGENT_OFFICE_FAKE_SCRIPT: env.fakeScript,
      },
    },
    {
      command: 'pnpm exec vite',
      url: 'http://localhost:7421',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
