// The whole app on the made-up pharmacy, for tests of one page: sizes, permissions and records are the test's.
import 'dart:async';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/app.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/router/app_router.dart';
import 'package:rxpos/core/sound/sounds.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/engage/presentation/watchers.dart';
import 'package:rxpos/features/madeup/madeup.dart';
import 'package:rxpos/features/storage/application/weather_controller.dart';

import 'pretend_net.dart';

class SilentSounds extends Sounds {
  SilentSounds(super.ref);
  @override
  Future<void> play(String kind, {String? tone, double? volume}) async {}
  @override
  Future<void> beep() async {}
}

class AppOnScreen {
  AppOnScreen(this.tester) : db = AppDatabase(NativeDatabase.memory());
  final WidgetTester tester;
  final AppDatabase db;
  late final RecordStore store = RecordStore(db);

  Future<void> settle([int n = 10]) async {
    for (var i = 0; i < n; i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  Future<void> until(Finder f, [String what = '']) async {
    for (var i = 0; i < 200 && f.evaluate().isEmpty; i++) {
      await settle(1);
    }
    expect(f, findsWidgets, reason: what);
  }

  ProviderContainer get container => ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));

  /// Something the app's own database does while the app keeps running
  Future<T> live<T>(Future<T> Function() f) async {
    T? out;
    var done = false;
    unawaited(f().then((v) {
      out = v;
      done = true;
    }));
    for (var i = 0; i < 200 && !done; i++) {
      await settle(1);
    }
    expect(done, isTrue);
    return out as T;
  }

  Future<List<Map<String, Object?>>> rows(String t) => live(() => store.rows(t));

  /// Opens [page] of the made-up pharmacy after [change]; [can]: only these permissions
  Future<void> open(String page, {FutureOr<void> Function(Edit d)? change, Size size = const Size(1280, 900), Set<String>? can, bool engage = false, List<Override> overrides = const []}) async {
    pretendNet();
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final asset = File(madeUpAsset).readAsStringSync();
    await tester.pumpWidget(ProviderScope(overrides: [
      appDatabaseProvider.overrideWithValue(db),
      madeUpAssetProvider.overrideWithValue(() async => asset),
      soundsProvider.overrideWith(SilentSounds.new),
      engageOnProvider.overrideWithValue(engage),
      gpsPositionProvider.overrideWithValue(() async => null),
      ...overrides,
      if (can != null) permissionsProvider.overrideWith((ref) => Stream.value(can)),
    ], child: const RxposApp()));
    await until(find.byKey(const Key('made-up')), 'the sign-in screen');
    await tester.tap(find.byKey(const Key('made-up')));
    await until(find.byKey(const Key('greeting')), 'the dashboard');
    if (change != null) await live(() => store.update((d) async => change(d)));
    GoRouter.of(tester.element(find.byKey(const Key('greeting')))).go(page);
    await settle(20);
  }

  /// Another page of the open app
  Future<void> goTo(String page) async {
    container.read(appRouterProvider).go(page);
    await settle(20);
  }

  Future<void> close() async {
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(milliseconds: 10));
    await tester.runAsync(db.close);
  }
}
