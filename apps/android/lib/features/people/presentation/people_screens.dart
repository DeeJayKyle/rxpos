import 'package:material_ui/material_ui.dart';
import '../../../core/theme/line_colors.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/purchase.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/ids.dart';
import '../../auth/application/session_controller.dart';
import '../../finance/presentation/payment_dialog.dart' show takePayment;
import '../domain/balances.dart';
import 'merge_customers.dart';
import '../../../core/rules/cust_merge.dart' show duplicateClients;
import '../../../core/data/device_settings.dart';
import '../../../core/presentation/data_views.dart';
import '../../../core/rules/js.dart' show num0;
import '../../../core/presentation/list_controls.dart';
import '../../../core/presentation/table_kit.dart';
import '../../extras/domain/extras.dart' show normalizePhone;
import 'package:url_launcher/url_launcher.dart';
import '../../../core/rules/audit_text.dart';
import '../../../core/rules/entry_checks.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/presentation/export.dart';
import '../../../core/sync/older_history.dart' hide Rec;
import '../../calls/presentation/call_menu.dart';
import '../../../core/layout/layouts.dart';
import '../../../core/rules/js.dart' show stableSort;

String? _notFuture(String v, Map<String, Object?> _) => v.compareTo(today()) > 0 ? 'A date of birth can’t be in the future' : null;

/// Customers or Suppliers: the list with what each owes, add / edit, record a payment.
class PeopleScreen extends ConsumerStatefulWidget {
  const PeopleScreen({super.key, required this.suppliers, this.q = '', this.create = false});
  final bool suppliers;
  /// Opened from a Ctrl+K command ("Add a customer"): the form opens at once.
  final bool create;
  /// Opened from search (Ctrl+K) with a name already typed.
  final String q;
  @override
  ConsumerState<PeopleScreen> createState() => _PeopleScreenState();
}

class _PeopleScreenState extends ConsumerState<PeopleScreen> {
  bool _whole = false;
  late String _q = widget.q;
  late final _search = TextEditingController(text: widget.q);
  final _searchFocus = FocusNode();

