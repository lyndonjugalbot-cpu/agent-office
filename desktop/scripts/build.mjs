import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const MIGRATIONS_SRC = join(ROOT, '..', 'server', 'migrations');

mkdirSync(DIST, { recursive: true });

await build({
  entryPoints: [join(ROOT, 'src', 'main.ts')],
  outfile: join(DIST, 'main.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: [
    'electron',
    'better-sqlite3',
    '@anthropic-ai/claude-agent-sdk',
    '@openai/codex-sdk',
    'fastify',
    '@fastify/static',
    '@fastify/websocket',
    'gray-matter',
    'shell-quote',
    'diff',
    'zod',
    'ws',
  ],
});

await build({
  entryPoints: [join(ROOT, 'src', 'preload.ts')],
  outfile: join(DIST, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
});

cpSync(MIGRATIONS_SRC, join(DIST, 'migrations'), { recursive: true });
cpSync(join(ROOT, 'build', 'tray'), join(DIST, 'tray'), { recursive: true });
mkdirSync(join(ROOT, 'resources', 'roster'), { recursive: true });
console.log('Built desktop/dist/main.mjs, preload.cjs, and copied SQL migrations and tray icons.');
