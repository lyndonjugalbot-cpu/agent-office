/**
 * The street around the tower: grass, roads, pavements and their markings, lamp posts, trees and traffic lights, and
 * the cars and people moving through it. The look draws a Blender-made base under it all, with benches, flower beds,
 * hedges, rocks, bollards and crossings on it and its own lamps. Every position comes from street.ts as a function of the clock; staging and
 * the clock are read every frame, without re-rendering. The street fades (and sinks) with the tower's other storeys,
 * as the plot it replaces did. Each kind of model loads, and may fail, on its own: a failure drops only that kind.
 */
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, Vector3,
  type InstancedMesh, type Material,
} from 'three';
import { CAR_FORWARD_YAW, CAR_MODELS, CHARACTERS, LOOK, LOOK_PARTS, STREET_PROPS } from '../art';
import { FALLBACK_COLOUR } from '../colour';
import { boxOf, cloneCharacter, prepareModel, useOfficeModels, type CharacterRig, type Model, type Prepared } from '../models';
import type { LookState } from '../lookState';
import { prefersReducedMotion } from '../motion';
import {
  CAR_LEN, carsAt, CROSSROADS, FRONT_ROAD, GROUND, lightAt, lookProps, PAVEMENTS, peopleAt, SIDE_ROAD, streetProps, streetTime, treeSpots,
  type LightState, type LookPropKind, type Mover, type Road, type StreetProp, type TreeSpecies,
} from '../street';
import type { TileRect } from '../tiles';
import type { Staging } from '../transition';
import { pristineClone, setOpacity } from './Floor';
import { Kind, type Outcome } from './Kind';

const GRASS_COLOUR = '#a9c8a0';
const ASPHALT_COLOUR = '#5b6370';
const PAVEMENT_COLOUR = '#d9d6d0';
const MARKING_COLOUR = '#f4f1e8';

/** Grass sits just below the tower's base (as the plot did), the roads just above the grass, the lines on the roads. */
const GRASS_Y = -0.01, ROAD_Y = -0.005, MARKING_Y = 0;
/** Pavements are raised this much above the tower's base. */
const PAVEMENT_H = 0.05;
/** Centre-line dashes: 1 tile long with 1-tile gaps, this wide. */
const DASH = 1, DASH_GAP = 1, DASH_W = 0.15;

/** Heights once scaled (a figure is 0.9 tall, a storey 3). Cars are scaled so their length is CAR_LEN. */
const LAMP_H = 2.2;
const TRAFFIC_LIGHT_H = 1.8;
const TREE_H: Record<'treeA' | 'treeB' | 'treeC', number> = { treeA: 2.4, treeB: 2.8, treeC: 2.0 };
const TREES = ['treeA', 'treeB', 'treeC'] as const;

/** The lamp's arm reaches toward the kit's -z: turned so it reaches over the road at the prop's yaw. */
const LAMP_FORWARD_YAW = Math.PI;
/** The traffic light's lamps face the kit's -x: turned to face +z at yaw 0, toward the cars it stops. */
const TRAFFIC_LIGHT_FORWARD_YAW = Math.PI / 2;
/**
 * traffic-light.glb is one mesh with one texture, so its lamps can't be recoloured: lit boxes go over them. Measured
 * from the model (its units): the lamps are discs of radius 0.0154 on the head's face at x -0.05, centred on z 0.
 */
const KIT_LAMP_Y: Record<LightState, number> = { red: 0.4776, amber: 0.4366, green: 0.3955 };
const KIT_LAMP_FACE = 0.05, KIT_LAMP_R = 0.0154;
/** The lit boxes are a little bigger than the kit's discs, so they show under the visors from above. */
const LAMP_GROW = 1.3, LAMP_DEPTH = 0.04;
const LIGHTS: readonly LightState[] = ['red', 'amber', 'green'];
const LAMP_COLOURS: Record<LightState, string> = { red: '#ff3b30', amber: '#ffb020', green: '#2ee66b' };
const LAMP_DARK = '#16181c';
/** trafficLight variant 0 controls the front road, 1 the side road. */
const ROADS: readonly Road[] = ['front', 'side'];

