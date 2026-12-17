import { LOGO_SVG } from './logomark.ts';
// Colour themes. Each theme is a light or dark base plus its own palette, applied as CSS variables. Since 17 Nov 2026
// (the owner's references and review), 15 two-colour themes in five sets: colour 1 is strong (the menu, buttons, the active tab, headings),
// colour 2 is soft (the page, cards, table headings and row stripes); text is near black or white. Warnings, tables and
// pills use shades of the same two colours (themeVars), with their words and icons, so every page keeps to two colours.
// Older themes map to the closest new one (RETIRED). The owner chooses which themes each pharmacy may use.

const T = (id: any, name: any, base: any, c: any, inspired = '', group = '', glossy = null) => ({ id, name, base, c, inspired, group, ...(glossy ? { glossy } : {}) });
/** The groups of the theme menu, in order */
// 1.17.0 (the owner's choice): look-alike themes merged and the sets regrouped; every dark theme in Dark (each light
// theme has its own dark twin too)
// 1.22.1 (the owner's request, 26 Nov 2026): some themes back, clustered by how alike they look (light or dark page,
// contrast, how many colours) so look-alikes sit together; near-duplicates in a group stay retired
// 1.28.0 (the owner's request, 28 Nov 2026): the colour families back, as they were in 1.17.0 (Blues, Greens & Teals,
// Purples, Warm, Neutral & Lime, Dark, Multi-colour); the themes added since sit in the family of their colour
// 1.42 (review item 7): one group, Clinic, in Light, Dark and High contrast
// 12 Dec 2026 (the owner's request): Clinic is the default; the colour families are back as options the owner turns on
// for a pharmacy in the owner console (allowedThemes)
export const THEME_GROUPS = ['Clinic', 'Blues', 'Greens & Teals', 'Purples', 'Warm', 'Neutral & Lime', 'Dark', 'Multi-colour'];

