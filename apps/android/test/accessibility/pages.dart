// Accessibility on every page of the menu, on the made-up pharmacy (Stage 8): what can be touched is at least 48 by 48,
// everything that can be touched has a name for a screen reader, text stands out from what is behind it, and nothing is
// cut off or runs over at twice the text size.
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/presentation/screens.dart';
import 'package:rxpos/core/presentation/widgets.dart';

import '../app_on_screen.dart';
import '../shots.dart';
import 'contrast.dart';

const _checks = {'touch': androidTapTargetGuideline, 'name': labeledTapTargetGuideline};

/// Text size and light or dark, as set on the phone
void dress(WidgetTester tester, {double text = 1, bool dark = false}) {
  tester.platformDispatcher.textScaleFactorTestValue = text;
  if (dark) tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark; // the look follows the device
  addTearDown(tester.platformDispatcher.clearAllTestValues);
}

/// What runs over its space, with where in the code, which the exception itself doesn't say
class RunsOver {
  RunsOver() {
    FlutterError.onError = (d) {
      _where.add(RegExp(r'lib/[\w/]+\.dart:\d+').firstMatch(d.toDiagnosticsNode(style: DiagnosticsTreeStyle.error).toStringDeep().replaceAll(RegExp(r'\n\s*'), ''))?[0] ?? '');
      _said(d);
    };
    addTearDown(stop);
  }
  final FlutterExceptionHandler _said = FlutterError.onError!;
  final _where = <String>[];
  void stop() => FlutterError.onError = _said;

  List<String> take(WidgetTester tester, String at) {
    final x = tester.takeException(), where = _where.join(', ');
    _where.clear();
    return [if (x != null) '$at: runs over: ${'$x'.split('\n').first} $where'];
  }
}

/// Sizes, names and contrast of what is on screen now, each on one line
Future<List<String>> faults(WidgetTester tester, String at) async => [
      for (final MapEntry(:key, :value) in _checks.entries)
        if (await value.evaluate(tester) case final r when !r.passed) '$at: $key: ${r.reason}'.replaceAll(RegExp(r'\s+'), ' '),
      for (final c in await lowContrast(tester)) '$at: contrast: $c',
    ];

/// The pages whose place in the menu is [part] of [parts]
void pagesTest(String name, Size size, {required int part, required int parts, double text = 1, bool dark = false}) {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  testWidgets('every page on a $name (${part + 1} of $parts)', (tester) async {
    final app = AppOnScreen(tester), wrong = <String>[], names = tester.ensureSemantics();
    dress(tester, text: text, dark: dark);
    await app.open('/', size: size);
    final over = RunsOver();
    for (final (i, s) in screens.indexed) {
      if (i % parts != part) continue;
      await app.goTo(s.path);
      for (var n = 0; n < 40 && find.byType(PageSkeleton).evaluate().isNotEmpty; n++) {
        await app.settle(1);
      }
      wrong.addAll(over.take(tester, s.path));
      if (text == 1) wrong.addAll(await faults(tester, s.path));
      await shot(tester, 'a11y-$name-${s.path == '/' ? 'dashboard' : s.path.substring(1).replaceAll('/', '-')}');
    }
    over.stop();
    names.dispose();
    await app.close();
    if (wrong.isNotEmpty) fail(wrong.join('\n'));
  }, timeout: const Timeout(Duration(minutes: 6)));
}
