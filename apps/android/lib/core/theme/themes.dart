// Colour themes (src/themes.js), surface styles (src/surface.js) and the colour level (src/vivid.js). Each theme is a
// light or dark base with its own palette; since Nov 2026 the top 10, three colours each, in three groups. Every theme is
// made readable when it is applied: text and buttons are moved towards black or white until they pass WCAG AA (4.5:1).
// The owner chooses which themes each pharmacy may use.
import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'design_tokens.dart';
import 'look.dart';
import 'meaning.dart';
import 'palettes.dart';

export 'design_tokens.dart';
export 'palettes.dart' show palettes, paletteTwins, setBrandColor;

/// A theme's shades of its two colours (src/themes.js duoVars), each readable where it is used.
class Duo {
  const Duo({required this.ok, required this.warn, required this.danger, required this.info, required this.violet, required this.pill, required this.pillOn,
      required this.logo2, required this.rowTint, required this.headTint, required this.hues});
  final int ok, warn, danger, info, violet, pill, pillOn, logo2;
  /// table row and heading tints (percent)
  final int rowTint, headTint;
  /// the eight table colours
  final List<int> hues;
}

/// A Pharmacy theme's glossy dashboard (src/themes.js glossyVars, src/styles/glossy.css): the four figure cards each in
/// its own colour, the welcome banner and the menu's gradient, each readable (AA). Read with `Theme.of(context).extension<Glossy>()`.
class Glossy extends ThemeExtension<Glossy> {
  const Glossy({required this.kpi, required this.hero, required this.sideTop, required this.sideBottom, required this.chartLine});
  /// six colours per figure card, four cards: gradient a, b, the words, the line under the figure, the icon's tile, the icon
  final List<int> kpi;
  /// the welcome banner: gradient a, b and its words
  final List<int> hero;
  final int sideTop, sideBottom;
  /// the daily chart's line, the number of sales (readable at AA on cards; its badges' words are the card colour)
  final int chartLine;
  /// figure card [slot] (0–3; later ones take the colours again)
  ({Color a, Color b, Color on, Color sub, Color tile, Color icon}) card(int slot) {
    final i = (slot % 4) * 6;
    return (a: Color(kpi[i]), b: Color(kpi[i + 1]), on: Color(kpi[i + 2]), sub: Color(kpi[i + 3]), tile: Color(kpi[i + 4]), icon: Color(kpi[i + 5]));
  }
  @override
  Glossy copyWith() => this;
  @override
  Glossy lerp(Glossy? other, double t) => t < .5 ? this : (other ?? this);
}

class Palette {
  const Palette(this.id, this.name, this.dark,
      {required this.bg, required this.surface, required this.surface2, required this.border, required this.borderStrong, required this.text,
      required this.muted, required this.primary, required this.primary2, required this.sidebar, required this.sidebar2, this.flat = false, this.inspired = '', this.sidebarText, this.group = '', this.duo, this.glossy, this.extra = false, this.trio = const []});
  final String id, name, inspired;
  /// one the RxPOS owner allows a pharmacy; the others every pharmacy has
  final bool extra;
  /// the three colours it is made from
  final List<int> trio;
  /// the theme menu's group (paletteGroups)
  final String group;
  /// the menu's text colour where the palette sets its own (light menus: Soft Grey, Sage Garden)
  final int? sidebarText;
  final bool dark, flat;
  final int bg, surface, surface2, border, borderStrong, text, muted, primary, primary2, sidebar, sidebar2;
  /// the two-colour shades (src/themes.js duoVars): warnings, table colours and tints, the menu's pill
  final Duo? duo;
  /// the Pharmacy themes' glossy dashboard (null for the others)
  final Glossy? glossy;

  Palette withPrimary(int p1, int p2) => Palette(id, name, dark,
      bg: bg, surface: surface, surface2: surface2, border: border, borderStrong: borderStrong, text: text, muted: muted, primary: p1, primary2: p2,
      sidebar: sidebar, sidebar2: sidebar2, flat: flat, inspired: inspired, sidebarText: sidebarText, group: group, duo: duo, glossy: glossy, extra: extra, trio: trio);
}

const paletteGroups = ['Clinic', 'Blues', 'Greens & Teals', 'Purples', 'Warm', 'Neutral & Lime', 'Dark', 'Multi-colour'];

/// The same theme in the other base: a light theme's dark twin or a twin's light theme (null when there is none).
String? twinOf(String id, bool dark) {
  if (id == standardTheme || id == '$standardTheme-dark') return dark ? '$standardTheme-dark' : standardTheme;
  final t = paletteById(id);
  if (t.dark == dark) return t.id;
  final other = dark ? '${t.id}-dark' : t.id.endsWith('-dark') ? t.id.substring(0, t.id.length - 5) : '';
  return [...palettes, ...paletteTwins].any((p) => p.id == other && p.dark == dark) ? other : null;
}

