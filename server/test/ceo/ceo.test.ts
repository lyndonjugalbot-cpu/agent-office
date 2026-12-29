import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CEO_DIVISION } from '@agent-office/shared';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { FakeEngine } from '../../src/runner/fake-engine.js';

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'ceo-'));
  mkdirSync(join(base, 'real'));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it('the app creates the CEO on its first start and keeps the same one after a restart', () => {
  const start = () => createApp({ home: join(base, 'app'), realHome: join(base, 'real'), engine: new FakeEngine([]) });
  const first = start();
  const ceo = first.team.list().find((a) => a.division === CEO_DIVISION);
  expect(ceo).toMatchObject({ nickname: 'CEO' });
  first.store.close();
  const second = start();
  expect(second.team.list().filter((a) => a.division === CEO_DIVISION).map((a) => a.id)).toEqual([ceo!.id]);
  expect(second.team.departments().map((d) => d.division)).not.toContain(CEO_DIVISION);
  second.store.close();
});
