/**
 * The outside of the building: a closed block per storey with its colour band and lit windows, a roof, and the plot it
 * stands on. Staging (drop, lift, opacities) and the hovered storey are read every frame, without re-rendering.
 */
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type JSX } from 'react';
import { BoxGeometry, Color, MeshStandardMaterial, PlaneGeometry, type Group, type Mesh } from 'three';
import { ease } from '../camera';
import { FALLBACK_COLOUR, normaliseColour } from '../colour';
import type { FloorMap } from '../layout';
import { prefersReducedMotion } from '../motion';
import {
  BAND_H, ROOF_H, STOREY_H, storeyBase, TOWER_RECT, towerWindows, WINDOW_COLOURS, WINDOW_H, WINDOW_SILL, WINDOW_W,
  type TowerWindow, type WindowState,
} from '../tower';
import type { Staging } from '../transition';
import { setOpacity, WALL_COLOUR } from './Floor';
import { mix } from './parts';

export const WINDOW_FADE_MS = 300;
const HOVER_LIGHTEN = 0.35;
/** How far the band and the windows stand out from the storey's faces. */
const PROUD = 0.01;
const PLOT = 60, PLOT_COLOUR = '#cbd5e1';
const EDGE_H = 0.3, EDGE_T = 0.2;

const R = TOWER_RECT;
const CX = R.x + R.w / 2, CZ = R.y + R.h / 2;

interface Shared {
  stagingRef: { current: Staging };
  hoveredRef: { current: number | null };
  target: number | null;
}

/** Storeys above the target rise by the staged `lift`. */
const raised = (index: number, target: number | null, s: Staging): number => (target !== null && index > target ? s.lift : 0);

interface Fade { state: WindowState; start: number; from: Color; to: Color; now: Color }

function Storey({ index, colour, state, windows, box, pane, stagingRef, hoveredRef, target }: Shared & {
  index: number; colour: string; state: WindowState; windows: readonly TowerWindow[]; box: BoxGeometry; pane: PlaneGeometry;
}): JSX.Element {
  const group = useRef<Group>(null);
  const band = useRef<MeshStandardMaterial>(null);
  const bright = useMemo(() => mix(colour, '#ffffff', HOVER_LIGHTEN), [colour]);
  // One material for all of this storey's windows: they always show the same state.
  const glass = useMemo(() => new MeshStandardMaterial({ emissiveIntensity: 1 }), []);
  useEffect(() => () => glass.dispose(), [glass]);
  const fade = useRef<Fade | null>(null);
  const shown = useRef(1);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const s = stagingRef.current;
    const now = performance.now();
    g.position.y = storeyBase(index) + raised(index, target, s);
    const alpha = index === target ? s.target : s.others;
    g.visible = alpha > 0;
    if (alpha > 0 && alpha !== shown.current) {
      setOpacity(g, alpha);
      shown.current = alpha;
    }
    band.current?.color.set(hoveredRef.current === index ? bright : colour);

    const want = WINDOW_COLOURS[state];
    let f = fade.current;
    if (!f) f = fade.current = { state, start: -Infinity, from: new Color(want), to: new Color(want), now: new Color(want) };
    if (f.state !== state) {
      f.from.copy(f.now);
      f.to.set(want);
      f.state = state;
      f.start = now;
    }
    const t = prefersReducedMotion() ? 1 : Math.min(1, (now - f.start) / WINDOW_FADE_MS);
    f.now.lerpColors(f.from, f.to, ease(t));
    glass.color.copy(f.now);
    glass.emissive.copy(f.now);
  });

  const sill = WINDOW_SILL + WINDOW_H / 2;
  return (
    <group ref={group}>
      <mesh geometry={box} position={[CX, 0, CZ]} scale={[R.w, STOREY_H, R.h]} castShadow receiveShadow>
        <meshStandardMaterial color={WALL_COLOUR} />
      </mesh>
      <mesh geometry={box} position={[CX, 0, CZ]} scale={[R.w + 2 * PROUD, BAND_H, R.h + 2 * PROUD]} receiveShadow>
        <meshStandardMaterial ref={band} color={colour} />
      </mesh>
      {windows.map((w, i) => (
        w.face === 'south'
          ? <mesh key={i} geometry={pane} material={glass} position={[R.x + w.along, sill, R.y + R.h + PROUD]} />
          : <mesh key={i} geometry={pane} material={glass} position={[R.x + R.w + PROUD, sill, R.y + w.along]} rotation={[0, Math.PI / 2, 0]} />
      ))}
    </group>
  );
}

