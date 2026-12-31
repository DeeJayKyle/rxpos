/* global console, process */
// The times of the three openings of the large pharmacy on the emulator (tool/emulator.sh): the middle one of each, and
// whether it is within the owner's limits. Emulator figures, not a phone's.
//   node apps/android/tool/speed-check.mjs <folder with speed-1.json to speed-3.json>
import fs from 'node:fs';
import path from 'node:path';

const runs = [1, 2, 3].map((n) => JSON.parse(fs.readFileSync(path.join(process.argv[2], `speed-${n}.json`), 'utf8')));
const flat = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${at}${k} `) : [[at + k, v]]));
const tables = runs.map((r) => new Map(flat(r))), middle = (k) => tables.map((t) => t.get(k)).sort((a, b) => a - b)[1];
const LIMITS = { 'till after opening': 3000, search: 100, sale: 300, 'scroll medicines work p90': 16, 'scroll sales work p90': 16, 'scroll a delivery of 120 lines work p90': 16 };
let over = 0;
for (const k of tables[0].keys()) {
  const v = middle(k), most = LIMITS[k], bad = most !== undefined && !(v <= most);
  over += bad ? 1 : 0;
  console.log(`${most === undefined ? '    ' : bad ? 'OVER' : 'OK  '}  ${k}: ${v}${most === undefined ? '' : ` (at most ${most})`}`);
}
for (const k of Object.keys(LIMITS)) if (!tables[0].has(k)) { over++; console.log(`OVER  ${k}: not measured`); }
console.log(over ? `${over} over the limit` : 'Within every limit (on an emulator, not a phone)');
process.exit(over ? 1 : 0);
