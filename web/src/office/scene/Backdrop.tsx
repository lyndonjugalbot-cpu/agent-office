/** The sunset behind everything: a full-screen top-to-bottom gradient as the scene's background (bloom keeps no canvas alpha). */
import { useThree } from '@react-three/fiber';
import { useEffect, type JSX } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';

const SIZE = 512;

/** The sky's colour stops, top (0) to horizon (1): lavender, rose, then warm peach and gold. */
export const SUNSET_STOPS: ReadonlyArray<readonly [number, string]> = [
  [0, '#7d78c8'],
  [0.35, '#c48fc0'],
  [0.65, '#f4a48c'],
  [1, '#ffd29e'],
];

export function sunsetGradient(): CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, 0, SIZE);
  for (const [at, colour] of SUNSET_STOPS) g.addColorStop(at, colour);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function Backdrop(): JSX.Element | null {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const texture = sunsetGradient();
    if (!texture) return;
    scene.background = texture;
    return () => {
      if (scene.background === texture) scene.background = null;
      texture.dispose();
    };
  }, [scene]);
  return null;
}
