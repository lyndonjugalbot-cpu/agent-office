import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { makeGateFixture } from './fixture.js';
import { classifyTool } from '../../src/gate/classify-tools.js';
import { isInside, UNRESOLVABLE } from '../../src/gate/paths.js';
import { makeGateContext, type GateContext } from '../../src/gate/types.js';

let base: string;
let home: string;
let realOutside: string;
let ctx: GateContext;

beforeEach(() => {
  ({ base, home, realOutside, ctx } = makeGateFixture());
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

  describe('fix round 1', () => {
    it('dangling link to blocked root → block r1', () => {
      fs.symlinkSync(path.join(home, '.claude', 'CLAUDE.md'), path.join(home, 'proj', 'dangling'));
      expect(c('Write', { file_path: 'dangling' })).toMatchObject({ decision: 'block', rule: 1 });
    });
    it('dangling link to outside path → ask r3', () => {
      fs.symlinkSync(path.join(home, 'outside', 'new.txt'), path.join(home, 'proj', 'dangling2'));
      expect(c('Write', { file_path: 'dangling2' })).toMatchObject({ decision: 'ask', rule: 3 });
    });
    it('dangling link chain is resolved', () => {
      fs.symlinkSync(path.join(home, '.claude', 'x.md'), path.join(home, 'proj', 'hop2'));
      fs.symlinkSync('hop2', path.join(home, 'proj', 'hop1'));
      expect(c('Write', { file_path: 'hop1' })).toMatchObject({ decision: 'block', rule: 1 });
    });
    it('symlink loop → ask', () => {
      fs.symlinkSync('loopb', path.join(home, 'proj', 'loopa'));
      fs.symlinkSync('loopa', path.join(home, 'proj', 'loopb'));
      expect(c('Write', { file_path: 'loopa' }).decision).toBe('ask');
    });
    it('symlink followed by .. → block', () =>
      expect(c('Read', { file_path: 'link-out/../.claude/settings.json' }).decision).toBe('block'));
    it('link-out/.. → ask', () => expect(c('Read', { file_path: 'link-out/..' }).decision).toBe('ask'));
    it('glob relative .. patterns', () => {
      expect(c('Glob', { pattern: '../outside/**' }).decision).toBe('ask');
      expect(c('Glob', { pattern: '../.claude/**' }).decision).toBe('block');
      expect(c('Glob', { pattern: '**/*.md' }).decision).toBe('allow');
    });
    const caseInsensitive = (() => {
      const t = fs.mkdtempSync(path.join(os.tmpdir(), 'case-'));
      try {
        return fs.existsSync(t.toUpperCase()) && fs.existsSync(t.toLowerCase());
      } finally {
        fs.rmSync(t, { recursive: true, force: true });
      }
    })();
    it.skipIf(!caseInsensitive)('case variant of blocked root → block', () =>
      expect(c('Read', { file_path: '~/.CLAUDE/settings.json' }).decision).toBe('block'));
    it('blocked root that does not exist yet still blocks', () => {
      const c2 = makeGateContext({
        projectFolder: path.join(home, 'proj'),
        home,
        blockedRoots: [path.join(home, '.not-yet')],
        findings: SPIKE_FINDINGS,
      });
      expect(classifyTool({ toolName: 'Read', input: { file_path: '~/.not-yet/config.json' } }, c2))
        .toMatchObject({ decision: 'block', rule: 1 });
    });
    it('unknown tool with blocked path → block r1', () => {
      expect(c('mcp__fs__read', { path: '~/.claude/settings.json' })).toMatchObject({ decision: 'block', rule: 1 });
      expect(c('mcp__fs__read', { target: '/x', n: 1 })).toMatchObject({ decision: 'ask', rule: 11 });
    });
  });

  describe('group B fixes', () => {
    it('R31: the ~/.claude.json file is a blocked root', () => {
      expect(c('Read', { file_path: '~/.claude.json' })).toMatchObject({ decision: 'block', rule: 1 });
      expect(c('Write', { file_path: `${home}/.claude.json` })).toMatchObject({ decision: 'block', rule: 1 });
      expect(c('Read', { file_path: '~/.claude.jsonx' })).toMatchObject({ decision: 'ask', rule: 3 });
    });
    it.skipIf(process.getuid?.() === 0)('M1: an unresolvable blocked root throws', () => {
      const locked = path.join(base, 'locked');
      fs.mkdirSync(path.join(locked, 'b'), { recursive: true });
      fs.chmodSync(locked, 0o000);
      try {
        expect(() => makeGateContext({ projectFolder: path.join(home, 'proj'), home, blockedRoots: [path.join(locked, 'b')], findings: SPIKE_FINDINGS }))
          .toThrow(/blocked folder/);
      } finally {
        fs.chmodSync(locked, 0o755);
      }
    });
    it('T3: a Glob pattern with a backslash or a brace next to a dot asks', () => {
      for (const pattern of ['.{.,x}/.claude/**', '{.,x}./.claude/**', '.{.,x}/outside/**', '\\.\\./x', 'a\\b', '{.,}{.,}/x',
        '{a,{.,b}}./x', '{.....}/x']) {
        expect(c('Glob', { pattern })).toMatchObject({ decision: 'ask', rule: 3 });
      }
      expect(c('Glob', { pattern: '~/.claude/{a,b}.json' })).toMatchObject({ decision: 'block', rule: 1 });
      for (const pattern of ['**/*.{ts,tsx}', 'src/{a,b}/*.md', '*.{json,md}', '{1..3}.txt', 'x.{a..c}', '**/*.md']) {
        expect(c('Glob', { pattern })).toMatchObject({ decision: 'allow', rule: 2 });
      }
    });
  });

  describe('fix round 2', () => {
    it('isInside is false for the sentinel', () => {
      expect(isInside(UNRESOLVABLE, UNRESOLVABLE)).toBe(false);
      expect(isInside(UNRESOLVABLE, '/')).toBe(false);
    });
    it('a NUL-byte path asks, never allows', () =>
      expect(c('Read', { file_path: 'a\0b' }).decision).toBe('ask'));
    it.skipIf(process.getuid?.() === 0)('unresolvable project folder throws', () => {
      const locked = path.join(base, 'locked');
      fs.mkdirSync(path.join(locked, 'p'), { recursive: true });
      fs.chmodSync(locked, 0o000);
      try {
        expect(() => makeGateContext({ projectFolder: path.join(locked, 'p'), home, blockedRoots: [], findings: SPIKE_FINDINGS }))
          .toThrow(/project folder/);
      } finally {
        fs.chmodSync(locked, 0o755);
      }
    });
    it('glob with .. after the prefix asks', () => {
      expect(c('Glob', { pattern: '{..,x}/.claude/**' })).toMatchObject({ decision: 'ask', rule: 3 });
      expect(c('Glob', { pattern: '*/../../.claude/**' })).toMatchObject({ decision: 'ask', rule: 3 });
      expect(c('Glob', { pattern: '**/*.md' }).decision).toBe('allow');
      expect(c('Glob', { pattern: 'src/**/x..y.ts' }).decision).toBe('allow');
    });
  });

  describe('F5: session tool-results read-back', () => {
    it('allows Read and Grep on the current session tool-results file, and blocks everything else under CLAUDE_CONFIG_DIR', () => {
      let sid: string | null = 'sess-123';
      const claudeDir = path.join(home, '.agent-office', 'claude');
      const trDir = path.join(claudeDir, 'projects', '-tmp-proj', 'sess-123', 'tool-results');
      const otherDir = path.join(claudeDir, 'projects', '-tmp-proj', 'sess-other', 'tool-results');
      fs.mkdirSync(trDir, { recursive: true });
      fs.mkdirSync(otherDir, { recursive: true });
      const outFile = path.join(trDir, 'big-output.txt');
      const otherFile = path.join(otherDir, 'big-output.txt');
      const transcript = path.join(claudeDir, 'projects', '-tmp-proj', 'sess-123.jsonl');
      const claudeMd = path.join(claudeDir, 'CLAUDE.md');
      fs.writeFileSync(outFile, '1\n2\n3\n');
      fs.writeFileSync(otherFile, 'secret\n');
      fs.writeFileSync(transcript, '{}\n');
      fs.writeFileSync(claudeMd, 'marker\n');
      fs.symlinkSync(path.join(home, '.agent-office', 'config.json'), path.join(trDir, 'leak.txt'));

      const scoped = makeGateContext({
        projectFolder: path.join(home, 'proj'),
        home,
        blockedRoots: [path.join(home, '.agent-office'), path.join(home, '.claude'), path.join(home, '.claude.json')],
        findings: SPIKE_FINDINGS,
        claudeConfigDir: claudeDir,
        sessionId: () => sid,
      });
      const check = (toolName: string, input: Record<string, unknown>) => classifyTool({ toolName, input }, scoped);

      // Allowed: Read and Grep on a file inside this session's tool-results/
      expect(check('Read', { file_path: outFile })).toMatchObject({ decision: 'allow', rule: 2 });
      expect(check('Grep', { path: outFile, pattern: '2' })).toMatchObject({ decision: 'allow', rule: 2 });

      // Blocked: writes, edits, Glob, unknown tools even on this session's tool-results/
      expect(check('Write', { file_path: outFile, content: 'x' })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('Edit', { file_path: outFile, old_string: '1', new_string: '9' })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('NotebookEdit', { notebook_path: outFile })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('Glob', { path: trDir, pattern: '*.txt' })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('mcp__fs__read', { path: outFile })).toMatchObject({ decision: 'block', rule: 1 });

      // Blocked: other sessions, parent dirs, transcripts, CLAUDE.md, traversal, symlinks out
      expect(check('Read', { file_path: otherFile })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('Read', { file_path: trDir })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('Read', { file_path: transcript })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('Read', { file_path: claudeMd })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('Read', { file_path: path.join(trDir, '..', '..', '..', '..', 'config.json') })).toMatchObject({ decision: 'block', rule: 1 });
      expect(check('Read', { file_path: path.join(trDir, 'leak.txt') })).toMatchObject({ decision: 'block', rule: 1 });

      // Blocked: before session id is known or if session id has path separators
      sid = null;
      expect(check('Read', { file_path: outFile })).toMatchObject({ decision: 'block', rule: 1 });
      sid = '../sess-123';
      expect(check('Read', { file_path: outFile })).toMatchObject({ decision: 'block', rule: 1 });
    });
  });
});
