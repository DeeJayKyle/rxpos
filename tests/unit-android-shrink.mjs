// 1.47 smaller Android app: code shrinking (R8) is on for release builds, and every plugin the app's bridge reaches by
// name is kept whole and checked in the built APK. A plugin added later without a keep rule fails here, before a build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + x : ''}`); };

const gradle = read('android/app/build.gradle'), rules = read('android/app/proguard-rules.pro'), ci = read('.github/workflows/build.yml');
const release = gradle.slice(gradle.indexOf('release {'), gradle.indexOf('}', gradle.indexOf('release {')));
check('release builds leave out unused code (minifyEnabled true)', /minifyEnabled true/.test(release));
check('resources are not shrunk (notification icons are looked up by name)', !/shrinkResources true/.test(gradle));
check('names are not obfuscated (crash reports stay readable, reflection keeps working)', /^-dontobfuscate/m.test(rules));

// every plugin project in the Android build, and the Java/Kotlin packages its code is in
const settings = read('android/capacitor.settings.gradle');
const dirs = [...settings.matchAll(/projectDir = new File\('\.\.\/([^']+)'\)/g)].map((m) => path.join(root, m[1]));
const pkgs = new Set();
const walk = (d) => { if (!fs.existsSync(d)) return; for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(java|kt)$/.test(f.name)) { const m = fs.readFileSync(p, 'utf8').match(/^package\s+([\w.]+)/m); if (m) pkgs.add(m[1]); } } };
for (const d of dirs) walk(path.join(d, 'src', 'main'));
walk(path.join(root, 'android/app/src/main'));
check('the plugins\' code was found', pkgs.size >= 8, [...pkgs].join(', '));
const keeps = [...rules.matchAll(/^-keep class ([\w.]+)\.\*\* \{ \*; \}/gm)].map((m) => m[1]);
const unkept = [...pkgs].filter((p) => !keeps.some((k) => p === k || p.startsWith(k + '.')));
check('every plugin package is kept whole', unkept.length === 0, unkept.join(', '));
// the build's check of the APK names each plugin (com.capacitorjs.plugins.x, the updater, the app and its printer)
const plugins = [...pkgs].filter((p) => /^com\.capacitorjs\.plugins\.\w+$|^ee\.forgr\.capacitor_updater$|^io\.github\.rxpos\.printer$/.test(p));
const missing = plugins.filter((p) => !ci.includes('L' + p.replace(/\./g, '/') + '/'));
check('the release build checks each plugin is still in the APK', plugins.length >= 7 && missing.length === 0, missing.join(', '));
check('…and the bridge and the app\'s own plugin', ci.includes('Lcom/getcapacitor/Bridge\\;') && ci.includes('Lio/github/rxpos/RxPOSNative\\;'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
