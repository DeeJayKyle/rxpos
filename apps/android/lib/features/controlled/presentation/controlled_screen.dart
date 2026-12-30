import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/recall.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock_ledger.dart';
import '../../../core/sync/older_history.dart' hide Rec;
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../calls/presentation/call_menu.dart';
import '../../inventory/presentation/stock_card_screen.dart' show medicineMovesProvider, openingStockProvider;

/// Controlled Drugs & Recalls (src/pages/Controlled.tsx): every movement of a controlled medicine at this branch with the
/// running balance and, for each sale, the patient, prescriber and prescription; and a batch recall: where a batch is,
/// every sale from it, and the people to call.
class ControlledScreen extends StatefulWidget {
  const ControlledScreen({super.key});
  @override
  State<ControlledScreen> createState() => _ControlledScreenState();
}

class _ControlledScreenState extends State<ControlledScreen> {
  String _tab = 'register';

  @override
  Widget build(BuildContext context) => PageFrame(
        title: 'Controlled Drugs & Recalls',
        subtitle: 'The register, and who bought a recalled batch',
        scroll: true,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: SegmentedButton<String>(
              showSelectedIcon: false,
              segments: const [ButtonSegment(value: 'register', label: Text('Controlled drugs register')), ButtonSegment(value: 'recall', label: Text('Batch recall lookup'))],
              selected: {_tab},
              onSelectionChanged: (v) => setState(() => _tab = v.first),
            ),
          ),
          const SizedBox(height: 12),
          _tab == 'register' ? const _Register() : const _Recall(),
        ]),
      );
}

class _Register extends ConsumerStatefulWidget {
  const _Register();
  @override
  ConsumerState<_Register> createState() => _RegisterState();
}

