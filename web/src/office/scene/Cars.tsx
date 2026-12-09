/**
 * The street's cars, one copy per car slot, each with its own materials so it fades on its own. The look's cars are
 * Blender-made: six modern models with tinted paint, reflecting a dusk sky (carEnv.ts), their wheels turning with the
 * distance driven and a soft pool of headlight on the road ahead. If they fail to load, today's Kenney cars stand in.
 */
import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type JSX } from 'react';
import {
  AdditiveBlending, CanvasTexture, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
  type Material, type MeshStandardMaterial, type Object3D, type Texture,
} from 'three';
import { AXLES, CAR_FORWARD_YAW, CAR_MODELS, LOOK_PARTS, lookCar } from '../art';
import { boxOf, prepareModel, type Model } from '../models';
import { CAR_KINDS, CAR_LEN, CAR_SIZES, carKindOf, carPaint, carsAt, WHEEL_R, wheelTurn } from '../street';
import { makeCarEnv } from './carEnv';
import { setOpacity } from './Floor';
import { ownMaterials, ROAD_Y, type DrawnRef, type FrameRef, type LiveRef } from './streetModels';

const LOOK_CARS: readonly string[] = CAR_KINDS.map(lookCar);

/** How strongly the paint, glass, trim and wheels reflect the dusk. */
const ENV_INTENSITY = 1.5;
/** The materials that reflect it; the lights glow instead. */
const REFLECTING: ReadonlySet<string> = new Set([LOOK_PARTS.paint, LOOK_PARTS.glass, LOOK_PARTS.trim, LOOK_PARTS.wheel]);

/** The headlight pool: an ellipse on the road, its centre this far ahead of the bumper, just above the road. */
const POOL_W = 1.2, POOL_L = 1.6, POOL_AHEAD = 0.8, POOL_LIFT = 0.01;
/** Warm white at about 25%, under the bloom threshold. */
const POOL_COLOUR = '#fff1d6', POOL_OPACITY = 0.25;

/** A mesh of a loaded car and its place relative to the node it's drawn under (the car, or its axle). */
interface Part { mesh: Mesh; place: Matrix4 }
/** A look car's body meshes, and each axle's place in the car with its wheel meshes. */
interface CarParts { body: Part[]; axles: { place: Matrix4; wheels: Part[] }[] }

const placeIn = (o: Object3D, parent: Object3D): Matrix4 => parent.matrixWorld.clone().invert().multiply(o.matrixWorld);

/** Reads a loaded look car's parts. Throws (so the cars fall back) if an axle is missing. */
function carParts(model: Model): CarParts {
  const root = model.scene;
  root.updateMatrixWorld(true);
  const axles = [AXLES.front, AXLES.rear].map((name) => {
    const node = root.getObjectByName(name);
    if (!node) throw new Error(`A look car has no ${name}`);
    return node;
  });
  const meshesUnder = (node: Object3D, skip: readonly Object3D[]): Mesh[] => {
    const out: Mesh[] = [];
    const walk = (o: Object3D): void => {
      if (skip.includes(o)) return;
      if ((o as Mesh).isMesh) out.push(o as Mesh);
      o.children.forEach(walk);
    };
    walk(node);
    return out;
  };
  return {
    body: meshesUnder(root, axles).map((mesh) => ({ mesh, place: placeIn(mesh, root) })),
    axles: axles.map((axle) => ({
      place: placeIn(axle, root),
      wheels: meshesUnder(axle, []).map((mesh) => ({ mesh, place: placeIn(mesh, axle) })),
    })),
  };
}

/** A copy of a loaded mesh (its geometry and, until ownMaterials, its materials shared), placed under `parent`. */
function drawPart(parent: Object3D, p: Part): void {
  const mesh = new Mesh(p.mesh.geometry, p.mesh.material);
  p.place.decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

/** A soft round spot, white in the middle fading to nothing at the edge (stretched to an ellipse by the pool's plane). */
function poolTexture(): Texture | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}

interface LookSlot { group: Group; axles: Group[]; shown: number }

