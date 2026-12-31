// Settings → Data & backup: every main list as a spreadsheet, any time (YourData in src/pages/Settings.tsx). It reads
// what this phone holds, one list at a time, and changes nothing.
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';

const dataLists = [
  ('products', 'Medicines'), ('batches', 'Batches'), ('movements', 'Stock movements'), ('sales', 'Sales'), ('purchases', 'Deliveries'), ('customers', 'Customers'), //
  ('suppliers', 'Suppliers'), ('prescriptions', 'Prescriptions'), ('expenses', 'Expenses'), ('transfers', 'Transfers'), ('missedSales', 'Asked for, none in stock'), ('vouchers', 'Vouchers'),
];

/// A record as one row: its own fields without the app's (_…), what is inside a field written as JSON
Map<String, Object?> flatRow(Map<String, Object?> r) =>
    {for (final e in r.entries) if (!e.key.startsWith('_')) e.key: e.value is Map || e.value is List ? jsonEncode(tidyRec(e.value)) : e.value};

/// The rows of a list with every column any of them has, so nothing is left out
List<Map<String, Object?>> sheetRows(Iterable<Map<String, Object?>> records) {
  final rows = [for (final r in records) flatRow(r)], cols = {for (final r in rows) ...r.keys};
  return [for (final r in rows) {for (final c in cols) c: r[c]}];
}

/// How many records of each list this phone holds, counted by the database
final _countsProvider = StreamProvider.autoDispose<Map<String, int>>((ref) {
  final db = ref.watch(recordStoreProvider).db;
  return db
      .customSelect('SELECT t, count(*) AS n FROM records GROUP BY t', readsFrom: {db.records})
      .watch()
      .map((rows) => {for (final r in rows) r.read<String>('t'): r.read<int>('n')});
});

class YourData extends ConsumerStatefulWidget {
  const YourData({super.key});
  @override
  ConsumerState<YourData> createState() => _YourDataState();
}

class _YourDataState extends ConsumerState<YourData> {
  String? _busy;

  Future<void> _download(String t, String label) async {
    setState(() => _busy = t);
    try {
      final d = ref.read(pharmacyProvider).value;
      final rows = await ref.read(recordStoreProvider).rows(t);
      final csv = toCsv(sheetRows(t == 'products' && d != null ? [for (final r in rows) {...r, 'stockHere': d.stockOf('${r['id']}')}] : rows));
      final f = await saveDownload('rxpos-$t-${today()}.csv', utf8.encode(csv));
      if (mounted) say(context, '$label saved: ${f.path}');
    } catch (e) {
      if (mounted) say(context, 'Not saved: $e', error: true);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final n = ref.watch(_countsProvider).value ?? const <String, int>{}, t = Theme.of(context);
    return Card(
      key: const Key('your-data'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [const Icon(Icons.table_chart_outlined, size: 18), const SizedBox(width: 8), Expanded(child: Text('Your data, as spreadsheets', style: t.textTheme.titleMedium))]),
          const SizedBox(height: 8),
          const Text("Your pharmacy's records belong to you. Download any list as a CSV file that opens in Excel, as often as you like. The backup above keeps everything in one file."),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final (id, label) in dataLists)
              OutlinedButton(
                key: ValueKey('data-$id'),
                onPressed: _busy != null || (n[id] ?? 0) == 0 ? null : () => _download(id, label),
                child: Text(_busy == id ? 'Saving…' : '$label (${n[id] ?? 0})'),
              ),
          ]),
        ]),
      ),
    );
  }
}
