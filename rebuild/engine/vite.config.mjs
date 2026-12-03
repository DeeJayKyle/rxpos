// The rebuild app: the live React app (../src, every screen, rule and the sync, unchanged) built with the engine
// underneath. The only differences: src/storage.ts and src/snapshot.worker.ts, swapped for engine/storage.js (SQLite in a
// data worker) and engine/snapshot.worker.js (the daily copy, made by that worker).
//   cd rebuild && npx vite build --config engine/vite.config.mjs   → rebuild/dist-app
import { defineConfig, mergeConfig } from 'vite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const liveStorage = path.join(root, 'src/storage.ts');
const shim = path.join(here, 'storage.js');
// the two live files the engine stands in for: where the pharmacy is kept, and the worker that copies it each day
const swaps = new Map([[liveStorage, shim], [path.join(root, 'src/snapshot.worker.ts'), path.join(here, 'snapshot.worker.js')]]);

const swap = () => ({
  name: 'rxpos-engine-swap',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (source === 'live-storage') return liveStorage;
    if (!importer || importer === shim) return null;
    const r = await this.resolve(source, importer, { ...options, skipSelf: true });
    return (r && swaps.get(r.id)) ?? null;
  },
});

const live = (await import(pathToFileURL(path.join(root, 'vite.config.js')).href)).default;
const liveCfg = typeof live === 'function' ? live({ command: 'build', mode: 'production' }) : live;
// the live config's release-files step writes the live app's update files: not for the rebuild
const plugins = (liveCfg.plugins ?? []).flat().filter((p) => p && p.name !== 'rxpos-release-files');

// The live release step (vite.config.js releaseFiles: version.json, the update archive, the hub's copy of the cloud
// code), writing into this build's own folder: the preview carries the same build number, label and version.json as
// the live build, so every screen that shows them is the same. Its update checks are answered from this version.json
// (engine/stage-shell.mjs, engine/storage.js), so it is always current and never downloads the live app.
const { buildInfo, writeReleaseFiles } = await import(pathToFileURL(path.join(root, 'scripts/release-files.mjs')).href);
const { buildHub } = await import(pathToFileURL(path.join(root, 'scripts/build-hub.mjs')).href);
const outDir = path.join(here, '../dist-app');
let builtTo = outDir; // the --outDir given on the command line wins (tests/run-all.mjs builds into dist)
const releaseFiles = () => ({
  name: 'rxpos-engine-release-files',
  apply: 'build',
  async closeBundle() {
    const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const m = writeReleaseFiles(builtTo, buildInfo(root), version);
    console.log(`RxPOS (engine) ${m.label} · build ${m.build} · ${m.files.length} files`);
    await buildHub();
  },
  configResolved(c) { builtTo = path.resolve(c.root, c.build.outDir); },
});

export default mergeConfig({ ...liveCfg, plugins }, defineConfig({
  root,
  plugins: [swap(), releaseFiles()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: { outDir, emptyOutDir: true },
  server: { port: 5182, strictPort: true },
}));
