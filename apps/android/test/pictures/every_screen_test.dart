// Every page of the menu on a phone and a tablet, with the made-up pharmacy: it opens, finishes loading and nothing
// overflows. With RXPOS_SHOTS=<folder> a picture of each is saved (screen-phone-*.png, screen-tablet-*.png).
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/presentation/widgets.dart';
import 'package:rxpos/core/presentation/screens.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1280, 800))]) {
    testWidgets('every page on a $name', (tester) async {
      final app = AppOnScreen(tester), wrong = <String>[];
      await app.open('/', size: size);
      for (final s in screens) {
        await app.goTo(s.path);
        for (var i = 0; i < 40 && find.byType(PageSkeleton).evaluate().isNotEmpty; i++) {
          await app.settle(1);
        }
        if (find.byType(PageSkeleton).evaluate().isNotEmpty) wrong.add('${s.path}: still loading');
        if (tester.takeException() case final x?) wrong.add('${s.path}: ${'$x'.split('\n').first}');
        await shot(tester, 'screen-$name-${s.path == '/' ? 'dashboard' : s.path.substring(1).replaceAll('/', '-')}');
      }
      await app.close();
      expect(wrong, isEmpty);
    }, timeout: const Timeout(Duration(minutes: 8)));
  }
}
