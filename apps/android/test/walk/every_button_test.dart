// Every page, and every button on it, pressed once on the made-up pharmacy, on a phone and a tablet: nothing may throw,
// run off the screen or leave the app without a page. What a button should do is proved by that page's own tests.
// The till and Sales History are walked every time. The whole walk, before a build goes out, in three windows:
//   WALK=1/3 flutter test test/walk     (then 2/3 and 3/3; about 12 minutes side by side)
import 'dart:io';

import 'package:flutter/services.dart' show MethodChannel, rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/presentation/screens.dart';

import '../accessibility/pages.dart';
import '../app_on_screen.dart';
import '../shots.dart';

// signs out, wipes, or hands over to Android
final _skip = RegExp(r'log ?out|sign ?out|erase|download everything|restore|camera|take a photo|print|share|open the|gallery|picture|photo|logo|file|pdf|csv|update now', caseSensitive: false);

String nameOf(Element e) {
  final words = <String>[];
  void look(Element x) {
    final w = x.widget;
    if (w is Text && w.data != null) words.add(w.data!);
    if (w is RichText && w.text.toPlainText().runes.any((c) => c > 0x40 && c < 0x250)) words.add(w.text.toPlainText());
    x.visitChildren(look);
  }

  final w = e.widget;
  if (w is IconButton && w.tooltip != null) return w.tooltip!;
  look(e);
  return words.toSet().join(' ').replaceAll(RegExp(r'[\d,.:/]+'), '#');
}

bool isButton(Widget w) => switch (w) {
      ButtonStyleButton(:final enabled) => enabled,
      IconButton(:final onPressed) => onPressed != null,
      InkWell(:final onTap) => onTap != null,
      _ => false,
    };

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  // calling, WhatsApp and web links are Android's: pretend they open
  setUp(() {
    for (final c in ['plugins.flutter.io/url_launcher', 'plugins.flutter.io/url_launcher_android', 'plugins.flutter.io/url_launcher_linux']) {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(MethodChannel(c), (_) async => true);
    }
  });
  final walk = Platform.environment['WALK'], part = (walk ?? '1/1').split('/').map(int.parse).toList();
  final only = Platform.environment['WALK_PAGE'];
  final pages = [for (final (i, x) in screens.indexed) if (only != null ? x.path == only : walk == null ? const ['/pos', '/sales'].contains(x.path) : i % part[1] == part[0] - 1) x.path];

  for (final size in const [Size(360, 740), Size(1280, 800)]) {
    for (final page in pages) {
      testWidgets('$page at ${size.width.toInt()}', (tester) async {
        final a = AppOnScreen(tester), faults = <String>[], seen = <String>{};
        await a.open(page, size: size);
        final over = RunsOver();
        void note(String what) {
          faults.addAll(over.take(tester, what));
        }

        note('opening');
        Finder buttons() => find.byElementPredicate((e) => isButton(e.widget) && (ModalRoute.of(e)?.isCurrent ?? true)).hitTestable();
        Future<void> back() async {
          for (var i = 0; i < 6; i++) {
            final top = tester.state<NavigatorState>(find.byType(Navigator).first);
            final dialog = find.byWidgetPredicate((w) => w is ModalBarrier && w.color != null).evaluate().isNotEmpty;
            if (!dialog) break;
            final no = find.byElementPredicate((e) => isButton(e.widget) && RegExp(r'^(cancel|close|discard|leave|no|not now|keep)$', caseSensitive: false).hasMatch(nameOf(e).trim())).hitTestable();
            if (no.evaluate().isNotEmpty) {
              await tester.tap(no.last, warnIfMissed: false);
            } else {
              await top.maybePop();
            }
            await a.settle(5);
          }
        }

        var pressed = 0;
        for (var round = 0; round < 40; round++) {
          Element? next;
          var key = '';
          for (final e in buttons().evaluate()) {
            key = nameOf(e);
            if (key.isEmpty || _skip.hasMatch(key) || !seen.add(key)) continue;
            next = e;
            break;
          }
          if (next == null) break;
          pressed++;
          await tester.tap(find.byElementPredicate((e) => e == next), warnIfMissed: false);
          await a.settle(5);
          note('"$key"');
          await back();
          note('closing "$key"');
          await a.goTo(page);
          note('back from "$key"');
        }
        // ignore: avoid_print
        print('WALK $page ${size.width.toInt()}: $pressed buttons');
        over.stop();
        await a.close();
        expect(faults, isEmpty);
      });
    }
  }
}
