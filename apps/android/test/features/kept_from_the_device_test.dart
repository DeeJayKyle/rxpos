// What a device is not told, and a page that breaks (1.50, 1.51): costs kept from before are not shown once the cloud leaves
// them out, and nothing of them goes on a sale; a broken page leaves the menu; a digital PDF's own text goes with its picture.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/crash/crash_screen.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/network/files.dart';
import 'package:rxpos/core/rules/permissions.dart';
import 'package:rxpos/core/sync/sync_config.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  test('which views leave costs out', () {
    expect(costlessView(null), isFalse);
    expect(costlessView('all'), isFalse);
    expect(costlessView('smk'), isTrue);
    expect(costlessView('sm'), isFalse);
    expect(seesCosts({'reports'}), isTrue);
    expect(seesCosts({'reports', costlessDevice}), isFalse);
  });

  testWidgets('costs saved before are not shown once the cloud leaves them out, nor used', (t) async {
    final app = AppOnScreen(t);
    await app.open('/inventory');
    expect(find.textContaining('at cost'), findsOneWidget);
    final before = await app.live(() => app.container.read(pharmacyProvider.future));
    expect(before.products.where((p) => p.cost > 0), isNotEmpty);
    await app.live(() async {
      final db = app.container.read(appDatabaseProvider);
      await (await SyncConfig.load(db)).copyWith(view: 'smk').save(db);
    });
    await app.settle(20);
    expect(find.textContaining('at cost'), findsNothing);
    expect(find.textContaining('VALUE AT COST'), findsNothing);
    final now = await app.live(() => app.container.read(pharmacyProvider.future));
    expect(now.products.where((p) => p.cost > 0), isEmpty);
    expect(now.products.expand((p) => now.stock.batchesOf(p.id)).where((b) => b.cost > 0), isEmpty);
    // their other rights are as they were
    expect(app.container.read(permissionsProvider).value, containsAll(['reports', 'inventory.edit']));
    await app.close();
  });

  testWidgets('a broken page: the menu stays, another page opens, the download is for an administrator', (t) async {
    final app = AppOnScreen(t);
    await app.open('/expenses');
    app.container.read(appCrashProvider.notifier).crashed(StateError('A test break'));
    await app.settle();
    expect(find.text('Something went wrong on this page'), findsOneWidget);
    expect(find.text('Dashboard'), findsWidgets, reason: 'the menu is still there');
    await shot(t, 'crash-page');
    await t.tap(find.text('Details for support'));
    await app.settle();
    expect(find.text('Download my data'), findsOneWidget);
    await app.goTo('/customers');
    await app.settle();
    expect(find.text('Something went wrong on this page'), findsNothing);
    expect(find.text('Name or phone…'), findsOneWidget);
    await app.close();
  });

  testWidgets('a digital PDF: its own text goes with each page; a scanned one has none', (t) async {
    expect(pageText('  short '), '');
    expect(pageText('Amoxil   500mg\n\n\n  Batch AB-12   qty 30 '), 'Amoxil 500mg\n Batch AB-12 qty 30');
    expect(pageText('x' * 30000).length, 20000);
    // a phone that can't read a PDF's text: the pages are read from their pictures
    expect(await t.runAsync(() => pdfTexts(Uint8List(0), 6)), isEmpty);
  });
}
