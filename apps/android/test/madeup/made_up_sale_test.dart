// The Build 1 gate, as far as it can be shown without a phone: the real app, as installed (no fake cloud, the live
// address, automatic sync on), opens the made-up pharmacy on a phone and a tablet, sells, and sends nothing.
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/app.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/sound/sounds.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/engage/presentation/watchers.dart';
import 'package:rxpos/features/madeup/madeup.dart';
import 'package:rxpos/features/shifts/presentation/shift_prompts.dart' show shiftQuestions;
import 'package:rxpos/features/storage/application/weather_controller.dart';

import '../pretend_net.dart';
import '../shots.dart';
import 'build_flow.dart';

class _Silent extends Sounds {
  _Silent(super.ref);
  @override
  Future<void> play(String kind, {String? tone, double? volume}) async {}
}

void main() {
  setUpAll(loadShotFonts);
  setUp(() => shiftQuestions = true); // as on a phone
  tearDown(() => shiftQuestions = false);
  tearDown(rootBundle.clear); // its cached futures belong to the test that asked for them
  for (final (name, size) in [('phone', const Size(360, 740)), ('tablet', const Size(1280, 800))]) {
    testWidgets('made-up pharmacy on a $name: opens without a password, sells one medicine, sends nothing', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final db = AppDatabase(NativeDatabase.memory()), asked = <Uri>[];
      final asset = File(madeUpAsset).readAsStringSync();
      await HttpOverrides.runZoned(() async {
        pretendNet();
        await tester.pumpWidget(ProviderScope(overrides: [
          appDatabaseProvider.overrideWithValue(db),
          madeUpAssetProvider.overrideWithValue(() async => asset),
          soundsProvider.overrideWith(_Silent.new),
          engageOnProvider.overrideWithValue(false),
          gpsPositionProvider.overrideWithValue(() async => null),
        ], child: const RxposApp()));
        await madeUpSale(tester, picture: (p) => shot(tester, '$name-$p'), real: <T>(work) async => (await tester.runAsync(work)) as T, until: (f, what) async {
          for (var i = 0; i < 200; i++) {
            await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
            await tester.pump(const Duration(milliseconds: 60));
            if (f.evaluate().isNotEmpty) return tester.pump(const Duration(milliseconds: 400));
          }
          await shot(tester, '$name-stuck');
          fail('waited too long for $what');
        });
      }, createHttpClient: (c) => _NoNetwork(asked));
      expect(tester.takeException(), isNull);
      expect(asked, isEmpty, reason: 'nothing may leave the phone');
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(milliseconds: 10));
      await tester.runAsync(db.close);
    });
  }
}

/// Records every address the app tries to reach.
class _NoNetwork implements HttpClient {
  _NoNetwork(this.asked);
  final List<Uri> asked;
  @override
  Future<HttpClientRequest> openUrl(String method, Uri url) {
    asked.add(url);
    throw const SocketException('no network in this test');
  }

  @override
  dynamic noSuchMethod(Invocation i) => null;
}
