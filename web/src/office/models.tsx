/**
 * Loading and preparing the Kenney models, cloning characters, and the three pieces drawn from simple shapes.
 * Kenney origins sit at a model's left-front-bottom corner, so everything is placed by its bounding box instead.
 */
import { useGLTF } from '@react-three/drei';
import { useEffect, useMemo, type JSX } from 'react';
import {
  AnimationClip, AnimationMixer, Box3, Group, Matrix4, Mesh, MeshBasicMaterial, RingGeometry, Vector3,
  type MeshStandardMaterial,
  type Skeleton, type SkinnedMesh,
  type AnimationAction, type BufferGeometry, type Material, type Object3D,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CHARACTERS, CLIPS, CLOTHES_MATERIAL, FURNITURE, INTERIOR, INTERIOR_NAMES, SCREEN_FACE, type FurnitureName, type InteriorName } from './art';
import { FIGURE_H } from './iso';
import { LIFT_DOOR_H, type Placed } from './scene/parts';

/** One uniform scale for every furniture model: a desk top stands about 0.5 high, about 55 % of FIGURE_H. */
export const FURNITURE_SIZE = 1.3;
/** Desks are stretched along their long axis to span this much of their 2-tile rect. */
export const DESK_SPAN = 1.8;
/** The window-wall panel keeps the kit's own size: 1 wide, 1.29 high. */
export const WINDOW_SCALE = 1;
/** How far a seated figure is lifted so the sit clip (which sits on the ground) lands on the chair seat. */
export const SEAT_HEIGHT = 0.35;

// Draco decoder from our own server (see web/draco.ts), never the CDN default.
useGLTF.setDecoderPath('/draco/');

export interface Model { scene: Object3D; animations: AnimationClip[] }
export interface OfficeModels { furniture: Record<FurnitureName, Model>; characters: ReadonlyMap<string, Model> }

const FURNITURE_NAMES = Object.keys(FURNITURE) as FurnitureName[];
const PATHS = [...FURNITURE_NAMES.map((n) => FURNITURE[n]), ...CHARACTERS];

/**
 * Every furniture and character model; suspends while they load. The same object on every render (useGLTF returns its
 * cached array), so it is safe as an effect or memo dependency.
 */
export function useOfficeModels(): OfficeModels {
  const loaded: Model[] = useGLTF(PATHS);
  return useMemo(() => {
    const furniture = Object.fromEntries(FURNITURE_NAMES.map((n, i) => [n, loaded[i]])) as Record<FurnitureName, Model>;
    const characters = new Map(CHARACTERS.map((p, i) => [p, loaded[FURNITURE_NAMES.length + i]]));
    return { furniture, characters };
  }, [loaded]);
}

const INTERIOR_PATHS = INTERIOR_NAMES.map((n) => INTERIOR[n]);

/** The interior kit's models by name; suspends while they load. Stable across renders, like useOfficeModels. */
export function useInteriorModels(): Record<InteriorName, Model> {
  const loaded: Model[] = useGLTF(INTERIOR_PATHS);
  return useMemo(() => Object.fromEntries(INTERIOR_NAMES.map((n, i) => [n, loaded[i]])) as Record<InteriorName, Model>, [loaded]);
}

const boxes = new WeakMap<Object3D, Box3>();
/** The model's own bounding box, unscaled; cached per loaded scene. */
export function boxOf(model: Model): Box3 {
  let b = boxes.get(model.scene);
  if (!b) {
    model.scene.updateMatrixWorld(true);
    b = new Box3().setFromObject(model.scene);
    boxes.set(model.scene, b);
  }
  return b;
}

/** A model's meshes with the placement baked into copies of their geometry: centred on x/z, standing on y = 0. */
export interface Prepared { meshes: Mesh[]; size: Vector3 }

/**
 * `tints` recolours the model's materials by name (a copy of each, so the loaded model keeps its own): the theme's
 * main / accent / accent2 / rug / rug_border.
 */
export function prepareModel(
  model: Model, scale: number, spanX?: number, tints?: Readonly<Record<string, string>>,
): Prepared {
  const box = boxOf(model);
  const raw = box.getSize(new Vector3());
  const sx = spanX !== undefined && raw.x > 0 ? spanX / raw.x : scale;
  const centre = box.getCenter(new Vector3());
  const place = new Matrix4().makeScale(sx, scale, scale)
    .multiply(new Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
  const rootInverse = model.scene.matrixWorld.clone().invert();
  const meshes: Mesh[] = [];
  model.scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const geometry = m.geometry.clone();
    geometry.applyMatrix4(place.clone().multiply(rootInverse).multiply(m.matrixWorld));
    const copy = new Mesh(geometry, tinted(m.material, tints));
    copy.castShadow = true;
    copy.receiveShadow = true;
    meshes.push(copy);
  });
  return { meshes, size: new Vector3(raw.x * sx, raw.y * scale, raw.z * scale) };
}

