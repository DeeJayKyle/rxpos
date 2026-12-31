import 'dart:convert';

import 'package:rxpos/core/web/web_keep_stub.dart';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/device_settings.dart';
import '../database/app_database.dart';
import 'look_schedule.dart';
import 'themes.dart';

export 'look_schedule.dart';

/// This device's look (src/pages/Appearance.tsx): the colour theme, light, dark or as the device, the accent, corners,
/// shapes beside colours, the gradient, the figure cards' colour and a look by the clock. Kept on this device only.
class Look {
  // the app's own look from the start, light or dark as the device
  const Look({this.theme = standardTheme, this.system = true, this.accent = '', this.level = 'calm', this.gradient = 'off', this.gradAccents = false, this.preset = '',
      this.crisp = false, this.shapes = false, this.schedule = const LookSchedule()});
  final String theme, accent, level;
  /// the page background's gradient: off, soft or bold
  final String gradient;
  /// the main buttons in a two-tone sweep; a ready gradient for the menu and page bands
  final bool gradAccents;
  final String preset;
  final bool system;
  /// small corners; a sign beside each status colour
  final bool crisp, shapes;
  final LookSchedule schedule;

  Look copyWith({String? theme, bool? system, String? accent, String? level, String? gradient, bool? gradAccents, String? preset, bool? crisp, bool? shapes, LookSchedule? schedule}) => Look(
        theme: theme ?? this.theme, system: system ?? this.system, accent: accent ?? this.accent, level: level ?? this.level, gradient: gradient ?? this.gradient,
        gradAccents: gradAccents ?? this.gradAccents, preset: preset ?? this.preset, crisp: crisp ?? this.crisp, shapes: shapes ?? this.shapes, schedule: schedule ?? this.schedule);

  Map<String, Object?> toJson() => {
        'v': 5, 'theme': theme, 'mode': system ? 'system' : '', 'accent': accent, 'level': level, if (gradient != 'off') 'gradient': gradient, if (gradAccents) 'gradAccents': true,
        if (preset.isNotEmpty) 'preset': preset, if (crisp) 'corners': 'crisp', if (shapes) 'shapes': true, if (schedule.active) ...schedule.toJson(),
      };

  static Look parse(String? v) {
    try {
      final j = (jsonDecode(v ?? '{}') as Map).cast<String, Object?>();
      final id = currentPaletteId('${j['theme'] ?? standardTheme}'), old = (j['v'] as num? ?? 0) < 5;
      final known = id == standardTheme || id == '$standardTheme-dark' || [...palettes, ...paletteTwins].any((p) => p.id == id);
      return Look(
        // before version 5 the app's own look was called Mint Teal, following the device
        theme: !known || (old && id == 'mint-teal' && j['mode'] == 'system') ? standardTheme : id,
        system: j['mode'] == 'system' || !known,
        // an accent saved before version 5 was one of the retired ones
        accent: !old && accents.any((a) => a.$1 == j['accent']) ? '${j['accent']}' : '',
        level: j['level'] == 'vivid' ? 'vivid' : 'calm',
        gradient: j['gradient'] == 'soft' || j['gradient'] == 'bold' ? '${j['gradient']}' : 'off',
        gradAccents: j['gradAccents'] == true,
        preset: gradientPresets.any((x) => x.$1 == j['preset']) ? '${j['preset']}' : '',
        crisp: j['corners'] == 'crisp', shapes: j['shapes'] == true, schedule: LookSchedule.of(j),
      );
    } catch (_) {
      return const Look();
    }
  }
}

/// The theme to paint now: (light, dark) when it follows the device, else the one theme. A preview comes first, then the
/// clock's look; a theme the owner no longer allows opens as the pharmacy's own.
({String light, String? dark}) themesNow(Look look, List<Palette> allowed, {DateTime? now, String? preview}) {
  bool may(String id) => id == standardTheme || id == '$standardTheme-dark' || allowed.any((p) => p.id == id || '${p.id}-dark' == id);
  if (preview != null && may(preview)) return (light: preview, dark: null);
  final chosen = may(look.theme) ? look.theme : paletteFor(paletteById(look.theme).dark, allowed), s = look.schedule, at = now ?? DateTime.now();
  final asked = scheduledTheme(s, at, [for (final p in allowed) if (!p.dark) p.id]), want = may(asked) ? asked : '';
  if (s.dark) {
    final base = want.isEmpty ? chosen : want;
    return (light: twinOf(base, inHours(at, s.from, s.to)) ?? base, dark: null);
  }
  if (want.isNotEmpty) return (light: want, dark: null);
  if (!look.system) return (light: chosen, dark: null);
  return (light: twinOf(chosen, false) ?? paletteFor(false, allowed), dark: twinOf(chosen, true) ?? paletteFor(true, allowed));
}

const lookKey = 'device:look';

class LookController extends AsyncNotifier<Look> {
  @override
  Future<Look> build() async {
    final db = ref.watch(appDatabaseProvider);
    final row = await (db.select(db.kv)..where((x) => x.k.equals(lookKey))).getSingleOrNull();
    return row == null ? const Look() : Look.parse(row.v);
  }

  Future<void> save(Look l) async {
    final db = ref.read(appDatabaseProvider);
    await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: lookKey, v: jsonEncode(l.toJson())));
    webKeep(lookKey, jsonEncode(l.toJson()));
    state = AsyncData(l);
  }

  Future<Look> _now() async => state.value ?? await future;

  Future<void> change(Look Function(Look) f) async => save(f(await _now()));

  /// A theme picked from the list (no longer following the device; the app's own look goes back to doing so).
  Future<void> pick(String theme) => change((l) => l.copyWith(theme: theme, system: theme == standardTheme));

  /// Light or Dark: this theme's own colours in the other base, else the pharmacy's theme of that base.
  Future<void> base(bool dark, List<Palette> allowed, {String? preferred}) =>
      change((l) => l.copyWith(system: false, theme: twinOf(l.theme, dark) ?? paletteFor(dark, allowed, preferred)));

  Future<void> followSystem() => change((l) => l.copyWith(system: true));

  /// High contrast, remembering the look before it.
  Future<void> highContrast(bool on) async {
    final before = ref.read(deviceValueProvider('look-before-hc').notifier), l = await _now();
    if (on) {
      if (l.theme != 'high-contrast') await before.set(jsonEncode(l.toJson()));
      return save(l.copyWith(theme: 'high-contrast', system: false));
    }
    return save(Look.parse(await ref.read(deviceValueProvider('look-before-hc').future)));
  }
}

final lookProvider = AsyncNotifierProvider<LookController, Look>(LookController.new);

/// A theme shown while the pointer is on it in the theme menu (2026-11-18); null shows the chosen one.
class ThemePreview extends Notifier<String?> {
  @override
  String? build() => null;
  void show(String? id) => state = id;
}

final themePreviewProvider = NotifierProvider<ThemePreview, String?>(ThemePreview.new);
