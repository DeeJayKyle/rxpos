// In a file of its own: the question is asked once per person and run of the app.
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

  testWidgets('the shift question comes late, with the keyboard open: answered, and the medicine is tapped', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/', size: const Size(412, 915));
    await app.live(() => addEverything(app.store, sales: 300));
    final run = SpeedRun(tester, until: (f, what) => app.until(f, what), settle: () => app.settle(8));
    await run.openPage('/pos', run.search);
    await app.until(find.text('Start your shift?'), 'the shift question');
    tester.view.viewInsets = FakeViewPadding(bottom: 320 * tester.view.devicePixelRatio);
    addTearDown(tester.view.resetViewInsets);
    await run.typeIn(run.search, 'sample medicine 20 ');
    final medicine = find.text('Sample Medicine 20 500mg');
    await app.until(medicine, 'the medicine');
    expect(medicine.hitTestable(), findsNothing, reason: 'the question lies over it');
    await run.tapOn(medicine, 'the medicine');
    await app.until(find.text('1 item'), 'the sale bar');
    await app.close();
  });
}