/** Tinted copies of the materials named in `tints`, cached per material and colour; the rest as they are. */
const tintCache = new WeakMap<Material, Map<string, Material>>();
function tintOne(mat: Material, tints: Readonly<Record<string, string>> | undefined): Material {
  const colour = tints?.[mat.name];
  if (!colour || !('color' in mat)) return mat;
  let byColour = tintCache.get(mat);
  if (!byColour) { byColour = new Map(); tintCache.set(mat, byColour); }
  let copy = byColour.get(colour);
  if (!copy) {
    copy = mat.clone();
    (copy as MeshStandardMaterial).color.set(colour);
    byColour.set(colour, copy);
  }
  return copy;
}
function tinted(material: Material | Material[], tints: Readonly<Record<string, string>> | undefined): Material | Material[] {
  return Array.isArray(material) ? material.map((m) => tintOne(m, tints)) : tintOne(material, tints);
}

/**
 * prepareModel, memoised on the model, scale and tint colours, with its geometry copies disposed when those change or
 * on unmount.
 */
export function usePrepared(model: Model, scale: number, spanX?: number, tints?: Readonly<Record<string, string>>): Prepared {
  const tintKey = tints ? JSON.stringify(tints) : '';
  const prepared = useMemo(
    () => prepareModel(model, scale, spanX, tintKey ? (JSON.parse(tintKey) as Record<string, string>) : undefined),
    [model, scale, spanX, tintKey],
  );
  useEffect(() => () => prepared.meshes.forEach((m) => m.geometry.dispose()), [prepared]);
  return prepared;
}

/** The desk top's height once scaled. */
export const deskTop = (models: OfficeModels): number => boxOf(models.furniture.desk).getSize(new Vector3()).y * FURNITURE_SIZE;

/** The status panel of a screen model placed by prepareModel on a desk: its centre (model space, yaw 0) and size. */
export function screenPanel(models: OfficeModels): { offset: Vector3; w: number; h: number } {
  const box = boxOf(models.furniture.screen);
  const c = box.getCenter(new Vector3());
  const s = FURNITURE_SIZE;
  const offset = new Vector3(
    (SCREEN_FACE.x - c.x) * s,
    deskTop(models) + (SCREEN_FACE.y - box.min.y) * s,
    (SCREEN_FACE.z - c.z) * s + 0.004, // just in front of the model's own panel
  );
  return { offset, w: SCREEN_FACE.w * s, h: SCREEN_FACE.h * s };
}

export interface CharacterRig {
  /** Position and yaw go on this group; the scaled figure and the ring are its children. */
  root: Object3D;
  mixer: AnimationMixer;
  actions: { walk: AnimationAction; idle: AnimationAction; sit: AnimationAction | null };
  ring: Mesh | null;
  /** Stops the mixer and frees what this rig created (tinted materials, the ring). The shared GLTF is kept. */
  dispose: () => void;
}

const RING_INNER = 0.28, RING_OUTER = 0.4, RING_LIFT = 0.01;

/** A character of FIGURE_H height. Clothes are tinted when CLOTHES_MATERIAL is set, else the figure stands on a ring. */
export function cloneCharacter(models: OfficeModels, path: string, colour: string): CharacterRig {
  const model = models.characters.get(path) ?? models.characters.get(CHARACTERS[0])!;
  const body = cloneSkinned(model.scene);
  const height = boxOf(model).getSize(new Vector3()).y;
  body.scale.setScalar(height > 0 ? FIGURE_H / height : 1);
  const owned: Array<Material | BufferGeometry> = [];
  const tinted = new Map<Material, Material>();
  let clothes = 0;
  const skeletons: Skeleton[] = [];
  body.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) skeletons.push((o as SkinnedMesh).skeleton);
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.frustumCulled = false; // animated: the bind-pose bounds don't follow the clip
    // Each material is this rig's own copy: lightly self-lit by its own texture, so figures read at dusk.
    const tint = (mat: Material): Material => {
      let t = tinted.get(mat);
      if (!t) {
        t = mat.clone();
        if (CLOTHES_MATERIAL && mat.name === CLOTHES_MATERIAL && 'color' in t) {
          (t as Material & { color: { set: (c: string) => void } }).color.set(colour);
          clothes++;
        }
        const lit = t as MeshStandardMaterial;
        if (lit.isMeshStandardMaterial) {
          lit.emissiveMap = lit.map;
          lit.emissive.set('#ffffff');
          lit.emissiveIntensity = 0.15;
        }
        tinted.set(mat, t);
        owned.push(t);
      }
      return t;
    };
    m.material = Array.isArray(m.material) ? m.material.map(tint) : tint(m.material);
  });

  const root = new Group();
  root.add(body);
  let ring: Mesh | null = null;
  if (clothes === 0) {
    const geometry = new RingGeometry(RING_INNER, RING_OUTER, 32).rotateX(-Math.PI / 2);
    const material = new MeshBasicMaterial({ color: colour });
    ring = new Mesh(geometry, material);
    ring.position.y = RING_LIFT;
    ring.receiveShadow = false;
    owned.push(geometry, material);
    root.add(ring);
  }

  const mixer = new AnimationMixer(body);
  const action = (name: string | null): AnimationAction | null => {
    const clip = name ? AnimationClip.findByName(model.animations, name) : null;
    return clip ? mixer.clipAction(clip) : null;
  };
  const idle = action(CLIPS.idle) ?? mixer.clipAction(new AnimationClip('still', 0, []));
  const actions = { walk: action(CLIPS.walk) ?? idle, idle, sit: action(CLIPS.sit) };

  return {
    root, mixer, actions, ring,
    dispose: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      root.removeFromParent();
      owned.forEach((d) => d.dispose());
      skeletons.forEach((s) => s.dispose());
    },
  };
}

