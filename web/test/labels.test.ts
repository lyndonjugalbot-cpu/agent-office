import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { FRAME_MIN, toScreen } from '../src/office/camera';
import { depth, FIGURE_H } from '../src/office/iso';
import {
  COMPACT_BELOW, createLabelRegistry, DEPTH_OFFSET, floorSigns, positionLabels, stageLabels, type LabelLayer,
} from '../src/office/Labels';
import { layoutBuilding, LOBBY_COLOUR } from '../src/office/layout';
import { signAnchor } from '../src/office/tower';

/** A stand-in for an anchor element: only `style` is touched. */
const fakeEl = () => ({ style: {} as Record<string, string> }) as unknown as HTMLElement;
const view = { width: 800, height: 600 };
/** A stand-in for the labels layer. */
const fakeLayer = (mode?: 'building' | 'floor'): LabelLayer =>
  ({ dataset: mode ? { mode } : {}, style: { opacity: '' }, inert: false }) as unknown as LabelLayer;

describe('positionLabels', () => {
  it('name tags go compact below zoom 36 and full at 36 and above', () => {
    const r = createLabelRegistry();
    const root = fakeLayer();
    r.root = root;
    r.anchors.set('a', { el: fakeEl(), at: { x: 1, h: 0, y: 1 }, agentId: null, px: NaN, py: NaN, shown: false });
    expect(COMPACT_BELOW).toBe(36);
    for (const zoom of [16, 24]) {
      positionLabels(r, { cx: 0, cy: 0, zoom, turn: 0 }, view, []);
      expect(root.dataset.compact).toBe('true');
    }
    for (const zoom of [36, 54, 80]) {
      positionLabels(r, { cx: 0, cy: 0, zoom, turn: 0 }, view, []);
      expect(root.dataset.compact).toBe('false');
    }
  });

  it('places an agent anchor over its walker as drawn: a seated one at its desk seat', () => {
    const r = createLabelRegistry();
    const el = fakeEl();
    r.anchors.set('agent:1', { el, at: { x: 0, h: 0, y: 0 }, agentId: 1, px: NaN, py: NaN, shown: false });
    const cam = { cx: 2, cy: 3, zoom: 36, turn: 0 };
    positionLabels(r, cam, view, [{ agentId: 1, x: 2, y: 2, facing: 'down', mode: 'seated', spotId: null, sitting: false, drawX: 3, drawY: 2.55 }]);
    const s = toScreen(cam, view, { x: 3, h: FIGURE_H + 0.2, y: 2.55 });
    expect(el.style.visibility).toBe('visible');
    expect(el.style.transform).toBe(`translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`);
    expect(el.style.zIndex).toBe(String(Math.round((3 + 2.55 + DEPTH_OFFSET) * 100)));
  });

  it('places a fixed anchor at toScreen of its world point', () => {
    const r = createLabelRegistry();
    const el = fakeEl();
    const at = { x: 5, h: 1.2, y: 4 };
    r.anchors.set('lobby:hiring', { el, at, agentId: null, px: NaN, py: NaN, shown: false });
    const cam = { cx: 5, cy: 4, zoom: 24, turn: 0 };
    positionLabels(r, cam, view, []);
    const s = toScreen(cam, view, at);
    expect(el.style.transform).toBe(`translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`);
    expect(el.style.zIndex).toBe(String((9 + DEPTH_OFFSET) * 100));
  });
});

describe('positionLabels: floor signs keep their size against the building', () => {
  const sign = () => ({ el: fakeEl(), at: { x: 5, h: 3, y: 4 }, agentId: null, px: NaN, py: NaN, shown: false, scales: true });

  it('shrinks a sign with the building past the furthest framing zoom, from the same anchor point', () => {
    const r = createLabelRegistry();
    const a = sign();
    r.anchors.set('floor:1', a);
    for (const [zoom, scale] of [[11, 11 / FRAME_MIN], [7, 7 / FRAME_MIN], [5, 5 / FRAME_MIN]] as const) {
      // The camera centres on the anchor, so only the zoom changes between frames: the scale must still be written.
      const cam = { cx: 5, cy: 4, zoom, turn: 0 };
      positionLabels(r, cam, view, []);
      const s = toScreen(cam, view, a.at);
      expect(a.el.style.transform).toBe(`translate(${Math.round(s.x)}px, ${Math.round(s.y)}px) scale(${scale})`);
      expect(a.el.style.transformOrigin).toBe('0 0');
    }
  });

  it('keeps a sign its normal size at the framing zooms and closer', () => {
    const r = createLabelRegistry();
    const a = sign();
    r.anchors.set('floor:1', a);
    for (const zoom of [5, FRAME_MIN, 24, 80, 180]) {
      const cam = { cx: 5, cy: 4, zoom, turn: 0 };
      positionLabels(r, cam, view, []);
      if (zoom < FRAME_MIN) continue;
      const s = toScreen(cam, view, a.at);
      expect(a.el.style.transform).toBe(`translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`);
    }
  });

  it('leaves agent tags and lobby buttons unscaled when zoomed far out', () => {
    const r = createLabelRegistry();
    const el = fakeEl();
    const at = { x: 5, h: 1.2, y: 4 };
    r.anchors.set('lobby:hiring', { el, at, agentId: null, px: NaN, py: NaN, shown: false });
    const cam = { cx: 5, cy: 4, zoom: 5, turn: 0 };
    positionLabels(r, cam, view, []);
    const s = toScreen(cam, view, at);
    expect(el.style.transform).toBe(`translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`);
  });
});

