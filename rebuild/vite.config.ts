import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The rebuild's preview build. base './' so the same files load in Electron (file://) and Capacitor.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: true, target: 'es2022' },
  server: { port: 5180, strictPort: true },
});
