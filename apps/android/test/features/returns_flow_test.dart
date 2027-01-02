// Refunds and part returns as Sales History does them (src/pages/Sales.tsx doRefund and doReturn), corrected sales that
// changed meanwhile, and what the receipt says about each (src/pages/Sales.tsx Receipt).
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/batch.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/sale.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/rules/show_date.dart';
import 'package:rxpos/core/rules/stock.dart';
import 'package:rxpos/features/sales_history/domain/refund.dart';
import 'package:rxpos/features/sales_history/domain/sale_edit.dart';
import 'package:rxpos/features/sales_pos/domain/receipt_lines.dart';

void main() {
  const st = PharmacySettings(name: 'Sample Pharmacy');
  late AppDatabase db;
  late RecordStore store;
  setUp(() {
    db = AppDatabase(NativeDatabase.memory());
    store = RecordStore(db);
  });
  tearDown(() => db.close());

  final base = <String, Object?>{
    'id': 's1', 'number': 'R00001', 'date': '2026-11-01T09:00:00.000Z', 'branchId': 'main', 'payment': 'Cash', 'cashier': 'Tia', 'customerId': 'walk-in', 'customerName': 'Walk-in Customer',
    'type': 'retail', 'subtotal': 7000, 'discount': 0, 'tax': 0, 'total': 7000, 'paid': 7000, 'tendered': 10000, 'status': 'completed',
    'items': [
      {'id': 'a', 'name': 'Calmex 500mg', 'price': 100, 'cost': 60, 'qty': 30, 'pack': {'name': 'Strip', 'size': 10, 'count': 3, 'price': 1000},
        'alloc': [{'batchId': 'a1', 'qty': 20, 'batch': 'A1', 'expiry': '2027-01-31'}, {'batchId': 'a2', 'qty': 10, 'batch': 'A2', 'expiry': '2028-01-31'}]},
      {'id': 'b', 'name': 'Zinco Syrup', 'price': 4000, 'cost': 2500, 'qty': 1, 'alloc': [{'batchId': 'b1', 'qty': 1, 'batch': 'B1'}]},
    ],
  };
  Future<Sale> put([Rec more = const {}]) async {
    await store.update((d) => d.put('sales', {...base, ...more}));
    return Sale.fromRecord((await store.get('sales', 's1'))!);
  }

  Future<List<(Object?, Object?, Object?, Object?)>> moves() async => [for (final m in await store.rows('movements')) (m['productId'], m['batchId'], m['qty'], m['ref'])];

  test('part of a sale: a credit note, stock back to the last batch first, the sale unchanged; then the rest, to zero', () async {
    final s = await put();
    final note = await returnPart(store, s, const [(line: 0, qty: 20)], user: 'Tia', settings: st, reason: 'Customer returned it', approvedBy: 'Ada');
    expect((note['returnOf'], note['returnOfNumber'], note['total'], note['paid'], note['payment']), ('s1', 'R00001', -2000, -2000, 'Cash'));
    expect('${note['number']}', contains('CN'));
    expect((await moves()).toSet(), {('a', 'a2', 10, note['number']), ('a', 'a1', 10, note['number'])});
    expect((await store.get('sales', 's1'))!['status'], 'completed');
    final audit = (await store.rows('audit')).single;
    expect((audit['action'], audit['details']), ('Return', '${note['number']} of R00001: 20 × Calmex 500mg · UGX 2,000 back · Customer returned it · approved by Ada'));

    // the whole sale can't be refunded now (its stock would come back twice), nor more returned than is left
    await expectLater(refundSale(store, s, user: 'Tia', settings: st), throwsA(predicate((e) => '$e'.startsWith('Part of R00001 was returned in the meantime'))));
    await expectLater(returnPart(store, s, const [(line: 0, qty: 20)], user: 'Tia', settings: st), throwsA(isA<RefundProblem>()));
    expect((await moves()).length, 2, reason: 'nothing saved when refused');

    final rest = await returnPart(store, s, const [(line: 0, qty: 10), (line: 1, qty: 1)], user: 'Tia', settings: st);
    final all = await store.rows('sales');
    expect(all.fold<num>(0, (a, x) => a + num0(x['total'])), 0);
    expect(rest['number'], isNot(note['number']));
    expect((await moves()).fold<num>(0, (a, m) => a + num0(m.$3)), 31);
  });

  test('a whole refund happens once, even from a list drawn before', () async {
    final s = await put();
    await refundSale(store, s, user: 'Tia', settings: st, reason: 'Sold twice by mistake', approvedBy: 'Ada');
    final cur = (await store.get('sales', 's1'))!;
    expect((cur['status'], cur['refundReason'], cur['refundApprovedBy']), ('refunded', 'Sold twice by mistake', 'Ada'));
    final n = (await moves()).length;
    await expectLater(refundSale(store, s, user: 'Tia', settings: st), throwsA(predicate((e) => '$e' == 'R00001 was already refunded; nothing was changed')));
    await expectLater(returnPart(store, s, const [(line: 1, qty: 1)], user: 'Tia', settings: st), throwsA(isA<RefundProblem>()));
    expect((await moves()).length, n);
  });

  test('a medicine counted in another unit since the sale goes back in its new unit', () async {
    await store.update((d) => d.put('products', {'id': 'b', 'name': 'Zinco Syrup', 'unitChanges': [{'at': '2026-11-05T00:00:00.000Z', 'factor': 100}]}));
    await refundSale(store, await put(), user: 'Tia', settings: st);
    expect((await moves()).where((m) => m.$1 == 'b').single.$3, 100);
  });

  final a = Product.fromRecord({'id': 'a', 'name': 'Calmex 500mg', 'price': 100, 'cost': 60}), b = Product.fromRecord({'id': 'b', 'name': 'Zinco Syrup', 'price': 4000, 'cost': 2500});
  StockView view([Product? other]) => StockView(products: [a, other ?? b], batches: const [Batch(id: 'a1', productId: 'a', batch: 'A1')], index: StockIndex.of(const []));
  List<EditLine> linesOf(Sale s) => [for (final i in s.items) EditLine(id: i.id, name: i.name, price: i.price, qty: i.qty, cost: i.cost, original: i)];
  Future<Rec> edit(Sale s, List<EditLine> lines, {StockView? stock, double discount = 0}) => editSale(store, s,
      lines: lines, customerId: 'walk-in', customerName: 'Walk-in Customer', payment: 'Cash', methodType: 'cash', discount: discount, reason: 'typo', user: 'Tia', stock: stock ?? view(), settings: st);

  test('a correction is refused when the sale was changed, refunded or returned since it was opened', () async {
    final s = await put();
    final less = [linesOf(s).first.copyWith(qty: 20), linesOf(s).last];
    // changed on another device: the sale now has another time on it than the one opened
    await expectLater(edit(Sale.fromRecord({...s.raw, 'updatedAt': '2020-01-01T00:00:00.000Z'}), less), throwsA(isA<SaleEditStale>()));
    final now = Sale.fromRecord((await store.get('sales', 's1'))!);
    await returnPart(store, now, const [(line: 1, qty: 1)], user: 'Tia', settings: st);
    await expectLater(edit(now, less), throwsA(isA<SaleEditStale>()));
    expect((await store.rows('movements')).where((m) => m['type'] == 'Sale edit'), isEmpty);
  });

  test('a correction keeps VAT per item, loyalty points used, and refuses a medicine counted in another unit since', () async {
    final s = await put({
      'taxRate': 18, 'taxBreakdown': [{'category': 'standard', 'rate': 18, 'net': 3000, 'tax': 540}, {'category': 'exempt', 'rate': 0, 'net': 4000, 'tax': 0}], 'tax': 540,
      'items': [{...(base['items'] as List).first as Map, 'taxCategory': 'standard', 'tax': 540}, {...(base['items'] as List).last as Map, 'taxCategory': 'exempt', 'tax': 0}],
      'rewards': {'points': 50, 'pointsValue': 500},
    });
    final rec = await edit(s, [linesOf(s).first.copyWith(qty: 20), linesOf(s).last]);
    final tax = num0(rec['tax']);
    expect((rec['taxBreakdown'] as List).fold<num>(0, (x, r) => x + num0((r as Map)['tax'])), tax);
    expect(num0(rec['total']), 6000 - 500 + tax);
    expect(tax, lessThan(360), reason: 'the points come off before VAT');
    expect(recs(rec['items']).map((i) => i['taxCategory']), ['standard', 'exempt']);
    expect(rec['rewards'], s.raw['rewards']);
    final changed = Product.fromRecord({...b.raw, 'unitChanges': [{'at': '2026-11-05T00:00:00.000Z', 'factor': 100}]});
    final again = Sale.fromRecord((await store.get('sales', 's1'))!);
    await expectLater(edit(again, linesOf(again), stock: view(changed)), throwsA(predicate((e) => '$e'.startsWith('Zinco Syrup has been counted in another unit since this sale.'))));
  });

  group('the receipt', () {
    List<String> said(Rec sale, [ReceiptExtras x = noExtras, PharmacySettings s = st]) => [for (final l in receiptLines({...base, ...sale}, s, x)) [l.a, if (l.b.isNotEmpty) l.b, ...l.more].join(' | ')];

    test('a cash sale: packs, batch and expiry, change', () {
      final t = said(const {});
      expect(t, containsAll(['Calmex 500mg | UGX 3,000 | 3 × Strip (10) @ UGX 1,000 · Exp 31/01/2027', 'Zinco Syrup | UGX 4,000 | 1 × UGX 4,000 · B/N B1', 'TOTAL | UGX 7,000', 'Paid (Cash) | UGX 10,000', 'Change | UGX 3,000']));
      expect(t.where((l) => l.startsWith('Customer')), isEmpty);
    });

    test('paid several ways with a part on credit; an insurer; what was returned; the branch', () {
      final split = said({'payment': 'Split', 'paid': 5000, 'tendered': 5000, 'payments': [{'method': 'Cash', 'type': 'cash', 'amount': 3000}, {'method': 'Card', 'type': 'other', 'amount': 2000}, {'method': 'Credit', 'type': 'credit', 'amount': 2000}]},
          (branch: 'Hill Branch', address: 'Plot 1', returns: [{'number': 'CN00001', 'date': '2026-11-02', 'total': -1000}], fiscal: null));
      expect(split, containsAll(['Hill Branch', 'Plot 1', 'Paid (Cash) | UGX 3,000', 'Paid (Card) | UGX 2,000', 'On credit | UGX 2,000', 'Returned CN00001 · 02/11/2026 | UGX -1,000']));
      expect(split.where((l) => l.startsWith('Balance on credit')), isEmpty);
      final ins = said({'paid': 1000, 'payment': 'Credit', 'insurance': {'insurer': 'Made Up Cover', 'scheme': 'Gold', 'memberNo': 'M1', 'share': 5000}});
      expect(ins, containsAll(['Made Up Cover (Gold) | UGX 5,000', 'Member no. M1', 'Balance on credit | UGX 1,000']));
    });

    test('a credit note says what was paid back, a refund that it was refunded', () async {
      final note = await returnPart(store, await put(), const [(line: 1, qty: 1)], user: 'Tia', settings: st);
      final t = [for (final l in receiptLines(note, st)) '${l.a} ${l.b}'.trim()];
      expect(t, containsAll(['RETURN · CREDIT NOTE', 'Return of R00001', 'Paid back (Cash) UGX 4,000']));
      expect(receiptText(note, st), contains('Return of R00001 · paid back (Cash): UGX 4,000'));
      expect(said({'status': 'refunded'}), contains('REFUNDED'));
    });

    test('EFRIS: pending, issued (with its QR code) and nothing when the pharmacy does not use it', () {
      final on = PharmacySettings.fromRecord({'name': 'Sample Pharmacy', 'efrisOn': true});
      expect(said(const {}).where((l) => l.contains('EFRIS')), isEmpty);
      expect(said(const {}, noExtras, on), contains('URA EFRIS fiscal receipt pending: reprint this receipt once the till is online.'));
      final issued = receiptLines(base, on, (branch: '', address: '', returns: const [], fiscal: {'id': 's1', 'status': 'issued', 'fdn': '123', 'qr': 'https://example.com/x'}));
      expect(issued.where((l) => l.kind == ReceiptKind.qr).single.a, 'https://example.com/x');
    });
  });

  test('dates in the chosen format', () {
    expect([showDate('2026-11-05'), showDate('2026-11-05', order: 'mdy'), showDate('2026-11-05', order: 'ymd'), showDate(null), showDate('soon')], ['05/11/2026', '11/05/2026', '2026-11-05', '', '']);
    expect([for (final d in ['2026-11-05', '2026-11-04', '2026-11-06', '2026-11-01']) friendlyWord(d, now: DateTime(2026, 11, 5, 9))], ['Today', 'Yesterday', 'Tomorrow', '']);
  });

  test('a sale from a closed day or a locked month is not refunded or returned in part, until it is reopened', () async {
    for (final day in ['2026-11-01', '2026-11']) {
      final s = await put();
      final close = {'id': 'main:$day', 'branchId': 'main', 'day': day, 'open': false};
      await store.update((d) => d.put('dayCloses', close));
      final no = throwsA(predicate((e) => '$e'.contains('closed day or month')));
      await expectLater(refundSale(store, s, user: 'Tia', settings: st), no);
      await expectLater(returnPart(store, s, const [(line: 0, qty: 20)], user: 'Tia', settings: st), no);
      expect(((await store.get('sales', 's1'))!['status'], (await moves()).length), ('completed', 0));
      await store.update((d) => d.put('dayCloses', {...close, 'open': true}));
    }
    await refundSale(store, await put(), user: 'Tia', settings: st);
    expect((await store.get('sales', 's1'))!['status'], 'refunded');
  });
}
