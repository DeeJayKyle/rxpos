import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/presentation/rolling_figure.dart';

void main() {
  test('only the number counts up; the last frame is the exact text; times, dates and codes stay', () {
    expect(figureAt('UGX 11,300', .5), 'UGX 5,650');
    expect(figureAt('UGX 1.2M', .5), 'UGX 0.6M');
    expect(figureAt('UGX 11,300', 1), 'UGX 11,300');
    expect(figureAt('-UGX 2,000', .5), '-UGX 1,000');
    for (final s in ['14:05', '31/12/2026', '007', 'None']) {
      expect(figureAt(s, .5), s);
    }
  });

  testWidgets('counts up once after the app is opened, and never with reduced motion', (tester) async {
    Widget page(String key, {bool still = false}) => MaterialApp(home: Builder(builder: (c) => MediaQuery(data: MediaQuery.of(c).copyWith(disableAnimations: still), child: RollingFigure('UGX 11,300', key: ValueKey(key)))));
    rolledOnce = false;
    await tester.pumpWidget(page('still', still: true));
    expect(find.text('UGX 11,300'), findsOneWidget);
    await tester.pumpWidget(page('first'));
    expect(find.text('UGX 0'), findsOneWidget);
    expect(find.bySemanticsLabel('UGX 11,300'), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('UGX 11,300'), findsOneWidget);
    await tester.pumpWidget(page('again'));
    expect(find.text('UGX 11,300'), findsOneWidget);
  });
}
