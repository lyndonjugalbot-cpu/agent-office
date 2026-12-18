/**
 * The street's trees: the look's Blender trees, five species in two variants, swaying in the breeze (sway.ts), only
 * those that may show drawn (cull.ts); or, if they fail to load, today's Kenney trees at the same spots, sized as today.
 */
import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, type JSX } from 'react';
import {
  Box3, DoubleSide, Frustum, Matrix4, Sphere, Vector3,
  type BufferGeometry, type InstancedMesh, type Mesh, type MeshDepthMaterial, type MeshStandardMaterial, type OrthographicCamera, type WebGLRenderer,
} from 'three';
import { LOOK_PARTS, lookTree, STREET_PROPS } from '../art';
import { BREEZE_PERIOD } from '../breeze';
import type { Model, Prepared } from '../models';
import { TREE_SPECIES, treeSpots, type TreeSpecies } from '../street';
import { shownSpots, spotBall, spotMatrix, type Ball } from './cull';
import { SUN_DIR } from './Lights';
import { makeBreeze, type Breeze } from './sway';
import { FAR_TREE_STRIDE, shouldUseFarTreeLod, thinLeafCards } from './treeLod';
import {
  bakeLook, decoderFailsLoad, freeBaked, GRASS_Y, Instanced, standOn, usePreparedProp, type DrawnRef, type FrameRef, type Spot,
} from './streetModels';

// Dev only. RenderInfo consumes the flag at the next frame boundary, separately for each canvas.
export const leafDraws = import.meta.env.DEV ? new WeakSet<WebGLRenderer>() : null;

/** The ten look models, each species' two variants, with the spots each stands at. */
const LOOK_TREES: readonly { path: string; at: readonly Spot[] }[] = (Object.keys(TREE_SPECIES) as TreeSpecies[]).flatMap((s) =>
  ([0, 1] as const).map((v) => ({
    path: lookTree(s, v),
    at: treeSpots().filter((t) => t.species === s && t.variant === v)
      .map((t): Spot => ({ x: t.x, y: t.y, h: standOn(t.x, t.y), yaw: t.yaw, scale: t.scale })),
  })));

/** One part of a look tree (its wood or its leaves), its shadow depth material, and thinned leaf geometry for far views. */
interface TreePart { mesh: Mesh; depth: MeshDepthMaterial; farGeometry: BufferGeometry | null }
interface LookTreeSet { breeze: Breeze; models: Prepared[]; parts: TreePart[][] }

/**
 * Each model's meshes, with their own copies of the geometry and materials (bakeLook). The leaves are cut out by their
 * texture's alpha, both sides drawn; wood and leaves both sway, and each gets a depth material that sways with it.
 */
function lookTreeSet(models: readonly Model[]): LookTreeSet {
  const breeze = makeBreeze();
  const prepared = models.map((m) => bakeLook(m, true));
  const parts = prepared.map((p) => p.meshes.map((mesh): TreePart => {
    const m = mesh.material as MeshStandardMaterial;
    const leaf = m.name === LOOK_PARTS.leaves;
    if (leaf) {
      m.alphaTest = 0.5;
      m.transparent = false;
      m.side = DoubleSide;
    }
    breeze.patch(m, leaf);
    return {
      mesh,
      depth: breeze.depth(leaf ? m.map : null, leaf),
      farGeometry: leaf ? thinLeafCards(mesh.geometry, FAR_TREE_STRIDE) : null,
    };
  }));
  return { breeze, models: prepared, parts };
}

export function LookTrees({ frame, drawn }: { frame: FrameRef; drawn: DrawnRef }): JSX.Element {
  const models = useGLTF(LOOK_TREES.map((t) => t.path), true, true, decoderFailsLoad) as unknown as Model[];
  const set = useMemo(() => lookTreeSet(models), [models]);
  // Frees what lookTreeSet made: the geometry and material copies, far-LOD leaf geometries, and the depth materials.
  // The loaded models (drei's cache) and their textures stay.
  useEffect(() => () => {
    set.models.forEach(freeBaked);
    set.parts.forEach((ps) => ps.forEach((p) => p.farGeometry?.dispose()));
    set.breeze.dispose();
    drawn.current.wind = null;
  }, [set, drawn]);

  useFrame(() => {
    const t = frame.current.t;
    // The GPU gets the clock wrapped to the breeze's period (seamless, see BREEZE_PERIOD); the dev hook reads it raw.
    set.breeze.uniform.value = t % BREEZE_PERIOD;
    drawn.current.wind = t;
  });

  return (
    <>
      {set.parts.map((parts, i) => LOOK_TREES[i].at.length > 0 && (
        <TreeModel key={parts[0]?.mesh.uuid ?? i} parts={parts} at={LOOK_TREES[i].at} frame={frame} />
      ))}
    </>
  );
}

/** The lowest a tree's shadow can fall: the base's foot, 1.2 below the grass (dimensions.json), with room to spare. */
const SHADE_FLOOR = GRASS_Y - 2;

/** What a tree model's culling and LOD reuse from frame to frame. `drawn` is null when the parts must be written again. */
interface Culling { frustum: Frustum; m: Matrix4; v: Vector3; world: Ball[]; shown: number[]; drawn: number[] | null; far: boolean }

/**
 * One look tree model at its spots, each part (wood, leaves) an instanced mesh. Each frame only the spots that may show
 * (cull.ts) are drawn, in the view and in the shadow pass alike; the others would cost their triangles for nothing.
 */
