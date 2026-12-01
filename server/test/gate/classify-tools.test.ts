import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { classifyTool } from '../../src/gate/classify-tools.js';
import { makeGateContext, type GateContext } from '../../src/gate/types.js';

let base: string;
let home: string;
let realOutside: string;
let ctx: GateContext;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  home = path.join(base, 'home');
  fs.mkdirSync(path.join(home, 'proj', 'My Folder'), { recursive: true });
  fs.writeFileSync(path.join(home, 'proj', 'My Folder', 'Café.md'), 'x');
  fs.mkdirSync(path.join(home, 'outside'));
  fs.writeFileSync(path.join(home, 'outside', 'a.txt'), 'x');
  fs.symlinkSync('../outside', path.join(home, 'proj', 'link-out'));
  fs.mkdirSync(path.join(home, '.agent-office'));
  fs.writeFileSync(path.join(home, '.agent-office', 'config.json'), '{}');
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{}');
  realOutside = fs.realpathSync(path.join(home, 'outside'));
  ctx = makeGateContext({
    projectFolder: path.join(home, 'proj'),
    home,
    blockedRoots: [path.join(home, '.agent-office'), path.join(home, '.claude')],
    findings: SPIKE_FINDINGS,
  });
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

const c = (toolName: string, input: object) => classifyTool({ toolName, input: input as any }, ctx);

describe('classifyTool', () => {
  it('reads inside → allow r2', () => expect(c('Read', { file_path: 'My Folder/Café.md' })).toMatchObject({ decision: 'allow', rule: 2 }));
  it('../ escape → ask r3', () => expect(c('Read', { file_path: '../outside/a.txt' })).toMatchObject({ decision: 'ask', rule: 3 }));
  it('~ path → ask r3', () => expect(c('Read', { file_path: '~/outside/a.txt' })).toMatchObject({ decision: 'ask', rule: 3 }));
  it('symlink out → ask r3', () => expect(c('Read', { file_path: 'link-out/a.txt' })).toMatchObject({ decision: 'ask', rule: 3 }));
  it('new nested file inside → allow', () => expect(c('Write', { file_path: 'new/deep/f.txt' }).decision).toBe('allow'));
  it('new file under symlinked folder → ask', () => expect(c('Write', { file_path: 'link-out/new.txt' }).decision).toBe('ask'));
  it('app data → block r1', () => expect(c('Read', { file_path: '~/.agent-office/config.json' })).toMatchObject({ decision: 'block', rule: 1 }));
  it('claude settings → block r1', () => expect(c('Edit', { file_path: `${home}/.claude/settings.json` }).decision).toBe('block'));
  it('block summary and reason', () => {
    const r = c('Read', { file_path: `${home}/.claude/settings.json` });
    expect(r.summary).toBe(`Blocked: access to a protected folder: ${fs.realpathSync(home)}/.claude/settings.json`);
    expect(r.reason).toBe("Agents can't access the app's own data or your Claude settings.");
  });
  it('glob without path → allow', () => expect(c('Glob', { pattern: '**/*.md' }).decision).toBe('allow'));
  it('glob absolute pattern outside → ask', () => expect(c('Glob', { pattern: '/etc/**' }).decision).toBe('ask'));
  it('glob ~ pattern into blocked root → block', () => expect(c('Glob', { pattern: '~/.claude/**' }).decision).toBe('block'));
  it('grep path outside → ask', () => expect(c('Grep', { pattern: 'x', path: '../outside' }).decision).toBe('ask'));
  it('notebook edit uses notebook_path', () => {
    expect(c('NotebookEdit', { notebook_path: 'n.ipynb' }).decision).toBe('allow');
    expect(c('NotebookEdit', { notebook_path: '../outside/n.ipynb' }).decision).toBe('ask');
  });
  it('web tools → allow r4', () => {
    expect(c('WebSearch', { query: 'x' }).rule).toBe(4);
    expect(c('WebFetch', { url: 'https://a.b' }).decision).toBe('allow');
  });
  it('unknown tool → ask r11', () => expect(c('mcp__x__y', {})).toMatchObject({ decision: 'ask', rule: 11, summary: 'Use the mcp__x__y tool' }));
  it('subagent and Bash fall to r11', () => {
    expect(c('Agent', {})).toMatchObject({ decision: 'ask', rule: 11 });
    expect(c('Bash', { command: 'ls' })).toMatchObject({ decision: 'ask', rule: 11 });
  });
  it('file tool without path → ask r11', () => expect(c('Read', {})).toMatchObject({ decision: 'ask', rule: 11 }));
  it('non-string path → ask r11', () => {
    expect(c('Read', { file_path: 5 })).toMatchObject({ decision: 'ask', rule: 11 });
    expect(c('Grep', { pattern: 'x', path: {} })).toMatchObject({ decision: 'ask', rule: 11 });
  });
  it('summary names the outside path', () => expect(c('Read', { file_path: '../outside/a.txt' }).summary)
    .toBe(`Read or change a file outside the project: ${realOutside}/a.txt`));
});