/** The ring's height above the floor when the rig's root is lifted by `lift` (seated, typing bob). */
export function keepRingOnFloor(rig: CharacterRig, lift: number): void {
  if (rig.ring) rig.ring.position.y = RING_LIFT - lift;
}

/** A pale blue bottle on a white box. */
export function WaterCooler({ x, y, yaw }: Placed): JSX.Element {
  return (
    <group position={[x, 0, y]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.36, 0.6, 0.36]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0, 0.78, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.13, 0.36, 20]} />
        <meshStandardMaterial color="#bfe3f5" transparent opacity={0.85} />
      </mesh>
    </group>
  );
}

/** A closed lift door, facing +z at yaw 0 with its back at z = 0: a frame, two panels and a lit call button beside it. */
export function LiftDoor({ x, y, yaw }: Placed): JSX.Element {
  const frame = { w: 1.0, h: LIFT_DOOR_H, d: 0.12 }, panel = { w: 0.45, h: 2.0, d: 0.02 }, call = { w: 0.12, h: 0.2, d: 0.02 };
  const front = frame.d + panel.d / 2;
  return (
    <group position={[x, 0, y]} rotation={[0, yaw, 0]}>
      <mesh position={[0, frame.h / 2, frame.d / 2]} castShadow receiveShadow>
        <boxGeometry args={[frame.w, frame.h, frame.d]} />
        <meshStandardMaterial color="#9ca3af" />
      </mesh>
      {[-1, 1].map((side) => (
        // Closed: the two panels meet in the middle with a hairline between them.
        <mesh key={side} position={[side * (panel.w / 2 + 0.005), panel.h / 2, front]} receiveShadow>
          <boxGeometry args={[panel.w, panel.h, panel.d]} />
          <meshStandardMaterial color="#d1d5db" />
        </mesh>
      ))}
      <mesh position={[frame.w / 2 + 0.15, 1.2, call.d / 2]}>
        <boxGeometry args={[call.w, call.h, call.d]} />
        <meshStandardMaterial color="#fde68a" emissive="#fde68a" emissiveIntensity={0.8} />
      </mesh>
    </group>
  );
}

const NOTES = ['#fde68a', '#a7f3d0', '#bfdbfe'];

/** A whiteboard on two legs with three coloured notes, facing +z at yaw 0. */
export function ProjectBoard({ x, y, yaw }: Placed): JSX.Element {
  const w = 2.2, h = 1.1, bottom = 0.55, depth = 0.05;
  return (
    <group position={[x, 0, y]} rotation={[0, yaw, 0]}>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (w / 2 - 0.1), (bottom + h / 2) / 2, 0]} castShadow>
          <boxGeometry args={[0.05, bottom + h / 2, 0.05]} />
          <meshStandardMaterial color="#9ca3af" />
        </mesh>
      ))}
      <mesh position={[0, bottom + h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, depth]} />
        <meshStandardMaterial color="#f8fafc" />
      </mesh>
      {NOTES.map((c, i) => (
        <mesh key={c} position={[(i - 1) * 0.55, bottom + h / 2 + (i === 1 ? 0.15 : -0.05), depth / 2 + 0.003]}>
          <planeGeometry args={[0.32, 0.32]} />
          <meshStandardMaterial color={c} />
        </mesh>
      ))}
    </group>
  );
}
