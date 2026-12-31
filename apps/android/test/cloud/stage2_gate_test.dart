// The Stage 2 gate, the new app's half (tool/gate-stage2.mjs starts the local cloud and does the other half): on a real
// pharmacy of the local cloud, a morning's work with no connection, saved in a file as on a phone, the app stopped and
// opened again, then sent. What this app then says the stock, money and debts are goes to RXPOS_GATE_OUT, for today's
// React app to be compared with. Fictional pharmacy only.
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/batch.dart';
import 'package:rxpos/core/entities/movement.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/purchase.dart';
import 'package:rxpos/core/entities/sale.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/entities/shift.dart';
import 'package:rxpos/core/rules/balances.dart' show entryTables;
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/core/rules/stock.dart';
import 'package:rxpos/core/rules/tenders.dart' show totalByMethod;
import 'package:rxpos/core/sync/sync_engine.dart';
import 'package:rxpos/features/auth/data/auth_repository.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/finance/domain/ledger.dart';
import 'package:rxpos/features/people/domain/balances.dart';
import 'package:rxpos/features/reports/domain/report_tabs.dart';
import 'package:rxpos/features/reports/domain/statements.dart';
import 'package:rxpos/features/reports/domain/weekly.dart';
import 'package:rxpos/features/sales_history/domain/refund.dart';
import 'package:rxpos/features/sales_pos/domain/cart.dart';
import 'package:rxpos/features/shifts/domain/shifts.dart';
import 'package:rxpos/features/stock/domain/delivery.dart';

