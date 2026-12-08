/** Test helpers that read a binary glTF (.glb) file's JSON chunk. */
import { readFileSync } from 'node:fs';

export interface GltfJson {
  accessors?: { min?: number[]; max?: number[] }[];
  meshes?: { primitives: { attributes: Record<string, number>; material?: number }[] }[];
  materials?: { name?: string }[];
  nodes?: { name?: string; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[] }[];
}

/** Parses the JSON chunk, which a .glb always holds first, after the 12-byte header and the 8-byte chunk header. */
export function readGlb(path: string): GltfJson {
  const b = readFileSync(path);
  if (b.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${path} is not a .glb`);
  if (b.toString('ascii', 16, 20) !== 'JSON') throw new Error(`${path} has no JSON chunk first`);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.toString('utf8', 20, 20 + len)) as GltfJson;
}

/** The union of the POSITION accessors' min and max: the model's bounds when its nodes carry no transforms. */
export function boundsOf(json: GltfJson): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const mesh of json.meshes ?? []) {
    for (const p of mesh.primitives) {
      const a = json.accessors?.[p.attributes.POSITION];
      if (!a?.min || !a.max) continue;
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], a.min[i]);
        max[i] = Math.max(max[i], a.max[i]);
      }
    }
  }
  return { min, max };
}

export function materialNames(json: GltfJson): string[] {
  return (json.materials ?? []).map((m) => m.name ?? '');
}