/** What the street drew last frame, for the dev hook. */
export interface StreetState { opacity: number; cars: number; people: number; frozen: boolean; t: number }

/** This frame's street, worked out once (after the staging is set) and read by each kind. */
interface Frame { alpha: number; t: number; frozen: boolean; cars: readonly Mover[]; people: readonly Mover[] }
type FrameRef = { current: Frame };
/** Whether each kind of mover is drawn (loaded and mounted), so the counts say what was drawn. */
type LiveRef = { current: { cars: boolean; people: boolean } };

const inside = (r: TileRect, x: number, y: number): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
/** A prop stands on the pavement if it's on one, else on the grass. */
const standOn = (x: number, y: number): number => (PAVEMENTS.some((r) => inside(r, x, y)) ? PAVEMENT_H : GRASS_Y);

interface Spot { x: number; y: number; h: number; yaw: number }
const spot = (p: StreetProp): Spot => ({ x: p.x, y: p.y, h: standOn(p.x, p.y), yaw: p.yaw });

/** A flat rect (or a box standing on its base) per instance: x/z centre, scaled to w x h (x depth d). */
interface Slab { x: number; z: number; w: number; d: number; h: number; y: number }

function useSlabs(ref: { current: InstancedMesh | null }, slabs: readonly Slab[]): void {
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    slabs.forEach((s, i) => {
      o.position.set(s.x, s.y, s.z);
      o.scale.set(s.w, s.h, s.d);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [ref, slabs]);
}

const rectSlab = (r: TileRect, y: number, h = 1): Slab => ({ x: r.x + r.w / 2, z: r.y + r.h / 2, w: r.w, d: r.h, h, y });

/** Dash centres along [from, to], with half a gap at each end so no dash touches the crossroads or the edge. */
function dashes(from: number, to: number): number[] {
  const out: number[] = [];
  for (let a = from + DASH_GAP / 2; a + DASH <= to - DASH_GAP / 2 + 1e-9; a += DASH + DASH_GAP) out.push(a + DASH / 2);
  return out;
}

/** The side road less the crossroads, which the front road already covers. */
const SIDE_NORTH: TileRect = { x: SIDE_ROAD.x, y: SIDE_ROAD.y, w: SIDE_ROAD.w, h: CROSSROADS.y - SIDE_ROAD.y };
const SIDE_SOUTH: TileRect = {
  x: SIDE_ROAD.x, y: CROSSROADS.y + CROSSROADS.h, w: SIDE_ROAD.w, h: SIDE_ROAD.y + SIDE_ROAD.h - CROSSROADS.y - CROSSROADS.h,
};
const ASPHALT: readonly Slab[] = [FRONT_ROAD, SIDE_NORTH, SIDE_SOUTH].map((r) => rectSlab(r, ROAD_Y));
const KERBS: readonly Slab[] = PAVEMENTS.map((r) => rectSlab(r, GRASS_Y, PAVEMENT_H - GRASS_Y));
const MARKINGS: readonly Slab[] = (() => {
  const frontZ = FRONT_ROAD.y + FRONT_ROAD.h / 2, sideX = SIDE_ROAD.x + SIDE_ROAD.w / 2;
  const front = [
    ...dashes(FRONT_ROAD.x, CROSSROADS.x), ...dashes(CROSSROADS.x + CROSSROADS.w, FRONT_ROAD.x + FRONT_ROAD.w),
  ].map((x): Slab => ({ x, z: frontZ, w: DASH, d: DASH_W, h: 1, y: MARKING_Y }));
  const side = [
    ...dashes(SIDE_ROAD.y, CROSSROADS.y), ...dashes(CROSSROADS.y + CROSSROADS.h, SIDE_ROAD.y + SIDE_ROAD.h),
  ].map((z): Slab => ({ x: sideX, z, w: DASH_W, d: DASH, h: 1, y: MARKING_Y }));
  return [...front, ...side];
})();

/**
 * Grass, asphalt, pavements and centre lines: two shared geometries, one material each. Without `grass` the base's own
 * top stands in for the grass.
 */
function Ground({ grass }: { grass: boolean }): JSX.Element {
  const plane = useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const box = useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  const mats = useMemo(() => ({
    grass: new MeshStandardMaterial({ color: GRASS_COLOUR }),
    asphalt: new MeshStandardMaterial({ color: ASPHALT_COLOUR }),
    pavement: new MeshStandardMaterial({ color: PAVEMENT_COLOUR }),
    marking: new MeshStandardMaterial({ color: MARKING_COLOUR }),
  }), []);
  useEffect(() => () => {
    plane.dispose();
    box.dispose();
    Object.values(mats).forEach((m) => m.dispose());
  }, [plane, box, mats]);
  const roads = useRef<InstancedMesh>(null);
  const kerbs = useRef<InstancedMesh>(null);
  const lines = useRef<InstancedMesh>(null);
  useSlabs(roads, ASPHALT);
  useSlabs(kerbs, KERBS);
  useSlabs(lines, MARKINGS);
  const g = rectSlab(GROUND, GRASS_Y);
  return (
    <>
      {grass && <mesh geometry={plane} material={mats.grass} position={[g.x, g.y, g.z]} scale={[g.w, 1, g.d]} receiveShadow />}
      <instancedMesh ref={roads} args={[plane, mats.asphalt, ASPHALT.length]} receiveShadow />
      <instancedMesh ref={kerbs} args={[box, mats.pavement, KERBS.length]} receiveShadow />
      <instancedMesh ref={lines} args={[plane, mats.marking, MARKINGS.length]} receiveShadow />
    </>
  );
}

/**
 * A street model scaled to `height`, turned by `forwardYaw` and standing on y = 0. Trees are centred on their bounding
 * box; lamps and lights keep the kit's origin, which is on their post (their box is off-centre: arm, visors).
 * The meshes get their own non-metallic copies of the materials: the Nature Kit's are fully metallic, which the
 * ambient light doesn't reach, so its trees would go black in shadow.
 */
function prepareProp(model: Model, height: number, forwardYaw: number, onPost: boolean): Prepared {
  const box = boxOf(model);
  const size = box.getSize(new Vector3());
  const s = size.y > 0 ? height / size.y : 1;
  const prepared = prepareModel(model, s);
  const c = box.getCenter(new Vector3());
  for (const m of prepared.meshes) {
    if (onPost) m.geometry.translate(c.x * s, 0, c.z * s);
    if (forwardYaw !== 0) m.geometry.rotateY(forwardYaw);
  }
  for (const own of prepared.meshes.flatMap((m) => ownMaterials(m))) {
    if (own instanceof MeshStandardMaterial) own.metalness = 0;
  }
  return prepared;
}

function usePreparedProp(model: Model, height: number, forwardYaw: number, onPost: boolean): Prepared {
  const prepared = useMemo(() => prepareProp(model, height, forwardYaw, onPost), [model, height, forwardYaw, onPost]);
  useEffect(() => () => prepared.meshes.forEach((m) => {
    m.geometry.dispose();
    (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
  }), [prepared]);
  return prepared;
}

/** One instanced draw call per mesh of the model, one instance per spot. */
function Instanced({ model, at }: { model: Pick<Prepared, 'meshes'>; at: readonly Spot[] }): JSX.Element | null {
  if (at.length === 0) return null;
  return <>{model.meshes.map((m) => <InstancedPart key={m.uuid} mesh={m} at={at} />)}</>;
}

function InstancedPart({ mesh, at }: { mesh: Mesh; at: readonly Spot[] }): JSX.Element {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new Object3D();
    at.forEach((p, i) => {
      o.position.set(p.x, p.h, p.y);
      o.rotation.set(0, p.yaw, 0);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [at]);
  return <instancedMesh key={at.length} ref={ref} args={[mesh.geometry, mesh.material, at.length]} castShadow receiveShadow />;
}

const PROPS = streetProps();
const LAMP_SPOTS: readonly Spot[] = PROPS.filter((p) => p.kind === 'lamp').map(spot);
// Until the new trees are drawn, each species stands in as a Kenney tree: plane, birch and maple as treeA, pine treeB, oak treeC.
const KENNEY_OF: Record<TreeSpecies, number> = { plane: 0, birch: 0, maple: 0, pine: 1, oak: 2 };
const TREE_SPOTS: readonly (readonly Spot[])[] = TREES.map((_, v) =>
  treeSpots().filter((t) => KENNEY_OF[t.species] === v).map((t) => ({ x: t.x, y: t.y, h: standOn(t.x, t.y), yaw: t.yaw })));
const LIGHT_PROPS: readonly StreetProp[] = PROPS.filter((p) => p.kind === 'trafficLight');
const LIGHT_SPOTS: readonly Spot[] = LIGHT_PROPS.map(spot);

/** Today's lamps (the Nature Kit's), which stand in if the look's fail to load. */
function Lamps(): JSX.Element | null {
  return STREET_PROPS.lamp ? <LampModel path={STREET_PROPS.lamp} /> : null;
}

function LampModel({ path }: { path: string }): JSX.Element {
  const model = useGLTF(path) as unknown as Model;
  const prepared = usePreparedProp(model, LAMP_H, LAMP_FORWARD_YAW, true);
  return <Instanced model={prepared} at={LAMP_SPOTS} />;
}

// ---------------------------------------------------------------------------------------------------------------------
// The look: the Blender base and props. Their models are in tiles, origin at the centre of the footprint on the ground,
// front toward +z (heading 0), so they are placed as they are, without the kit models' scaling.

/** The meshes of a loaded look model, each with its place in the model baked into a copy of its geometry and its own materials. */
function bakeLook(model: Model, castShadow: boolean): Prepared {
  const root = model.scene;
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const geometry = m.geometry.clone().applyMatrix4(rootInverse.clone().multiply(m.matrixWorld));
    const copy = new Mesh(geometry, m.material);
    copy.castShadow = castShadow;
    copy.receiveShadow = true;
    meshes.push(copy);
  });
  ownLook(meshes);
  return { meshes, size: boxOf(model).getSize(new Vector3()) };
}

/** Gives each mesh its own materials, from their unfaded state; the glowing parts skip tone mapping. */
function ownLook(meshes: readonly Mesh[]): void {
  const copies = new Map<Material, Material>();
  const own = (m: Material): Material => {
    let c = copies.get(m);
    if (!c) {
      c = pristineClone(m);
      if (m.name === LOOK_PARTS.glowWarm || m.name === LOOK_PARTS.glowEdge) c.toneMapped = false;
      copies.set(m, c);
    }
    return c;
  };
  for (const m of meshes) m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
}

function useBakedLook(model: Model, castShadow = true): Prepared {
  const prepared = useMemo(() => bakeLook(model, castShadow), [model, castShadow]);
  useEffect(() => () => {
    const mats = new Set<Material>();
    for (const m of prepared.meshes) {
      m.geometry.dispose();
      (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x));
    }
    mats.forEach((x) => x.dispose());
  }, [prepared]);
  return prepared;
}

