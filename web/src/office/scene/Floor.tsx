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
import type { InteriorName } from '../art';
import { WALL_HIGH } from '../iso';
import { kitLift, LiftDoor, usePrepared, useInteriorModels, type Model, type Prepared } from '../models';
import { FLOOR_D, FLOOR_W } from '../tiles';
import type { Staging } from '../transition';
import { Kind } from './Kind';
import { isDeskModel, lightModel, type FloorParts, type Lintel as LintelPiece, type Placed, type PlacedPiece, type PlacedWall } from './parts';

export const WALL_COLOUR = '#ece8e1';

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

/** A floor quad and a wall box, both unit-sized; the wall stands on y = 0. Disposed on unmount. */
export function useTileGeometries(): { floor: PlaneGeometry; wall: BoxGeometry } {
  const floor = useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const wall = useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  useEffect(() => () => { floor.dispose(); wall.dispose(); }, [floor, wall]);
  return { floor, wall };
}

/** The wall piece closing the gap between the lift door's frame and the top of the back wall. */
function Lintel({ rect, bottom, top, colour }: LintelPiece & { colour: string }): JSX.Element {
  return (
    <mesh position={[rect.x + rect.w / 2, (bottom + top) / 2, rect.y + rect.h / 2]} castShadow receiveShadow>
      <boxGeometry args={[rect.w, top - bottom, rect.h]} />
      <meshStandardMaterial color={colour} />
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

/** Items that share a model and tints, drawn together. */
function groupBy<T extends { name: InteriorName; tints: Record<string, string> }>(items: readonly T[], extra = (_: T) => ''): Array<T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = `${it.name}|${JSON.stringify(it.tints)}|${extra(it)}`;
    const list = out.get(k);
    if (list) list.push(it); else out.set(k, [it]);
  }
  return [...out.values()];
}

/** One kit model in its tints at every placed point. */
function KitGroup({ model, at, tints, lift = 0 }: {
  model: Model; at: readonly Placed[]; tints: Record<string, string>; lift?: number;
}): JSX.Element | null {
  const prepared = usePrepared(model, 1, undefined, tints);
  return <Repeated model={prepared} at={at} lift={lift} />;
}

/** A rug, or a stretched piece (a glass wall), stretched to its footprint at the height it was built at. */
function Stretched({ model, rug }: { model: Model; rug: PlacedPiece }): JSX.Element {
  const prepared = usePrepared(model, 1, undefined, rug.tints);
  const sx = rug.size ? rug.size.w / prepared.size.x : 1, sz = rug.size ? rug.size.d / prepared.size.z : 1;
  return (
    <group position={[rug.x, kitLift(model), rug.y]} rotation={[0, rug.yaw, 0]} scale={[sx, 1, sz]}>
      {prepared.meshes.map((m) => <primitive key={m.uuid} object={m} />)}
    </group>
  );
}

/** Wall pieces of one model and width, their backs on the wall's inner face. */
function WallGroup({ model, at }: { model: Model; at: readonly PlacedWall[] }): JSX.Element {
  const first = at[0];
  const prepared = usePrepared(model, 1, first.along, first.tints);
  const depth = prepared.size.z / 2 + 0.01;
  // A mesh has one parent, so each placement gets its own (geometry-sharing) copies.
  const copies = useMemo(() => at.map(() => prepared.meshes.map((m) => m.clone())), [at, prepared]);
  return (
    <>
      {at.map((w, i) => (
        <group key={i} position={[w.x, w.bottom, w.y]} rotation={[0, w.yaw, 0]}>
          <group position={[0, 0, depth]}>
            {copies[i].map((m) => <primitive key={m.uuid} object={m} />)}
          </group>
        </group>
      ))}
    </>
  );
}

/** The pendants, lamps and chandelier, each at the height it was built at. */
function LightModels({ kit, lights }: { kit: Record<InteriorName, Model>; lights: FloorParts['lights'] }): JSX.Element {
  const byName = new Map<InteriorName, Placed[]>();
  for (const l of lights) {
    const n = lightModel(l);
    byName.set(n, [...(byName.get(n) ?? []), { x: l.x, y: l.y, yaw: 0 }]);
  }
  return (
    <>
      {[...byName].map(([n, at]) => (
        <KitGroup key={n} model={kit[n]} at={at} tints={{}} lift={kitLift(kit[n])} />
      ))}
    </>
  );
}

