import { TILE } from './tiles';

export interface PixelGrid { palette: Record<string, string>; rows: string[] } // 16 rows x 16 chars, '.' = transparent

export type IconName = 'iconClock' | 'iconFlag' | 'iconAlert' | 'iconTick';

// Icon colours are fixed status colours.
export const ICONS: Record<IconName, PixelGrid> = {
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

const grids = new WeakMap<PixelGrid, HTMLCanvasElement>();

/** A 16x16 canvas of the grid; cached per grid (ICONS entries are module constants), and `toDataURL()` serves the DOM icons. */
export function gridCanvas(g: PixelGrid): HTMLCanvasElement {
  const hit = grids.get(g);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = TILE;
  c.height = TILE;
  const ctx = c.getContext('2d')!;
  g.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const colour = g.palette[row[x]];
      if (!colour) continue;
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, 1, 1);
    }
  });
  grids.set(g, c);
  return c;
}