/** The base stands with its top at the grass, under the roads and their markings (its own top is the grass). */
function Base(): JSX.Element {
  const model = useGLTF(LOOK.base) as unknown as Model;
  // The ground under the roads receives shadows but casts none: a 70 x 70 caster just under the road layers risks acne.
  const base = useBakedLook(model, false);
  return <group position-y={GRASS_Y}>{base.meshes.map((m) => <primitive key={m.uuid} object={m} />)}</group>;
}

/** The look's prop kinds: the model's file stem, and the height its spots stand at. */
const LOOK_FILES: Record<LookPropKind, string> = {
  bench: 'bench', bollard: 'bollard', flowerBedRound: 'flower-bed-round', flowerBedLong: 'flower-bed-long', hedge: 'hedge',
  rockA: 'rock-a', rockB: 'rock-b', crossing: 'crossing',
};
/** Crossings are painted on the road (their bars are 0.005 thick). */
const lookHeight = (k: LookPropKind, x: number, y: number): number => (k === 'crossing' ? ROAD_Y : standOn(x, y));
const LOOK_KINDS = Object.keys(LOOK_FILES) as LookPropKind[];
const LOOK_SPOTS: Record<LookPropKind, readonly Spot[]> = Object.fromEntries(LOOK_KINDS.map((k) => [
  k, lookProps().filter((p) => p.kind === k).map((p): Spot => ({ x: p.x, y: p.y, h: lookHeight(k, p.x, p.y), yaw: p.yaw })),
])) as unknown as Record<LookPropKind, readonly Spot[]>;

