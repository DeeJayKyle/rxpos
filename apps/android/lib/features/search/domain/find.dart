// What the search finds (src/components/AiOmnibar.tsx), all from this phone: commands and pages, medicines however they
// are spelled, clients, and receipts for people who may see all sales. Three letters or more also offer the AI rows.
import '../../../core/entities/party.dart';
import '../../../core/entities/product.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/search.dart';

/// Something the search can do: its words are also found, [act] is a link ("/pos") or a name the window knows
typedef Command = ({String label, String words, String hint, String act});
typedef PageRow = ({String to, String label, String hint});

enum Found { command, page, recent, medicine, client, receipt, askTill, askStock, askDevice, note }

class Hit {
  const Hit(this.section, this.label, this.kind, {this.hint = '', this.act = '', this.dot = ''});
  final String section, label, hint, act;
  /// '' | ok | low | out: a medicine's stock
  final String dot;
  final Found kind;
}

/// What pages were called before: still found by those words
const oldNames = {'/inventory': 'inventory stock', '/appearance': 'look theme colours text size navigation dates'};

/// The actions offered before anything is typed: what a pharmacy does most
const suggested = ['New sale', 'Receive stock', 'Add a customer', 'Add an expense'];

/// "? what expires" asks the AI; the search goes on with the words after it
String wordsOf(String q) => q.replaceFirst(RegExp(r'^\s*\?\s*'), '');

List<Hit> find(
  String q, {
  required List<Command> commands,
  required List<PageRow> pages,
  List<String> recent = const [],
  List<Product> products = const [],
  required double Function(Product) stockOf,
  List<Customer> clients = const [],
  List<Rec> sales = const [],
  required String Function(num) money,
  required Set<String> can,
  required bool online,
  required bool linked,
}) {
  final slash = q.startsWith('/'), words = wordsOf(q), s = (slash ? q.substring(1) : words).trim().toLowerCase();
  bool has(List<Object?> v) => v.map((x) => x ?? '').join(' ').toLowerCase().contains(s);
  Hit command(Command c, [String section = 'Commands']) => Hit(section, c.label, Found.command, hint: c.hint, act: c.act);
  Hit page(PageRow p) => Hit('Pages', p.label, Found.page, hint: p.hint, act: p.to);
  final named = pages.where((p) => has([p.label, oldNames[p.to]]));
  if (slash) return [for (final c in commands) if (s.isEmpty || has([c.label, c.words])) command(c), if (s.isNotEmpty) ...named.take(6).map(page)];
  if (s.isEmpty) {
    return [
      for (final r in recent) Hit('Recent searches', r, Found.recent, act: r),
      for (final l in suggested) ...commands.where((c) => c.label == l).take(1).map((c) => command(c, 'Suggested')),
      ...pages.take(6).map(page),
    ];
  }
  final asked = words.trim();
  return [
    ...commands.where((c) => has([c.label, c.words])).take(5).map(command),
    ...named.take(6).map(page),
    for (final p in searchProducts(products, words, stockOf: stockOf).take(6))
      Hit('Medicines', p.name, Found.medicine, act: p.id, hint: '${formatQty(stockOf(p))} in stock · ${money(p.price)}', dot: stockOf(p) <= 0 ? 'out' : stockOf(p) <= p.reorder ? 'low' : 'ok'),
    for (final c in clients.where((c) => has([c.name, c.phone])).take(4)) Hit('Customers', c.name, Found.client, hint: c.phone, act: c.name),
    if (can.contains('sales.view')) for (final x in sales.where((x) => has([x['number']])).take(4)) Hit('Receipts', '${x['number']}', Found.receipt, hint: money(num0(x['total'])), act: '${x['number']}'),
    if (s.length >= 3 && !(online && linked))
      Hit('More', linked ? 'Questions need the internet: the results above are from this device' : 'Questions need this device linked to the cloud', Found.note)
    else if (s.length >= 3) ...[
      if (can.contains('pos.sell')) Hit('More', 'Add to sale or open: “$asked”', Found.askTill, hint: 'till or page'),
      if (can.contains('reports') || can.contains('inventory.view')) Hit('More', 'Ask about your stock: “$asked”', Found.askStock, hint: 'expiry, dead stock, reorder'),
      Hit('More', 'Check this device: “$asked”', Found.askDevice, hint: 'sync, storage, errors'),
    ],
  ];
}
