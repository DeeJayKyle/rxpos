// The till's sale, open with a medicine on it: the part of the app used most, which the page tests don't open. On a phone
// (also at 200% text and in the dark) and beside the medicines on a tablet, for each way to pay.
import 'package:flutter/foundation.dart' show Key;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import '../app_on_screen.dart';
import '../shots.dart';
import 'pages.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  for (final (name, size, text, dark) in const [
    ('phone', Size(400, 800), 1.0, false), ('phone at 150%', Size(375, 812), 1.5, false), ('phone at 200%', Size(400, 800), 2.0, false),
    ('phone in the dark', Size(400, 800), 1.0, true), ('tablet', Size(1280, 800), 1.0, false),
  ]) {
    testWidgets('an open sale on a $name', (tester) async {
      final app = AppOnScreen(tester), wrong = <String>[], names = tester.ensureSemantics();
      dress(tester, text: text, dark: dark);
      await app.open('/pos', size: size);
      final over = RunsOver();
      Future<void> look(String at) async {
        wrong.addAll(over.take(tester, at));
        if (text == 1) wrong.addAll(await faults(tester, at));
        await shot(tester, 'sale-$name-$at');
      }

      final first = find.textContaining('Amlodora Baobab 10mg').first;
      await app.until(first);
      await tester.ensureVisible(first);
      await app.settle(2);
      await tester.tap(first);
      await app.settle();
      await look('bar');
      if (size.width < 600) {
        await tester.tap(find.text('1 item'));
        await app.settle();
        await look('sheet');
        await tester.tap(find.byKey(const Key('pay-options')));
        await app.settle();
      }
      await look('cash');
      for (final way in ['Mobile Money', 'Credit', 'Split pay']) {
        if (way == 'Split pay' && !tester.any(find.byKey(const Key('split-pay')))) {
          await tester.tap(find.byKey(const Key('till-more')));
          await app.settle();
          await look('more');
        }
        final f = find.text(way);
        await tester.ensureVisible(f.last);
        await app.settle(2);
        await tester.tap(f.last);
        await app.settle();
        await look(way);
      }
      over.stop();
      names.dispose();
      await app.close();
      if (wrong.isNotEmpty) fail(wrong.join('\n'));
    });
  }
}
