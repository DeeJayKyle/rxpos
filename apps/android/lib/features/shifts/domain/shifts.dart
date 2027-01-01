// Shifts and cash-up (src/pages/Shifts.tsx): a cashier opens a shift with a float and closes it by counting the drawer;
// what the drawer should hold is worked out in core/rules/cash_moves.dart.
import '../../../core/data/record_store.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/shift.dart';
import '../../../core/rules/cash_moves.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/insurance.dart';
import '../../../core/entities/settings.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/momo_cashup.dart';
import '../../../core/rules/shift_report.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/tenders.dart';

class ShiftSummary {
  const ShiftSummary({required this.count, required this.total, required this.byMethod, required this.discounts, required this.refunds,
      required this.refundTotal, required this.expectedCash, required this.cash, required this.credit, this.insured = 0, this.float = 0});
  final double float;
  final int count, refunds;
  /// step 22: billed to insurers (owed by them, not the clients)
  final double total, discounts, refundTotal, expectedCash, credit, insured;
  final Rec byMethod;

  /// Every part of the drawer's cash (core/rules/cash_moves.dart).
  final CashParts cash;
  Rec toJson() => {'count': count, 'total': total, 'byMethod': byMethod, 'discounts': discounts, 'refunds': refunds, 'refundTotal': refundTotal, 'expectedCash': expectedCash,
    'cash': cashRecord(cash, float), 'credit': credit, if (insured > 0) 'insured': insured};
}

/// The other tables that move a drawer's cash; the sales are passed on their own.
const drawerTables = ['payments', 'expenses', 'cashMoves'];
Future<Tables> drawerRows(RecordStore store) async => {for (final t in drawerTables) t: await store.rows(t)};

/// What happened during a shift: sales by payment method, refunds, returns, discounts, expected cash (src/pages/Shifts.tsx
/// shiftSummary). [other]: the [drawerTables].
ShiftSummary shiftSummary(Shift shift, Iterable<Sale> sales, {Tables other = const {}, String? now}) {
  final end = shift.closedAt ?? now ?? DateTime.now().toUtc().toIso8601String();
  final branch = shift.branchId.isEmpty ? mainBranch : shift.branchId;
  final all = [for (final s in sales) s.raw.isEmpty ? s.toRecord() : s.raw];
  bool within(Object? d) => '${d ?? ''}'.compareTo(shift.openedAt) >= 0 && '${d ?? ''}'.compareTo(end) <= 0;
  final mine = all.where((s) => s['cashier'] == shift.user && within(s['date']) && (truthy(s['branchId']) ? s['branchId'] : mainBranch) == branch).toList();
  final valid = mine.where((s) => !isReturn(s) && s['status'] != 'refunded').toList(), returns = mine.where(isReturn).toList(), kept = [...valid, ...returns];
  final refunds = all.where((s) => s['status'] == 'refunded' && s['refundedBy'] == shift.user && within(s['refundedAt'])).toList();
  double sum(Iterable<Rec> list, double Function(Rec) of) => list.fold(0.0, (a, s) => a + of(s));
  double total(Rec s) => num0(s['total']);
  final cash = shiftCash({...other, 'sales': all}, {'id': shift.id, 'user': shift.user, 'branchId': shift.branchId, 'openedAt': shift.openedAt}, end);
  return ShiftSummary(
    count: valid.length, total: sum(valid, total), byMethod: byMethod(kept), discounts: sum(valid, (s) => num0(s['discount'])),
    refunds: refunds.length + returns.length, refundTotal: sum(refunds, total) - sum(returns, total),
    expectedCash: cash.expected(shift.float), cash: cash, credit: sum(kept, clientOwes), insured: sum(kept, insurerShare), float: shift.float,
  );
}

Future<Map<String, Object?>> openShift(RecordStore store, {required String userId, required String user, required double float, String branchId = mainBranch, String Function(num)? fmt}) =>
    store.update((d) {
      final s = d.put('shifts', {'id': uid(), 'userId': userId, 'user': user, 'branchId': branchId, 'openedAt': d.now, 'float': float, 'date': d.now});
      d.audit(user, 'Shift opened', 'Float ${fmt == null ? tidy(float) : fmt(float)}', branchId);
      return s;
    });

/// What an open shift holds now: its sales and the drawer's cash, and the mobile money each network should show.
Future<({ShiftSummary sum, MomoSums momo})> shiftNow(RecordStore store, Shift open, PharmacySettings settings, {Iterable<Sale>? sales, String? now}) async {
  final end = now ?? DateTime.now().toUtc().toIso8601String(), all = sales?.toList() ?? [for (final r in await store.rows('sales')) Sale.fromRecord(r)];
  final raw = [for (final s in all) s.raw.isEmpty ? s.toRecord() : s.raw];
  return (sum: shiftSummary(open, all, other: await drawerRows(store), now: end), momo: momoExpected({'sales': raw}, settings.raw, open.toRecord(), end));
}

