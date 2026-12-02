import {
  BoxGeometry, CapsuleGeometry, Color, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SphereGeometry,
  type BufferGeometry, type Material,
} from 'three';

/**
 * Geometries and materials shared by every mesh in the office (§11.5). Meshes take them as props, so react-three-fiber
 * never disposes them; the office holds them with retainAssets() and they are disposed once nothing holds them.
 */
export const geometries = {
  /** Unit cube, scaled per mesh or instance. */
  box: new BoxGeometry(1, 1, 1),
  /** Unit plane, already lying on the floor (facing up). */
  floor: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  body: new CapsuleGeometry(0.2, 0.4, 3, 8),
  head: new SphereGeometry(0.17, 12, 8),
};

const lambert = (color: string): MeshLambertMaterial => new MeshLambertMaterial({ color });

export const materials = {
  lobbyFloor: lambert('#2a2f3a'),
  desk: lambert('#8a6a4a'),
  chair: lambert('#3b4252'),
  /** Unlit and white, so each monitor shows its instance colour as is: bright when working, dim otherwise. */
  monitor: new MeshBasicMaterial({ color: '#ffffff' }),
  reception: lambert('#c7a86b'),
  board: lambert('#e2e8f0'),
  boardFrame: lambert('#475569'),
};

const FLOOR_DARKEN = new Color('#11151c');
const tinted = new Map<string, MeshLambertMaterial>();

/** A shared material per colour: `floor` blends the colour toward the background so labels stay readable. */
export function tint(color: string, kind: 'figure' | 'floor' = 'figure'): MeshLambertMaterial {
  const key = `${kind}:${color}`;
  let m = tinted.get(key);
  if (!m) {
    const c = new Color(color);
    if (kind === 'floor') c.lerp(FLOOR_DARKEN, 0.65);
    m = new MeshLambertMaterial({ color: c });
    tinted.set(key, m);
  }
  return m;
}

/** Frees the GPU copies. The objects stay cached (three.js re-uploads them on next use), so meshes still holding them keep working. */
function disposeAssets(): void {
  for (const g of Object.values(geometries) as BufferGeometry[]) g.dispose();
  for (const m of Object.values(materials) as Material[]) m.dispose();
  for (const m of tinted.values()) m.dispose();
}

let holders = 0;
let pendingDispose: ReturnType<typeof setTimeout> | undefined;

/**
 * Holds the shared assets; call the returned function to let go. Disposal waits a tick after the last holder lets go,
 * so React StrictMode's simulated unmount and remount in development never frees them.
 */
export function retainAssets(): () => void {
  holders++;
  clearTimeout(pendingDispose);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    holders--;
    if (holders === 0) pendingDispose = setTimeout(disposeAssets, 0);
  };
}

/** The floor plan's (x, z) is drawn at world (x, -z): the lobby is nearest the camera and rooms run away from it. */
export const toWorld = (x: number, z: number, y = 0): [number, number, number] => [x, y, -z];
