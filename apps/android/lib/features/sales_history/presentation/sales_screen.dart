import 'dart:convert' show utf8;

import '../../../core/rules/branch_rights.dart' show branchOf;
import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';

import '../../branches/presentation/working_branch.dart';
import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/draft.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/data_views.dart';
import '../../../core/presentation/list_controls.dart';
import '../../../core/presentation/sub_views.dart';
import '../../../core/presentation/table_kit.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/audit_text.dart' show agoText;
import '../../../core/rules/dates.dart';
import '../../../core/rules/day_close.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/returns.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/tenders.dart';
import '../../../core/sync/older_history.dart' hide Rec;
import '../../../core/theme/line_colors.dart';
import '../../auth/application/manager_approval.dart';
import '../../auth/application/session_controller.dart';
import '../../sales_pos/domain/cart.dart' show walkIn;
import '../../sales_pos/domain/receipt_lines.dart' show noExtras, receiptExtras;
import '../../sales_pos/presentation/receipt.dart';
import '../domain/refund.dart';
import '../domain/sale_edit.dart';
import '../../sales_pos/application/efris_queue.dart';
import 'held_sales.dart';
import '../../sales_pos/presentation/momo_parts.dart' show PendingPayments;
import 'refund_sheet.dart';
import 'sale_editor.dart';
import '../../../core/layout/layouts.dart';

/// Sales History (src/pages/Sales.jsx): every sale, newest first; search, dates, branch, cashier, payment, client and
/// status (completed / refunded / edited); CSV and PDF; open a sale to see its receipt and change history, print the
/// receipt or a full-page invoice, edit it (with a reason) or refund it. The Held sales tab lists drafts.
class SalesScreen extends ConsumerStatefulWidget {
  const SalesScreen({super.key, this.q = '', this.from = '', this.to = ''});
  /// a receipt number to look for (from Sales lines); a day from the dashboard's chart
  final String q, from, to;
  @override
  ConsumerState<SalesScreen> createState() => _SalesScreenState();
}

/// every record here, the clients' phones, the sales in view, and those the filters leave
typedef _Listed = ({List<Rec> rows, Map<String, String> phoneOf, List<Sale> inScope, List<Sale> sales});

const _statuses = [('', 'All statuses'), ('completed', 'Completed'), ('refunded', 'Refunded'), ('edited', 'Edited')];

class _SalesScreenState extends ConsumerState<SalesScreen> {
  late String _q = widget.q;
  late String _from = widget.from, _to = widget.to;
  String _cashier = '', _payment = '', _customer = '', _status = '', _tab = 'sales';
  bool _showFilters = false;
  String? _branch;
  // UI batch 3: 100 rows then more as the list scrolls (C7)
  late final _more = LoadMore(() => setState(() {}));

  /// the parts of sales already returned, by the sale they belong to
  Map<Object?, List<Rec>> _returns = const {};
  List<Rec> _returnsOf(Sale s) => _returns[s.id] ?? const [];

  ({List<Object?> from, _Listed list})? _kept;

  /// The sales this person may see here, and those the filters leave, in the order asked for
  _Listed _list(List<Rec> here, List<Rec>? older, List<Rec> branches, PharmacyData? data,
      {required bool all, required bool Function(Sale) mine, required String branch, required String Function(String) branchName, required TableSort sort}) {
    final rows = [...here, ...?older];
    _returns = {};
    for (final r in rows) {
      if (truthy(r['returnOf']) && !truthy(r['deleted'])) (_returns[r['returnOf']] ??= []).add(r);
    }
    final phoneOf = {for (final c in [...?data?.customers]) c.id: c.phone};
    final inScope = rows.map(Sale.fromRecord).where((s) {
      final d = dayOf(s.date);
      return (all || mine(s)) && (branch == 'all' || (s.branchId.isEmpty ? mainBranch : s.branchId) == branch) &&
          (_from.isEmpty || d.compareTo(_from) >= 0) && (_to.isEmpty || d.compareTo(_to) <= 0);
    }).toList();
    final q = _q.trim().toLowerCase();
    final sales = inScope.where((s) {
      if (q.isNotEmpty &&
          ![s.number, s.customerName, s.cashier, payLabel(s.raw), s.type, s.raw['returnOfNumber'] ?? '', _momoRef(s), ...s.items.map((i) => i.name)].join(' ').toLowerCase().contains(q)) {
        return false;
      }
      return (_cashier.isEmpty || s.cashier == _cashier) && (_payment.isEmpty || paidWith(s.raw, _payment)) && (_customer.isEmpty || s.customerName == _customer) &&
          (_status.isEmpty || (_status == 'edited' ? _edits(s) > 0 : _status == 'refunded' ? s.status == 'refunded' : s.status != 'refunded'));
    }).toList();
    Comparable<Object?> by(Sale s) => switch (sort.by) {
          'number' => s.number, 'branch' => branchName(s.branchId).toLowerCase(), 'customer' => s.customerName.toLowerCase(), 'phone' => phoneOf[s.customerId] ?? '',
          'payment' => payLabel(s.raw), 'status' => _statusText(s), 'total' => s.total, 'cashier' => s.cashier.toLowerCase(), _ => s.date,
        } as Comparable<Object?>;
    final keys = {for (final s in sales) s.id: by(s)};
    sales.sort((a, b) {
      final c = Comparable.compare(keys[a.id]!, keys[b.id]!);
      return sort.down ? -c : c;
    });
    return (rows: rows, phoneOf: phoneOf, inScope: inScope, sales: sales);
  }

