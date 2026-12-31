// Balance sheet and cash flow statement (src/statements.ts), worked out from what is already recorded: banks and the
// cash drawer, stock at cost, debtors, insurers, creditors, loans and the money ledger. It only reads.
import '../../../core/rules/js.dart';
import '../../finance/domain/ledger.dart' show LedgerEntry;

typedef Named = (String name, double amount);
typedef SheetGroup = ({String key, String label, List<Named> rows, double total});

double _sum(Iterable<Named> rows) => rows.fold(0, (a, r) => a + r.$2);

/// The balance sheet as at today. Only what is still owed counts; the owner's equity is assets less liabilities.
({List<SheetGroup> assets, List<SheetGroup> liabilities, double totalAssets, double totalLiabilities, double equity, double expiredStock}) balanceSheet({
  List<Rec> banks = const [], Map<String, double> balances = const {}, ({double value, double expired}) stock = (value: 0, expired: 0),
  List<Named> debtors = const [], List<Named> insurers = const [], List<Named> creditors = const [], List<Named> loans = const [],
}) {
  SheetGroup group(String key, String label, Iterable<Named> all) {
    final rows = all.toList();
    return (key: key, label: label, rows: rows, total: _sum(rows));
  }

  Iterable<Named> owed(List<Named> rows) => rows.where((r) => r.$2 > 0.005);
  final assets = [
    group('cash', 'Cash and bank', [for (final b in banks) ('${b['name'] ?? ''}', balances['${b['id']}'] ?? 0)].where((r) => r.$2.abs() > 0.005)),
    (key: 'stock', label: 'Stock at cost (not expired)', rows: <Named>[], total: stock.value),
    group('debtors', 'Customers owe (debtors)', owed(debtors)),
    group('insurers', 'Insurers owe', owed(insurers)),
  ];
  final liabilities = [group('creditors', 'Suppliers we owe (creditors)', owed(creditors)), group('loans', 'Loans still to repay', owed(loans))];
  final a = assets.fold<double>(0, (x, g) => x + g.total), l = liabilities.fold<double>(0, (x, g) => x + g.total);
  return (assets: assets, liabilities: liabilities, totalAssets: a, totalLiabilities: l, equity: a - l, expiredStock: stock.expired);
}

// how each kind of ledger entry is grouped: running the pharmacy, or borrowing and repaying. Banking only moves money
// between the pharmacy's own accounts, so it is left out.
final _lines = <(bool running, String label, bool Function(LedgerEntry e) test)>[
  (true, 'Sales received', (e) => e.kind == 'Sales'),
  (true, 'Refunds and returns paid back', (e) => e.kind == 'Refunds'),
  (true, 'Customers and insurers paying what they owed', (e) => e.kind == 'Payments' && (e.party == 'customer' || e.party == 'insurer')),
  (true, 'Paid to suppliers for purchases', (e) => e.kind == 'Purchases'),
  (true, 'Paid to suppliers on account', (e) => e.kind == 'Payments' && e.party == 'supplier'),
  (true, 'Refunds from suppliers for returns', (e) => e.kind == 'Supplier returns'),
  (true, 'Expenses paid', (e) => e.kind == 'Expenses'),
  (true, 'Till cash paid in and out', (e) => e.kind == 'Till cash in/out'),
  (false, 'Loans received', (e) => e.kind == 'Loans'),
  (false, 'Loan repayments', (e) => e.kind == 'Payments' && e.party == 'loan'),
];

typedef CashFlow = ({List<Named> operating, List<Named> financing, double operatingTotal, double financingTotal, double net, double opening, double closing});

/// The cash flow for [from] to [to] (both days included). [closingNow]: all cash and bank today, so the opening and
/// closing figures stay right on a phone that keeps only recent history.
CashFlow cashFlow(Iterable<LedgerEntry> entries, {required String from, required String to, double closingNow = 0}) {
  double net(Iterable<LedgerEntry> l) => l.fold(0, (a, e) => a + e.inAmount - e.outAmount);
  final inPeriod = <LedgerEntry>[], after = <LedgerEntry>[];
  for (final e in entries) {
    if (e.kind == 'Banking') continue;
    final d = firstOf(e.date, 10);
    if (d.compareTo(to) > 0) {
      after.add(e);
    } else if (d.compareTo(from) >= 0) {
      inPeriod.add(e);
    }
  }
  final operating = <Named>[], financing = <Named>[];
  for (final (running, label, test) in _lines) {
    final amount = net(inPeriod.where(test));
    if (amount.abs() > 0.005) (running ? operating : financing).add((label, amount));
  }
  // anything the lines above do not name still counts, so the statement always adds up
  final other = net(inPeriod.where((e) => !_lines.any((l) => l.$3(e))));
  if (other.abs() > 0.005) operating.add(('Other money in and out', other));
  final o = _sum(operating), f = _sum(financing), closing = closingNow - net(after), moved = o + f;
  return (operating: operating, financing: financing, operatingTotal: o, financingTotal: f, net: moved, opening: closing - moved, closing: closing);
}
