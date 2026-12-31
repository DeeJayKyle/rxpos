// Records as a table where there is room for one: sorted by a tap on a heading, columns hidden and kept, money with its
// currency in the heading, empty columns left out; a phone keeps its list, with "Add …" in the thumb's reach. Also the
// till on a phone held sideways, Caps Lock under a password box and the dots at the till.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/presentation/record_table.dart';
import 'package:rxpos/features/auth/presentation/sign_in_screen.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  test('the currency goes to the heading only when every amount carries it', () {
    expect(bareMoney('UGX 1,200', 'UGX'), '1,200');
    expect(bareMoney('+UGX 5', 'UGX'), '+5');
    expect(bareMoney('-UGX 5', 'UGX'), '-5');
    expect(bareMoney('12', 'UGX'), isNull);
    expect(moneyColumn(['UGX 1', '—', '', 'Balanced'], 'UGX'), isTrue);
    expect(moneyColumn(['UGX 1', '12 boxes'], 'UGX'), isFalse);
    expect(moneyColumn(['—'], 'UGX'), isFalse);
    expect(moneyColumn(['1,200'], ''), isFalse);
  });

  Future<void> fill(AppOnScreen app) => app.live(() => app.store.update((d) async {
        for (final (n, who, total) in [('PF-0001', 'Client One', 5000), ('PF-0002', 'Client Two', 90000), ('PF-0003', 'Client Three', 700)]) {
          d.put('proformas', {'id': n, 'number': n, 'customerName': who, 'date': '2026-11-0${n.substring(6)}T09:00:00.000Z', 'items': [{'name': 'Item'}], 'total': total, 'status': 'Open'});
        }
        for (final (n, s, cost) in [('PO-0001', 'Sent', 900), ('PO-0002', 'Received', 100)]) {
          d.put('purchaseOrders', {'id': n, 'number': n, 'supplierName': 'Supplier $n', 'date': '2026-11-10', 'items': [{'name': 'Item', 'qty': 10, 'cost': cost}], 'status': s});
        }
      }));

  testWidgets('a tablet: proformas sort by a heading and keep it, a column hides and stays hidden', (t) async {
    final app = AppOnScreen(t);
    await app.open('/proformas');
    await fill(app);
    await app.settle();
    double y(String text) => t.getTopLeft(find.text(text)).dy;
    expect(find.text('TOTAL (UGX)'), findsOneWidget);
    expect(find.text('90,000'), findsOneWidget);
    expect(y('PF-0003') < y('PF-0001'), isTrue, reason: 'the newest first');
    await t.tap(find.text('TOTAL (UGX)'));
    await app.settle();
    expect(y('PF-0002') < y('PF-0001') && y('PF-0001') < y('PF-0003'), isTrue, reason: 'the biggest first');
    await shot(t, 'table-proformas');
    await app.goTo('/expenses');
    await app.goTo('/proformas');
    expect(y('PF-0002') < y('PF-0001'), isTrue, reason: 'kept');
    expect(find.widgetWithText(FilledButton, 'Sell'), findsNWidgets(3));
    // hidden under Columns, and still hidden after another page
    expect(find.text('CUSTOMER'), findsOneWidget);
    await t.tap(find.byKey(const Key('columns-t:proformas')));
    await app.settle();
    await t.tap(find.descendant(of: find.byKey(const Key('col-Customer')), matching: find.byType(Checkbox)));
    await app.settle();
    await t.tap(find.text('Done'));
    await app.settle();
    await app.goTo('/expenses');
    await app.goTo('/proformas');
    expect(find.text('CUSTOMER'), findsNothing);
    expect(find.text('Client One'), findsNothing);
    await app.close();
  });

  testWidgets('a tablet: every page that has a table draws it', (t) async {
    final app = AppOnScreen(t);
    await app.open('/shifts');
    await fill(app);
    for (final p in ['/shifts', '/expiry', '/users', '/transfers', '/reorder', '/cash-book', '/medicines', '/inventory', '/suppliers']) {
      await app.goTo(p);
      await shot(t, 'table${p.replaceAll('/', '-')}');
      expect(t.takeException(), isNull, reason: p);
    }
    await app.close();
  });

  testWidgets('a phone: the list as before, and Add in the thumb\'s reach', (t) async {
    final app = AppOnScreen(t);
    await app.open('/proformas', size: const Size(360, 640));
    await fill(app);
    await app.settle();
    expect(find.byType(RecordTable<Map<String, Object?>>), findsNothing);
    expect(find.textContaining('UGX 90,000'), findsOneWidget);
    await app.goTo('/customers');
    final add = find.byKey(const Key('page-add'));
    expect(add, findsOneWidget);
    expect(t.getCenter(add).dy, greaterThan(420));
    await shot(t, 'add-phone');
    await t.tap(add);
    await app.settle();
    expect(find.text('New client'), findsOneWidget);
    await app.close();
  });

  testWidgets('the till on a phone held sideways: the sale beside the medicines', (t) async {
    final app = AppOnScreen(t);
    await app.open('/pos', size: const Size(800, 360));
    expect(find.byKey(const Key('till-sideways')), findsOneWidget);
    await shot(t, 'till-sideways');
    expect(t.takeException(), isNull);
    await app.close();
  });

  testWidgets('Caps Lock is said under a password box, and not once it is off', (t) async {
    final box = TextEditingController();
    addTearDown(box.dispose);
    await t.pumpWidget(MaterialApp(home: Scaffold(body: Column(children: [PasswordField(controller: box, label: 'Password'), const TextField(key: Key('other'))]))));
    final note = find.text('Caps Lock is on');
    await t.sendKeyEvent(LogicalKeyboardKey.capsLock);
    await t.pump();
    expect(note, findsNothing, reason: 'the box is not being typed in');
    await t.tap(find.byType(TextField).first);
    await t.pump();
    expect(note, findsOneWidget);
    await t.tap(find.byKey(const Key('other')));
    await t.pump();
    expect(note, findsNothing, reason: 'the box was left');
    await t.tap(find.byType(TextField).first);
    await t.pump();
    await t.sendKeyEvent(LogicalKeyboardKey.capsLock);
    await t.pump();
    expect(note, findsNothing, reason: 'Caps Lock is off again');
  });
}
