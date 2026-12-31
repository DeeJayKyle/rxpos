// Today's colour themes (src/themes.ts): each is three colours (main, second, accent) and every shade the app uses is
// worked out from them by the same rules, so both apps show the same colours. Proved by the shared cases (area `themes`).
import 'themes.dart';

const _ink = 0xFF0B1220, _white = 0xFFFFFFFF, _black = 0xFF000000;
int _alpha(int c, double a) => (a * 255).round() << 24 | c & 0xFFFFFF;

double? _hueOf(int c) {
  final r = (c >> 16 & 255) / 255, g = (c >> 8 & 255) / 255, b = (c & 255) / 255;
  final mx = [r, g, b].reduce((x, y) => x > y ? x : y), mn = [r, g, b].reduce((x, y) => x < y ? x : y), d = mx - mn;
  if (d < 0.08) return null;
  final x = mx == r ? ((g - b) / d).remainder(6) : mx == g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (x * 60 + 360).remainder(360);
}

double _hueGap(double? a, double? b) => a == null || b == null ? 180 : ((a - b + 540).remainder(360) - 180).abs();

/// A theme from its colours: [c1] strong (buttons, headings), [c2] the soft page tint, [side] the menu
Palette _duo(String id, String name, String group, {required int c1, required int c2, required int side, required int pill, required List<int> kpi, required List<int> series,
    required List<int> trio, bool dark = false, int? page, int? card, int? soft, int? line, int? ink, int? quiet, int? side2, int? sideText, String inspired = '', bool extra = false}) {
  final lightSide = lightMenu(side);
  if (!lightSide) side = readable(side, [_white], _black); // a coloured menu with white words, deepened just enough
  final text = ink ?? (dark ? mix(c2, _white, .9) : mix(c1, _black, .84));
  final bg = page ?? (dark ? c2 : mix(c2, _white, .6));
  final surface = card ?? (dark ? mix(c2, _white, .08) : _white);
  final surface2 = soft ?? (dark ? mix(card ?? mix(c2, _white, .08), _white, .06) : mix(c2, _white, .5));
  final sidebar = side, primary = c1;
  final menuText = sideText ?? (lightSide ? mix(side, _black, .78) : luminance(side) > .03 ? _white : null);

  // status and the shades of the theme's own colour, readable on the page, the cards and their soft pills
  final toward = dark ? _white : _black;
  final on = [surface, surface2, bg, dark ? mix(surface, primary, .26) : mix(primary, _white, .74)];
  int shade(double t) => readable(mix(primary, dark ? _white : _black, t), on, toward);
  int status(int light, int night, double a) => readable(dark ? night : light, [...on, if (!dark) mix(light, _white, 1 - a)], toward);
  final own = contrast(primary, sidebar) >= 1.3, two = own ? sidebar : series[1];
  final hues = [
    for (final h in own
        ? [primary, sidebar, mix(primary, _black, .3), mix(sidebar, primary, .5), mix(primary, _black, .15), mix(sidebar, _black, .2), mix(primary, _black, .45), mix(primary, sidebar, .3)]
        : [primary, two, mix(primary, _black, .3), mix(two, _black, .35), mix(primary, _white, .2), mix(two, _black, .2), mix(primary, _black, .45), mix(two, _black, .5)])
      readable(h, [_white], _black),
  ];
  for (final (i, s) in series.indexed) {
    hues[i] = readable(s, [_white], _black);
  }
  final pillOn = contrast(_white, pill) >= contrast(_ink, pill) ? _white : _ink;

  // the four figure cards, the welcome banner and the menu's glow
  final cards = <int>[];
  for (final h in kpi) {
    final b = buttonColours(h, mix(h, _black, .28), dark);
    cards.addAll([b.a, b.b, b.on, b.on, _alpha(b.on == _white ? _white : _black, .18), b.on]);
  }
  final hero = buttonColours(sidebar, mix(primary, sidebar, dark ? .35 : .15), dark);
  return Palette(id, name, dark,
      bg: bg, surface: surface, surface2: surface2,
      border: line ?? (dark ? _alpha(_white, .14) : _alpha(mix(c1, _black, .4), .12)),
      borderStrong: dark ? _alpha(_white, .2) : _alpha(mix(c1, _black, .4), .24),
      text: text, muted: quiet ?? (dark ? mix(text, c2, .38) : mix(text, _white, .4)),
      primary: primary, primary2: mix(c1, _black, .14), sidebar: sidebar, sidebar2: side2 ?? mix(side, _black, lightSide ? .06 : .14), sidebarText: menuText,
      flat: true, inspired: inspired, group: group, extra: extra, trio: trio,
      duo: Duo(ok: status(0xFF047857, 0xFF34D399, .14), warn: status(0xFFB45309, 0xFFFBBF24, .18), danger: status(0xFFBE123C, 0xFFF87171, .16), info: shade(.12), violet: shade(.2),
          pill: readable(pill, [pillOn], pillOn == _white ? _black : _white), pillOn: pillOn,
          logo2: sidebar != primary && !lightMenu(sidebar) ? sidebar : mix(primary, _black, .35), rowTint: 3, headTint: 10, hues: hues),
      glossy: Glossy(kpi: cards, hero: [hero.a, hero.b, hero.on], sideTop: readable(mix(sidebar, primary, .28), [menuText ?? _white], _black), sideBottom: mix(sidebar, _black, .35),
          chartLine: readable(kpi[3], [surface, surface2], toward)));
}

