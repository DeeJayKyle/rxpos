// The timed steps work, on a phone (the times themselves come from the emulator), and a long delivery makes only the lines
// near the screen.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/features/shifts/presentation/shift_prompts.dart' show shiftQuestions;

import '../app_on_screen.dart';
import '../shots.dart';
import 'speed_flow.dart';

void main() {
  setUpAll(loadShotFonts);
  setUp(() => shiftQuestions = true);
  tearDown(() => shiftQuestions = false);
  tearDown(rootBundle.clear);

  testWidgets('every timed step, on the large pharmacy', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/', size: const Size(400, 800));
    await app.live(() => addEverything(app.store, sales: 3000));
    final run = SpeedRun(tester, until: (f, what) => app.until(f, what), settle: () => app.settle(8));
    await run.all();
    expect(run.times.keys, containsAll(['till', 'search', 'sale', 'pages', 'delivery', 'without painting']));
    expect(tester.takeException(), isNull);
    await app.close();
  });

  testWidgets('a delivery of 120 lines: only those near the screen are made, and any of them can be worked on', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/', size: const Size(400, 800));
    await app.live(() => addEverything(app.store, products: 200, sales: 10));
    await app.goTo('/add-stock?draft=long');
    await app.until(find.byKey(const ValueKey('line-k0')));
    int made() => find.widgetWithText(TextFormField, 'Qty').evaluate().length;
    expect(made(), inInclusiveRange(3, 30));
    final line = find.byKey(const ValueKey('line-k90')), page = find.ancestor(of: line, matching: find.byType(Scrollable)).first;
    await tester.ensureVisible(line);
    await app.settle();
    final qty = find.descendant(of: line, matching: find.widgetWithText(TextFormField, 'Qty'));
    expect(qty, findsOneWidget);
    await tester.enterText(qty, '777');
    await app.settle();
    tester.state<ScrollableState>(page).position.jumpTo(0);
    await app.settle();
    expect(made(), lessThan(40));
    await tester.ensureVisible(line);
    await app.settle();
    expect(find.descendant(of: line, matching: find.text('777')), findsOneWidget, reason: 'what was typed is kept');
    expect(tester.takeException(), isNull);
    await app.close();
  });
}
