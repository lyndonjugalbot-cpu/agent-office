/**
 * The outside of the building: a storey per floor and a roof. The ground it stands on is the street (Street.tsx).
 * Staging (drop, lift, opacities) and the hovered storey are read every frame, without re-rendering.
 *
 * The look (LookTower) is the Garden stack (spec 2026-12-14), built from the Blender modules: the lobby, then a storey
 * per department, then the roof. Each storey stands at its stagger, with a lit-office picture behind each south and
 * east bay; its slab's cream trim glows while hovered. The floor's state shows in its windows and in its sign's marker
 * (Labels.tsx). While the modules load, and if they fail, a plain drawing (PlainTower) stands in: a graphite block per
 * storey under a cream slab, at the same stagger, with lit windows, and a flat roof.
 */
import { useGLTF, useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, type JSX } from 'react';
import {
  BoxGeometry, Color, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace,
  type Group, type Material, type Mesh, type Object3D, type Texture,
} from 'three';
import { LOOK, LOOK_PARTS } from '../art';
import { ease } from '../camera';
import type { FloorMap } from '../layout';
import type { LookState } from '../lookState';
import { prefersReducedMotion } from '../motion';
import {
  BAY, bayPicture, LOBBY_SETBACK, ROOF_H, SLAB_H, STOREY_H, storeyBase, storeyPlace, TOWER_RECT, towerBays, towerWindows,
  WALL_INSET, WINDOW_COLOURS, WINDOW_H, WINDOW_SILL, WINDOW_W, windowLook,
  type Bay, type Picture, type TowerWindow, type WindowState,
} from '../tower';
import type { Staging } from '../transition';
import { pristineClone, setOpacity } from './Floor';
import { Kind, type Outcome } from './Kind';
import { mix } from './parts';

export const WINDOW_FADE_MS = 300;
const HOVER_LIGHTEN = 0.35;
/** How far the windows stand out from the storey's faces. */
const PROUD = 0.01;
/** Garden stack colours (spec 2026-12-14), lightened for the sunset: warm slate walls, the slab's top, its cream trim.
 * The same as tower.py's, so the plain stand-in matches the model. */
export const WALL_COLOUR = '#6a6584', SLAB_TOP_COLOUR = '#9a95a8';
const TRIM = '#eadfc8';
/** The slab trim's glow: faint at rest, brighter while its storey is hovered. */
export const TRIM_REST = 0.15, HOVER_TRIM = 1.5;

const R = TOWER_RECT;
const CX = R.x + R.w / 2, CZ = R.y + R.h / 2;

interface Shared {
  stagingRef: { current: Staging };
  hoveredRef: { current: number | null };
  target: number | null;
  /** What the look has loaded, and each storey's drawn alpha and band glow, for the dev hook. */
  lookRef: { current: LookState };
}

/** Storeys above the target rise by the staged `lift`. */
const raised = (index: number, target: number | null, s: Staging): number => (target !== null && index > target ? s.lift : 0);

/** Puts a storey's (or the roof's) group at `place` and height `y`, and fades it to `alpha`; hidden at 0. */
function stage(g: Group, place: { x: number; y: number }, y: number, alpha: number, shown: { current: number }): void {
  g.position.set(place.x, y, place.y);
  g.visible = alpha > 0;
  if (alpha > 0 && alpha !== shown.current) {
    setOpacity(g, alpha);
    shown.current = alpha;
  }
}

/**
 * This frame's staging for a storey: raised above the target, faded with the target or with the others. Returns the
 * alpha it is drawn at.
 */
function stageStorey(g: Group, index: number, target: number | null, s: Staging, shown: { current: number }): number {
  const alpha = index === target ? s.target : s.others;
  stage(g, storeyPlace(index, target, s), storeyBase(index) + raised(index, target, s), alpha, shown);
  return alpha;
}

