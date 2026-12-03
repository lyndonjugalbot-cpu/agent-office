import { describe, expect, it } from 'vitest';
import { layoutOffice } from '../src/office/layout';
import { drawFrame, mixHex, monitorFor } from '../src/office/render';
import type { Walker } from '../src/office/wander';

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

describe('drawFrame', () => {
  // A recording stand-in for the 2D context: drawn with no art, each agent is one fillRect.
  const fakeCtx = () => {
    const rects: number[][] = [];
    const ctx = {
      canvas: { width: 100, height: 100 }, fillStyle: '', imageSmoothingEnabled: true,
      setTransform() {}, drawImage() {}, save() {}, restore() {}, translate() {}, scale() {},
      fillRect(x: number, y: number, w: number, h: number) { rects.push([x, y, w, h]); },
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, rects };
  };
  const map = layoutOffice([{ division: 'eng', label: 'ENG', color: '#123456', order: 0, agentIds: [1] }], [{
    id: 1, rosterSlug: 's', division: 'eng', nickname: 'A', emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
    personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
    personaUpdateAvailable: false,
  }]);
  const seated: Walker = { agentId: 1, x: 2, y: 4, facing: 'right', frame: 0, mode: 'seated', spotId: null };
  const walking: Walker = { ...seated, mode: 'walking', frame: 1 };
  const agentY = (walker: Walker, reducedMotion: boolean): number => {
    const { ctx, rects } = fakeCtx();
    drawFrame(ctx, {
      map, staticLayer: {} as HTMLCanvasElement, cam: { cx: 0, cy: 0, zoom: 1 }, view: { width: 100, height: 100 }, dpr: 1,
      walkers: [walker], looks: new Map(), colors: new Map(), sheets: null, reducedMotion,
      visuals: new Map([[1, { status: 'working', action: null, alert: false, tick: false }]]),
      now: 250, // an odd 250 ms beat: the typing bob is up
    });
    return rects[rects.length - 1][1];
  };
  it('a working agent types: its head bobs up 1 pixel on the beat', () => {
    expect(agentY(seated, false)).toBe(agentY(seated, true) - 1);
  });
  it('no typing bob and no walking bob under reduced motion', () => {
    const still = 4 * 16 - 4 + 1;
    expect(agentY(seated, true)).toBe(still);
    expect(agentY(walking, true)).toBe(still);
    expect(agentY(walking, false)).toBe(still - 1);
  });
});
