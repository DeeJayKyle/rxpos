import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The rebuild's build. base './' so the same files load in Electron (file://) and Capacitor. The data worker is an ES
// module; sqlite-wasm loads its own .wasm next to it, so it is kept out of the dependency pre-bundling.
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: { outDir: 'dist', sourcemap: true, target: 'es2022' },
  server: { port: 5180, strictPort: true },
  preview: { port: 5181, strictPort: true },
});
