import 'package:material_ui/material_ui.dart';
import '../../../core/theme/line_colors.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/show_date.dart';
import '../../sales_pos/application/sale_controller.dart';
import '../../sales_pos/domain/receipt_lines.dart';
import '../../sales_pos/presentation/receipt.dart';
import '../../../core/presentation/table_kit.dart' show SwipeOpen;

/// Proformas (src/pages/Proformas.jsx): quotations saved at the till; search, view, print / PDF as a proforma
/// invoice, sell (opens the till with it), delete.
class ProformasScreen extends ConsumerStatefulWidget {
  const ProformasScreen({super.key});
  @override
  ConsumerState<ProformasScreen> createState() => _ProformasScreenState();
}

class _ProformasScreenState extends ConsumerState<ProformasScreen> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final rows = ref.watch(tableProvider('proformas')).value;
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    if (rows == null) return const PageSkeleton();
    final q = _q.trim().toLowerCase();
    final list = rows.where((p) => q.isEmpty || '${p['number']} ${p['customerName']}'.toLowerCase().contains(q)).toList()..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    Future<void> sell(Map<String, Object?> pf) async {
      final wholesale = pf['type'] == 'wholesale';
      await ref.read(saleControllerProvider(wholesale).notifier).loadProforma(pf);
      if (context.mounted) context.go(wholesale ? '/pos/wholesale' : '/pos');
    }

    Future<void> delete(Map<String, Object?> pf) async {
      if (!await confirmAction(context, 'Delete this proforma?', '${pf['number']}, ${pf['customerName'] ?? ''}', 'Delete')) return;
      await ref.read(recordStoreProvider).update((d) => d.del('proformas', '${pf['id']}'));
    }

    List<Widget> acts(Map<String, Object?> pf) => [
          if (pf['status'] != 'Converted') FilledButton.tonal(onPressed: () => sell(pf), child: const Text('Sell')),
          IconButton(tooltip: 'Delete ${pf['number']}', icon: const Icon(Icons.delete_outline), onPressed: () => delete(pf)),
        ];
    String when(Map<String, Object?> pf) => switch (friendlyWord('${pf['date']}')) { '' => showDate('${pf['date']}'), final w => w };
    String state(Map<String, Object?> pf) => '${pf['status'] ?? ''}${'${pf['saleNumber'] ?? ''}'.isEmpty ? '' : ' → ${pf['saleNumber']}'}';
    return PageFrame(
      title: 'Proformas',
      subtitle: 'Quotations made at the till with Proforma (F10)',
      actions: [if (rows.isNotEmpty) SearchField(onChanged: (v) => setState(() => _q = v))],
      child: list.isEmpty
          ? EmptyState(rows.isEmpty ? 'No proformas yet. Build a sale at the POS and press Proforma (F10) to give a customer a quotation; sell it later in one tap.' : 'No proformas match',
              icon: Icons.request_quote_outlined, actionLabel: rows.isEmpty ? 'Open the till' : null, actionIcon: Icons.point_of_sale, onAction: () => context.go('/pos'))
          : TableOrList(
              table: (_) => SingleChildScrollView(
                    child: RecordTable<Map<String, Object?>>(
                      id: 'proformas', rows: list, currency: st.currency, sortBy: 'date', sortDown: true, rowKey: (p) => Key('proforma-${p['number']}'), onTap: (p) => _view(p, st), actions: acts, actionsWidth: 150,
                      cols: [
                        RecordCol('number', 'Number', (p) => '${p['number']}', flex: 2),
                        RecordCol('date', 'Date', when, sort: (p) => '${p['date']}'),
                        RecordCol('customer', 'Customer', (p) => '${p['customerName'] ?? ''}', flex: 2),
                        RecordCol('items', 'Items', (p) => '${((p['items'] as List?) ?? const []).length}', sort: (p) => ((p['items'] as List?) ?? const []).length, numeric: true),
                        RecordCol('status', 'Status', state, flex: 2, tone: (p) => p['status'] == 'Converted' ? context.tones.ok : context.tones.warn),
                        RecordCol('total', 'Total', (p) => st.money((p['total'] as num?) ?? 0), sort: (p) => (p['total'] as num?) ?? 0, numeric: true),
                      ],
                    ),
                  ),
              list: (_) => ListView.separated(
              itemCount: list.length,
              separatorBuilder: (_, _) => const Divider(height: 1),
              itemBuilder: hued((_, i) {
                final pf = list[i];
                final converted = pf['status'] == 'Converted';
                final n = ((pf['items'] as List?) ?? const []).length;
                return SwipeOpen(left: ('View', () => _view(pf, st)), child: ListTile(
                  key: Key('proforma-${pf['number']}'),
                  title: Text('${pf['number']}  ${pf['customerName'] ?? ''}'),
                  subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${when(pf)}, $n item${n == 1 ? '' : 's'}, ${st.money((pf['total'] as num?) ?? 0)}'),
                    Text(state(pf),
                        style: TextStyle(fontWeight: FontWeight.w600, color: converted ? context.tones.ok : context.tones.warn)),
                  ]),
                  trailing: Row(mainAxisSize: MainAxisSize.min, children: acts(pf)),
                  onTap: () => _view(pf, st),
                ));
              }),
            )),
    );
  }

  /// The quotation as it prints: the till's receipt, marked PROFORMA (src/pages/Proformas.tsx)
  Future<void> _view(Map<String, Object?> pf, PharmacySettings st) async {
    final record = {...pf, 'proforma': true}, s = Sale.fromRecord(record);
    final extras = await receiptExtras(ref.read(recordStoreProvider), record);
    if (!mounted) return;
    return showAppDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Proforma ${pf['number']}'),
        scrollable: true,
        content: SizedBox(width: 420, child: ReceiptView(sale: record, settings: st, extras: extras)),
        actions: [
          TextButton(onPressed: () => Navigator.of(c).pop(), child: const Text('Close')),
          TextButton.icon(onPressed: () => shareReceipt(ref, s, st), icon: const Icon(Icons.picture_as_pdf_outlined), label: const Text('PDF')),
          FilledButton.icon(
              onPressed: () async {
                final out = await printReceipt(ref, s, st);
                if (c.mounted && out.say.isNotEmpty) say(c, out.say, error: out.error);
              },
              icon: const Icon(Icons.print),
              label: const Text('Print')),
        ],
      ),
    );
  }
}