describe('stageLabels', () => {
  it('fades the floor labels with the staging and makes them inert while busy', () => {
    const r = createLabelRegistry();
    const root = fakeLayer('floor');
    r.root = root;
    stageLabels(r, 0.25, true);
    expect(root.style.opacity).toBe('0.25');
    expect(root.inert).toBe(true);
    stageLabels(r, 1, false);
    expect(root.style.opacity).toBe('');
    expect(root.inert).toBe(false);
    stageLabels(r, 0, false);
    expect(root.style.opacity).toBe('0');
  });

  it('leaves the building signs at full opacity', () => {
    const r = createLabelRegistry();
    const root = fakeLayer('building');
    r.root = root;
    stageLabels(r, 0, true);
    expect(root.style.opacity).toBe('');
    expect(root.inert).toBe(true);
  });

  it('does nothing without a layer', () => {
    expect(() => stageLabels(createLabelRegistry(), 0.5, true)).not.toThrow();
  });
});

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'engineering', nickname: `A${id}`, emoji: '🤖', color: '#888888',
  provider: 'claude', model: 'claude-haiku-5-5', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z',
  firedAt: null, personaUpdateAvailable: false,
});
const eng: Department = { division: 'engineering', label: 'Engineering', color: '#123456', order: 0, agentIds: [1, 2] };

describe('positionLabels z-order at every turn', () => {
  // A negative z-index would paint the label under the canvas: every anchor must stay above 0 at every turn, still
  // ordered by depth, and below the floor bar and the loading notice (z 100000).
  it.each([0, 1, 2, 3])('turn %s: positive, nearer on top, under 100000', (turn) => {
    const r = createLabelRegistry();
    const pts = [{ x: 0, y: 0 }, { x: 22, y: 0 }, { x: 0, y: 15 }, { x: 22, y: 15 }, { x: 11, y: 7 }];
    const els = pts.map((p, i) => {
      const el = fakeEl();
      r.anchors.set(`p${i}`, { el, at: { x: p.x, h: 0, y: p.y }, agentId: null, px: NaN, py: NaN, shown: false });
      return el;
    });
    // A wide view and a low zoom, so every corner is on screen and written.
    positionLabels(r, { cx: 11, cy: 7.5, zoom: 16, turn }, { width: 4000, height: 4000 }, []);
    const z = els.map((el) => Number(el.style.zIndex));
    for (const v of z) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(100000);
    }
    const order = (i: number) => depth(pts[i].x, pts[i].y, turn);
    for (let i = 0; i < pts.length; i++) for (let j = 0; j < pts.length; j++) {
      if (order(i) > order(j)) expect(z[i]).toBeGreaterThan(z[j]);
    }
  });
});

describe('floorSigns (the building-mode labels)', () => {
  it('one sign per floor, lobby first, with its label, colour, window state and anchor, and nothing else', () => {
    const floors = layoutBuilding([eng], [agent(1), agent(2)]);
    const signs = floorSigns(floors, ['working', 'waiting']);
    expect(signs).toEqual([
      { id: 'lobby', label: 'Lobby', color: LOBBY_COLOUR, windows: 'working', at: signAnchor(0), marker: LOBBY_COLOUR },
      { id: 'engineering', label: 'Engineering', color: '#123456', windows: 'waiting', at: signAnchor(1), marker: '#f59e0b' },
    ]);
    // Only signs: no agent tags in the building view.
    expect(signs.map((s) => s.id)).not.toContain('agent:1');
  });

  it("a sign's marker is the department colour, amber while waiting and red on an alert", () => {
    const floors = layoutBuilding([eng], [agent(1)]);
    const marker = (w: 'idle' | 'working' | 'waiting' | 'alert') => floorSigns(floors, ['idle', w])[1].marker;
    expect(marker('idle')).toBe('#123456');
    expect(marker('working')).toBe('#123456');
    expect(marker('waiting')).toBe('#f59e0b');
    expect(marker('alert')).toBe('#ef4444');
  });

  it('an overflow floor gets its numbered label', () => {
    const ids = Array.from({ length: 13 }, (_, i) => i + 1);
    const floors = layoutBuilding([{ ...eng, agentIds: ids }], ids.map(agent));
    const signs = floorSigns(floors, floors.map(() => 'idle' as const));
    expect(signs.map((s) => [s.id, s.label])).toEqual([
      ['lobby', 'Lobby'], ['engineering', 'Engineering'], ['engineering:2', 'Engineering 2'],
    ]);
    expect(signs[2].at).toEqual(signAnchor(2));
  });
});