/// Themes retired → the new theme closest to each (a saved choice or an owner's list keeps working).
const retiredPalettes = {
  // 1.17.0: look-alikes merged into the closest kept theme (the owner's choice)
  'cobalt-amber': 'pharmacy-blue',
  'porcelain-signal': 'electric-blue',
  'deep-ocean-cyan': 'vibrant-neon',
  'lavender': 'royal-purple',
  'midnight-indigo': 'royal-purple',
  'obsidian-purple-mint': 'twilight-violet',
  'sage-emerald': 'emerald-mint',
  'mint-coral': 'mint-teal',
  'forest-green': 'pharmacy-green',
  'amber-gold': 'pharmacy-amber',
  'charcoal-gold': 'graphite-amber',
  'dark-forest': 'pharmacy-night',
  'daylight-clinical': 'mint-teal',
  'cobalt': 'electric-blue',
  'royal-violet': 'royal-purple',
  'sunrise': 'pharmacy-amber',
  'charcoal-sky': 'steel-blue',
  'lime-studio': 'charcoal-lime',
  'aqua-navy': 'ocean-cyan',
  'cobalt-blue': 'electric-blue',
  'sunny-orange': 'pharmacy-amber',
  'oled': 'navy-teal',
  'midnight-pro': 'navy-teal',
  'light': 'mint-teal',
  'hybrid-light': 'mint-teal',
  'solarized-light': 'mint-teal',
  'clinic-blue': 'sky-blue',
  'mint': 'emerald-mint',
  'rose-dawn': 'pharmacy-amber',
  'sand': 'pharmacy-amber',
  'coral': 'pharmacy-amber',
  'github-light': 'steel-blue',
  'nord-snow': 'electric-blue',
  'soft-grey': 'steel-blue',
  'teal-glass': 'mint-teal',
  'paper': 'mint-teal',
  'dark': 'navy-teal',
  'hybrid-dark': 'navy-teal',
  'tokyo-night': 'navy-teal',
  'nord': 'navy-teal',
  'dracula': 'navy-teal',
  'mocha': 'navy-teal',
  'solarized-dark': 'navy-teal',
  'one-dark': 'navy-teal',
  'rose-pine': 'navy-teal',
  'forest': 'navy-teal',
  'ocean': 'navy-teal',
  'gruvbox': 'navy-teal',
  'github-dark': 'navy-teal',
  'gold-night': 'navy-teal',
  'ember-forge': 'navy-teal',
  'contrast-dark': 'navy-teal',
};

/// A theme id as it is now (a retired one → its replacement; a retired theme's dark twin: the twin of what it became).
String currentPaletteId(String id) {
  var x = id;
  for (var i = 0; i < 4 && retiredPalettes.containsKey(x); i++) {
    x = retiredPalettes[x]!;
  }
  final light = x.endsWith('-dark') ? x.substring(0, x.length - 5) : '';
  if (!retiredPalettes.containsKey(light)) return x;
  final base = currentPaletteId(light);
  return base == 'navy-teal' ? base : '$base-dark';
}

/// The app's own look (look.dart) in the same list as the themes: every pharmacy has it, and it starts on it.
const standardTheme = 'standard';
Palette _find(String id) => [...palettes, ...paletteTwins].where((p) => p.id == id).firstOrNull ?? palettes.first;

/// A palette by id: a theme, a light theme's dark twin, the app's own look, or the theme a retired id became.
Palette paletteById(String id, [AppLook look = appLook]) =>
    id == standardTheme ? look.light : id == '$standardTheme-dark' ? look.dark : _find(currentPaletteId(id));

/// Themes a pharmacy may use (set by the RxPOS owner); Clinic when none were chosen. The extras count only in a list saved
/// since they came back (themesV 2).
List<Palette> allowedPalettes(Map? branding) {
  final listed = [for (final x in (branding?['themes'] as List?) ?? const []) currentPaletteId('$x')];
  final all = (num.tryParse('${branding?['themesV']}') ?? 0) >= 2;
  final ids = listed.where((id) => all || palettes.any((p) => p.id == id && !p.extra)).toSet();
  return [for (final p in palettes) if (ids.isEmpty ? !p.extra : ids.contains(p.id)) p];
}

/// The theme for a light or dark base among [list]: RxPos Pro / Dark first, then the owner's default, then the first of that base.
String paletteFor(bool dark, [List<Palette>? list, String? preferred]) {
  final l = list ?? palettes;
  return (l.where((t) => t.id == (dark ? 'navy-teal' : 'pro')).firstOrNull ??
          l.where((t) => t.id == currentPaletteId(preferred ?? '') && t.dark == dark).firstOrNull ??
          l.where((t) => t.dark == dark).firstOrNull ?? l.firstOrNull ?? palettes.first)
      .id;
}

/// Accents, a choice on top of any theme: only the brand / action colour changes, never a status colour. (id, name, light, dark)
const accents = <(String, String, (int, int), (int, int))>[
  ('teal', 'Teal', (0xFF0D9488, 0xFF0F766E), (0xFF2DD4BF, 0xFF14B8A6)),
  ('blue', 'Blue', (0xFF2563EB, 0xFF1D4ED8), (0xFF60A5FA, 0xFF3B82F6)),
  ('green', 'Green', (0xFF16A34A, 0xFF15803D), (0xFF4ADE80, 0xFF22C55E)),
  ('violet', 'Violet', (0xFF7C3AED, 0xFF6D28D9), (0xFFA78BFA, 0xFF8B5CF6)),
  ('rose', 'Rose', (0xFFE11D48, 0xFFBE123C), (0xFFFB7185, 0xFFF43F5E)),
  ('gold', 'Gold', (0xFFB7791F, 0xFF975A16), (0xFFE8B86D, 0xFFD69E2E)),
];