function TreeModel({ parts, at, frame }: { parts: readonly TreePart[]; at: readonly Spot[]; frame: FrameRef }): JSX.Element {
  const camera = useThree((s) => s.camera);
  const meshes = useRef<(InstancedMesh | null)[]>([]);
  // Each spot's instance matrix, and the ball around the model there, in the street's space.
  const placed = useMemo(() => {
    const box = new Box3();
    for (const p of parts) {
      p.mesh.geometry.computeBoundingBox();
      box.union(p.mesh.geometry.boundingBox!);
    }
    const sphere = box.getBoundingSphere(new Sphere());
    const matrices = at.map((p) => spotMatrix(p, new Matrix4()));
    return { matrices, balls: matrices.map((m) => spotBall(sphere, m)) };
  }, [parts, at]);
  const cull = useMemo((): Culling => ({
    frustum: new Frustum(), m: new Matrix4(), v: new Vector3(), world: placed.balls.map((b) => ({ ...b })), shown: [], drawn: null, far: true,
  }), [placed]);

  /**
   * A part's mesh as it mounts: its bounding sphere (three's culling of the whole mesh, which a subset must not shrink)
   * goes around every spot, and every spot shows until the next frame works out which may.
   */
  const mount = useCallback((k: number, mesh: InstancedMesh | null): void => {
    meshes.current[k] = mesh;
    if (!mesh) return;
    if (import.meta.env.DEV && parts[k].farGeometry) {
      mesh.onAfterRender = (renderer) => { leafDraws?.add(renderer); };
    }
    placed.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.count = placed.matrices.length;
    mesh.visible = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    cull.drawn = null;
  }, [placed, cull, parts]);

  useFrame(() => {
    const first = meshes.current[0];
    if (frame.current.alpha <= 0 || !first) return;
    // Distance LOD: at the overview zoom, draw thinned leaf cards to cut sub-pixel alpha-test overdraw by ~3x.
    const zoom = 'zoom' in camera ? (camera as OrthographicCamera).zoom : 24;
    const far = shouldUseFarTreeLod(zoom, cull.far);
    if (far !== cull.far) {
      cull.far = far;
      parts.forEach((p, k) => {
        const mesh = meshes.current[k];
        if (mesh && p.farGeometry) mesh.geometry = far ? p.farGeometry : p.mesh.geometry;
      });
    }
    // This frame's camera (the Driver has moved it) and the street's place (it sinks with the tower).
    camera.updateMatrixWorld();
    first.updateWorldMatrix(true, false);
    cull.frustum.setFromProjectionMatrix(cull.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const toWorld = first.matrixWorld, grow = toWorld.getMaxScaleOnAxis();
    placed.balls.forEach((b, i) => {
      const w = cull.world[i], c = cull.v.set(b.x, b.y, b.z).applyMatrix4(toWorld);
      w.x = c.x; w.y = c.y; w.z = c.z; w.r = b.r * grow;
    });
    const floor = cull.v.set(0, SHADE_FLOOR, 0).applyMatrix4(toWorld).y;
    const shown = shownSpots(cull.world, cull.frustum, SUN_DIR, floor, cull.shown);
    const drawn = cull.drawn;
    if (drawn && shown.length === drawn.length && shown.every((i, j) => i === drawn[j])) return;
    for (const mesh of meshes.current) {
      if (!mesh) continue;
      shown.forEach((i, j) => mesh.setMatrixAt(j, placed.matrices[i]));
      mesh.count = shown.length;
      // None to draw: no draw call at all, in either pass.
      mesh.visible = shown.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    cull.drawn = [...shown];
  });

  return (
    <>
      {parts.map((p, k) => (
        <instancedMesh key={p.mesh.uuid} ref={(m: InstancedMesh | null) => mount(k, m)}
          args={[p.farGeometry ?? p.mesh.geometry, p.mesh.material, at.length]} customDepthMaterial={p.depth} castShadow receiveShadow />
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Today's trees, standing in: each species as one of the Nature Kit's three trees, at its spot and yaw, sized as today.

/** Heights once scaled (a figure is 0.9 tall, a storey 3). */
const TREE_H: Record<'treeA' | 'treeB' | 'treeC', number> = { treeA: 2.4, treeB: 2.8, treeC: 2.0 };
const KENNEY = ['treeA', 'treeB', 'treeC'] as const;
/** Plane, birch and maple stand in as treeA, pine as treeB, oak as treeC. */
const KENNEY_OF: Record<TreeSpecies, number> = { plane: 0, birch: 0, maple: 0, pine: 1, oak: 2 };
const KENNEY_SPOTS: readonly (readonly Spot[])[] = KENNEY.map((_, v) =>
  treeSpots().filter((t) => KENNEY_OF[t.species] === v).map((t): Spot => ({ x: t.x, y: t.y, h: standOn(t.x, t.y), yaw: t.yaw })));

/** `placed` gets how many trees stand in once they are drawn, for the dev hook, and 0 again when they go. */
export function KenneyTrees({ placed }: { placed: { current: number } }): JSX.Element {
  const names = KENNEY.filter((n) => STREET_PROPS[n] !== null);
  const models = useGLTF(names.map((n) => STREET_PROPS[n] as string)) as unknown as Model[];
  const count = names.reduce((n, name) => n + KENNEY_SPOTS[KENNEY.indexOf(name)].length, 0);
  useEffect(() => {
    placed.current = count;
    return () => { placed.current = 0; };
  }, [placed, count]);
  return <>{names.map((n, i) => <KenneyTree key={n} name={n} model={models[i]} />)}</>;
}

function KenneyTree({ name, model }: { name: (typeof KENNEY)[number]; model: Model }): JSX.Element {
  const prepared = usePreparedProp(model, TREE_H[name], 0, false);
  return <Instanced model={prepared} at={KENNEY_SPOTS[KENNEY.indexOf(name)]} />;
}
