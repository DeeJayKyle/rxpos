// VAT per item, ported from src/tax.ts: each medicine has a tax category, each sale line is taxed by its own, and the
// sale keeps a breakdown by category (URA EFRIS codes 01 standard, 02 zero-rated, 03 exempt). VAT is added to the price.
import 'js.dart';
import 'money.dart';

typedef TaxCategory = ({String id, String label, String short, String efris});

const List<TaxCategory> taxCategories = [
  (id: 'standard', label: 'Standard rate', short: 'S', efris: '01'),
  (id: 'zero', label: 'Zero-rated (0%)', short: 'Z', efris: '02'),
  (id: 'exempt', label: 'Exempt', short: 'E', efris: '03'),
];

TaxCategory? taxCategory(Object? id) => taxCategories.where((c) => c.id == id).firstOrNull;
bool isTaxCategory(Object? id) => taxCategory(id) != null;

/// The VAT rate (%) a category carries, given the pharmacy's standard rate.
double rateOf(Object? category, Object? standardRate) => category == 'standard' ? num0(standardRate) : 0;

/// A medicine's tax category: its own, else the pharmacy's default for medicines not yet classified, else standard.
String categoryOf(Rec? product, [Rec settings = const {}]) =>
    isTaxCategory(product?['taxCategory']) ? '${product!['taxCategory']}' : isTaxCategory(settings['defaultTaxCategory']) ? '${settings['defaultTaxCategory']}' : 'standard';

/// Category labels for a list, with the rate a standard-rate item would pay.
List<({String value, String label})> categoryOptions(Object? standardRate) =>
    [for (final c in taxCategories) (value: c.id, label: c.id == 'standard' ? '${c.label} (${jsText(num0(standardRate))}%)' : c.label)];

/// The receipt discount shared over the line nets in proportion, to the unit; the remainder goes on the largest line.
List<double> shareDiscount(List<double> nets, num discount, [int decimals = 0]) {
  final total = nets.fold(0.0, (a, n) => a + n);
  final least = discount < total ? discount.toDouble() : total, d = least > 0 ? least : 0.0;
  if (d == 0 || total == 0) return List.filled(nets.length, 0);
  final shares = [for (final n in nets) round((d * n) / total, decimals)];
  final rest = round(d - shares.fold(0.0, (a, s) => a + s), decimals);
  if (rest != 0) {
    var big = 0;
    for (var k = 1; k < nets.length; k++) {
      if (nets[k] > nets[big]) big = k;
    }
    shares[big] = round(shares[big] + rest, decimals);
  }
  return shares;
}

typedef TaxLine = ({String taxCategory, double taxable, double tax});

/// A sale's VAT, line by line: [tax] is the sum of the lines', so a receipt and its lines always agree; [breakdown] has
/// one row per category present: { category, efris, rate, net, tax }.
({List<TaxLine> lines, double tax, List<Rec> breakdown}) saleTax(List<Rec> lines, {num discount = 0, Object? standardRate = 0, int decimals = 0}) {
  final nets = [for (final l in lines) lineTotal(price: num0(l['price']), qty: num0(l['qty']), discount: num0(l['discount']), decimals: decimals)];
  final shares = shareDiscount(nets, discount, decimals);
  final out = <TaxLine>[
    for (final (k, l) in lines.indexed)
      () {
        final category = isTaxCategory(l['taxCategory']) ? '${l['taxCategory']}' : 'standard';
        final taxable = round(nets[k] - shares[k], decimals), rate = rateOf(category, standardRate);
        return (taxCategory: category, taxable: taxable, tax: rate != 0 ? round((taxable * rate) / 100, decimals) : 0.0);
      }(),
  ];
  final rows = <String, ({double net, double tax})>{};
  for (final l in out) {
    final r = rows[l.taxCategory] ?? (net: 0.0, tax: 0.0);
    rows[l.taxCategory] = (net: round(r.net + l.taxable, decimals), tax: round(r.tax + l.tax, decimals));
  }
  return (
    lines: out,
    tax: round(rows.values.fold(0.0, (a, r) => a + r.tax), decimals),
    breakdown: [
      for (final c in taxCategories)
        if (rows[c.id] case final r?) {'category': c.id, 'efris': c.efris, 'rate': tidy(rateOf(c.id, standardRate)), 'net': tidy(r.net), 'tax': tidy(r.tax)},
    ],
  );
}

bool _hasBreakdown(Rec? sale) => sale?['taxBreakdown'] is List && (sale!['taxBreakdown'] as List).isNotEmpty;

/// A sale's VAT by category. A sale made before per-item VAT shows as one row "not classified" (category null).
List<Rec> breakdownOf(Rec? sale) {
  if (_hasBreakdown(sale)) return recs(sale!['taxBreakdown']);
  final net = num0(sale?['subtotal'] ?? sale?['total']) - num0(sale?['discount']);
  return [{'category': null, 'efris': '', 'rate': null, 'net': tidy(net), 'tax': tidy(num0(sale?['tax']))}];
}

/// Adds up breakdowns across sales (sign -1 for refunds): one row per category, older sales last.
List<Rec> sumBreakdowns(Iterable<(Rec?, num)> entries) {
  final rows = <String, Rec>{};
  for (final (sale, sign) in entries) {
    for (final r in breakdownOf(sale)) {
      final t = rows.putIfAbsent('${r['category'] ?? ''}', () => {'category': r['category'], 'efris': r['efris'], 'rate': r['rate'], 'net': 0, 'tax': 0});
      t['net'] = tidy(num0(t['net']) + sign * num0(r['net']));
      t['tax'] = tidy(num0(t['tax']) + sign * num0(r['tax']));
    }
  }
  return [for (final c in taxCategories) ?rows[c.id], ?rows['']];
}

/// One row's words: "VAT 18% (standard)", "Zero-rated", "Exempt", "Not classified (before per-item VAT)".
String breakdownLabel(Rec r) => r['category'] == 'standard'
    ? 'VAT ${jsText(num0(r['rate']))}% (standard)'
    : r['category'] != null && r['category'] != ''
        ? taxCategory(r['category'])!.label.replaceFirst(RegExp(r' \(0%\)$'), '')
        : 'Not classified (before per-item VAT)';

/// A receipt shows VAT by category once the sale was made with per-item VAT by a VAT-registered pharmacy.
bool showsVat(Rec? sale) => _hasBreakdown(sale) && num0(sale!['taxRate']) > 0;

/// The letter printed beside a receipt line (S, Z, E).
String lineMark(Rec? sale, Rec? item) => showsVat(sale) ? taxCategory(item?['taxCategory'])?.short ?? '' : '';

/// The receipt's VAT lines: one per category, then the total; older sales keep their one "Tax" line.
List<(String, String)> receiptVatRows(Rec? sale, String Function(num) fmt) {
  if (!showsVat(sale)) return num0(sale?['tax']) > 0 ? [('Tax', fmt(tidy(num0(sale!['tax']))))] : [];
  return [
    for (final r in recs(sale!['taxBreakdown']))
      ('${taxCategory(r['category'])?.short ?? ''} ${breakdownLabel(r)} on ${fmt(tidy(num0(r['net'])))}'.trim(), fmt(tidy(num0(r['tax'])))),
    ('Total VAT', fmt(tidy(num0(sale['tax'])))),
  ];
}
