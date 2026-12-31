// Colour themes (src/themes.js): the 41 palettes in six sets (twelve dark; a glossy theme in each set, the Multi-colour set all glossy, since 1.15.0), readable everywhere (WCAG AA), the owner's choice, light / dark.
import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/theme/theme_choice.dart';
import 'package:rxpos/core/theme/themes.dart';

int argb(Color c) => c.toARGB32();

void main() {
  test('the 38 themes in eight sets, every one readable with every accent', () {
    expect(palettes, hasLength(38));
    expect(palettes.where((p) => p.dark), hasLength(9));
    expect(palettes.where((p) => p.group == 'Dark').every((p) => p.dark), isTrue);
    expect((paletteById('forest-green').id, paletteById('amber-gold').id, paletteById('lavender').id), ('pharmacy-green', 'pharmacy-amber', 'royal-purple'), reason: 'merged look-alikes open as the theme they joined');
    expect(paletteGroups, hasLength(8));
    expect(paletteGroups.every((g) => palettes.where((p) => p.group == g).length >= 3 && palettes.where((p) => p.group == g).length <= 9), isTrue);
    expect(palettes.every((p) => paletteGroups.contains(p.group) && p.duo != null), isTrue);
    // a retired theme opens as the kept one closest to it (the same map as src/themes.js RETIRED)
    expect((paletteById('tokyo-night').id, paletteById('mint').id, paletteById('light').id, paletteById('daylight-clinical').id, paletteById('oled').id),
        ('navy-teal', 'emerald-mint', 'mint-teal', 'mint-teal', 'navy-teal'));
    for (final p in [...palettes, ...paletteTwins]) {
      for (final a in ['', for (final x in accents) x.$1]) {
        final t = buildTheme(p, accent: a).colorScheme;
        expect(contrast(argb(t.onPrimary), argb(t.primary)), greaterThanOrEqualTo(4.5), reason: '${p.id} $a button');
        expect(contrast(argb(t.onSurfaceVariant), argb(t.surface)), greaterThanOrEqualTo(4.5), reason: '${p.id} muted text');
        expect(contrast(argb(t.tertiary), argb(t.surface)), greaterThanOrEqualTo(4.5), reason: '${p.id} links');
      }
    }
  });

  test('every theme is glossy (1.15.0): its figure cards, banner and menu read at AA', () {
    expect(palettes.every((p) => p.glossy != null), isTrue);
    for (final p in palettes.where((p) => p.glossy != null)) {
      final g = p.glossy!;
      expect(g.kpi, hasLength(24));
      for (var i = 0; i < 4; i++) {
        final c = g.card(i);
        for (final bg in [c.a, c.b]) {
          expect(contrast(argb(c.on), argb(bg)), greaterThanOrEqualTo(4.5), reason: '${p.id} card $i words');
          expect(contrast(argb(c.sub), argb(bg)), greaterThanOrEqualTo(4.5), reason: '${p.id} card $i line');
        }
      }
      for (final bg in [g.hero[0], g.hero[1]]) {
        expect(contrast(g.hero[2], bg), greaterThanOrEqualTo(4.5), reason: '${p.id} banner');
      }
      final t = buildTheme(p);
      expect(t.extension<Glossy>(), isNotNull);
      final side = t.extension<SideColors>()!;
      expect(contrast(argb(side.text), argb(side.top)), greaterThanOrEqualTo(4.5), reason: '${p.id} menu top');
    }
  });

  test('1.17.0: a dark twin for every light theme, readable; Dark moves to it and Light back; the gradient', () {
    expect(paletteTwins.length, palettes.where((p) => !p.dark).length);
    expect(paletteTwins.every((p) => p.dark && p.id.endsWith('-dark') && palettes.any((x) => '${x.id}-dark' == p.id && x.group == p.group)), isTrue);
    expect((twinOf('pharmacy-green', true), twinOf('pharmacy-green-dark', false), twinOf('navy-teal', false)), ('pharmacy-green-dark', 'pharmacy-green', null));
    for (final p in paletteTwins) {
      final t = buildTheme(p).colorScheme;
      expect(contrast(argb(t.onPrimary), argb(t.primary)), greaterThanOrEqualTo(4.5), reason: '${p.id} button');
      expect(contrast(argb(t.onSurfaceVariant), argb(t.surface)), greaterThanOrEqualTo(4.5), reason: '${p.id} muted text');
    }
    expect(buildTheme(paletteById('mint-teal'), gradient: 'bold').extension<DesignTokens>()!.glows, hasLength(3));
    expect(Look.parse('{"theme":"pharmacy-green-dark","gradient":"soft"}').theme, 'pharmacy-green-dark');
    expect(Look.parse('{"theme":"pharmacy-green-dark","gradient":"soft"}').gradient, 'soft');
  });

  test('containers and the inverse surface (snack bars) are readable at AA in every theme, light and dark', () {
    for (final p in palettes) {
      final t = buildTheme(p).colorScheme;
      for (final (name, on, bg) in [
        ('error', t.onErrorContainer, t.errorContainer),
        ('secondary', t.onSecondaryContainer, t.secondaryContainer),
        ('tertiary', t.onTertiaryContainer, t.tertiaryContainer),
        ('inverse', t.onInverseSurface, t.inverseSurface),
      ]) {
        expect(contrast(argb(on), argb(bg)), greaterThanOrEqualTo(4.5), reason: '${p.id} $name container');
      }
    }
  });
  test('light / dark picks RxPos Pro / Dark, then the owner\'s default; the owner can limit the list', () {
    expect(paletteFor(true), 'navy-teal');
    expect(paletteFor(false), 'pro');
    // extras count only in a list saved since they came back; an older list opens as Clinic
    expect(allowedPalettes(null).map((p) => p.id), ['mint-teal', 'navy-teal', 'high-contrast', 'pro']);
    expect(allowedPalettes({'themes': ['electric-blue']}).map((p) => p.id), ['mint-teal', 'navy-teal', 'high-contrast', 'pro']);
    expect(allowedPalettes({'themes': ['electric-blue'], 'themesV': 2}).map((p) => p.id), ['electric-blue']);
    expect(allowedPalettes({'themes': ['light', 'dracula', 'nord']}).map((p) => p.id), ['mint-teal', 'navy-teal'], reason: 'retired ids count as their replacements');
  });

  test('what a device kept: an older look opens as the nearest one there is now', () {
    // before version 5 this app's own look was called Mint Teal, following the device
    expect((Look.parse('{"v":4,"theme":"mint-teal","mode":"system"}').theme, Look.parse('garbage').theme, Look.parse('garbage').system), ('standard', 'standard', true));
    expect(Look.parse('{"v":4,"theme":"mint-teal","mode":""}').theme, 'mint-teal');
    final old = Look.parse('{"v":4,"theme":"nord","mode":"system","accent":"violet","surface":"glass","level":"vivid"}');
    expect((old.theme, old.system, old.accent, old.level), ('navy-teal', true, '', 'vivid'));
    final now = Look.parse(jsonEncode(const Look().copyWith(theme: 'pro', system: false, accent: 'rose', crisp: true, shapes: true, schedule: const LookSchedule(on: true, evening: 'navy-teal', dark: true)).toJson()));
    expect((now.theme, now.system, now.accent, now.crisp, now.shapes, now.schedule.evening, now.schedule.dark), ('pro', false, 'rose', true, true, 'navy-teal', true));
  });

  test('the theme to paint: the device, the clock, a preview, and what the owner allows', () {
    final allowed = allowedPalettes(null), noon = DateTime(2026, 12, 30, 12), night = DateTime(2026, 12, 30, 20, 30);
    expect(themesNow(const Look(), allowed, now: noon), (light: 'standard', dark: 'standard-dark'));
    expect(themesNow(const Look(theme: 'pro'), allowed, now: noon), (light: 'pro', dark: 'pro-dark'));
    expect(themesNow(const Look(theme: 'pro', system: false), allowed, now: noon), (light: 'pro', dark: null));
    expect(themesNow(const Look(theme: 'royal-purple', system: false), allowed, now: noon), (light: 'pro', dark: null), reason: 'no longer allowed');
    const dark = Look(theme: 'pro', system: false, schedule: LookSchedule(dark: true));
    expect((themesNow(dark, allowed, now: noon).light, themesNow(dark, allowed, now: night).light), ('pro', 'pro-dark'));
    const day = Look(schedule: LookSchedule(on: true, afternoon: 'pro', evening: 'navy-teal'));
    expect((themesNow(day, allowed, now: noon).light, themesNow(day, allowed, now: night).light, themesNow(day, allowed, now: DateTime(2026, 12, 30, 8)).dark), ('pro', 'navy-teal', 'standard-dark'));
    expect(themesNow(day, allowed, now: night, preview: 'mint-teal').light, 'mint-teal');
  });

  test('the brand colour, crisp corners, the menu light or dark', () {
    setBrandColor('#7a1fa2');
    expect((paletteById('brand').primary, paletteById('brand-dark').dark), (0xFF7A1FA2, true));
    setBrandColor('');
    expect(paletteById('brand').primary, 0xFF16A34A);
    expect(buildTheme(paletteById('pro'), crisp: true).extension<DesignTokens>()!.radius, 4);
    for (final p in [...allowedPalettes(null), paletteById('standard'), paletteById('standard-dark')]) {
      for (final tone in ['light', 'dark']) {
        final side = buildTheme(withSideTone(p, tone)).extension<SideColors>()!;
        expect(contrast(argb(side.text), argb(side.top)), greaterThanOrEqualTo(4.5), reason: '${p.id} $tone');
      }
    }
  });
}