/// The side menu light or dark whatever the theme has (Appearance → Side menu colour)
Palette withSideTone(Palette p, String tone) {
  final (side, side2, text) = switch (tone) { 'light' => (0xFFFFFFFF, 0xFFF1F4F8, 0xFF1F2937), 'dark' => (0xFF111827, 0xFF0B1220, 0xFFE5E7EB), _ => (0, 0, 0) };
  if (side == 0 || lightMenu(p.sidebar) == (tone == 'light')) return p;
  final g = p.glossy, d = p.duo;
  final pill = readable(p.primary, [side], tone == 'light' ? 0xFF000000 : 0xFFFFFFFF, 3), on = contrast(0xFFFFFFFF, pill) >= contrast(0xFF0B1220, pill) ? 0xFFFFFFFF : 0xFF0B1220;
  return Palette(p.id, p.name, p.dark, bg: p.bg, surface: p.surface, surface2: p.surface2, border: p.border, borderStrong: p.borderStrong, text: p.text, muted: p.muted, primary: p.primary, primary2: p.primary2,
      sidebar: side, sidebar2: side2, sidebarText: text, flat: p.flat, inspired: p.inspired, group: p.group, extra: p.extra, trio: p.trio,
      duo: d == null ? null : Duo(ok: d.ok, warn: d.warn, danger: d.danger, info: d.info, violet: d.violet, pill: readable(pill, [on], on == 0xFFFFFFFF ? 0xFF000000 : 0xFFFFFFFF), pillOn: on, logo2: d.logo2, rowTint: d.rowTint, headTint: d.headTint, hues: d.hues),
      glossy: g == null ? null : Glossy(kpi: g.kpi, hero: g.hero, sideTop: side, sideBottom: side2, chartLine: g.chartLine));
}

Palette withAccent(Palette p, String accent) {
  final a = accents.where((x) => x.$1 == accent).firstOrNull;
  if (a == null) return p;
  final (p1, p2) = p.dark ? a.$4 : a.$3;
  return p.withPrimary(p1, p2);
}

/// Colour level: Calm (soft accents, standard) or Vivid (solid colour tiles; one meaning per colour everywhere).
const colourLevels = [('calm', 'Calm', 'White, a colour edge'), ('vivid', 'Colour', 'Solid colours')];

/// Vivid tiles: a dark-to-darker gradient of each colour so white text keeps AA on every part of it.
const vivid = {
  'teal': (0xFF115E59, 0xFF0F766E),
  'orange': (0xFF9A3412, 0xFFC2410C),
  'violet': (0xFF5B21B6, 0xFF6D28D9),
  'blue': (0xFF1E40AF, 0xFF1D4ED8),
  'amber': (0xFF854D0E, 0xFFA16207),
  'red': (0xFF9F1239, 0xFFBE123C),
  'green': (0xFF065F46, 0xFF047857),
};

// ---- contrast ----
/// A dark colour for snack bars and tooltips on light themes: the sidebar's, or the text colour when the sidebar is light
int _ink(Palette p) => luminance(p.sidebar) > .4 ? p.text : p.sidebar;

double luminance(int c) {
  double ch(int v) {
    final x = v / 255;
    return x <= 0.03928 ? x / 12.92 : math.pow((x + 0.055) / 1.055, 2.4).toDouble();
  }

  return 0.2126 * ch(c >> 16 & 255) + 0.7152 * ch(c >> 8 & 255) + 0.0722 * ch(c & 255);
}

/// A menu that takes dark words (orange, sage, lime) rather than white
bool lightMenu(int side) => luminance(side) > .22;

double contrast(int a, int b) {
  final x = luminance(a), y = luminance(b);
  return (math.max(x, y) + 0.05) / (math.min(x, y) + 0.05);
}

int mix(int a, int b, double t) {
  int ch(int s) => ((a >> s & 255) + ((b >> s & 255) - (a >> s & 255)) * t).round();
  return 0xFF000000 | ch(16) << 16 | ch(8) << 8 | ch(0);
}

/// Move a colour towards black or white until it reads on every background given.
int readable(int fg, List<int> bgs, int toward, [double min = 4.5]) {
  var c = fg;
  for (var i = 0; i < 30 && bgs.map((b) => contrast(c, b)).reduce(math.min) < min; i++) {
    c = mix(c, toward, 0.06);
  }
  return c;
}

/// The button colours and their text colour (white or dark ink, whichever reads better; deepened until it passes).
({int a, int b, int on}) buttonColours(int p1, int p2, bool dark) {
  const ink = 0xFF0B1220, white = 0xFFFFFFFF;
  double score(int on, int a, int b) => math.min(contrast(on, a), contrast(on, b));
  // whichever reads better (lime, gold and sky buttons take dark ink, as src/themes.js)
  final on = score(white, p1, p2) >= score(ink, p1, p2) ? white : ink;
  final toward = on == white ? 0xFF000000 : white;
  var a = p1, b = p2;
  for (var i = 0; i < 30 && score(on, a, b) < 4.5; i++) {
    if (contrast(on, a) < 4.5) a = mix(a, toward, 0.05);
    if (contrast(on, b) < 4.5) b = mix(b, toward, 0.05);
  }
  return (a: a, b: b, on: on);
}

/// The colour level as screens read it, from the theme's extensions.
class LookLevel extends ThemeExtension<LookLevel> {
  const LookLevel({this.vivid = false});
  final bool vivid;
  @override
  LookLevel copyWith({bool? vivid}) => LookLevel(vivid: vivid ?? this.vivid);
  @override
  LookLevel lerp(LookLevel? other, double t) => t < .5 ? this : (other ?? this);
}

