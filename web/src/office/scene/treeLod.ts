/**
 * Distance-based leaf LOD for the Blender street trees: at the building overview (low orthographic zoom),
 * each tree crown is small on screen and 2,000+ overlapping alpha-tested leaf cards cause heavy fragment
 * overdraw in both the main PBR pass and the shadow map. Keeping every k-th card and scaling it by sqrt(k)
 * about its centroid cuts leaf triangles and alpha-test overdraw by k while preserving crown fullness.
 */
import type { BufferAttribute, BufferGeometry } from 'three';

/** Stride for distant leaf cards: keep 1 in 3 cards (~67% fewer leaf triangles & overdraw). */
export const FAR_TREE_STRIDE = 3;

/** Orthographic zoom (px/tile) thresholds with hysteresis so zooming near the boundary never pops. */
const FAR_ENTER_ZOOM = 42;
const NEAR_ENTER_ZOOM = 50;

export function shouldUseFarTreeLod(zoom: number, wasFar: boolean): boolean {
  if (zoom <= FAR_ENTER_ZOOM) return true;
  if (zoom >= NEAR_ENTER_ZOOM) return false;
  return wasFar;
}

/**
 * Builds a lighter leaf geometry by grouping connected triangles into leaf cards (via vertex-sharing union-find),
 * keeping every `stride`-th card, and scaling each kept card's vertices by `sqrt(stride)` about its centroid.
 * Returns a new BufferGeometry without mutating `source`.
 */
export function thinLeafCards(source: BufferGeometry, stride: number): BufferGeometry {
  const out = source.clone();
  const idxAttr = source.index;
  if (stride <= 1 || !idxAttr) return out;

  const idx = idxAttr.array;
  const posAttr = out.attributes.position as BufferAttribute | undefined;
  if (!posAttr || posAttr.count === 0 || idx.length < 3) return out;

  const vertCount = posAttr.count;
  const parent = new Int32Array(vertCount);
  for (let i = 0; i < vertCount; i++) parent[i] = i;

  const find = (a: number): number => {
    let r = a;
    while (parent[r] !== r) r = parent[r];
    while (parent[a] !== r) {
      const next = parent[a];
      parent[a] = r;
      a = next;
    }
    return r;
  };

  for (let t = 0; t < idx.length; t += 3) {
    const r0 = find(idx[t]);
    const r1 = find(idx[t + 1]);
    const r2 = find(idx[t + 2]);
    if (r1 !== r0) parent[r1] = r0;
    if (r2 !== r0) parent[r2] = r0;
  }

  // Assign a sequential card index to each connected component root.
  const rootToCard = new Int32Array(vertCount).fill(-1);
  let cardCount = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]);
    if (rootToCard[r] === -1) rootToCard[r] = cardCount++;
  }

  // Accumulate centroids for kept cards only.
  const sumX = new Float64Array(cardCount);
  const sumY = new Float64Array(cardCount);
  const sumZ = new Float64Array(cardCount);
  const counts = new Int32Array(cardCount);
  for (let v = 0; v < vertCount; v++) {
    const c = rootToCard[find(v)];
    if (c === -1 || c % stride !== 0) continue;
    sumX[c] += posAttr.getX(v);
    sumY[c] += posAttr.getY(v);
    sumZ[c] += posAttr.getZ(v);
    counts[c] += 1;
  }

  const scale = Math.sqrt(stride);
  for (let v = 0; v < vertCount; v++) {
    const c = rootToCard[find(v)];
    if (c === -1 || c % stride !== 0) continue;
    const n = counts[c];
    const cx = sumX[c] / n;
    const cy = sumY[c] / n;
    const cz = sumZ[c] / n;
    posAttr.setXYZ(
      v,
      cx + (posAttr.getX(v) - cx) * scale,
      cy + (posAttr.getY(v) - cy) * scale,
      cz + (posAttr.getZ(v) - cz) * scale,
    );
  }
  posAttr.needsUpdate = true;

  const keep: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const c = rootToCard[find(idx[t])];
    if (c % stride === 0) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  out.setIndex(keep);
  return out;
}