class _RegisterState extends ConsumerState<_Register> {
  static const _page = 100;
  String _id = '';
  bool _whole = false; // lines from before this phone's history, on request
  int _most = _page;

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, sales = ref.watch(tableProvider('sales')).value, w = ref.watch(balanceWindowProvider).value;
    if (d == null || sales == null) return const SizedBox(height: 300, child: PageSkeleton());
    final list = d.products.where((p) => p.controlled).toList(), quiet = Theme.of(context).textTheme.bodySmall;
    if (list.isEmpty) return const EmptyState('No medicine is marked as a controlled drug. Tick "Controlled drug" on a medicine in the Medicine List.');
    final p = list.where((p) => p.id == _id).firstOrNull ?? list.first, window = w?.w ?? '';
    final older = ref.watch(olderHistoryProvider((from: _whole ? '' : window, tables: 'movements,sales', has: p.id)));
    final all = _whole && older.state == OlderState.cloud;
    final branch = '${(ref.watch(tableProvider('branches')).value ?? const []).where((b) => b['id'] == d.branch).firstOrNull?['name'] ?? ''}';
    final saleBy = {for (final s in [...sales, ...?older.records['sales']]) s['number']: s}, lot = {for (final b in d.stock.batchRecords(p.id)) b.id: b.batch};
    final lines = [
      for (final m in stockLedger([...?ref.watch(medicineMovesProvider(p.id)).value, ...?older.records['movements']], productId: p.id, branchId: d.branch, window: all ? '' : window, stock: ref.watch(openingStockProvider).value ?? const []))
        (m: m, c: m['type'] == 'Sale' ? (saleBy[m['ref']]?['controlled'] as Map?) : null),
    ];
    final rows = lines.reversed.toList(), balance = formatQty(d.stockOf(p.id));
    String inOut(Rec m, bool into) => (into ? num0(m['qty']) > 0 : num0(m['qty']) < 0) ? formatQty(num0(m['qty']).abs()) : '';
    String prescriber(Map c) => '${c['prescriber'] ?? ''}${truthy(c['prescriberReg']) ? ' (${c['prescriberReg']})' : ''}';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(
          child: DropdownButtonFormField<String>(
            key: const Key('controlled-medicine'),
            initialValue: p.id, isExpanded: true, decoration: const InputDecoration(labelText: 'Controlled medicine'),
            items: [for (final x in list) DropdownMenuItem(value: x.id, child: Text(x.name, overflow: TextOverflow.ellipsis))],
            onChanged: (v) => setState(() {
              _id = v!;
              _most = _page;
            }),
          ),
        ),
        ExportButtons(
          name: 'register-${p.name.replaceAll(RegExp(r'\W+'), '-')}', settings: d.settings, title: 'Controlled drugs register – ${p.name}', subtitle: '$branch · balance $balance',
          csv: () => [
            for (final (:m, :c) in lines)
              {'date': m['date'], 'type': m['type'], 'reference': m['ref'], 'batch': lot[m['batchId']] ?? '', 'in': num0(m['qty']) > 0 ? m['qty'] : '', 'out': num0(m['qty']) < 0 ? tidy(-num0(m['qty'])) : '', 'balance': m['bal'],
                'patient': c?['patient'] ?? '', 'patientId': c?['idNo'] ?? '', 'prescriber': c?['prescriber'] ?? '', 'prescriberReg': c?['prescriberReg'] ?? '', 'prescriptionNo': c?['rxNo'] ?? '', 'by': m['user']},
          ],
          pdf: () => [
            PdfTable(head: const ['Date', 'Type', 'Reference', 'Batch', 'Patient · ID', 'Prescriber · prescription', 'In', 'Out', 'Balance', 'By'], numeric: const [6, 7, 8], body: [
              for (final (:m, :c) in rows)
                [showDateTime(m['date']), '${m['type']}', '${m['ref'] ?? ''}${truthy(m['note']) ? ' (${m['note']})' : ''}', lot[m['batchId']] ?? '—', c == null ? (m['type'] == 'Sale' ? 'not recorded' : '') : '${c['patient']} · ${c['idNo'] ?? ''}',
                  c == null ? '' : '${prescriber(c)} · Rx ${c['rxNo'] ?? ''}', inOut(m, true), inOut(m, false), formatQty(num0(m['bal'])), '${m['user'] ?? ''}'],
            ]),
          ],
        ),
      ]),
      const SizedBox(height: 8),
      Text('${branch.isEmpty ? '' : '$branch · '}balance now $balance', style: const TextStyle(fontWeight: FontWeight.w700)),
      if (window.isNotEmpty)
        _whole
            ? Text(olderNote(older.state, showDate(window)), style: quiet)
            : Align(
                alignment: Alignment.centerLeft,
                child: TextButton(key: const Key('every-line'), onPressed: () => setState(() => _whole = true), child: Text('Lines from ${showDate(window)}, starting from the balance brought forward. Show every line')),
              ),
      if (rows.isEmpty) const EmptyState('No movements of this medicine at this branch yet'),
      for (final (:m, :c) in rows.take(_most))
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${m['type']}${truthy(m['ref']) ? ' · ${m['ref']}' : ''}', style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text('${m['opening'] == true ? showDate(m['date']) : showDateTime(m['date'])}${truthy(m['user']) ? ' · by ${m['user']}' : ''}${truthy(lot[m['batchId']]) ? ' · batch ${lot[m['batchId']]}' : ''}', style: quiet),
                  if (truthy(m['note'])) Text('${m['note']}', style: quiet),
                  if (c != null) ...[
                    Text('Patient ${c['patient'] ?? ''}${truthy(c['idNo']) ? ' · ${c['idNo']}' : ''}'),
                    Text('${prescriber(c)}${truthy(c['rxNo']) ? ' · Rx ${c['rxNo']}' : ''}', style: quiet),
                  ] else if (m['type'] == 'Sale')
                    Text('Patient not recorded', style: TextStyle(color: context.tones.warn)),
                ]),
              ),
              const SizedBox(width: 8),
              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                if (num0(m['qty']) != 0)
                  Text(num0(m['qty']) > 0 ? 'In ${inOut(m, true)}' : 'Out ${inOut(m, false)}', style: TextStyle(fontWeight: FontWeight.w600, color: num0(m['qty']) > 0 ? context.tones.ok : context.tones.block)),
                Text('Balance ${formatQty(num0(m['bal']))}', style: const TextStyle(fontWeight: FontWeight.w700)),
              ]),
            ]),
          ),
        ),
      if (rows.length > _most) Padding(padding: const EdgeInsets.all(8), child: OutlinedButton(onPressed: () => setState(() => _most += _page), child: Text('Show more (${rows.length - _most} left)'))),
    ]);
  }
}