void main() {
  final base = Platform.environment['RXPOS_CLOUD'], ownerKey = Platform.environment['RXPOS_OWNER_KEY'], out = Platform.environment['RXPOS_GATE_OUT'];
  final skip = base == null || ownerKey == null || out == null ? 'run by tool/gate-stage2.mjs' : null;

  test('a sale, a refund and a delivery made offline, then sent', () async {
    final owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
    Future<Map<String, Object?>> own(String path, Map<String, Object?> body) async => ((await owner.post<Object?>(path, data: body)).data as Map).cast();
    const email = 'gina@test.rx', password = 'gina-pass-1234', start = '2026-11-01T08:00:00.000Z';
    final t = (await own('/tenants', {'name': 'Gate Sample Pharmacy', 'admin': {'name': 'Gina Admin', 'email': email, 'password': password}}))['tenant']! as Map<String, Object?>;
    await own('/tenants/${t['id']}', {'features': {'catalog': false, 'weather': false, 'promos': false}});
    Map<String, Object?> rec(String t, String id, Map<String, Object?> r) => {'t': t, 'id': id, 'rec': r};
    await own('/tenants/${t['id']}/records', {'records': [
      for (final (id, name, unit, price, cost, qty) in [('g1', 'Amoxa 500mg Caps', 'Capsule', 500, 300, 100), ('g2', 'Brufa 400mg Tabs', 'Tablet', 200, 90, 60), ('g3', 'Cefo Syrup', 'Bottle', 12500, 8750, 9)]) ...[
        rec('products', id, {'name': name, 'unit': unit, 'price': price, 'cost': cost, 'reorder': 0}),
        rec('batches', '$id-b', {'productId': id, 'batch': 'OLD-$id', 'expiry': '2030-01-31', 'cost': cost, 'received': '2026-11-01'}),
        rec('movements', '$id-m', {'productId': id, 'batchId': '$id-b', 'qty': qty, 'type': 'Opening stock', 'date': start, 'branchId': 'main', 'user': 'Gina Admin'}),
      ],
      rec('customers', 'c1', {'name': 'Sample Client', 'phone': '0700000001'}),
      rec('suppliers', 's1', {'name': 'Sample Wholesalers'}),
    ]});

    final dir = Directory.systemTemp.createTempSync('rxpos-gate-'), file = File('${dir.path}/phone.sqlite');
    var db = AppDatabase(NativeDatabase(file));
    var store = RecordStore(db);
    final signedIn = await AuthRepository(dio: Dio(BaseOptions(baseUrl: base!)), db: db, cloudUrl: base).signIn(email: email, password: password);
    final session = (signedIn as SignedIn).session;
    Dio cloud() => Dio(BaseOptions(baseUrl: base, headers: {'Authorization': 'Bearer ${session.token}'}));
    await SyncEngine(dio: cloud(), db: db, cloudUrl: base).run();

    // from here the phone has no connection
    final settings = PharmacySettings.fromRecord(await store.settingsRecord());
    Future<List<Product>> medicines() async => (await store.rows('products')).map(Product.fromRecord).toList();
    Future<StockView> stock() async => StockView(products: await medicines(),
        batches: (await store.rows('batches')).map(Batch.fromRecord), index: StockIndex.of((await store.rows('movements')).map(Movement.fromRecord)));
    Future<Map<String, Object?>> sell(Map<String, double> what, Checkout c) async {
      final view = await stock(), list = await medicines();
      return completeSale(store, cart: [
        for (final MapEntry(key: id, value: qty) in what.entries)
          () {
            final p = list.firstWhere((p) => p.id == id);
            return CartLine(id: id, name: p.name, price: p.price, cost: p.cost, qty: qty, max: view.stockOf(id));
          }(),
      ], c: c, settings: settings, stock: view, wholesale: false, cashier: session.userName);
    }

    const cash = PaymentMethod(id: 'cash', name: 'Cash', type: 'cash');
    final credit = settings.methods.firstWhere((m) => m.type == 'credit');
    await openShift(store, userId: session.userId, user: session.userName, float: 20000);
    await sell({'g1': 7, 'g3': 1}, const Checkout(method: cash, tendered: 20000, discount: 150));
    final wrong = await sell({'g2': 30}, const Checkout(method: cash));
    await sell({'g1': 10, 'g2': 5}, Checkout(method: credit, customerId: 'c1', customerName: 'Sample Client'));
    final many = await sell({'g3': 3}, const Checkout(method: cash));
    await refundSale(store, Sale.fromRecord(wrong), user: session.userName, settings: settings, reason: 'Wrong medicine');
    await returnPart(store, Sale.fromRecord(many), [(line: 0, qty: 1)], user: session.userName, settings: settings, reason: 'One not needed');
    // Stage 3: a sale paid three ways, and cash taken out of and put into the drawer
    await sell({'g1': 9, 'g2': 4}, const Checkout(method: splitMethod, customerId: 'c1', customerName: 'Sample Client', parts: [
      {'method': 'Cash', 'type': 'cash', 'amount': 3100},
      {'method': 'Mobile Money', 'type': 'momo', 'amount': 1200},
      {'method': 'Credit', 'type': 'credit', 'amount': 1000},
    ]));
    final open = Shift.fromRecord((await store.rows('shifts')).single);
    await payCash(store, open, out: true, amount: 2600, reason: 'Transport');
    await payCash(store, open, out: false, amount: 700, reason: 'Change brought in');
    final products = {for (final p in await medicines()) p.id: p};
    await receiveDelivery(store, products: products, settings: settings, receivedBy: session.userName, supplierId: 's1', supplierName: 'Sample Wholesalers', invoice: 'INV-77', paid: 5000, lines: const [
      DeliveryLine(productId: 'g1', qty: 2, recvPack: 'Box', recvSize: 100, newPack: true, unitCost: 31000, price: 550, batch: 'NEW1', expiry: '2031-06-30'),
      DeliveryLine(newName: 'Dolo Gel', qty: 6, unitCost: 4300, price: 6500, batch: 'D1', expiry: '2029-02-28'),
    ]);
    // Stage 6: an expense and a loan, for the income statement and the cash flow
    await store.update((d) {
      d.put('expenses', {'id': 'gx1', 'date': today(), 'categoryId': '', 'description': 'Sample rent', 'amount': 3700, 'bankId': 'cash-drawer'});
      d.put('loans', {'id': 'gl1', 'lender': 'Pretend Sacco', 'amount': 20000, 'interestRate': 0, 'date': today(), 'bankId': 'cash-drawer'});
    });
    final waiting = (await db.select(db.outbox).get()).length;
    expect(waiting, greaterThan(15));

    // the app is stopped with everything still waiting, opened again, and the connection is back
    await db.close();
    db = AppDatabase(NativeDatabase(file));
    store = RecordStore(db);
    expect((await db.select(db.outbox).get()).length, waiting);
    final r = await SyncEngine(dio: cloud(), db: db, cloudUrl: base).run();
    expect(r.refused, 0);
    expect(await db.select(db.outbox).get(), isEmpty);
    await SyncEngine(dio: cloud(), db: db, cloudUrl: base).run(); // once more: nothing is sent or counted twice

    // Stage 8: today's React app and this one sell side by side (tool/gate-stage2.mjs drives the other), first with both
    // connected, then both without a connection, the last bottle on each
    Future<void> tell(String what, [String text = '']) async => File('$out.$what').writeAsStringSync(text);
    Future<String> hear(String what) async {
      final f = File('$out.$what');
      for (var i = 0; i < 1200 && !f.existsSync(); i++) {
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      return f.readAsStringSync();
    }

    Future<SyncResult> sync() => SyncEngine(dio: cloud(), db: db, cloudUrl: base).run();
    await tell('ready', jsonEncode({'slug': t['slug'], 'email': email, 'password': password}));
    final before = (await store.rows('sales')).length;
    await hear('selling');
    await sell({'g3': (await stock()).stockOf('g3') - 1}, const Checkout(method: cash));
    for (var i = 0; i < 6; i++) {
      await sell({'g1': 1.0 + i, 'g2': 1}, const Checkout(method: cash));
      expect((await sync()).refused, 0);
      await Future<void>.delayed(const Duration(milliseconds: 400));
    }
    await tell('sold');
    await hear('offline');
    expect((await stock()).stockOf('g3'), 1, reason: 'this phone does not know the other device sold it');
    await sell({'g3': 1}, const Checkout(method: cash));
    await sell({'g1': 3}, Checkout(method: credit, customerId: 'c1', customerName: 'Sample Client'));
    await tell('offline-too');
    final theirs = (jsonDecode(await hear('back')) as List).cast<String>();
    Future<Set<String>> numbers() async => {for (final s in await store.rows('sales')) '${s['number']}'};
    for (var i = 0; i < 20 && !(await numbers()).containsAll(theirs); i++) {
      expect((await sync()).refused, 0);
      await Future<void>.delayed(const Duration(milliseconds: 500));
    }
    expect((await numbers()).length, before + 9 + theirs.length, reason: 'every sale of both, once');
    expect(await db.select(db.outbox).get(), isEmpty);
    expect((await stock()).stockOf('g3'), -1, reason: 'both sold the last bottle; both sales stay');

    // what the new app says now
    final view = await stock(), list = await medicines(), sales = (await store.rows('sales')).map(Sale.fromRecord).toList();
    final purchases = (await store.rows('purchases')).map(Purchase.fromRecord).toList(), payments = await store.rows('payments');
    final tables = {for (final t in drawerTables) t: await store.rows(t)};
    final shift = shiftSummary(Shift.fromRecord((await store.rows('shifts')).single), sales, other: tables);
    final balances = accountBalances({...tables, for (final t in ['banks', ...entryTables]) t: await store.rows(t)});
    final byMethod = <String, double>{};
    for (final s in sales.where((s) => s.status != 'refunded')) {
      totalByMethod(s.raw).forEach((k, v) => byMethod[k] = (byMethod[k] ?? 0) + v);
    }
    // Stage 6: the reports for today
    final all = {for (final t in {...entryTables, 'banks', 'sales', 'purchases', 'expenses', 'movements'}) t: await store.rows(t)};
    final per = Period(from: today(), to: today(), branch: 'all', sales: all['sales']!, purchases: all['purchases']!, expenses: all['expenses']!, movements: all['movements']!);
    final lost = per.writeOffs({for (final p in list) p.id: p}), flow = cashFlow(ledger(all), from: today(), to: today(), closingNow: balances.values.fold(0, (a, v) => a + v));
    final week = weeklyStats(all['sales']!, weekStart(DateTime.now()));
    File(out!).writeAsStringSync(jsonEncode({
      'income': {
        'Sales (excluding tax)': per.revenue, 'Less: cost of goods sold': -per.cogs, 'Gross profit': per.revenue - per.cogs, 'Total operating expenses': -(per.expenseTotal + lost),
        'Net profit': per.revenue - per.cogs - per.expenseTotal - lost, 'Tax collected (not income)': per.tax,
      },
      'cashflow': {
        'Cash and bank at the start': flow.opening, for (final (label, amount) in [...flow.operating, ...flow.financing]) label: amount,
        'Net cash from running the pharmacy': flow.operatingTotal, 'Net cash from loans': flow.financingTotal, 'Change in cash and bank': flow.net, 'Cash and bank at the end': flow.closing,
      },
      'week': {'Sales': week.total, 'Transactions': week.count, 'Average basket': week.basket, 'Gross profit': week.profit},
      'slug': t['slug'], 'email': email, 'password': password,
      'stock': {for (final p in list) p.name: view.stockOf(p.id)},
      'prices': {for (final p in list) p.name: p.price},
      'stockValue': stockValue(list.where((p) => view.stockOf(p.id) > 0), view.batchesOf).value,
      'client': customerBalance('c1', sales, payments),
      'supplier': supplierBalance('s1', purchases, payments, await store.rows('returns')),
      'shiftSales': shift.total, 'expectedCash': shift.expectedCash,
      'accounts': balances,
      'byMethod': byMethod,
      'sales': sales.length, 'numbers': [for (final s in sales) s.number],
    }));
    await db.close();
    dir.deleteSync(recursive: true);
  }, skip: skip, timeout: const Timeout(Duration(minutes: 6)));
}
