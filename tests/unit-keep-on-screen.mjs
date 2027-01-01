// A box that opens under a button stays on the screen (src/keeponscreen.ts).
import assert from 'node:assert/strict';
import { shiftInto } from '../src/keeponscreen.ts';
assert.equal(shiftInto(20, 300, 360), 0); console.log('PASS  a box that fits stays where it is');
assert.equal(shiftInto(140, 331, 479), 0); assert.equal(shiftInto(140, 331, 390), -89); console.log('PASS  one that runs off the right moves left, just enough');
assert.equal(shiftInto(100, 400, 360), -92); console.log('PASS  one wider than the screen starts at its left edge');
assert.equal(shiftInto(-30, 200, 360), 38); console.log('PASS  one that runs off the left moves right');
console.log('\n4 passed, 0 failed');
