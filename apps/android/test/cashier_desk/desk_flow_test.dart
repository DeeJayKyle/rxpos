// The cashier desk: a dispenser sends a sale, the cashier is paid for exactly that, the dispenser hands it over. Fictional
// pharmacy and people. With RXPOS_SHOTS=<folder> the pages are saved as pictures.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/rules/cashier_desk.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/rules/slip_code.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/cashier_desk/application/desk.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';
import 'package:rxpos/features/sales_pos/domain/cart.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const dispenser = {'pos.sell', 'pos.wholesale', 'pos.discount', 'inventory.view', 'sales.view'};
const cashier = {'pos.sell', 'pos.wholesale', 'pos.pay', 'sales.view', 'reports', 'dashboard'};

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Future<void> Function(Edit) basics(AppOnScreen app, {bool on = true}) => (d) async {
        d.put('products', {'id': 'q', 'name': 'Quilmax 5mg', 'unit': 'Tablet', 'price': 1000, 'cost': 400});
        d.put('batches', {'id': 'qa', 'productId': 'q', 'batch': 'QA1', 'expiry': '2031-06-30', 'cost': 400});
        d.move(productId: 'q', qty: 20, type: 'Purchase', branchId: 'main', batchId: 'qa');
        final st = await app.store.settingsRecord();
        d.saveSettings(on ? withDesk({...st, 'homeDeliveries': true}, 'main', on: true, at: d.now) : st);
      };

  ProviderContainer box(WidgetTester t) => ProviderScope.containerOf(t.element(find.byType(Navigator).first));
  SaleController sale(WidgetTester t) => box(t).read(saleControllerProvider(false).notifier);
  SaleState now(WidgetTester t) => box(t).read(saleControllerProvider(false));
  Future<void> tap(AppOnScreen app, Finder f) async {
    await app.tester.ensureVisible(f);
    await app.tester.pump(const Duration(milliseconds: 400));
    await app.tester.tap(f);
    await app.settle();
  }

  Future<void> ring(AppOnScreen app, double qty) async {
    final d = await app.live(() => sale(app.tester).tillData());
    await app.live(() => sale(app.tester).add(d.byId['q']!));
    sale(app.tester).count('q', qty);
    await app.settle();
  }

  Future<List<Rec>> tokens(AppOnScreen app) async => (await app.rows('drafts')).where((d) => d['kind'] == 'desk').toList();

  /// Another person at the same pharmacy sent this sale
  Future<Rec> sent(AppOnScreen app, {double qty = 5, String by = 'Amina Example'}) => app.live(() async {
        final snap = SaleState(lines: [CartLine.fromJson({'id': 'q', 'name': 'Quilmax 5mg', 'price': 1000, 'cost': 400, 'qty': qty})]).toSnapshot();
        return app.store.update((d) => d.put('drafts', deskRecord({...snap, 'id': 'tok-$qty'}, userId: 'other', user: by, branch: 'main', mode: 'retail', token: 'B${qty.toInt()}', till: 'other-till', total: qty * 1000, hours: 2, at: d.now)));
      });

  testWidgets('a dispenser sends the sale to the cashier: nothing is sold yet, and its stock is kept', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: basics(app), can: dispenser);
    await ring(app, 15);
    expect(find.textContaining('Send to cashier'), findsOneWidget);
    expect(find.textContaining('Charge UGX'), findsNothing);
    await shot(tester, 'desk-till-dispenser');
    final before = (await app.rows('sales')).length, moves = (await app.rows('movements')).length;
    await tap(app, find.textContaining('Send to cashier'));
    await app.until(find.byKey(const Key('desk-token')));
    await shot(tester, 'desk-token');
    final t = (await tokens(app)).single;
    expect((t['status'], t['total'], t['count'], t['mode']), ('waiting', 15000, 1, 'retail'));
    expect('${t['token']}', matches(r'^[A-HJ-NP-Z]1$'));
    expect(((await app.rows('sales')).length, (await app.rows('movements')).length), (before, moves));
    await tap(app, find.text('Next customer'));
    expect(now(tester).lines, isEmpty);
    // 15 of the 20 are kept for that customer
    final left = await app.live(() => sale(tester).tillData());
    expect(left.stockOf('q'), 5);
    await ring(app, 5);
    sale(tester).count('q', 5);
    await app.settle();
    expect(() => sale(tester).count('q', 6), throwsA(isA<CartProblem>()));
    await app.close();
  });

  testWidgets('the cashier takes the payment of a locked token, once', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: basics(app), can: cashier);
    final t = await sent(app);
    await app.settle();
    await shot(tester, 'desk-till-cashier');
    await tap(app, find.textContaining('B5 · UGX 5,000'));
    expect(find.byKey(const Key('token-locked')), findsOneWidget);
    expect((now(tester).desk?['id'], now(tester).lines.single.qty), (t['id'], 5));
    expect(() => sale(tester).count('q', 2), throwsA(isA<CartProblem>()));
    expect(() => sale(tester).discount(500), throwsA(isA<CartProblem>()));
    expect(now(tester).lines.single.qty, 5);
    expect((await tokens(app)).single['taking'], isNotNull);
    await shot(tester, 'desk-till-paying');
    await tap(app, find.textContaining('Charge UGX'));
    await app.until(find.byKey(const Key('sale-done-banner')));
    expect(find.byKey(const Key('sale-deliver')), findsOneWidget);
    final s = (await app.rows('sales')).firstWhere((x) => x['desk'] != null), paid = (await tokens(app)).single;
    expect((s['total'], rec(s['desk'])['id'], rec(s['desk'])['by']), (5000, t['id'], 'Amina Example'));
    expect((paid['status'], paid['saleId'], paid['taking']), ('paid', s['id'], null));
    expect([for (final a in await app.rows('audit')) a['action']], contains('Token paid'));
    // the same token again: refused before anything is saved
    await tap(app, find.text('New sale'));
    final d = await app.live(() => sale(tester).tillData()), had = (await app.rows('sales')).length;
    Object? why;
    await app.live(() async {
      try {
        await completeSale(app.store, cart: [CartLine.fromJson({'id': 'q', 'name': 'Quilmax 5mg', 'price': 1000, 'cost': 400, 'qty': 5})], c: Checkout(method: d.methods.first), settings: d.settings, stock: d.stock, wholesale: false, cashier: 'Two', desk: t);
      } catch (e) {
        why = e;
      }
    });
    expect('$why', contains('has just been paid at another till'));
    expect((await app.rows('sales')).length, had);
    await app.close();
  });

  testWidgets('the desk page: send back, send again, find by slip, hand over, report', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/cashier', change: basics(app), can: cashier);
    await sent(app);
    await app.settle();
    await shot(tester, 'desk-page');
    await tap(app, find.widgetWithText(OutlinedButton, 'Send back'));
    await tester.enterText(find.byKey(const Key('reason')), 'wants fewer');
    await app.settle();
    await tap(app, find.widgetWithText(FilledButton, 'Send back'));
    expect((await tokens(app)).single['returnedWhy'], 'wants fewer');
    expect(find.textContaining('sent back by'), findsWidgets);
    await tap(app, find.text('Send again'));
    expect((await tokens(app)).single['status'], 'waiting');
    // the printed slip's code opens it on the till
    await tester.enterText(find.byKey(const Key('desk-find')), slipCode('tok-5.0').toLowerCase());
    await tap(app, find.text('Open'));
    expect(now(tester).desk?['token'], 'B5');
    await tap(app, find.textContaining('Charge UGX'));
    await app.until(find.byKey(const Key('sale-done-banner')));
    await tap(app, find.text('New sale'));
    GoRouter.of(tester.element(find.byKey(const Key('till-more')))).go('/cashier');
    await app.settle();
    await tap(app, find.text('Report'));
    expect(find.textContaining('1 token paid'), findsWidgets);
    await shot(tester, 'desk-report');
    await tap(app, find.text('Desk'));
    await tap(app, find.text('Hand over'));
    expect((await tokens(app)).single['status'], 'handed');
    expect(find.text('PAID'), findsNothing);
    await app.close();
  });

  testWidgets('a token already paid at another till is not charged again; taking it back frees the stock', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: basics(app), can: {...cashier, 'approve'}, size: const Size(390, 844));
    final t = await sent(app);
    await app.settle();
    await app.live(() => sale(tester).openToken(t));
    await app.settle();
    await shot(tester, 'desk-phone-paying');
    // the other till's sale arrives by sync
    await app.live(() => app.store.update((d) => d.put('sales', {'id': 'away', 'number': 'R-away', 'date': d.now, 'branchId': 'main', 'cashier': 'Cate Example', 'status': 'completed', 'total': 5000, 'paid': 5000, 'payment': 'Cash', 'items': const <Object?>[], 'desk': {'id': t['id'], 'token': 'B5', 'by': 'Amina Example', 'byId': 'other', 'sentAt': t['sentAt']}})));
    await app.settle();
    final had = (await app.rows('sales')).length;
    await tap(app, find.byKey(const Key('bar-charge')));
    expect(find.textContaining('already paid (R-away)'), findsOneWidget);
    expect((await app.rows('sales')).length, had);
    expect(now(tester).lines, isEmpty);
    final u = await sent(app, qty: 4);
    expect(await app.live(() => sale(tester).takeBack(u)), isFalse);
    expect((now(tester).desk, now(tester).lines.single.qty), (null, 4));
    expect(now(tester).lines.single.max, 20, reason: 'its own stock is free again, so more of it can be added');
    expect((await tokens(app)).where((x) => x['id'] == u['id']), isEmpty);
    await app.close();
  });

  testWidgets('switched off: the till charges as before and the menu has no desk; the settings switch turns it on', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/settings', change: basics(app, on: false));
    expect(find.text('Cashier Desk'), findsNothing);
    expect(find.text('Home Deliveries'), findsNothing);
    final sw = find.byKey(const Key('quick-cashierDesk'));
    await tap(app, sw);
    await tap(app, find.text('Switch on'));
    final d = await app.live(() => box(tester).read(pharmacyProvider.future));
    expect(deskOnAt(d), isTrue);
    expect([for (final a in await app.rows('audit')) '${a['details']}'].any((x) => x.startsWith('Cashier desk at ') && x.endsWith(': on')), isTrue);
    expect(box(tester).read(permissionsProvider).value, contains('pos.pay'));
    await app.close();
  });
}
