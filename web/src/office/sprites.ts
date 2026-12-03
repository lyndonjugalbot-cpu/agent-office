// Sprite index for the 2D pixel office. Kenney "Roguelike Indoors" and "Roguelike Characters"
// (CC0 1.0, kenney.nl) are sprite sheets of 16x16 tiles with a 1px gap between tiles.
// The office pieces the packs lack (desk, monitor, chair, ...) are drawn here as 16x16 pixel grids.

export type SheetId = 'indoors' | 'characters';

// indoors: 458x305 = 27 x 18 tiles (27*17-1, 18*17-1).
// characters: 918x203 = 54 x 12 tiles; each tile is followed by a 1px gap, including the last column,
// so the width is 54*17 rather than 54*17-1.
export const SHEETS: Record<SheetId, { url: string; width: number; height: number; tile: 16; spacing: number }> = {
  indoors: { url: '/assets/kenney/roguelike-indoors/roguelikeIndoor_transparent.png', width: 458, height: 305, tile: 16, spacing: 1 },
  characters: { url: '/assets/kenney/roguelike-characters/roguelikeChar_transparent.png', width: 918, height: 203, tile: 16, spacing: 1 },
};

export interface SpriteRef { sheet: SheetId; col: number; row: number }

export function sheetRect(ref: SpriteRef): { sx: number; sy: number; w: 16; h: 16 } {
  const step = 16 + SHEETS[ref.sheet].spacing;
  return { sx: ref.col * step, sy: ref.row * step, w: 16, h: 16 };
}

const ind = (col: number, row: number): SpriteRef => ({ sheet: 'indoors', col, row });
const chr = (col: number, row: number): SpriteRef => ({ sheet: 'characters', col, row });

export type IndoorName = 'floor' | 'floorLobby' | 'wallFace' | 'wallTop' | 'window' | 'door' | 'plant'
  | 'sofaL' | 'sofaR' | 'counterL' | 'counterM' | 'counterR' | 'bookshelf';

// The transparent indoors sheet has no beige wall, wood floor, window or door tiles (those only appear in
// Kenney's sample picture), so the closest tiles are used: plank carpets for floors, plain wood panels
// for walls, a glass mirror for the window and a dark cabinet front for the door.
export const INDOOR: Record<IndoorName, SpriteRef> = {
  floor: ind(24, 0), // orange plank floor
  floorLobby: ind(24, 5), // green plank floor
  wallFace: ind(24, 14), // wood panel with a light top edge
  wallTop: ind(24, 10), // plain wood panel
  window: ind(22, 14), // glass pane in a wood frame
  door: ind(25, 9), // dark door front with a handle
  plant: ind(16, 0),
  sofaL: ind(4, 7), // orange-striped bench, left end
  sofaR: ind(7, 7), // orange-striped bench, right end
  counterL: ind(0, 12),
  counterM: ind(1, 12),
  counterR: ind(2, 12),
  bookshelf: ind(19, 17),
};

export interface CharacterLayers {
  bodies: SpriteRef[];
  hair: SpriteRef[];
  clothes: Array<{ ref: SpriteRef; color: string }>;
  accessories: SpriteRef[];
}

// Paper-doll layers, all drawn at the same 16x16 cell in the order body, clothes, hair, accessory.
export const CHARACTERS: CharacterLayers = {
  // skin tones: light, tan, brown, green
  bodies: [chr(0, 0), chr(0, 1), chr(0, 2), chr(0, 3)],
  // short and long cuts in brown, orange, blond and black, plus two buns
  hair: [
    chr(19, 0), chr(20, 0), chr(23, 0), chr(24, 0), chr(19, 4), chr(20, 4), chr(23, 4), chr(24, 4), chr(20, 2), chr(24, 6),
  ],
  // torso pieces; colour is the dominant torso pixel colour
  clothes: [
    { ref: chr(7, 0), color: '#c66527' }, // orange
    { ref: chr(11, 0), color: '#37aaa5' }, // teal
    { ref: chr(15, 0), color: '#c7b6dc' }, // lilac
    { ref: chr(7, 5), color: '#7bad2c' }, // green
    { ref: chr(11, 5), color: '#9c9178' }, // stone
    { ref: chr(15, 5), color: '#4f4f4f' }, // charcoal
    { ref: chr(10, 4), color: '#e1e1e1' }, // white
    { ref: chr(9, 4), color: '#b4a78c' }, // sand
  ],
  // headbands and pointed hats
  accessories: [chr(28, 2), chr(28, 3), chr(28, 8), chr(29, 8), chr(30, 8), chr(31, 8)],
};

