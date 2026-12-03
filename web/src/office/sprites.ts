// Sprite index for the 2D pixel office. Kenney "Roguelike Indoors" and "Roguelike Characters"
// (CC0 1.0, kenney.nl) are sprite sheets of 16x16 tiles with a 1px gap between tiles.
// The office pieces the packs lack (desk, monitor, chair, ...) are drawn here as 16x16 pixel grids.

export type SheetId = 'indoors' | 'characters';

// indoors: 458x305 = 27 x 18 tiles (27*17-1, 18*17-1).
// characters: 918x203 = 54 x 12 tiles; each tile is followed by a 1px gap, including the last column,
// so the width is 54*17 rather than 54*17-1.
export const SHEETS: Record<SheetId, { url: string; width: number; height: number; tile: 16; spacing: number }> = {
  indoors: {
    url: '/assets/kenney/roguelike-indoors/roguelikeIndoor_transparent.png',
    width: 458, height: 305, tile: 16, spacing: 1,
  },
  characters: {
    url: '/assets/kenney/roguelike-characters/roguelikeChar_transparent.png',
    width: 918, height: 203, tile: 16, spacing: 1,
  },
};

export interface SpriteRef { sheet: SheetId; col: number; row: number }

export function sheetRect(ref: SpriteRef): { sx: number; sy: number; w: 16; h: 16 } {
  const step = 16 + SHEETS[ref.sheet].spacing;
  return { sx: ref.col * step, sy: ref.row * step, w: 16, h: 16 };
}

const ind = (col: number, row: number): SpriteRef => ({ sheet: 'indoors', col, row });
const chr = (col: number, row: number): SpriteRef => ({ sheet: 'characters', col, row });

export type IndoorName = 'plant'
  | 'sofaL' | 'sofaR' | 'counterL' | 'counterM' | 'counterR' | 'bookshelf';

// The transparent indoors sheet has no plain wall, floor, window or door tiles, so those are CUSTOM grids.
export const INDOOR: Record<IndoorName, SpriteRef> = {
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
  // human skin tones: light, tan, brown (the pack's green body, row 3, is left out)
  bodies: [chr(0, 0), chr(0, 1), chr(0, 2)],
  // short and long cuts in brown, orange, blond and black, plus two buns
  hair: [
    chr(19, 0), chr(20, 0), chr(23, 0), chr(24, 0), chr(19, 4),
    chr(20, 4), chr(23, 4), chr(24, 4), chr(20, 2), chr(24, 6),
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
  // headbands in orange, teal, lilac and green (no helmets, horns or pointed hats: this is an office)
  accessories: [chr(28, 2), chr(28, 3), chr(28, 4), chr(28, 5)],
};

export interface PixelGrid { palette: Record<string, string>; rows: string[] } // 16 rows x 16 chars, '.' = transparent

export type CustomName = 'deskL' | 'deskR' | 'monitorOff' | 'monitorOn' | 'monitorGlow' | 'chair' | 'waterCooler'
  | 'coffeeMachine' | 'board' | 'floor' | 'floorLobby'
  | 'wallFace' | 'wallTop' | 'window' | 'door' | 'iconClock' | 'iconFlag' | 'iconAlert' | 'iconTick';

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
  floor: {
    palette: { w: '#d2a778', s: '#b98b5e' },
    rows: [
      'ssssssssssssssss',
      'wwwwwswwwwwwwwww',
      'wwwwwswwwwwwwwww',
      'wwwwwswwwwwwwwww',
      'wwwwwswwwwwwwwww',
      'wwwwwswwwwwwwwww',
      'wwwwwswwwwwwwwww',
      'wwwwwswwwwwwwwww',
      'ssssssssssssssss',
      'wwwwwwwwwwwwwsww',
      'wwwwwwwwwwwwwsww',
      'wwwwwwwwwwwwwsww',
      'wwwwwwwwwwwwwsww',
      'wwwwwwwwwwwwwsww',
      'wwwwwwwwwwwwwsww',
      'wwwwwwwwwwwwwsww',
    ],
  },
  floorLobby: {
    palette: { d: '#8e939c', l: '#b4b8bf', m: '#aaaeb6' },
    rows: [
      'dddddddddddddddd',
      'dlllllllmmmmmmmm',
      'dlllllllmmmmmmmm',
      'dlllllllmmmmmmmm',
      'dlllllllmmmmmmmm',
      'dlllllllmmmmmmmm',
      'dlllllllmmmmmmmm',
      'dlllllllmmmmmmmm',
      'dmmmmmmmllllllll',
      'dmmmmmmmllllllll',
      'dmmmmmmmllllllll',
      'dmmmmmmmllllllll',
      'dmmmmmmmllllllll',
      'dmmmmmmmllllllll',
      'dmmmmmmmllllllll',
      'dmmmmmmmllllllll',
    ],
  },
  wallFace: {
    palette: { t: '#d6a77a', l: '#b98b5e', m: '#8f673f', d: '#a07548', v: '#8f673f', k: '#6b4a2c' },
    rows: [
      'tttttttttttttttt',
      'llllllllllllllll',
      'mmmmmmmmmmmmmmmm',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'vdddddddvddddddd',
      'kkkkkkkkkkkkkkkk',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  wallTop: {
    palette: { e: '#4a321e', n: '#6b4a2c' },
    rows: [
      'eeeeeeeeeeeeeeee',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'ennnnnnnnnnnnnne',
      'eeeeeeeeeeeeeeee',
    ],
  },
  window: {
    palette: {
      t: '#d6a77a', l: '#b98b5e', m: '#8f673f', d: '#a07548', v: '#8f673f', k: '#6b4a2c',
      f: '#e6c9a0', g: '#9ed8f5', h: '#ffffff',
    },
    rows: [
      'tttttttttttttttt',
      'llllllllllllllll',
      'mmffffffffffffmm',
      'vdfggggffggggfdd',
      'vdfghhgffghggfdd',
      'vdfghggffghggfdd',
      'vdfggggffggggfdd',
      'vdffffffffffffdd',
      'vdffffffffffffdd',
      'vdfggggffggggfdd',
      'vdfghggffggggfdd',
      'vdfggggffggggfdd',
      'vdfggggffggggfdd',
      'vdffffffffffffdd',
      'kkkkkkkkkkkkkkkk',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  door: {
    palette: { f: '#6b4a2c', o: '#3f2b1a', w: '#b98b5e', u: '#a07548', h: '#fde68a', l: '#d6a77a' },
    rows: [
      '................',
      '..ffffffffffff..',
      '..fwwwwwwwwwwf..',
      '..fwuuuuuuuuwf..',
      '..fwuuuuuuuuwf..',
      '..fwuuuuuuuuwf..',
      '..fwuuuuuuuuwf..',
      '..fwuuuuuuuuwf..',
      '..fwwwwwwwhwwf..',
      '..fwuuuuuuuuwf..',
      '..fwuuuuuuuuwf..',
      '..fwuuuuuuuuwf..',
      '..fwuuuuuuuuwf..',
      '..fwwwwwwwwwwf..',
      '..llllllllllll..',
      '..llllllllllll..',
    ],
  },
};