/** This frame's staging for the whole tower: shown or not, dropped; and its roof, which sits on the top storey. */
function stageTower(g: Group, roof: Group, count: number, target: number | null, s: Staging, roofShown: { current: number }): void {
  g.visible = s.tower;
  g.position.y = s.drop;
  // The roof sits on the top storey, so it is above any target and moves and fades with the other storeys; it stands
  // where the top storey stands.
  stage(roof, storeyPlace(count - 1, target, s), storeyBase(count) + raised(count, target, s), s.others, roofShown);
}

/**
 * A colour that follows `key` (a window state, or a band's colour), fading over WINDOW_FADE_MS at each change (at once
 * under Reduce Motion).
 */
interface Fade { key: string; start: number; from: Color; to: Color; now: Color }

function follow(fade: { current: Fade | null }, key: string, want: Color, now: number): Color {
  let f = fade.current;
  if (!f) f = fade.current = { key, start: -Infinity, from: want.clone(), to: want.clone(), now: want.clone() };
  if (f.key !== key) {
    f.from.copy(f.now);
    f.to.copy(want);
    f.key = key;
    f.start = now;
  }
  const t = prefersReducedMotion() ? 1 : Math.min(1, (now - f.start) / WINDOW_FADE_MS);
  return f.now.lerpColors(f.from, f.to, ease(t));
}

const STATES: readonly WindowState[] = ['alert', 'waiting', 'working', 'idle'];
const byState = (colour: (s: WindowState) => Color): Record<WindowState, Color> =>
  Object.fromEntries(STATES.map((s) => [s, colour(s)])) as Record<WindowState, Color>;

/** Today's flat window colours. */
const PANE_COLOURS = byState((s) => new Color(WINDOW_COLOURS[s]));
/**
 * The window pictures' tint: white times the brightness, mixed with the wash. Worked out on the screen's (sRGB) values,
 * like the wash's own hex and the app's other colour mixes, so an idle floor's pictures show at about 35% of their
 * brightness on screen.
 */
const PICTURE_TINTS = byState((s) => {
  const look = windowLook(s);
  const grey = Math.round(255 * look.brightness).toString(16).padStart(2, '0');
  const tint = `#${grey}${grey}${grey}`;
  return new Color(look.wash ? mix(tint, look.wash, look.washAmount) : tint);
});

// ---------------------------------------------------------------------------------------------------------------------
// Today's drawing: the fallback.

function Storey({ index, state, windows, box, pane, stagingRef, hoveredRef, target, lookRef }: Shared & {
  index: number; state: WindowState; windows: readonly TowerWindow[]; box: BoxGeometry; pane: PlaneGeometry;
}): JSX.Element {
  const group = useRef<Group>(null);
  const slab = useRef<MeshStandardMaterial>(null);
  const bright = useMemo(() => mix(TRIM, '#ffffff', HOVER_LIGHTEN), []);
  // One material for all of this storey's windows: they always show the same state.
  const glass = useMemo(() => new MeshStandardMaterial({ emissiveIntensity: 1 }), []);
  useEffect(() => () => glass.dispose(), [glass]);
  const fade = useRef<Fade | null>(null);
  const shown = useRef(1);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    lookRef.current.shown[index] = stageStorey(g, index, target, stagingRef.current, shown);
    const hovered = hoveredRef.current === index;
    slab.current?.color.set(hovered ? bright : TRIM);
    lookRef.current.trims[index] = hovered ? HOVER_TRIM : 1;
    const c = follow(fade, state, PANE_COLOURS[state], performance.now());
    glass.color.copy(c);
    glass.emissive.copy(c);
  });

  const sill = WINDOW_SILL + WINDOW_H / 2;
  const inset = index === 0 ? LOBBY_SETBACK : WALL_INSET;
  return (
    <group ref={group}>
      <mesh geometry={box} position={[CX, 0, CZ]} scale={[R.w - 2 * inset, STOREY_H - SLAB_H, R.h - 2 * inset]} castShadow receiveShadow>
        <meshStandardMaterial color={WALL_COLOUR} />
      </mesh>
      <mesh geometry={box} position={[CX, STOREY_H - SLAB_H, CZ]} scale={[R.w, SLAB_H, R.h]} castShadow receiveShadow>
        <meshStandardMaterial ref={slab} color={TRIM} />
      </mesh>
      {windows.map((w, i) => (
        w.face === 'south'
          ? <mesh key={i} geometry={pane} material={glass} position={[R.x + w.along, sill, R.y + R.h - inset + PROUD]} />
          : <mesh key={i} geometry={pane} material={glass} position={[R.x + R.w - inset + PROUD, sill, R.y + w.along]} rotation={[0, Math.PI / 2, 0]} />
      ))}
    </group>
  );
}

