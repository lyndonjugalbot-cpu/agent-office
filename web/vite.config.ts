import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { dracoPlugin } from './draco.ts';

// The dev server is pinned to 7421: the API server only trusts that origin in dev mode (strictPort, so it never drifts).
const API = 'http://127.0.0.1:7420';

export default defineConfig({
  plugins: [react(), tailwindcss(), dracoPlugin()],
  server: {
    port: 7421,
    strictPort: true,
    proxy: {
      '/api': API,
      '/ws': { target: API, ws: true },
    },
  },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