/// The theme's tones for meanings (src/themes.js duoVars): ok, warn, danger, info and a second accent, each with a soft
/// fill; info and the second accent are shades of the theme's own colour (the owner's choice, 17 Nov 2026), while OK,
/// warnings and danger are green, amber and red in every theme (1.14.0). Also the table colours and tints. Read with `context.tones`.
class Tones extends ThemeExtension<Tones> {
  const Tones({required this.ok, required this.warn, required this.danger, required this.info, required this.violet, required this.surface,
      this.hues = const [], this.rowTint = 7, this.headTint = 16});
  final Color ok, warn, danger, info, violet, surface;
  final List<Color> hues;
  final int rowTint, headTint;
  Color soft(Color c, [double a = .14]) => Color.alphaBlend(c.withValues(alpha: a), surface);
  Color get okSoft => soft(ok);
  Color get warnSoft => soft(warn, .18);
  Color get dangerSoft => soft(danger, .2);
  Color get infoSoft => soft(info);
  Color get violetSoft => soft(violet);
  /// the one real red (an exception to the two colours, 2026-11-18): only for what blocks a sale (expired stock)
  Color get block => surface.computeLuminance() < .2 ? const Color(0xFFF87171) : const Color(0xFFC62828);
  Color get blockSoft => soft(block, .14);
  @override
  Tones copyWith() => this;
  @override
  Tones lerp(Tones? other, double t) => t < .5 ? this : (other ?? this);
}

/// The tones of a palette: its two-colour shades, or the classic fixed colours for a design system's own palette.
Tones tonesOf(Palette p) {
  final d = p.duo;
  if (d != null) {
    return Tones(ok: Color(d.ok), warn: Color(d.warn), danger: Color(d.danger), info: Color(d.info), violet: Color(d.violet), surface: Color(p.surface),
        hues: [for (final h in d.hues) Color(h)], rowTint: d.rowTint, headTint: d.headTint);
  }
  return Tones(
    ok: Color(p.dark ? 0xFF34D399 : 0xFF047857), warn: Color(p.dark ? 0xFFFB923C : 0xFFC2410C), danger: Color(p.dark ? 0xFFFB7185 : 0xFFBE123C),
    info: Color(p.dark ? 0xFF60A5FA : 0xFF1D4ED8), violet: Color(p.dark ? 0xFFA78BFA : 0xFF6D28D9), surface: Color(p.surface));
}

extension TonesOfContext on BuildContext {
  /// this theme's tones (ok, warn, danger, info, violet)
  Tones get tones => Theme.of(this).extension<Tones>() ?? tonesOf(palettes.first);
}

/// The menu's colours (src/styles.css .sidebar): the palette's two menu colours top to bottom, its text colour, and the
/// brand colour for the page you are on, as the React app paints them.
class SideColors extends ThemeExtension<SideColors> {
  const SideColors({required this.top, required this.bottom, required this.text, required this.active, required this.dark, Color? pill, Color? pillOn})
      : pill = pill ?? active, pillOn = pillOn ?? (dark ? const Color(0xFF0B1220) : Colors.white);
  final Color top, bottom, text, active;
  /// the open page's solid pill and its words (src/themes.js menuPill)
  final Color pill, pillOn;
  /// a dark menu (light text on it)
  final bool dark;
  @override
  SideColors copyWith({Color? top, Color? bottom, Color? text, Color? active, bool? dark}) =>
      SideColors(top: top ?? this.top, bottom: bottom ?? this.bottom, text: text ?? this.text, active: active ?? this.active, dark: dark ?? this.dark, pill: pill, pillOn: pillOn);
  @override
  SideColors lerp(SideColors? other, double t) => t < .5 ? this : (other ?? this);
}

/// The menu colours of a palette: React's --sidebar-text (#aab6ca on the standard navy) or the palette's own.
SideColors sideColorsOf(Palette p) {
  // a menu takes white words unless it is light (orange, lime, sage: src/themes.js lightMenu)
  final dark = luminance(p.sidebar) <= .22;
  final g = p.glossy;
  // the glossy menu's lighter top and the items' own tint: its words get headroom over AA (5.5:1), so they still read on them
  final text = p.sidebarText ?? (dark ? readable(0xFFAAB6CA, [p.sidebar, p.sidebar2, if (g != null) ...[g.sideTop, g.sideBottom]], 0xFFFFFFFF, g == null ? 4.5 : 5.5) : p.text);
  final active = readable(p.primary, [p.sidebar, p.sidebar2], dark ? 0xFFFFFFFF : 0xFF000000, 4.5);
  final d = p.duo;
  // the Pharmacy themes: a glow of the theme's colour at the top, deepening down (src/styles/glossy.css)
  return SideColors(top: Color(g?.sideTop ?? p.sidebar), bottom: Color(g?.sideBottom ?? p.sidebar2), text: Color(text), active: Color(active), dark: dark,
      pill: d == null ? null : Color(d.pill), pillOn: d == null ? null : Color(d.pillOn));
}

/// The Vivid tile colours for a colour a screen uses (the one closest in hue; teal when none).
(Color, Color) vividFor(Color? c) {
  if (c == null) return (Color(vivid['teal']!.$1), Color(vivid['teal']!.$2));
  final h = HSVColor.fromColor(c).hue;
  var best = 'teal';
  var gap = 999.0;
  for (final e in vivid.entries) {
    final d = (HSVColor.fromColor(Color(e.value.$2)).hue - h).abs();
    final dd = math.min(d, 360 - d);
    if (dd < gap) {
      gap = dd;
      best = e.key;
    }
  }
  return (Color(vivid[best]!.$1), Color(vivid[best]!.$2));
}

