/**
 * The main island's top and a plain dark slab under it (Island 5 spec 2026-12-14, sections 1 and 8; the Blender
 * underside, waterfalls and islets follow in PR B). The top is one flat mesh in the island's shape, painted once on a
 * canvas: the sea's gradient, the shore bands along the shoreline, and the grass over the land. The roads, pavements
 * and everything else on the street stand on it.
 */
import { useEffect, useMemo, type JSX } from 'react';
import {
  CanvasTexture, ExtrudeGeometry, MeshStandardMaterial, Shape, ShapeGeometry, SRGBColorSpace, Vector2,
} from 'three';
import { ISLAND, ISLAND_BOUNDS, LAND, type Pt } from '../island';
import { GRASS, ISLAND_TEXTURE_PX, SEA, SHORE_BANDS, shoreLines, UNDERSIDE } from '../islandTop';
import { GRASS_Y } from './streetModels';

/**
 * A tile outline as a three.js shape lying in its x-y plane with y flipped, so that turning it flat by -90 degrees
 * about x puts tile (x, y) at world (x, z = y) with its face up.
 */
export const shapeOf = (p: readonly Pt[]): Shape => new Shape(p.map((q) => new Vector2(q.x, -q.y)));

/** The island's top painted on a canvas, a pixel per 1/ISLAND_TEXTURE_PX of a tile, north at the top. */
function paintTop(): HTMLCanvasElement {
  const b = ISLAND_BOUNDS, px = ISLAND_TEXTURE_PX;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(b.w * px);
  canvas.height = Math.ceil(b.h * px);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const path = (p: readonly Pt[], close: boolean): void => {
    ctx.beginPath();
    p.forEach((q, i) => {
      const x = (q.x - b.x) * px, y = (q.y - b.y) * px;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    if (close) ctx.closePath();
  };
  path(ISLAND, true);
  ctx.clip();
  const sea = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sea.addColorStop(0, SEA.north);
  sea.addColorStop(1, SEA.south);
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const band of SHORE_BANDS) {
    ctx.globalAlpha = band.alpha;
    ctx.strokeStyle = band.colour;
    ctx.lineWidth = 2 * band.width * px;
    for (const line of shoreLines()) { path(line, false); ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = GRASS;
  path(LAND, true);
  ctx.fill();
  return canvas;
}

/** The painted top, and under it the plain slab while `slab` is set (until the Blender rock has loaded). */
export function Island({ slab = true }: { slab?: boolean }): JSX.Element {
  const parts = useMemo(() => {
    const shape = shapeOf(ISLAND);
    const top = new ShapeGeometry(shape).rotateX(-Math.PI / 2);
    // UVs from tile position: u across the bounds west to east, v from the canvas's top (north) down.
    const pos = top.getAttribute('position'), uv = top.getAttribute('uv');
    const b = ISLAND_BOUNDS;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - b.x) / b.w, 1 - (pos.getZ(i) - b.y) / b.h);
    uv.needsUpdate = true;
    const map = new CanvasTexture(paintTop());
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    const under = new ExtrudeGeometry(shape, { depth: UNDERSIDE.depth, bevelEnabled: false }).rotateX(-Math.PI / 2);
    return {
      top, under, map,
      topMat: new MeshStandardMaterial({ map }),
      underMat: new MeshStandardMaterial({ color: UNDERSIDE.colour }),
    };
  }, []);
  useEffect(() => () => {
    parts.top.dispose();
    parts.under.dispose();
    parts.map.dispose();
    parts.topMat.dispose();
    parts.underMat.dispose();
  }, [parts]);
  return (
    <>
      <mesh geometry={parts.top} material={parts.topMat} position-y={GRASS_Y} receiveShadow />
      {/* The slab's top sits just under the painted top, so the two never fight. */}
      {slab && <mesh geometry={parts.under} material={parts.underMat} position-y={GRASS_Y - UNDERSIDE.depth - 0.01} />}
    </>
  );
}
