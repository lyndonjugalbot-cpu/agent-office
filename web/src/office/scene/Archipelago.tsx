/**
 * Everything under and around the main island (Island 5 spec 2026-12-14, sections 2 to 5): the Blender rock underside
 * with its soil band and hanging grass, the four islets bobbing slowly with their trees and the lighthouse (its beam
 * turning), the two waterfalls pouring off the sea's corners, two rocking sailboats and a few drifting clouds. It all
 * mounts inside the street, so it fades with it; motion follows the street's clock, which stands still when frozen.
 */
import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type JSX } from 'react';
import {
  AdditiveBlending, BufferGeometry, CanvasTexture, CircleGeometry, ConeGeometry, DoubleSide, Group, MeshBasicMaterial, PlaneGeometry,
  Float32BufferAttribute, RepeatWrapping, SRGBColorSpace, type Mesh,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LOOK, lookTree } from '../art';
import {
  BEAM_PERIOD, BOATS, CLOUD_COLOUR, CLOUD_DRIFT, CLOUD_SPAN, cloudFade, CLOUDS, ISLET_BOB, ISLETS, fallPath, WATERFALL, WATERFALLS, type Islet,
} from '../island';
import type { Model, Prepared } from '../models';
import { bakeLook, freeBaked, GRASS_Y, useBakedLook, type FrameRef } from './streetModels';

const TAU = Math.PI * 2;

/**
 * A baked model's meshes as new meshes sharing their geometry and material, so one model can stand in many places.
 * They cast no shadow by default: what floats round the island has nothing below to fall on, and the shadow pass
 * would draw it again for nothing.
 */
function Meshes({ model, shadow = false }: { model: Prepared; shadow?: boolean }): JSX.Element {
  return (
    <>
      {model.meshes.map((m: Mesh) => (
        <mesh key={m.uuid} geometry={m.geometry} material={m.material} castShadow={shadow} receiveShadow />
      ))}
    </>
  );
}

/** The main island's rock: its top sits just under the painted ground. */
export function IslandUnder(): JSX.Element {
  const model = useGLTF(LOOK['island-under']) as unknown as Model;
  // Like the old base, the rock under the roads casts no shadow: a big caster just under the ground risks acne.
  const under = useBakedLook(model, false);
  return <group position-y={GRASS_Y}><Meshes model={under} /></group>;
}

/** The islets, their trees and the lighthouse, and the boats and clouds. Loads as one kind: all or none. */
export function Archipelago({ frame }: { frame: FrameRef }): JSX.Element {
  const islets = useGLTF(ISLETS.map((i) => LOOK[i.file])) as unknown as Model[];
  const [oak, pine, lighthouse, sailboat] = useGLTF([
    lookTree('oak', 0), lookTree('pine', 0), LOOK.lighthouse, LOOK.sailboat,
  ]) as unknown as Model[];
  const isletBaked = useMemo(() => islets.map((m) => bakeLook(m, true)), [islets]);
  useEffect(() => () => isletBaked.forEach(freeBaked), [isletBaked]);
  const oakBaked = useBakedLook(oak), pineBaked = useBakedLook(pine);
  const lighthouseBaked = useBakedLook(lighthouse), boatBaked = useBakedLook(sailboat);

  const groups = useRef<(Group | null)[]>([]);
  const beams = useRef<(Group | null)[]>([]);
  const boats = useRef<(Group | null)[]>([]);
  useFrame(() => {
    const t = frame.current.t;
    ISLETS.forEach((i, k) => {
      const g = groups.current[k];
      if (g) g.position.y = GRASS_Y + i.h + ISLET_BOB * Math.sin((TAU * t) / i.period + i.phase);
      const b = beams.current[k];
      if (b) b.rotation.y = (-TAU * t) / BEAM_PERIOD;
    });
    BOATS.forEach((b, k) => {
      const g = boats.current[k];
      if (!g) return;
      g.rotation.x = 0.05 * Math.sin(t * 1.3 + k * 2);
      g.rotation.z = 0.04 * Math.sin(t * 0.9 + k);
      g.position.y = GRASS_Y + 0.04 * Math.sin(t * 1.1 + k);
    });
  });

  const beam = useMemo(() => ({
    // A long soft cone lying along +x from the lamp room, added onto the scene so it reads as light.
    geo: new ConeGeometry(0.9, 9, 12, 1, true).rotateZ(Math.PI / 2).translate(4.5, 0, 0),
    mat: new MeshBasicMaterial({
      color: '#ffe2a8', transparent: true, opacity: 0.12, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    }),
  }), []);
  useEffect(() => () => { beam.geo.dispose(); beam.mat.dispose(); }, [beam]);

  const tree = (s: 'oak' | 'pine'): Prepared => (s === 'oak' ? oakBaked : pineBaked);
  return (
    <>
      {ISLETS.map((i: Islet, k) => (
        <group key={i.file} ref={(g) => { groups.current[k] = g; }} position={[i.x, GRASS_Y + i.h, i.y]}>
          <Meshes model={isletBaked[k]} />
          {i.trees.map((t, j) => (
            <group key={j} position={[t.x, 0, t.y]} rotation-y={j * 1.7 + k}><Meshes model={tree(t.species)} /></group>
          ))}
          {i.lighthouse && (
            <group position={[i.lighthouse.x, 0, i.lighthouse.y]}>
              <Meshes model={lighthouseBaked} />
              <group ref={(g) => { beams.current[k] = g; }} position-y={3.35}>
                <mesh geometry={beam.geo} material={beam.mat} />
              </group>
            </group>
          )}
        </group>
      ))}
      {BOATS.map((b, k) => (
        <group key={k} position={[b.x, GRASS_Y, b.y]} rotation-y={b.yaw}>
          <group ref={(g) => { boats.current[k] = g; }}><Meshes model={boatBaked} /></group>
        </group>
      ))}
    </>
  );
}