export type TowerProps = Shared & {
  floors: readonly FloorMap[];
  /** One per floor. */
  windows: readonly WindowState[];
};

function PlainTower({ floors, windows, stagingRef, hoveredRef, target, lookRef }: TowerProps): JSX.Element {
  const box = useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  const pane = useMemo(() => new PlaneGeometry(WINDOW_W, WINDOW_H), []);
  useEffect(() => () => { box.dispose(); pane.dispose(); }, [box, pane]);
  const count = floors.length;
  const byStorey = useMemo(() => {
    const out: TowerWindow[][] = Array.from({ length: count }, () => []);
    for (const w of towerWindows(count)) out[w.storey].push(w);
    return out;
  }, [count]);

  const root = useRef<Group>(null);
  const roof = useRef<Group>(null);
  const roofShown = useRef(1);
  useFrame(() => {
    const g = root.current, r = roof.current;
    if (!g || !r) return;
    stageTower(g, r, count, target, stagingRef.current, roofShown);
  });

  return (
    <group ref={root}>
      {floors.map((f, i) => (
        <Storey key={f.id} index={i} state={windows[i] ?? 'idle'}
          windows={byStorey[i]} box={box} pane={pane} stagingRef={stagingRef} hoveredRef={hoveredRef} target={target}
          lookRef={lookRef} />
      ))}
      <group ref={roof}>
        <mesh geometry={box} position={[CX, 0, CZ]} scale={[R.w, ROOF_H, R.h]} castShadow receiveShadow>
          <meshStandardMaterial color={SLAB_TOP_COLOUR} />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The look: the Blender modules and the window pictures.

/** The roof's skylight glass material: one of the glowing parts, so bloom picks it up (not in LOOK_PARTS). */
const SKYLIGHT = 'skylight_glass';

/** A module as loaded (the scene of a .glb). */
interface Module { scene: Object3D }

/** A module's copy: shares its geometry, owns its materials (and its trim's, made fresh). */
interface OwnModule { root: Object3D; trim: MeshStandardMaterial | null; materials: Material[] }

/**
 * A copy of `scene` whose materials are its own copies, from their unfaded state, so it colours and fades alone. The
 * glowing parts skip tone mapping; the slab's trim gets a fresh standard material, which glows while hovered.
 */
function ownModule(scene: Object3D): OwnModule {
  const root = scene.clone();
  const copies = new Map<Material, Material>();
  let trim: MeshStandardMaterial | null = null;
  const own = (m: Material): Material => {
    let c = copies.get(m);
    if (c) return c;
    if (m.name === LOOK_PARTS.trim) {
      const src = m as MeshStandardMaterial;
      c = trim = new MeshStandardMaterial({
        name: m.name, color: src.color, roughness: src.roughness, metalness: src.metalness, emissive: TRIM, toneMapped: false,
      });
    } else {
      c = pristineClone(m);
      if (m.name === LOOK_PARTS.glowWarm || m.name === LOOK_PARTS.glowEdge || m.name === SKYLIGHT) c.toneMapped = false;
    }
    copies.set(m, c);
    return c;
  };
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  return { root, trim, materials: [...copies.values()] };
}

function useOwnModule(scene: Object3D): OwnModule {
  const own = useMemo(() => ownModule(scene), [scene]);
  useEffect(() => () => own.materials.forEach((m) => m.dispose()), [own]);
  return own;
}

/** The lobby's doors fill its middle south bay (P2) and stand 2.4 tall from the floor: their picture fills the doorway. */
const DOOR_BAY = 3, DOOR_H = 2.4;

/** The picture planes' geometry: a bay's, and the lobby doorway's. */
interface Panes { bay: PlaneGeometry; door: PlaneGeometry }

/** Where a south or east bay's picture hangs in its storey: BAY.setback inside the face, facing out. */
interface BaySpot { picture: Picture; door: boolean; at: [number, number, number]; yaw: number }

const FRONT_BAYS = towerBays().filter((b): b is Bay & { face: 'south' | 'east' } => b.face === 'south' || b.face === 'east');

function baySpots(storey: number): BaySpot[] {
  return FRONT_BAYS.map((b) => {
    const door = storey === 0 && b.face === 'south' && b.index === DOOR_BAY;
    const y = door ? DOOR_H / 2 : BAY.sill + BAY.h / 2;
    // The walls (the lobby's glass) stand in from the outline; the picture hangs BAY.setback behind them.
    const inset = (storey === 0 ? LOBBY_SETBACK : WALL_INSET) + BAY.setback;
    return {
      picture: bayPicture(storey, b.face, b.index),
      door,
      at: b.face === 'south' ? [R.x + b.along, y, R.y + R.h - inset] : [R.x + R.w - inset, y, R.y + b.along],
      yaw: b.face === 'south' ? 0 : Math.PI / 2,
    };
  });
}

const PICTURES: readonly Picture[] = ['office-a', 'office-b', 'office-c', 'office-d', 'reception-a', 'reception-b'];
const PICTURE_URLS: string[] = PICTURES.map((p) => LOOK[p]);
/** Marks the pictures as sRGB: useTexture calls it from a layout effect, before its effect uploads them. */
const asSrgb = (textures: Texture[]): void => textures.forEach((t) => { t.colorSpace = SRGBColorSpace; });

/** A lit-office picture behind each of a storey's south and east bays, tinted by its window state. Suspends. */
function WindowPictures({ storey, state, panes }: { storey: number; state: WindowState; panes: Panes }): JSX.Element {
  const textures = useTexture(PICTURE_URLS, asSrgb);
  const spots = useMemo(() => baySpots(storey), [storey]);
  // One material per picture this storey uses: they always show the same state.
  const materials = useMemo(() => {
    const out = new Map<Picture, MeshBasicMaterial>();
    for (const { picture } of spots) {
      if (!out.has(picture)) out.set(picture, new MeshBasicMaterial({ map: textures[PICTURES.indexOf(picture)], toneMapped: false }));
    }
    return out;
  }, [spots, textures]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  const fade = useRef<Fade | null>(null);

  useFrame(() => {
    const c = follow(fade, state, PICTURE_TINTS[state], performance.now());
    for (const m of materials.values()) m.color.copy(c);
  });

  return (
    <>
      {spots.map((s, i) => (
        <mesh key={i} geometry={s.door ? panes.door : panes.bay} material={materials.get(s.picture)} position={s.at}
          rotation={[0, s.yaw, 0]} />
      ))}
    </>
  );
}

/** Without the pictures: flat panes in today's window colours, where the pictures would hang. */
function FlatWindows({ storey, state, panes }: { storey: number; state: WindowState; panes: Panes }): JSX.Element {
  const spots = useMemo(() => baySpots(storey), [storey]);
  const glass = useMemo(() => new MeshStandardMaterial({ emissiveIntensity: 1 }), []);
  useEffect(() => () => glass.dispose(), [glass]);
  const fade = useRef<Fade | null>(null);

  useFrame(() => {
    const c = follow(fade, state, PANE_COLOURS[state], performance.now());
    glass.color.copy(c);
    glass.emissive.copy(c);
  });

  return (
    <>
      {spots.map((s, i) => (
        <mesh key={i} geometry={s.door ? panes.door : panes.bay} material={glass} position={s.at} rotation={[0, s.yaw, 0]} />
      ))}
    </>
  );
}

function LookStorey({ index, module, state, panes, onWindows, lookRef, stagingRef, hoveredRef, target }: Shared & {
  index: number; module: Module; state: WindowState; panes: Panes; onWindows: (outcome: Outcome) => void;
}): JSX.Element {
  const group = useRef<Group>(null);
  const own = useOwnModule(module.scene);
  const shown = useRef(1);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    lookRef.current.shown[index] = stageStorey(g, index, target, stagingRef.current, shown);
    const hovered = hoveredRef.current === index;
    if (own.trim) own.trim.emissiveIntensity = hovered ? HOVER_TRIM : TRIM_REST;
    lookRef.current.trims[index] = hovered ? HOVER_TRIM : 1;
  });

  return (
    <group ref={group}>
      <primitive object={own.root} />
      <Kind name="windows" warning="The tower's window pictures failed to load; plain windows stand in:"
        fallback={<FlatWindows storey={index} state={state} panes={panes} />} onSettle={onWindows}>
        <WindowPictures storey={index} state={state} panes={panes} />
      </Kind>
    </group>
  );
}

function LookTower({ floors, windows, stagingRef, hoveredRef, target, lookRef }: TowerProps): JSX.Element {
  const [storey, lobby, roof] = useGLTF([LOOK.storey, LOOK.lobby, LOOK.roof]) as unknown as Module[];
  const panes = useMemo((): Panes => ({ bay: new PlaneGeometry(BAY.w, BAY.h), door: new PlaneGeometry(BAY.w, DOOR_H) }), []);
  useEffect(() => () => { panes.bay.dispose(); panes.door.dispose(); }, [panes]);
  const ownRoof = useOwnModule(roof.scene);
  const onWindows = useCallback((outcome: Outcome) => {
    const s = lookRef.current.settled;
    // Every storey loads the same pictures; once they have failed anywhere, the fallback stands.
    if (s.windows !== 'failed') s.windows = outcome;
  }, [lookRef]);
  const count = floors.length;

  const root = useRef<Group>(null);
  const roofGroup = useRef<Group>(null);
  const roofShown = useRef(1);
  useFrame(() => {
    const g = root.current, r = roofGroup.current;
    if (!g || !r) return;
    stageTower(g, r, count, target, stagingRef.current, roofShown);
  });

  return (
    <group ref={root}>
      {floors.map((f, i) => (
        <LookStorey key={f.id} index={i} module={i === 0 ? lobby : storey}
          state={windows[i] ?? 'idle'} panes={panes} onWindows={onWindows} lookRef={lookRef}
          stagingRef={stagingRef} hoveredRef={hoveredRef} target={target} />
      ))}
      <group ref={roofGroup}>
        <primitive object={ownRoof.root} />
      </group>
    </group>
  );
}

/** The look, with today's drawing while it loads and if it fails. */
export function Tower(props: TowerProps): JSX.Element {
  const { floors, windows, stagingRef, hoveredRef, target, lookRef } = props;
  const look = lookRef.current;
  look.storeys = floors.length;
  if (look.trims.length > floors.length) look.trims.length = floors.length;
  if (look.shown.length > floors.length) look.shown.length = floors.length;
  const onTower = useCallback((outcome: Outcome) => {
    const s = lookRef.current.settled;
    s.tower = outcome;
    // Today's tower draws today's windows: the pictures will not show either.
    if (outcome === 'failed') s.windows = 'failed';
  }, [lookRef]);

  return (
    <Kind name="tower" warning="The tower's modules failed to load; today's tower stands in:" onSettle={onTower}
      fallback={<PlainTower floors={floors} windows={windows} stagingRef={stagingRef} hoveredRef={hoveredRef} target={target}
        lookRef={lookRef} />}>
      <LookTower {...props} />
    </Kind>
  );
}
