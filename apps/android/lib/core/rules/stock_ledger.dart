// A medicine's movements at one branch with the balance after each (src/stockledger.ts). A device that keeps only recent
// history starts from the cloud's brought-forward balance, shown as the first line.
import 'js.dart';

const openingLine = 'Balance brought forward';
double _round(double n) => jsRound(n * 1e6) / 1e6;
String _branch(Rec r, String k) => '${r[k] ?? ''}'.isEmpty ? 'main' : '${r[k]}';

/// What this device's window says was in stock at its start. [stock]: the cloud's { branch, product, qty } figures
double openingOf(List<Rec> stock, String productId, [String branchId = 'main']) =>
    _round(stock.where((b) => b['product'] == productId && _branch(b, 'branch') == branchId).fold(0, (a, b) => a + num0(b['qty'])));

/// The lines, oldest first, each with `bal`. [window]: the day this device's history starts ('' = all of it)
List<Rec> stockLedger(Iterable<Rec> movements, {required String productId, String branchId = 'main', String window = '', List<Rec> stock = const []}) {
  var bal = window.isEmpty ? 0.0 : openingOf(stock, productId, branchId);
  final first = bal;
  final mine = [
    for (final m in movements)
      if (m['productId'] == productId && _branch(m, 'branchId') == branchId && (window.isEmpty || '${m['date'] ?? ''}'.compareTo(window) >= 0)) m,
  ];
  final order = [for (final (i, m) in mine.indexed) (i, m)]
    ..sort((a, b) => switch ('${a.$2['date'] ?? ''}'.compareTo('${b.$2['date'] ?? ''}')) { 0 => a.$1 - b.$1, final n => n });
  return [
    if (window.isNotEmpty) {'id': 'opening', 'opening': true, 'date': window, 'type': openingLine, 'ref': '', 'user': '', 'qty': 0, 'bal': tidy(first)},
    for (final (_, m) in order) {...m, 'bal': tidy(bal = _round(bal + num0(m['qty'])))},
  ];
}
