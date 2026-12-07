import { describe, expect, it } from 'vitest';
import { floorTitle, keyAction } from '../src/office/FloorBar';
import type { FloorMap } from '../src/office/layout';

// No DOM in this environment: plain objects stand in for elements.
const div = { tagName: 'DIV' } as unknown as EventTarget;
const press = (key: string, target: unknown = div, defaultPrevented = false) =>
  keyAction({ key, defaultPrevented, target: target as EventTarget });

describe('keyAction', () => {
  it('maps keys to actions', () => {
    expect(press('e')).toBe('turnRight');
    expect(press('E')).toBe('turnRight');
    expect(press('Q')).toBe('turnLeft');
    expect(press('q')).toBe('turnLeft');
    expect(press('Escape')).toBe('leave');
    expect(press('x')).toBeNull();
  });
  it.each(['input', 'textarea', 'select'])('ignores keys typed into a %s', (tag) => {
    expect(press('e', { tagName: tag.toUpperCase() })).toBeNull();
    expect(press('e', { tagName: tag })).toBeNull();
  });
  it('ignores contenteditable, handled keys and a missing target', () => {
    expect(press('e', { tagName: 'DIV', isContentEditable: true })).toBeNull();
    expect(press('e', div, true)).toBeNull();
    expect(keyAction({ key: 'e', defaultPrevented: false, target: null })).toBe('turnRight');
  });
});

describe('keyAction with modifiers', () => {
  it('leaves Ctrl, Cmd and Alt shortcuts to the browser', () => {
    const base = { key: 'e', defaultPrevented: false, target: div };
    expect(keyAction({ ...base, ctrlKey: true })).toBeNull();
    expect(keyAction({ ...base, metaKey: true })).toBeNull();
    expect(keyAction({ ...base, altKey: true })).toBeNull();
    expect(keyAction({ ...base, key: 'Escape', metaKey: true })).toBeNull();
    expect(keyAction({ ...base, shiftKey: true, key: 'E' } as Parameters<typeof keyAction>[0])).toBe('turnRight');
    expect(keyAction({ ...base, ctrlKey: false, metaKey: false, altKey: false })).toBe('turnRight');
  });
});

describe('floorTitle', () => {
  it('titles floors', () => {
    expect(floorTitle({ number: 3, label: 'Engineering' } as FloorMap)).toBe('3 · Engineering');
    expect(floorTitle({ number: 0, label: 'Lobby' } as FloorMap)).toBe('G · Lobby');
  });
});
