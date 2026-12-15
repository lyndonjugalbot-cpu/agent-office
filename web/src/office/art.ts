// Art index for the isometric office. Kenney Mini Characters (CC0); the interior kit is our own (art/blender).
// Pure data: no three.js imports, so Node unit tests can read it.
//
// Fallback decisions, from inspecting the models:
// - Clothes: each character has ONE material ("colormap", a shared palette texture), so
//   the clothes are not a separate material. CLOTHES_MATERIAL is null: no clothes tint,
//   the agent stands on a colour ring instead.
// - Sit: every character has a "sit" clip, so agents sit at their desks.
// Other clips in the models: static, idle, walk, sprint, jump, fall, crouch, sit, drive, die,
// pick-up, emote-yes, emote-no, holding-*, attack-*, interact-*, wheelchair-*.

import type { CarKind, TreeSpecies } from './street';

const MC = '/assets/kenney/mini-characters';

export const CHARACTERS: readonly string[] = [
  'female-a', 'female-b', 'female-c', 'female-d', 'female-e', 'female-f',
  'male-a', 'male-b', 'male-c', 'male-d', 'male-e', 'male-f', 'male-g', 'worker',
].map((n) => `${MC}/character-${n}.glb`);

export const CLIPS: { walk: string; idle: string; sit: string | null } = { walk: 'walk', idle: 'idle', sit: 'sit' };

export const CLOTHES_MATERIAL: string | null = null;


// Street: Kenney Car Kit, City Kit (Roads), Nature Kit (CC0). Every model is placed by its bounding box.
// Units are the kits' own: a road tile is 1 wide, cars are ~1.5 x 2.6-3.3 (w x length), the lamp is
// 0.6 tall, the traffic light 0.5 tall, trees 1.2-1.7 tall. Cars share Textures/colormap.png beside them.
const CK = '/assets/kenney/car-kit';
const RK = '/assets/kenney/city-kit-roads';
const NK = '/assets/kenney/nature-kit';

/** Car models: saloon, taxi, van, SUV, delivery van, small truck, hatchback. */
export const CAR_MODELS: readonly string[] = [
  'sedan', 'taxi', 'van', 'suv', 'delivery', 'truck', 'hatchback-sports',
].map((n) => `${CK}/${n}.glb`);

export type StreetPropName = 'lamp' | 'trafficLight' | 'treeA' | 'treeB' | 'treeC';

/** null means "built from simple shapes". */
export const STREET_PROPS: Record<StreetPropName, string | null> = {
  lamp: `${RK}/light-square.glb`,
  trafficLight: `${RK}/traffic-light.glb`,
  treeA: `${NK}/tree_default.glb`, // round crown, 1.7 tall
  treeB: `${NK}/tree_cone.glb`, // cone, 1.4 tall
  treeC: `${NK}/tree_oak.glb`, // wide low crown, 1.2 tall
};

/** The kit's cars already face +z (hood toward +z, cabin toward -z), so no turn is needed. */
export const CAR_FORWARD_YAW = 0;

// Office look: Blender-made models and window pictures (made by the scripts in art/blender/).
const OL = '/assets/office-look';
const OL_FILES = [
  'base.glb', 'bench.glb', 'bollard.glb', 'crossing.glb', 'flower-bed-long.glb', 'flower-bed-round.glb', 'hedge.glb',
  'lamp.glb', 'lobby.glb', 'rock-a.glb', 'rock-b.glb', 'roof.glb', 'storey.glb',
  'island-under.glb', 'islet-1.glb', 'islet-2.glb', 'islet-3.glb', 'islet-4.glb', 'lighthouse.glb', 'sailboat.glb',
  'office-a.png', 'office-b.png', 'office-c.png', 'office-d.png', 'reception-a.png', 'reception-b.png',
] as const;

/** File stem to URL. */
export const LOOK: Record<string, string> = Object.fromEntries(
  OL_FILES.map((f) => [f.replace(/\.[^.]+$/, ''), `${OL}/${f}`]),
);