const hexToRgb = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgba = (h: string, a: number) => `rgba(${hexToRgb(h).join(', ')}, ${a})`;
const mix = (h: any, w: string, t: number) => { const a = hexToRgb(h), b = hexToRgb(w); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lum = (h: any) => { const [r, g, b] = hexToRgb(h).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

// ---- contrast: every theme is made readable (WCAG AA, 4.5:1 for text) when it is applied ----
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const INK = '#0b1220';
/** Move a colour towards black or white until it reads on every background given */
function readable(fg: string, bgs: any[], toward: string, min = 4.5) {
  let c = fg;
  for (let i = 0; i < 30 && Math.min(...bgs.map((b: any) => contrast(c, b))) < min; i++) c = mix(c, toward, 0.06);
  return c;
}
/** A colour moved towards black or white until [on] reads on it (4.5:1): for backgrounds behind words (gradients.js) */
export const readableOn = (bg: string, on: string) => readable(bg, [on], on === '#ffffff' ? '#000000' : '#ffffff');
/** A menu colour that takes dark text (orange, sage) rather than white: the one that reads better */
export const lightMenu = (side: any) => lum(side) > 0.22;

/** A two-colour theme: [c1] strong (buttons, active, headings), [c2] the soft page tint, [side] the menu (c1 by default) */
/** [c3] a second accent (the second chart series), [series] chart colours (the Multi-colour set), [pill] the open page's
 *  colour on the menu, [card] / [ink] / [soft] / [line] the palette's own card, text, soft tint and border (19 Nov 2026) */
const duo = (id: string, name: string, group: string | undefined, opts: any) => {
  let { c1, c2, side = c1, sideText, base = 'light', inspired = '', glossy = null, c3, series, pill, card, ink, soft, line, page, side2, quiet } = opts;
  const dark = base === 'dark';
  const lightSide = lightMenu(side);
  // a coloured menu with white text: deepened just enough for AA
  if (!lightSide) side = readable(side, ['#ffffff'], '#000000');
  const text = ink || (dark ? mix(c2, '#ffffff', 0.9) : mix(c1, '#000000', 0.84));
  // every theme takes the glossy dashboard (the owner's reference, 19 Nov 2026): bright figure cards in four colours
  glossy = glossy || neonCards(c1);
  return { ...T(id, name, base, {
    c1, c2,
    // 1.16.0 (the owner's clean-up, fewer colours): light themes sit on a near-white page with only a breath of colour 2;
    // the colour is kept for the menu, headings, the main button, status and the figure cards
    bg: page || (dark ? c2 : mix(c2, '#ffffff', 0.6)),
    // dark cards a clearer step above the page, with a hairline (2026-11-18)
    surface: card || (dark ? mix(c2, '#ffffff', 0.08) : '#ffffff'),
    surface2: soft || (dark ? mix(card || mix(c2, '#ffffff', 0.08), '#ffffff', 0.06) : mix(c2, '#ffffff', 0.5)),
    border: line || (dark ? 'rgba(255, 255, 255, 0.14)' : rgba(mix(c1, '#000000', 0.4), 0.12)),
    borderStrong: dark ? 'rgba(255, 255, 255, 0.20)' : rgba(mix(c1, '#000000', 0.4), 0.24),
    text,
    muted: quiet || (dark ? mix(text, c2, 0.38) : mix(text, '#ffffff', 0.4)),
    primary: c1,
    primary2: mix(c1, '#000000', 0.14),
    sidebar: side,
    sidebar2: side2 || mix(side, '#000000', lightSide ? 0.06 : 0.14),
    sidebarText: sideText || (lightSide ? mix(side, '#000000', 0.78) : lum(side) > 0.03 ? '#ffffff' : undefined),
    // stronger colour (the owner's review, 17 Nov 2026): deeper table row and heading tints
    // table stripes kept light (the owner's review, 17 Nov 2026): a soft wash of the row colour, the headings stronger
    // 1.16.0: quieter tables: a faint row stripe, a light heading tint
    rowTint: 3, headTint: 10,
    flat: true,
    ...(series || c3 ? { series: series || [c1, c3] } : {}), ...(pill ? { pill } : {}),
  }, inspired, group, glossy), args: opts, ...(opts.trio ? { trio: opts.trio } : {}) };
};

/** 1.47 (the owner's choice, from the colour collection): every theme is three colours. [main] the menu, the main button
 *  and the first figure card; [sec] the open page on the menu, the charts' bars and the second card; [acc] highlights,
 *  the best day and the third card (the fourth card is the main colour again). Text and pages stay neutral. Light
 *  themes lead with the main colour (or the secondary, lead: 'sec'); dark themes with the secondary. */
const trio = (id: string, name: string, group: string, [main, sec, acc]: string[], o: any = {}) => {
  const dark = o.base === 'dark';
  // (a near-black secondary would vanish on a dark page: the accent leads there)
  const lead = dark ? (lum(sec) < 0.05 ? acc : sec) : o.lead === 'sec' ? sec : main;
  // a dark theme's first card: the main colour lifted towards the secondary, so it shows on the dark page
  const first = dark ? mix(main, sec, 0.3) : main;
  const { lead: _l, ...rest } = o;
  return duo(id, name, group, {
    // a dark page: the main colour deepened (a light main, such as lime, much further, so words read at AAA)
    c1: lead, c2: dark ? mix(main, '#000000', lum(main) > 0.2 ? 0.88 : 0.55) : mix(sec, '#ffffff', 0.86), side: main, c3: acc, series: [sec, acc],
    // the open page on the menu: the secondary, made to stand out from the menu (3:1)
    pill: readable(sec, [o.side || main], lightMenu(o.side || main) ? '#000000' : '#ffffff', 3),
    glossy: { kpi: [first, sec, acc, first], vivid: true }, strong: true, ...rest, trio: [main, sec, acc],
  });
};

// The Pharmacy themes (the owner's references, 19 Nov 2026): one per set, a glossy dashboard look (styles/glossy.css):
// a gradient menu, a welcome banner, and the four figure cards each in its own colour (sales in the theme's colour first)
const hueOf = (h: string) => { const [r, g, b] = hexToRgb(h).map((x) => x / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.08) return null; const x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (x * 60 + 360) % 360; };
const hueGap = (a: number | null, b: number | null) => (a === null || b === null ? 180 : Math.abs(((a - b + 540) % 360) - 180));
// the neon reference's card colours: indigo, teal, magenta, pink, then amber and green
const NEON = ['#4f46e5', '#0fa5b5', '#a21caf', '#ec4899', '#f59e0b', '#16a34a', '#2563eb'];
/** A theme's four figure cards: its own colour first, then the three neon colours furthest from it and each other */
function neonCards(c1: any) {
  const out = [c1];
  for (const n of NEON) if (out.length < 4 && out.every((x) => hueGap(hueOf(x), hueOf(n)) >= 35)) out.push(n);
  for (const n of NEON) if (out.length < 4 && !out.includes(n)) out.push(n);
  return { kpi: out, vivid: true };
}

// 1.22.0 (the owner's clean-up, 26 Nov 2026): Light, Dark, High contrast and the pharmacy's Brand colour (Settings →
// Receipts & stock); 1.22.1 brought back 13 more, one per look in each group. Every other theme opens as the closest
// kept one (RETIRED), so a saved choice keeps working.
const BRAND_DEFAULT = '#16a34a';
// 1.47: three colours too: the pharmacy's colour deepened for the menu, the colour itself, and amber (or sky blue for an
// amber-ish brand) to set it off
const brandTheme = (c1: string) => trio('brand', 'Brand colour', 'Multi-colour', [mix(c1, '#000000', 0.6), c1, hueGap(hueOf(c1), hueOf('#f59e0b')) < 45 ? '#0ea5e9' : '#f59e0b'], { lead: 'sec', c2: mix(c1, '#ffffff', 0.88), inspired: 'The pharmacy\'s own colour (Settings → Receipts & stock)' });

// The colour collection (RxPos Pro): [id, name, core colours (strong, accent, gold), light tones, dark tones]; tones are
// page, card, soft card, border, text, muted, menu, menu 2, menu text.
const PRO_LOOKS: any[] = [
  ['pro', 'RxPos Pro', ['#142544', '#14b8a6', '#e8b86d'], ['#f6f8fc', '#ffffff', '#f1f5fa', '#dde5ef', '#142033', '#526177', '#142544', '#1c3153', '#d7e2f2'], ['#0f1d33', '#142544', '#192d4a', '#293b57', '#f1f5fa', '#aab7c9', '#0a1629', '#10203a', '#cad6e7']],
  ['cobalt-horizon', 'Cobalt Horizon', ['#1d3e8a', '#55b6da', '#f4a36b'], ['#f4f7fc', '#ffffff', '#eef3fa', '#dce5f1', '#142033', '#526177', '#1d3e8a', '#284d9e', '#e2eafa'], ['#102855', '#17366f', '#20417f', '#304f88', '#f2f6fc', '#b5c5e0', '#0b1f47', '#142d60', '#d9e5fa']],
  ['botanical-atelier', 'Botanical Atelier', ['#164e46', '#a2c9af', '#d58c62'], ['#f4f8f5', '#ffffff', '#edf4ef', '#dce9df', '#14251f', '#52665c', '#164e46', '#20635a', '#dcefe7'], ['#0c302b', '#103d37', '#174b43', '#285b52', '#f0f7f2', '#b7cfc2', '#082822', '#0e3831', '#d5e9de']],
  ['violet-current', 'Violet Current', ['#382462', '#a69bf0', '#68ddbb'], ['#f7f5fc', '#ffffff', '#f0edfa', '#e3ddf0', '#211a32', '#5b536e', '#382462', '#49347b', '#eae3ff'], ['#20133a', '#2a1a4d', '#382462', '#49356d', '#f5f2fc', '#c2b9d7', '#190f30', '#251741', '#e4ddf5']],
  ['bordeaux-studio', 'Bordeaux Studio', ['#60283f', '#e8a8b4', '#9dc8d7'], ['#faf5f7', '#ffffff', '#f4edf0', '#ebdde3', '#2c1b23', '#66535b', '#60283f', '#713b53', '#f5e3e8'], ['#351422', '#4b1d30', '#60283f', '#713a52', '#faf1f4', '#d0b5c0', '#2a101c', '#3d1728', '#eedbe3']],
];
const proOpts = (f: any, dark: boolean) => {
  const [id, name, [c1, acc, gold], lt, dk] = f, t = dark ? dk : lt;
  const [page, card, soft, line, ink, quiet, side, side2, sideText] = t;
  // light: the strong colour leads (buttons, switches), the accent marks the open page; dark: the accent leads
  const lead = dark ? readable(acc, [card, page], '#ffffff', 3) : c1;
  return duo(dark ? id + '-dark' : id, dark ? name + ' (dark)' : name, 'Clinic', {
    c1: lead, c2: dark ? page : mix(page, c1, 0.08), page, card, soft, line, ink, quiet, side, side2, sideText,
    pill: readable(acc, [side], '#ffffff', 3), c3: gold, base: dark ? 'dark' : 'light', strong: true,
    // 1.47 (the owner's choice): the figure cards in the look's own three colours only (main, secondary, accent, main)
    glossy: { kpi: [c1 === lead ? c1 : mix(c1, '#ffffff', 0.25), readable(acc, ['#ffffff'], '#000000', 3), gold, c1 === lead ? c1 : mix(c1, '#ffffff', 0.25)], vivid: true },
    series: [acc, gold], trio: [c1, acc, gold],
    inspired: dark ? 'The dark tones of ' + name : name === 'RxPos Pro' ? 'Deep navy, teal and gold on a cool blue-grey page: the RxPos Pro look' : 'From the RxPos Pro colour collection',
  });
};
const proLight = (f: any) => ({ ...proOpts(f, false), proDark: proOpts(f, true) });
export const THEMES: any[] = [
  // 1.42 (review item 7, the owner's choice): Clinic in light, dark and high contrast: what every pharmacy has.
  // 12 Dec 2026 (the owner's choice): Light is the look of the RxPOS website's dashboard and till (website/src/components/
  // HeroDevices.tsx): a deep teal menu, teal on a pale mint page, white cards.
  trio('mint-teal', 'Light', 'Clinic', ['#0b2a2c', '#0d7f74', '#f2a65a'], { lead: 'sec', c2: '#bbdcd7', inspired: 'A deep teal menu, teal and warm amber on a pale mint page: the RxPOS look' }),
  // 15 Dec 2026 (the owner's choice): Dark in RxPos Pro's deep navy: cards a step lighter, teal for actions; 1.47 gold the third colour
  trio('navy-teal', 'Dark', 'Clinic', ['#142544', '#14b8a6', '#e8b86d'], { c2: '#0f1d33', page: '#0f1d33', card: '#142544', soft: '#192d4a', line: '#293b57', ink: '#f1f5fa', quiet: '#aab7c9', side: '#0a1629', side2: '#10203a', sideText: '#cad6e7', base: 'dark', inspired: 'Deep navy, teal and gold, easy on the eyes at night' }),
  trio('high-contrast', 'High contrast', 'Clinic', ['#000000', '#0036a8', '#b45309'], { c2: '#ffffff', ink: '#000000', line: '#3a3a3a', inspired: 'Black, strong blue and deep amber on white with strong borders: easiest to read in bright light' }),
  // 15 Dec 2026 (the owner's choice): the five looks of the colour collection, from RxPos Pro. RxPos Pro (Midnight Luxe)
  // is in Clinic for every pharmacy; the other four are options. Each has its own dark tones (proDark), not a made-up twin.
  ...PRO_LOOKS.map((f, i) => (i === 0 ? proLight(f) : { ...proLight(f), extra: true })),
  // 12 Dec 2026 (the owner's request): the 30 themes retired in 1.42 are back as options (extra), shown to a pharmacy's
  // staff only when the owner allows them in the owner console. 1.47 (the owner's choice): each is three colours, main,
  // secondary and accent, as the colour collection (trio)
  // light pages
  { ...trio('pharmacy-blue', 'Pharmacy Blue', 'Blues', ['#0b2a5c', '#2563eb', '#f59e0b'], { inspired: 'Deep blue, bright blue and amber' }), extra: true },
  { ...trio('pharmacy-green', 'Pharmacy Green', 'Greens & Teals', ['#0b3d24', '#16a34a', '#f59e0b'], { inspired: 'Deep green, green and amber' }), extra: true },
  { ...trio('royal-purple', 'Royal Purple', 'Purples', ['#1e1433', '#6d4ae8', '#f5b841'], { inspired: 'Deep purple, violet and gold' }), extra: true },
  { ...trio('sandstone-terracotta', 'Sandstone & Terracotta', 'Warm', ['#44403c', '#ea580c', '#0d9488'], { c2: '#f5f3ef', ink: '#292524', inspired: 'Espresso, terracotta and teal on a sandstone page' }), extra: true },
  // dark pages
  { ...trio('midnight-blue', 'Midnight Blue', 'Dark', ['#0a1a33', '#60a5fa', '#fbbf24'], { c2: '#0b1324', base: 'dark', inspired: 'Night blue, bright blue and amber' }), extra: true },
  { ...trio('pharmacy-night', 'Pharmacy Night', 'Dark', ['#0a2a1a', '#22c55e', '#fbbf24'], { c2: '#06130d', base: 'dark', inspired: 'Deep green, green and amber at night' }), extra: true },
  { ...trio('twilight-violet', 'Twilight Violet', 'Dark', ['#2e1f5e', '#8b5cf6', '#ec4899'], { c2: '#13111c', card: '#1e1b2e', base: 'dark', inspired: 'Twilight indigo, soft violet and pink' }), extra: true },
  { ...trio('graphite-amber', 'Graphite Amber', 'Dark', ['#24242c', '#fbbf24', '#38bdf8'], { c2: '#16161b', base: 'dark', inspired: 'Graphite, amber and sky blue' }), extra: true },
  // high contrast: black, white and two loud colours
  { ...trio('mono-scarlet', 'Monochrome & Scarlet', 'Neutral & Lime', ['#18181b', '#71717a', '#ef4444'], { c2: '#fafafa', inspired: 'Black, grey and scarlet' }), extra: true },
  { ...trio('graphite-lime', 'Graphite & Lime', 'Dark', ['#14161c', '#b6ff2e', '#a78bfa'], { c2: '#1a1d24', card: '#23262f', ink: '#f8fafc', base: 'dark', inspired: 'Graphite, high-visibility lime and lilac' }), extra: true },
  // the pharmacy's own colour, and the many-colour sets as three
  { ...brandTheme(BRAND_DEFAULT), extra: true },
  { ...trio('cool-crisp', 'Cool & Crisp', 'Multi-colour', ['#0f172a', '#3b82f6', '#14b8a6'], { c2: '#f8fafc', inspired: 'Slate, blue and teal on a light shell' }), extra: true },
  { ...trio('royal-iris-butter', 'Royal Iris & Butter', 'Purples', ['#3a0ca3', '#9d8cff', '#e0c400'], { c2: '#ffffff', ink: '#111827', line: '#e5e7eb', inspired: 'Royal iris, lilac and butter yellow' }), extra: true },
  { ...trio('vibrant-neon', 'Vibrant Neon', 'Multi-colour', ['#0b1222', '#22d3ee', '#f472b6'], { c2: '#0f172a', base: 'dark', inspired: 'Dark shell, cyan and pink' }), extra: true },
  // 1.28.0 (the owner's request, 28 Nov 2026): the look-alikes retired in 1.22.1 back in their families, as in 1.17.0
  { ...trio('electric-blue', 'Electric Blue', 'Blues', ['#2a1f9e', '#0a4dff', '#ff7a59'], { inspired: 'Deep indigo, electric blue and coral' }), extra: true },
  { ...trio('sky-blue', 'Sky Blue', 'Blues', ['#0c4a6e', '#38bdf8', '#fbbf24'], { inspired: 'Deep navy, sky blue and sun yellow' }), extra: true },
  { ...trio('ocean-cyan', 'Ocean Cyan', 'Blues', ['#0b2530', '#06b6d4', '#f472b6'], { inspired: 'Deep ocean, cyan and coral pink' }), extra: true },
  { ...trio('steel-blue', 'Steel Blue', 'Blues', ['#334155', '#4f7cac', '#d4a373'], { inspired: 'Slate, steel blue and sand: calm for long shifts' }), extra: true },
  { ...trio('navy-sky', 'Midnight Navy & Sky', 'Blues', ['#103766', '#38bdf8', '#f97316'], { inspired: 'Midnight navy, sky blue and orange' }), extra: true },
  { ...trio('emerald-mint', 'Emerald Mint', 'Greens & Teals', ['#0b221a', '#10b981', '#a78bfa'], { inspired: 'Deep green, emerald and lilac' }), extra: true },
  { ...trio('sage', 'Sage', 'Greens & Teals', ['#3d5a45', '#8fbf9f', '#c9823f'], { inspired: 'Deep sage, soft sage and copper' }), extra: true },
  { ...trio('mist-teal-lilac', 'Mist Gray, Teal & Lilac', 'Greens & Teals', ['#134e4a', '#14b8a6', '#818cf8'], { c2: '#f3f4f6', inspired: 'Deep teal, teal and lilac on a mist page' }), extra: true },
  { ...trio('pharmacy-purple', 'Pharmacy Purple', 'Purples', ['#2a1257', '#7c3aed', '#22c55e'], { inspired: 'Deep purple, purple and green' }), extra: true },
  { ...trio('alabaster-indigo-coral', 'Alabaster, Indigo & Coral', 'Purples', ['#1e1b4b', '#4f46e5', '#ff4d6b'], { c2: '#faf9f6', inspired: 'Deep indigo, indigo and coral on an alabaster page' }), extra: true },
  { ...trio('pharmacy-amber', 'Pharmacy Amber', 'Warm', ['#3b2606', '#f59e0b', '#0ea5e9'], { inspired: 'Deep brown, amber and sky blue' }), extra: true },
  { ...trio('ubuntu-yaru', 'Ubuntu Yaru', 'Warm', ['#2c001e', '#e95420', '#aea79f'], { c2: '#f7f2f0', inspired: 'Aubergine, Ubuntu orange and warm grey (pairs with the Ubuntu style)' }), extra: true },
  { ...trio('night-lime', 'Lime on Charcoal', 'Neutral & Lime', ['#1f1f2a', '#c8f169', '#7dd3fc'], { lead: 'sec', c2: '#f4f4f0', inspired: 'Charcoal, lime and sky blue: lime buttons with dark words' }), extra: true },
  { ...trio('charcoal-lime', 'Charcoal on Lime', 'Neutral & Lime', ['#c8f169', '#1f1f2a', '#f97316'], { lead: 'sec', c2: '#eef7d6', sideText: '#1f1f2a', inspired: 'Lime menu, charcoal and orange' }), extra: true },
  { ...trio('terminal', 'Terminal', 'Dark', ['#0a3d14', '#33ff66', '#ffb000'], { c2: '#050805', card: '#0a120a', ink: '#c8ffd4', side: '#000000', inspired: 'Green on black, amber highlights, fixed-width type, a blinking caret (1.17.0)', base: 'dark' }), extra: true },
  { ...trio('neon-indigo', 'Neon Indigo', 'Multi-colour', ['#1c1959', '#8b7dff', '#5ccfe6'], { c2: '#17144d', card: '#221e66', base: 'dark', inspired: 'Deep indigo, neon violet and cyan' }), extra: true },
];
/** Themes retired → Light or Dark (or the theme an older one was merged into), so a saved choice or an owner's list
 *  keeps working */
export const RETIRED: Record<string, any> = {
  // older retirements (1.14.0 to 1.17.0); the 1.22.1 ones are themes again (1.28.0)
  // 1.17.0: look-alikes merged into the closest kept theme (the owner's choice)
  'cobalt-amber': 'pharmacy-blue', 'porcelain-signal': 'electric-blue', 'deep-ocean-cyan': 'vibrant-neon', 'lavender': 'royal-purple', 'midnight-indigo': 'royal-purple', 'obsidian-purple-mint': 'twilight-violet', 'sage-emerald': 'emerald-mint', 'mint-coral': 'mint-teal', 'forest-green': 'pharmacy-green', 'amber-gold': 'pharmacy-amber', 'charcoal-gold': 'graphite-amber', 'dark-forest': 'pharmacy-night',
  'daylight-clinical': 'mint-teal', cobalt: 'electric-blue', 'royal-violet': 'royal-purple', sunrise: 'pharmacy-amber', 'charcoal-sky': 'steel-blue',
  'lime-studio': 'charcoal-lime', 'aqua-navy': 'ocean-cyan', 'cobalt-blue': 'electric-blue', 'sunny-orange': 'pharmacy-amber', oled: 'navy-teal', 'midnight-pro': 'navy-teal',
  light: 'mint-teal', 'hybrid-light': 'mint-teal', 'solarized-light': 'mint-teal', 'clinic-blue': 'sky-blue', mint: 'emerald-mint',
  'rose-dawn': 'pharmacy-amber', sand: 'pharmacy-amber', coral: 'pharmacy-amber', 'github-light': 'steel-blue', 'nord-snow': 'electric-blue',
  'soft-grey': 'steel-blue', 'teal-glass': 'mint-teal', paper: 'mint-teal',
  dark: 'navy-teal', 'hybrid-dark': 'navy-teal', 'tokyo-night': 'navy-teal', nord: 'navy-teal', dracula: 'navy-teal', mocha: 'navy-teal',
  'solarized-dark': 'navy-teal', 'one-dark': 'navy-teal', 'rose-pine': 'navy-teal', forest: 'navy-teal', ocean: 'navy-teal',
  gruvbox: 'navy-teal', 'github-dark': 'navy-teal', 'gold-night': 'navy-teal', 'ember-forge': 'navy-teal', 'contrast-dark': 'navy-teal',
};
/** A theme id as it is now (a retired one → its replacement) */
export const currentThemeId = (id: string): string => {
  let x = id;
  for (let i = 0; i < 4 && RETIRED[x]; i++) x = RETIRED[x];
  // a retired theme's dark twin: Dark's own colours, or the twin of the light theme it became
  const base = x?.endsWith?.('-dark') && RETIRED[x.slice(0, -5)] ? currentThemeId(x.slice(0, -5)) : '';
  return base ? (base === 'navy-teal' ? base : base + '-dark') : x;
};
/** 1.17.0 (the owner's choice): every light theme has a dark twin made from its own colours, so Dark keeps the
 *  pharmacy's colours (Pharmacy Green stays green at night) instead of jumping to Navy Teal. The twins are not in the
 *  theme list: Light / Dark / System move between a theme and its twin. Id: the light theme's id + "-dark". */
const darkTwin = (t: any) => {
  const a = t.args;
  // 1.47: a three-colour theme's twin keeps its three colours on a dark page
  if (a.trio) return trio(t.id + '-dark', t.name + ' (dark)', t.group, a.trio, { base: 'dark', ...(a.sideText ? { sideText: a.sideText } : {}), inspired: 'The dark twin of ' + t.name });
  const c1 = lum(a.c1) < 0.05 ? mix(a.c1, '#ffffff', 0.55) : a.c1; // a near-black brand colour lightens to read at night
  const side0 = a.side || a.c1;
  return duo(t.id + '-dark', t.name + ' (dark)', t.group, {
    ...a, c1, c2: mix(c1, '#000000', 0.88), base: 'dark', card: undefined, soft: undefined, line: undefined, ink: undefined,
    side: lightMenu(side0) ? side0 : mix(side0, '#000000', 0.3),
    inspired: 'The dark twin of ' + t.name,
  });
};
export const THEME_TWINS = THEMES.filter((t) => t.base === 'light' && t.args).map((t) => ({ ...(t.proDark || darkTwin(t)), twinOf: t.id }));
const ALL_THEMES = [...THEMES, ...THEME_TWINS];
/** The Brand colour theme (and its dark twin) in the pharmacy's colour (Settings → Pharmacy → Brand colour) */
export function setBrandColor(hex: string) {
  const c = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex.toLowerCase() : BRAND_DEFAULT;
  const t = { ...brandTheme(c), extra: true }, twin = { ...darkTwin(t), twinOf: 'brand' };
  for (const [list, id, v] of [[THEMES, 'brand', t], [THEME_TWINS, 'brand-dark', twin], [ALL_THEMES, 'brand', t], [ALL_THEMES, 'brand-dark', twin]] as any[][]) { const k = list.findIndex((x: any) => x.id === id); if (k >= 0) list[k] = v; } // retired in 1.42: nothing to replace
}
/** The same theme in the other base: a light theme's dark twin, a twin's light theme ('' when it has none) */
export const twinFor = (id: any, base: string) => {
  const t = ALL_THEMES.find((x) => x.id === currentThemeId(id));
  if (!t || t.base === base) return t?.id || '';
  if (base === 'dark') return THEME_TWINS.find((x) => x.twinOf === t.id)?.id || '';
  return t.twinOf || '';
};
export const themeById = (id: any) => ALL_THEMES.find((t) => t.id === currentThemeId(id)) || THEMES[0];
/** The themes every pharmacy has unless the owner chooses otherwise: Clinic (Light, Dark, High contrast) */
export const DEFAULT_THEMES: string[] = THEMES.filter((t) => !t.extra).map((t) => t.id);
/** Themes a pharmacy may use (set by the owner in the owner console); Clinic when the owner hasn't chosen. 12 Dec 2026:
 *  the extra themes count only in a list saved since they came back (branding.themesV 2): a list saved before 1.42
 *  may name them, and that choice was retired with them, so it opens as Clinic. */
export const allowedThemes = (branding: any) => {
  const listed = branding?.themes?.length ? branding.themes.map(currentThemeId) : [];
  const picked = branding?.themesV >= 2 ? listed : listed.filter((id: string) => DEFAULT_THEMES.includes(id));
  // 15 Dec 2026: RxPos Pro is in the default set; a list the owner saved stays exactly as saved (they can tick it)
  const ids = picked.length ? picked : DEFAULT_THEMES;
  return [...THEMES.filter((t) => ids.includes(t.id)), ...THEME_TWINS.filter((t) => ids.includes(t.twinOf))];
};

/** Button gradient and its text colour: white or dark ink, whichever reads better; the colours deepen until it passes */
function accent(p1: string, p2: string) {
  const score = (on: string, a: any, b: any) => Math.min(contrast(on, a), contrast(on, b));
  // whichever reads better (lime and orange buttons take dark ink, as the owner's references)
  const on = score('#ffffff', p1, p2) >= score(INK, p1, p2) ? '#ffffff' : INK;
  const toward = on === '#ffffff' ? '#000000' : '#ffffff';
  let a = p1, b = p2;
  for (let i = 0; i < 30 && score(on, a, b) < 4.5; i++) { if (contrast(on, a) < 4.5) a = mix(a, toward, 0.05); if (contrast(on, b) < 4.5) b = mix(b, toward, 0.05); }
  return { a, b, on };
}

/** The CSS variables of a theme (pure, so it can be checked) */
export function themeVars(t: any) {
  const c = t.c, dark = t.base === 'dark';
  const btn = accent(c.primary, c.primary2);
  return {
    '--bg': c.bg, '--surface': c.surface, '--surface-2': c.surface2, '--border': c.border, '--border-strong': c.borderStrong,
    '--text': c.text, '--muted': readable(c.muted, [c.bg, c.surface, c.surface2], dark ? '#ffffff' : '#000000'), '--primary': c.primary, '--primary-2': c.primary2,
    // links and brand text: readable on cards and on the tinted page itself (links sit on it)
    // …and on the soft colour 2 itself (totals and headings sit on it; 1.16.0: the page is lighter than colour 2 now)
    '--primary-text': readable(c.primary, [c.surface, c.surface2, c.bg, c.c2 || c.bg], dark ? '#ffffff' : '#000000'),
    '--on-accent': btn.on, '--primary-solid': btn.a, '--accent-grad': `linear-gradient(135deg, ${btn.a} 0%, ${btn.b} 100%)`,
    '--primary-dark': dark ? mix(c.primary, '#000000', 0.12) : mix(c.primary, '#000000', 0.18),
    '--primary-soft': dark ? rgba(c.primary, 0.14) : mix(c.primary, '#ffffff', 0.84),
    '--primary-ink': dark ? mix(c.primary, '#ffffff', 0.25) : readable(mix(c.primary, '#000000', 0.35), [mix(c.primary, '#ffffff', 0.84), c.surface], '#000000'),
    '--bg-grad': c.flat ? 'none' : `radial-gradient(1100px 560px at 100% -10%, ${rgba(c.primary, dark ? 0.12 : 0.13)} 0%, transparent 60%), radial-gradient(850px 500px at -10% 110%, ${rgba(c.primary2, dark ? 0.1 : 0.1)} 0%, transparent 55%)`,
    '--sidebar': c.sidebar, '--sidebar-2': c.sidebar2, ...(c.sidebarText ? { '--sidebar-text': c.sidebarText } : {}),
    ...duoVars(c, dark),
    ...(t.glossy ? glossyVars(t.glossy, c, dark) : {}),
  };
}

/** The Pharmacy themes' extra colours (styles/glossy.css), each readable (AA): the four figure cards (the first solid,
 *  the others soft in light themes; all four deep at night), the welcome banner and the menu's gradient */
function glossyVars(g: any, c: any, dark: boolean) {
  const v: Record<string, any> = {};
  g.kpi.forEach((h: any, i: number) => {
    const n = i + 1;
    if (g.vivid || dark || i === 0) {
      // vivid (the neon themes): bright cards as the references; otherwise deep at night
      const btn = dark && !g.vivid ? accent(mix(h, '#000000', 0.3), mix(h, '#000000', 0.58)) : accent(h, mix(h, '#000000', 0.28));
      Object.assign(v, { [`--kpi-${n}-a`]: btn.a, [`--kpi-${n}-b`]: btn.b, [`--kpi-${n}-on`]: btn.on, [`--kpi-${n}-sub`]: btn.on, [`--kpi-${n}-icon`]: rgba(btn.on === '#ffffff' ? '#ffffff' : '#000000', 0.18), [`--kpi-${n}-glyph`]: btn.on });
    } else {
      const a = mix(h, '#ffffff', 0.88), b = mix(h, '#ffffff', 0.76);
      const ink = readable(mix(h, '#000000', 0.62), [a, b], '#000000', 7);
      const sub = readable(mix(h, '#000000', 0.42), [a, b], '#000000');
      const glyph = readable(h, ['#ffffff'], '#000000', 3);
      Object.assign(v, { [`--kpi-${n}-a`]: a, [`--kpi-${n}-b`]: b, [`--kpi-${n}-on`]: ink, [`--kpi-${n}-sub`]: sub, [`--kpi-${n}-icon`]: glyph, [`--kpi-${n}-glyph`]: '#ffffff' });
    }
  });
  // the welcome banner: the menu colour into the theme's colour, deepened until white words read on both ends
  const hero = accent(c.sidebar, mix(c.primary, c.sidebar, dark ? 0.35 : 0.15));
  // the menu: a glow of the theme's colour at the top, deepening down; white words read on its lightest part
  const top = readable(mix(c.sidebar, c.primary, 0.28), [c.sidebarText || '#ffffff'], '#000000');
  // the daily chart's line (the number of sales): the fourth card's colour, readable (AA) on the cards; its badges' words
  // are the card colour on it
  const line = readable(g.kpi[3], [c.surface, c.surface2], dark ? '#ffffff' : '#000000');
  return { ...v, '--hero-a': hero.a, '--hero-b': hero.b, '--hero-on': hero.on, '--side-top': top, '--side-bottom': mix(c.sidebar, '#000000', 0.35), '--chart-line': line };
}

/** The open page's pill on the menu: the brand colour, brightened (or deepened on a light menu) until it stands out from
 *  the menu (3:1), with white or dark words, whichever reads better (at least 4.5:1) */
const menuPill = (c: any) => {
  const pill = c.pill || readable(c.primary, [c.sidebar], lightMenu(c.sidebar) ? '#000000' : '#ffffff', 3);
  const on = contrast('#ffffff', pill) >= contrast(INK, pill) ? '#ffffff' : INK;
  return { '--pill': readable(pill, [on], on === '#ffffff' ? '#000000' : '#ffffff'), '--pill-on': on };
};

/** The logo's second colour (the capsule's lower half): the menu colour when it differs from the brand colour, else a
 *  deeper shade of it */
const logo2 = (c: any) => (c.sidebar.toLowerCase() !== c.primary.toLowerCase() && !lightMenu(c.sidebar) ? c.sidebar : mix(c.primary, '#000000', 0.35));

/** The RxPOS mark in a theme's colours (the browser tab's icon follows the theme too) */
export const themedLogo = (c: any) => LOGO_SVG.replace(/#0f766e|#0d9488|#10b981/g, c.primary).replace('#f59e0b', logo2(c));

/** Two colours (the owner's choice, 17 Nov 2026): pills, tables and charts are shades of the theme's strong colour,
 *  each readable (AA) on the page. Status is the exception since 1.14.0: OK, warning and danger are green, amber and red. */
function duoVars(c: any, dark: boolean) {
  const toward = dark ? '#ffffff' : '#000000';
  // readable on the page, on cards and on the soft tinted pills they sit in (status pills, badges)
  const on = [c.surface, c.surface2, c.bg, dark ? mix(c.surface, c.primary, 0.26) : mix(c.primary, '#ffffff', 0.74)];
  const shade = (t: number) => readable(dark ? mix(c.primary, '#ffffff', t) : mix(c.primary, '#000000', t), on, toward);
  const soft = (t: number) => (dark ? rgba(c.primary, t) : mix(c.primary, '#ffffff', 1 - t));
  // 1.14.0 (the owner's review, 19 Nov 2026): status keeps its meaning in every theme: OK green, warnings amber,
  // danger red (expired, out of stock, errors), each made readable on the page, the cards and its own soft pill
  const status = (light: string, night: string, a: number) => {
    const soft = dark ? rgba(night, a) : mix(light, '#ffffff', 1 - a);
    return [readable(dark ? night : light, dark ? on : [...on, soft], toward), soft];
  };
  const [ok, okSoft] = status('#047857', '#34d399', 0.14), [warn, warnSoft] = status('#b45309', '#fbbf24', 0.18), [danger, dangerSoft] = status('#be123c', '#f87171', 0.16);
  // eight table colours, all from the theme: the strong colour, the menu colour and shades between
  // (deep enough for the white numbers on Add Stock's line badges)
  // a look whose menu is its strong colour (the RxPos Pro looks) takes its chart's second colour (gold) as the second, so columns differ
  const two = contrast(c.primary, c.sidebar) < 1.3 && c.series?.[1] ? c.series[1] : c.sidebar;
  const hues = (two === c.sidebar
    ? [c.primary, c.sidebar, mix(c.primary, '#000000', 0.3), mix(c.sidebar, c.primary, 0.5), mix(c.primary, '#000000', 0.15), mix(c.sidebar, '#000000', 0.2), mix(c.primary, '#000000', 0.45), mix(c.primary, c.sidebar, 0.3)]
    : [c.primary, two, mix(c.primary, '#000000', 0.3), mix(two, '#000000', 0.35), mix(c.primary, '#ffffff', 0.2), mix(two, '#000000', 0.2), mix(c.primary, '#000000', 0.45), mix(two, '#000000', 0.5)])
    .map((h) => readable(h, ['#ffffff'], '#000000'));
  return {
    '--ok': ok, '--ok-soft': okSoft, '--warn': warn, '--warn-soft': warnSoft, '--danger': danger, '--danger-soft': dangerSoft,
    '--violet': shade(0.2), '--violet-soft': soft(0.16), '--info': shade(0.12), '--info-soft': soft(0.14), '--blue': shade(0.1), '--blue-soft': soft(0.14),
    // the one exception to two colours (2026-11-18): a real red, only for what blocks a sale (expired stock)
    '--block': readable(dark ? '#f87171' : '#c62828', on, toward), '--block-soft': dark ? 'rgba(248, 113, 113, 0.16)' : '#fdecec',
    '--c2': c.c2 || c.bg, '--c1-deep': shade(0.25), '--logo-2': logo2(c), '--menu-lit': readable(c.primary, ['#ffffff'], '#000000'), ...menuPill(c), '--menu-ink': readable(mix(lightMenu(c.sidebar) || c.sidebar === c.primary ? c.primary : c.sidebar, '#000000', 0.62), ['#ffffff', '#f1f4f8'], '#000000', 7), '--row-tint': `${c.rowTint ?? 7}%`, '--row-hover': `${(c.rowTint ?? 7) + 4}%`, '--head-tint': `${c.headTint ?? 16}%`,
    // charts, the till's actions and the Vivid tiles: the same two colours
    '--viz-1': c.primary, '--viz-2': c.sidebar === c.primary ? mix(c.primary, toward, 0.45) : c.sidebar,
    '--m-in': c.primary, '--m-purch': mix(c.primary, toward, 0.35), '--m-exp': danger, '--m-profit': c.sidebar === c.primary ? warn : c.sidebar,
    '--pos-action': c.primary, '--pos-action-2': mix(c.primary, toward, 0.25), '--pos-halt': danger,
    ...Object.fromEntries(['teal', 'blue', 'violet', 'orange', 'amber', 'red', 'green'].flatMap((k, i) => {
      const a = readable(mix(c.primary, '#000000', 0.18 + i * 0.05), ['#ffffff'], '#000000'), b = readable(mix(c.primary, '#000000', 0.05 + i * 0.05), ['#ffffff'], '#000000');
      return [[`--v-${k}-a`, a], [`--v-${k}-b`, b]];
    })),
    ...Object.fromEntries(hues.map((h, i) => [`--hue-${i}`, h])),
    ...seriesVars(c, toward),
  };
}

/** A palette's own chart colours (a second accent, or the Multi-colour set's five): the charts' lines and the table
 *  colours take them, each table colour deep enough for white numbers */
function seriesVars(c: any, toward: string) {
  const s = c.series;
  if (!s) return {};
  const at = (i: number) => s[i % s.length];
  return {
    '--viz-1': at(0), '--viz-2': at(1), '--viz-best': at(1), '--m-in': at(0), '--m-profit': at(1), '--m-purch': s.length > 2 ? at(2) : mix(at(0), toward, 0.35),
    ...Object.fromEntries(s.slice(0, 8).map((h: any, i: any) => [`--hue-${i}`, readable(h, ['#ffffff'], '#000000')])),
  };
}

// Accent presets: change only the brand / action colour of a palette (buttons, links, highlights). Status colours
// (ok / warn / danger) are separate tokens and never follow the accent. Each pair is [primary, primary-2] per base;
// themeVars() still makes the result readable (AA), as for any palette.
// Accent presets were retired with the two-colour themes (the owner's choice, 17 Nov 2026: only the 15 themes' own
// colours); a saved accent is ignored.
// 15 Dec 2026 (the owner's choice, from RxPos Pro): accents are back as a choice on top of any look (This device → Look)
export const ACCENTS: any[] = [
  { id: 'teal', name: 'Teal', light: ['#0d9488', '#0f766e'], dark: ['#2dd4bf', '#14b8a6'] },
  { id: 'blue', name: 'Blue', light: ['#2563eb', '#1d4ed8'], dark: ['#60a5fa', '#3b82f6'] },
  { id: 'green', name: 'Green', light: ['#16a34a', '#15803d'], dark: ['#4ade80', '#22c55e'] },
  { id: 'violet', name: 'Violet', light: ['#7c3aed', '#6d28d9'], dark: ['#a78bfa', '#8b5cf6'] },
  { id: 'rose', name: 'Rose', light: ['#e11d48', '#be123c'], dark: ['#fb7185', '#f43f5e'] },
  { id: 'gold', name: 'Gold', light: ['#b7791f', '#975a16'], dark: ['#e8b86d', '#d69e2e'] },
];
/** A palette with an accent preset applied (or unchanged when there is none) */
export function withAccent(t: any, accentId: string) {
  const a = ACCENTS.find((x) => x.id === accentId);
  if (!a) return t;
  const [primary, primary2] = a[t.base];
  return { ...t, c: { ...t.c, primary, primary2 } };
}
// 15 Dec 2026: a new key, so an accent saved before accents were retired (17 Nov 2026) stays ignored
const ACCENT_KEY = 'rxpos-pro-accent';
export const savedAccent = () => { try { const v = localStorage.getItem(ACCENT_KEY) || ''; return ACCENTS.some((a) => a.id === v) ? v : ''; } catch { return ''; } };
export const saveAccent = (id: string) => { try { id ? localStorage.setItem(ACCENT_KEY, id) : localStorage.removeItem(ACCENT_KEY); } catch {} };

/** Apply a theme (and optional accent preset) to the page (CSS variables on <html>) */
export function applyTheme(id: any, accentId = '') {
  const t = withAccent(themeById(id), accentId);
  const c = t.c, dark = t.base === 'dark';
  const root = document.documentElement;
  root.dataset.theme = t.base;
  root.dataset.palette = t.id;
  root.dataset.sidebar = lightMenu(c.sidebar) ? 'light' : 'dark'; // light sidebars use dark text (styles/themes-ref.css)
  if (t.glossy) root.dataset.look = 'glossy'; else delete root.dataset.look; // the Pharmacy themes (styles/glossy.css)
  if (!c.sidebarText) root.style.removeProperty('--sidebar-text');
  if (ACCENTS.some((a) => a.id === accentId)) root.dataset.accent = accentId; else delete root.dataset.accent;
  for (const [k, val] of Object.entries(themeVars(t))) root.style.setProperty(k, val);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark || document.documentElement.dataset.ui === 'pro' ? c.sidebar : c.primary);
  // the browser tab's icon in the theme's colours
  const icon = document.querySelector('link[rel="icon"]');
  if (icon) { icon.setAttribute('type', 'image/svg+xml'); icon.setAttribute('href', 'data:image/svg+xml,' + encodeURIComponent(themedLogo(c))); }
}

const KEY = 'pharmapos-theme';
export const savedTheme = () => { try { return currentThemeId(localStorage.getItem(KEY) || ''); } catch { return ''; } };
export const saveTheme = (id: string) => { try { localStorage.setItem(KEY, id); } catch {} };

// Light / Dark / Follow system. "system" is kept apart from the palette, so the chosen palette survives switching back.
const MODE_KEY = 'rxpos-theme-mode';
export const savedMode = () => { try { return localStorage.getItem(MODE_KEY) === 'system' ? 'system' : ''; } catch { return ''; } };
export const saveMode = (m: string) => { try { m === 'system' ? localStorage.setItem(MODE_KEY, m) : localStorage.removeItem(MODE_KEY); } catch {} };
export const systemDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
/** The palette for a light or dark base among the themes a pharmacy allows: Mint Teal / RxPOS Navy Teal first, then
 *  the owner's default, then the first of that base */
export const DEFAULT_PALETTE: Record<string, any> = { light: 'pro', dark: 'navy-teal' }; // 15 Dec 2026: a new device starts in RxPos Pro
export const paletteFor = (base: any, list: any[] = THEMES, preferred?: any) =>
  (list.find((t) => t.id === DEFAULT_PALETTE[base]) || list.find((t) => t.id === currentThemeId(preferred) && t.base === base) || list.find((t) => t.base === base) || list[0] || THEMES[0]).id;
/** The theme to paint at start-up: the saved palette, or the system's light / dark when following it (or nothing is saved yet) */
export const startupTheme = () => {
  if (!savedTheme()) return paletteFor(systemDark() ? 'dark' : 'light');
  if (savedMode() !== 'system') return savedTheme();
  // 1.17.0: following the system keeps this device's theme in the system's light or dark (its twin), as a live switch does
  const base = systemDark() ? 'dark' : 'light';
  return twinFor(savedTheme(), base) || paletteFor(base);
};
