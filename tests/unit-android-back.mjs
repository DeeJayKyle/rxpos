// Unit test: what Android's own Back does in the app (src/mobilenav.tsx, 1.42 review item 8), and the small-phone rules
// for history (src/sync.ts, item 29) and page motion.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + x : ''}`); };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({ entryPoints: [path.join(root, 'src/mobilenav.tsx')], bundle: true, format: 'esm', platform: 'node', write: false, jsx: 'automatic', external: ['react', 'react-router-dom', 'lucide-react', '@capacitor/core'], logLevel: 'error' });
fs.mkdirSync(path.join(root, 'tests/.output'), { recursive: true }); // inside the repo, so react resolves
const file = path.join(root, 'tests/.output', 'unit-android-back-nav.mjs');
fs.writeFileSync(file, out.outputFiles[0].text);
const { androidBackAction } = await import(pathToFileURL(file).href);

check('an open dialog or menu closes first', androidBackAction({ dialogOpen: true, canGoBack: true }) === 'close');
check('then Back goes one page back', androidBackAction({ dialogOpen: false, canGoBack: true }) === 'back');
check('on the first page RxPOS goes to the background', androidBackAction({ dialogOpen: false, canGoBack: false }) === 'leave');

const main = fs.readFileSync(path.join(root, 'android/app/src/main/java/io/github/rxpos/MainActivity.java'), 'utf8');
check('the Android app sends Back to the page instead of closing', /OnBackPressedCallback/.test(main) && /triggerWindowJSEvent\("rxposback"\)/.test(main));
const nav = fs.readFileSync(path.join(root, 'src/mobilenav.tsx'), 'utf8');
check('the edge swipe is off in the Android app (it clashed with Android\'s gesture)', /if \(isAndroid\) return undefined;\n\s*let s: any = null; \/\/ the gesture/.test(nav));
const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
check('the Android project keeps its settings: no backups, camera, notifications, rotation', /allowBackup="false"/.test(manifest) && /permission.CAMERA"/.test(manifest) && /POST_NOTIFICATIONS/.test(manifest) && /screenOrientation="fullUser"/.test(manifest));
const vars = fs.readFileSync(path.join(root, 'android/variables.gradle'), 'utf8');
check('the Android app targets Android 16 (API 36), as Google Play requires', /targetSdkVersion = 36/.test(vars) && /compileSdkVersion = 36/.test(vars));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