String _plain(num n) => '${tidy(n)}';

/// Blind: what was counted goes on record before the expected cash is shown.
Future<void> noteBlindCount(RecordStore store, Shift open, ShiftSummary sum, MomoSums want, {required Map<String, num> counts, Object? mtn, Object? airtel, String Function(num) fmt = _plain}) => store.update((d) {
      final momo = momoAudit(momoCashup(want, mtn: mtn, airtel: airtel), fmt);
      d.audit(open.user, 'Cash-up counted (blind)', ['Counted ${fmt(countedOf(counts))} before seeing the expected ${fmt(sum.expectedCash)}', if (momo.isNotEmpty) momo].join('; '), open.branchId);
    });

/// Close a shift with the cash counted ([counts]: note value → how many, plus 'coins' as an amount) and the mobile money
/// totals as typed. [sales]: null reads them now.
Future<Map<String, Object?>> closeShift(RecordStore store, Shift open, Iterable<Sale>? sales, {required Map<String, num> counts, String note = '', bool blind = false, Object? mtn, Object? airtel, String? handover,
    PharmacySettings settings = const PharmacySettings(), String Function(num) fmt = _plain}) async {
  final counted = countedOf(counts), live = await shiftNow(store, open, settings, sales: sales), sum = live.sum, off = counted - sum.expectedCash;
  final momo = momoCashup(live.momo, mtn: mtn, airtel: airtel), was = '${open.raw['handover'] ?? ''}', left = (handover ?? was).trim(), next = left.length > 300 ? left.substring(0, 300) : left;
  return store.update((d) async {
    final now = await store.get('shifts', open.id) ?? open.toRecord();
    if (truthy(now['closedAt'])) throw StateError('This shift is already closed.');
    final rec = d.put('shifts', {...now, 'closedAt': d.now, 'counts': counts, 'counted': counted, 'expected': sum.expectedCash, 'variance': off, 'note': note,
      if (next.isNotEmpty || was.isNotEmpty) ...{'handover': next, 'handoverAt': next == was ? now['handoverAt'] : d.now},
      'summary': sum.toJson(), if (hasMomo(momo)) 'momo': momo, if (blind) 'blind': true}); // step 20: counted before the expected cash was shown
    final said = momoAudit(momo, fmt);
    d.audit(open.user, blind ? 'Shift closed (blind count)' : 'Shift closed',
        ['Expected ${fmt(sum.expectedCash)}, counted ${fmt(counted)}, ${off >= 0 ? 'over' : 'short'} ${fmt(off.abs())}', if (said.isNotEmpty) said].join('; '), open.branchId);
    return rec;
  });
}

/// Cash into or out of the drawer during the shift (src/cashmoves.ts).
Future<void> payCash(RecordStore store, Shift open, {required bool out, required double amount, required String reason, String note = '', String Function(num) fmt = _plain}) {
  if (amount <= 0) throw ArgumentError('Enter an amount more than 0');
  final said = note.length > 200 ? note.substring(0, 200) : note;
  return store.update((d) {
    d.put('cashMoves', {'id': uid(), 'date': d.now, 'branchId': open.branchId, 'shiftId': open.id, 'user': open.user, 'kind': out ? 'out' : 'in', 'amount': tidy(amount), 'reason': reason, 'note': said});
    d.audit(open.user, reason == movedToSafe ? 'Cash moved to the safe' : out ? 'Cash paid out' : 'Cash paid in', '${fmt(amount)} · $reason${said.isEmpty ? '' : ' · $said'}', open.branchId);
  });
}

Future<void> leaveNote(RecordStore store, String shiftId, String text) => store.update((d) async {
      final s = await store.get('shifts', shiftId), note = text.length > 300 ? text.substring(0, 300) : text;
      if (s == null) return;
      d.put('shifts', {...s, 'handover': note, 'handoverAt': d.now});
      d.audit('${s['user']}', 'Note for the next shift', note.isEmpty ? 'removed' : note, '${s['branchId'] ?? mainBranch}');
    });

Future<void> readNotes(RecordStore store, String shiftId, List<String> ids) => store.update((d) async {
      final s = await store.get('shifts', shiftId);
      if (s == null) return;
      final all = {...(s['readNotes'] as List? ?? const []), ...ids}.toList();
      d.put('shifts', {...s, 'readNotes': all.length > 20 ? all.sublist(all.length - 20) : all});
    });