/**
 * A pool of one look car per slot, each slot's model fixed (carKindOf) and its materials its own: its paint tinted
 * (carPaint), its paint, glass, trim and wheels reflecting the dusk, its lights glowing (not tone mapped, so bloom picks
 * them up), and a headlight pool that fades with it. Built in an effect (StrictMode-safe), with the dusk.
 */
export function LookCars({ frame, live, drawn }: { frame: FrameRef; live: LiveRef; drawn: DrawnRef }): JSX.Element {
  const models = useGLTF(LOOK_CARS as string[]) as unknown as Model[];
  // Read while rendering, so a model without its axles fails into the boundary (and today's cars stand in).
  const parts = useMemo(() => models.map(carParts), [models]);
  const gl = useThree((s) => s.gl);
  const holder = useRef<Group>(null);
  const pool = useRef<LookSlot[] | null>(null);

  useEffect(() => {
    const parent = holder.current;
    if (!parent) return;
    const env = makeCarEnv(gl);
    const spot = poolTexture();
    const spotGeometry = new PlaneGeometry(POOL_W, POOL_L).rotateX(-Math.PI / 2);
    const owned: Material[] = [];
    const slots: LookSlot[] = [];
    for (const mover of carsAt(0)) {
      const kind = carKindOf(mover.slot);
      const car = parts[mover.model];
      const group = new Group();
      car.body.forEach((p) => drawPart(group, p));
      const axles = car.axles.map((a) => {
        const axle = new Group();
        a.place.decompose(axle.position, axle.quaternion, axle.scale);
        a.wheels.forEach((p) => drawPart(axle, p));
        group.add(axle);
        return axle;
      });
      for (const m of ownMaterials(group)) {
        owned.push(m);
        if (m.name === LOOK_PARTS.paint) (m as MeshStandardMaterial).color.set(carPaint(mover.slot));
        if (m.name === LOOK_PARTS.lights) m.toneMapped = false;
        if (REFLECTING.has(m.name)) {
          (m as MeshStandardMaterial).envMap = env.texture;
          (m as MeshStandardMaterial).envMapIntensity = ENV_INTENSITY;
        }
      }
      if (spot) {
        const light = new MeshBasicMaterial({
          map: spot, color: POOL_COLOUR, transparent: true, opacity: POOL_OPACITY, blending: AdditiveBlending,
          depthWrite: false, toneMapped: false,
        });
        owned.push(light);
        const lit = new Mesh(spotGeometry, light);
        lit.position.set(0, POOL_LIFT, CAR_SIZES[kind].l / 2 + POOL_AHEAD);
        lit.castShadow = false;
        lit.receiveShadow = false;
        group.add(lit);
      }
      group.visible = false;
      parent.add(group);
      slots[mover.slot] = { group, axles, shown: 1 };
    }
    pool.current = slots;
    live.current.cars = true;
    return () => {
      live.current.cars = false;
      pool.current = null;
      drawn.current.wheels = [];
      for (const s of slots) s.group.removeFromParent();
      // Only what this effect made: the loaded models' geometry and textures stay in drei's cache.
      owned.forEach((m) => m.dispose());
      spotGeometry.dispose();
      spot?.dispose();
      env.dispose();
    };
  }, [parts, gl, live, drawn]);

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
      s.group.rotation.y = m.heading;
      const turn = wheelTurn(m.travelled, WHEEL_R);
      for (const axle of s.axles) axle.rotation.x = turn;
      drawn.current.wheels[m.slot] = turn;
      if (a !== s.shown) {
        setOpacity(s.group, a);
        s.shown = a;
      }
    }
  });

  return <group ref={holder} />;
}

// ---------------------------------------------------------------------------------------------------------------------
// Today's cars, standing in: the Kenney Car Kit's, 2 long, exactly as before the look's.

interface CarSlot { group: Group; shown: number }

/** A pool of one car per slot, each slot's model fixed and its materials its own. Built in an effect (StrictMode-safe). */
export function KenneyCars({ frame, live }: { frame: FrameRef; live: LiveRef }): JSX.Element {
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
      for (const src of prepared[mover.slot % CAR_MODELS.length].meshes) {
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
