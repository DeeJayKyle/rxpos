// The public RxPOS website: the home page of rxposug.com (owner's brief, 3 Dec 2026).
// Built on its own (npm run build here) into ../dist/site/, next to the POS app's files, and served at rxposug.com/
// by functions/_middleware.js. It is a static page: it holds no pharmacy data and calls no RxPOS API.
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://rxposug.com',
  base: '/site',
  outDir: '../dist/site',
  trailingSlash: 'ignore',
  build: { format: 'directory', inlineStylesheets: 'always' },
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
});