/// 1.18.0 gradient presets for the menu and the page bands (src/gradients.js GRADIENT_PRESETS): id, name, from, to
const gradientPresets = [
  ('sunrise', 'Sunrise', 0xFFFF7E5F, 0xFFFEB47B),
  ('ocean', 'Ocean', 0xFF2193B0, 0xFF6DD5ED),
  ('forest', 'Forest', 0xFF134E5E, 0xFF71B280),
  ('berry', 'Berry', 0xFF8E2DE2, 0xFF4A00E0),
  ('dusk', 'Dusk', 0xFF2C3E50, 0xFFFD746C),
  ('neon', 'Neon', 0xFF7F00FF, 0xFFE100FF),
];

/// A preset's two colours, each deepened until white words read on it (AA), as the web app's presetColours
(int, int)? presetColours(String id) {
  final p = gradientPresets.where((x) => x.$1 == id).firstOrNull;
  return p == null ? null : (readable(p.$3, const [0xFFFFFFFF], 0xFF000000), readable(p.$4, const [0xFFFFFFFF], 0xFF000000));
}

ThemeData buildTheme(Palette base, {String accent = '', bool vivid = false, bool meaning = false, bool tiles = false, DesignTokens? tokens, bool touch = false,
    bool crisp = false, bool shapes = false, String gradient = 'off', bool gradAccents = false, String preset = '', bool island = false, AppLook? look}) {
  vivid = vivid || (look?.vivid ?? false);
  final headingFont = look?.font, bodyFont = look?.font;
  final sizes = look?.sizes ?? const TextSizes();
  final p = withAccent(base, accent);
  // three corner sizes: chips and pills, buttons and fields, cards; small ones with Crisp corners
  var tk = (tokens ?? look?.tokens ?? const DesignTokens(radius: 18, controlRadius: 12, chipRadius: 8)).onDevice(touch: touch).copyWith(shapes: shapes);
  if (crisp) tk = tk.copyWith(radius: math.min(tk.radius, 4), controlRadius: math.min(tk.controlRadius, 3), chipRadius: math.min(tk.chipRadius, 3));
  final btn = buttonColours(p.primary, p.primary2, p.dark);
  final muted = readable(p.muted, [p.bg, p.surface, p.surface2], p.dark ? 0xFFFFFFFF : 0xFF000000);
  // brand-coloured text must also read on the backdrop the translucent panels let through
  // ... and on the tinted page itself (links such as Edit widgets sit on it)
  final behind = [p.surface, p.surface2, p.bg, if (tk.glassAlpha != null) ...tk.backdrop.map((c) => c.toARGB32())];
  final primaryText = readable(p.primary, behind, p.dark ? 0xFFFFFFFF : 0xFF000000);
  final errorColour = p.dark ? 0xFFF87171 : 0xFFB91C1C;
  // a container: a pale (dark themes: deep) tint of [c], its text deepened (lightened) until it passes AA on it
  (Color, Color) box(int c) {
    final bg = p.dark ? mix(c, 0xFF000000, .62) : mix(c, 0xFFFFFFFF, .85);
    final on = readable(p.dark ? mix(c, 0xFFFFFFFF, .6) : mix(c, 0xFF000000, .45), [bg], p.dark ? 0xFFFFFFFF : 0xFF000000);
    return (Color(bg), Color(on));
  }

  final errorBox = box(errorColour), secondaryBox = box(btn.b), tertiaryBox = box(primaryText);
  // snack bars and tooltips: dark ink on light themes, the text colour on dark ones; their text checked against it
  final inverse = p.dark ? p.text : readable(_ink(p), const [0xFFFFFFFF], 0xFF000000);
  final onInverse = readable(p.dark ? p.surface : 0xFFFFFFFF, [inverse], p.dark ? 0xFF000000 : 0xFFFFFFFF);
  final scheme = ColorScheme(
    brightness: p.dark ? Brightness.dark : Brightness.light,
    primary: Color(btn.a),
    onPrimary: Color(btn.on),
    primaryContainer: Color(p.dark ? mix(p.primary, 0xFF000000, .55) : mix(p.primary, 0xFFFFFFFF, .84)),
    onPrimaryContainer: Color(p.dark ? mix(p.primary, 0xFFFFFFFF, .25) : mix(p.primary, 0xFF000000, .35)),
    secondary: Color(btn.b),
    onSecondary: Color(btn.on),
    secondaryContainer: secondaryBox.$1,
    onSecondaryContainer: secondaryBox.$2,
    tertiary: Color(primaryText),
    onTertiary: Color(btn.on),
    tertiaryContainer: tertiaryBox.$1,
    onTertiaryContainer: tertiaryBox.$2,
    error: Color(errorColour),
    onError: Color(p.dark ? 0xFF0B1220 : 0xFFFFFFFF),
    errorContainer: errorBox.$1,
    onErrorContainer: errorBox.$2,
    inverseSurface: Color(inverse),
    onInverseSurface: Color(onInverse),
    surface: Color(p.surface),
    onSurface: Color(p.text),
    onSurfaceVariant: Color(muted),
    surfaceContainerLowest: Color(p.bg),
    surfaceContainerLow: Color(p.surface2),
    surfaceContainer: Color(p.surface2),
    surfaceContainerHigh: Color(mix(p.surface2, p.dark ? 0xFFFFFFFF : 0xFF000000, .04)),
    surfaceContainerHighest: Color(mix(p.surface2, p.dark ? 0xFFFFFFFF : 0xFF000000, .08)),
    outline: Color(p.borderStrong),
    outlineVariant: Color(p.border),
  );
  final glass = tk.glassAlpha != null && tk.hasBackdrop;
  // iOS-like grouped cards: rounded at least 14 (designs that are square or nearly so on purpose keep their corners)
  final radius = tk.radius >= 10 ? math.max(tk.radius, 14.0) : tk.radius;
  // see-through panels over the backdrop: a light veil on deep colours (Sunset), the panel colour elsewhere
  final cardColor = tk.glassAlpha != null
      ? (p.dark && tk.glassAlpha! < .3 ? Colors.white.withValues(alpha: tk.glassAlpha!) : Color(p.surface).withValues(alpha: tk.glassAlpha!))
      : Color(p.surface);
  final edge = tk.ink ?? tk.glow?.withValues(alpha: .55);
  final side = edge != null
      ? BorderSide(color: edge, width: tk.borderWidth)
      // dark cards: a lighter step above the page under a clearer hairline (2026-11-18)
      : BorderSide(color: p.dark ? Color(mix(p.border, 0xFFFFFFFF, .06)) : Color(p.border), width: tk.borderWidth);
  // figures of equal width everywhere, so amounts line up in lists and totals; headings in the design's weight and font
  const tabular = [FontFeature.tabularFigures(), FontFeature.liningFigures()]; // lining: 0 never looks like o (old-style fonts such as Playfair)
  final m3 = ThemeData(useMaterial3: true, brightness: p.dark ? Brightness.dark : Brightness.light).textTheme; // sizes are added by Theme.of
  TextStyle? tab(TextStyle? x, [FontWeight? w]) => x?.copyWith(fontFeatures: tabular, fontWeight: w ?? x.fontWeight, fontFamily: bodyFont);
  final headFamily = headingFont ?? tk.headingFamily;
  TextStyle? head(TextStyle? x, [FontWeight? w]) => tab(x, w ?? tk.headingWeight)
      ?.copyWith(fontFamily: headFamily, fontFamilyFallback: headFamily == null || headingFont != null ? null : const ['Georgia', 'Noto Serif', 'serif'], letterSpacing: tk.headingSpacing);
  TextStyle? body(TextStyle? x) => tk.textScale == 1 || x?.fontSize == null ? tab(x) : tab(x)?.copyWith(fontSize: x!.fontSize! * tk.textScale);
  // E1 (UI batch 3): one type scale, as the classic app's --t-1..5: 28 / 20 / 16 / 14 / 12 (headlineMedium and the
  // display sizes stay for the few large figures)
  TextStyle? sz(TextStyle? x, double px) => x?.copyWith(fontSize: px);
  final text = m3.copyWith(
    displaySmall: head(m3.displaySmall, FontWeight.w700),
    headlineLarge: head(m3.headlineLarge),
    headlineMedium: head(m3.headlineMedium),
    headlineSmall: sz(head(m3.headlineSmall), sizes.figure),
    titleLarge: sz(head(m3.titleLarge, tk.headingWeight == FontWeight.w800 ? FontWeight.w700 : tk.headingWeight), sizes.title),
    titleMedium: sz(tab(m3.titleMedium, FontWeight.w600), sizes.heading),
    titleSmall: sz(tab(m3.titleSmall, FontWeight.w600), sizes.body),
    bodyLarge: sz(body(m3.bodyLarge), sizes.heading * tk.textScale),
    bodyMedium: sz(body(m3.bodyMedium), sizes.body * tk.textScale),
    bodySmall: sz(body(m3.bodySmall)?.copyWith(color: Color(muted)), sizes.small * tk.textScale),
    labelLarge: sz(tab(m3.labelLarge, FontWeight.w600), 14),
    labelMedium: sz(tab(m3.labelMedium, FontWeight.w600), 12),
    labelSmall: sz(tab(m3.labelSmall), 12),
  );
  final hard = tk.hardShadow > 0;
  OutlinedBorder shapeOf(double r, [BorderSide s = BorderSide.none]) =>
      hard ? HardShadowBorder(borderRadius: BorderRadius.circular(r), side: s, offset: tk.hardShadow / 2, color: tk.ink ?? Colors.black) : RoundedRectangleBorder(borderRadius: BorderRadius.circular(r), side: s);
  final control = shapeOf(tk.controlRadius, tk.ink == null ? BorderSide.none : BorderSide(color: tk.ink!, width: tk.borderWidth));
  final label = text.labelLarge;
  // the main buttons are a gradient of the two brand colours on the gradient looks (iOS / GNOME style), flat when disabled
  final gradientFill = !(glass || gradAccents)
      ? null
      : (BuildContext _, Set<WidgetState> st, Widget? child) => st.contains(WidgetState.disabled)
          ? child!
          : DecoratedBox(
              decoration: BoxDecoration(gradient: LinearGradient(colors: [Color(btn.a), Color(btn.b)], begin: Alignment.topLeft, end: Alignment.bottomRight)),
              child: child,
            );
  final tap = tk.tapTarget;
  // buttons and figures by what they mean (meaning.dart); High contrast keeps its own look
  final coded = (meaning || tiles) && !base.id.startsWith('high-contrast');
  // the readable shade of the theme's colour: a lime ring on white can't be seen
  final focusRing = tk.glow ?? scheme.tertiary;
  OutlineInputBorder field(Color c, [double w = 1]) => OutlineInputBorder(borderRadius: BorderRadius.circular(tk.controlRadius), borderSide: BorderSide(color: c, width: w));
  final fieldEdge = tk.ink ?? Color(p.borderStrong);
  return ThemeData(
    useMaterial3: true,
    fontFamily: bodyFont,
    colorScheme: scheme,
    // a finger needs room (Android); a mouse is precise (Windows)
    visualDensity: tk.touch ? VisualDensity.standard : const VisualDensity(horizontal: 0, vertical: -.5),
    materialTapTargetSize: tk.touch ? MaterialTapTargetSize.padded : MaterialTapTargetSize.shrinkWrap,
    // 1.17.0 gradients (src/gradients.js): Soft or Bold glows of the theme's own colours behind the pages
    extensions: [LookLevel(vivid: vivid), tk.copyWith(backdrop: tk.backdrop,
        // 1.18.0: a preset paints the menu and the page bands (white words on it, AA)
        sidebarFill: presetColours(preset) == null ? null : [Color(presetColours(preset)!.$1), Color(presetColours(preset)!.$2)],
        heroBand: presetColours(preset) == null ? null : [Color(presetColours(preset)!.$1), Color(presetColours(preset)!.$2)],
        glows: gradient == 'off' ? tk.glows : [
          Color(p.primary).withValues(alpha: gradient == 'bold' ? .34 : .16),
          Color(p.glossy != null ? p.glossy!.kpi[6] : p.primary2).withValues(alpha: gradient == 'bold' ? .30 : .14),
          Color(p.glossy != null ? p.glossy!.kpi[18] : p.primary2).withValues(alpha: gradient == 'bold' ? .16 : .07),
        ]), sideColorsOf(p), tonesOf(p), ?look,
        if (coded) Coded(meaning: meaning, tiles: tiles, surface: p.surface, text: p.text, border: p.border, dark: p.dark), if (p.glossy != null) p.glossy!],
    scaffoldBackgroundColor: Color(p.bg),
    dividerColor: Color(p.border),
    cardTheme: CardThemeData(
      color: cardColor,
      surfaceTintColor: Colors.transparent,
      // a soft shadow under light cards (iOS), none on dark ones
      elevation: tk.softShadow != null ? 8 : tk.glow != null && !hard ? 2 : hard || p.dark ? 0 : 1.5,
      shadowColor: tk.softShadow ?? tk.glow ?? const Color(0x330F172A),
      // a hard shadow needs room beside the card
      margin: hard ? EdgeInsets.fromLTRB(4, 4, 4 + tk.hardShadow, 4 + tk.hardShadow) : null,
      shape: shapeOf(radius, side),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: glass ? Color(p.surface).withValues(alpha: p.dark ? .55 : .62) : Color(p.surface),
      foregroundColor: Color(p.text),
      surfaceTintColor: Colors.transparent,
      scrolledUnderElevation: 0,
      shape: Border(bottom: BorderSide(color: tk.ink ?? (glass ? Color(p.border).withValues(alpha: .5) : Color(p.border)), width: tk.ink != null ? tk.borderWidth : 1)),
      titleTextStyle: text.titleLarge?.copyWith(fontSize: 20, color: Color(p.text)),
    ),
    textTheme: text,
    // one look for every text field: outlined, lightly filled, the label always readable, errors in the error colour
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: glass ? cardColor : Color(p.dark ? p.surface2 : p.surface),
      contentPadding: EdgeInsets.symmetric(horizontal: 14, vertical: ((tap - 20) / 2).clamp(12, 22)),
      border: field(fieldEdge, tk.borderWidth),
      enabledBorder: field(fieldEdge, tk.borderWidth),
      focusedBorder: field(focusRing, tk.borderWidth + 1),
      errorBorder: field(scheme.error),
      focusedErrorBorder: field(scheme.error, 2),
      disabledBorder: field(Color(p.border)),
      labelStyle: TextStyle(color: Color(muted)),
      floatingLabelStyle: TextStyle(color: Color(primaryText), fontWeight: FontWeight.w600),
      hintStyle: TextStyle(color: Color(muted)),
      prefixIconColor: Color(muted),
      suffixIconColor: Color(muted),
    ),
    // every button at least the device's tap target (44 px with a mouse, 48 dp with a finger, 64 for Target Tap)
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: Size(64, tap), shape: control, textStyle: label,
        backgroundBuilder: coded && meaning ? codedBackground(filled: true, shape: control, or: gradientFill) : gradientFill, foregroundBuilder: coded && meaning ? codedForeground(filled: true) : null,
        elevation: tk.glow != null ? 3 : null, shadowColor: tk.glow)),
    elevatedButtonTheme: ElevatedButtonThemeData(style: ElevatedButton.styleFrom(minimumSize: Size(64, tap), shape: control, textStyle: label)),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(minimumSize: Size(64, tap), shape: control, textStyle: label,
          backgroundBuilder: coded && meaning ? codedBackground(filled: false, shape: control) : null, foregroundBuilder: coded && meaning ? codedForeground(filled: false) : null, foregroundColor: tk.ink ?? Color(p.text), backgroundColor: tk.ink == null ? Color(p.surface) : null, side: BorderSide(color: tk.ink ?? tk.glow?.withValues(alpha: .6) ?? Color(p.borderStrong), width: tk.borderWidth)),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(minimumSize: Size(48, tap), shape: shapeOf(tk.controlRadius), textStyle: label, foregroundColor: Color(primaryText))),
    // E4: on a touch screen every icon button is a full finger's target (48 px)
    iconButtonTheme: IconButtonThemeData(style: IconButton.styleFrom(minimumSize: tk.touch ? Size(tap, tap) : Size(tap - 4, tap - 4))),
    // segmented controls (iOS): a soft grey groove, the chosen segment lifted in the panel colour
    // tabs that fit (the owner's request, 2026-11-15): no tick taking room in the chosen segment, tighter padding, one
    // line of text
    // React's .tabs: one panel-coloured strip under a hairline, the chosen tab a soft grey with bold text in the text colour
    segmentedButtonTheme: SegmentedButtonThemeData(selectedIcon: const SizedBox.shrink(), style: SegmentedButton.styleFrom(minimumSize: Size(48, tap), padding: const EdgeInsets.symmetric(horizontal: 12), shape: control,
        side: BorderSide(color: tk.ink ?? Color(p.border), width: tk.borderWidth),
        backgroundColor: Color(p.surface), foregroundColor: Color(muted), selectedBackgroundColor: Color(mix(p.surface, p.text, p.dark ? .10 : .045)), selectedForegroundColor: Color(p.text),
        textStyle: label?.copyWith(fontWeight: FontWeight.w600))),
    chipTheme: ChipThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(tk.chipRadius)),
      padding: EdgeInsets.symmetric(horizontal: 8, vertical: ((tap - 36) / 2).clamp(4, 14)),
      // the chosen chip (payment method, filter) stands out by its border as well as its fill
      side: WidgetStateBorderSide.resolveWith((st) => BorderSide(
          color: st.contains(WidgetState.selected) ? focusRing : (tk.ink ?? Color(p.borderStrong)),
          width: st.contains(WidgetState.selected) ? tk.borderWidth + .5 : tk.borderWidth)),
      labelStyle: text.labelLarge?.copyWith(color: Color(p.text)),
      selectedColor: scheme.primaryContainer,
      checkmarkColor: scheme.onPrimaryContainer,
      showCheckmark: false, // React's filter tabs: the chosen one is filled, no tick
      elevation: 0,
      selectedShadowColor: tk.glow,
      pressElevation: tk.glow != null ? 4 : null,
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Color(p.surface),
      surfaceTintColor: Colors.transparent,
      // React's .modal: 20 px corners under a hairline, an 18 px bold title
      shape: shapeOf(radius + (radius == 0 ? 0 : 2), BorderSide(color: tk.ink ?? Color(p.border), width: tk.borderWidth)),
      titleTextStyle: text.titleLarge?.copyWith(fontSize: 18, fontWeight: FontWeight.w700, color: Color(p.text)),
    ),
    // sheets rise from the bottom with rounded top corners and a grab handle (iOS)
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: Color(p.surface), surfaceTintColor: Colors.transparent, showDragHandle: true,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(radius == 0 ? 0 : math.max(radius, 16))))),
    // switches as iOS draws them: a white knob on a track of the brand colour (off: a soft grey), no outline
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.disabled) ? Color(p.dark ? 0xFF6B7280 : 0xFFF1F5F9) : Colors.white),
      trackColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? scheme.primary.withValues(alpha: st.contains(WidgetState.disabled) ? .4 : 1) : scheme.surfaceContainerHighest),
      trackOutlineColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? Colors.transparent : Color(p.borderStrong)),
      thumbIcon: const WidgetStatePropertyAll(null),
    ),
    popupMenuTheme: PopupMenuThemeData(color: Color(p.surface), surfaceTintColor: Colors.transparent, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(tk.controlRadius), side: BorderSide(color: tk.ink ?? Color(p.border), width: tk.borderWidth))),
    menuTheme: MenuThemeData(style: MenuStyle(backgroundColor: WidgetStatePropertyAll(Color(p.surface)), surfaceTintColor: const WidgetStatePropertyAll(Colors.transparent))),
    // 1.18.0 Dynamic Island (behaviour.dart): messages in a black pill
    snackBarTheme: island
        ? SnackBarThemeData(
            behavior: SnackBarBehavior.floating,
            width: tk.touch ? null : 460,
            backgroundColor: Colors.black,
            elevation: 10,
            contentTextStyle: text.bodyMedium?.copyWith(color: Colors.white, fontWeight: FontWeight.w600),
            actionTextColor: Color(readable(mix(p.primary, 0xFFFFFFFF, .45), const [0xFF000000], 0xFFFFFFFF)),
            shape: const StadiumBorder(),
          )
        : SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      width: tk.touch ? null : 520,
      backgroundColor: Color(p.dark ? mix(p.surface2, 0xFFFFFFFF, .12) : _ink(p)),
      contentTextStyle: text.bodyMedium?.copyWith(color: Colors.white),
      actionTextColor: Color(p.dark ? p.primary : mix(p.primary, 0xFFFFFFFF, .45)),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(tk.controlRadius)),
    ),
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(color: Color(p.dark ? mix(p.surface2, 0xFFFFFFFF, .15) : _ink(p)), borderRadius: BorderRadius.circular(6)),
      textStyle: text.bodySmall?.copyWith(color: Colors.white),
      waitDuration: const Duration(milliseconds: 400),
    ),
    listTileTheme: ListTileThemeData(iconColor: Color(muted), selectedColor: scheme.onPrimaryContainer, selectedTileColor: scheme.primaryContainer, minTileHeight: tk.touch || tap > 48 ? tap + 4 : null),
    dividerTheme: DividerThemeData(color: tk.ink ?? Color(p.border), space: 1, thickness: tk.ink != null ? tk.borderWidth / 2 : 1),
    checkboxTheme: CheckboxThemeData(shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(tk.radius == 0 ? 0 : 4))),
    // a clear ring around whatever the keyboard is on (Tab / arrow keys at the till)
    // a clear ring in the theme's colour (2026-11-18)
    focusColor: focusRing.withValues(alpha: p.dark ? .32 : .22),
    scrollbarTheme: ScrollbarThemeData(radius: const Radius.circular(8), thickness: WidgetStatePropertyAll(tk.touch ? 4 : 8), thumbColor: WidgetStatePropertyAll(Color(p.borderStrong))),
  );
}