/// Every theme is three colours: [main] the menu, the main button and the first figure card; [second] the open page on
/// the menu and the second card; [accent] highlights and the third card. Dark themes lead with the second colour.
Palette _trio(String id, String name, String group, int main, int second, int accent, {bool leadSecond = false, bool dark = false, int? c2, int? page, int? card, int? soft, int? line, int? ink,
    int? quiet, int? side, int? side2, int? sideText, String inspired = '', bool extra = false}) {
  final lead = dark ? (luminance(second) < .05 ? accent : second) : leadSecond ? second : main;
  final first = dark ? mix(main, second, .3) : main;
  return _duo(id, name, group, dark: dark, extra: extra, inspired: inspired, trio: [main, second, accent],
      c1: lead, c2: c2 ?? (dark ? mix(main, _black, luminance(main) > .2 ? .88 : .55) : mix(second, _white, .86)), side: side ?? main, series: [second, accent],
      pill: readable(second, [side ?? main], lightMenu(side ?? main) ? _black : _white, 3), kpi: [first, second, accent, first],
      page: page, card: card, soft: soft, line: line, ink: ink, quiet: quiet, side2: side2, sideText: sideText);
}

/// The colour the Brand colour theme starts with, until the pharmacy sets its own
const brandDefault = 0xFF16A34A;
Palette _brand(int c) => _trio('brand', 'Brand colour', 'Multi-colour', mix(c, _black, .6), c, _hueGap(_hueOf(c), _hueOf(0xFFF59E0B)) < 45 ? 0xFF0EA5E9 : 0xFFF59E0B,
    leadSecond: true, c2: mix(c, _white, .88), inspired: 'The pharmacy\'s own colour (Settings)', extra: true);

