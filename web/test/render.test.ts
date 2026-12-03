import { describe, expect, it } from 'vitest';
import { mixHex, monitorFor } from '../src/office/render';

describe('mixHex', () => {
  it('mixes toward the target', () => {
    expect(mixHex('#ffffff', '#000000', 0.5)).toBe('#808080');
    expect(mixHex('#102030', '#ffffff', 0)).toBe('#102030');
    expect(mixHex('#102030', '#ffffff', 1)).toBe('#ffffff');
  });
  it('dims a division colour 70% toward the floor shade', () => {
    expect(mixHex('#ff0000', '#1e2230', 0.7)).toBe('#621822');
  });
});

describe('monitorFor', () => {
  it('is dark when idle, lit when queued or waiting, glowing when working', () => {
    expect(monitorFor('idle')).toBe('monitorOff');
    expect(monitorFor('done')).toBe('monitorOff');
    expect(monitorFor('queued')).toBe('monitorOn');
    expect(monitorFor('waiting_for_you')).toBe('monitorOn');
    expect(monitorFor('working')).toBe('monitorGlow');
  });
});