export interface TowerProps extends Shared {
  floors: readonly FloorMap[];
  /** One per floor. */
  windows: readonly WindowState[];
}

export function Tower({ floors, windows, stagingRef, hoveredRef, target }: TowerProps): JSX.Element {
  const box = useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  const pane = useMemo(() => new PlaneGeometry(WINDOW_W, WINDOW_H), []);
  useEffect(() => () => { box.dispose(); pane.dispose(); }, [box, pane]);
  const count = floors.length;
  const byStorey = useMemo(() => {
    const out: TowerWindow[][] = Array.from({ length: count }, () => []);
    for (const w of towerWindows(count)) out[w.storey].push(w);
    return out;
  }, [count]);

  const root = useRef<Group>(null);
  const roof = useRef<Group>(null);
  const roofShown = useRef(1);
  const plot = useRef<Mesh>(null);
  const plotShown = useRef(1);
  useFrame(() => {
    const g = root.current, r = roof.current, ground = plot.current;
    if (!g || !r || !ground) return;
    const s = stagingRef.current;
    g.visible = s.tower;
    g.position.y = s.drop;
    // The roof sits on the top storey, so it is above any target and moves and fades with the other storeys.
    r.position.y = storeyBase(count) + raised(count, target, s);
    r.visible = s.others > 0;
    if (s.others > 0 && s.others !== roofShown.current) {
      setOpacity(r, s.others);
      roofShown.current = s.others;
    }
    // The plot (and the shadows on it) fades with them too, so the backdrop goes as the floor comes.
    ground.visible = s.others > 0;
    if (s.others > 0 && s.others !== plotShown.current) {
      setOpacity(ground, s.others);
      plotShown.current = s.others;
    }
  });

  const edges: Array<{ at: [number, number, number]; size: [number, number, number] }> = [
    { at: [CX, ROOF_H, R.y + EDGE_T / 2], size: [R.w, EDGE_H, EDGE_T] },
    { at: [CX, ROOF_H, R.y + R.h - EDGE_T / 2], size: [R.w, EDGE_H, EDGE_T] },
    { at: [R.x + EDGE_T / 2, ROOF_H, CZ], size: [EDGE_T, EDGE_H, R.h - 2 * EDGE_T] },
    { at: [R.x + R.w - EDGE_T / 2, ROOF_H, CZ], size: [EDGE_T, EDGE_H, R.h - 2 * EDGE_T] },
  ];

  return (
    <group ref={root}>
      <mesh ref={plot} position={[CX, -0.01, CZ]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[PLOT, PLOT]} />
        <meshStandardMaterial color={PLOT_COLOUR} />
      </mesh>
      {floors.map((f, i) => (
        <Storey key={f.id} index={i} colour={normaliseColour(f.color, FALLBACK_COLOUR)} state={windows[i] ?? 'idle'}
          windows={byStorey[i]} box={box} pane={pane} stagingRef={stagingRef} hoveredRef={hoveredRef} target={target} />
      ))}
      <group ref={roof}>
        <mesh geometry={box} position={[CX, 0, CZ]} scale={[R.w, ROOF_H, R.h]} castShadow receiveShadow>
          <meshStandardMaterial color={WALL_COLOUR} />
        </mesh>
        {edges.map((e, i) => (
          <mesh key={i} geometry={box} position={e.at} scale={e.size} castShadow receiveShadow>
            <meshStandardMaterial color={WALL_COLOUR} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
