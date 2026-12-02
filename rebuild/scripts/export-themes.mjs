// Copies the live app's colour themes (src/themes.js: every theme and its dark twin, resolved to the exact CSS
// variables the live app applies) into the rebuild, so staff keep the look they know. Read-only on the live app.
//   node scripts/export-themes.mjs
import { writeFileSync } from 'node:fs';
import { THEMES, THEME_TWINS, THEME_GROUPS, themeVars } from '../../src/themes.js';

const out = {
  source: 'src/themes.js',
  groups: THEME_GROUPS,
  themes: [...THEMES, ...THEME_TWINS].map((t) => ({ id: t.id, name: t.name, group: t.group || 'Dark', base: t.base, twinOf: t.twinOf || null, vars: themeVars(t) })),
};
writeFileSync(new URL('../src/ui/themes.generated.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`${out.themes.length} themes written`);
