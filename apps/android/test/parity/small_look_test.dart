// Small things about the look that were put right after Stage 7: they stay right.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/presentation/widgets.dart';
import 'package:rxpos/core/theme/themes.dart';
import 'package:rxpos/features/chat/presentation/chat_video.dart';
import 'package:rxpos/features/storage/application/weather_controller.dart' show weatherLocation;
import 'package:rxpos/core/network/cloud_picture.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('storage cards are red only when a reading is out of range', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/storage', size: const Size(1280, 900), change: (d) {
      d.put('tempLogs', {'id': 't-ok', 'at': DateTime.now().toUtc().toIso8601String(), 'place': 'Room', 'temp': 21, 'branchId': 'main'});
      d.put('tempLogs', {'id': 't-hot', 'at': DateTime.now().toUtc().toIso8601String(), 'place': 'Fridge', 'temp': 14, 'branchId': 'main'});
    });
    final context = tester.element(find.byType(StatCard).first), red = Theme.of(context).colorScheme.error;
    Color? of(String place) => tester.widgetList<StatCard>(find.byType(StatCard)).firstWhere((c) => c.label.startsWith(place)).color;
    expect(of('Fridge'), red);
    for (final p in ['Room', 'Store', 'Outside']) {
      expect(of(p), context.tones.ok, reason: p);
    }
    await shot(tester, 'small-storage');
    await a.close();
  });

  for (final (to, title) in const [('/add-stock', 'Add Stock'), ('/sync', 'Sync & storage')]) {
    testWidgets('$title has its title on the coloured band, like every page', (tester) async {
      final a = AppOnScreen(tester);
      await a.open(to, size: const Size(1280, 900));
      expect(find.descendant(of: find.byKey(const Key('page-band')), matching: find.text(title)), findsOneWidget);
      await shot(tester, 'small${to.replaceAll('/', '-')}');
      await a.close();
    });
  }

  testWidgets('a page that is switched off still says its name at the top of a phone', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/reports', size: const Size(390, 844), can: {'pos', 'dashboard'});
    expect(tester.widget<Text>(find.byKey(const Key('appbar-page'))).data, 'Reports');
    await a.close();
  });

  testWidgets('a count on a phone shows all four tabs', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/stock-count', size: const Size(360, 640), change: (d) {
      d.put('products', {'id': 'q', 'name': 'Quilomol 500mg', 'form': 'Tablets', 'unit': 'Tablet', 'cost': 1000, 'price': 1500, 'shelf': 'A1'});
      d.put('stockCounts', {'id': 'c1', 'number': 'SC-1', 'name': 'Shelf A', 'date': d.now, 'branchId': 'main', 'scope': 'shelf', 'scopeLabel': 'Shelf A1', 'productIds': ['q'], 'blind': false, 'status': 'open', 'startedBy': 'Tia Sample'});
    });
    await a.until(find.text('Continue'));
    await Scrollable.ensureVisible(tester.element(find.text('Continue').last), alignment: .5);
    await a.settle();
    await tester.tap(find.text('Continue').last);
    await a.until(find.textContaining('To count ('));
    await shot(tester, 'small-count');
    // the list has at least a third of even the smallest phone, and more once the figures scroll away
    final list = tester.getRect(find.ancestor(of: find.textContaining('To count ('), matching: find.byType(ListView)).first);
    expect(list.height, greaterThan(213));
    for (final tab in ['To count (', 'Counted (', 'Differences (', 'All']) {
      final box = tester.getRect(tab == 'All' ? find.text(tab) : find.textContaining(tab));
      expect(box.left >= 0 && box.right <= 344, isTrue, reason: '$tab at $box');
    }
    await a.close();
  });

  test('the weather never opens Google\'s "turn on location accuracy" question over the app', () {
    expect(weatherLocation.toJson()['forceLocationManager'], isTrue);
  });

  testWidgets('a video in the chat: nothing is fetched before Play; one that can’t play is offered to another app', (tester) async {
    final asked = <String>[];
    var outside = 0;
    final gate = Completer<void>();
    await tester.pumpWidget(ProviderScope(
      overrides: [cloudFileProvider.overrideWithValue((url) {
        asked.add(url);
        return gate.future;
      })],
      child: MaterialApp(home: Scaffold(body: ChatVideo(url: 'http://127.0.0.1:1/v.mp4', name: 'shelf.mp4', size: '2 MB', openOutside: () => outside++))),
    ));
    expect(find.text('shelf.mp4'), findsOneWidget);
    expect(asked, isEmpty);
    await tester.tap(find.byTooltip('Play'));
    await tester.pump();
    expect(asked, ['http://127.0.0.1:1/v.mp4']);
    gate.complete();
    await tester.pumpAndSettle(); // no player here, as on a phone that can't read the video
    expect(find.text('This phone can’t play it here'), findsOneWidget);
    await tester.tap(find.byTooltip('Open in another app'));
    expect(outside, 1);
  });
}
