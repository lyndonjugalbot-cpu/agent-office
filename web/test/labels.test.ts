import { describe, expect, it } from 'vitest';
import { toScreen } from '../src/office/camera';
import { FIGURE_H } from '../src/office/iso';
import { COMPACT_BELOW, createLabelRegistry, positionLabels } from '../src/office/Labels';

/** A stand-in for an anchor element: only `style` is touched. */
const fakeEl = () => ({ style: {} as Record<string, string> }) as unknown as HTMLElement;
const view = { width: 800, height: 600 };

describe('positionLabels', () => {
  it('name tags go compact below zoom 36 and full at 36 and above', () => {
    const r = createLabelRegistry();
    const root = { dataset: {} as DOMStringMap };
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

  it('places an agent anchor at toScreen of its walker\'s head point', () => {
    const r = createLabelRegistry();
    const el = fakeEl();
    r.anchors.set('agent:1', { el, at: { x: 0, h: 0, y: 0 }, agentId: 1, px: NaN, py: NaN, shown: false });
    const cam = { cx: 2, cy: 3, zoom: 36, turn: 0 };
    positionLabels(r, cam, view, [{ agentId: 1, x: 2, y: 3, facing: 'right', mode: 'seated', spotId: null }]);
    const s = toScreen(cam, view, { x: 2.5, h: FIGURE_H + 0.2, y: 3.5 });
    expect(el.style.visibility).toBe('visible');
    expect(el.style.transform).toBe(`translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`);
    expect(el.style.zIndex).toBe(String(Math.round((2.5 + 3.5) * 100)));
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
    expect(el.style.zIndex).toBe('900');
  });
});