function LookProps(): JSX.Element {
  const models = useGLTF(LOOK_KINDS.map((k) => LOOK[LOOK_FILES[k]])) as unknown as Model[];
  return <>{LOOK_KINDS.map((k, i) => <LookProp key={k} model={models[i]} at={LOOK_SPOTS[k]} />)}</>;
}

function LookProp({ model, at }: { model: Model; at: readonly Spot[] }): JSX.Element {
  return <Instanced model={useBakedLook(model)} at={at} />;
}

/** The look's lamps, at today's lamp spots; the lamp's arm reaches +y at yaw 0, so each turns to its spot's yaw. */
function LookLamps(): JSX.Element {
  const model = useGLTF(LOOK.lamp) as unknown as Model;
  return <Instanced model={useBakedLook(model)} at={LAMP_SPOTS} />;
}

function Trees(): JSX.Element {
  const names = TREES.filter((n) => STREET_PROPS[n] !== null);
  const models = useGLTF(names.map((n) => STREET_PROPS[n] as string)) as unknown as Model[];
  return <>{names.map((n, i) => <Tree key={n} name={n} model={models[i]} />)}</>;
}

function Tree({ name, model }: { name: (typeof TREES)[number]; model: Model }): JSX.Element {
  const prepared = usePreparedProp(model, TREE_H[name], 0, false);
  return <Instanced model={prepared} at={TREE_SPOTS[TREES.indexOf(name)]} />;
}

