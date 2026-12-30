// Money in and out of each account (src/finance.js ledger / accountBalances / loanBalance): sales paid in, refunds,
// purchases paid, supplier refunds, expenses, client / supplier / loan payments, loans received, deposits, withdrawals
// and transfers between accounts. Each account starts from its opening balance.
import '../../../core/rules/balances.dart';
import '../../../core/rules/cash_moves.dart' show isSafeMove;
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/tenders.dart';

const cashDrawer = 'cash-drawer';

class LedgerEntry {
  const LedgerEntry({required this.ref, required this.date, required this.desc, this.inAmount = 0, this.outAmount = 0, required this.account, required this.kind, this.party});

  /// Which record this money comes from, e.g. `sale:s1:0` (the parts of a split payment are numbered)
  final String ref;
  final String date, desc, account, kind;

  /// A payment's side: customer, supplier, insurer or loan
  final String? party;
  final double inAmount, outAmount;
}

double _n(Object? v) => (v as num?)?.toDouble() ?? 0;
String _acct(Object? v) => v == null || '$v'.isEmpty ? cashDrawer : '$v';
String _note(String before, Object? v) => truthy(v) ? '$before$v' : '';

/// Every inflow and outflow with the account it hit, oldest first.
List<LedgerEntry> ledger(Map<String, List<Map<String, Object?>>> t) {
  final e = <LedgerEntry>[];
  List<Map<String, Object?>> rows(String table) => t[table] ?? const [];
  String nameOf(String table, Object? id, [String field = 'name']) => '${rows(table).where((x) => x['id'] == id).firstOrNull?[field] ?? ''}';
  for (final s in rows('sales')) {
    if (s['imported'] == true) continue; // history copied from the old system: its money was handled there
    final paid = _n(s['paid'] ?? s['total']);
    // each tender into its own account (a split sale)
    final tenders = tendersOf(s);
    for (final (n, x) in tenders.indexed) {
      final how = tenders.length > 1 ? ' (${x.method})' : '', account = _acct(x.bankId);
      if (truthy(s['returnOf'])) {
        e.add(LedgerEntry(ref: 'sale:${s['id']}:$n', date: '${s['date']}', desc: 'Return ${s['number']} of ${truthy(s['returnOfNumber']) ? s['returnOfNumber'] : 'a sale'}$how', outAmount: -x.amount, account: account, kind: 'Refunds'));
        continue;
      }
      if (paid <= 0) continue;
      e.add(LedgerEntry(ref: 'sale:${s['id']}:$n', date: '${s['date']}', desc: 'Sale ${s['number']}${_note(' – ', s['customerName'])}$how', inAmount: x.amount, account: account, kind: 'Sales'));
      if (s['status'] == 'refunded') {
        e.add(LedgerEntry(ref: 'refund:${s['id']}:$n', date: '${truthy(s['refundedAt']) ? s['refundedAt'] : s['date']}', desc: 'Refund ${s['number']}', outAmount: x.amount, account: account, kind: 'Refunds'));
      }
    }
  }
  for (final p in rows('purchases')) {
    if (p['imported'] == true) continue;
    final paid = _n(p['paid'] ?? p['total']);
    if (paid > 0) e.add(LedgerEntry(ref: 'purchase:${p['id']}', date: '${p['date']}', desc: 'Purchase ${_note('', p['invoice'])} – ${p['supplierName'] ?? ''}', outAmount: paid, account: _acct(p['bankId']), kind: 'Purchases'));
  }
  for (final r in rows('supplierReturns')) {
    if (r['settle'] == 'cash' && _n(r['total']) > 0) {
      e.add(LedgerEntry(ref: 'return:${r['id']}', date: '${r['date']}', desc: 'Refund for return ${r['number']} – ${r['supplierName'] ?? ''}', inAmount: _n(r['total']), account: _acct(r['bankId']), kind: 'Supplier returns'));
    }
  }
  for (final x in rows('expenses')) {
    final cat = nameOf('expenseCategories', x['categoryId']);
    e.add(LedgerEntry(ref: 'expense:${x['id']}', date: '${x['date']}', desc: '${cat.isEmpty ? 'Expense' : cat}${_note(': ', x['description'])}', outAmount: _n(x['amount']), account: _acct(x['bankId']), kind: 'Expenses'));
  }
  for (final p in rows('payments')) {
    final kind = '${p['kind']}';
    final who = switch (kind) {
      'customer' => nameOf('customers', p['partyId']),
      'supplier' => nameOf('suppliers', p['partyId']),
      'insurer' => nameOf('insurers', p['partyId']),
      _ => nameOf('loans', p['partyId'], 'lender'),
    };
    final incoming = kind == 'customer' || kind == 'insurer'; // step 22: an insurer paying its claims
    final label = {'customer': 'Payment from', 'insurer': 'Payment from', 'supplier': 'Payment to', 'loan': 'Loan repayment to'}[kind] ?? 'Payment';
    e.add(LedgerEntry(ref: 'payment:${p['id']}', date: '${p['date']}', desc: '$label $who', inAmount: incoming ? _n(p['amount']) : 0, outAmount: incoming ? 0 : _n(p['amount']), account: _acct(p['bankId']), kind: 'Payments', party: kind));
  }
  // cash paid into or out of the till; money moved to the safe is still the pharmacy's cash at hand
  for (final m in rows('cashMoves').where((m) => !isSafeMove(m))) {
    final out = m['kind'] == 'out';
    e.add(LedgerEntry(ref: 'cash:${m['id']}', date: '${m['date']}', desc: 'Cash ${out ? 'paid out of' : 'paid into'} the till: ${_note('', m['reason'])}${_note(' – ', m['note'])} (${_note('', m['user'])})',
        inAmount: out ? 0 : _n(m['amount']), outAmount: out ? _n(m['amount']) : 0, account: cashDrawer, kind: 'Till cash in/out'));
  }
  for (final l in rows('loans')) {
    e.add(LedgerEntry(ref: 'loan:${l['id']}', date: '${l['date']}', desc: 'Loan received from ${l['lender'] ?? ''}', inAmount: _n(l['amount']), account: _acct(l['bankId']), kind: 'Loans'));
  }
  for (final x in rows('bankTx')) {
    // deposit: cash → bank; withdrawal: bank → cash; transfer: from → to
    final type = '${x['type']}';
    final from = type == 'Deposit' ? cashDrawer : '${truthy(x['fromId']) ? x['fromId'] : x['bankId']}';
    final to = type == 'Withdrawal' ? cashDrawer : type == 'Deposit' ? '${x['bankId']}' : '${x['toId']}';
    final desc = '$type${_note(' – ', x['note'])}';
    e.add(LedgerEntry(ref: 'bank:${x['id']}', date: '${x['date']}', desc: desc, outAmount: _n(x['amount']), account: from, kind: 'Banking'));
    e.add(LedgerEntry(ref: 'bank:${x['id']}', date: '${x['date']}', desc: desc, inAmount: _n(x['amount']), account: to, kind: 'Banking'));
  }
  // entries of the same moment stay in this order
  final order = [for (final (i, x) in e.indexed) (i, x)]..sort((a, b) => switch (a.$2.date.compareTo(b.$2.date)) { 0 => a.$1 - b.$1, final by => by });
  return [for (final (_, x) in order) x];
}

