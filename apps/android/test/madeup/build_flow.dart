// What a test build must do on any phone: open the made-up pharmacy and make a sale. Run in the widget tests
// (made_up_sale_test.dart) and on a real Android system (integration_test/build_test.dart), with the same steps.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';

/// [until] waits (letting the app work) until a finder finds something; [real] runs database work.
Future<void> madeUpSale(
  WidgetTester tester, {
  required Future<void> Function(Finder f, String what) until,
  required Future<T> Function<T>(Future<T> Function() work) real,
  Future<void> Function(String name)? picture,
}) async {
  await until(find.byKey(const Key('made-up')), 'the sign-in screen');
  expect(find.byKey(const Key('test-mark')), findsOneWidget);
  expect(find.byType(TextField), findsNothing, reason: 'no sign-in to a real pharmacy in this build');
  await picture?.call('1-sign-in');
  await tester.tap(find.byKey(const Key('made-up')));
  await until(find.textContaining('made-up data, nothing is sent'), 'the made-up pharmacy');
  final store = ProviderScope.containerOf(tester.element(find.byKey(const Key('test-mark')))).read(recordStoreProvider);
  await real(() => Future<void>.delayed(const Duration(milliseconds: 1500)));
  await until(find.byType(Scaffold), 'the first page');
  // the shift question, when it is asked: not now
  await _notNow(tester);
  await picture?.call('2-first-page');
  await _sell(tester, store, until, real, picture);
}

Future<void> _notNow(WidgetTester tester) async {
  final no = find.text('Cancel');
  if (no.evaluate().isEmpty) return;
  await tester.tap(no.first);
  await tester.pump(const Duration(milliseconds: 600));
}

Future<void> _sell(WidgetTester tester, RecordStore store, Future<void> Function(Finder, String) until, Future<T> Function<T>(Future<T> Function()) real,
    Future<void> Function(String)? picture) async {
  final sales = (await real(() => store.rows('sales'))).length;
  GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/pos');
  const name = 'Calmex Kintu 500mg Tabs';
  final search = find.byWidgetPredicate((w) => w is TextField && (w.decoration?.hintText ?? '').startsWith('Search medicine or scan'));
  await until(search, 'the till');
  await _notNow(tester); // asked late on a slow phone
  await picture?.call('3-till-empty');
  await tester.enterText(search, 'calmex kintu 500');
  await until(find.text(name), 'the medicine');
  await tester.tap(find.text(name).first);
  if (find.textContaining('Charge UGX').evaluate().isEmpty) {
    await until(find.text('1 item'), 'the sale bar');
    await tester.tap(find.text('1 item'));
  }
  await until(find.textContaining('Charge UGX'), 'the charge button');
  await picture?.call('4-till');
  await tester.tap(find.textContaining('Charge UGX').last);
  // no sale outside a shift: the till asks to start one first
  await until(find.text('Start shift and charge'), 'the shift question');
  await tester.enterText(find.widgetWithText(TextField, 'Opening float (cash in the drawer)'), '20000');
  await picture?.call('5-shift');
  await tester.tap(find.text('Start shift and charge'));
  await until(find.text('Sale complete'), 'the receipt');
  await picture?.call('6-receipt');
  final after = await real(() => store.rows('sales'));
  expect(after.length, sales + 1);
  after.sort((a, b) => '${a['date']}'.compareTo('${b['date']}'));
  final sale = after.last, line = (sale['items'] as List).single as Map;
  expect((line['name'], sale['status']), (name, 'completed'));
  final moved = (await real(() => store.rows('movements'))).where((m) => m['ref'] == sale['number']);
  expect(moved.fold<num>(0, (a, m) => a + (m['qty'] as num)), -(line['qty'] as num), reason: 'the stock left with the sale');
}

