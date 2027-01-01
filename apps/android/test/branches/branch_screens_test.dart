// The branch question after signing in, and lists that show one branch. Made-up pharmacy only.
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/rules/permissions.dart';
import 'package:rxpos/features/branches/presentation/working_branch.dart';
import 'package:rxpos/features/shifts/presentation/shift_prompts.dart' show shiftQuestions;

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(() => shiftQuestions = false);
  tearDown(rootBundle.clear);

  testWidgets('a sale of another branch is read, not changed, until you work there', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/sales', change: (d) {
      d.put('branches', {'id': 'b2', 'name': 'Lake Road'});
      for (final (id, n, b) in [('sx1', 'R-HERE-1', 'main'), ('sx2', 'R-LAKE-2', 'b2')]) {
        d.put('sales', {'id': id, 'number': n, 'date': d.now, 'branchId': b, 'cashier': 'Ann', 'customerName': 'Walk-in', 'payment': 'Cash', 'total': 5000, 'paid': 5000, 'subtotal': 5000,
          'items': [{'id': 'p1', 'name': 'Sample', 'qty': 1, 'price': 5000, 'total': 5000, 'alloc': const <Object?>[]}]});
      }
    });
    await a.until(find.textContaining('R-HERE-1'));
    expect(find.textContaining('R-LAKE-2'), findsNothing);
    await tester.tap(find.byKey(const Key('branch-filter')));
    await a.settle();
    await tester.tap(find.text('Lake Road').last);
    await a.settle();
    expect(find.textContaining('R-HERE-1'), findsNothing);
    await tester.tap(find.textContaining('R-LAKE-2').first);
    await a.settle();
    expect(find.byKey(const Key('other-branch')), findsOneWidget);
    expect(find.byKey(const Key('refund')), findsNothing);
    await a.close();
  });

  for (final page in ['/sales', '/reports', '/weekly']) {
    testWidgets('$page opens on the branch one works at', (tester) async {
      final a = AppOnScreen(tester);
      await a.open(page, change: (d) => d.put('branches', {'id': 'b2', 'name': 'Lake Road'}));
      await a.until(find.byType(BranchFilter));
      expect(tester.widget<BranchFilter>(find.byType(BranchFilter)).value, 'main');
      await a.close();
    });
  }

  testWidgets('without "See all branches" there is no other branch to pick', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/sales', can: {...defaultRoles.firstWhere((r) => r.id == 'pharmacist').permissions}, change: (d) => d.put('branches', {'id': 'b2', 'name': 'Lake Road'}));
    expect(find.byKey(const Key('branch-filter')), findsNothing);
    await a.close();
  });

  for (final size in const [Size(360, 640), Size(1280, 800)]) {
    testWidgets('the question covers the app until a branch is chosen (${size.width.round()})', (tester) async {
      final a = AppOnScreen(tester);
      shiftQuestions = size.width > 1000; // it asks a person once: in one of the two is enough
      await a.open('/', size: size, change: (d) => d.put('branches', {'id': 'b2', 'name': 'Lake Road'}), overrides: [branchQuestionProvider.overrideWith((ref) => ref.watch(deviceBranchProvider).value != 'b2')]);
      await a.until(find.byKey(const Key('branch-question')));
      expect(tester.takeException(), isNull);
      await a.settle(20);
      expect(find.text('Start your shift?'), findsNothing, reason: 'a shift belongs to the branch they have not chosen yet');
      await shot(tester, 'branch-question-${size.width.round()}');
      final button = find.byKey(const Key('work-at-b2'));
      expect(tester.renderObject<RenderBox>(button).size.height, greaterThanOrEqualTo(48));
      await tester.tap(button);
      await a.settle(20);
      expect(find.byKey(const Key('branch-question')), findsNothing);
      expect(await a.live(() => a.container.read(deviceBranchProvider.future)), 'b2');
      if (shiftQuestions) {
        await a.until(find.text('Start your shift?'));
        await tester.tap(find.text('Start shift').last);
        await a.settle(20);
        final mine = await a.rows('shifts');
        expect(mine.where((x) => x['closedAt'] == null && x['branchId'] == 'b2'), hasLength(1));
      }
      await a.close();
    });
  }
}
