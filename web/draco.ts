/** A Vite plugin that serves three's own Draco glTF decoder at /draco/ (dev) and copies it into the build (dist/draco/). */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const FOLDER = fileURLToPath(new URL('./node_modules/three/examples/jsm/libs/draco/gltf/', import.meta.url));

/** The decoder's files: name and absolute path. */
export function dracoFiles(): { name: string; path: string }[] {
  return readdirSync(FOLDER).filter((n) => /^draco_.*\.(js|wasm)$/.test(n)).map((name) => ({ name, path: join(FOLDER, name) }));
}

const type = (name: string) => (name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');

export function dracoPlugin(): Plugin {
  return {
    name: 'agent-office-draco',
    configureServer(server) {
      server.middlewares.use('/draco/', (req, res, next) => {
        const file = dracoFiles().find((f) => `/${f.name}` === req.url?.split('?')[0]);
        if (!file) return next();
        res.setHeader('Content-Type', type(file.name));
        res.end(readFileSync(file.path));
      });
    },
    generateBundle() {
      for (const f of dracoFiles()) this.emitFile({ type: 'asset', fileName: `draco/${f.name}`, source: readFileSync(f.path) });
    },
  };
}