/** Where a traffic light's three lamps sit at yaw 0 (facing +z): their heights, their front, their size. */
interface LampLayout { y: Record<LightState, number>; z: number; size: number }

/** The four traffic lights: the kit's model (or simple shapes) with three lamp boxes each, lit from lightAt. */
function TrafficLights({ frame }: { frame: FrameRef }): JSX.Element {
  const lampBox = useMemo(() => new BoxGeometry(1, 1, 1), []);
  // One material per road per colour: a road's lights always show the same state.
  const lamps = useMemo(() => ROADS.map(() => LIGHTS.map(() => new MeshStandardMaterial({ color: LAMP_DARK }))), []);
  useEffect(() => () => {
    lampBox.dispose();
    lamps.flat().forEach((m) => m.dispose());
  }, [lampBox, lamps]);
  const shown = useRef<(LightState | null)[]>(ROADS.map(() => null));
  const on = useMemo(() => new Color(), []), off = useMemo(() => new Color(LAMP_DARK), []), black = useMemo(() => new Color(0), []);

  useFrame(() => {
    const f = frame.current;
    if (f.alpha <= 0) return;
    ROADS.forEach((road, r) => {
      const state = lightAt(road, f.t);
      if (shown.current[r] === state) return;
      shown.current[r] = state;
      LIGHTS.forEach((c, i) => {
        const m = lamps[r][i];
        const lit = c === state;
        on.set(LAMP_COLOURS[c]);
        m.color.copy(lit ? on : off);
        m.emissive.copy(lit ? on : black);
        m.emissiveIntensity = lit ? 1.4 : 0;
      });
    });
  });

  const lampsAt = (layout: LampLayout): JSX.Element[] => LIGHT_PROPS.map((p, i) => (
    <group key={i} position={[p.x, standOn(p.x, p.y), p.y]} rotation={[0, p.yaw, 0]}>
      {LIGHTS.map((c, j) => (
        <mesh key={c} geometry={lampBox} material={lamps[p.variant === 1 ? 1 : 0][j]}
          position={[0, layout.y[c], layout.z]} scale={[layout.size, layout.size, LAMP_DEPTH]} />
      ))}
    </group>
  ));
  const path = STREET_PROPS.trafficLight;
  return path ? <TrafficLightModel path={path} lampsAt={lampsAt} /> : <TrafficLightShapes lampsAt={lampsAt} />;
}

