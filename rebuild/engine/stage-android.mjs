// The rebuild's Android app, for CI's throw-away checkout only: the LIVE capacitor.config.json with only its identity
// changed (app id io.github.rxpos.next so it installs beside RxPOS, its name, and the engine build as its web folder).
// The live Android steps (build.yml) then run unchanged on it.   node rebuild/engine/stage-android.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const file = path.join(root, 'capacitor.config.json');
const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
if (cfg.appId !== 'io.github.rxpos' || cfg.webDir !== 'dist') throw new Error('capacitor.config.json is not the live one: ' + JSON.stringify({ appId: cfg.appId, webDir: cfg.webDir }));
fs.writeFileSync(file, JSON.stringify({ ...cfg, appId: 'io.github.rxpos.next', appName: 'RxPOS Next (preview)', webDir: 'rebuild/dist-app' }, null, 2));
console.log('capacitor.config.json staged for the rebuild preview (io.github.rxpos.next, rebuild/dist-app)');
