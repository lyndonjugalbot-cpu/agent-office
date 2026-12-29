// Draws the tray icons into build/tray. Run it by hand after changing the drawing: `node scripts/tray-icons.mjs`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'build', 'tray');
const BLACK = [0, 0, 0];
const VIOLET = [0x8b, 0x5c, 0xf6];
const RED = [0xf8, 0x71, 0x71];

// The drawing, in units of a 16 by 16 grid.
const inRect = (x, y, [left, top, width, height]) => x >= left && x < left + width && y >= top && y < top + height;
const HOLES = [[5, 3, 2, 2], [9, 3, 2, 2], [5, 6.5, 2, 2], [9, 6.5, 2, 2], [7, 11, 2, 4]]; // four windows and a door
const DOT = { x: 12.5, y: 3.5, r: 3, gap: 1.2 };

/** The colour at a point, or null where the icon is clear. */
function colourAt(x, y, { body, dot }) {
  if (dot) {
    const away = Math.hypot(x - DOT.x, y - DOT.y);
    if (away <= DOT.r) return dot;
    if (away <= DOT.r + DOT.gap) return null;
  }
  return inRect(x, y, [3, 1, 10, 14]) && !HOLES.some((h) => inRect(x, y, h)) ? body : null;
}

const SAMPLES = 8;
function pixels(size, look) {
  const rows = [];
  for (let py = 0; py < size; py++) {
    const row = [0]; // PNG filter: none
    for (let px = 0; px < size; px++) {
      const hits = [];
      for (let i = 0; i < SAMPLES * SAMPLES; i++) {
        const x = ((px + ((i % SAMPLES) + 0.5) / SAMPLES) * 16) / size;
        const y = ((py + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES) * 16) / size;
        const c = colourAt(x, y, look);
        if (c) hits.push(c);
      }
      const mean = (k) => (hits.length ? Math.round(hits.reduce((sum, c) => sum + c[k], 0) / hits.length) : 0);
      row.push(mean(0), mean(1), mean(2), Math.round((255 * hits.length) / SAMPLES ** 2));
    }
    rows.push(Buffer.from(row));
  }
  return Buffer.concat(rows);
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(size, look) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8 bits a channel, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(pixels(size, look), { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
const save = (name, size, look) => writeFileSync(join(OUT, name), png(size, look));
// macOS colours a "Template" image itself, to suit the menu bar.
for (const [scale, suffix] of [[1, ''], [2, '@2x']]) {
  save(`trayTemplate${suffix}.png`, 16 * scale, { body: BLACK });
  save(`trayAttentionTemplate${suffix}.png`, 16 * scale, { body: BLACK, dot: BLACK });
}
save('tray.png', 32, { body: VIOLET });
save('tray-attention.png', 32, { body: VIOLET, dot: RED });