type LampsAt = (layout: LampLayout) => JSX.Element[];

function TrafficLightModel({ path, lampsAt }: { path: string; lampsAt: LampsAt }): JSX.Element {
  const model = useGLTF(path) as unknown as Model;
  const prepared = usePreparedProp(model, TRAFFIC_LIGHT_H, TRAFFIC_LIGHT_FORWARD_YAW, true);
  const layout = useMemo((): LampLayout => {
    const box = boxOf(model);
    const s = TRAFFIC_LIGHT_H / box.getSize(new Vector3()).y;
    const y = (c: LightState): number => (KIT_LAMP_Y[c] - box.min.y) * s;
    return { y: { red: y('red'), amber: y('amber'), green: y('green') }, z: KIT_LAMP_FACE * s + LAMP_DEPTH / 2, size: 2 * KIT_LAMP_R * s * LAMP_GROW };
  }, [model]);
  return <><Instanced model={prepared} at={LIGHT_SPOTS} />{lampsAt(layout)}</>;
}

/** No model: a grey post and a dark head, the lamps on its front. */
const POST_W = 0.08, HEAD = { w: 0.26, h: 0.62, d: 0.18 };
function TrafficLightShapes({ lampsAt }: { lampsAt: LampsAt }): JSX.Element {
  const top = TRAFFIC_LIGHT_H, mid = top - HEAD.h / 2, step = HEAD.h / 3.2;
  return (
    <>
      {LIGHT_PROPS.map((p, i) => (
        <group key={i} position={[p.x, standOn(p.x, p.y), p.y]} rotation={[0, p.yaw, 0]}>
          <mesh position={[0, (top - HEAD.h) / 2, 0]} castShadow>
            <boxGeometry args={[POST_W, top - HEAD.h, POST_W]} />
            <meshStandardMaterial color="#6b7280" />
          </mesh>
          <mesh position={[0, mid, 0]} castShadow>
            <boxGeometry args={[HEAD.w, HEAD.h, HEAD.d]} />
            <meshStandardMaterial color="#2a2d33" />
          </mesh>
        </group>
      ))}
      {lampsAt({ y: { red: mid + step, amber: mid, green: mid - step }, z: HEAD.d / 2 + LAMP_DEPTH / 2, size: 0.14 })}
    </>
  );
}

/**
 * Gives every mesh under `root` its own copy of its material(s), so one mover fades alone. The copies start from the
 * material's unfaded state (the office's floor fades the same character materials). Returns the copies.
 */
function ownMaterials(root: Object3D, skip?: Object3D | null): Material[] {
  const owned: Material[] = [];
  const own = (x: Material): Material => {
    const c = pristineClone(x);
    owned.push(c);
    return c;
  };
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || o === skip) return;
    m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
  });
  return owned;
}

interface CarSlot { group: Group; shown: number }