export interface PixelGrid { palette: Record<string, string>; rows: string[] } // 16 rows x 16 chars, '.' = transparent

export type CustomName = 'deskL' | 'deskR' | 'monitorOff' | 'monitorOn' | 'monitorGlow' | 'chair' | 'waterCooler'
  | 'coffeeMachine' | 'board' | 'iconClock' | 'iconFlag' | 'iconAlert' | 'iconTick';

// Wood colours are sampled from the indoors sheet; icon colours are fixed status colours.
const WOOD = { d: '#8b5a33', w: '#b98a5e', l: '#d6a77a', s: '#a0714a' };
const SCREEN = { k: '#2b2b33', S: '#1f2933', g: '#9aa0a6' };

export const CUSTOM: Record<CustomName, PixelGrid> = {
  deskL: {
    palette: WOOD,
    rows: [
      '................',
      '................',
      '................',
      '................',
      'dddddddddddddddd',
      'dlllllllllllllll',
      'dwwwwwwwwwwwwwww',
      'dwwwwwwwwwwwwwww',
      'dwwwwwwwwwwwwwww',
      'dwwwwwwwwwwwwwww',
      'dsssssssssssssss',
      'dddddddddddddddd',
      '.dd.............',
      '.dd.............',
      '.dd.............',
      '.dd.............',
    ],
  },
  deskR: {
    palette: WOOD,
    rows: [
      '................',
      '................',
      '................',
      '................',
      'dddddddddddddddd',
      'llllllllllllllld',
      'wwwwwwwwwwwwwwwd',
      'wwwwwwwwwwwwwwwd',
      'wwwwwwwwwwwwwwwd',
      'wwwwwwwwwwwwwwwd',
      'sssssssssssssssd',
      'dddddddddddddddd',
      '.............dd.',
      '.............dd.',
      '.............dd.',
      '.............dd.',
    ],
  },
  monitorOff: {
    palette: SCREEN,
    rows: [
      '................',
      '................',
      '..kkkkkkkkkkkk..',
      '..kSSSSSSSSSSk..',
      '..kSSSSSSSSSSk..',
      '..kSSSSSSSSSSk..',
      '..kSSSSSSSSSSk..',
      '..kSSSSSSSSSSk..',
      '..kSSSSSSSSSSk..',
      '..kSSSSSSSSSSk..',
      '..kkkkkkkkkkkk..',
      '.......gg.......',
      '.......gg.......',
      '....gggggggg....',
      '................',
      '................',
    ],
  },
  monitorOn: {
    palette: { ...SCREEN, B: '#38bdf8', t: '#bae6fd' },
    rows: [
      '................',
      '................',
      '..kkkkkkkkkkkk..',
      '..kBBBBBBBBBBk..',
      '..kBttttttBBBk..',
      '..kBBBBBBBBBBk..',
      '..kBttttBBBBBk..',
      '..kBBBBBBBBBBk..',
      '..kBtttttttBBk..',
      '..kBBBBBBBBBBk..',
      '..kkkkkkkkkkkk..',
      '.......gg.......',
      '.......gg.......',
      '....gggggggg....',
      '................',
      '................',
    ],
  },
  monitorGlow: {
    palette: { ...SCREEN, B: '#7dd3fc', t: '#e0f2fe', h: '#bae6fd' },
    rows: [
      '................',
      '.h............h.',
      '..kkkkkkkkkkkk..',
      '.hkBBBBBBBBBBkh.',
      '.hkBttttttBBBkh.',
      '.hkBBBBBBBBBBkh.',
      '.hkBttttBBBBBkh.',
      '.hkBBBBBBBBBBkh.',
      '.hkBtttttttBBkh.',
      '.hkBBBBBBBBBBkh.',
      '..kkkkkkkkkkkk..',
      '.h.....gg.....h.',
      '.......gg.......',
      '....gggggggg....',
      '................',
      '................',
    ],
  },
  chair: {
    palette: { k: '#2b2b33', c: '#4b5563', C: '#6b7280', g: '#9aa0a6' },
    rows: [
      '................',
      '................',
      '....kkkkkkkk....',
      '...kCCCCCCCCk...',
      '...kCccccccCk...',
      '...kCccccccCk...',
      '...kCCCCCCCCk...',
      '....kkkkkkkk....',
      '...kCCCCCCCCk...',
      '...kcccccccck...',
      '....kkkkkkkk....',
      '.......gg.......',
      '.......gg.......',
      '...gggggggggg...',
      '..kk........kk..',
      '................',
    ],
  },
  waterCooler: {
    palette: { b: '#7dd3fc', B: '#38bdf8', w: '#e5e7eb', g: '#9aa0a6', k: '#4b5563', r: '#dc2626' },
    rows: [
      '.....bbbbbb.....',
      '....bBBBBBBb....',
      '....bBBBBBBb....',
      '....bBBBBBBb....',
      '....bBBBBBBb....',
      '....kkkkkkkk....',
      '...wwwwwwwwww...',
      '...wwwwwwwwww...',
      '...wwrwwwwBww...',
      '...wwwwwwwwww...',
      '...wggggggggw...',
      '...wwwwwwwwww...',
      '...wwwwwwwwww...',
      '...wwwwwwwwww...',
      '...kkkkkkkkkk...',
      '................',
    ],
  },
  coffeeMachine: {
    palette: { k: '#2b2b33', d: '#4b5563', m: '#6b7280', r: '#dc2626', c: '#e5e7eb', b: '#8b5a33' },
    rows: [
      '................',
      '...kkkkkkkkkk...',
      '...kdddddddmk...',
      '...kdrdddddmk...',
      '...kdddddddmk...',
      '...kkkkkkkkkk...',
      '...kmmmmmmmmk...',
      '...kmmkkkkmmk...',
      '...kmmkkkkmmk...',
      '...kmmkbbkmmk...',
      '...kmmcbbcmmk...',
      '...kmmccccmmk...',
      '...kkkkkkkkkk...',
      '...kddddddddk...',
      '...kkkkkkkkkk...',
      '................',
    ],
  },
  board: {
    palette: { d: '#8b5a33', c: '#c9a06b', n: '#fef3c7', y: '#fde68a', p: '#f9a8d4', r: '#dc2626' },
    rows: [
      '................',
      '..dddddddddddd..',
      '..dccccccccccd..',
      '..dcnnncyyyccd..',
      '..dcnrnnyyyccd..',
      '..dcnnncyyyccd..',
      '..dccccccccccd..',
      '..dcppcnnnnccd..',
      '..dcppcnrnnccd..',
      '..dcppcnnnnccd..',
      '..dccccccccccd..',
      '..dddddddddddd..',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  iconClock: {
    palette: { k: '#374151', w: '#f9fafb', h: '#111827' },
    rows: [
      '................',
      '................',
      '.....kkkkkk.....',
      '....kwwwwwwk....',
      '...kwwwwhwwwk...',
      '..kwwwwwhwwwwk..',
      '..kwwwwwhwwwwk..',
      '..kwwwwwhhhwwk..',
      '..kwwwwwwwwwwk..',
      '..kwwwwwwwwwwk..',
      '...kwwwwwwwwk...',
      '....kwwwwwwk....',
      '.....kkkkkk.....',
      '................',
      '................',
      '................',
    ],
  },
  iconFlag: {
    palette: { a: '#f59e0b', k: '#78350f' },
    rows: [
      '................',
      '....k...........',
      '....kaaaaaaa....',
      '....kaaaaaaaa...',
      '....kaaaaaaa....',
      '....kaaaaaaa....',
      '....kaaaaa......',
      '....k...........',
      '....k...........',
      '....k...........',
      '....k...........',
      '....k...........',
      '...kkk..........',
      '................',
      '................',
      '................',
    ],
  },
  iconAlert: {
    palette: { r: '#dc2626', k: '#7f1d1d', w: '#ffffff' },
    rows: [
      '................',
      '................',
      '.....kkkkkk.....',
      '....krrrrrrk....',
      '...krrrwwrrrk...',
      '..krrrrwwrrrrk..',
      '..krrrrwwrrrrk..',
      '..krrrrwwrrrrk..',
      '..krrrrwwrrrrk..',
      '..krrrrrrrrrrk..',
      '...krrrwwrrrk...',
      '....krrrrrrk....',
      '.....kkkkkk.....',
      '................',
      '................',
      '................',
    ],
  },
  iconTick: {
    palette: { g: '#16a34a', k: '#14532d', w: '#ffffff' },
    rows: [
      '................',
      '................',
      '.....kkkkkk.....',
      '....kggggggk....',
      '...kggggggggk...',
      '..kgggggggwggk..',
      '..kggwgggwgggk..',
      '..kgggwgwggggk..',
      '..kggggwgggggk..',
      '..kggggggggggk..',
      '...kggggggggk...',
      '....kggggggk....',
      '.....kkkkkk.....',
      '................',
      '................',
      '................',
    ],
  },
};
