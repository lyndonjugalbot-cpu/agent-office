/**
 * The street's trees: the look's Blender trees, five species in two variants, swaying in the breeze (sway.ts); or, if
 * they fail to load, today's Kenney trees at the same spots, sized as today.
 */
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, type JSX } from 'react';
import { DoubleSide, type Material, type Mesh, type MeshDepthMaterial, type MeshStandardMaterial } from 'three';
import { LOOK_PARTS, lookTree, STREET_PROPS } from '../art';
import type { Model, Prepared } from '../models';
import { TREE_SPECIES, treeSpots, type TreeSpecies } from '../street';
import { makeBreeze, type Breeze } from './sway';
import { bakeLook, Instanced, InstancedPart, standOn, usePreparedProp, type DrawnRef, type FrameRef, type Spot } from './streetModels';

/** The ten look models, each species' two variants, with the spots each stands at. */
const LOOK_TREES: readonly { path: string; at: readonly Spot[] }[] = (Object.keys(TREE_SPECIES) as TreeSpecies[]).flatMap((s) =>
  ([0, 1] as const).map((v) => ({
    path: lookTree(s, v),
    at: treeSpots().filter((t) => t.species === s && t.variant === v)
      .map((t): Spot => ({ x: t.x, y: t.y, h: standOn(t.x, t.y), yaw: t.yaw, scale: t.scale })),
  })));

/** One part of a look tree (its wood or its leaves) and the depth material its shadow is drawn with. */
interface TreePart { mesh: Mesh; depth: MeshDepthMaterial }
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
    return { mesh, depth: breeze.depth(leaf ? m.map : null, leaf) };
  }));
  return { breeze, models: prepared, parts };
}

export function LookTrees({ frame, drawn }: { frame: FrameRef; drawn: DrawnRef }): JSX.Element {
  const models = useGLTF(LOOK_TREES.map((t) => t.path)) as unknown as Model[];
  const set = useMemo(() => lookTreeSet(models), [models]);
  // Frees what lookTreeSet made: the geometry and material copies and the depth materials. The loaded models (drei's
  // cache) and their textures stay.
  useEffect(() => () => {
    const mats = new Set<Material>();
    for (const p of set.models) {
      for (const m of p.meshes) {
        m.geometry.dispose();
        (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x));
      }
    }
    mats.forEach((x) => x.dispose());
    set.breeze.dispose();
    drawn.current.wind = null;
  }, [set, drawn]);

  useFrame(() => {
    const t = frame.current.t;
    set.breeze.uniform.value = t;
    drawn.current.wind = t;
  });

  return (
    <>
      {set.parts.map((parts, i) => LOOK_TREES[i].at.length > 0 && parts.map((p) => (
        <InstancedPart key={p.mesh.uuid} mesh={p.mesh} at={LOOK_TREES[i].at} customDepth={p.depth} />
      )))}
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

export function KenneyTrees(): JSX.Element {
  const names = KENNEY.filter((n) => STREET_PROPS[n] !== null);
  const models = useGLTF(names.map((n) => STREET_PROPS[n] as string)) as unknown as Model[];
  return <>{names.map((n, i) => <KenneyTree key={n} name={n} model={models[i]} />)}</>;
}

function KenneyTree({ name, model }: { name: (typeof KENNEY)[number]; model: Model }): JSX.Element {
  const prepared = usePreparedProp(model, TREE_H[name], 0, false);
  return <Instanced model={prepared} at={KENNEY_SPOTS[KENNEY.indexOf(name)]} />;
}
