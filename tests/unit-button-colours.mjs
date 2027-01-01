// Every button says what it does (data-act), so styles/meaning.css can colour it; every page has a section colour; a
// figure below nought is red, a warning figure at nought green (1.53). node tests/unit-button-colours.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import { contrast } from '../src/themes.ts'; import { pageColour, figureLevel } from '../src/pagecolour.ts'; import { HUBS } from '../src/hubs.ts';
execFileSync(process.execPath, ['--no-warnings', new URL('../scripts/tag-buttons.mjs', import.meta.url).pathname, '--check'], { stdio: 'inherit' });
for (const to of HUBS.flatMap((h) => h[2])) assert.notEqual(pageColour(to), 'home', `${to} has no section colour (src/pagecolour.ts)`);
const css = fs.readFileSync(new URL('../src/styles/meaning.css', import.meta.url), 'utf8');
for (const [, , hex, on] of css.matchAll(/--(sec|act|fig|pay): (#[0-9a-f]{6});(?: --(?:act|fig|pay)-on: (#[0-9a-f]{3,6});)?/g)) {
  const words = !on || on === '#fff' ? '#ffffff' : on; assert.ok(contrast(words, hex) >= 4.5, `${words} on ${hex}: ${contrast(words, hex).toFixed(2)}`);
}
assert.equal(figureLevel('UGX -400', 'teal'), 'bad'); assert.equal(figureLevel(-3), 'bad'); assert.equal(figureLevel('UGX 0', 'red'), 'good');
assert.equal(figureLevel(0, 'teal'), undefined); assert.equal(figureLevel(10, 'red'), undefined); assert.equal(figureLevel('UGX 1,000', 'amber'), undefined);
console.log('PASS  buttons, pages and figures have their colours');
console.log('1 passed, 0 failed'); // tests/run-all.mjs counts this line
