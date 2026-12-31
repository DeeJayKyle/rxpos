// A made-up pharmacy the size of the large one in tests/bench.mjs (its seed()): 2,000 medicines with a batch each, 15,000
// sales over the last 360 days and their 32,000 stock lines, and the built-in catalogue.
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:rxpos/core/database/app_database.dart';

const largeProducts = 2000, largeSales = 15000;

/// Adds it to a phone that has the made-up pharmacy open (its people, settings and sign-in stay as they are).
Future<void> addLargePharmacy(AppDatabase db, {DateTime? now, int products = largeProducts, int sales = largeSales}) async {
  final at = (now ?? DateTime.now()).toUtc();
  String iso(double days) => at.subtract(Duration(minutes: (days * 1440).round())).toIso8601String();
  String day(int n) => at.add(Duration(days: n)).toIso8601String().substring(0, 10);
  final rows = <RecordsCompanion>[];
  void add(String t, String id, Map<String, Object?> rec) => rows.add(RecordsCompanion.insert(t: t, id: id, json: jsonEncode({...rec, 'id': id}), updatedAt: Value(iso(0))));
  String name(int i) => 'Sample Medicine $i ${const ['500mg', '250mg', '10mg', '100ml'][i % 4]}';
  int price(int i) => 100 + (i % 50) * 50;
  int cost(int i) => 60 + (i % 50) * 30;
  for (var i = 0; i < products; i++) {
    add('products', 'p$i', {
      'name': name(i), 'generic': 'Generic ${i % 300}', 'form': const ['Tablets', 'Capsules', 'Syrups'][i % 3], 'unit': 'Tablet', 'price': price(i), 'cost': cost(i),
      'reorder': 10, 'barcode': '7${'$i'.padLeft(9, '0')}', 'category': const ['Analgesics', 'Antibiotics', 'Vitamins'][i % 3],
    });
    add('batches', 'b$i', {'productId': 'p$i', 'batch': 'B$i', 'expiry': day(30 + (i % 600)), 'cost': cost(i)});
    add('movements', 'm$i', {'productId': 'p$i', 'qty': 100000, 'type': 'Opening stock', 'batchId': 'b$i', 'branchId': 'main', 'date': iso(400)});
  }
  for (var i = 0; i < sales; i++) {
    final date = iso(i / sales * 360), qty = 1 + i % 3;
    final items = [
      for (final k in [i % products, (i * 7) % products])
        {'id': 'p$k', 'name': 'Sample Medicine $k', 'qty': qty, 'price': price(k), 'cost': cost(k), 'alloc': [{'batchId': 'b$k', 'qty': qty}]},
    ];
    final total = items.fold<int>(0, (s, x) => s + (x['qty']! as int) * (x['price']! as int));
    add('sales', 's$i', {
      'number': 'R$i', 'date': date, 'type': 'retail', 'branchId': 'main', 'items': items, 'subtotal': total, 'discount': 0, 'tax': 0, 'total': total, 'payment': 'Cash',
      'paid': total, 'customerId': 'walk-in', 'customerName': 'Walk-in Customer', 'cashier': 'Bench User', 'status': 'completed',
    });
    for (final (j, x) in items.indexed) {
      add('movements', 'sm$i-$j', {'productId': x['id'], 'qty': -qty, 'type': 'Sale', 'ref': 'R$i', 'batchId': 'b${'${x['id']}'.substring(1)}', 'branchId': 'main', 'date': date});
    }
  }
  await db.batch((b) => b.insertAll(db.records, rows, mode: InsertMode.insertOrReplace));
}

/// A delivery of [lines] medicines, saved as a draft with id `long`.
Future<void> addLongDelivery(AppDatabase db, {required String userId, int lines = 120, DateTime? now}) async {
  final at = (now ?? DateTime.now()).toUtc().toIso8601String();
  final form = {
    'supplierId': '', 'invoice': 'LONG-1', 'date': at.substring(0, 10), 'markup': 30, 'notes': '',
    'lines': [
      for (var i = 0; i < lines; i++)
        {'key': 'k$i', 'productId': 'p$i', 'qty': '${10 + i}', 'total': '${(10 + i) * 100}', 'cost': '100', 'batch': 'L$i', 'expiry': '2030-06-30', 'price': '150', 'hue': i},
    ],
  };
  final rec = {'id': 'long', 'kind': 'delivery', 'branchId': 'main', 'userId': userId, 'userName': 'Tia Sample', 'startedAt': at, 'date': at, 'updatedAt': at, 'data': form};
  await db.into(db.records).insertOnConflictUpdate(RecordsCompanion.insert(t: 'drafts', id: 'long', json: jsonEncode(rec), updatedAt: Value(at)));
}
