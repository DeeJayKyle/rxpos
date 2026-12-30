// Opening the app: the data opens and the app runs, or a page says why not and what can be done. Never an empty pharmacy.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/database/vault.dart';
import 'package:rxpos/core/database/vault_gate.dart';

import 'vault_test.dart' show FakeKeys;

void main() {
  late Directory dir;
  late FakeKeys keys;
  late Vault vault;
  setUp(() {
    dir = Directory.systemTemp.createTempSync('gate');
    keys = FakeKeys();
    vault = Vault(dir: dir, keys: keys);
  });
  tearDown(() => dir.deleteSync(recursive: true));

  Future<void> settle(WidgetTester t, Finder f) async {
    for (var i = 0; i < 200 && f.evaluate().isEmpty; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await t.pump(const Duration(milliseconds: 50));
    }
    expect(f, findsOneWidget);
  }

  Future<void> filled() async {
    final db = AppDatabase(await vault.open());
    await RecordStore(db).update((d) => d.put('customers', {'id': 'c1', 'name': 'Akello'}));
    await db.close();
  }

  Future<void> show(WidgetTester t) => t.pumpWidget(VaultGate(vault: () async => vault, app: const Directionality(textDirection: TextDirection.ltr, child: Text('the app'))));

  testWidgets('a new phone opens the app', (t) async {
    await show(t);
    await settle(t, find.text('the app'));
    await t.pumpWidget(const SizedBox());
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
  });

  for (final size in const [Size(360, 640), Size(800, 360)]) {
    testWidgets('a missing key: says so, offers no copies, and Try again works once the key is back ($size)', (t) async {
      t.view
        ..physicalSize = size
        ..devicePixelRatio = 1;
      t.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(t.view.reset);
      addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
      await t.runAsync(filled);
      final key = keys.kept;
      keys.kept = null;
      await show(t);
      await settle(t, find.textContaining('is missing'));
      expect(find.text('the app'), findsNothing);
      expect(find.textContaining('Open the copy'), findsNothing);
      keys.kept = key;
      await t.ensureVisible(find.byKey(const Key('vault-retry')));
      await t.tap(find.byKey(const Key('vault-retry')));
      await settle(t, find.text('the app'));
      await t.pumpWidget(const SizedBox());
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
    });
  }

  testWidgets('a damaged file: the copy is opened only after a yes', (t) async {
    await t.runAsync(() async {
      await filled();
      await vault.dailyCopy(now: DateTime(2026, 12, 1));
    });
    vault.file.writeAsBytesSync(List.filled(20000, 7));
    await show(t);
    await settle(t, find.byKey(const Key('vault-copy-2026-12-01')));
    await t.tap(find.byKey(const Key('vault-copy-2026-12-01')));
    await t.pumpAndSettle();
    await t.tap(find.text('Cancel'));
    await t.pumpAndSettle();
    expect(find.text('the app'), findsNothing);
    await t.tap(find.byKey(const Key('vault-copy-2026-12-01')));
    await t.pumpAndSettle();
    await t.tap(find.text('Open the copy'));
    await settle(t, find.text('the app'));
    await t.pumpWidget(const SizedBox());
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
  });
}
