// Refunding a sale, or returning part of it (src/pages/Sales.tsx doRefund and doReturn, src/components/RefundSheet.tsx).
// The whole sale: it is marked refunded and every unit goes back to stock in the batches it came from. Part of it: a
// credit note of its own (core/rules/returns.dart); the sale is not changed. One transaction each, checked against the
// sale as it is now: another device may have refunded or returned it since the list was drawn.
import '../../../core/data/record_store.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart' show Money;
import '../../../core/rules/day_close.dart';
import '../../../core/rules/insurance.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/kits.dart';
import '../../../core/rules/packs.dart' show unitScaleAt;
import '../../../core/rules/returns.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/tenders.dart' show Tender;

class RefundProblem implements Exception {
  RefundProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Refunds above this need a manager's approval unless a manager refunds (Settings: refundApproveAbove; 0 = never).
const refundApproveAbove = 100000.0;

const refundReasons = ['Customer returned it', 'Wrong medicine or strength', 'Wrong price or quantity', 'Side effect or reaction', 'Sold twice by mistake', 'Other'];

/// What a refund gives back: money to the customer, a debt cancelled, a share no longer billed to the insurer.
({double back, double unpaid, double insurer}) refundMoney(Sale sale) {
  final insurer = insurerShare(sale.raw);
  final back = sale.paid;
  final unpaid = sale.total - back - insurer;
  return (back: back, unpaid: unpaid > 0 ? unpaid : 0.0, insurer: insurer);
}

/// How the money goes back, in the cashier's words.
String refundHow(Sale sale, double back, String Function(num) money) {
  if (back <= 0) return 'Nothing was paid, so no money goes back.';
  final p = sale.payment.isEmpty ? 'Cash' : sale.payment;
  if (RegExp('mobile|momo|airtel|mtn', caseSensitive: false).hasMatch(p)) {
    return 'Send ${money(back)} back to the customer by Mobile Money. RxPOS records the refund; it does not send the money.';
  }
  if (RegExp('cash', caseSensitive: false).hasMatch(p)) return 'Give ${money(back)} back from the cash drawer.';
  return 'Pay ${money(back)} back the way it was paid ($p).';
}

/// The same for a sale paid several ways.
String howBack(Iterable<Tender> tenders, String Function(num) money) {
  final parts = [for (final t in tenders) if (t.amount > 0) '${money(t.amount)} ${t.type.toLowerCase().contains('cash') ? 'in cash from the drawer' : 'by ${t.method}'}'];
  return parts.isEmpty ? 'Nothing was paid, so no money goes back.' : 'Give back ${parts.join(' and ')}. RxPOS records it; money other than cash is paid back by hand.';
}

/// The stock a sale's line moved: a kit's medicines, else its batches (no batch: stock from before batches).
List<(String productId, String? batchId, double qty)> stockParts(Rec item) {
  if (kitStockParts(item) case final kit?) return kit;
  final id = '${item['id'] ?? ''}', alloc = recs(item['alloc']);
  if (alloc.isEmpty) return [(id, null, num0(item['qty']))];
  return [for (final a in alloc) (id, a['batchId'] == null ? null : '${a['batchId']}', num0(a['qty']))];
}

String _branchOf(Rec sale) => truthy(sale['branchId']) ? '${sale['branchId']}' : mainBranch;
String _by(String by) => by.isEmpty ? '' : ' · approved by $by';

/// A closed day's sale is not refunded or returned in part until an administrator reopens the day (the owner, 2 Jan 2027).
String closedRefundWords(Object? number) => '$number is from a closed day or month, so it can\'t be refunded. An administrator can reopen it on the Shifts page.';
Future<void> _notClosed(RecordStore store, Rec sale) async {
  if (inClosedDay(sale, closedSet(await store.rows('dayCloses')))) throw RefundProblem(closedRefundWords(sale['number']));
}

/// Refund the whole sale. [reason] and who approved it are kept on the sale and in the audit log.
Future<void> refundSale(RecordStore store, Sale sale, {required String user, required PharmacySettings settings, String reason = '', String approvedBy = ''}) => store.update((d) async {
      final cur = await store.get('sales', sale.id);
      if (cur == null || cur['status'] == 'refunded') throw RefundProblem('${sale.number} was already refunded; nothing was changed');
      await _notClosed(store, cur);
      if ((await store.where('sales', 'returnOf', sale.id)).isNotEmpty) {
        throw RefundProblem('Part of ${sale.number} was returned in the meantime; nothing was changed. Open it again to return what is left.');
      }
      final branch = _branchOf(cur), why = firstOf(reason.trim(), 240);
      d.put('sales', {...cur, 'status': 'refunded', 'refundedBy': user, 'refundedAt': d.now, if (why.isNotEmpty) 'refundReason': why, if (approvedBy.isNotEmpty) 'refundApprovedBy': approvedBy});
      for (final i in recs(cur['items'])) {
        for (final (id, batchId, qty) in stockParts(i)) {
          // a medicine whose unit of issue changed since the sale goes back in its new unit
          d.move(productId: id, qty: qty * unitScaleAt(await store.get('products', id), cur['date']), type: 'Refund', ref: '${cur['number']}', user: user, batchId: batchId, branchId: branch);
        }
      }
      d.audit(user, 'Refund', '${cur['number']} · ${settings.money(num0(cur['total']))}${why.isEmpty ? '' : ' · $why'}${_by(approvedBy)}', branch);
    });

/// Return part of a sale (or what is left of it): the credit note that was made.
Future<Rec> returnPart(RecordStore store, Sale sale, List<({int line, num qty})> picks, {required String user, required PharmacySettings settings, String reason = '', String approvedBy = ''}) =>
    store.update((d) async {
      final cur = await store.get('sales', sale.id);
      if (cur == null || cur['status'] == 'refunded') throw RefundProblem('${sale.number} was already refunded; nothing was changed');
      await _notClosed(store, cur);
      final got = planReturn(cur, await store.where('sales', 'returnOf', sale.id), picks, settings.decimalPlaces), plan = got.plan;
      if (plan == null) throw RefundProblem(got.error ?? 'Choose what is returned');
      final branch = _branchOf(cur), why = reason.trim();
      final ret = d.put('sales', {
        ...returnRecord(cur, plan, reason: why, approvedBy: approvedBy),
        'number': await d.number('CN', branchId: branch), 'date': d.now, 'branchId': branch, 'cashier': user,
      });
      for (final i in recs(ret['items'])) {
        for (final (id, batchId, qty) in stockParts(i)) {
          d.move(productId: id, qty: -qty * unitScaleAt(await store.get('products', id), cur['date']), type: 'Refund', ref: '${ret['number']}', user: user, batchId: batchId, branchId: branch);
        }
      }
      final lines = [for (final i in recs(ret['items'])) '${jsText(-num0(i['qty']))} × ${i['name']}'].join(', ');
      d.audit(user, 'Return', '${ret['number']} of ${cur['number']}: $lines · ${settings.money(-num0(ret['total']))} back${why.isEmpty ? '' : ' · $why'}${_by(approvedBy)}', branch);
      return ret;
    });