/** A pool of one car per slot, each slot's model fixed and its materials its own. Built in an effect (StrictMode-safe). */
function Cars({ frame, live }: { frame: FrameRef; live: LiveRef }): JSX.Element {
  const models = useGLTF(CAR_MODELS as string[]) as unknown as Model[];
  const holder = useRef<Group>(null);
  const pool = useRef<CarSlot[] | null>(null);

  useEffect(() => {
    const parent = holder.current;
    if (!parent) return;
    const prepared = models.map((m) => {
      const length = boxOf(m).getSize(new Vector3()).z;
      return prepareModel(m, length > 0 ? CAR_LEN / length : 1);
    });
    const owned: Material[] = [];
    const slots: CarSlot[] = [];
    for (const mover of carsAt(0)) {
      const group = new Group();
      for (const src of prepared[mover.model].meshes) {
        const mesh = new Mesh(src.geometry, src.material);
        mesh.castShadow = true;
        group.add(mesh);
      }
      owned.push(...ownMaterials(group));
      group.visible = false;
      parent.add(group);
      slots[mover.slot] = { group, shown: 1 };
    }
    pool.current = slots;
    live.current.cars = true;
    return () => {
      live.current.cars = false;
      pool.current = null;
      for (const s of slots) s.group.removeFromParent();
      owned.forEach((m) => m.dispose());
      prepared.forEach((p) => p.meshes.forEach((m) => m.geometry.dispose()));
    };
  }, [models, live]);

  useFrame(() => {
    const f = frame.current, slots = pool.current;
    if (f.alpha <= 0 || !slots) return;
    for (const m of f.cars) {
      const s = slots[m.slot];
      if (!s) continue;
      const a = m.opacity * f.alpha;
      s.group.visible = a > 0;
      if (a <= 0) continue;
      s.group.position.set(m.x, ROAD_Y, m.y);
      s.group.rotation.y = m.heading + CAR_FORWARD_YAW; // every model checked to face +z, the truck included
      if (a !== s.shown) {
        setOpacity(s.group, a);
        s.shown = a;
      }
    }
  });

  return <group ref={holder} />;
}

interface Person { rig: CharacterRig; owned: Material[]; shown: number }
/** How far apart the people's walk cycles start, in seconds, so they don't step in time. */
const STEP_STAGGER = 0.37;

/** A pool of one walking figure per slot, ring hidden, materials its own. Built in an effect (StrictMode-safe). */
function People({ frame, live }: { frame: FrameRef; live: LiveRef }): JSX.Element {
  const models = useOfficeModels();
  const holder = useRef<Group>(null);
  const pool = useRef<Person[] | null>(null);

  useEffect(() => {
    const parent = holder.current;
    if (!parent) return;
    const people: Person[] = [];
    for (const mover of peopleAt(0)) {
      const rig = cloneCharacter(models, CHARACTERS[mover.model], FALLBACK_COLOUR);
      if (rig.ring) rig.ring.visible = false;
      const owned = ownMaterials(rig.root, rig.ring);
      const walk = rig.actions.walk;
      walk.play();
      walk.time = (mover.slot * STEP_STAGGER) % Math.max(walk.getClip().duration, 1e-3);
      rig.mixer.update(0);
      rig.root.visible = false;
      parent.add(rig.root);
      people[mover.slot] = { rig, owned, shown: 1 };
    }
    pool.current = people;
    live.current.people = true;
    return () => {
      live.current.people = false;
      pool.current = null;
      for (const p of people) {
        p.rig.dispose();
        p.owned.forEach((m) => m.dispose());
      }
    };
  }, [models, live]);

  useFrame((_, delta) => {
    const f = frame.current, people = pool.current;
    if (f.alpha <= 0 || !people) return;
    const dt = Math.min(Math.max(delta, 0), 0.1);
    for (const m of f.people) {
      const p = people[m.slot];
      if (!p) continue;
      const a = m.opacity * f.alpha;
      const root = p.rig.root;
      root.visible = a > 0;
      if (a <= 0) continue;
      root.position.set(m.x, PAVEMENT_H, m.y);
      root.rotation.y = m.heading;
      if (a !== p.shown) {
        setOpacity(root, a);
        p.shown = a;
      }
      if (!f.frozen) p.rig.mixer.update(dt);
    }
  });

  return <group ref={holder} />;
}

