/** Test helpers that read a binary glTF (.glb) file's JSON chunk, a PNG's size and a folder's size. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface GltfJson {
  extensionsRequired?: string[];
  accessors?: { min?: number[]; max?: number[]; count?: number }[];
  meshes?: {
    primitives: {
      attributes: Record<string, number>; indices?: number; material?: number;
      extensions?: { KHR_draco_mesh_compression?: { attributes: Record<string, number> } };
    }[];
  }[];
  materials?: { name?: string; alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND'; alphaCutoff?: number; doubleSided?: boolean;
    pbrMetallicRoughness?: { baseColorFactor?: number[] } }[];
  nodes?: { name?: string; mesh?: number; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[] }[];
  images?: { mimeType?: string }[];
}

/** Parses the JSON chunk, which a .glb always holds first, after the 12-byte header and the 8-byte chunk header. */
export function readGlb(path: string): GltfJson {
  const b = readFileSync(path);
  if (b.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${path} is not a .glb`);
  if (b.toString('ascii', 16, 20) !== 'JSON') throw new Error(`${path} has no JSON chunk first`);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.toString('utf8', 20, 20 + len)) as GltfJson;
}

type Bounds = { min: [number, number, number]; max: [number, number, number] };

function boundsOfMeshes(json: GltfJson, meshes: NonNullable<GltfJson['meshes']>): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes) {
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

/** The union of the POSITION accessors' min and max: the model's bounds when its nodes carry no transforms. */
export function boundsOf(json: GltfJson): Bounds {
  return boundsOfMeshes(json, json.meshes ?? []);
}

/** The same bounds for the mesh of the node with this name (the node's own transform is not applied). */
export function meshBoundsByNode(json: GltfJson, nodeName: string): Bounds {
  const node = json.nodes?.find((n) => n.name === nodeName);
  if (node?.mesh === undefined) throw new Error(`no node named ${nodeName} with a mesh`);
  return boundsOfMeshes(json, [json.meshes![node.mesh]]);
}

/** Triangles in one mesh, or in every mesh: the index accessors' counts over 3 (Draco keeps the counts in the JSON). */
export function triangles(json: GltfJson, mesh?: number): number {
  const meshes = mesh === undefined ? (json.meshes ?? []) : [json.meshes![mesh]];
  let indices = 0;
  for (const m of meshes) for (const p of m.primitives) indices += p.indices === undefined ? 0 : (json.accessors?.[p.indices]?.count ?? 0);
  return indices / 3;
}

/** The attribute names inside KHR_draco_mesh_compression, across every primitive (sorted, no repeats). */
export function dracoAttributes(json: GltfJson): string[] {
  const names = new Set<string>();
  for (const m of json.meshes ?? []) {
    for (const p of m.primitives) for (const n of Object.keys(p.extensions?.KHR_draco_mesh_compression?.attributes ?? {})) names.add(n);
  }
  return [...names].sort();
}

export function materialNames(json: GltfJson): string[] {
  return (json.materials ?? []).map((m) => m.name ?? '');
}

/** A PNG's width and height: the IHDR chunk, which a PNG always holds first, has them at bytes 16-23. */
export function pngSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  if (b.toString('ascii', 12, 16) !== 'IHDR') throw new Error(`${path} is not a PNG`);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

/** The total size in bytes of every file in a folder and its subfolders. */
export function folderBytes(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce((sum, e) => {
    const p = join(dir, e.name);
    return sum + (e.isDirectory() ? folderBytes(p) : statSync(p).size);
  }, 0);
}
