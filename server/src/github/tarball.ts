import { gzipSync } from 'node:zlib';
import { Header, Pax } from 'tar';

export interface TarEntry { path: string; type?: 'File' | 'SymbolicLink' | 'Link' | 'Directory'; data?: string | Buffer; linkpath?: string }

const BLOCK = 512;
const padded = (b: Buffer): Buffer => Buffer.concat([b, Buffer.alloc((BLOCK - (b.length % BLOCK)) % BLOCK)]);

/**
 * A gzipped archive written entry by entry, with one folder around everything as GitHub's have. It writes what it is
 * told, so a test can hold what GitHub would never send: a path that climbs out, or a link to somewhere else.
 */
export function tarball(entries: TarEntry[], root = 'shop-abc'): Buffer {
  const parts: Buffer[] = [];
  for (const e of entries) {
    const data = Buffer.from(e.data ?? '');
    const path = `${root}/${e.path}`;
    const about = { path, mode: 0o644, size: data.length, type: e.type ?? 'File', ...(e.linkpath === undefined ? {} : { linkpath: e.linkpath }) } as const;
    const header = new Header(about);
    const block = Buffer.alloc(BLOCK);
    // A name that is too long for the plain header goes into an extra one before it.
    if (header.encode(block)) parts.push(new Pax({ path }).encode());
    parts.push(block, padded(data));
  }
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(2 * BLOCK)]));
}