/** Memoised: its props are refs, so the office's re-renders (hover, staging) leave it alone. */
export const Street = memo(function Street({ stagingRef, stateRef, lookRef }: {
  stagingRef: { current: Staging };
  stateRef: { current: StreetState };
  /** What the look has loaded, for the dev hook. */
  lookRef: { current: LookState };
}): JSX.Element {
  const root = useRef<Group>(null);
  const statics = useRef<Group>(null);
  const frame = useRef<Frame>({ alpha: 0, t: 0, frozen: false, cars: [], people: [] });
  const live = useRef({ cars: false, people: false });
  const shown = useRef(1);
  // The base's top is the grass once it has loaded; the look's lamps give way to today's if they fail.
  const [baseLoaded, setBaseLoaded] = useState(false);
  const [lampsFailed, setLampsFailed] = useState(false);
  const onBase = useCallback((outcome: Outcome) => {
    lookRef.current.settled.base = outcome;
    setBaseLoaded(outcome === 'loaded');
  }, [lookRef]);
  const onProps = useCallback((outcome: Outcome) => { lookRef.current.settled.props = outcome; }, [lookRef]);
  const onLamps = useCallback((outcome: Outcome) => {
    lookRef.current.settled.lamps = outcome;
    setLampsFailed(outcome === 'failed');
  }, [lookRef]);

  // Priority -0.5: after the Driver's -1 (which sets this frame's staging), whatever the mount order, and before the
  // kinds' 0, which read the frame worked out here. Negative, so R3F still renders on its own.
  useFrame(() => {
    const g = root.current, flat = statics.current;
    if (!g || !flat) return;
    const s = stagingRef.current;
    const alpha = Math.min(1, Math.max(0, s.others));
    const frozen = prefersReducedMotion();
    const t = streetTime(performance.now(), frozen);
    g.visible = alpha > 0;
    if (alpha <= 0) {
      frame.current = { alpha: 0, t, frozen, cars: [], people: [] };
      stateRef.current = { opacity: 0, cars: 0, people: 0, frozen, t };
      return;
    }
    // Like the plot it replaces, the street sinks with the tower, so the tower stays standing on it.
    g.position.y = s.drop;
    // Every frame while fading (a kind may load mid-fade); once more on reaching 1, to put the materials back.
    if (alpha < 1 || shown.current !== 1) {
      setOpacity(flat, alpha);
      shown.current = alpha;
    }
    const cars = carsAt(t), people = peopleAt(t);
    frame.current = { alpha, t, frozen, cars, people };
    const count = (ms: readonly Mover[]): number => ms.reduce((n, m) => n + (m.opacity > 0 ? 1 : 0), 0);
    stateRef.current = {
      opacity: alpha,
      cars: live.current.cars ? count(cars) : 0,
      people: live.current.people ? count(people) : 0,
      frozen,
      t,
    };
  }, -0.5);

  return (
    <group ref={root} visible={false}>
      <group ref={statics}>
        <Ground grass={!baseLoaded} />
        <Kind name="base" warning="The street's base failed to load; the plain grass stands in:" onSettle={onBase}><Base /></Kind>
        <Kind name="props" warning="The street's benches, beds, bollards and crossings failed to load and are left out:" onSettle={onProps}>
          <LookProps />
        </Kind>
        {lampsFailed
          ? <Kind key="today" name="lamps"><Lamps /></Kind>
          : <Kind key="look" name="lamps" warning="The street's lamps failed to load; today's lamps stand in:" onSettle={onLamps}><LookLamps /></Kind>}
        <Kind name="trees"><Trees /></Kind>
        <Kind name="traffic lights"><TrafficLights frame={frame} /></Kind>
      </group>
      <Kind name="cars"><Cars frame={frame} live={live} /></Kind>
      <Kind name="people"><People frame={frame} live={live} /></Kind>
    </group>
  );
});
