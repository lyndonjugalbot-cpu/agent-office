import { join } from 'node:path';
import { expect, test } from 'vitest';
import { bundledGh } from '../src/gh.js';

test("the installed app uses the copy of GitHub's tool that it ships", () => {
  expect(bundledGh({ isPackaged: true, resourcesPath: '/app/resources', platform: 'darwin' })).toBe(join('/app/resources', 'gh', 'gh'));
  expect(bundledGh({ isPackaged: true, resourcesPath: '/app/resources', platform: 'win32' })).toBe(join('/app/resources', 'gh', 'gh.exe'));
});

test("a development build uses the computer's own", () => {
  expect(bundledGh({ isPackaged: false, resourcesPath: '/app/resources', platform: 'darwin' })).toBeUndefined();
});