/** A fall's streaks: soft vertical bands of the fall's colour, dashed along their length so their scroll shows. */
function paintStreaks(): HTMLCanvasElement {
  // Soft running water: a pale blue sheet with uneven white threads of different lengths, widths and strengths, so it
  // reads as water rather than a regular pattern. Seeded, so it paints the same every time.
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = 'rgba(150,205,232,0.6)';
  ctx.fillRect(0, 0, c.width, c.height);
  let seed = 7;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 260; i++) {
    const x = rnd() * c.width, y = rnd() * c.height, len = 18 + rnd() * 70, w = 0.8 + rnd() * 2.6, a = 0.2 + rnd() * 0.65;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.3, `rgba(245,252,255,${a.toFixed(2)})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    // Drawn twice, wrapped, so the texture tiles top to bottom without a seam.
    ctx.fillRect(x, y, w, len);
    ctx.fillRect(x, y - c.height, w, len);
  }
  return c;
}

/** The fall's fade: opaque (95%) at the lip to clear at the bottom, as an alpha map that stays put. */
function paintFade(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, 'rgb(242,242,242)');
  g.addColorStop(1, 'rgb(0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * The two waterfalls: unlit planes hung from the rim, their streaks scrolling slowly down. Each turns about its upright
 * to face the camera, as the board draws them face-on: a plane facing straight out would show edge-on at some turns.
 */
/**
 * The fall's profile, top to bottom: (depth below the grass, distance out from the rim, how far it has turned from
 * following the rim to a flat sheet facing the camera). The water leaves the sea along the lip itself, curves out over
 * the edge, and as it drops becomes the flat sheet the board draws, facing the view, clear of the rock below.
 */
const FALL_PROFILE: readonly (readonly [number, number, number])[] = [
  [-0.03, 0.0, 0], [0.35, 0.3, 0.25], [1.2, 0.7, 0.7], [3, 1.0, 1], [WATERFALL.drop, 1.3, 1],
];
/** Across the view at turn 0, the building view's own turn: the flat part of each fall lies along this. */
const SCREEN_ACROSS = { x: -Math.SQRT1_2, y: Math.SQRT1_2 };

/**
 * One fall as a ribbon: across, the rim's own shape over WATERFALL.width (fallPath) turning into a straight sheet
 * across the view; down, FALL_PROFILE pushed out along the fall's outward direction. In world space, so it is drawn
 * where it stands; u runs across, v from 1 at the lip to 0 at the bottom, as the streaks and the fade expect.
 */
function fallGeometry(w: (typeof WATERFALLS)[number]): BufferGeometry {
  const lip = fallPath(w);
  const across: number[] = [0];
  for (let i = 1; i < lip.length; i++) across.push(across[i - 1] + Math.hypot(lip[i].x - lip[i - 1].x, lip[i].y - lip[i - 1].y));
  // The sheet runs the same way along the view as the lip does, so the ribbon doesn't twist.
  const lipRun = (lip[lip.length - 1].x - lip[0].x) * SCREEN_ACROSS.x + (lip[lip.length - 1].y - lip[0].y) * SCREEN_ACROSS.y;
  const sx = lipRun < 0 ? -SCREEN_ACROSS.x : SCREEN_ACROSS.x, sy = lipRun < 0 ? -SCREEN_ACROSS.y : SCREEN_ACROSS.y;
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (const [d, out, flat] of FALL_PROFILE) {
    lip.forEach((p, i) => {
      const off = across[i] - WATERFALL.width / 2;
      const x = p.x + (w.x + sx * off - p.x) * flat + w.nx * out, y = p.y + (w.y + sy * off - p.y) * flat + w.ny * out;
      pos.push(x, GRASS_Y - d, y);
      uv.push(across[i] / WATERFALL.width, 1 - Math.max(0, d) / WATERFALL.drop);
    });
  }
  const cols = lip.length;
  for (let r = 0; r < FALL_PROFILE.length - 1; r++) for (let i = 0; i < cols - 1; i++) {
    const a = r * cols + i, b = a + 1, c = a + cols, e = c + 1;
    index.push(a, c, b, b, c, e);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

export function Waterfalls({ frame }: { frame: FrameRef }): JSX.Element {
  const parts = useMemo(() => {
    const streaks = new CanvasTexture(paintStreaks());
    streaks.colorSpace = SRGBColorSpace;
    streaks.wrapS = RepeatWrapping;
    streaks.wrapT = RepeatWrapping;
    streaks.repeat.set(1, 5);
    const fade = new CanvasTexture(paintFade());
    const geos = WATERFALLS.map((w) => fallGeometry(w));
    const mat = new MeshBasicMaterial({
      map: streaks, alphaMap: fade, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false,
    });
    return { streaks, fade, geos, mat };
  }, []);
  useEffect(() => () => { parts.streaks.dispose(); parts.fade.dispose(); parts.geos.forEach((g) => g.dispose()); parts.mat.dispose(); }, [parts]);
  useFrame(() => { parts.streaks.offset.y = (frame.current.t * 0.35) % 1; });
  return <>{parts.geos.map((g, k) => <mesh key={k} geometry={g} material={parts.mat} renderOrder={2} />)}</>;
}

/** Pale flat clouds, each a cluster of overlapping ellipses, drifting slowly sideways and wrapping round. */
export function Clouds({ frame }: { frame: FrameRef }): JSX.Element {
  // One mesh per cluster: its puffs merged into one geometry, so each cloud is a single draw.
  const parts = useMemo(() => ({
    geos: CLOUDS.map((c) => {
      const puffs = c.puffs.map((p, j) => new CircleGeometry(1, 24).rotateX(-Math.PI / 2).scale(p.rx, 1, p.ry).translate(p.dx, j * 0.01, p.dy));
      const merged = mergeGeometries(puffs);
      puffs.forEach((g) => g.dispose());
      return merged;
    }),
    mats: CLOUDS.map((c) => new MeshBasicMaterial({ color: CLOUD_COLOUR, transparent: true, opacity: c.alpha, depthWrite: false, toneMapped: false })),
  }), []);
  useEffect(() => () => { parts.geos.forEach((g) => g.dispose()); parts.mats.forEach((m) => m.dispose()); }, [parts]);
  const groups = useRef<(Group | null)[]>([]);
  const camera = useThree((st) => st.camera);
  // After the street's fade (priority -0.5), which also writes these materials' opacity: this write is the one drawn.
  useFrame(() => {
    const { t, alpha } = frame.current;
    // The camera's view direction on the ground: it looks along its -z.
    const e = camera.matrixWorld.elements, len = Math.hypot(e[8], e[10]) || 1;
    const forward = { x: -e[8] / len, y: -e[10] / len };
    CLOUDS.forEach((c, k) => {
      const g = groups.current[k];
      if (!g) return;
      const offset = ((CLOUD_DRIFT * t + CLOUD_SPAN / 2) % CLOUD_SPAN) - CLOUD_SPAN / 2;
      g.position.x = c.x + offset;
      const fade = cloudFade(c.h, { x: g.position.x, y: c.y }, forward, offset);
      g.visible = fade > 0;
      parts.mats[k].opacity = c.alpha * fade * alpha;
    });
  });
  return (
    <>
      {CLOUDS.map((c, k) => (
        <group key={k} ref={(g) => { groups.current[k] = g; }} position={[c.x, c.h, c.y]}>
          <mesh geometry={parts.geos[k]} material={parts.mats[k]} renderOrder={1} />
        </group>
      ))}
    </>
  );
}
