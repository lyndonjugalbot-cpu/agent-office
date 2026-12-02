import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Vector3 } from 'three';

/**
 * DOM labels pinned to points in the 3D office (room signs, agent tags, lobby buttons).
 *
 * The labels are ordinary React DOM, rendered next to the canvas rather than inside it: drei's <Html> gives every label
 * its own React root, and under React 19 StrictMode the deferred unmount of a root's first mount empties the element
 * the remount renders into, so labels went missing in development. Here each label registers its element and anchor
 * point; one projector in the frame loop moves them all, and only on frames that are drawn anyway.
 */
interface Anchor {
  el: HTMLElement;
  x: number;
  y: number;
  z: number;
  /** Last applied screen position and depth order; NaN forces the next frame to write. */
  px: number;
  py: number;
  shown: boolean;
}

export interface LabelRegistry {
  anchors: Map<string, Anchor>;
  /** Requests a frame; the projector installs the canvas's invalidate. */
  invalidate: () => void;
}

export const createLabelRegistry = (): LabelRegistry => ({ anchors: new Map(), invalidate: () => {} });

/** Wraps `children` in an element kept over the world point `at`, its bottom centre (or its centre) on the point. */
export function LabelAnchor({ registry, id, at, align = 'bottom', children }: {
  registry: LabelRegistry;
  id: string;
  at: [number, number, number];
  align?: 'bottom' | 'center';
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [x, y, z] = at;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const anchor: Anchor = { el, x, y, z, px: NaN, py: NaN, shown: el.style.visibility === 'visible' };
    registry.anchors.set(id, anchor);
    registry.invalidate();
    return () => {
      if (registry.anchors.get(id) === anchor) registry.anchors.delete(id);
    };
  }, [registry, id, x, y, z]);
  return (
    // Hidden until the projector has placed it.
    <div ref={ref} className="pointer-events-none invisible absolute left-0 top-0 w-max will-change-transform">
      <div className={align === 'bottom' ? '-translate-x-1/2 -translate-y-full' : '-translate-x-1/2 -translate-y-1/2'}>{children}</div>
    </div>
  );
}

/** Inside the canvas: places every registered label after the camera has moved for this frame. */
export function LabelProjector({ registry }: { registry: LabelRegistry }) {
  const invalidate = useThree((s) => s.invalidate);
  const point = useRef(new Vector3());
  useEffect(() => {
    registry.invalidate = invalidate;
    invalidate();
    return () => {
      registry.invalidate = () => {};
    };
  }, [registry, invalidate]);

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    const v = point.current;
    for (const a of registry.anchors.values()) {
      v.set(a.x, a.y, a.z).project(camera);
      const visible = v.z > -1 && v.z < 1;
      if (visible !== a.shown) {
        a.el.style.visibility = visible ? 'visible' : 'hidden';
        a.shown = visible;
      }
      if (!visible) continue;
      const px = Math.round(((v.x + 1) / 2) * size.width);
      const py = Math.round(((1 - v.y) / 2) * size.height);
      if (px === a.px && py === a.py) continue;
      a.px = px;
      a.py = py;
      a.el.style.transform = `translate3d(${px}px,${py}px,0)`;
      // Nearer labels draw over farther ones.
      a.el.style.zIndex = String(Math.round((1 - v.z) * 10000));
    }
  });
  return null;
}
