/**
 * What the street's kinds of model share: the frame they read, where a prop stands, how a kit model or a look model is
 * prepared, and drawing one model instanced at many spots.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, type JSX } from 'react';
import { Mesh, MeshStandardMaterial, Object3D, Vector3, type InstancedMesh, type Material } from 'three';
import { LOOK_PARTS } from '../art';
import { boxOf, prepareModel, type Model, type Prepared } from '../models';
import { PAVEMENTS, type Mover, type StreetProp } from '../street';
import type { TileRect } from '../tiles';
import { pristineClone } from './Floor';

/** Grass sits just below the tower's base (as the plot did), the roads just above the grass, the lines on the roads. */
export const GRASS_Y = -0.01, ROAD_Y = -0.005;
/** Pavements are raised this much above the tower's base. */
export const PAVEMENT_H = 0.05;

/** This frame's street, worked out once (after the staging is set) and read by each kind. */
export interface Frame { alpha: number; t: number; frozen: boolean; cars: readonly Mover[]; people: readonly Mover[] }
export type FrameRef = { current: Frame };
/** Whether each kind of mover is drawn (loaded and mounted), so the counts say what was drawn. */
export type LiveRef = { current: { cars: boolean; people: boolean } };
/** What the look's moving parts drew last: the breeze's clock (null while no breeze is drawn) and each car's wheel angle. */
export type DrawnRef = { current: { wind: number | null; wheels: number[] } };

const inside = (r: TileRect, x: number, y: number): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
/** A prop stands on the pavement if it's on one, else on the grass. */
export const standOn = (x: number, y: number): number => (PAVEMENTS.some((r) => inside(r, x, y)) ? PAVEMENT_H : GRASS_Y);

/** Where one instance stands: x, app y, its height, its yaw, and its uniform scale (1 if left out). */
export interface Spot { x: number; y: number; h: number; yaw: number; scale?: number }
export const spot = (p: StreetProp): Spot => ({ x: p.x, y: p.y, h: standOn(p.x, p.y), yaw: p.yaw });

/**
 * A street model scaled to `height`, turned by `forwardYaw` and standing on y = 0. Trees are centred on their bounding
 * box; lamps and lights keep the kit's origin, which is on their post (their box is off-centre: arm, visors).
 * The meshes get their own non-metallic copies of the materials: the Nature Kit's are fully metallic, which the
 * ambient light doesn't reach, so its trees would go black in shadow.
 */
export function prepareProp(model: Model, height: number, forwardYaw: number, onPost: boolean): Prepared {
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

export function usePreparedProp(model: Model, height: number, forwardYaw: number, onPost: boolean): Prepared {
  const prepared = useMemo(() => prepareProp(model, height, forwardYaw, onPost), [model, height, forwardYaw, onPost]);
  useEffect(() => () => prepared.meshes.forEach((m) => {
    m.geometry.dispose();
    (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
  }), [prepared]);
  return prepared;
}

/** One instanced draw call per mesh of the model, one instance per spot. */
export function Instanced({ model, at }: { model: Pick<Prepared, 'meshes'>; at: readonly Spot[] }): JSX.Element | null {
  if (at.length === 0) return null;
  return <>{model.meshes.map((m) => <InstancedPart key={m.uuid} mesh={m} at={at} />)}</>;
}

/** `customDepth`, if given, draws the part's shadow (see sway.ts). */
export function InstancedPart({ mesh, at, customDepth }: { mesh: Mesh; at: readonly Spot[]; customDepth?: Material }): JSX.Element {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new Object3D();
    at.forEach((p, i) => {
      o.position.set(p.x, p.h, p.y);
      o.rotation.set(0, p.yaw, 0);
      o.scale.setScalar(p.scale ?? 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [at]);
  return (
    <instancedMesh key={at.length} ref={ref} args={[mesh.geometry, mesh.material, at.length]} customDepthMaterial={customDepth}
      castShadow receiveShadow />
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The look: the Blender base and props. Their models are in tiles, origin at the centre of the footprint on the ground,
// front toward +z (heading 0), so they are placed as they are, without the kit models' scaling.

/** The meshes of a loaded look model, each with its place in the model baked into a copy of its geometry and its own materials. */
export function bakeLook(model: Model, castShadow: boolean): Prepared {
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
export function ownLook(meshes: readonly Mesh[]): void {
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

/** Frees what bakeLook made: its geometry copies and its own materials. The loaded model and its textures stay. */
export function freeBaked(p: Prepared): void {
  const mats = new Set<Material>();
  for (const m of p.meshes) {
    m.geometry.dispose();
    (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x));
  }
  mats.forEach((x) => x.dispose());
}

export function useBakedLook(model: Model, castShadow = true): Prepared {
  const prepared = useMemo(() => bakeLook(model, castShadow), [model, castShadow]);
  useEffect(() => () => freeBaked(prepared), [prepared]);
  return prepared;
}

/**
 * Gives every mesh under `root` its own copy of its material(s), so one mover fades alone. The copies start from the
 * material's unfaded state (the office's floor fades the same character materials). Returns the copies.
 */
export function ownMaterials(root: Object3D, skip?: Object3D | null): Material[] {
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

interface DecoderLike {
  decodeDracoFile(buffer: unknown, callback: unknown, ids?: unknown, types?: unknown, space?: unknown, onError?: (e: unknown) => void): unknown;
  decodeGeometry(buffer: unknown, config: unknown): Promise<unknown>;
  defaultAttributeIDs: unknown;
  defaultAttributeTypes: unknown;
  __rejects?: true;
}
type DecoderHost = { setDRACOLoader: (d: never) => unknown; __decoderFailsLoad?: true };

/**
 * For `useGLTF`'s `extendLoader`: makes a Draco decode that cannot run (the decoder blocked or missing) reject the model
 * load. The loader's own `decodeDracoFile` drops the error callback the glTF loader passes, so the load would hang in
 * Suspense for good and today's trees and cars would never stand in. Once installed (once per loader and per decoder,
 * however often it is called) it applies to every Draco load through that loader; only the error path differs.
 */
export function decoderFailsLoad(loader: DecoderHost): void {
  if (loader.__decoderFailsLoad) return;
  loader.__decoderFailsLoad = true;
  const set = loader.setDRACOLoader.bind(loader);
  loader.setDRACOLoader = ((d: DecoderLike | null) => {
    if (d && !d.__rejects) {
      d.__rejects = true;
      d.decodeDracoFile = function (this: DecoderLike, buffer, callback, ids, types, _space, onError) {
        const config = {
          attributeIDs: ids || this.defaultAttributeIDs,
          attributeTypes: types || this.defaultAttributeTypes,
          useUniqueIDs: !!ids,
        };
        this.decodeGeometry(buffer, config).then(callback as (g: unknown) => void, onError);
      };
    }
    return set(d as never);
  }) as typeof loader.setDRACOLoader;
}
