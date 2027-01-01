// Opens a packaged app with a throwaway data folder and the fake engine (no plan is used), and checks what only a real
// build can get wrong: the window reaches the server with its key, the database works, an automation runs, the
// CEO plans a job that then runs, closing the window keeps the app going, a file dropped in then starts a run by itself,
// and quitting ends it. Usage: node desktop/scripts/smoke.mjs <executable>
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { _electron } = createRequire(join(REPO, 'web', 'package.json'))('@playwright/test');
const executablePath = resolve(process.argv[2] ?? '');
const WAIT_MS = 60_000;
/** The app looks at a folder every 30 seconds, and a file has to look the same twice. */
const FILES_WAIT_MS = 150_000;

const home = mkdtempSync(join(realpathSync.native(tmpdir()), 'agent-office-smoke-'));
const project = join(home, 'project');
mkdirSync(project);

/** Polls until `check` gives something truthy, and fails the build when it never does. */
async function until(what, check, waitMs = WAIT_MS) {
  const deadline = Date.now() + waitMs;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) {
        console.log(`ok   ${what}`);
        return value;
      }
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out: ${what}`, { cause: last });
}

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ELECTRON')));
const app = await _electron.launch({
  executablePath,
  args: [`--user-data-dir=${join(home, 'profile')}`, '--use-mock-keychain'],
  env: {
    ...env, AGENT_OFFICE_HOME: home, AGENT_OFFICE_ENGINE: 'fake', AGENT_OFFICE_FAKE_AUTH: 'signed_in',
    AGENT_OFFICE_FAKE_SCRIPT: join(REPO, 'web', 'e2e', 'fake-script.json'),
  },
  timeout: WAIT_MS,
});
const child = app.process();
const exited = new Promise((r) => child.once('exit', () => r(true)));
try {
  const page = await app.firstWindow({ timeout: WAIT_MS });
  await until('the office loads in the window', () => page.getByTestId('open-automations').isVisible());

  const outside = await fetch(new URL('/api/state', page.url()));
  if (outside.status !== 401) throw new Error(`A request without the key got ${outside.status}, not 401`);
  console.log('ok   a request without the key is refused');

  const call = (method, path, body) =>
    page.evaluate(async ([m, p, b]) => {
      const res = await fetch(p, { method: m, ...(m === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(b ?? {}) }) });
      if (!res.ok) throw new Error(`${m} ${p}: ${res.status} ${await res.text()}`);
      return res.json();
    }, [method, path, body]);
  const [card] = await until('the bundled roster is there', async () => {
    const roster = await call('GET', '/api/roster');
    return roster.length > 0 && roster;
  });
  const { id: agentId } = await call('POST', '/api/team', { slug: card.slug, nickname: 'Smokey' });
  const { id: projectId } = await call('POST', '/api/projects', { name: 'Smoke', folderPath: project });
  const { id } = await call('POST', '/api/automations', {
    name: 'Smoke', start: { kind: 'daily', time: '09:00' }, steps: [{ agentId, projectId, instructions: 'Check [e2e:quick]' }],
  });
  await call('POST', `/api/automations/${id}/run`);
  await until('an automation runs to the end', async () => (await call('GET', `/api/automations/${id}/runs`))[0]?.status === 'done');

  const job = await call('POST', '/api/jobs', { projectId, text: 'Check the project [e2e:plan]' });
  const proposed = await until('the CEO plans a job', async () => {
    const j = await call('GET', `/api/jobs/${job.id}`);
    return j.status === 'proposed' && j;
  });
  await call('POST', `/api/jobs/${job.id}/approve`, { steps: proposed.plan.steps });
  await until('the job runs to the end', async () => (await call('GET', `/api/jobs/${job.id}`)).status === 'done');

  const { id: filesId } = await call('POST', '/api/automations', {
    name: 'Smoke files', start: { kind: 'files', folder: 'Inbox', internet: false },
    steps: [{ agentId, projectId, instructions: 'Check the files [e2e:quick]' }],
  });

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await until('closing the window only hides it', () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length === 1 && !BrowserWindow.getAllWindows()[0].isVisible()));
  if ((await call('GET', '/api/automations')).length !== 2) throw new Error('The server stopped answering after the window closed');
  console.log('ok   the app keeps going without its window');

  writeFileSync(join(project, 'Inbox', 'invoice 12.txt'), 'Total: 40');
  await until('a file dropped in starts a run by itself', async () => {
    const [run] = await call('GET', `/api/automations/${filesId}/runs`);
    return run?.trigger === 'files' && run.files.join() === 'invoice 12.txt' && run.status === 'done';
  }, FILES_WAIT_MS);

  await app.evaluate(({ app: a }) => a.quit()).catch(() => {}); // the app goes away while it answers
  await until('it quits', () => Promise.race([exited, new Promise((r) => setTimeout(() => r(false), 100))]));
} finally {
  if (child.exitCode === null) child.kill();
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
