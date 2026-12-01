import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bracketClass, expandGlob, segmentRegex } from '../../src/gate/bash/glob.js';

const matches = (seg: string, names: string[]) => {
  const m = segmentRegex(seg);
  if (m === undefined) throw new Error(`no matcher for ${seg}`);
  return names.filter((n) => m(n));
};

describe('segmentRegex (R26 bracket translation)', () => {
  it('[]x] is the class of ] and x', () => expect(matches('[]x]', [']', 'x', 'y', ']x'])).toEqual([']', 'x']));
  it('[!]y] is anything but ] and y', () => expect(matches('[!]y]', [']', 'y', 'a', 'Y'])).toEqual(['a', 'Y']));
  it('[a-c] is a range', () => expect(matches('[a-c]', ['a', 'b', 'c', 'd', '-'])).toEqual(['a', 'b', 'c']));
  it('[[:alpha:]] cannot be translated (the rule-5 signal)', () => {
    expect(bracketClass(Array.from('[[:alpha:]]'), 0)).toBe('bad');
    expect(segmentRegex('[[:alpha:]]')).toBeUndefined();
  });
  it('an unterminated [ matches itself', () => {
    expect(bracketClass(Array.from('[ab'), 0)).toBe('literal');
    expect(matches('[ab', ['[ab', 'a'])).toEqual(['[ab']);
  });
  it('.* matches . and ..', () => expect(matches('.*', ['.', '..', '.claude', 'x'])).toEqual(['.', '..', '.claude']));
});

describe('expandGlob', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'glob-')));
    fs.mkdirSync(path.join(dir, '.hidden'));
    fs.mkdirSync(path.join(dir, 'sub'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('.* expands to . and .. as well as dot entries', () =>
    expect(expandGlob('.*', dir, dir)?.sort()).toEqual([`${dir}/.`, `${dir}/..`, `${dir}/.hidden`]));
  it('* skips dot entries', () => expect(expandGlob('*', dir, dir)).toEqual([`${dir}/sub`]));
  it('** and untranslatable brackets cannot be checked', () => {
    expect(expandGlob('**/x', dir, dir)).toBeUndefined();
    expect(expandGlob('[[:alpha:]]', dir, dir)).toBeUndefined();
  });
});
