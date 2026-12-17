// Light / Dark / Follow system picks a palette within what the owner allows (src/themes.ts → paletteFor).
import { THEMES, THEME_GROUPS, RETIRED, DEFAULT_THEMES, themeById, paletteFor, allowedThemes, themeVars, ACCENTS, withAccent, contrast } from '../src/themes.ts';
let pass = 0, fail = 0;
// how far apart two colours' hues are (degrees): blue and green of the same lightness are not near-duplicates
const hueOf = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (x * 60 + 360) % 360; };
const hueGap = (a, b) => { const d = Math.abs(hueOf(a) - hueOf(b)); return Math.min(d, 360 - d); };
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + x : ''}`); };

// 15 Dec 2026 (the owner's choice, RxPos Pro rebuilt in RxPOS): RxPos Pro is the default Light, Pro's deep navy the Dark
check('all themes allowed: light → RxPos Pro', paletteFor('light') === 'pro');
check('all themes allowed: dark → RxPOS Navy Teal', paletteFor('dark') === 'navy-teal');
check('without RxPos Pro: Clinic Light (Mint Teal)', paletteFor('light', THEMES.filter((t) => t.id !== 'pro')) === 'mint-teal');
check('without either: High contrast', paletteFor('light', THEMES.filter((t) => t.id !== 'pro' && t.id !== 'mint-teal')) === 'high-contrast');
// 1.16.0 (the owner's clean-up): light themes on a near-white page with a breath of their soft colour
check('Navy Teal: Pro\'s deep navy page, teal actions; Mint Teal: white cards on a near-white mint page', (() => { const o = themeVars(THEMES.find((t) => t.id === 'navy-teal')), d = themeVars(THEMES.find((t) => t.id === 'mint-teal')); return o['--bg'] === '#0f1d33' && o['--primary'] === '#14b8a6' && d['--bg'] === '#e4f1ef' && d['--surface'] === '#ffffff' && d['--primary'] === '#0d7f74'; })());
check('light pages are near white (1.16.0)', THEMES.filter((t) => t.base === 'light').every((t) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(themeVars(t)['--bg'].slice(i, i + 2), 16)); return Math.min(r, g, b) >= 0xd8; }));
const restricted = allowedThemes({ themes: ['high-contrast', 'tokyo-night'] }); // a retired id counts as its replacement (Dark)
check('restricted: light falls back to the first allowed light palette', paletteFor('light', restricted) === 'high-contrast');
check('restricted: dark → the only allowed dark palette (a retired id counts as its replacement)', paletteFor('dark', restricted) === 'navy-teal');
// an owner's light themes bring their dark twins, so Dark has one of them rather than falling back to a light one
check('only light themes allowed: Dark takes a dark twin', /-dark$/.test(paletteFor('dark', allowedThemes({ themes: ['high-contrast', 'brand'] }))));
// 1.42 (items 7, 8): Clinic in Light, Dark and High contrast; every other theme opens as the nearest of the three
// 12 Dec 2026 (the owner's request): the 30 themes of 1.28.0 back as options the owner turns on; Clinic is the default
check('an older retired theme opens as the theme it was merged into', themeById('forest-green').id === 'pharmacy-green' && themeById('amber-gold').id === 'pharmacy-amber' && themeById('dark-forest').id === 'pharmacy-night' && themeById('cobalt-amber').id === 'pharmacy-blue' && themeById('terminal').id === 'terminal');
check('Clinic first, then the colour families', THEME_GROUPS[0] === 'Clinic' && THEME_GROUPS.length === 8 && THEMES.every((t) => THEME_GROUPS.includes(t.group)));
check('the default: Light, Dark, High contrast and RxPos Pro, with 34 extra themes (30 + the four other Pro looks)', DEFAULT_THEMES.join() === 'mint-teal,navy-teal,high-contrast,pro' && THEMES.filter((t) => t.extra).length === 34 && THEMES.filter((t) => !t.extra).every((t) => t.group === 'Clinic'));
check('a pharmacy without an owner\'s choice has the default four (and their dark twins)', allowedThemes({}).filter((t) => !t.twinOf).map((t) => t.id).join() === 'mint-teal,navy-teal,high-contrast,pro');
check('a list saved before the themes came back keeps to the default three', allowedThemes({ themes: ['mint-teal', 'sage', 'pharmacy-blue'] }).filter((t) => !t.twinOf).map((t) => t.id).join() === 'mint-teal');
check('a list saved in the owner console now (themesV 2) brings its extra themes', allowedThemes({ themes: ['mint-teal', 'navy-teal', 'sage'], themesV: 2 }).filter((t) => !t.twinOf).map((t) => t.id).join() === 'mint-teal,navy-teal,sage');
check('the Dark family is all dark themes', THEMES.filter((t) => t.group === 'Dark').every((t) => t.base === 'dark'));
{ const near = []; for (const g of THEME_GROUPS) { const ts = THEMES.filter((t) => t.group === g); for (const a of ts) for (const b of ts) if (a.id < b.id && a.base === b.base && contrast(a.c.primary, b.c.primary) < 1.06 && contrast(a.c.bg, b.c.bg) < 1.06 && contrast(a.c.sidebar, b.c.sidebar) < 1.06 && hueGap(a.c.primary, b.c.primary) < 30) near.push(a.id + '~' + b.id); }
  check('no near-duplicates within a group', near.length === 0, near.join(', ')); }
{
  const { setBrandColor } = await import('../src/themes.ts');
  setBrandColor('#7c3aed'); // a saved brand colour from before 1.42 changes nothing and doesn't fail
  check('the Brand colour theme takes the pharmacy\'s colour and stays an extra', themeById('brand').c.primary === '#7c3aed' && themeById('brand').extra === true);
}
// the Pharmacy themes (19 Nov 2026): one glossy theme in every set, its figure cards, banner and menu readable (AA)
{
  const glossy = THEMES.filter((t) => t.glossy);
  // 1.47 (the owner's choice, the colour collection): every theme is three colours, main, secondary and accent; its four
  // figure cards are those three and the main colour again, the main colour first
  check('every theme is three colours, its four figure cards main, secondary, accent and main again', glossy.length === THEMES.length && THEMES.every((t) => t.trio?.length === 3 && new Set(t.trio).size === 3) && glossy.every((t) => t.glossy.kpi.length === 4 && new Set(t.glossy.kpi).size === 3 && t.glossy.kpi[3] === t.glossy.kpi[0]), THEMES.filter((t) => !(t.trio?.length === 3 && new Set(t.glossy.kpi).size === 3 && t.glossy.kpi[3] === t.glossy.kpi[0])).map((t) => t.id).join(', '));
  check('…the first card the main colour (lifted on a dark page), the second the secondary, the third the accent', THEMES.filter((t) => !t.proDark && t.base === 'light').every((t) => t.glossy.kpi[0] === t.trio[0] && t.glossy.kpi[1] === t.trio[1] && t.glossy.kpi[2] === t.trio[2]));
  check('…and the charts: the secondary for the days, the accent for the best one', THEMES.every((t) => { const v = themeVars(t); return v['--viz-1'] === t.c.series[0] && v['--viz-best'] === t.c.series[1]; }));
  const bad = [];
  for (const t of glossy) {
    const v = themeVars(t);
    for (let n = 1; n <= 4; n++) for (const bg of [v[`--kpi-${n}-a`], v[`--kpi-${n}-b`]]) {
      if (contrast(v[`--kpi-${n}-on`], bg) < 4.5) bad.push(`${t.id} card ${n} words`);
      if (contrast(v[`--kpi-${n}-sub`], bg) < 4.5) bad.push(`${t.id} card ${n} line`);
    }
    for (const bg of [v['--hero-a'], v['--hero-b']]) if (contrast(v['--hero-on'], bg) < 4.5) bad.push(`${t.id} banner`);
    if (contrast(t.c.sidebarText || '#ffffff', v['--side-top']) < 4.5) bad.push(`${t.id} menu top`);
    if (contrast(v['--chart-line'], v['--surface']) < 4.5) bad.push(`${t.id} chart line / badge words`);
  }
  check('every theme: the figure cards, the welcome banner, the menu and the chart\'s count line read at AA', bad.length === 0, bad.join(', '));
  check('High contrast: black words on a white page', (() => { const v = themeVars(themeById('high-contrast')); return v['--text'] === '#000000' && v['--bg'] === '#ffffff' && contrast(v['--text'], v['--bg']) >= 20; })());
}
check('every retired id resolves to a kept theme (saved preferences keep working)', Object.keys(RETIRED).every((o) => !THEMES.some((t) => t.id === o) && THEMES.some((t) => t.id === themeById(o).id)) && themeById('daylight-clinical').id === 'mint-teal' && themeById('midnight-pro').id === 'navy-teal' && themeById('oled').id === 'navy-teal');
check('every theme is flat (no page gradient)', THEMES.every((t) => themeVars(t)['--bg-grad'] === 'none'));

// 15 Dec 2026 (RxPos Pro's accent picker, the owner's choice): six accents over any look; none keeps the look's own
check('six accent presets; none keeps the look\'s own colours; one changes the accent only', ACCENTS.length === 6 && withAccent(THEMES[0], '') === THEMES[0] && withAccent(THEMES[0], 'violet').c.primary !== THEMES[0].c.primary && withAccent(THEMES[0], 'violet').c.bg === THEMES[0].c.bg);
let worst = Infinity, where = '';
for (const t of THEMES) { const v = themeVars(t); const [g1, g2] = v['--accent-grad'].match(/#[0-9a-f]{6}/gi);
  for (const [x, y] of [[v['--primary-text'], v['--surface']], [v['--on-accent'], g1], [v['--on-accent'], g2], [v['--muted'], v['--surface']]]) { const r = contrast(x, y); if (r < worst) { worst = r; where = t.id; } } }
check(`every theme keeps links, button text and muted text at AA (worst ${worst.toFixed(2)}, ${where})`, worst >= 4.5);

// two colours (the owner's choice, 17 Nov 2026): every colour a page shows is a shade of the strong colour or the menu
// colour (or white / near black); warnings and the table colours included, each readable on the page
const hue = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < 0.08) return null;
  const x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (x * 60 + 360) % 360; };
const near = (h, list) => hue(h) === null || list.some((x) => hue(x) !== null && Math.abs(((hue(h) - hue(x) + 540) % 360) - 180) <= 22);
const keys = ['--violet', '--info', '--blue', ...Array.from({ length: 8 }, (_, i) => `--hue-${i}`), '--viz-1', '--viz-2', '--m-in', '--m-purch', '--m-profit', '--pos-action'];
const off = [];
for (const t of THEMES) { const v = themeVars(t); for (const k of keys) if (!near(v[k], [t.c.primary, t.c.sidebar, ...(t.c.series || [])])) off.push(`${t.id} ${k} ${v[k]}`); }
check('every theme: table, chart and till colours are shades of its two colours (and its own chart series)', off.length === 0, off.slice(0, 6).join(', '));
// 1.14.0 (the owner's review, 19 Nov 2026): status keeps its meaning in every theme: OK is green, warnings amber, danger
// (expired, out of stock, errors, the till's stop) red; each reads on its own soft pill too
const inRange = (h, a, b) => hue(h) !== null && (a <= b ? hue(h) >= a && hue(h) <= b : hue(h) >= a || hue(h) <= b);
const wrong = [];
for (const t of THEMES) {
  const v = themeVars(t);
  for (const [k, a, b] of [['--ok', 130, 175], ['--warn', 22, 50], ['--danger', 335, 12], ['--m-exp', 335, 12], ['--pos-halt', 335, 12]]) if (!inRange(v[k], a, b)) wrong.push(`${t.id} ${k} ${v[k]}`);
  if (t.base !== 'dark') for (const k of ['ok', 'warn', 'danger']) if (contrast(v[`--${k}`], v[`--${k}-soft`]) < 4.5) wrong.push(`${t.id} --${k} on its pill ${contrast(v[`--${k}`], v[`--${k}-soft`]).toFixed(2)}`);
}
check('every theme: OK is green, warnings amber, danger red, each readable on its pill', wrong.length === 0, wrong.slice(0, 6).join(', '));
let low = [];
for (const t of THEMES) { const v = themeVars(t); for (const k of ['--ok', '--warn', '--danger']) for (const bg of [v['--surface'], v['--bg']]) if (contrast(v[k], bg) < 4.5) low.push(`${t.id} ${k} on ${bg} ${contrast(v[k], bg).toFixed(2)}`); }
check('every theme: warning text reads at AA on the page and on cards', low.length === 0, low.slice(0, 4).join(', '));
low = [];
for (const t of THEMES) { const v = themeVars(t); for (let i = 0; i < 8; i++) if (contrast('#ffffff', v[`--hue-${i}`]) < 4.5) low.push(`${t.id} hue-${i}`); }
check('every theme: white numbers read on every table colour (Add Stock badges)', low.length === 0, low.join(', '));
check('every theme: the open page\'s pill stands out from the menu (3:1) and its words read on it (4.5:1)', THEMES.every((t) => { const v = themeVars(t); return contrast(v['--pill'], t.c.sidebar) >= 3 && contrast(v['--pill-on'], v['--pill']) >= 4.5; }), THEMES.map((t) => { const v = themeVars(t); return `${t.id} ${contrast(v['--pill'], t.c.sidebar).toFixed(1)}/${contrast(v['--pill-on'], v['--pill']).toFixed(1)}`; }).join(' '));
check('every menu reads (its text on the menu colour ≥ 4.5:1)', THEMES.every((t) => contrast(t.c.sidebarText || '#aab6ca', t.c.sidebar) >= 4.5));
// 1.17.0 (the owner's choice): every light theme has a dark twin of its own colours; Dark goes to it, Light comes back
{
  const { THEME_TWINS, twinFor } = await import('../src/themes.ts');
  check('a dark twin for every light theme, each dark, in its theme\'s set and not in the list', THEME_TWINS.length === THEMES.filter((t) => t.base === 'light').length && THEME_TWINS.every((t) => t.base === 'dark' && THEMES.find((x) => x.id === t.twinOf)?.group === t.group && !THEMES.includes(t)));
  check('Dark keeps the theme (Light → its dark twin), Light comes back; a dark theme has no twin', twinFor('mint-teal', 'dark') === 'mint-teal-dark' && twinFor('mint-teal-dark', 'light') === 'mint-teal' && twinFor('navy-teal', 'light') === '');
  check('a twin keeps its theme\'s brand colour', themeVars(themeById('brand-dark'))['--primary'] === themeVars(themeById('brand'))['--primary']);
  const bad = [];
  for (const t of THEME_TWINS) {
    const v = themeVars(t);
    if (contrast(v['--text'], v['--bg']) < 7) bad.push(`${t.id} text`);
    if (contrast(v['--on-accent'], v['--primary-solid']) < 4.5) bad.push(`${t.id} button`);
    for (let n = 1; n <= 4; n++) if (contrast(v[`--kpi-${n}-on`], v[`--kpi-${n}-a`]) < 4.5) bad.push(`${t.id} card ${n}`);
  }
  check('every twin reads at AA: words, buttons and figure cards', bad.length === 0, bad.slice(0, 6).join(', '));
}
// 1.17.0 gradients: every preset's words read at AA on both ends of its gradient (the menu and the banner)
{
  const { GRADIENT_PRESETS, presetColours } = await import('../src/gradients.ts');
  const bad = GRADIENT_PRESETS.filter(([id]) => { const c = presetColours(id); return contrast(c.on, c.a) < 4.5 || contrast(c.on, c.b) < 4.5; }).map(([id]) => id);
  check('the six gradient presets, each readable at AA on both ends', GRADIENT_PRESETS.length === 6 && bad.length === 0, bad.join(', '));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
