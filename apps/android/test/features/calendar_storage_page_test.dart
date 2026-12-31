// The Calendar, Weather & Storage and the idle screen brought up to today's app: on a phone and a tablet, with large
// text, for people without the right, and with nothing sent from the made-up pharmacy.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/features/calendar/domain/calendar.dart' show addDays;
import 'package:rxpos/features/calendar/presentation/calendar_screen.dart' show longDay;

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  Finder key(String k) => find.byKey(Key(k));
  Finder scroller(String page) => find.descendant(of: key(page), matching: find.byType(Scrollable)).first;

  for (final (name, size, scale) in const [('phone', Size(360, 740), 1.0), ('tablet', Size(1280, 800), 1.0), ('large-text', Size(360, 740), 2.0)]) {
    testWidgets('$name: the calendar: a month, what is on a day, and a folded sync card that sends nothing', (tester) async {
      final a = AppOnScreen(tester), day = today();
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await a.open('/calendar', size: size, change: (d) {
        d.put('events', {'id': 'e1', 'title': 'Staff meeting', 'date': addDays(day, -7), 'time': '09:30', 'endTime': '10:30', 'repeat': 'weekly', 'notes': 'Plan the stock count', 'createdBy': 'Tia Sample'});
        for (var i = 0; i < 4; i++) {
          d.put('events', {'id': 'm$i', 'title': 'Delivery $i', 'date': day, 'time': '1$i:00', 'repeat': 'none', 'createdBy': 'Tia Sample'});
        }
      });
      await a.until(key('cal-month'));
      await shot(tester, 'calendar-$name');
      expect(find.text('Events, refills due and expiring stock'), findsOneWidget);
      expect(find.bySemanticsLabel(RegExp('^${RegExp.escape(longDay(day))}, \\d+ things')), findsOneWidget, reason: 'a day says its date and how much is on it');
      if (name == 'tablet') expect(find.textContaining(' more'), findsWidgets);
      await tester.scrollUntilVisible(find.text('09:30–10:30 · Staff meeting'), 200, scrollable: scroller('calendar-page'));
      await tester.scrollUntilVisible(key('calendar-sync'), 200, scrollable: scroller('calendar-page'));
      expect(find.text('Download .ics file'), findsNothing, reason: 'folded at first');
      await tester.ensureVisible(find.text('Sync with your calendar'));
      await a.settle(2);
      await tester.tap(find.text('Sync with your calendar'));
      await a.settle(5);
      expect(find.text('The made-up pharmacy has no calendar link: nothing is sent.'), findsOneWidget);
      await tester.ensureVisible(find.text('Download .ics file'));
      await a.settle(3);
      await shot(tester, 'calendar-sync-$name');
      expect(tester.takeException(), isNull);
      await a.close();
    });

    testWidgets('$name: Weather & Storage: figures, the trend and the whole log as a table', (tester) async {
      final a = AppOnScreen(tester);
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await a.open('/storage', size: size, change: (d) {
        for (var i = 0; i < 30; i++) {
          d.put('tempLogs', {'id': 't$i', 'at': '${addDays(today(), -i - 1)}T07:00:00.000Z', 'place': i.isEven ? 'Fridge' : 'Room', 'temp': i == 4 ? 9.5 : i.isEven ? 4 + i / 20 : 22, 'humidity': i.isEven ? null : 30 + i, 'note': i == 4 ? 'Door left open' : '', 'by': 'Tia Sample', 'branchId': 'main'});
        }
      });
      await a.until(key('storage-page'));
      await a.settle(5);
      await shot(tester, 'storage-$name');
      expect(find.text('1 out of range in total'), findsOneWidget);
      expect(find.textContaining('°C', findRichText: true), findsWidgets);
      await tester.scrollUntilVisible(key('readings'), 200, scrollable: scroller('storage-page'));
      await tester.scrollUntilVisible(find.text('Door left open'), 200, scrollable: scroller('storage-page'));
      await a.settle(3);
      await shot(tester, 'storage-log-$name');
      expect(find.byKey(const ValueKey('delete-t4')), findsOneWidget);
      expect(tester.takeException(), isNull);
      await a.close();
    });
  }

  testWidgets('without the right to edit stock a reading can be recorded but not deleted; a calendar link is not offered', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/storage', can: {'dashboard', 'inventory.view', 'notes'}, change: (d) {
      d.put('tempLogs', {'id': 't1', 'at': '${addDays(today(), -1)}T07:00:00.000Z', 'place': 'Fridge', 'temp': 5, 'humidity': null, 'note': '', 'by': 'Tia Sample', 'branchId': 'main'});
    });
    await a.until(key('storage-page'));
    expect(find.text('Record reading'), findsOneWidget);
    await tester.scrollUntilVisible(key('readings'), 200, scrollable: scroller('storage-page'));
    expect(find.byKey(const ValueKey('delete-t1')), findsNothing);
    GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/calendar');
    await a.until(key('calendar-sync'));
    await tester.ensureVisible(find.text('Sync with your calendar'));
    await tester.tap(find.text('Sync with your calendar'));
    await a.settle(5);
    expect(find.textContaining('Someone who handles prescriptions, reminders or the settings'), findsOneWidget);
    await a.close();
  });

  testWidgets('the idle screen never covers a till, even an empty one; it comes back on the other pages', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/pos', engage: true, change: (d) async => d.saveSettings({'name': 'Made-up Pharmacy', 'idleMinutes': 0.5}));
    await a.settle(5);
    await tester.pump(const Duration(seconds: 40));
    await a.settle(3);
    expect(key('spotlight'), findsNothing);
    GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/calendar');
    await a.settle(5);
    await tester.pump(const Duration(seconds: 31));
    await a.settle(3);
    expect(key('spotlight'), findsOneWidget);
    await shot(tester, 'idle-tablet');
    await a.close();
  });
}
