// Screen heights allow for the text size (scripts/zoom-units.mjs).   node tests/unit-zoom-units.mjs
import { zoomUnits } from '../scripts/zoom-units.mjs';
let pass = 0, fail = 0;
const is = (n, a, b) => { const ok = a === b; if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : `  ${a}`}`); };
is('a height', zoomUnits('.a{max-height:92vh}'), '.a{max-height:calc(92vh/var(--z,1))}');
is('inside a sum', zoomUnits('.a{height:calc(100dvh - 8px)}'), '.a{height:calc(calc(100dvh/var(--z,1)) - 8px)}');
is('a width with a fraction', zoomUnits('.a{width:min(.5vw, 3px)}'), '.a{width:min(calc(.5vw/var(--z,1)), 3px)}');
is('a media condition is left alone', zoomUnits('@media (min-height: 50vh){.a{top:1vh}}'), '@media (min-height: 50vh){.a{top:calc(1vh/var(--z,1))}}');
is('names, zero and comments are left alone', zoomUnits('.w-50vh{top:0vh}/* 100vh */'), '.w-50vh{top:0vh}/* 100vh */');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
