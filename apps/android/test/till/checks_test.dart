// What the till asks before a sale, as today's checkout: the controlled-drugs register, prescriptions, allergies, the
// role's discount limit and credit limits; and the Proformas page. Fictional pharmacy and people.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  void basics(Edit d) {
    void med(String id, String name, Map<String, Object?> more) {
      d.put('products', {'id': id, 'name': name, 'unit': 'Tablet', 'price': 1000, 'cost': 400, ...more});
      d.put('batches', {'id': '${id}b', 'productId': id, 'batch': 'B1', 'expiry': '2031-06-30', 'cost': 400});
      d.move(productId: id, qty: 500, type: 'Purchase', branchId: 'main', batchId: '${id}b');
    }

    med('q', 'Quilmax 5mg', {});
    med('rx', 'Amoxilla 250mg', {'generic': 'Amoxicillin', 'rx': true});
    med('cd', 'Morphalin 10mg', {'generic': 'Morphine', 'rx': true, 'controlled': true});
    d.put('customers', {'id': 'pat', 'name': 'Pat Example', 'phone': '0700000001', 'allergies': 'penicillin', 'creditLimit': 5000});
  }

  ProviderContainer box(WidgetTester t) => ProviderScope.containerOf(t.element(find.byKey(const Key('till-more'))));
  SaleController sale(WidgetTester t) => box(t).read(saleControllerProvider(false).notifier);
  SaleState now(WidgetTester t) => box(t).read(saleControllerProvider(false));

  Future<void> tap(AppOnScreen app, Finder f) async {
    await app.tester.ensureVisible(f);
    await app.tester.pump(const Duration(milliseconds: 400));
    await app.tester.tap(f);
    await app.settle();
  }

  Future<void> ring(AppOnScreen app, String id, [double qty = 1]) async {
    final d = await app.live(() => box(app.tester).read(pharmacyProvider.future));
    await app.live(() => sale(app.tester).add(d.byId[id]!));
    if (qty > 1) sale(app.tester).count(id, qty);
    await app.settle();
  }

  Finder charge() => find.textContaining('Charge UGX');
  Future<Rec> last(AppOnScreen app) async => (await app.rows('sales')).reduce((a, b) => '${a['date']}'.compareTo('${b['date']}') > 0 ? a : b);
  Future<List<String>> log(AppOnScreen app, String action) async => [for (final a in await app.rows('audit')) if (a['action'] == action) '${a['details']}'];

  /// The till used by someone of another role
  Future<void> asRole(AppOnScreen app, String role) async {
    final c = box(app.tester), s = c.read(sessionControllerProvider).value!;
    (c.read(sessionControllerProvider.notifier) as dynamic).state = AsyncData<Session?>(Session.fromJson({...s.toJson(), 'role': role}));
    await app.settle();
  }

  testWidgets('a controlled drug: every detail but the registration number is needed, asked once, never kept for the next sale', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: basics);
    await ring(app, 'cd', 2);
    sale(tester).scannedFor('Sam Scanned', 'Dr Read');
    final had = (await app.rows('sales')).length;
    await tap(app, charge());
    expect(find.text('Morphalin 10mg × 2: recorded in the controlled drugs register.'), findsOneWidget);
    String box0(int i) => tester.widget<TextField>(find.byKey(Key('cd-$i'))).controller!.text;
    expect((box0(0), box0(2)), ('Sam Scanned', 'Dr Read'));
    final go = find.widgetWithText(FilledButton, 'Record & continue');
    expect(tester.widget<FilledButton>(go).onPressed, isNull, reason: 'no ID or prescription number yet');
    await tester.enterText(find.byKey(const Key('cd-1')), 'ID-0001');
    await app.settle(2);
    expect(tester.widget<FilledButton>(go).onPressed, isNull);
    await tester.enterText(find.byKey(const Key('cd-4')), 'RX-77');
    await app.settle(2);
    await shot(tester, 'till-controlled');
    await tap(app, find.widgetWithText(TextButton, 'Cancel'));
    expect((await app.rows('sales')).length, had, reason: 'cancelled: nothing sold');
    // given to another customer: the scanned names do not follow
    sale(tester).clear();
    await ring(app, 'cd');
    await tap(app, charge());
    expect((box0(0), box0(1), box0(2)), ('', '', ''));
    for (final (i, v) in [(0, 'Kim Sample'), (1, '0700000009'), (2, 'Dr Test'), (4, 'RX-78')]) {
      await tester.enterText(find.byKey(Key('cd-$i')), v);
    }
    await app.settle(2);
    await tap(app, go);
    expect(find.text('Prescription-only medicine'), findsNothing, reason: 'the register stands for it');
    final s = await last(app);
    expect(s['controlled'], {'patient': 'Kim Sample', 'idNo': '0700000009', 'prescriber': 'Dr Test', 'prescriberReg': '', 'rxNo': 'RX-78'});
    expect((now(tester).controlled, now(tester).scanned), (null, null));
    await app.close();
  });

  testWidgets('a prescription is confirmed, an allergy needs a reason, and credit over the limit is recorded', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: basics);
    await ring(app, 'rx', 8);
    sale(tester).customer('pat', 'Pat Example');
    sale(tester).method(const PaymentMethod(id: 'credit', name: 'Credit', type: 'credit'));
    await app.settle();
    final had = (await app.rows('sales')).length;
    await tap(app, charge());
    await tap(app, find.text('Prescription verified'));
    expect(find.textContaining('penicillin allergy recorded for Pat Example'), findsWidgets);
    await shot(tester, 'till-allergy');
    await tap(app, find.text('Sell anyway'));
    await tester.enterText(find.byKey(const Key('reason')), 'Taken before, no reaction');
    await app.settle(2);
    await tap(app, find.text('Confirm'));
    expect((await app.rows('sales')).length, had + 1);
    expect(await log(app, 'Clinical warning overridden'), [contains('Taken before, no reaction')]);
    // the made-up session is an administrator (a Finance role): the limit is recorded without a question
    final s = await last(app);
    expect((rec(s['creditOver'])['limit'], rec(s['creditOver'])['adds'], rec(s['creditOver'])['finance']), (5000, 8000, true));
    await app.close();
  });

  testWidgets('a role gives no more discount than its limit, and says why it goes over a credit limit', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: (d) {
      basics(d);
      d.put('roles', {'id': 'trainee', 'name': 'Trainee', 'permissions': ['pos.sell', 'pos.discount', 'shifts', 'customers', 'pos.pay'], 'maxDiscount': 10, 'permsVersion': 5});
    });
    await asRole(app, 'trainee');
    await ring(app, 'q', 9);
    sale(tester).discount(1000);
    await app.settle();
    final had = (await app.rows('sales')).length;
    await tap(app, charge());
    expect(find.textContaining('Your role may give at most 10% discount (UGX 900 on this sale)'), findsOneWidget);
    sale(tester).discount(900);
    sale(tester).customer('pat', 'Pat Example');
    sale(tester).method(const PaymentMethod(id: 'credit', name: 'Credit', type: 'credit'));
    await app.settle();
    await tap(app, charge());
    expect(find.text('Over the credit limit'), findsOneWidget);
    expect(find.textContaining('owes UGX 0. This sale adds UGX 8,100 on credit, over the limit of UGX 5,000'), findsOneWidget);
    expect((await app.rows('sales')).length, had);
    await tester.enterText(find.byKey(const Key('credit-reason')), 'Pays on Friday');
    await app.settle(2);
    await tap(app, find.text('Sell on credit'));
    final s = await last(app);
    expect((s['discount'], rec(s['creditOver'])['reason']), (900, 'Pays on Friday'));
    expect(await log(app, 'Credit limit exceeded'), [contains('Pays on Friday')]);
    expect(await log(app, 'Discount given'), [contains('UGX 900')]);
    await app.close();
  });

  for (final (name, size) in [('phone', const Size(360, 640)), ('tablet', const Size(1280, 800))]) {
    testWidgets('Proformas on a $name: find, see it as it prints, sell it, delete it', (tester) async {
      final app = AppOnScreen(tester);
      Rec quote(String id, String who, Map<String, Object?> more) => {'id': id, 'number': id.toUpperCase(), 'date': '2026-12-2${id.length}T09:00:00.000Z', 'type': 'retail', 'branchId': 'main', 'status': 'Open', 'customerId': 'pat',
            'customerName': who, 'subtotal': 3000, 'discount': 0, 'tax': 0, 'total': 3000, 'createdBy': 'Tia Sample',
            'items': [{'id': 'q', 'name': 'Quilmax 5mg', 'qty': 3, 'price': 1000, 'cost': 400}], ...more};
      await app.open('/proformas', size: size, change: (d) {
        basics(d);
        d.put('proformas', quote('pf-1', 'Pat Example', {}));
        d.put('proformas', quote('pf-22', 'Kim Sample', {'status': 'Converted', 'saleNumber': 'R-9'}));
      });
      expect(find.text('Converted → R-9'), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'Sell'), findsOneWidget, reason: 'a converted one is not sold again');
      await shot(tester, 'proformas-$name');
      await tap(app, find.byKey(const Key('proforma-PF-1')));
      expect(find.descendant(of: find.byKey(const Key('receipt')), matching: find.textContaining('PROFORMA')), findsWidgets);
      await shot(tester, 'proforma-view-$name');
      await tap(app, find.widgetWithText(TextButton, 'Close'));
      await tap(app, find.byTooltip('Delete PF-22'));
      await tap(app, find.widgetWithText(FilledButton, 'Delete'));
      expect([for (final p in await app.rows('proformas')) p['id']].contains('pf-22'), isFalse);
      await tap(app, find.widgetWithText(FilledButton, 'Sell'));
      final s = app.container.read(saleControllerProvider(false));
      expect((s.lines.single.qty, s.proforma?['id'], s.customerId), (3, 'pf-1', 'pat'));
      expect(tester.takeException(), isNull);
      await app.close();
    });
  }
}
