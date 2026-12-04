import type { AgentStatus } from '../panels/status';
import { snapCam, type Cam, type View } from './camera2d';
import type { OfficeMap } from './layout';
import type { Look } from './look2d';
import { CUSTOM, INDOOR, SHEETS, sheetRect, type CustomName, type PixelGrid, type SheetId, type SpriteRef } from './sprites';
import { TILE } from './tiles';
import type { Walker } from './wander';
import type { AgentVisual } from './visual';

export type Sheets = Record<SheetId, HTMLImageElement>;

const BACKGROUND = '#0f1115';
const FLOOR_DIM = '#1e2230';
const LOBBY_PLAIN = '#2a2f3d';
const WALL_PLAIN = '#3a3f52';

/** Both sheets, or null when either image fails to load. */
export async function loadSheets(): Promise<Sheets | null> {
  const load = (url: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${url}`));
    img.src = url;
  });
  try {
    const [indoors, characters] = await Promise.all([load(SHEETS.indoors.url), load(SHEETS.characters.url)]);
    return { indoors, characters };
  } catch {
    return null;
  }
}

const grids = new WeakMap<PixelGrid, HTMLCanvasElement>();

/** A 16x16 canvas of the grid; cached per grid (CUSTOM entries are module constants), and `toDataURL()` serves the DOM icons. */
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

/** `hex` mixed `t` (0..1) of the way toward `toward`; both are #rrggbb. */
export function mixHex(hex: string, toward: string, t: number): string {
  const n = (h: string, shift: number): number => (parseInt(h.slice(1), 16) >> shift) & 255;
  const ch = (shift: number): string => Math.round(n(hex, shift) * (1 - t) + n(toward, shift) * t).toString(16).padStart(2, '0');
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

/** The monitor drawn on an agent's desk. */
export function monitorFor(status: AgentStatus): CustomName {
  if (status === 'working') return 'monitorGlow';
  return status === 'queued' || status === 'waiting_for_you' ? 'monitorOn' : 'monitorOff';
}

const sprite = (ctx: CanvasRenderingContext2D, sheets: Sheets, ref: SpriteRef, x: number, y: number): void => {
  const r = sheetRect(ref);
  ctx.drawImage(sheets[ref.sheet], r.sx, r.sy, r.w, r.h, x, y, TILE, TILE);
};
const grid = (ctx: CanvasRenderingContext2D, name: CustomName, x: number, y: number): void => {
  ctx.drawImage(gridCanvas(CUSTOM[name]), x, y);
};

/** The parts of the office that never move, drawn once per map: `map.width*16` by `map.height*16` pixels. */
export function drawStatic(map: OfficeMap, sheets: Sheets | null): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = map.width * TILE;
  canvas.height = map.height * TILE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const art = sheets !== null;
  const roomAt = (x: number, y: number) => map.rooms.find((r) =>
    x >= r.inner.x && x < r.inner.x + r.inner.w && y >= r.inner.y && y < r.inner.y + r.inner.h);

  const floorAt = (x: number, y: number): void => {
    const room = roomAt(x, y);
    const px = x * TILE, py = y * TILE;
    if (art) {
      grid(ctx, room ? 'floor' : 'floorLobby', px, py);
      if (room) {
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = room.color;
        ctx.fillRect(px, py, TILE, TILE);
        ctx.globalAlpha = 1;
      }
    } else {
      ctx.fillStyle = room ? mixHex(room.color, FLOOR_DIM, 0.7) : LOBBY_PLAIN;
      ctx.fillRect(px, py, TILE, TILE);
    }
  };

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const kind = map.tiles[y * map.width + x];
      const px = x * TILE, py = y * TILE;
      if (kind === 'void') continue;
      if (kind === 'wall' || kind === 'backWall' || kind === 'door') {
        if (!art) {
          ctx.fillStyle = kind === 'door' ? '#8b5a33' : WALL_PLAIN;
          ctx.fillRect(px, py, TILE, TILE);
        } else if (kind === 'wall') grid(ctx, 'wallTop', px, py);
        else if (kind === 'backWall') {
          // The back wall is two tiles deep: a top row and the face below it.
          const room = roomAt(x, y);
          grid(ctx, room && y === room.inner.y ? 'wallTop' : 'wallFace', px, py);
        } else { grid(ctx, 'wallFace', px, py); grid(ctx, 'door', px, py); }
      } else floorAt(x, y);
    }
  }
  if (art) {
    // Windows replace the wall face and already include it.
    for (const r of map.rooms) for (const w of r.windows) grid(ctx, 'window', w.x * TILE, w.y * TILE);
  }

  for (const r of map.rooms) {
    for (const d of r.desks) {
      const { x, y } = d.desk;
      if (art) {
        grid(ctx, 'deskL', x * TILE, y * TILE);
        grid(ctx, 'deskR', (x + 1) * TILE, y * TILE);
        grid(ctx, 'chair', d.chair.x * TILE, d.chair.y * TILE);
      } else {
        ctx.fillStyle = '#8b5a33';
        ctx.fillRect(x * TILE, y * TILE + 4, 2 * TILE, 8);
        ctx.fillStyle = '#4b5563';
        ctx.fillRect(d.chair.x * TILE + 3, d.chair.y * TILE + 3, 10, 10);
      }
    }
  }

  const { hiringDesk: hd, projectBoard: pb } = map;
  if (art) {
    [INDOOR.counterL, INDOOR.counterM, INDOOR.counterR].forEach((ref, i) => sprite(ctx, sheets, ref, (hd.x + i) * TILE, hd.y * TILE));
    [INDOOR.bookshelf, null, INDOOR.bookshelf].forEach((ref, i) => {
      if (ref) sprite(ctx, sheets, ref, (pb.x + i) * TILE, pb.y * TILE);
      else grid(ctx, 'board', (pb.x + i) * TILE, pb.y * TILE);
    });
    grid(ctx, 'coffeeMachine', map.coffee.x * TILE, map.coffee.y * TILE);
    grid(ctx, 'waterCooler', map.water.x * TILE, map.water.y * TILE);
    map.sofas.forEach((s) => {
      sprite(ctx, sheets, INDOOR.sofaL, s.x * TILE, s.y * TILE);
      sprite(ctx, sheets, INDOOR.sofaR, (s.x + 1) * TILE, s.y * TILE);
    });
    map.plants.forEach((p) => sprite(ctx, sheets, INDOOR.plant, p.x * TILE, p.y * TILE));
  } else {
    ctx.fillStyle = '#6b7280';
    for (const r of [hd, pb, ...map.sofas]) ctx.fillRect(r.x * TILE, r.y * TILE + 2, r.w * TILE, TILE - 4);
    for (const p of [map.coffee, map.water, ...map.plants]) ctx.fillRect(p.x * TILE + 3, p.y * TILE + 3, 10, 10);
  }
  return canvas;
}

export interface FrameArgs {
  map: OfficeMap;
  staticLayer: HTMLCanvasElement;
  cam: Cam;
  view: View;
  dpr: number;
  walkers: readonly Walker[];
  looks: ReadonlyMap<number, Look>;
  visuals: ReadonlyMap<number, AgentVisual>;
  /** Agent colours, for the plain rectangles drawn when there is no art. */
  colors: ReadonlyMap<number, string>;
  /** Milliseconds; drives the typing bob. */
  now: number;
  sheets: Sheets | null;
  /** The owner prefers reduced motion: no typing or walking bob. */
  reducedMotion: boolean;
}

export function drawFrame(ctx: CanvasRenderingContext2D, a: FrameArgs): void {
  const { cam, view, dpr, sheets } = a;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.imageSmoothingEnabled = false;
  const snap = snapCam(cam, dpr);
  const k = snap.zoom * dpr;
  ctx.setTransform(k, 0, 0, k, Math.round(view.width * dpr / 2 - snap.cx * k), Math.round(view.height * dpr / 2 - snap.cy * k));
  ctx.drawImage(a.staticLayer, 0, 0);

  if (sheets) {
    for (const r of a.map.rooms) {
      for (const d of r.desks) {
        const name = monitorFor(a.visuals.get(d.agentId)?.status ?? 'idle');
        grid(ctx, name, d.desk.x * TILE + TILE / 2, d.desk.y * TILE - 4);
      }
    }
  }

  const typing = Math.floor(a.now / 250) % 2 === 1;
  for (const w of a.walkers) {
    const status = a.visuals.get(w.agentId)?.status;
    const bob = (w.mode === 'seated' && status === 'working' && typing) || (w.mode === 'walking' && w.frame === 1);
    const raise = bob && !a.reducedMotion ? 1 : 0;
    const x = Math.round(w.x * TILE);
    const y = Math.round(w.y * TILE) - 4 - raise;
    const look = a.looks.get(w.agentId);
    if (!sheets || !look) {
      ctx.fillStyle = a.colors.get(w.agentId) ?? '#94a3b8';
      ctx.fillRect(x + 3, y + 1, 10, 14);
      continue;
    }
    ctx.save();
    if (w.facing === 'left') { ctx.translate(x + TILE, y); ctx.scale(-1, 1); } else ctx.translate(x, y);
    for (const ref of [look.body, look.clothes, look.hair, look.accessory]) if (ref) sprite(ctx, sheets, ref, 0, 0);
    ctx.restore();
  }
}