/// Each account's balance: its opening balance + what came in and went out. [win]: a device keeping recent history
/// (stage 4): the cloud's brought-forward figures + the entries from the window start (src/finance.js accountBalances).
Map<String, double> accountBalances(Map<String, List<Map<String, Object?>>> t, {BalanceWindow? win}) {
  final bal = {for (final b in t['banks'] ?? const <Map<String, Object?>>[]) '${b['id']}': _n(b['opening'])};
  if (win != null) {
    for (final MapEntry(:key, :value) in win.all('account', {for (final x in entryTables) x: t[x] ?? const []}).entries) {
      bal[key] = (bal[key] ?? 0) + value;
    }
    return bal;
  }
  for (final x in ledger(t)) {
    bal[x.account] = (bal[x.account] ?? 0) + x.inAmount - x.outAmount;
  }
  return bal;
}

({double total, double repaid, double balance}) loanBalance(Map<String, Object?> loan, Iterable<Map<String, Object?>> payments, {BalanceWindow? win}) {
  final repaid = win != null ? win.one('loan', '${loan['id']}', {'payments': payments}, sources: [payments]) : payments.where((p) => p['kind'] == 'loan' && p['partyId'] == loan['id']).fold(0.0, (a, p) => a + _n(p['amount']));
  // rounded to cents: 50,000 × 1.10 must be 55,000, not 55,000.00000000001
  final total = round(_n(loan['amount']) * (1 + _n(loan['interestRate']) / 100), 2);
  return (total: total, repaid: repaid, balance: total - repaid);
}

/// The cash book of one account between two days: the balance before [from], each entry with the balance after it,
/// totals in and out, and the closing balance. It starts from the balance the accounts show ([win]: with the money from
/// before this phone's history) less what is listed.
({double opening, List<(LedgerEntry, double)> rows, double totalIn, double totalOut, double closing}) cashBook(Map<String, List<Map<String, Object?>>> t, String account,
    {required String from, required String to, BalanceWindow? win, String Function(String?) day = dayOf}) {
  final all = ledger(t).where((e) => e.account == account).toList();
  var bal = (accountBalances(t, win: win)[account] ?? 0) - all.fold(0.0, (a, e) => a + e.inAmount - e.outAmount);
  var opening = bal;
  final rows = <(LedgerEntry, double)>[];
  for (final e in all) {
    bal += e.inAmount - e.outAmount;
    final d = day(e.date);
    if (d.compareTo(from) < 0) {
      opening = bal;
    } else if (d.compareTo(to) <= 0) {
      rows.add((e, bal));
    }
  }
  return (opening: opening, rows: rows, totalIn: rows.fold(0.0, (a, x) => a + x.$1.inAmount), totalOut: rows.fold(0.0, (a, x) => a + x.$1.outAmount), closing: rows.isEmpty ? opening : rows.last.$2);
}
