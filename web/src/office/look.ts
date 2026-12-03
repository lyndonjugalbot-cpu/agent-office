import { CHARACTERS, type CharacterLayers, type SpriteRef } from './sprites';

export interface Look { body: SpriteRef; hair: SpriteRef; clothes: SpriteRef; accessory: SpriteRef | null }

/** FNV-1a 32-bit of `agent:${agentId}`. */
export function hashId(agentId: number): number {
  let h = 0x811c9dc5;
  const s = `agent:${agentId}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** A stable character look per agent; the clothes are the layer colour nearest the agent's own colour. */
export function lookFor(agentId: number, color: string, layers: CharacterLayers = CHARACTERS): Look {
  const h = hashId(agentId);
  const body = layers.bodies[h % layers.bodies.length];
  const hair = layers.hair[(h >>> 8) % layers.hair.length];
  const a = (h >>> 16) % (layers.accessories.length + 1);
  const accessory = a === 0 ? null : layers.accessories[a - 1];
  const [r, g, b] = rgb(color);
  let best = layers.clothes[0];
  let bestD = Infinity;
  for (const c of layers.clothes) {
    const [cr, cg, cb] = rgb(c.color);
    const d = (cr - r) ** 2 + (cg - g) ** 2 + (cb - b) ** 2;
    if (d < bestD) { bestD = d; best = c; }
  }
  return { body, hair, clothes: best.ref, accessory };
}
