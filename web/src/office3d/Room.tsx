import type { ThreeEvent } from '@react-three/fiber';
import { memo } from 'react';
import { useOffice } from '../state/store';
import { geometries, tint, toWorld } from './assets';
import { LabelAnchor, type LabelRegistry } from './Labels';
import type { RoomLayout } from './layout';

/** A pointer that moved more than this many pixels between down and up was a drag, not a click. */
export const CLICK_SLOP = 5;

const SIGN_HEIGHT = 1.6;

/** A department's floor, tinted with the division colour. Clicking it flies the camera to the room. */
export const Room = memo(function Room({ room }: { room: RoomLayout }) {
  const focusDivision = useOffice((s) => s.focusDivision);
  const { rect } = room;
  const onClick = (e: ThreeEvent<MouseEvent>): void => {
    if (e.delta > CLICK_SLOP) return;
    e.stopPropagation();
    focusDivision(room.division);
  };
  return (
    <mesh
      geometry={geometries.floor}
      material={tint(room.color, 'floor')}
      position={toWorld(rect.x + rect.width / 2, rect.z + rect.depth / 2, 0.01)}
      scale={[rect.width, 1, rect.depth]}
      onClick={onClick}
    />
  );
});

/** The department's sign at the back of its room; clicking it flies the camera to the room. */
export const RoomSign = memo(function RoomSign({ room, registry }: { room: RoomLayout; registry: LabelRegistry }) {
  const focusDivision = useOffice((s) => s.focusDivision);
  const { rect } = room;
  return (
    <LabelAnchor registry={registry} id={`room:${room.division}`} align="center"
      at={toWorld(rect.x + rect.width / 2, rect.z + rect.depth - 0.3, SIGN_HEIGHT)}>
      <button
        data-testid={`room-sign-${room.division}`}
        onClick={() => focusDivision(room.division)}
        style={{ borderColor: room.color }}
        className="pointer-events-auto whitespace-nowrap rounded border-2 bg-slate-900/85 px-2 py-0.5 text-xs font-semibold text-white hover:bg-slate-800"
      >
        {room.label}
      </button>
    </LabelAnchor>
  );
});
