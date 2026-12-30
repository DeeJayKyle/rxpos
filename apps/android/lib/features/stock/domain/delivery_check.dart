// G2 (1.13; src/deliverycheck.js): check a delivery by scanning each pack. The line of the medicine scanned counts
// up (ticked when all are in); anything on no line is listed as extra; before "Receive stock" what is missing or
// extra is said.
import '../../../core/entities/product.dart';
import '../../../core/rules/gs1.dart';

class DeliveryCheck {
  const DeliveryCheck({this.counts = const {}, this.extra = const []});
  final Map<String, int> counts;
  final List<({String code, String name})> extra;
}

/// The product a scanned code stands for: its barcode, or the GTIN inside a GS1 pack code.
Product? productForCode(String code, List<Product> products) {
  final c = code.trim();
  if (c.isEmpty) return null;
  final gtin = parseGs1(c)?.gtin ?? '';
  final short = gtin.replaceFirst(RegExp(r'^0+'), '');
  return products.where((p) => p.barcode.isNotEmpty && (p.barcode == c || (gtin.isNotEmpty && (p.barcode == gtin || p.barcode == short)))).firstOrNull;
}

/// One scan → the new check, the line's key (null: extra) and what to say.
({DeliveryCheck check, String? lineKey, String text}) scanInto(DeliveryCheck c, List<Map<String, Object?>> lines, List<Product> products, String code) {
  final p = productForCode(code, products);
  final line = p == null ? null : lines.where((l) => l['productId'] == p.id).firstOrNull;
  if (p == null || line == null) {
    final name = p?.name ?? '';
    return (
      check: DeliveryCheck(counts: c.counts, extra: [...c.extra, (code: code.trim(), name: name)]),
      lineKey: null,
      text: name.isNotEmpty ? '$name is not on this order: listed as extra' : '${code.trim()}: not a medicine on this order: listed as extra',
    );
  }
  final n = (c.counts[p.id] ?? 0) + 1;
  final want = num.tryParse('${line['qty'] ?? ''}') ?? 0;
  return (
    check: DeliveryCheck(counts: {...c.counts, p.id: n}, extra: c.extra),
    lineKey: '${line['key']}',
    text: '${p.name}: $n of ${_n(want)}${n > want ? ' (more than ordered)' : n == want ? ' ✓' : ''}',
  );
}

String _n(num v) => v == v.roundToDouble() ? '${v.toInt()}' : '$v';

typedef CheckLine = ({String name, int got, num want});

/// What doesn't match before "Receive stock": lines short of their quantity, lines over it, and extra packs.
({List<CheckLine> missing, List<CheckLine> over, List<({String code, String name})> extra}) checkSummary(DeliveryCheck c, List<Map<String, Object?>> lines, String Function(Map<String, Object?>) nameOf) {
  final ls = <CheckLine>[
    for (final l in lines)
      if ('${l['productId'] ?? ''}'.isNotEmpty && (num.tryParse('${l['qty'] ?? ''}') ?? 0) > 0)
        (name: nameOf(l), got: c.counts['${l['productId']}'] ?? 0, want: num.parse('${l['qty']}')),
  ];
  return (missing: [for (final l in ls) if (l.got < l.want) l], over: [for (final l in ls) if (l.got > l.want) l], extra: c.extra);
}

/// The same as lines of text, for the question before receiving.
List<String> checkProblems(DeliveryCheck c, List<Map<String, Object?>> lines, String Function(Map<String, Object?>) nameOf) {
  final s = checkSummary(c, lines, nameOf);
  return [
    for (final x in s.missing) '${x.name}: ${x.got} of ${_n(x.want)} scanned',
    for (final x in s.over) '${x.name}: ${x.got} scanned, ${_n(x.want)} on the order',
    for (final x in s.extra) 'Extra: ${x.name.isEmpty ? x.code : x.name}',
  ];
}

/// Still to scan: "Calmex (2), Zinc (1)".
String leftToScan(DeliveryCheck c, List<Map<String, Object?>> lines, String Function(Map<String, Object?>) nameOf) =>
    [for (final x in checkSummary(c, lines, nameOf).missing) '${x.name} (${_n(x.want - x.got)})'].join(', ');
