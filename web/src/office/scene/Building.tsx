/** The building: floors, walls, furniture and lights, from buildingParts. Suspends while the models load. */
import { Merged } from '@react-three/drei';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, type JSX } from 'react';
import { BoxGeometry, Color, Object3D, PlaneGeometry, type BufferGeometry, type DirectionalLight, type InstancedMesh } from 'three';
import {
  deskTop, DESK_SPAN, FURNITURE_SIZE, ProjectBoard, usePrepared, useOfficeModels, WaterCooler, WINDOW_SCALE,
  type Prepared,
} from '../models';
import type { BuildingParts, Placed } from './parts';

export const WALL_COLOUR = '#ece8e1';
const COUNTER_COLOUR = '#f3f4f6';
/** Sunlight from high on the front-left: the tall back and left walls throw short shadows, mostly outside the rooms. */
export const SUN_DIR: readonly [number, number, number] = [-0.35, 1, 0.25];
const SHADOW_MAP = 2048;

interface Box { x: number; z: number; w: number; d: number; h: number; color: string }

/** Instanced boxes (or floor quads) with a colour per instance. Keyed on the count, so a new layout rebuilds it. */
function Tiles({ items, geometry, receiveOnly }: { items: Box[]; geometry: BufferGeometry; receiveOnly?: boolean }): JSX.Element | null {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D(), c = new Color();
    items.forEach((b, i) => {
      o.position.set(b.x, 0, b.z);
      o.scale.set(b.w, b.h, b.d);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  if (items.length === 0) return null;
  return (
    <instancedMesh key={items.length} ref={ref} args={[geometry, undefined, items.length]}
      castShadow={!receiveOnly} receiveShadow>
      <meshStandardMaterial />
    </instancedMesh>
  );
}

/** A Kenney model at every placed point, one instanced draw call per mesh. */
function Repeated({ model, at, lift = 0 }: { model: Prepared; at: readonly Placed[]; lift?: number }): JSX.Element | null {
  if (at.length === 0) return null;
  return (
    // Instances bound their mesh once; with instances arriving a frame later that bound would be empty, so no culling.
    <Merged key={at.length} meshes={model.meshes} limit={at.length} castShadow receiveShadow frustumCulled={false}>
      {(...parts) => at.map((p, i) => (
        <group key={i} position={[p.x, lift, p.y]} rotation={[0, p.yaw, 0]}>
          {parts.map((Part, j) => <Part key={j} />)}
        </group>
      ))}
    </Merged>
  );
}

/** A model used once. */
function Single({ model, at, lift = 0 }: { model: Prepared; at: Placed; lift?: number }): JSX.Element {
  return (
    <group position={[at.x, lift, at.y]} rotation={[0, at.yaw, 0]}>
      {model.meshes.map((m) => <primitive key={m.uuid} object={m} />)}
    </group>
  );
}

function Lights({ width, depth }: { width: number; depth: number }): JSX.Element {
  const cx = width / 2, cz = depth / 2;
  const r = Math.hypot(width, depth) / 2 + 2;
  const target = useMemo(() => new Object3D(), []);
  const len = Math.hypot(...SUN_DIR);
  const dist = r + 10;
  const pos: [number, number, number] = [cx + SUN_DIR[0] / len * dist, SUN_DIR[1] / len * dist, cz + SUN_DIR[2] / len * dist];
  useLayoutEffect(() => { target.position.set(cx, 0, cz); target.updateMatrixWorld(); }, [target, cx, cz]);
  // three only builds the shadow camera's projection once; R3F doesn't refresh it when the frustum props change.
  const light = useRef<DirectionalLight>(null);
  useLayoutEffect(() => { light.current?.shadow.camera.updateProjectionMatrix(); }, [r, dist]);
  return (
    <>
      <ambientLight intensity={1.2} />
      <primitive object={target} />
      <directionalLight ref={light} position={pos} target={target} intensity={2} castShadow
        shadow-mapSize={[SHADOW_MAP, SHADOW_MAP]} shadow-bias={-0.0005} shadow-normalBias={0.02}
        shadow-camera-left={-r} shadow-camera-right={r} shadow-camera-top={r} shadow-camera-bottom={-r}
        shadow-camera-near={0.5} shadow-camera-far={dist + r + 5} />
    </>
  );
}

export const Building = memo(function Building({ parts }: { parts: BuildingParts }): JSX.Element {
  const models = useOfficeModels();
  const f = models.furniture;
  const kit = {
    desk: usePrepared(f.desk, FURNITURE_SIZE, DESK_SPAN),
    screen: usePrepared(f.screen, FURNITURE_SIZE),
    keyboard: usePrepared(f.keyboard, FURNITURE_SIZE),
    chair: usePrepared(f.chair, FURNITURE_SIZE),
    sofa: usePrepared(f.sofa, FURNITURE_SIZE),
    plant: usePrepared(f.plantA, FURNITURE_SIZE),
    coffee: usePrepared(f.coffee, FURNITURE_SIZE),
    hiringDesk: usePrepared(f.hiringDesk, FURNITURE_SIZE),
    windowWall: usePrepared(f.windowWall, WINDOW_SCALE),
  };
  const top = deskTop(models);

  const floorGeometry = useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const wallGeometry = useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  useEffect(() => () => { floorGeometry.dispose(); wallGeometry.dispose(); }, [floorGeometry, wallGeometry]);

  const floors = useMemo(() => parts.floors.map((t): Box => ({ x: t.x + 0.5, z: t.y + 0.5, w: 1, d: 1, h: 1, color: t.color })), [parts.floors]);
  const walls = useMemo(() => parts.walls.map(({ rect, h }): Box => ({
    x: rect.x + rect.w / 2, z: rect.y + rect.h / 2, w: rect.w, d: rect.h, h, color: WALL_COLOUR,
  })), [parts.walls]);
  const width = Math.max(0, ...parts.walls.map((b) => b.rect.x + b.rect.w));
  const depth = Math.max(0, ...parts.walls.map((b) => b.rect.y + b.rect.h));

  // Window panels stand on the back band's south face: their back flush with it, not half inside it.
  const windows = useMemo(() => parts.windows.map((w) => ({ ...w, y: w.y + kit.windowWall.size.z / 2 + 0.002 })),
    [parts.windows, kit.windowWall]);
  // The coffee machine is a countertop model, so it stands on a small counter of desk height.
  const counter = { w: 0.6, d: 0.5 };

  return (
    <group>
      <Lights width={width} depth={depth} />
      <Tiles items={floors} geometry={floorGeometry} receiveOnly />
      <Tiles items={walls} geometry={wallGeometry} />
      <Repeated model={kit.windowWall} at={windows} />
      <Repeated model={kit.desk} at={parts.desks} />
      <Repeated model={kit.screen} at={parts.screens} lift={top} />
      <Repeated model={kit.keyboard} at={parts.keyboards} lift={top} />
      <Repeated model={kit.chair} at={parts.chairs} />
      <Repeated model={kit.sofa} at={parts.sofas} />
      <Repeated model={kit.plant} at={parts.plants} />
      <Single model={kit.hiringDesk} at={parts.hiringDesk} />
      <group position={[parts.coffee.x, 0, parts.coffee.y]} rotation={[0, parts.coffee.yaw, 0]}>
        <mesh position={[0, top / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[counter.w, top, counter.d]} />
          <meshStandardMaterial color={COUNTER_COLOUR} />
        </mesh>
      </group>
      <Single model={kit.coffee} at={parts.coffee} lift={top} />
      <WaterCooler {...parts.water} />
      <ProjectBoard {...parts.board} />
    </group>
  );
});