/** A tree model of the look: each species comes in two variants, a and b. */
export const lookTree = (s: TreeSpecies, v: 0 | 1): string => `${OL}/tree-${s}-${v === 0 ? 'a' : 'b'}.glb`;
/** A car model of the look. */
export const lookCar = (k: CarKind): string => `${OL}/car-${k}.glb`;

/** Material names inside the office-look models (the cars' glass is `glass` too). */
export const LOOK_PARTS = {
  wall: 'wall', band: 'band', glass: 'glass', frame: 'frame', recess: 'recess',
  glowWarm: 'glow_warm', glowEdge: 'glow_edge', grass: 'grass',
  bark: 'bark', leaves: 'leaves', paint: 'paint', trim: 'trim', lights: 'lights', wheel: 'wheel',
} as const;

/** Node names of a look car's two axles, which turn its wheels. */
export const AXLES = { front: 'axle_front', rear: 'axle_rear' } as const;

/** The interior prop kit (art/blender/interior.py): one model per piece, origin at the centre of its footprint. */
export const INTERIOR_NAMES = [
  'sofa', 'coffee-table', 'rug', 'desk', 'chair', 'easel', 'server', 'whiteboard', 'chart-board', 'bookshelf', 'stool',
  'plant-large', 'pendant', 'art-frame', 'coffee-counter', 'water-cooler', 'floor-lamp', 'side-table', 'fruit-bowl', 'clock',
  'fridge', 'ottoman', 'neon-sign', 'snack-shelf', 'reception', 'key-board', 'chandelier', 'luggage-cart', 'suitcase',
  'stanchion', 'rope', 'armchair', 'big-tv',
  'low-shelf', 'round-rug', 'island', 'tv-unit', 'arcade-cabinet', 'pinball-table', 'planter-box', 'credenza',
  'standing-table', 'side-cabinet', 'team-table', 'window-wide', 'feature-wall', 'project-board',
  // Floors redesign 2: the shared kit, then Academic, Design and Engineering.
  'glass-wall', 'beanbag', 'wall-screen',
  'reading-desk', 'banker-lamp', 'lectern', 'lecture-bench', 'globe', 'library-ladder', 'wall-blackboard',
  'plotter', 'paper-roll-rack', 'cutting-table', 'desk-divider', 'wall-swatch-wall', 'wall-pin-board',
  'bench-desk', 'server-rack', 'ping-pong-table', 'maker-bench', 'drinks-cooler', 'wall-build-wall', 'wall-sprint-board',
  // PR B: Finance, Game Development and Healthcare.
  'trading-desk', 'desk-corner', 'brass-bull', 'wall-ticker-tape', 'wall-vault-door',
  'battle-desk', 'gaming-chair', 'foosball-table', 'vr-pad', 'neon-gamepad', 'neon-star', 'neon-heart', 'neon-play', 'neon-bolt',
  'clinic-desk', 'lab-bench', 'partition-panel', 'exam-bed', 'curtain', 'iv-stand', 'sink-counter', 'pharmacy-shelf',
  'filing-cabinet', 'nurses-counter', 'counter-ledge', 'waiting-bench', 'desk-lamp', 'wall-first-aid-sign', 'wall-cabinet',
  // PR C: Marketing, Paid Media and Support.
  'stage', 'mic-stand', 'photo-sweep', 'softbox', 'camera-tripod', 'prop-stand', 'brainstorm-board', 'pouf',
  'wall-backdrop', 'neon-arrow',
  'console-desk', 'console-end', 'broadcast-desk', 'vending-fridge', 'light-box', 'supervisor-rail',
  'wall-foam-panel', 'wall-on-air-sign',
  'cubicle-panel', 'status-light', 'quiet-booth', 'gong', 'help-bar',
] as const;
export type InteriorName = (typeof INTERIOR_NAMES)[number];
export const INTERIOR = Object.fromEntries(
  INTERIOR_NAMES.map((n) => [n, `${OL}/interior-${n}.glb`]),
) as Record<InteriorName, string>;

/**
 * The kit desk's monitor face in the model's own glTF units: centre (x, y = height, z), size w x h.
 * The desk's front (chair side) is +z; the face looks toward +z.
 */
export const KIT_SCREEN = { x: -0.3, y: 1.09, z: -0.3, w: 0.54, h: 0.36 };
