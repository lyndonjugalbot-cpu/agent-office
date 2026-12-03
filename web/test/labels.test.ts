import { describe, expect, it } from 'vitest';
import { COMPACT_BELOW, createLabelRegistry, positionLabels } from '../src/office/Labels';

/** A stand-in for an anchor element: only `style` is touched. */
const fakeEl = () => ({ style: {} as Record<string, string> }) as unknown as HTMLElement;
const view = { width: 800, height: 600 };

describe('positionLabels', () => {
  it('name tags go compact below zoom 2 and full at 2 and above', () => {
    const r = createLabelRegistry();
    const root = { dataset: {} as DOMStringMap };
    r.root = root;
    r.anchors.set('a', { el: fakeEl(), x: 10, y: 10, agentId: null, px: NaN, py: NaN, shown: false });
    expect(COMPACT_BELOW).toBe(2);
    positionLabels(r, { cx: 0, cy: 0, zoom: 1 }, view, []);
    expect(root.dataset.compact).toBe('true');
    positionLabels(r, { cx: 0, cy: 0, zoom: 1.99 }, view, []);
    expect(root.dataset.compact).toBe('true');
    positionLabels(r, { cx: 0, cy: 0, zoom: 2 }, view, []);
    expect(root.dataset.compact).toBe('false');
    positionLabels(r, { cx: 0, cy: 0, zoom: 0.5 }, view, []);
    expect(root.dataset.compact).toBe('true');
  });
  it('places an anchor and follows its agent', () => {
    const r = createLabelRegistry();
    const el = fakeEl();
    r.anchors.set('agent:1', { el, x: 0, y: 0, agentId: 1, px: NaN, py: NaN, shown: false });
    positionLabels(r, { cx: 0, cy: 0, zoom: 1 }, view, [
      { agentId: 1, x: 2, y: 3, facing: 'right', frame: 0, mode: 'seated', spotId: null },
    ]);
    expect(el.style.visibility).toBe('visible');
    expect(el.style.transform).toBe(`translate(${400 + 40}px, ${300 + 48 - 5}px)`);
  });
});
