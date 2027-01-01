// The three directions of the look (lib/core/theme/look.dart) on the real till, dashboard and Medicines, on a phone and
// a tablet, light and dark: nothing overflows or fails, and with RXPOS_SHOTS=<folder> each is saved as a picture.
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/app.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/presentation/medicine_look.dart';
import 'package:rxpos/core/sound/sounds.dart';
import 'package:rxpos/core/theme/look.dart';
import 'package:rxpos/core/theme/themes.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/engage/presentation/watchers.dart';
import 'package:rxpos/features/madeup/madeup.dart';
import 'package:rxpos/features/sales_pos/presentation/till_medicine.dart';
import 'package:rxpos/features/storage/application/weather_controller.dart';

import '../pretend_net.dart';
import '../shots.dart';

class _Silent extends Sounds {
  _Silent(super.ref);
  @override
  Future<void> play(String kind, {String? tone, double? volume}) async {}
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  test('every colour of each direction reads on its background (4.5 to 1), and prices on their label', () {
    for (final l in appLooks) {
      for (final p in [l.light, l.dark]) {
        for (final bg in [p.bg, p.surface, p.surface2]) {
          expect(contrast(p.text, bg), greaterThan(7), reason: '${p.id} text');
          expect(contrast(p.muted, bg), greaterThan(4.5), reason: '${p.id} small text');
        }
        final t = tonesOf(p);
        for (final c in [t.ok, t.warn, t.danger, t.info]) {
          expect(contrast(c.toARGB32(), p.surface), greaterThan(4.5), reason: '${p.id} status colours');
        }
        expect(contrast(p.duo!.pillOn, p.duo!.pill), greaterThan(4.5), reason: '${p.id} the open page in the menu');
      }
      if (l.label != null) expect(contrast(l.onLabel.toARGB32(), l.label!.toARGB32()), greaterThan(7));
    }
    for (final a in areaColors.keys) {
      for (final dark in [true, false]) {
        expect(contrast(0xFFFFFFFF, areaBlock(a, dark: dark).toARGB32()), greaterThan(4.5), reason: a);
      }
    }
  });

  test('the blister strip: three pockets at the reorder level, one while anything is left, none when it is out', () {
    expect([for (final (s, r) in [(0.0, 10.0), (1.0, 10.0), (10.0, 10.0), (11.0, 10.0), (500.0, 10.0), (10.0, 0.0), (-3.0, 10.0)]) fullPockets(s, r)], [0, 1, 3, 4, 10, 3, 0]);
  });

  testWidgets('a till row: a letter for a medicine without a photo where there is room; nothing overflows, narrow or with large text', (tester) async {
    for (final (width, scale, letter) in [(460.0, 1.0, true), (260.0, 1.0, false), (160.0, 1.0, false), (300.0, 1.6, false)]) {
      pretendNet();
      await tester.pumpWidget(ProviderScope(child: MaterialApp(
        theme: buildTheme(lookShelf.light, look: lookShelf),
        home: MediaQuery(data: MediaQueryData(textScaler: TextScaler.linear(scale)), child: Center(child: SizedBox(width: width, height: 84 * scale, child: TillMedicine(
          product: Product.fromRecord({'id': 'x', 'name': 'Amoxara Hilltop Forte 500mg Capsules', 'generic': 'amoxicillin', 'form': 'Capsules', 'rx': true, 'shelf': 'A3'}),
          style: MedicineStyle.shelf, stock: 1540, low: false, expiry: '2099-10-01', warnDays: 90, price: 'UGX 1,250,000', favourite: false, onPick: () {}, onStar: () {})))),
      )));
      expect(tester.takeException(), isNull, reason: '$width × $scale');
      expect(find.byKey(const Key('med-initial')), letter ? findsOneWidget : findsNothing);
      expect(find.text('UGX 1,250,000'), findsOneWidget);
    }
  });

  for (final look in appLooks) {
    for (final (device, size) in [('phone', const Size(360, 740)), ('tablet', const Size(1280, 800))]) {
      for (final dark in [false, true]) {
        final name = '${look.id}-$device-${dark ? 'dark' : 'light'}';
        testWidgets('direction $name', (tester) async {
          tester.view.physicalSize = size;
          tester.view.devicePixelRatio = 1;
          tester.platformDispatcher.platformBrightnessTestValue = dark ? Brightness.dark : Brightness.light;
          addTearDown(tester.view.reset);
          addTearDown(tester.platformDispatcher.clearAllTestValues);
          final db = AppDatabase(NativeDatabase.memory()), asset = File(madeUpAsset).readAsStringSync();
          Future<void> until(Finder f) async {
            for (var i = 0; i < 200; i++) {
              await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
              await tester.pump(const Duration(milliseconds: 60));
              if (f.evaluate().isNotEmpty) return tester.pump(const Duration(milliseconds: 600));
            }
            fail('waited too long for $f');
          }

          debugDisableShadows = false; // real shadows in the pictures
          pretendNet();
          await tester.pumpWidget(ProviderScope(overrides: [
            appLookProvider.overrideWithValue(look),
            appDatabaseProvider.overrideWithValue(db),
            madeUpAssetProvider.overrideWithValue(() async => asset),
            soundsProvider.overrideWith(_Silent.new),
            engageOnProvider.overrideWithValue(false),
            gpsPositionProvider.overrideWithValue(() async => null),
          ], child: const RxposApp()));
          await until(find.byKey(const Key('made-up')));
          await tester.tap(find.byKey(const Key('made-up')));
          await until(find.byKey(const Key('greeting')));
          final no = find.text('Cancel');
          if (no.evaluate().isNotEmpty) await tester.tap(no.first);
          await tester.pump(const Duration(milliseconds: 900));
          Future<void> settle() async {
            for (var i = 0; i < 8; i++) {
              await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
              await tester.pump(const Duration(milliseconds: 150));
            }
          }

          // the first-run cards, once read
          Future<void> read(Finder f) async {
            if (f.evaluate().isEmpty) return;
            await tester.tap(f.first);
            await settle();
          }
          await read(find.byKey(const Key('whats-new-close')));
          await read(find.text('1M'));
          expect(Theme.of(tester.element(find.byKey(const Key('greeting')))).brightness, dark ? Brightness.dark : Brightness.light);
          await shot(tester, '$name-dashboard');
          final go = GoRouter.of(tester.element(find.byType(Scaffold).first)).go;
          go('/pos');
          await until(find.textContaining(' left'));
          await read(find.text('Skip'));
          await read(find.text('Got it'));
          await tester.enterText(find.byType(TextField).hitTestable().last, 'hilltop');
          await settle();
          await tester.tap(find.textContaining(' left').first);
          await settle();
          await tester.enterText(find.byWidgetPredicate((w) => w is TextField && (w.decoration?.hintText ?? '').startsWith('Search medicine or scan')), 'hilltop');
          await settle();
          await shot(tester, '$name-till');
          go('/medicines');
          await until(device == 'phone' ? find.textContaining(' in stock') : find.textContaining('Units'));
          await tester.enterText(find.byWidgetPredicate((w) => w is TextField && (w.decoration?.hintText ?? '').startsWith('Medicine, generic')), 'hilltop');
          await settle();
          await shot(tester, '$name-medicines');
          debugDisableShadows = true;
          expect(tester.takeException(), isNull);
          await tester.pumpWidget(const SizedBox());
          await tester.pump(const Duration(milliseconds: 10));
          await tester.runAsync(db.close);
        });
      }
    }
  }
}
