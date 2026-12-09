/**
 * The street's cars: one copy per car slot, each with its own materials so it fades on its own.
 */
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, type JSX } from 'react';
import { Group, Mesh, Vector3, type Material } from 'three';
import { CAR_FORWARD_YAW, CAR_MODELS } from '../art';
import { boxOf, prepareModel, type Model } from '../models';
import { CAR_LEN, carsAt } from '../street';
import { setOpacity } from './Floor';
import { ownMaterials, ROAD_Y, type FrameRef, type LiveRef } from './streetModels';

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
