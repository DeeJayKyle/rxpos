// Stage the rebuild's Windows app: the LIVE Electron shell (../electron: window, tray, badges, printer and cash
// drawer, Windows key protection, menus, CSP) unchanged except its identity, around the engine build (dist-app).
//   node engine/stage-shell.mjs  → rebuild/app-shell/ (then electron-builder there)
// Identity changes, each checked to apply exactly once (the build stops if the live file changed under it):
//   - its own data folder, so it can never open or move the pharmacy of an RxPOS installed on the same PC
//   - its own Windows app id, so it installs beside RxPOS
//   - no updates from rxposug.com: the live updates would replace the preview with the live app
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.resolve(here, '../app-shell');
const PATCHES = {
  'main.cjs': [
    ["app.setPath('userData', path.join(app.getPath('appData'), 'PharmaPOS'));", "app.setPath('userData', path.join(app.getPath('appData'), 'RxPOS-Next-preview')); // rebuild preview: its own data folder"],
    ["app.setAppUserModelId('io.github.rxpos');", "app.setAppUserModelId('io.github.rxpos.next');"],
  ],
  'updater.cjs': [
    ["const CLOUD = process.env.RXPOS_UPDATE_URL || 'https://rxposug.com';", "const CLOUD = process.env.RXPOS_UPDATE_URL || 'http://127.0.0.1:9'; // rebuild preview: never the live updates"],
  ],
};

export function stage() {
  if (!fs.existsSync(path.join(here, '../dist-app/index.html'))) throw new Error('Build the app first: npx vite build --config engine/vite.config.mjs');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'electron'), { recursive: true });
  for (const f of fs.readdirSync(path.join(root, 'electron'))) {
    let text = fs.readFileSync(path.join(root, 'electron', f), 'utf8');
    for (const [from, to] of PATCHES[f] ?? []) {
      const n = text.split(from).length - 1;
      if (n !== 1) throw new Error(`electron/${f}: expected the line once, found it ${n} times: ${from}`);
      text = text.replace(from, to);
    }
    fs.writeFileSync(path.join(out, 'electron', f), text);
  }
  fs.cpSync(path.join(here, '../dist-app'), path.join(out, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(out, 'build'), { recursive: true });
  for (const f of fs.readdirSync(path.join(root, 'build'))) if (/^icon\./.test(f)) fs.copyFileSync(path.join(root, 'build', f), path.join(out, 'build', f));
  const live = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const electron = JSON.parse(fs.readFileSync(path.join(here, '../package.json'), 'utf8')).devDependencies.electron;
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({
    name: 'rxpos-next', version: live.version, private: true, main: 'electron/main.cjs',
    description: 'RxPOS rebuild preview: the live app with the new storage engine. Not released.',
    devDependencies: { electron },
    build: {
      appId: 'io.github.rxpos.next', productName: 'RxPOS Next (preview)', directories: { output: 'release' },
      files: ['dist/**', 'electron/**', 'build/icon.*', 'package.json'], asar: true,
      win: { target: ['portable'], icon: 'build/icon.png', artifactName: 'RxPOS-Next-preview-${version}.exe' }, publish: null,
    },
  }, null, 2));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log('staged', stage());