  @override
  Widget build(BuildContext context) {
    final here = ref.watch(tableProvider('sales')).value;
    final closed = closedSet(ref.watch(tableProvider('dayCloses')).value ?? const []); // step 18: Edit goes away when the day is closed
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    final session = ref.watch(sessionControllerProvider).value;
    final deviceBranch = ref.watch(deviceBranchProvider).value ?? mainBranch;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final data = ref.watch(pharmacyProvider).value;
    // a "From" day before what this device keeps brings those sales from the cloud; without one the list is what is here
    final window = ref.watch(balanceWindowProvider).value?.w ?? '';
    final older = ref.watch(olderHistoryProvider((from: _from.isEmpty ? window : _from, tables: 'sales', has: '')));
    if (here == null) return const PageSkeleton();
    // without "See all sales" a person sees only their own receipts from today (to reprint one), with no day total
    final all = can.contains('sales.view'), me = session?.userName, day = today();
    bool mine(Sale s) => (s.cashier == me || s.raw['createdBy'] == me || (s.raw['desk'] as Map?)?['by'] == me) && dayOf(s.date) == day;
    final branch = all ? listBranch(ref, _branch) : deviceBranch;
    final names = {for (final b in branches) b['id']: '${b['name']}'};
    String branchName(String id) => names[id.isEmpty ? mainBranch : id] ?? '—';
    final sort = tableSort(ref, 'sales', by: 'date', down: true);
    // scrolling asks for more rows many times over: the list is worked out again only when something in it changed
    final from = [here, older.records['sales'], branches, data?.customers, all, me, day, branch, _from, _to, _q, _cashier, _payment, _customer, _status, sort];
    final kept = _kept != null && listEquals(_kept!.from, from) ? _kept! : _kept = (from: from, list: _list(here, older.records['sales'], branches, data, all: all, mine: mine, branch: branch, branchName: branchName, sort: sort));
    final (:rows, :phoneOf, :inScope, :sales) = kept.list;
    List<String> opts(Iterable<String> Function(Sale) f) => ({for (final s in inScope) ...f(s)}..remove('')).toList()..sort();
    // parts of a sale returned are negative: the total is net of them, and they are not counted as sales
    final valid = sales.where((s) => s.status != 'refunded').toList(), count = valid.where((s) => !_isReturn(s)).length;
    final sum = valid.fold(0.0, (a, s) => a + s.total), counted = '$count sale${count == 1 ? '' : 's'}';
    final held = data == null ? const <Draft>[] : draftsFor(data.drafts, session, branch: data.branch, all: true);
    final wide = MediaQuery.sizeOf(context).width >= 1100;
    final titles = [for (final c in _saleCols) if (c.title != 'Branch' || branches.length > 1) c];
    final cols = ColumnsChoice.of(ref, 'sales', titles), shown = cols.shown;
    final shownN = _more.shown(sales.length, [_q, _from, _to, branch, _cashier, _payment, _customer, _status, sort].join('|'));
    bool own(Sale s) => branchOf(s.raw) == deviceBranch; // another branch's sale is only read here
    bool canEdit(Sale s) => own(s) && can.contains('sales.edit') && s.status != 'refunded' && !_isReturn(s) && !isSplit(s.raw) && _returnsOf(s).isEmpty && !inClosedDay(s.raw, closed);
    bool canRefund(Sale s) => own(s) && can.contains('sales.refund') && s.status != 'refunded' && !_isReturn(s) && !truthy(s.raw['imported']) && !fullyReturned(s.raw, _returnsOf(s));
    void open(Sale s) => _open(s, st, canEdit: canEdit(s), canRefund: canRefund(s));
    List<RowAction> menu(Sale s) => [
          RowAction('View', Icons.visibility_outlined, () => open(s), keyId: 'list:open'),
          RowAction('Print the receipt', Icons.print_outlined, () => printReceipt(ref, s, st)),
          RowAction('Print an invoice (A4)', Icons.description_outlined, () => _invoice(s, st)),
          if (canEdit(s)) RowAction('Edit', Icons.edit_outlined, () => _edit(s, st), keyId: 'list:edit'),
          RowAction('Copy the receipt number', Icons.copy, () {
            Clipboard.setData(ClipboardData(text: s.number));
            say(context, 'Copied');
          }),
          if (canRefund(s)) RowAction('Refund…', Icons.undo, () => _refund(s, st), danger: true),
        ];
    // a list, a board (paid, owing, refunded) or a gallery of cards, kept on this device
    final view = ref.watch(deviceValueProvider('view:sales')).value ?? 'list', tn = context.tones, bad = Theme.of(context).colorScheme.error;
    CardData card(Sale s) => CardData(
          title: '${s.number} · ${s.customerName.isEmpty ? 'Walk-in' : s.customerName}',
          sub: [showDateTime(s.date), s.cashier].where((x) => x.isNotEmpty).join(' · '),
          value: st.money(s.total),
          chips: [
            if (s.status == 'refunded') ('refunded', bad) else if (_owed(s) > 0) ('${st.money(_owed(s))} on credit', tn.warn),
            if (_isReturn(s)) ('Return of ${s.raw['returnOfNumber']}', tn.warn),
            if (payLabel(s.raw).isNotEmpty) (payLabel(s.raw), null),
            if (_edits(s) > 0) ('Edited', tn.warn),
            ('${s.items.length} item${s.items.length == 1 ? '' : 's'}', null),
          ],
          actions: [for (final a in menu(s)) (a.label, a.run)],
        );
    List<Rec> csvOf(Iterable<Sale> list) => [
          for (final s in list)
            {
              'receipt': s.number, 'date': s.date, 'branch': branchName(s.branchId), 'type': s.type.isEmpty ? 'retail' : s.type, 'customer': s.customerName,
              'cashier': s.cashier, 'payment': payLabel(s.raw), 'returnOf': s.raw['returnOfNumber'] ?? '', 'momoRef': _momoRef(s), 'items': s.items.length, 'discount': s.discount,
              'tax': s.tax, 'total': s.total, 'paid': s.paid, 'status': s.status,
            },
        ];

    Widget pick(String label, String value, List<String> options, ValueChanged<String> set, {List<(String, String)>? labelled}) => SizedBox(
          width: 170,
          child: DropdownButtonFormField<String>(
            key: Key('filter-$label'),
            initialValue: value,
            isExpanded: true,
            decoration: InputDecoration(labelText: label, isDense: true),
            items: [
              for (final (k, l) in labelled ?? [('', 'All'), for (final o in {...options, if (value.isNotEmpty) value}) (o, o)]) DropdownMenuItem(value: k, child: Text(l, overflow: TextOverflow.ellipsis)),
            ],
            onChanged: (v) => setState(() => set(v ?? '')),
          ),
        );
    final active = [_cashier, _payment, _customer, _status].where((x) => x.isNotEmpty).length;
    final note = older.state == OlderState.local && window.isNotEmpty && _from.isEmpty
        ? 'this device keeps sales from ${showDate(window)}; choose an earlier "From" date for older ones'
        : olderNote(older.state, showDate(older.window));

    return PageFrame(
      title: 'Sales History',
      subtitle: [counted, all ? st.money(sum) : 'your receipts from today', if (note.isNotEmpty) note].join(' · '),
      actions: [
        if (branches.length > 1 && all)
          BranchFilter(value: branch, onChanged: (v) => setState(() => _branch = v)),
        SearchField(key: ValueKey('q-${widget.q}'), onChanged: (v) => setState(() => _q = v), hint: 'Receipt, customer, medicine…', initial: widget.q),
        DateRangeBox(from: _from, to: _to, onChanged: (f, t) => setState(() {
          _from = f;
          _to = t;
        })),
        if (_tab == 'sales')
          Badge(
            isLabelVisible: active > 0,
            label: Text('$active'),
            child: OutlinedButton.icon(
              key: const Key('filters'),
              style: active > 0 || _showFilters ? OutlinedButton.styleFrom(backgroundColor: Theme.of(context).colorScheme.secondaryContainer) : null,
              onPressed: () => setState(() => _showFilters = !_showFilters),
              icon: const Icon(Icons.tune, size: 18),
              label: const Text('Filters'),
            ),
          ),
        if (_tab == 'sales') ViewSwitch(value: view, onChanged: (v) => ref.read(deviceValueProvider('view:sales').notifier).set(v == 'list' ? null : v)),
        if (all)
          ExportButtons(
            name: 'sales',
            settings: st,
            title: 'Sales history',
            subtitle: [
              if (_from.isNotEmpty || _to.isNotEmpty) '${_from.isEmpty ? 'start' : showDate(_from)} to ${_to.isEmpty ? 'today' : showDate(_to)}' else 'All dates',
              if (_q.trim().isNotEmpty) 'search "${_q.trim()}"',
              if (_status == 'edited') 'edited sales only',
              '$counted · ${st.money(sum)}',
            ].join(' · '),
            csv: () => csvOf(sales),
            pdf: () => [
              PdfTable(
                head: const ['Receipt', 'Date', 'Customer', 'Cashier', 'Payment', 'Status', 'Total'],
                numeric: const [6],
                body: [
                  for (final s in sales)
                    [s.number, showDateTime(s.date), s.customerName, s.cashier, payLabel(s.raw), '${_isReturn(s) ? 'return of ${s.raw['returnOfNumber']}' : s.status}${_edits(s) > 0 ? ' (edited)' : ''}', st.money(s.total)],
                ],
                foot: ['', '', '', '', '', 'Total (excl. refunds)', st.money(sum)],
              ),
            ],
          ),
      ],
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SubViews(value: _tab, main: 'sales', mainLabel: 'All sales', onChange: (v) => setState(() => _tab = v),
            views: [('drafts', 'Held sales${held.isEmpty ? '' : ' (${held.length})'}', Icons.pause_circle_outline)]),
        const SizedBox(height: 8),
        if (_tab == 'drafts')
          const Expanded(child: HeldSalesList(kind: 'sale'))
        else ...[
          if (can.contains('pos.sell')) PendingPayments(settings: st),
          if (_showFilters)
            Padding(
              padding: const EdgeInsets.only(top: 4, bottom: 8),
              child: _filterRow(wide, [
                pick('Cashier', _cashier, opts((s) => [s.cashier]), (v) => _cashier = v),
                pick('Payment', _payment, opts((s) => isSplit(s.raw) ? recs(s.raw['payments']).map((p) => '${p['method']}') : [s.payment]), (v) => _payment = v),
                pick('Customer', _customer, opts((s) => [s.customerName]), (v) => _customer = v),
                pick('Status', _status, const [], (v) => _status = v, labelled: _statuses),
                if (active > 0) TextButton(onPressed: () => setState(() => _cashier = _payment = _customer = _status = ''), child: const Text('Clear')),
              ]),
            ),
          // a computer: a table, its columns chosen and ordered on this device (UI batch 3, C2); a tap on a heading sorts
          if (wide && view == 'list' && sales.isNotEmpty)
            Stack(alignment: Alignment.centerRight, children: [
              Padding(
                padding: const EdgeInsets.only(left: 40),
                child: TableHead(cols, trailing: _saleActions, sort: sort, onSort: (c) => setTableSort(ref, 'sales', c, down: c == sort.by ? !sort.down : c == 'date')),
              ),
              cols.button(context),
            ]),
          Expanded(
            child: sales.isEmpty
                ? EmptyState(rows.isEmpty
                    ? 'No sales yet. Every sale rung up at the POS appears here with its receipt, to reprint, refund or correct.'
                    : 'No sales match. Try another receipt number, customer, filter or date.',
                    icon: Icons.receipt_long_outlined,
                    actionLabel: rows.isEmpty ? 'Open the till' : null,
                    actionIcon: Icons.point_of_sale,
                    onAction: () => context.go('/pos'))
                : view == 'board'
                ? BoardView<Sale>(items: sales, card: card, onTap: open, groups: [('paid', 'Paid', tn.ok), ('owing', 'Owing', tn.warn), ('refunded', 'Refunded', bad)],
                    groupOf: (s) => s.status == 'refunded' ? 'refunded' : _owed(s) > 0 ? 'owing' : 'paid')
                : view == 'gallery'
                ? GalleryView<Sale>(items: sales, card: card, onTap: open)
                // the owner's request: keys, double-click and right-click on the sales too (list_controls.dart)
                : ListControls(
                    ids: [for (final s in sales.take(shownN)) s.id],
                    // C4: ticked sales: print their receipts, export them
                    bulk: (rs) => [
                      ('Print receipts', Icons.print_outlined, (rs, done) async {
                        for (final i in rs) {
                          await printReceipt(ref, sales[i], st);
                        }
                      }),
                      ('Export', Icons.download_outlined, (rs, done) async {
                        final f = await saveDownload('sales.csv', utf8.encode(toCsv(csvOf([for (final i in rs) sales[i]]))));
                        if (context.mounted) say(context, 'Saved ${f.path}');
                      }),
                    ],
                    onOpen: (i) => open(sales[i]),
                    onEdit: (i) {
                      if (canEdit(sales[i])) _edit(sales[i], st);
                    },
                    menu: (i) => menu(sales[i]),
                    builder: (context, row) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      Expanded(
                        child: _more.listen(
                          total: sales.length,
                          child: ListView.separated(
                            itemCount: shownN + 1,
                            separatorBuilder: (_, _) => const Divider(height: 1),
                            itemBuilder: hued((context, i) {
                              if (i == shownN) return _more.footer(context, sales.length);
                              final s = sales[i];
                              final more = PopupMenuButton<int>(
                                tooltip: 'Actions for ${s.number}',
                                onSelected: (k) => menu(s)[k].run(),
                                itemBuilder: (_) => [
                                  for (final (k, a) in menu(s).indexed)
                                    PopupMenuItem(value: k, child: Text(a.label, style: a.danger ? TextStyle(color: Theme.of(context).colorScheme.error) : null)),
                                ],
                              );
                              if (wide) return _tableRow(s, st, row(i), shown, branchName(s.branchId), phoneOf[s.customerId] ?? '', more, () => open(s));
                              // C10: a phone: swipe a sale for Print or Refund (the refund still asks why and, over the limit, a manager)
                              return SwipeRow(key: ValueKey('swipe-${s.id}'), open: () => open(s), actions: [
                                ('Print', Icons.print_outlined, () => printReceipt(ref, s, st)),
                                if (canRefund(s)) ('Refund', Icons.undo, () => _refund(s, st)),
                              ], child: row(i).wrap(_SaleRow(
                                sale: s, settings: st, lead: row(i).tickBox, more: more, onTap: () => open(s),
                                extra: [if (branches.length > 1) branchName(s.branchId), if ((phoneOf[s.customerId] ?? '').isNotEmpty) phoneOf[s.customerId]!],
                              )));
                            }),
                          ),
                        ),
                      ),
                      // C1: the total stays pinned under the list
                      if (all)
                        Material(
                          key: const Key('sales-total'),
                          color: Theme.of(context).colorScheme.surfaceContainerHighest,
                          child: ListTile(
                            dense: true,
                            title: Text('Total (excl. refunds) · $counted', style: const TextStyle(fontWeight: FontWeight.w700)),
                            trailing: Text(st.money(sum), style: const TextStyle(fontWeight: FontWeight.w800)),
                          ),
                        ),
                    ]),
                  ),
          ),
        ],
      ]),
    );
  }

  /// A phone: one line that slides sideways, so the sales keep their room
  Widget _filterRow(bool wide, List<Widget> children) => wide
      ? Wrap(spacing: 8, runSpacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: children)
      : SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Padding(padding: const EdgeInsets.only(top: 6), child: Row(spacing: 8, children: children)),
        );

  Widget _tableRow(Sale s, PharmacySettings st, RowState row, List<ColourCol> shown, String branch, String phone, Widget more, VoidCallback open) {
    final th = Theme.of(context), quiet = th.textTheme.bodySmall, violet = context.tones.violet;
    final refunded = s.status == 'refunded', owed = _owed(s), momo = _momoRef(s), when = showDateTime(s.date);
    return row.wrap(Row(children: [
      row.tickBox,
      Expanded(
        child: ColourTableRow(
          columns: shown,
          onTap: open,
          trailingWidth: _saleActions,
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [
            OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size(0, 34), padding: const EdgeInsets.symmetric(horizontal: 10)),
                onPressed: open, icon: const Icon(Icons.visibility_outlined, size: 16), label: const Text('View')),
            more,
          ]),
          cells: [
            for (final c in shown)
              switch (c.title) {
                'Receipt' => Wrap(spacing: 6, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    Text(s.number, style: TextStyle(fontWeight: FontWeight.w700, decoration: refunded ? TextDecoration.lineThrough : null)),
                    Text(s.type.isEmpty || s.type == 'retail' ? 'Retail' : 'Wholesale', style: quiet),
                  ]),
                'Date' => Text('${friendlyWord(s.date).isEmpty ? showDate(s.date) : friendlyWord(s.date)}\n${when.length < 5 ? '' : when.substring(when.length - 5)}'),
                'Branch' => Text(branch, maxLines: 2, overflow: TextOverflow.ellipsis),
                'Customer' => Text(s.customerName, maxLines: 2, overflow: TextOverflow.ellipsis),
                'Phone' => Text(phone.isEmpty ? '—' : phone),
                'Payment' => TonePill('${payLabel(s.raw)}${momo.isEmpty ? '' : ' $momo'}', color: owed > 0 || s.payment.toLowerCase() == 'credit' ? violet : context.tones.ok, dot: false),
                // only unusual states carry a pill (2026-11-18): an ordinary sale's status is plain text
                'Status' => Wrap(spacing: 6, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    if (refunded) TonePill('refunded', color: th.colorScheme.error, dot: false)
                    else if (_isReturn(s)) TonePill('return of ${s.raw['returnOfNumber']}', color: context.tones.warn, dot: false)
                    else Text(s.status, style: quiet),
                    if (_edits(s) > 0) _Badge(_editedText(s), warn: true),
                  ]),
                'Total' => Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
                    Text(st.money(s.total), maxLines: 1, style: const TextStyle(fontWeight: FontWeight.w800)),
                    if (owed > 0) Text('${st.money(owed)} on credit', style: quiet?.copyWith(color: violet)),
                  ]),
                _ => Text(s.cashier, maxLines: 2, overflow: TextOverflow.ellipsis),
              },
          ],
        ),
      ),
    ]));
  }

  Future<void> _invoice(Sale s, PharmacySettings st) async {
    final c = (await ref.read(pharmacyProvider.future)).customers.where((x) => x.id == s.customerId).firstOrNull;
    final extras = await receiptExtras(ref.read(recordStoreProvider), s.raw);
    await Printing.layoutPdf(onLayout: (_) => invoicePdf(s, st, customerPhone: c?.phone ?? '', customerAddress: c?.raw['address'] as String? ?? '', extras: extras), name: 'Invoice ${s.number}');
  }

  Future<void> _open(Sale s, PharmacySettings st, {required bool canEdit, required bool canRefund}) => showAppDialog<void>(
        context: context,
        side: true, // C8: beside the list on a wide screen
        builder: (c) => AlertDialog(
          title: Text('Receipt ${s.number}'),
          content: SizedBox(
            width: 460,
            child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (branchOf(s.raw) != ref.read(deviceBranchProvider).value && ref.read(tableProvider('branches')).value?.where((b) => b['id'] == branchOf(s.raw)).firstOrNull != null)
                OtherBranchNote('${ref.read(tableProvider('branches')).value!.firstWhere((b) => b['id'] == branchOf(s.raw))['name']}'),
              // F5: who last changed it
              if (truthy(s.raw['editedBy'] ?? s.raw['refundedBy']))
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text('${s.raw['editedBy'] != null ? 'Edited' : 'Refunded'} by ${s.raw['editedBy'] ?? s.raw['refundedBy']}${truthy(s.raw['editedAt'] ?? s.raw['refundedAt']) ? ' · ${agoText('${s.raw['editedAt'] ?? s.raw['refundedAt']}')}' : ''}',
                      key: const Key('who-changed'), style: Theme.of(c).textTheme.bodySmall),
                ),
              Consumer(builder: (_, ref, _) => ReceiptView(sale: s.raw, settings: st, extras: ref.watch(receiptExtrasProvider(s.id)).value ?? noExtras)),
              if (truthy(s.raw['refundReason']))
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(['Why: ${s.raw['refundReason']}', if (truthy(s.raw['refundApprovedBy'])) 'approved by ${s.raw['refundApprovedBy']}'].join(' · '), style: Theme.of(c).textTheme.bodySmall),
                ),
              if (truthy(s.raw['imported'])) Text('Copied from ${s.raw['imported']}', style: Theme.of(c).textTheme.bodySmall),
              if (editHistory(s).isNotEmpty) ...[const SizedBox(height: 12), EditHistoryView(changes: editHistory(s), settings: st)],
            ])),
          ),
          actions: [
            // on a phone they fill two or three short rows instead of one button to a row
            Wrap(alignment: WrapAlignment.end, crossAxisAlignment: WrapCrossAlignment.center, spacing: 4, runSpacing: 4, children: [
              if (canEdit)
                TextButton.icon(onPressed: () {
                  Navigator.pop(c);
                  _edit(s, st);
                }, icon: const Icon(Icons.edit_outlined), label: const Text('Edit sale')),
              if (canRefund)
                TextButton.icon(
                  key: const Key('refund'),
                  style: TextButton.styleFrom(foregroundColor: Theme.of(c).colorScheme.error),
                  onPressed: () => _refund(s, st, c),
                  icon: const Icon(Icons.undo),
                  label: Text(_returnsOf(s).isEmpty ? 'Refund or return' : 'Return more'),
                ),
              TextButton.icon(onPressed: () => shareReceipt(ref, s, st), icon: const Icon(Icons.picture_as_pdf_outlined), label: const Text('PDF')),
              TextButton.icon(onPressed: () => _invoice(s, st), icon: const Icon(Icons.description_outlined), label: const Text('Invoice')),
              TextButton.icon(
                onPressed: () => showReceipt(c, s.raw, st, again: true, phone: s.customerId == walkIn ? '' : ref.read(pharmacyProvider).value?.customers.where((x) => x.id == s.customerId).firstOrNull?.phone ?? ''),
                icon: const Icon(Icons.send_outlined),
                label: const Text('Send'),
              ),
              FilledButton.icon(onPressed: () => printReceipt(ref, s, st), icon: const Icon(Icons.print), label: const Text('Print')),
            ]),
          ],
        ),
      );

  /// The refund sheet: what goes back to stock and to the customer, and why (refund_sheet.dart). From the receipt, a
  /// row's menu, or a sale swiped on a phone (UI batch 3, C10): the same checks each way.
  Future<void> _refund(Sale s, PharmacySettings st, [BuildContext? dialog]) async {
    if (inClosedDay(s.raw, closedSet(ref.read(tableProvider('dayCloses')).value ?? const []))) return say(context, closedRefundWords(s.number), error: true);
    final approval = await managerApproval(ref, (st.raw['refundApproveAbove'] as num?)?.toDouble() ?? refundApproveAbove);
    final at = dialog ?? context;
    if (!mounted || !at.mounted) return;
    final choice = await showRefundSheet(at, s, st,
        returns: _returnsOf(s), batches: ref.read(tableProvider('batches')).value ?? const [], approval: approval);
    if (choice == null) return;
    final store = ref.read(recordStoreProvider), user = ref.read(sessionControllerProvider).value?.userName ?? '';
    try {
      Rec? note;
      if (choice.picks case final picks?) {
        note = await returnPart(store, s, picks, user: user, settings: st, reason: choice.why, approvedBy: choice.approvedBy);
      } else {
        await refundSale(store, s, user: user, settings: st, reason: choice.why, approvedBy: choice.approvedBy);
      }
      if (dialog != null && dialog.mounted) Navigator.pop(dialog);
      if (!mounted) return;
      ref.read(efrisQueueProvider.notifier).kick(); // the credit note to URA
      say(context, note == null ? '${s.number} refunded and items returned to stock' : '${note['number']}: returned and put back into stock');
      if (note != null) await _open(Sale.fromRecord(note), st, canEdit: false, canRefund: false); // its credit note, to print
    } catch (e) {
      if (mounted) say(context, e is RefundProblem ? e.message : '${s.number} was NOT refunded: $e', error: true);
    }
  }

  Future<void> _edit(Sale s, PharmacySettings st) async {
    final saved = await showAppDialog<bool>(context: context, builder: (_) => SaleEditor(sale: s));
    if (saved == true && mounted) say(context, truthy(s.raw['imported']) ? '${s.number} corrected (record only)' : '${s.number} updated; stock adjusted');
  }
}

