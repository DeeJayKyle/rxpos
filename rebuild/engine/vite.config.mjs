// The rebuild app: the live React app (../src, every screen, rule and the sync, unchanged) built with the engine
// underneath. The only difference is src/storage.js, swapped for engine/storage.js (SQLite in a data worker).
//   cd rebuild && npx vite build --config engine/vite.config.mjs   → rebuild/dist-app
import { defineConfig, mergeConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const liveStorage = path.join(root, 'src/storage.js');
const shim = path.join(here, 'storage.js');

const swap = () => ({
  name: 'rxpos-engine-swap',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (source === 'live-storage') return liveStorage;
    if (!importer || importer === shim) return null;
    const r = await this.resolve(source, importer, { ...options, skipSelf: true });
    return r && r.id === liveStorage ? shim : null;
  },
});

const live = (await import(path.join(root, 'vite.config.js'))).default;
const liveCfg = typeof live === 'function' ? live({ command: 'build', mode: 'production' }) : live;
// the live config's release-files step writes the live app's update files: not for the rebuild
const plugins = (liveCfg.plugins ?? []).flat().filter((p) => p && p.name !== 'rxpos-release-files');

export default mergeConfig({ ...liveCfg, plugins }, defineConfig({
  root,
  plugins: [swap()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: { outDir: path.join(here, '../dist-app'), emptyOutDir: true },
  server: { port: 5182, strictPort: true },
}));
