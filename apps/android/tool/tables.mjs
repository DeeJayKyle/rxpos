// Today's record types, read from src/store.tsx (a .tsx file Node can't load).
/* global URL */
import fs from 'node:fs';

const code = fs.readFileSync(new URL('../../../src/store.tsx', import.meta.url), 'utf8');
const list = /export const TABLES = \[([\s\S]*?)\n\];/.exec(code)[1].replace(/\/\/.*$/gm, '');
export const TABLES = [...list.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
