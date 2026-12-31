// Get help and Notes & SOPs on a phone and a tablet, with the made-up pharmacy (src/pages/Help.tsx, Notes.tsx).
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/features/help/domain/help_faq.dart';
import 'package:rxpos/features/notes/domain/notes.dart';
import 'package:rxpos/features/notes/presentation/notes_screen.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1100, 760))]) {
    testWidgets('Get help on a $name: support details, the questions, privacy; a cashier may open it', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/help', size: size, can: {'pos'});
      expect(find.textContaining('has not added support details yet'), findsOneWidget);
      await a.live(() => a.container.read(deviceValueProvider('support').notifier).set(jsonEncode({'phone': '0700 000 001', 'email': 'help@example.com', 'hours': '8 to 8'})));
      await a.until(find.byKey(const Key('help-whatsapp')));
      expect(find.text('Call +256700000001'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await shot(tester, 'help-$name-1');
      final search = find.widgetWithText(TextField, 'Search: printer, refund, Mobile Money…');
      await tester.ensureVisible(search);
      await tester.enterText(search, 'drawer');
      await a.settle();
      expect(find.text(searchFaq('drawer').first.question), findsOneWidget);
      await shot(tester, 'help-$name-2');
      await tester.enterText(search, 'zzqx');
      await a.settle();
      expect(find.textContaining('Nothing matches'), findsOneWidget);
      await a.close();
    });

    testWidgets('notes on a $name: a damaged page opens, Backspace joins lines, words typed last are saved on leaving', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/notes', size: size, change: (d) {
        d.put('notes', {'id': 'n-old', 'title': 'Old page', 'icon': '📄', 'body': 'Kept words'});
        d.put('notes', {'id': 'n-sop', 'title': 'A fridge procedure', 'icon': '❄️', 'cover': 'teal', 'createdBy': 'Tia Sample', 'blocks': [
          {'id': 'b1', 'type': 'h2', 'text': 'Steps'}, {'id': 'b2', 'type': 'text', 'text': 'Read the'}, {'id': 'b3', 'type': 'text', 'text': ' thermometer'},
          {'id': 'b4', 'type': 'todo', 'text': 'Write it down', 'checked': true}, {'id': 'b5', 'type': 'callout', 'text': 'Out of range? Call the supervisor.'},
        ]});
      });
      if (name == 'phone') {
        expect(find.byType(NoteEditor), findsNothing, reason: 'the list first on a phone');
        await tester.tap(find.byKey(const ValueKey('note-link-n-sop-t')));
        await a.settle();
      }
      expect(find.byKey(const ValueKey('block-b2')), findsOneWidget, reason: 'the first page opens beside the list');
      await shot(tester, 'notes-$name');
      await tester.tap(find.byKey(const ValueKey('block-b3')));
      await a.settle(2);
      final field = tester.widget<TextField>(find.byKey(const ValueKey('block-b3')));
      field.controller!.selection = const TextSelection.collapsed(offset: 0);
      await tester.sendKeyEvent(LogicalKeyboardKey.backspace);
      await a.settle(2);
      expect(find.byKey(const ValueKey('block-b3')), findsNothing);
      await tester.enterText(find.byKey(const ValueKey('block-b2')), 'Read the thermometer twice');
      await tester.pump();
      // left at once, before the half second is over
      if (name == 'phone') {
        await tester.tap(find.byTooltip('All pages'));
      } else {
        await tester.tap(find.byKey(const ValueKey('note-link-n-old-t')));
      }
      await a.settle();
      final saved = (await a.rows('notes')).firstWhere((n) => n['id'] == 'n-sop');
      expect([for (final b in blocksOf(saved)) b['text']], ['Steps', 'Read the thermometer twice', 'Write it down', 'Out of range? Call the supervisor.']);
      expect(saved['updatedBy'], isNotEmpty);
      if (name == 'phone') {
        await tester.tap(find.byKey(const ValueKey('note-link-n-old-t')));
        await a.settle();
      }
      expect(find.text('Kept words'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await a.close();
    });
  }
}
