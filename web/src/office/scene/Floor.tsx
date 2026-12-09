/**
 * One floor of the building, from floorParts: far walls high, the two near walls at the staged height, and the
 * furniture (with whatever is mounted as children: agents, screens) fading with the staged `contents`.
 * Also the pieces the Tower shares (setOpacity, WALL_COLOUR). Suspends while the models load.
 */
import { Merged } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, type JSX, type ReactNode } from 'react';
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Color, Object3D, PlaneGeometry, SRGBColorSpace,
  type BufferGeometry, type Group, type InstancedMesh, type Material, type Mesh, type Texture,
} from 'three';
import { WALL_HIGH } from '../iso';
import {
  deskTop, DESK_SPAN, FURNITURE_SIZE, LiftDoor, ProjectBoard, usePrepared, useOfficeModels, WaterCooler, WINDOW_SCALE,
  type Prepared,
} from '../models';
import { FLOOR_D, FLOOR_W } from '../tiles';
import type { Staging } from '../transition';
import type { FloorParts, Lintel as LintelPiece, Placed } from './parts';

export const WALL_COLOUR = '#ece8e1';
const COUNTER_COLOUR = '#f3f4f6';

export interface Box { x: number; z: number; w: number; d: number; h: number; color: string }

/** Instanced boxes (or floor quads) with a colour per instance. Keyed on the count, so a new layout rebuilds it. */
export function Tiles({ items, geometry, receiveOnly }: { items: Box[]; geometry: BufferGeometry; receiveOnly?: boolean }): JSX.Element | null {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D(), c = new Color();
    items.forEach((b, i) => {
      o.position.set(b.x, 0, b.z);
      o.scale.set(b.w, b.h, b.d);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  if (items.length === 0) return null;
  return (
    <instancedMesh key={items.length} ref={ref} args={[geometry, undefined, items.length]}
      castShadow={!receiveOnly} receiveShadow>
      <meshStandardMaterial />
    </instancedMesh>
  );
}

/** A Kenney model at every placed point, one instanced draw call per mesh. */
export function Repeated({ model, at, lift = 0 }: { model: Prepared; at: readonly Placed[]; lift?: number }): JSX.Element | null {
  if (at.length === 0) return null;
  return (
    // Instances bound their mesh once; with instances arriving a frame later that bound would be empty, so no culling.
    <Merged key={at.length} meshes={model.meshes} limit={at.length} castShadow receiveShadow frustumCulled={false}>
      {(...parts) => at.map((p, i) => (
        <group key={i} position={[p.x, lift, p.y]} rotation={[0, p.yaw, 0]}>
          {parts.map((Part, j) => <Part key={j} />)}
        </group>
      ))}
    </Merged>
  );
}

/** A model used once. */
export function Single({ model, at, lift = 0 }: { model: Prepared; at: Placed; lift?: number }): JSX.Element {
  return (
    <group position={[at.x, lift, at.y]} rotation={[0, at.yaw, 0]}>
      {model.meshes.map((m) => <primitive key={m.uuid} object={m} />)}
    </group>
  );
}

/** The furniture models, prepared once, and the desk top's height. */
export function useFurnitureKit() {
  const models = useOfficeModels();
  const f = models.furniture;
  return {
    desk: usePrepared(f.desk, FURNITURE_SIZE, DESK_SPAN),
    screen: usePrepared(f.screen, FURNITURE_SIZE),
    keyboard: usePrepared(f.keyboard, FURNITURE_SIZE),
    chair: usePrepared(f.chair, FURNITURE_SIZE),
    sofa: usePrepared(f.sofa, FURNITURE_SIZE),
    plant: usePrepared(f.plantA, FURNITURE_SIZE),
    coffee: usePrepared(f.coffee, FURNITURE_SIZE),
    hiringDesk: usePrepared(f.hiringDesk, FURNITURE_SIZE),
    windowWall: usePrepared(f.windowWall, WINDOW_SCALE),
    top: deskTop(models),
  };
}

/** A floor quad and a wall box, both unit-sized; the wall stands on y = 0. Disposed on unmount. */
export function useTileGeometries(): { floor: PlaneGeometry; wall: BoxGeometry } {
  const floor = useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const wall = useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  useEffect(() => () => { floor.dispose(); wall.dispose(); }, [floor, wall]);
  return { floor, wall };
}

/** Window panels stand on the back wall's south face: their back flush with it, not half inside it. */
export const onWallFace = (windows: readonly Placed[], panel: Prepared): Placed[] =>
  windows.map((w) => ({ ...w, y: w.y + panel.size.z / 2 + 0.002 }));

/** The coffee machine is a countertop model, so it stands on a small counter of desk height. */
export function Coffee({ model, at, top }: { model: Prepared; at: Placed; top: number }): JSX.Element {
  return (
    <>
      <group position={[at.x, 0, at.y]} rotation={[0, at.yaw, 0]}>
        <mesh position={[0, top / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.6, top, 0.5]} />
          <meshStandardMaterial color={COUNTER_COLOUR} />
        </mesh>
      </group>
      <Single model={model} at={at} lift={top} />
    </>
  );
}

/** The wall piece closing the gap between the lift door's frame and the top of the back wall. */
function Lintel({ rect, bottom, top }: LintelPiece): JSX.Element {
  return (
    <mesh position={[rect.x + rect.w / 2, (bottom + top) / 2, rect.y + rect.h / 2]} castShadow receiveShadow>
      <boxGeometry args={[rect.w, top - bottom, rect.h]} />
      <meshStandardMaterial color={WALL_COLOUR} />
    </mesh>
  );
}

const originals = new WeakMap<Material, { opacity: number; transparent: boolean }>();

/**
 * A copy of `material` as it was before any setOpacity fade: a shared model material may be left part-faded by a floor
 * that faded out, and a plain clone would take that fade as its own base.
 */
export function pristineClone<M extends Material>(material: M): M {
  const copy = material.clone() as M;
  const base = originals.get(material);
  if (base) {
    copy.opacity = base.opacity;
    copy.transparent = base.transparent;
  }
  return copy;
}

/**
 * Every material under `root` at `alpha` times its own opacity; alpha 1 puts each back as it was. Materials may be
 * shared (the loaded models'), which is fine while only one floor is drawn.
 */
export function setOpacity(root: Object3D, alpha: number): void {
  root.traverse((o) => {
    const own = (o as Mesh).material as Material | Material[] | undefined;
    if (!own) return;
    for (const m of Array.isArray(own) ? own : [own]) {
      let base = originals.get(m);
      if (!base) {
        base = { opacity: m.opacity, transparent: m.transparent };
        originals.set(m, base);
      }
      const transparent = alpha < 1 || base.transparent;
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
      m.opacity = base.opacity * alpha;
    }
  });
}

const GLOW_H = 0.08, GLOW_OUT = 0.05, POOL_SIZE = 2.5, POOL_LIFT = 0.01, POOL_OPACITY = 0.22;

/** Four strips of `accent` light along the base of the floor's outer walls, just outside them. */
function EdgeGlow({ accent }: { accent: string }): JSX.Element {
  const w = FLOOR_W + 2 * GLOW_OUT, d = FLOOR_D + 2 * GLOW_OUT, t = GLOW_OUT;
  const strips: Array<[number, number, number, number]> = [
    [FLOOR_W / 2, -t / 2, w, t], [FLOOR_W / 2, FLOOR_D + t / 2, w, t],
    [-t / 2, FLOOR_D / 2, t, d], [FLOOR_W + t / 2, FLOOR_D / 2, t, d],
  ];
  return (
    <group>
      {strips.map(([x, z, sx, sz], i) => (
        <mesh key={i} position={[x, GLOW_H / 2, z]}>
          <boxGeometry args={[sx, GLOW_H, sz]} />
          <meshStandardMaterial color="#000000" emissive={accent} emissiveIntensity={1.2} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * A soft round glow for additive light decals: `rgb` ("r,g,b", 0-255) at full alpha in the middle, fading to nothing at
 * the edge. Null if the browser gives no 2D canvas. The caller owns (and disposes) the texture.
 */
export function glowTexture(rgb: string): Texture | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Soft warm light on the floor at each of `at`: one instanced plane with a radial-gradient texture, added to what is under it. */
function LightPools({ at }: { at: readonly Placed[] }): JSX.Element | null {
  const ref = useRef<InstancedMesh>(null);
  const texture = useMemo(() => glowTexture('255,207,153'), []);
  const geometry = useMemo(() => new PlaneGeometry(POOL_SIZE, POOL_SIZE).rotateX(-Math.PI / 2), []);
  useEffect(() => () => { texture?.dispose(); geometry.dispose(); }, [texture, geometry]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    at.forEach((p, i) => {
      o.position.set(p.x, POOL_LIFT, p.y);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [at]);
  if (!texture || at.length === 0) return null;
  return (
    <instancedMesh key={at.length} ref={ref} args={[geometry, undefined, at.length]} frustumCulled={false}>
      <meshBasicMaterial map={texture} transparent opacity={POOL_OPACITY} blending={AdditiveBlending} depthWrite={false} />
    </instancedMesh>
  );
}

export interface FloorProps {
  parts: FloorParts;
  stagingRef: { current: Staging };
  /** Drawn with the furniture: they fade and shift with it. */
  children?: ReactNode;
}

export const Floor = memo(function Floor({ parts, stagingRef, children }: FloorProps): JSX.Element {
  const kit = useFurnitureKit();
  const geometry = useTileGeometries();

  const floors = useMemo(() => parts.floors.map((t): Box => ({ x: t.x + 0.5, z: t.y + 0.5, w: 1, d: 1, h: 1, color: t.color })), [parts.floors]);
  const [far, near] = useMemo(() => {
    const box = ({ rect }: FloorParts['walls'][number], h: number): Box =>
      ({ x: rect.x + rect.w / 2, z: rect.y + rect.h / 2, w: rect.w, d: rect.h, h, color: WALL_COLOUR });
    // Near walls are 1 high in a group scaled to the staged height each frame.
    return [parts.walls.filter((b) => !b.near).map((b) => box(b, WALL_HIGH)), parts.walls.filter((b) => b.near).map((b) => box(b, 1))];
  }, [parts.walls]);
  const windows = useMemo(() => onWallFace(parts.windows, kit.windowWall), [parts.windows, kit.windowWall]);

  const root = useRef<Group>(null);
  const nearWalls = useRef<Group>(null);
  const contents = useRef<Group>(null);
  const shown = useRef(1);
  useFrame(() => {
    const g = root.current, n = nearWalls.current, c = contents.current;
    if (!g || !n || !c) return;
    const s = stagingRef.current;
    g.visible = s.floor;
    g.position.y = s.shift;
    n.scale.y = s.nearWall;
    const alpha = Math.min(1, Math.max(0, s.contents));
    c.visible = alpha > 0;
    // Every frame while fading (agents may join mid-fade); once more on reaching 1, to put the materials back.
    if (alpha > 0 && (alpha < 1 || shown.current !== 1)) {
      setOpacity(c, alpha);
      shown.current = alpha;
    }
  });

  return (
    <group ref={root}>
      <Tiles items={floors} geometry={geometry.floor} receiveOnly />
      <Tiles items={far} geometry={geometry.wall} />
      <group ref={nearWalls}>
        <Tiles items={near} geometry={geometry.wall} />
      </group>
      <Repeated model={kit.windowWall} at={windows} />
      {parts.lift && <LiftDoor {...parts.lift} />}
      {parts.liftLintel && <Lintel {...parts.liftLintel} />}
      <group ref={contents}>
        <EdgeGlow accent={parts.accent} />
        <LightPools at={parts.pools} />
        <Repeated model={kit.desk} at={parts.desks} />
        <Repeated model={kit.screen} at={parts.screens} lift={kit.top} />
        <Repeated model={kit.keyboard} at={parts.keyboards} lift={kit.top} />
        <Repeated model={kit.chair} at={parts.chairs} />
        <Repeated model={kit.sofa} at={parts.sofas} />
        <Repeated model={kit.plant} at={parts.plants} />
        {parts.hiringDesk && <Single model={kit.hiringDesk} at={parts.hiringDesk} />}
        <Coffee model={kit.coffee} at={parts.coffee} top={kit.top} />
        <WaterCooler {...parts.water} />
        {parts.board && <ProjectBoard {...parts.board} />}
        {children}
      </group>
    </group>
  );
});
