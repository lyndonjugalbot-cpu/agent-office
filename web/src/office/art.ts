// Art index for the isometric office. Kenney Furniture Kit and Mini Characters (CC0).
// Pure data: no three.js imports, so Node unit tests can read it.
//
// Fallback decisions, from inspecting the models:
// - Clothes: each character has ONE material ("colormap", a shared palette texture), so
//   the clothes are not a separate material. CLOTHES_MATERIAL is null: no clothes tint,
//   the agent stands on a colour ring instead.
// - Sit: every character has a "sit" clip, so agents sit at their desks.
// Other clips in the models: static, idle, walk, sprint, jump, fall, crouch, sit, drive, die,
// pick-up, emote-yes, emote-no, holding-*, attack-*, interact-*, wheelchair-*.

export type FurnitureName = 'floor' | 'desk' | 'screen' | 'keyboard' | 'chair' | 'sofa' | 'plantA' | 'plantB'
  | 'coffee' | 'hiringDesk' | 'windowWall';

const FK = '/assets/kenney/furniture-kit';
const MC = '/assets/kenney/mini-characters';

export const FURNITURE: Record<FurnitureName, string> = {
  floor: `${FK}/floorFull.glb`,
  desk: `${FK}/desk.glb`,
  screen: `${FK}/computerScreen.glb`,
  keyboard: `${FK}/computerKeyboard.glb`,
  chair: `${FK}/chairDesk.glb`,
  sofa: `${FK}/loungeSofa.glb`,
  plantA: `${FK}/pottedPlant.glb`,
  plantB: `${FK}/plantSmall1.glb`,
  coffee: `${FK}/kitchenCoffeeMachine.glb`,
  hiringDesk: `${FK}/deskCorner.glb`,
  windowWall: `${FK}/wallWindow.glb`,
};

export const CHARACTERS: readonly string[] = [
  'female-a', 'female-b', 'female-c', 'female-d', 'female-e', 'female-f',
  'male-a', 'male-b', 'male-c', 'male-d', 'male-e', 'male-f', 'male-g', 'worker',
].map((n) => `${MC}/character-${n}.glb`);

export const CLIPS: { walk: string; idle: string; sit: string | null } = { walk: 'walk', idle: 'idle', sit: 'sit' };

export const CLOTHES_MATERIAL: string | null = null;

// floorFull.glb spans exactly 1 x 1 model unit, which is one floor tile.
export const FURNITURE_SCALE = 1;

// Screen panel of computerScreen.glb (model origin at its left-front-bottom corner, faces +z):
// a 0.379 x 0.271 panel centred 0.153 above the origin, 0.064 behind it; its x centre is 0.197.
export const SCREEN_FACE = { w: 0.379, h: 0.271, y: 0.153, z: -0.063 };