/// A correction to a closed shift's count and note, with the reason; what it was before stays on it.
Future<void> saveShiftEdit(RecordStore store, String id, {required Rec counts, required String note, required String reason, Object? mtn, Object? airtel, required String by, String Function(num) fmt = _plain}) => store.update((d) async {
      final was = await store.get('shifts', id);
      if (was == null) throw StateError('The shift is no longer on this device');
      final next = editedShift(was, counts: counts, note: note, reason: reason, mtn: mtn, airtel: airtel, by: by, at: d.now), said = momoAudit(next['momo'], fmt);
      d.put('shifts', next);
      d.audit(by, 'Closed shift edited', "${was['user']} ${'${was['openedAt']}'.split('T').first}: counted ${fmt(num0(was['counted']))} → ${fmt(num0(next['counted']))}${said.isEmpty ? '' : '; $said'}"
          '${was['note'] == next['note'] ? '' : ', note "${was['note'] ?? ''}" → "${next['note']}"'} · ${reason.trim()}', '${was['branchId'] ?? mainBranch}');
    });

/// A day of a person's work with sales outside any shift: one shift to create (src/shiftsfromsales.js).
class PlannedShift {
  PlannedShift({required this.user, required this.userId, required this.branchId, required this.day, required this.openedAt, required this.closedAt});
  final String user, userId, branchId, day;
  String openedAt, closedAt;
  int sales = 0;
  double total = 0;
}

String _localDay(String iso) {
  final d = DateTime.tryParse(iso)?.toLocal();
  return d == null ? (iso.length >= 10 ? iso.substring(0, 10) : iso) : '${d.year}-${'${d.month}'.padLeft(2, '0')}-${'${d.day}'.padLeft(2, '0')}';
}

/// Past sales made outside any shift → one shift per person, branch and day, first sale to last (the owner's request,
/// 2026-11-20). Writes nothing: the owner reviews the list and approves it (the owner's law: no change without approval).
List<PlannedShift> shiftsFromSales(Iterable<Sale> sales, Iterable<Shift> shifts, Map<String, String> userIdByName, {String? now}) {
  final end = now ?? DateTime.now().toUtc().toIso8601String();
  String br(String b) => b.isEmpty ? mainBranch : b;
  final list = shifts.toList();
  bool covered(Sale s) => list.any((sh) => sh.user == s.cashier && br(sh.branchId) == br(s.branchId) && s.date.compareTo(sh.openedAt) >= 0 && s.date.compareTo(sh.closedAt ?? end) <= 0);
  final groups = <String, PlannedShift>{};
  for (final s in sales) {
    if (s.date.isEmpty || s.cashier.isEmpty || s.raw['training'] == true || covered(s)) continue;
    final day = _localDay(s.date), key = '${s.cashier}|${br(s.branchId)}|$day';
    final g = groups.putIfAbsent(key, () => PlannedShift(user: s.cashier, userId: '${s.raw['cashierId'] ?? userIdByName[s.cashier.trim().toLowerCase()] ?? ''}', branchId: br(s.branchId), day: day, openedAt: s.date, closedAt: s.date));
    if (s.date.compareTo(g.openedAt) < 0) g.openedAt = s.date;
    if (s.date.compareTo(g.closedAt) > 0) g.closedAt = s.date;
    g.sales++;
    if (s.status != 'refunded') g.total += s.total;
  }
  return groups.values.toList()..sort((a, b) => a.openedAt.compareTo(b.openedAt) != 0 ? a.openedAt.compareTo(b.openedAt) : a.user.compareTo(b.user));
}

/// Save the approved shifts: no float, no cash count ("rebuilt"), each with what its sales add up to; one audit line.
Future<void> createRebuiltShifts(RecordStore store, List<PlannedShift> plan, Iterable<Sale> sales, {required String approvedBy}) async {
  final other = await drawerRows(store);
  await store.update((d) {
      d.everyBranch = true;
      for (final g in plan) {
        final rec = {'id': uid(), 'userId': g.userId, 'user': g.user, 'branchId': g.branchId, 'openedAt': g.openedAt, 'closedAt': g.closedAt, 'date': g.openedAt, 'float': 0,
          'rebuilt': true, 'counts': const <String, Object?>{}, 'counted': null, 'variance': null, 'note': 'Rebuilt from past sales (no cash count)'};
        final sum = shiftSummary(Shift.fromRecord(rec), sales, other: other);
        d.put('shifts', {...rec, 'summary': sum.toJson(), 'expected': sum.expectedCash});
      }
      d.audit(approvedBy, 'Shifts rebuilt from past sales (approved by the owner)',
          '${plan.length} shift(s): ${plan.take(20).map((g) => '${g.user} ${g.day}').join('; ')}${plan.length > 20 ? '…' : ''}', mainBranch);
    });
}