bool _isReturn(Sale s) => truthy(s.raw['returnOf']);
int _edits(Sale s) => recs(s.raw['edits']).length;
String _editedText(Sale s) => 'Edited${_edits(s) > 1 ? ' ×${_edits(s)}' : ''}';
String _momoRef(Sale s) => '${(s.raw['momo'] as Map?)?['txid'] ?? ''}';
String _statusText(Sale s) => s.status == 'refunded' ? 'refunded' : _isReturn(s) ? 'return' : s.status;
/// what the client still owes on it (an insurer's share is not theirs)
double _owed(Sale s) => s.status == 'refunded' || _isReturn(s) || s.balance <= 0.005 ? 0 : s.balance;

/// A sale on a phone or a small tablet: who and how much first, the rest under it.
class _SaleRow extends StatelessWidget {
  const _SaleRow({required this.sale, required this.settings, required this.lead, required this.more, required this.onTap, required this.extra});
  final Sale sale;
  final PharmacySettings settings;
  final Widget lead, more;
  final VoidCallback onTap;
  final List<String> extra;
  @override
  Widget build(BuildContext context) {
    final s = sale, st = settings, t = Theme.of(context), refunded = s.status == 'refunded', momo = _momoRef(s), owed = _owed(s);
    final day = friendlyWord(s.date), when = showDateTime(s.date);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(children: [
          lead,
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
                Expanded(child: Text(s.customerName.isEmpty ? 'Walk-in' : s.customerName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700))),
                const SizedBox(width: 8),
                Text(st.money(s.total), style: TextStyle(fontWeight: FontWeight.w700, decoration: refunded ? TextDecoration.lineThrough : null)),
              ]),
              const SizedBox(height: 2),
              Text([
                s.number, day.isEmpty || when.length < 5 ? when : '$day ${when.substring(when.length - 5)}', '${payLabel(s.raw)}${momo.isEmpty ? '' : ' $momo'}', if (s.type == 'wholesale') 'wholesale',
                s.cashier, '${s.items.length} item${s.items.length == 1 ? '' : 's'}', ...extra,
              ].where((x) => x.isNotEmpty).join(' · '), style: t.textTheme.bodySmall),
              if (refunded || _isReturn(s) || _edits(s) > 0 || owed > 0)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Wrap(spacing: 6, runSpacing: 4, children: [
                    if (refunded) const _Badge('refunded', error: true),
                    if (_isReturn(s)) _Badge('return of ${s.raw['returnOfNumber']}', warn: true),
                    if (owed > 0) _Badge('${st.money(owed)} on credit'),
                    if (_edits(s) > 0) _Badge(_editedText(s), warn: true),
                  ]),
                ),
            ]),
          ),
          more,
        ]),
      ),
    );
  }
}

const _saleCols = [ColourCol('Receipt', key: 'number', flex: 3), ColourCol('Date', key: 'date', flex: 2), ColourCol('Branch', key: 'branch', flex: 2), ColourCol('Customer', key: 'customer', flex: 3), ColourCol('Phone', key: 'phone', flex: 3),
  ColourCol('Payment', key: 'payment', flex: 2), ColourCol('Status', key: 'status', flex: 2), ColourCol('Total', key: 'total', flex: 3, numeric: true), ColourCol('Cashier', key: 'cashier', flex: 2)];
const _saleActions = 156.0;

class _Badge extends StatelessWidget {
  const _Badge(this.text, {this.error = false, this.warn = false});
  final String text;
  final bool error, warn;
  @override
  Widget build(BuildContext context) {
    final c = Theme.of(context).colorScheme;
    final bg = error ? c.errorContainer : warn ? context.tones.warnSoft : c.secondaryContainer;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(6)),
      child: Text(text, style: TextStyle(fontSize: 11, color: warn ? context.tones.warn : null)),
    );
  }
}
