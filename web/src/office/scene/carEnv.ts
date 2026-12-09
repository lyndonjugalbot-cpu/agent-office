/**
 * The dusk the cars reflect: a small environment map built once in code and set on the cars' own materials only (the
 * scene's environment stays unset). A large inverted sphere, coloured by height (dark ground, a warm band on the
 * horizon, a violet glow just above it, navy overhead), rendered once and prefiltered by three's PMREM.
 */
import {
  BackSide, BufferAttribute, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, SphereGeometry,
  type Texture, type WebGLRenderer,
} from 'three';

/** The gradient's stops, bottom to top: v is the height on the sphere, -1 (straight down) to 1 (straight up). */
export const ENV_STOPS = [
  { v: -0.1, colour: '#1d1b33' }, // dark ground, below the horizon
  { v: 0, colour: '#ff9e6b' }, // the warm band, on the horizon
  { v: 0.25, colour: '#8b5cf6' }, // the violet glow, just above it
  { v: 0.75, colour: '#12122a' }, // navy, up to the top
] as const;

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex2 = (n: number): string => Math.round(n).toString(16).padStart(2, '0');

/** The sky's colour at height v (-1 bottom to 1 top), as #rrggbb: each channel linear between the stops either side. */
export function envColourAt(v: number): string {
  const first = ENV_STOPS[0], last = ENV_STOPS[ENV_STOPS.length - 1];
  if (v <= first.v) return first.colour;
  if (v >= last.v) return last.colour;
  let i = 0;
  while (v > ENV_STOPS[i + 1].v) i++;
  const a = ENV_STOPS[i], b = ENV_STOPS[i + 1];
  const k = (v - a.v) / (b.v - a.v);
  const from = channels(a.colour), to = channels(b.colour);
  return `#${from.map((c, ch) => hex2(c + (to[ch] - c) * k)).join('')}`;
}

/** The sphere's radius: between the PMREM cube camera's near (0.1) and far (100) planes. */
const SKY_R = 50;
/** Rings bottom to top, fine enough for the warm band's shape; the colour depends only on height, so few segments around. */
const RINGS = 160, AROUND = 24;

export interface CarEnv { texture: Texture; dispose(): void }

/** Renders the dusk once into a prefiltered environment map. dispose() frees its render target. */
export function makeCarEnv(gl: WebGLRenderer): CarEnv {
  const geometry = new SphereGeometry(SKY_R, AROUND, RINGS);
  const position = geometry.getAttribute('position');
  const colours = new Float32Array(position.count * 3);
  const c = new Color();
  for (let i = 0; i < position.count; i++) c.set(envColourAt(position.getY(i) / SKY_R)).toArray(colours, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  const material = new MeshBasicMaterial({ vertexColors: true, side: BackSide });
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const generator = new PMREMGenerator(gl);
  const target = generator.fromScene(scene);
  // The map is its own render target: the generator's source cube, shaders and box are only needed to make it.
  generator.dispose();
  geometry.dispose();
  material.dispose();
  return {
    texture: target.texture,
    dispose() {
      target.dispose();
    },
  };
}