class _Recall extends ConsumerStatefulWidget {
  const _Recall();
  @override
  ConsumerState<_Recall> createState() => _RecallState();
}

class _RecallState extends ConsumerState<_Recall> {
  String _q = '';

  Future<void> _mark(RecallPerson p, String code, bool reached) async {
    final store = ref.read(recordStoreProvider), user = (await ref.read(sessionControllerProvider.future))?.userName ?? '', id = '$code|${p.key}';
    await store.update((d) => reached ? d.del('recalls', id) : d.put('recalls', {'id': id, 'batch': code, 'person': p.key, 'name': p.name, 'phone': p.phone, 'by': user, 'at': d.now}));
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, lots = ref.watch(tableProvider('batches')).value, sales = ref.watch(tableProvider('sales')).value, customers = ref.watch(tableProvider('customers')).value;
    if (d == null || lots == null || sales == null || customers == null) return const SizedBox(height: 300, child: PageSkeleton());
    final st = d.settings, code = _q.trim().toLowerCase(), quiet = Theme.of(context).textTheme.bodySmall, title = Theme.of(context).textTheme.titleMedium;
    final found = recalledBatches(lots, code.length < 2 ? const [] : [for (final p in d.products) if (!p.isCatalog) p.raw], code);
    // sales from before this phone's history are fetched too, one batch at a time; until they are all in, the page says the
    // list is not complete (a patient left out of a recall is not called)
    final older = [for (final b in found) ref.watch(olderHistoryProvider((from: '', tables: 'sales', has: '${truthy(b['legacy']) ? b['productId'] : b['id']}')))];
    final seen = {for (final s in sales) s['id']};
    final more = [for (final o in older) for (final s in o.records['sales'] ?? const <Rec>[]) if (seen.add(s['id'])) s];
    final loading = older.any((o) => o.state == OlderState.loading), offline = older.any((o) => o.state == OlderState.offline), part = loading || offline;
    final from = older.map((o) => o.window).where((w) => w.isNotEmpty).firstOrNull ?? '';
    final sold = found.isEmpty ? const <RecallRow>[] : recallRows([...sales, ...more], found), people = callList(sold, customers);
    final reached = {for (final r in ref.watch(tableProvider('recalls')).value ?? const <Rec>[]) if (r['batch'] == code) r['person']: r};
    final count = '${sold.length} sale${sold.length == 1 ? '' : 's'}';
    String who(Rec s) => '${(s['controlled'] as Map?)?['patient'] ?? s['customerName'] ?? ''}';
    Widget card(List<Widget> children, {Key? key}) => Card(key: key, child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children)));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(
          child: TextField(
            key: const Key('recall-batch'),
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), labelText: 'Batch number', helperText: 'Exactly as on the recall notice'),
            onChanged: (v) => setState(() => _q = v),
          ),
        ),
        if (found.isNotEmpty)
          ExportButtons(name: 'recall-${_q.trim()}', settings: st, title: 'Batch recall – ${_q.trim()}', subtitle: part ? 'NOT COMPLETE: $count so far' : count, pdf: () => [
            PdfTable(head: const ['People to call', 'Phone / ID', 'Receipts', 'Qty kept', 'Reached'], numeric: const [3], body: [
              for (final p in people) [p.name, p.phone.isEmpty ? p.idNo : p.phone, p.receipts.join(', '), formatQty(p.qty), reached[p.key] == null ? 'Not yet' : '${reached[p.key]!['by']} · ${showDate(reached[p.key]!['at'])}'],
            ]),
            PdfTable(head: const ['Date', 'Receipt', 'Customer', 'Medicine', 'Qty', 'Value'], numeric: const [4, 5], body: [
              for (final r in sold) [showDate(r.sale['date']), '${r.sale['number']}', who(r.sale), '${r.item['name']}${r.item['kit'] is Map ? ' (kit)' : ''}', formatQty(r.qty), r.item['kit'] is Map ? '—' : st.money(r.qty * num0(r.item['price']))],
            ]),
          ]),
      ]),
      const SizedBox(height: 8),
      if (code.length >= 2 && found.isEmpty) EmptyState('No batch numbered “${_q.trim()}”'),
      for (final b in found)
        card([
          Text('${d.byId['${b['productId']}']?.name ?? '—'} · batch ${b['batch']} · expiry ${truthy(b['expiry']) ? showDate(b['expiry']) : '—'}', style: title),
          Text('Still in stock here: ${formatQty(d.stock.batchesOf('${b['productId']}').where((x) => x.id == b['id']).firstOrNull?.qty ?? 0)} (take it off the shelf: Expiring / Expired, Return, or Returns to Supplier) · received ${truthy(b['received']) ? showDate(b['received']) : '—'}', style: quiet),
        ]),
      if (part)
        Container(
          key: const Key('recall-part'),
          margin: const EdgeInsets.symmetric(vertical: 8),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: context.tones.warnSoft, borderRadius: BorderRadius.circular(8)),
          child: Text(loading
              ? 'Still looking. Sales before ${showDate(from)} are being fetched from the cloud.'
              : 'This list is not complete. Sales before ${showDate(from)} are kept in the cloud. Connect to the internet and search again before you decide who to call.', style: const TextStyle(fontWeight: FontWeight.w600)),
        ),
      if (found.isNotEmpty && !(loading && people.isEmpty))
        card(key: const Key('recall-calls'), [
          Text('People to call: ${people.length}${people.isEmpty ? '' : ' · ${people.where((p) => reached.containsKey(p.key)).length} reached'}', style: title),
          if (people.isEmpty) Text(part ? 'Nobody found so far' : 'Nobody bought from this batch'),
          for (final (i, p) in people.indexed) ...[
            if (i > 0) const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(p.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                    p.phone.isEmpty && p.idNo.isEmpty ? Text('No phone number', style: TextStyle(color: context.tones.warn)) : Text(p.phone.isEmpty ? p.idNo : p.phone),
                    Text('${p.receipts.join(', ')} · ${formatQty(p.qty)} kept', style: quiet),
                    if (reached[p.key] case final r?) Text('Reached by ${r['by']} · ${showDate(r['at'])}', style: quiet?.copyWith(color: context.tones.ok)),
                  ]),
                ),
                if (p.phone.isNotEmpty) CallMenu(compact: true, person: {'id': p.key, 'name': p.name, 'phone': p.phone}),
                Semantics(label: '${p.name} was reached', child: Checkbox(key: Key('reached-$i'), value: reached.containsKey(p.key), onChanged: (_) => _mark(p, code, reached.containsKey(p.key)))),
              ]),
            ),
          ],
        ]),
      if (found.isNotEmpty)
        card([
          Text('Sold from this batch: $count${part ? ' so far' : ''}', style: title),
          if (sold.isEmpty) Text(part ? 'Nothing found so far' : 'Nothing sold from this batch'),
          for (final r in sold.take(200))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Text('${who(r.sale)}\n${showDate(r.sale['date'])} · ${r.sale['number']} · ${r.item['name']}${r.item['kit'] is Map ? ' (kit)' : ''} × ${formatQty(r.qty)}', style: quiet)),
                Text(r.item['kit'] is Map ? '—' : st.money(r.qty * num0(r.item['price']))),
              ]),
            ),
          if (sold.length > 200) Text('${sold.length - 200} more: download the PDF for all of them', style: quiet),
        ]),
    ]);
  }
}