/** The kit pieces of a floor: rugs, furniture, wall pieces and lights. Suspends while the kit loads. */
function Furniture({ parts }: { parts: FloorParts }): JSX.Element {
  const kit = useInteriorModels();
  const pieces = useMemo(() => groupBy(parts.pieces.filter((p) => p.size === null)), [parts.pieces]);
  const stretched = useMemo(() => parts.pieces.filter((p) => p.size !== null), [parts.pieces]);
  const wallPieces = useMemo(() => groupBy(parts.wallPieces, (w) => String(w.along)), [parts.wallPieces]);
  return (
    <>
      {wallPieces.map((g) => <WallGroup key={`${g[0].name}|${g[0].along}|${g[0].side}${g.length}`} model={kit[g[0].name]} at={g} />)}
      {parts.rugs.map((r, i) => <Stretched key={i} model={kit[r.name]} rug={r} />)}
      {stretched.map((p, i) => <Stretched key={`s${i}`} model={kit[p.name]} rug={p} />)}
      {pieces.map((g) => (
        <KitGroup key={`${g[0].name}|${JSON.stringify(g[0].tints)}`} model={kit[g[0].name]} at={g} tints={g[0].tints} lift={kitLift(kit[g[0].name])} />
      ))}
      <LightModels kit={kit} lights={parts.lights} />
    </>
  );
}

const PLAIN_DESK = '#b9a58c';
/** While the kit loads, and for good if it fails: a plain box for each desk, so the office still reads. */
function PlainDesks({ parts }: { parts: FloorParts }): JSX.Element {
  const desks = parts.pieces.filter((p) => isDeskModel(p.name));
  return (
    <>
      {desks.map((d, i) => (
        <mesh key={i} position={[d.x, 0.375, d.y]} rotation={[0, d.yaw, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.9, 0.75, 0.9]} />
          <meshStandardMaterial color={PLAIN_DESK} />
        </mesh>
      ))}
    </>
  );
}

export interface FloorProps {
  parts: FloorParts;
  stagingRef: { current: Staging };
  /** Drawn with the furniture: they fade and shift with it. */
  children?: ReactNode;
}

export const Floor = memo(function Floor({ parts, stagingRef, children }: FloorProps): JSX.Element {
  const geometry = useTileGeometries();

  const floors = useMemo(() => parts.floors.map((t): Box => ({ x: t.x + t.w / 2, z: t.y + t.h / 2, w: t.w, d: t.h, h: 1, color: t.color })), [parts.floors]);
  const [far, near] = useMemo(() => {
    const box = ({ rect }: FloorParts['walls'][number], h: number): Box =>
      ({ x: rect.x + rect.w / 2, z: rect.y + rect.h / 2, w: rect.w, d: rect.h, h, color: parts.wallColour });
    // Near walls are 1 high in a group scaled to the staged height each frame.
    return [parts.walls.filter((b) => !b.near).map((b) => box(b, WALL_HIGH)), parts.walls.filter((b) => b.near).map((b) => box(b, 1))];
  }, [parts.walls, parts.wallColour]);
  const pools = useMemo(() => parts.lights.map((l): Placed => ({ x: l.x, y: l.y, yaw: 0 })), [parts.lights]);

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
      {parts.lift && <LiftDoor {...parts.lift} />}
      {parts.liftLintel && <Lintel {...parts.liftLintel} colour={parts.wallColour} />}
      <group ref={contents}>
        <EdgeGlow accent={parts.accent} />
        <LightPools at={pools} />
        <Kind name="furniture" warning="The office furniture failed to load; plain desks stand in:" fallback={<PlainDesks parts={parts} />}>
          <Furniture parts={parts} />
        </Kind>
        {children}
      </group>
    </group>
  );
});