/// The colour collection: id, name, core colours (strong, accent, gold), light tones, dark tones; the tones are page, card,
/// soft card, border, text, muted, menu, menu 2, menu text
const _proLooks = <(String, String, List<int>, List<int>, List<int>)>[
  ('pro', 'RxPos Pro', [0xFF142544, 0xFF14B8A6, 0xFFE8B86D], [0xFFF6F8FC, 0xFFFFFFFF, 0xFFF1F5FA, 0xFFDDE5EF, 0xFF142033, 0xFF526177, 0xFF142544, 0xFF1C3153, 0xFFD7E2F2], [0xFF0F1D33, 0xFF142544, 0xFF192D4A, 0xFF293B57, 0xFFF1F5FA, 0xFFAAB7C9, 0xFF0A1629, 0xFF10203A, 0xFFCAD6E7]),
  ('cobalt-horizon', 'Cobalt Horizon', [0xFF1D3E8A, 0xFF55B6DA, 0xFFF4A36B], [0xFFF4F7FC, 0xFFFFFFFF, 0xFFEEF3FA, 0xFFDCE5F1, 0xFF142033, 0xFF526177, 0xFF1D3E8A, 0xFF284D9E, 0xFFE2EAFA], [0xFF102855, 0xFF17366F, 0xFF20417F, 0xFF304F88, 0xFFF2F6FC, 0xFFB5C5E0, 0xFF0B1F47, 0xFF142D60, 0xFFD9E5FA]),
  ('botanical-atelier', 'Botanical Atelier', [0xFF164E46, 0xFFA2C9AF, 0xFFD58C62], [0xFFF4F8F5, 0xFFFFFFFF, 0xFFEDF4EF, 0xFFDCE9DF, 0xFF14251F, 0xFF52665C, 0xFF164E46, 0xFF20635A, 0xFFDCEFE7], [0xFF0C302B, 0xFF103D37, 0xFF174B43, 0xFF285B52, 0xFFF0F7F2, 0xFFB7CFC2, 0xFF082822, 0xFF0E3831, 0xFFD5E9DE]),
  ('violet-current', 'Violet Current', [0xFF382462, 0xFFA69BF0, 0xFF68DDBB], [0xFFF7F5FC, 0xFFFFFFFF, 0xFFF0EDFA, 0xFFE3DDF0, 0xFF211A32, 0xFF5B536E, 0xFF382462, 0xFF49347B, 0xFFEAE3FF], [0xFF20133A, 0xFF2A1A4D, 0xFF382462, 0xFF49356D, 0xFFF5F2FC, 0xFFC2B9D7, 0xFF190F30, 0xFF251741, 0xFFE4DDF5]),
  ('bordeaux-studio', 'Bordeaux Studio', [0xFF60283F, 0xFFE8A8B4, 0xFF9DC8D7], [0xFFFAF5F7, 0xFFFFFFFF, 0xFFF4EDF0, 0xFFEBDDE3, 0xFF2C1B23, 0xFF66535B, 0xFF60283F, 0xFF713B53, 0xFFF5E3E8], [0xFF351422, 0xFF4B1D30, 0xFF60283F, 0xFF713A52, 0xFFFAF1F4, 0xFFD0B5C0, 0xFF2A101C, 0xFF3D1728, 0xFFEEDBE3]),
];

Palette _pro((String, String, List<int>, List<int>, List<int>) f, bool dark, {bool extra = false}) {
  final (id, name, [c1, acc, gold], lt, dk) = f;
  final [page, card, soft, line, ink, quiet, side, side2, sideText] = dark ? dk : lt;
  final lead = dark ? readable(acc, [card, page], _white, 3) : c1, first = c1 == lead ? c1 : mix(c1, _white, .25);
  return _duo(dark ? '$id-dark' : id, dark ? '$name (dark)' : name, 'Clinic', dark: dark, extra: extra, trio: [c1, acc, gold],
      c1: lead, c2: dark ? page : mix(page, c1, .08), page: page, card: card, soft: soft, line: line, ink: ink, quiet: quiet, side: side, side2: side2, sideText: sideText,
      pill: readable(acc, [side], _white, 3), series: [acc, gold], kpi: [first, readable(acc, [_white], _black, 3), gold, first],
      inspired: dark ? 'The dark tones of $name' : id == 'pro' ? 'Deep navy, teal and gold on a cool blue-grey page: the RxPos Pro look' : 'From the RxPos Pro colour collection');
}