  @override
  void initState() {
    super.initState();
    if (widget.create) WidgetsBinding.instance.addPostFrameCallback((_) => _edit(null));
  }

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }
  String get _t => widget.suppliers ? 'suppliers' : 'customers';

  List<FormFieldSpec> _fields(Object? id, List<Map<String, Object?>> list) => widget.suppliers
      // the same fields as the React app (src/pages/People.jsx)
      ? [FormFieldSpec('name', 'Company name', required: true, look: (v, _) => sameName(v, id, list, 'A supplier called')), const FormFieldSpec('contact', 'Contact person'),
          FormFieldSpec('phone', 'Phone', kind: FieldKind.phone, look: (v, _) => samePhone(v, id, list)), const FormFieldSpec('email', 'Email'), const FormFieldSpec('tin', 'TIN / tax number'), const FormFieldSpec('address', 'Address', kind: FieldKind.multiline)]
      : [
          const FormFieldSpec('name', 'Full name / company', required: true), FormFieldSpec('phone', 'Phone', kind: FieldKind.phone, look: (v, _) => samePhone(v, id, list)), const FormFieldSpec('email', 'Email'),
          const FormFieldSpec('address', 'Address'), const FormFieldSpec('dob', 'Date of birth', kind: FieldKind.date, validate: _notFuture),
          const FormFieldSpec('type', 'Type', kind: FieldKind.choice, options: [('Retail', 'Retail'), ('Wholesale', 'Wholesale'), ('Clinic / Hospital', 'Clinic / Hospital'), ('Insurance', 'Insurance')]),
          const FormFieldSpec('insurance', 'Insurance / HMO'), const FormFieldSpec('insuranceNo', 'Policy number'), const FormFieldSpec('creditLimit', 'Credit limit', kind: FieldKind.money, help: 'The most this client may owe. A sale on credit that would go over it needs a manager.'),
          // today's app shows an empty choice as "not asked yet"; Messages & SMS follows it
          const FormFieldSpec('offers', 'Offers and news by message', kind: FieldKind.choice, options: [('', 'Not asked yet'), ('Agreed', 'Agreed'), ('Does not want them', 'Does not want them')],
              help: 'Ask the client first. Messages & SMS leaves out anyone who does not want them; refill and payment reminders are not affected.'),
          const FormFieldSpec('allergies', 'Allergies', kind: FieldKind.multiline), const FormFieldSpec('notes', 'Notes', kind: FieldKind.multiline),
        ];

  @override
  Widget build(BuildContext context) {
    final rows = ref.watch(tableProvider(_t)).value;
    final sales = ref.watch(tableProvider('sales')).value ?? const [];
    // what was bought counts deliveries before what this phone keeps, from the cloud
    final window = ref.watch(balanceWindowProvider).value?.w ?? '';
    // (a client's older sales are many: fetched only when asked for, as today)
    final older = widget.suppliers || _whole ? ref.watch(olderHistoryProvider((from: '', tables: widget.suppliers ? 'purchases' : 'sales', has: ''))) : null;
    final purchases = ref.watch(tableProvider('purchases')).value ?? const [];
    final payments = ref.watch(tableProvider('payments')).value ?? const [];
    final returns = ref.watch(tableProvider('supplierReturns')).value ?? const [];
    final settings = ref.watch(settingsProvider).value ?? const PharmacySettings();
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (rows == null) return const PageSkeleton();
    final saleList = sales.map(Sale.fromRecord).toList();
    final purchaseList = purchases.map(Purchase.fromRecord).toList();
    final win = ref.watch(balanceWindowProvider).value; // stage 4: a device keeping recent history
    final clients = widget.suppliers ? null : clientBalances(saleList, payments, win: win);
    double owes(String id) => widget.suppliers ? supplierBalance(id, purchaseList, payments, returns, win: win) : clients!(id);
    final merges = !widget.suppliers && can.contains('approve'), twice = merges ? duplicateClients(rows).length : 0;
    final q = _q.trim().toLowerCase();
    final bought = <String, double>{};
    if (widget.suppliers) {
      for (final p in [...purchaseList, ...?older?.records['purchases']?.map(Purchase.fromRecord)]) {
        bought[p.supplierId] = (bought[p.supplierId] ?? 0) + p.total;
      }
    } else {
      for (final x in [...saleList, ...?older?.records['sales']?.map(Sale.fromRecord)]) {
        if (x.status != 'refunded') bought[x.customerId] = (bought[x.customerId] ?? 0) + x.total;
      }
    }
    final list = rows.where((r) => r['id'] != 'walk-in' && (q.isEmpty || '${r['name']} ${r['phone'] ?? ''}'.toLowerCase().contains(q))).toList()
      ..sort((a, b) => '${a['name']}'.toLowerCase().compareTo('${b['name']}'.toLowerCase()));
    final choice = ColumnsChoice.of(ref, widget.suppliers ? 'crud:suppliers' : 'crud:customers', widget.suppliers
        ? [const ColourCol('Name', key: 'Company', flex: 3), const ColourCol('Phone', flex: 3), const ColourCol('Contact', flex: 2), ColourCol('Total bought (${settings.currency})', key: 'Total purchased', flex: 2, numeric: true), ColourCol('We owe (${settings.currency})', key: 'We owe', flex: 2, numeric: true)]
        : [const ColourCol('Name', flex: 3), const ColourCol('Phone', flex: 3), const ColourCol('Type', flex: 2), const ColourCol('Allergies', flex: 2), ColourCol('Total bought (${settings.currency})', key: 'Total bought', flex: 2, numeric: true), ColourCol('Owes (${settings.currency})', key: 'Owes', flex: 2, numeric: true)]), cols = choice.shown;
    final sortKey = widget.suppliers ? 'crud:suppliers' : 'crud:customers', sort = tableSort(ref, sortKey);
    if (sort.by.isNotEmpty) {
      Comparable<Object?> by(Map<String, Object?> r) => switch (sort.by) {
            'Total bought' || 'Total purchased' => bought['${r['id']}'] ?? 0, 'Owes' || 'We owe' => owes('${r['id']}'),
            final k => '${r[switch (k) { 'Phone' => 'phone', 'Contact' => 'contact', 'Type' => 'type', 'Allergies' => 'allergies', _ => 'name' }] ?? ''}'.toLowerCase(),
          } as Comparable<Object?>;
      final keys = {for (final r in list) r['id']: by(r)};
      list.setAll(0, stableSort(list.toList(), (a, b) => Comparable.compare(keys[a['id']]!, keys[b['id']]!) * (sort.down ? -1 : 1)));
    }
    final total = list.fold(0.0, (a, r) => a + owes('${r['id']}'));
    // a list, a board by type (clients) or a gallery of cards, kept on this device
    final viewKey = 'view:$_t', kept = ref.watch(deviceValueProvider(viewKey)).value ?? 'list', view = widget.suppliers && kept == 'board' ? 'list' : kept;
    bool payable(Map<String, Object?> r) => owes('${r['id']}') > 0.5 && (can.contains('finance') || can.contains('customers'));
    CardData card(Map<String, Object?> r) {
      String x(String k) => '${r[k] ?? ''}'.trim();
      return CardData(
        title: x('name'),
        sub: [x('phone'), x(widget.suppliers ? 'contact' : 'insurance')].where((v) => v.isNotEmpty).join(' · '),
        chips: [
          if (widget.suppliers && x('tin').isNotEmpty) ('TIN ${x('tin')}', null),
          if (!widget.suppliers && x('type').isNotEmpty) (x('type'), null),
          if (!widget.suppliers && x('allergies').isNotEmpty) ('Allergies: ${x('allergies')}', Theme.of(context).colorScheme.error),
          if (!widget.suppliers && num0(r['creditLimit']) > 0) ('Credit ${settings.money(num0(r['creditLimit']))}', null),
        ],
        actions: [
          ('Edit', () => _edit(r)),
          if (payable(r)) (widget.suppliers ? 'Pay supplier' : 'Record payment', () => _pay(r, owes('${r['id']}'), settings)),
        ],
      );
    }

    const types = ['Retail', 'Wholesale', 'Clinic / Hospital', 'Insurance'];
    return PageFrame(
      title: widget.suppliers ? 'Suppliers' : 'Customers',
      subtitle: '${list.length} · ${widget.suppliers ? 'we owe' : 'they owe'} ${settings.money(total)}${older == null || older.state == OlderState.local ? '' : ' · Total bought: ${olderNote(older.state, showDate(older.window))}'}',
      actions: [
        if (!widget.suppliers && window.isNotEmpty && !_whole)
          TextButton(key: const Key('older-sales'), onPressed: () => setState(() => _whole = true), child: Text('Total bought is since ${showDate(window)}. Include older sales')),
        if (merges && (twice > 0 || (ref.watch(mergedClientsProvider).value ?? const []).isNotEmpty))
          OutlinedButton.icon(key: const Key('saved-twice'), onPressed: () => mergeCustomersDialog(context), icon: const Icon(Icons.people_outline, size: 18), label: Text(twice > 0 ? 'Saved twice? $twice' : 'Saved twice?')),
        SearchField(controller: _search, focusNode: _searchFocus, onChanged: (v) => setState(() => _q = v), hint: 'Name or phone…'),
        if (widget.suppliers && list.isNotEmpty)
          ExportButtons(name: 'suppliers', settings: settings, csv: () => [
            for (final r in list) {'company': r['name'], 'contact': r['contact'], 'phone': r['phone'], 'email': r['email'], 'tin': r['tin'], 'address': r['address'], 'totalPurchased': bought['${r['id']}'] ?? 0, 'weOwe': owes('${r['id']}')},
          ]),
        if (rows.length > 1) ViewSwitch(value: view, board: !widget.suppliers, onChanged: (v) => ref.read(deviceValueProvider(viewKey).notifier).set(v == 'list' ? null : v)),
        if (view == 'list' && MediaQuery.sizeOf(context).width >= 1100 && list.isNotEmpty) choice.button(context),
      ],
      add: (label: widget.suppliers ? 'Add supplier' : 'Add client', onTap: () => _edit(null)),
      // the owner's request: keys, double-click, right-click and ticks, as every list (list_controls.dart)
      child: list.isEmpty
          ? EmptyState(q.isNotEmpty
              ? 'No one matches “${_q.trim()}”. Try fewer letters or the phone number.'
              : widget.suppliers
                  ? 'No suppliers yet. Add the companies you buy from: deliveries, prices and what you owe them are kept together.'
                  : 'No clients yet. Add a client to keep their phone, allergies and what they owe; the till finds them by name or phone.',
              // (the Add button is already at the top of the page: one per page)
              icon: widget.suppliers ? Icons.local_shipping_outlined : Icons.people_outline)
          : view == 'board'
          ? BoardView(items: list, card: card, onTap: _edit, groups: [for (final x in types) (x, x, null), ('', 'No type set', null)], groupOf: (r) => types.contains(r['type']) ? '${r['type']}' : '')
          : view == 'gallery'
          ? GalleryView(items: list, card: card, onTap: _edit)
          : ListControls(
              ids: [for (final r in list) '${r['id']}'],
              search: _searchFocus,
              onClearSearch: () => setState(() {
                _search.clear();
                _q = '';
              }),
              onEdit: (i) => _edit(list[i]),
              onNew: () => _edit(null),
              menu: (i) => [
                RowAction('Edit', Icons.edit_outlined, () => _edit(list[i]), keyId: 'list:edit'),
                if (owes('${list[i]['id']}') > 0.5 && (can.contains('finance') || can.contains('customers')))
                  RowAction(widget.suppliers ? 'Pay supplier' : 'Record payment', Icons.payments_outlined, () => _pay(list[i], owes('${list[i]['id']}'), settings)),
                RowAction('Copy name and phone', Icons.copy, () => Clipboard.setData(ClipboardData(text: [list[i]['name'], list[i]['phone']].where((x) => '${x ?? ''}'.isNotEmpty).join(' · ')))),
              ],
              bulk: (rows) => [
                if (merges && rows.length > 1)
                  ('Merge…', Icons.people_outline, (rows, done) async {
                    if (rows.length > 4) return say(context, 'Merge up to 4 at a time', error: true);
                    if (await mergeCustomersDialog(context, picked: [for (final i in rows) list[i]])) done();
                  }),
                ('Copy', Icons.copy, (rows, done) {
                  Clipboard.setData(ClipboardData(text: [for (final i in rows) '${list[i]['name']}\t${list[i]['phone'] ?? ''}'].join('\n')));
                  say(context, '${rows.length} copied');
                  done();
                }),
              ],
              builder: (context, row) {
                // a computer: the React app's table, each column heading its own colour (src/pages/People.jsx)
                final table = MediaQuery.sizeOf(context).width >= 1100;
                final listView = ListView.separated(
              itemCount: list.length,
              separatorBuilder: (_, _) => const Divider(height: 1),
              itemBuilder: hued((_, i) {
                final r = list[i];
                final bal = owes('${r['id']}');
                final st = row(i);
                final payable = bal > 0.5 && (can.contains('finance') || can.contains('customers'));
                if (table) {
                  String bare(num v) => bareMoney(settings.money(v), settings.currency) ?? settings.money(v);
                  String or(Object? x) => '${x ?? ''}'.trim().isEmpty ? '—' : '$x';
                  return st.wrap(ColourTableRow(
                    columns: cols,
                    onTap: () => _edit(r),
                    trailingWidth: 150,
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      if (payable) IconButton(tooltip: widget.suppliers ? 'Pay supplier' : 'Record payment', icon: const Icon(Icons.payments_outlined, size: 20), onPressed: () => _pay(r, bal, settings)),
                      OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size(0, 34), padding: const EdgeInsets.symmetric(horizontal: 10)),
                          onPressed: () => _edit(r), icon: const Icon(Icons.edit_outlined, size: 16), label: const Text('Edit')),
                    ]),
                    cells: choice.arrange([
                      Row(children: [st.tickBox, const SizedBox(width: 6), Expanded(child: Text('${r['name']}', style: const TextStyle(fontWeight: FontWeight.w600)))]),
                      Row(children: [Flexible(child: Text(or(r['phone']))), CallMenu(compact: true, person: r)]),
                      Text(or(widget.suppliers ? r['contact'] : r['type'])),
                      if (!widget.suppliers) Text(or(r['allergies']), maxLines: 2, overflow: TextOverflow.ellipsis),
                      Text((bought['${r['id']}'] ?? 0) == 0 ? '—' : bare(bought['${r['id']}']!)),
                      Text(bal.abs() > 0.5 ? bare(bal) : '—', style: TextStyle(fontWeight: FontWeight.w700, color: bal > 0.5 ? context.tones.warn : null)),
                    ]),
                  ));
                }
                final phone = '${r['phone'] ?? ''}'.trim();
                // C10: a phone: swipe a client for Call or WhatsApp
                // on a phone what they owe, and paying it, go under the name, so the name keeps its room
                final narrow = MediaQuery.sizeOf(context).width < 600;
                final about = Text([r['phone'], widget.suppliers ? r['contact'] : r['allergies'] == null || '${r['allergies']}'.isEmpty ? null : 'Allergies: ${r['allergies']}']
                    .where((x) => x != null && '$x'.isNotEmpty).join(' · '));
                final money = [
                  if (bal.abs() > 0.5) Text(settings.money(bal), style: TextStyle(fontWeight: FontWeight.w700, color: context.tones.warn)),
                  if (payable) IconButton(tooltip: widget.suppliers ? 'Pay supplier' : 'Record payment', icon: const Icon(Icons.payments_outlined), onPressed: () => _pay(r, bal, settings)),
                ];
                return SwipeRow(key: ValueKey('swipe-${r['id']}'), open: () => _edit(r), actions: [
                  if (phone.isNotEmpty) ('Call', Icons.call_outlined, () => launchUrl(Uri.parse('tel:${phone.replaceAll(RegExp(r'[^\d+]'), '')}'))),
                  if (phone.isNotEmpty) ('WhatsApp', Icons.chat_outlined, () => launchUrl(Uri.parse('https://wa.me/${normalizePhone(phone)}'), mode: LaunchMode.externalApplication)),
                ], child: st.wrap(ListTile(
                  leading: st.tickBox,
                  title: Text('${r['name']}'),
                  subtitle: narrow && money.isNotEmpty ? Column(crossAxisAlignment: CrossAxisAlignment.start, children: [about, Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: money)]) : about,
                  trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                    if (widget.suppliers) CallMenu(compact: true, person: r),
                    if (!narrow) ...money,
                    IconButton(tooltip: 'Edit', icon: const Icon(Icons.edit_outlined), onPressed: () => _edit(r)),
                  ]),
                )));
              }),
            );
                return table ? Column(children: [TableHead(choice, trailing: 150, sort: sort, onSort: (c) => setTableSort(ref, sortKey, c, down: c == sort.by && !sort.down)), Expanded(child: listView)]) : listView;
              },
            ),
    );
  }

  Future<void> _edit(Map<String, Object?>? r) async {
    final others = await ref.read(recordStoreProvider).rows(_t);
    if (!mounted) return;
    final v = await editRecord(context, title: r == null ? (widget.suppliers ? 'New supplier' : 'New client') : 'Edit ${r['name']}', fields: _fields(r?['id'], others), initial: r ?? const {}, side: r != null, note: editedLine(r));
    if (v == null) return;
    final who = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
    // F5: an edit says who made it and when
    final store = ref.read(recordStoreProvider), id = '${r?['id'] ?? uid()}';
    await store.update((d) async => d.put(_t, {...?(r == null ? null : await store.get(_t, id) ?? r), ...v, 'id': id, if (r != null) ...editStamp(who)}));
    if (mounted) saySaved(context, '${v['name']} saved'); // D4: saved here at once, the mark follows the cloud
  }

  Future<void> _pay(Map<String, Object?> r, double owed, PharmacySettings st) =>
      takePayment(context, ref, title: widget.suppliers ? 'Payment to ${r['name']}' : 'Payment from ${r['name']}', kind: widget.suppliers ? 'supplier' : 'customer', partyId: '${r['id']}', owed: owed);
}
