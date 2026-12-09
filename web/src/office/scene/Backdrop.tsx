/** The night behind everything: a full-screen radial gradient as the scene's background (bloom keeps no canvas alpha). */
import { useThree } from '@react-three/fiber';
import { useEffect, type JSX } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';

const SIZE = 512;

/** #2a1f5c at the centre, through #17163a, to #0e0e1f, centred 40% from the top. */
export function nightGradient(): CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(SIZE / 2, SIZE * 0.4, 0, SIZE / 2, SIZE * 0.4, SIZE * 0.75);
  g.addColorStop(0, '#2a1f5c');
  g.addColorStop(0.5, '#17163a');
  g.addColorStop(1, '#0e0e1f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function Backdrop(): JSX.Element | null {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const texture = nightGradient();
    if (!texture) return;
    scene.background = texture;
    return () => {
      if (scene.background === texture) scene.background = null;
      texture.dispose();
    };
  }, [scene]);
  return null;
}