/// The themes, in the menu's order; the ones after RxPos Pro are extras the RxPOS owner allows a pharmacy.
final palettes = <Palette>[
  _trio('mint-teal', 'Light', 'Clinic', 0xFF0B2A2C, 0xFF0D7F74, 0xFFF2A65A, leadSecond: true, c2: 0xFFBBDCD7, inspired: 'A deep teal menu, teal and warm amber on a pale mint page: the RxPOS look'),
  _trio('navy-teal', 'Dark', 'Clinic', 0xFF142544, 0xFF14B8A6, 0xFFE8B86D, dark: true, c2: 0xFF0F1D33, page: 0xFF0F1D33, card: 0xFF142544, soft: 0xFF192D4A, line: 0xFF293B57, ink: 0xFFF1F5FA, quiet: 0xFFAAB7C9, side: 0xFF0A1629, side2: 0xFF10203A, sideText: 0xFFCAD6E7, inspired: 'Deep navy, teal and gold, easy on the eyes at night'),
  _trio('high-contrast', 'High contrast', 'Clinic', 0xFF000000, 0xFF0036A8, 0xFFB45309, c2: 0xFFFFFFFF, line: 0xFF3A3A3A, ink: 0xFF000000, inspired: 'Black, strong blue and deep amber on white with strong borders: easiest to read in bright light'),
  for (final (i, l) in _proLooks.indexed) _pro(l, false, extra: i > 0),
  _trio('pharmacy-blue', 'Pharmacy Blue', 'Blues', 0xFF0B2A5C, 0xFF2563EB, 0xFFF59E0B, inspired: 'Deep blue, bright blue and amber', extra: true),
  _trio('pharmacy-green', 'Pharmacy Green', 'Greens & Teals', 0xFF0B3D24, 0xFF16A34A, 0xFFF59E0B, inspired: 'Deep green, green and amber', extra: true),
  _trio('royal-purple', 'Royal Purple', 'Purples', 0xFF1E1433, 0xFF6D4AE8, 0xFFF5B841, inspired: 'Deep purple, violet and gold', extra: true),
  _trio('sandstone-terracotta', 'Sandstone & Terracotta', 'Warm', 0xFF44403C, 0xFFEA580C, 0xFF0D9488, c2: 0xFFF5F3EF, ink: 0xFF292524, inspired: 'Espresso, terracotta and teal on a sandstone page', extra: true),
  _trio('midnight-blue', 'Midnight Blue', 'Dark', 0xFF0A1A33, 0xFF60A5FA, 0xFFFBBF24, dark: true, c2: 0xFF0B1324, inspired: 'Night blue, bright blue and amber', extra: true),
  _trio('pharmacy-night', 'Pharmacy Night', 'Dark', 0xFF0A2A1A, 0xFF22C55E, 0xFFFBBF24, dark: true, c2: 0xFF06130D, inspired: 'Deep green, green and amber at night', extra: true),
  _trio('twilight-violet', 'Twilight Violet', 'Dark', 0xFF2E1F5E, 0xFF8B5CF6, 0xFFEC4899, dark: true, c2: 0xFF13111C, card: 0xFF1E1B2E, inspired: 'Twilight indigo, soft violet and pink', extra: true),
  _trio('graphite-amber', 'Graphite Amber', 'Dark', 0xFF24242C, 0xFFFBBF24, 0xFF38BDF8, dark: true, c2: 0xFF16161B, inspired: 'Graphite, amber and sky blue', extra: true),
  _trio('mono-scarlet', 'Monochrome & Scarlet', 'Neutral & Lime', 0xFF18181B, 0xFF71717A, 0xFFEF4444, c2: 0xFFFAFAFA, inspired: 'Black, grey and scarlet', extra: true),
  _trio('graphite-lime', 'Graphite & Lime', 'Dark', 0xFF14161C, 0xFFB6FF2E, 0xFFA78BFA, dark: true, c2: 0xFF1A1D24, card: 0xFF23262F, ink: 0xFFF8FAFC, inspired: 'Graphite, high-visibility lime and lilac', extra: true),
  _brand(brandDefault),
  _trio('cool-crisp', 'Cool & Crisp', 'Multi-colour', 0xFF0F172A, 0xFF3B82F6, 0xFF14B8A6, c2: 0xFFF8FAFC, inspired: 'Slate, blue and teal on a light shell', extra: true),
  _trio('royal-iris-butter', 'Royal Iris & Butter', 'Purples', 0xFF3A0CA3, 0xFF9D8CFF, 0xFFE0C400, c2: 0xFFFFFFFF, line: 0xFFE5E7EB, ink: 0xFF111827, inspired: 'Royal iris, lilac and butter yellow', extra: true),
  _trio('vibrant-neon', 'Vibrant Neon', 'Multi-colour', 0xFF0B1222, 0xFF22D3EE, 0xFFF472B6, dark: true, c2: 0xFF0F172A, inspired: 'Dark shell, cyan and pink', extra: true),
  _trio('electric-blue', 'Electric Blue', 'Blues', 0xFF2A1F9E, 0xFF0A4DFF, 0xFFFF7A59, inspired: 'Deep indigo, electric blue and coral', extra: true),
  _trio('sky-blue', 'Sky Blue', 'Blues', 0xFF0C4A6E, 0xFF38BDF8, 0xFFFBBF24, inspired: 'Deep navy, sky blue and sun yellow', extra: true),
  _trio('ocean-cyan', 'Ocean Cyan', 'Blues', 0xFF0B2530, 0xFF06B6D4, 0xFFF472B6, inspired: 'Deep ocean, cyan and coral pink', extra: true),
  _trio('steel-blue', 'Steel Blue', 'Blues', 0xFF334155, 0xFF4F7CAC, 0xFFD4A373, inspired: 'Slate, steel blue and sand: calm for long shifts', extra: true),
  _trio('navy-sky', 'Midnight Navy & Sky', 'Blues', 0xFF103766, 0xFF38BDF8, 0xFFF97316, inspired: 'Midnight navy, sky blue and orange', extra: true),
  _trio('emerald-mint', 'Emerald Mint', 'Greens & Teals', 0xFF0B221A, 0xFF10B981, 0xFFA78BFA, inspired: 'Deep green, emerald and lilac', extra: true),
  _trio('sage', 'Sage', 'Greens & Teals', 0xFF3D5A45, 0xFF8FBF9F, 0xFFC9823F, inspired: 'Deep sage, soft sage and copper', extra: true),
  _trio('mist-teal-lilac', 'Mist Gray, Teal & Lilac', 'Greens & Teals', 0xFF134E4A, 0xFF14B8A6, 0xFF818CF8, c2: 0xFFF3F4F6, inspired: 'Deep teal, teal and lilac on a mist page', extra: true),
  _trio('pharmacy-purple', 'Pharmacy Purple', 'Purples', 0xFF2A1257, 0xFF7C3AED, 0xFF22C55E, inspired: 'Deep purple, purple and green', extra: true),
  _trio('alabaster-indigo-coral', 'Alabaster, Indigo & Coral', 'Purples', 0xFF1E1B4B, 0xFF4F46E5, 0xFFFF4D6B, c2: 0xFFFAF9F6, inspired: 'Deep indigo, indigo and coral on an alabaster page', extra: true),
  _trio('pharmacy-amber', 'Pharmacy Amber', 'Warm', 0xFF3B2606, 0xFFF59E0B, 0xFF0EA5E9, inspired: 'Deep brown, amber and sky blue', extra: true),
  _trio('ubuntu-yaru', 'Ubuntu Yaru', 'Warm', 0xFF2C001E, 0xFFE95420, 0xFFAEA79F, c2: 0xFFF7F2F0, inspired: 'Aubergine, Ubuntu orange and warm grey (pairs with the Ubuntu style)', extra: true),
  _trio('night-lime', 'Lime on Charcoal', 'Neutral & Lime', 0xFF1F1F2A, 0xFFC8F169, 0xFF7DD3FC, leadSecond: true, c2: 0xFFF4F4F0, inspired: 'Charcoal, lime and sky blue: lime buttons with dark words', extra: true),
  _trio('charcoal-lime', 'Charcoal on Lime', 'Neutral & Lime', 0xFFC8F169, 0xFF1F1F2A, 0xFFF97316, leadSecond: true, c2: 0xFFEEF7D6, sideText: 0xFF1F1F2A, inspired: 'Lime menu, charcoal and orange', extra: true),
  _trio('terminal', 'Terminal', 'Dark', 0xFF0A3D14, 0xFF33FF66, 0xFFFFB000, dark: true, c2: 0xFF050805, card: 0xFF0A120A, ink: 0xFFC8FFD4, side: 0xFF000000, inspired: 'Green on black, amber highlights, fixed-width type, a blinking caret (1.17.0)', extra: true),
  _trio('neon-indigo', 'Neon Indigo', 'Multi-colour', 0xFF1C1959, 0xFF8B7DFF, 0xFF5CCFE6, dark: true, c2: 0xFF17144D, card: 0xFF221E66, inspired: 'Deep indigo, neon violet and cyan', extra: true),
];

/// Every light theme's dark twin, made from its own colours: Dark keeps the pharmacy's colours at night
Palette _twin(Palette p) {
  final look = _proLooks.where((l) => l.$1 == p.id).firstOrNull;
  if (look != null) return _pro(look, true);
  final [a, b, c] = p.trio;
  return _trio('${p.id}-dark', '${p.name} (dark)', p.group, a, b, c, dark: true, sideText: p.id == 'charcoal-lime' ? p.sidebarText : null, inspired: 'The dark twin of ${p.name}');
}

final paletteTwins = <Palette>[for (final p in palettes) if (!p.dark) _twin(p)];

/// The Brand colour theme (and its dark twin) in the pharmacy's own colour ("#rrggbb"; anything else: RxPOS green)
void setBrandColor(String hex) {
  final c = RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(hex) ? 0xFF000000 | int.parse(hex.substring(1), radix: 16) : brandDefault;
  final at = palettes.indexWhere((p) => p.id == 'brand');
  if (palettes[at].trio[1] == c) return;
  palettes[at] = _brand(c);
  paletteTwins[paletteTwins.indexWhere((p) => p.id == 'brand-dark')] = _twin(palettes[at]);
}
