import { Building2, ChevronDown, ChevronUp, RotateCcw, RotateCw } from 'lucide-react';
import { useEffect } from 'react';
import { useOffice } from '../state/store';
import type { FloorMap } from './layout';

export type KeyAction = 'turnLeft' | 'turnRight' | 'leave' | null;

/** Duck-typed so it works on any event target: input, textarea, select and contenteditable are text fields. */
function isTextField(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const { tagName, isContentEditable } = target as { tagName?: unknown; isContentEditable?: unknown };
  if (isContentEditable === true) return true;
  return typeof tagName === 'string' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tagName.toUpperCase());
}

/**
 * q/Q → turnLeft, e/E → turnRight, Escape → leave; null when defaultPrevented, when Ctrl, Cmd or Alt is held (browser
 * shortcuts), or when the target is an input, textarea, select or contenteditable.
 */
export function keyAction(e: {
  key: string; defaultPrevented: boolean; target: EventTarget | null; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean;
}): KeyAction {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTextField(e.target)) return null;
  if (e.key === 'q' || e.key === 'Q') return 'turnLeft';
  if (e.key === 'e' || e.key === 'E') return 'turnRight';
  if (e.key === 'Escape') return 'leave';
  return null;
}

/** '3 · Engineering', 'G · Lobby'. */
export function floorTitle(floor: FloorMap): string {
  return `${floor.number === 0 ? 'G' : floor.number} · ${floor.label}`;
}

const btn = 'flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm backdrop-blur-md hover:border-accent disabled:opacity-40 disabled:hover:border-line';
const icon = { size: 16, 'aria-hidden': true } as const;

/** Over the map, top left: where you are, back to the building, rotate, and floor up/down (Q, E and Escape work too). */
export function FloorBar({ floor, isTop, onBuilding, onTurn, onFloor }: {
  floor: FloorMap;
  isTop: boolean;
  onBuilding(): void;
  onTurn(dir: 1 | -1): void;
  onFloor(dir: 1 | -1): void;
}) {
  const screen = useOffice((s) => s.screen);

  useEffect(() => {
    if (screen !== 'office') return;
    const onKey = (e: KeyboardEvent) => {
      const action = keyAction(e);
      if (!action) return;
      e.preventDefault();
      if (action === 'leave') onBuilding();
      else onTurn(action === 'turnRight' ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, onBuilding, onTurn]);

  return (
    <div data-testid="floor-bar" className="absolute left-3 top-3 z-[100000] flex items-center gap-2 text-sm">
      <button data-testid="floor-building" className={btn} onClick={onBuilding}><Building2 {...icon} />Building</button>
      <span className="rounded-full border border-line bg-surface px-3 py-1.5 font-medium backdrop-blur-md">{floorTitle(floor)}</span>
      <button data-testid="floor-rotate-left" aria-label="Rotate left" className={btn} onClick={() => onTurn(-1)}><RotateCcw {...icon} /></button>
      <button data-testid="floor-rotate-right" aria-label="Rotate right" className={btn} onClick={() => onTurn(1)}><RotateCw {...icon} /></button>
      <button data-testid="floor-up" aria-label="Floor up" className={btn} disabled={isTop} onClick={() => onFloor(1)}><ChevronUp {...icon} /></button>
      <button data-testid="floor-down" aria-label="Floor down" className={btn} disabled={floor.kind === 'lobby'} onClick={() => onFloor(-1)}><ChevronDown {...icon} /></button>
    </div>
  );
}
