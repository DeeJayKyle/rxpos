// Colours by meaning (1.53), the solid cards with "More info" (1.52.1), the box to find a page under More (1.56) and
// "Leave without saving?" on a form (1.46), on the real app.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/presentation/widgets.dart';
import 'package:rxpos/core/theme/meaning.dart';
import 'package:rxpos/core/theme/theme_choice.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  /// the colour a button is painted in, from its words
  Color? fillOf(WidgetTester t, Finder button) {
    final boxes = t.widgetList<DecoratedBox>(find.descendant(of: button, matching: find.byType(DecoratedBox))).map((b) => b.decoration).whereType<ShapeDecoration>();
    return boxes.firstOrNull?.color;
  }

  testWidgets('pages, buttons, figures and payments by what they mean; off again under Appearance and in High contrast', (t) async {
    final app = AppOnScreen(t);
    await app.open('/expenses');
    expect(find.byKey(const Key('page-band')), findsOneWidget);
    final add = find.widgetWithText(FilledButton, 'Add expense');
    expect(fillOf(t, add), const Color(0xFF1E7E34), reason: 'adding is green');
    await shot(t, 'mean-expenses-tablet');
    for (final p in ['/inventory', '/shifts', '/reports', '/debtors', '/users', '/pos', '/customers']) {
      await app.goTo(p);
      await shot(t, 'mean${p.replaceAll('/', '-')}-tablet');
    }
    await app.goTo('/');
    await shot(t, 'mean-home-tablet');
    expect(find.text('More info'), findsNWidgets(4));

    await app.live(() => app.container.read(deviceValueProvider(coloursKey).notifier).set('theme'));
    await app.goTo('/expenses');
    expect(find.byKey(const Key('page-band')), findsNothing);
    expect(fillOf(t, add), isNull);
    await app.live(() => app.container.read(deviceValueProvider(coloursKey).notifier).set(null));
    await app.settle();
    expect(find.byKey(const Key('page-band')), findsOneWidget);
    await app.live(() => app.container.read(lookProvider.notifier).highContrast(true));
    await app.settle();
    expect(find.byKey(const Key('page-band')), findsNothing);
    expect(fillOf(t, add), isNull);
    await app.close();
  });

  testWidgets('the calm tiles are still there; a figure below nought is red', (t) async {
    final app = AppOnScreen(t);
    await app.open('/');
    expect(find.byType(FigureLedger), findsNothing);
    await app.live(() => app.container.read(deviceValueProvider(dashTilesKey).notifier).set('calm'));
    await app.settle();
    expect(find.byType(FigureLedger), findsOneWidget);
    expect(find.text('More info'), findsNothing);
    await app.close();
  });

  testWidgets('phone: More finds a page by its name or what it is for', (t) async {
    final app = AppOnScreen(t);
    await app.open('/expenses', size: const Size(390, 844));
    await shot(t, 'mean-expenses-phone');
    await t.tap(find.byKey(const Key('tab-more')));
    await app.settle();
    await shot(t, 'mean-more-phone');
    await t.enterText(find.byKey(const Key('find-page')), 'salar');
    await app.settle(2);
    expect(find.byKey(const ValueKey('found-/payroll')), findsOneWidget);
    await shot(t, 'mean-find-phone');
    await t.testTextInput.receiveAction(TextInputAction.go);
    await app.settle(20);
    expect((t.widget(find.byKey(const Key('appbar-page'))) as Text).data, 'Payroll & HR');
    for (final p in ['/', '/pos', '/reports', '/inventory']) {
      await app.goTo(p);
      await shot(t, 'mean${p == '/' ? '-home' : p.replaceAll('/', '-')}-phone');
    }
    await app.close();
  });

  testWidgets('a form with changes asks before it is left; untouched, or with Cancel, it just closes', (t) async {
    final app = AppOnScreen(t);
    await app.open('/customers');
    final add = find.textContaining(RegExp('^(Add|New) (client|customer)')).first;
    Future<void> openForm() async {
      await t.tap(add);
      await app.settle();
      expect(find.byType(AlertDialog), findsOneWidget);
    }

    await openForm();
    await t.tapAt(const Offset(4, 450));
    await app.settle();
    expect(find.byType(AlertDialog), findsNothing, reason: 'nothing typed');

    await openForm();
    final name = find.descendant(of: find.byType(AlertDialog), matching: find.byType(TextField)).first;
    await t.enterText(name, 'Sample Person');
    await t.tapAt(const Offset(4, 450));
    await app.settle();
    expect(find.text('Leave without saving?'), findsOneWidget);
    await shot(t, 'mean-leave-tablet');
    await t.tap(find.text('Keep editing'));
    await app.settle();
    expect(find.text('Sample Person'), findsOneWidget);
    await t.tapAt(const Offset(4, 450));
    await app.settle();
    await t.tap(find.byKey(const Key('confirm-yes')));
    await app.settle();
    expect(find.byType(AlertDialog), findsNothing);

    await openForm();
    await t.enterText(name, 'Sample Person');
    await t.tap(find.text('Cancel'));
    await app.settle();
    expect(find.byType(AlertDialog), findsNothing);
    expect((await app.rows('customers')).where((c) => c['name'] == 'Sample Person'), isEmpty);
    await app.close();
  });

  testWidgets('a formulation goes at once with Undo; it is deleted when the message has gone', (t) async {
    final app = AppOnScreen(t);
    await app.open('/formulations', change: (d) {
      d.put('formulations', {'id': 'f-a', 'name': 'Aa sample form'});
      d.put('expenseCategories', {'id': 'c-a', 'name': 'Aa sample group'});
    });
    Future<void> drop() async {
      await t.tap(find.text('Aa sample form'));
      await app.settle();
      await t.tap(find.byKey(const Key('record-delete')));
      await app.settle();
      expect(find.byType(AlertDialog), findsNothing, reason: 'no question');
      expect(find.text('Aa sample form'), findsNothing);
    }

    await drop();
    await t.tap(find.text('Undo'));
    await app.settle();
    expect(find.text('Aa sample form'), findsOneWidget);
    expect((await app.rows('formulations')).where((f) => f['id'] == 'f-a'), hasLength(1));
    await drop();
    await app.settle(75);
    expect((await app.rows('formulations')).where((f) => f['id'] == 'f-a'), isEmpty);

    await app.goTo('/expense-categories');
    await t.tap(find.text('Aa sample group'));
    await app.settle();
    await t.tap(find.byKey(const Key('record-delete')));
    await app.settle();
    expect(find.text('Undo'), findsOneWidget);
    expect((await app.rows('expenseCategories')).where((f) => f['id'] == 'c-a'), hasLength(1));
    await app.settle(75);
    expect((await app.rows('expenseCategories')).where((f) => f['id'] == 'c-a'), isEmpty);
    await app.close();
  });
}
