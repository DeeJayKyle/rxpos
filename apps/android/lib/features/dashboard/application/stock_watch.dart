// What the dashboard's stock cards need from the stock movements, read by date and by batch so the whole history is
// never loaded (src/components/StockControls.tsx works from the list in memory).
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../auth/application/session_controller.dart';
import '../../../core/data/record_store.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/mini_count.dart';
import '../../../core/rules/stock_control.dart';

const expiryCheckDays = 30, oversoldDays = 14, weeksShown = 8;

class StockWatch {
  const StockWatch({required this.shrink, required this.weeks, required this.gap, required this.short, required this.expiryActed});
  final Shrinkage shrink;
  final List<({String week, double bought, double sold})> weeks;
  final DeliveryGap? gap;
  final List<Oversold> short;

  /// expired stock was written off or returned in the last [expiryCheckDays]
  final bool expiryActed;
}

final _movesVersion = StreamProvider.autoDispose<int>((ref) => ref.watch(recordStoreProvider).version('movements'));

final stockWatchProvider = FutureProvider.autoDispose<StockWatch>((ref) async {
  await ref.watch(_movesVersion.future);
  final store = ref.watch(recordStoreProvider), d = await ref.watch(pharmacyProvider.future), stock = await ref.watch(stockIndexProvider.future);
  final day = today(), now = DateTime.now().toUtc(), month = '${day.substring(0, 7)}-01';
  String back(int days) => now.subtract(Duration(days: days)).toIso8601String();
  final monday = DateTime.parse('${weekStart(day)}T00:00:00Z').subtract(const Duration(days: 7 * (weeksShown - 1))).toIso8601String().substring(0, 10);
  final from = [month, monday, back(expiryCheckDays)].reduce((a, b) => a.compareTo(b) < 0 ? a : b);
  final moves = await store.movementsFrom(from), facts = await store.deliveryFacts(d.branch);
  final batches = await ref.watch(tableProvider('batches').future);
  final costOf = costLookup({for (final p in d.products) p.id: p.cost}, {for (final b in batches) '${b['id']}': num0(b['cost'])});
  final below = stock.belowZero(d.branch), since = back(oversoldDays);
  final short = {for (final b in batches) if (below.containsKey('${b['id']}')) '${b['productId']}', for (final k in below.keys) if (k.startsWith('lb-')) k.substring(3)};
  final theirs = [for (final id in short) ...await store.movementsOf(id)];
  return StockWatch(
    shrink: shrinkage(moves, from: month, costOf: costOf, branch: d.branch),
    weeks: weeklyBuySell(moves, costOf: costOf, today: day, weeks: weeksShown, branch: d.branch),
    gap: deliveryGapOf(lastIn: facts.lastIn, first: facts.first, sales: facts.sales, today: day, minDays: deliveryGapDays(d.settings.raw)),
    short: oversold(theirs, branch: d.branch, since: since, balance: (k) => below[k] ?? 0),
    expiryActed: moves.any((m) => (m['type'] == 'Expired write-off' || m['type'] == 'Supplier return') && '${m['date']}'.compareTo(back(expiryCheckDays)) >= 0 && ('${m['branchId'] ?? ''}'.isEmpty ? 'main' : m['branchId']) == d.branch),
  );
});

/// How many of today's mini stock count are still to check at this branch (0 when it is off, done, or not theirs to do)
final miniLeftProvider = Provider.autoDispose<int>((ref) {
  final d = ref.watch(pharmacyProvider).value, can = ref.watch(permissionsProvider).value ?? const <String>{};
  if (d == null || !(can.contains('stock.count') || can.contains('stock.adjust'))) return 0;
  final size = miniSize(d.settings.raw), id = miniId(d.branch, today());
  if (size == 0 || !d.products.any((p) => d.stockOf(p.id) > 0)) return 0;
  final rec = (ref.watch(tableProvider('stockCounts')).value ?? const []).where((c) => c['id'] == id).firstOrNull;
  if (rec == null) return size;
  final list = (rec['productIds'] as List?)?.length ?? 0, counted = (ref.watch(tableProvider('countItems')).value ?? const []).where((i) => i['countId'] == id).length;
  return rec['status'] != 'open' || counted >= list ? 0 : list - counted;
});
