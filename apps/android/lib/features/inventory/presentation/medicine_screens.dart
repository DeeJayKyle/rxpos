// The Details view of Medicines, the medicine form and Formulations (src/pages/Inventory.tsx).
import 'branch_stock.dart' show BranchStockButton;
import 'name_check.dart' show showNameCheck;
import '../../../core/theme/line_colors.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/theme/look.dart';
import 'package:rxpos/core/rules/drug_class.dart';
import 'package:rxpos/core/presentation/medicine_look.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/data/device_settings.dart';
import '../../../core/presentation/undo_delete.dart';
import '../../../core/presentation/data_views.dart';
import '../../../core/presentation/list_controls.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import 'dart:typed_data';
import '../../../core/network/files.dart';
import '../../../core/network/cloud_api.dart' show cloudApiProvider;
import '../../../core/rules/ids.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/search.dart';
import '../../../core/rules/stock.dart';
import '../../auth/application/session_controller.dart';
import '../domain/medicines.dart';
import '../../../core/presentation/table_kit.dart';
import '../../../core/rules/audit_text.dart';
import '../../../core/rules/entry_checks.dart' show sameName;
import '../../../core/rules/js.dart' show jsText, num0;
import '../../../core/rules/packs.dart' show soldLoose;
import '../../../core/rules/permissions.dart' show seesCosts;
import '../../../core/rules/tax.dart';
import 'medicine_views.dart';
import 'stock_editors.dart' show editPacks;
import '../../../core/presentation/page_menu.dart' show registerPageMenu;

Future<String> _user(WidgetRef ref) async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';

/// The Details view of Medicines: every medicine's details; add / edit (prices from the markups when blank, a barcode
/// generated when none, opening stock for a new one); "Needs review" lists records with missing or odd details.
class MedicineListScreen extends ConsumerStatefulWidget {
  const MedicineListScreen({super.key, this.q = '', this.create = false});
  /// opened by "Add a medicine" in the search: the form is there at once
  final bool create;
  final String q;
  @override
  ConsumerState<MedicineListScreen> createState() => _MedicineListScreenState();
}

class _MedicineListScreenState extends ConsumerState<MedicineListScreen> {
  late String _q = widget.q;
  bool _review = false, _tools = false;
  late final _search = TextEditingController(text: widget.q);
  final _searchFocus = FocusNode();
  late final _more = LoadMore(() => setState(() {}));

  @override
  void initState() {
    super.initState();
    if (widget.create) WidgetsBinding.instance.addPostFrameCallback((_) => _create());
  }

  Future<void> _create() async {
    final can = await ref.read(permissionsProvider.future);
    if (mounted && can.contains('medicines.manage')) await editMedicine(context, ref, null);
  }

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  /// The ticked medicines together (the owner's request: selection and bulk actions); every change is audited.
  Future<void> _bulkPrice(List<Product> ps, PharmacyData d, VoidCallback done) async {
    final n = '${ps.length} medicine${ps.length > 1 ? 's' : ''}';
    final v = await editRecord(context, title: 'Change the retail price of $n', save: 'Change prices',
        fields: const [FormFieldSpec('how', 'Type +10% or -5% to raise or lower each price, or an amount (1500) for all', required: true, hint: '+10%')]);
    if (v == null || !mounted) return;
    try {
      await changePrices(ref.read(recordStoreProvider), ps, '${v['how']}', settings: d.settings, user: await _user(ref), branchId: d.branch);
    } on MedicineProblem catch (e) {
      if (mounted) say(context, e.message, error: true);
      return;
    }
    if (mounted) say(context, 'Prices changed for $n');
    done();
  }

  Future<void> _bulkField(List<Product> ps, String key, String label, PharmacyData d, VoidCallback done) async {
    final level = key == 'reorder';
    final v = await editRecord(context, title: '$label for ${ps.length} medicine${ps.length > 1 ? 's' : ''}', fields: [
      FormFieldSpec(key, label, kind: level ? FieldKind.number : FieldKind.text, required: level, validate: level ? (v, _) => moneyValue(v) < 0 ? 'A reorder level is 0 or more' : null : null),
    ]);
    if (v == null || !mounted) return;
    await setForAll(ref.read(recordStoreProvider), ps, key, level ? (v[key] as num?) ?? 0 : '${v[key] ?? ''}'.trim(), label: label, user: await _user(ref), branchId: d.branch);
    if (mounted) say(context, '$label saved for ${ps.length}');
    done();
  }

  Future<void> _bulkTax(List<Product> ps, TaxCategory c, PharmacyData d, VoidCallback done) async {
    if (!await confirmAction(context, '${c.label} for ${ps.length} medicine${ps.length > 1 ? 's' : ''}?',
        c.id == 'standard' ? 'VAT at ${jsText(num0(d.settings.raw['taxRate']))}% is added to these at the till.' : 'No VAT is added to these at the till.', 'Save')) {
      return;
    }
    await setForAll(ref.read(recordStoreProvider), ps, 'taxCategory', c.id, label: 'VAT category', shown: c.label, user: await _user(ref), branchId: d.branch);
    if (mounted) say(context, 'VAT category saved for ${ps.length}');
    done();
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (d == null) return const PageSkeleton();
    final s = d.settings, costs = seesCosts(can), manage = can.contains('medicines.manage');
    final dup = duplicateBarcodes(d.products);
    final issues = d.products.where((p) => recordIssues(p, dup).isNotEmpty).length;
    var list = _q.trim().isEmpty ? d.products : searchProducts(d.products, _q, stockOf: (p) => d.stockOf(p.id));
    if (_review) list = list.where((p) => recordIssues(p, dup).isNotEmpty).toList();
    final sort = sortOf(ref, 'crud:products');
    String text(Product p, String k) => '${p.raw[k] ?? ''}'.toLowerCase();
    if (sort.by.isNotEmpty) {
      list = sortedBy(list, down: sort.down, switch (sort.by) {
        'Strength' => (p) => text(p, 'strength'), 'Formulation' => (p) => text(p, 'form'), 'Category / class' => (p) => text(p, 'category'),
        'VAT' => (p) => categoryOf(p.raw, s.raw), 'Sold as' => (p) => text(p, 'unit'), 'Cost' => (p) => p.cost, 'Wholesale' => (p) => p.wholesale, 'Retail' => (p) => p.price,
        'Stock' => (p) => d.stockOf(p.id), _ => (p) => p.name.toLowerCase(),
      });
    }
    final width = MediaQuery.sizeOf(context).width, phone = width < 600, table = width >= 1100;
    // list, board (by stock status) or gallery, kept on this device
    final view = ref.watch(deviceValueProvider('view:medicines')).value ?? 'list';
    void edit(Product p) => editMedicine(context, ref, p);
    void card0(Product p) => context.go('/stock-card?id=${Uri.encodeComponent(p.id)}');
    CardData card(Product p) {
      final st = d.stockOf(p.id);
      final tone = st <= 0 ? Theme.of(context).colorScheme.error : isLowStock(p, st) ? context.tones.warn : context.tones.ok;
      return CardData(title: p.name, sub: [p.generic, p.strength, p.form].where((x) => x.isNotEmpty).join(' · '), value: s.money(p.price), chips: [
        ('${formatQty(st)} in stock', tone), if (p.rx) ('Rx', null), if (p.controlled) ('CD', Theme.of(context).colorScheme.error), if ('${p.raw['shelf'] ?? ''}'.isNotEmpty) ('Shelf ${p.raw['shelf']}', null),
      ], actions: [
        if (manage) ('Edit', () => edit(p)),
        ('Stock card', () => card0(p)),
        if (manage) ('Selling units (pair, strip, box…)', () => editPacks(context, ref, p)),
      ]);
    }

    registerPageMenu('/medicines', () => [
          if (manage) (label: 'Tidy names and merge look-alikes…', icon: Icons.auto_fix_high, onTap: () => showNameCheck(context)),
          if (manage) (label: 'Add medicine', icon: Icons.add, onTap: () => editMedicine(context, ref, null)),
          (label: 'Stock card', icon: Icons.receipt_long_outlined, onTap: () => context.go('/stock-card')),
        ]);
    // a column with nothing in it on any medicine is left out (today's Inventory Details), so the names get the room
    final hasStrength = d.products.any((p) => p.strength.isNotEmpty), hasClass = d.products.any((p) => p.category.isNotEmpty);
    final hasVat = d.products.any((p) => isTaxCategory(p.raw['taxCategory'])), hasWholesale = d.products.any((p) => p.wholesale > 0);
    String bare(num v) => bareMoney(s.money(v), s.currency) ?? s.money(v);
    final choice = ColumnsChoice.of(ref, 'crud:products', [
      const ColourCol('Medicine', flex: 8), if (hasStrength) const ColourCol('Strength', flex: 4), const ColourCol('Formulation', flex: 5), if (hasClass) const ColourCol('Category / class', flex: 6), if (hasVat) const ColourCol('VAT', flex: 4),
      const ColourCol('Sold as', flex: 4), if (costs) ColourCol('Cost (${s.currency})', key: 'Cost', flex: 4, numeric: true), if (hasWholesale) ColourCol('Wholesale (${s.currency})', key: 'Wholesale', flex: 5, numeric: true),
      ColourCol('Retail (${s.currency})', key: 'Retail', flex: 4, numeric: true), const ColourCol('Stock', flex: 4, numeric: true),
    ]), cols = choice.shown;
    final tools = [
      ViewSwitch(value: view, onChanged: (v) => ref.read(deviceValueProvider('view:medicines').notifier).set(v == 'list' ? null : v)),
      FilterChip(label: Text('Needs review${issues > 0 ? ' ($issues)' : ''}'), selected: _review, onSelected: (v) => setState(() => _review = v)),
      if (manage) OutlinedButton.icon(key: const Key('tidy-names'), onPressed: () => showNameCheck(context), icon: const Icon(Icons.auto_fix_high, size: 18), label: const Text('Tidy names')),
      if (table && view == 'list') choice.button(context),
    ];
    String soldAs(Product p) {
      final packs = p.packs.where((k) => k.name.isNotEmpty && k.size > 1);
      return ['${p.unit.isEmpty ? '—' : p.unit}${soldLoose(p) ? '' : ' (not loose)'}', for (final k in packs) '1 ${k.name.toLowerCase()} = ${formatQty(k.size)}'].join('\n');
    }

    String vat(Product p) => '${taxCategory(categoryOf(p.raw, s.raw))!.label}${isTaxCategory(p.raw['taxCategory']) ? '' : '*'}';
    List<Widget> tags(Product p) => [
          if (p.rx) const MedTag('Rx'),
          if (p.raw['chronic'] == true) const MedTag('Chronic'),
          if (p.controlled) const MedTag('CD'),
          if (_review) for (final x in recordIssues(p, dup)) MedTag(x, warn: true),
        ];
    Widget units(Product p) => TextButton(key: Key('packs-${p.id}'), onPressed: () => editPacks(context, ref, p), child: Text('Units${p.packs.isEmpty ? '' : ' (${p.packs.length})'}'));
    return PageFrame(
      title: 'Medicines',
      subtitle: _review ? '${countText(issues)} records need a look. Open one to fix it; nothing is changed automatically.' : '${countText(d.products.length)} medicines and items',
      actions: [
        SearchField(controller: _search, focusNode: _searchFocus, onChanged: (v) => setState(() => _q = v), hint: 'Medicine, generic, barcode…', width: phone ? 230 : 280),
        if (phone) PhoneTools(open: _tools, onToggle: () => setState(() => _tools = !_tools)) else ...tools,
      ],
      add: manage ? (label: 'Add medicine', onTap: () => editMedicine(context, ref, null)) : null,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        MedicineViews(here: '/medicines', q: _q),
        const SizedBox(height: 8),
        if (phone && (_tools || _review)) Padding(padding: const EdgeInsets.only(bottom: 8), child: Wrap(spacing: 8, runSpacing: 8, children: tools)),
        Expanded(
          child: list.isEmpty
              ? _review
                  ? const EmptyState('Every record looks complete')
                  : _q.trim().isNotEmpty
                      ? EmptyState('Nothing matches “${_q.trim()}”. Try the generic name or the barcode.')
                      : EmptyState('No medicines yet.', actionLabel: manage ? 'Add medicine' : null, actionIcon: Icons.add, onAction: manage ? () => editMedicine(context, ref, null) : null)
              : view == 'board'
              ? BoardView<Product>(items: list.take(1000).toList(), card: card, onTap: manage ? edit : null,
                  groups: [('out', 'Out of stock', Theme.of(context).colorScheme.error), ('low', 'Running low', context.tones.warn), ('ok', 'In stock', context.tones.ok)],
                  groupOf: (p) { final st = d.stockOf(p.id); return st <= 0 ? 'out' : isLowStock(p, st) ? 'low' : 'ok'; })
              : view == 'gallery'
              ? GalleryView<Product>(items: list, card: card, onTap: manage ? edit : null)
              : () {
                  final shown = list.take(_more.shown(list.length, '$_q|$_review|${sort.by}|${sort.down}')).toList();
                  List<Product> of(List<int> rows) => [for (final i in rows) shown[i]];
                  final look = lookOf(context);
                  // the owner's request: keys, double-click, right-click and ticks, as every list (list_controls.dart)
                  return ListControls(
                    ids: [for (final p in shown) p.id],
                    search: _searchFocus,
                    onClearSearch: () => setState(() {
                      _search.clear();
                      _q = '';
                    }),
                    onEdit: manage ? (i) => edit(shown[i]) : null,
                    onNew: manage ? () => editMedicine(context, ref, null) : null,
                    menu: (i) => [
                      if (manage) RowAction('Edit', Icons.edit_outlined, () => edit(shown[i]), keyId: 'list:edit'),
                      RowAction('Stock card', Icons.receipt_long_outlined, () => card0(shown[i])),
                      if (manage) RowAction('Selling units (pair, strip, box…)', Icons.inventory_2_outlined, () => editPacks(context, ref, shown[i])),
                    ],
                    bulk: manage
                        ? (rows) => [
                              if (can.contains('prices.edit')) ('Change price…', Icons.sell_outlined, (rows, done) => _bulkPrice(of(rows), d, done)),
                              ('Set category…', Icons.category_outlined, (rows, done) => _bulkField(of(rows), 'category', 'Category', d, done)),
                              ('Set reorder level…', Icons.low_priority, (rows, done) => _bulkField(of(rows), 'reorder', 'Reorder level', d, done)),
                              for (final c in taxCategories) ('VAT: ${c.label.toLowerCase()}…', Icons.percent, (rows, done) => _bulkTax(of(rows), c, d, done)),
                            ]
                        : null,
                    builder: (context, row) {
                      final listView = _more.listen(
                        total: list.length,
                        child: ListView.separated(
                          itemCount: shown.length + 1,
                          separatorBuilder: (_, _) => const Divider(height: 1),
                          itemBuilder: hued((_, i) {
                            if (i == shown.length) return _more.footer(context, list.length);
                            final p = shown[i], st = d.stockOf(p.id), rs = row(i);
                            if (!table) {
                              return SwipeOpen(left: manage ? ('Edit', () => edit(p)) : null, child: rs.wrap(MedicineRow(
                                key: ValueKey('medicine-${p.id}'),
                                product: p, stock: st, low: isLowStock(p, st), tick: manage ? rs.tickBox : null,
                                price: s.money(p.price), costs: '${costs ? 'Cost ${s.money(p.cost)} · wholesale' : 'Wholesale'} ${s.money(p.wholesale)} · VAT ${vat(p).toLowerCase()}',
                                tags: tags(p),
                                about: [
                                  [p.generic, p.barcode].where((x) => x.isNotEmpty).join(' · '),
                                  [p.strength, p.form, p.category].where((x) => x.isNotEmpty).join(' · '),
                                  'Sold as ${soldAs(p).replaceAll('\n', ', ')}',
                                ],
                                actions: [BranchStockButton(product: p, label: false), if (manage) units(p)],
                                onTap: manage ? () => edit(p) : null,
                              )));
                            }
                            final stockC = st <= 0 ? Theme.of(context).colorScheme.error : isLowStock(p, st) ? context.tones.warn : context.tones.ok;
                            return rs.wrap(ColourTableRow(
                              columns: cols,
                              onTap: manage ? () => edit(p) : null,
                              trailingWidth: manage ? 84 : 0,
                              trailing: manage ? units(p) : null,
                              cells: choice.arrange([
                                Row(children: [
                                  if (manage) ...[rs.tickBox, const SizedBox(width: 6)],
                                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                                    Wrap(spacing: 6, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
                                      Text(p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                                      BranchStockButton(product: p, label: false), // G4: the same medicine in each branch
                                      ...tags(p),
                                    ]),
                                    if (p.generic.isNotEmpty || p.barcode.isNotEmpty) Text([p.generic, p.barcode].where((x) => x.isNotEmpty).join(' · '), style: Theme.of(context).textTheme.bodySmall),
                                  ])),
                                ]),
                                if (hasStrength) Text(p.strength.isEmpty ? '—' : p.strength),
                                Text(p.form.isEmpty ? '—' : p.form),
                                if (hasClass) if (look.medicine == MedicineStyle.block) Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                  color: areaBlock(drugClassOf(p).area, dark: Theme.of(context).brightness == Brightness.dark),
                                  child: Text(p.category.isEmpty ? '—' : p.category, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                                ) else Text(p.category.isEmpty ? '—' : p.category),
                                if (hasVat) Tooltip(message: isTaxCategory(p.raw['taxCategory']) ? '' : "Not classified yet: the pharmacy's default applies", child: Text(vat(p))),
                                Text(soldAs(p)),
                                if (costs) MoneyCell(bare(p.cost)),
                                if (hasWholesale) MoneyCell(bare(p.wholesale)),
                                PriceLabel(bare(p.price), size: 14),
                                if (look.medicine == MedicineStyle.blister) Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
                                  Text(formatQty(st), style: TextStyle(fontWeight: FontWeight.w800, color: stockC)), const SizedBox(height: 3), BlisterStrip(stock: st, reorder: p.reorder, size: 7),
                                ]) else StockPill(formatQty(st), stock: st, reorder: p.reorder),
                              ]),
                            ));
                          }),
                        ),
                      );
                      if (!table) return listView;
                      return Column(children: [
                        TableHead(choice, trailing: manage ? 84 : 0, sort: sort, onSort: (c) => sortBy(ref, 'crud:products', c)),
                        Expanded(child: listView),
                      ]);
                    },
                  );
                }(),
        ),
      ]),
    );
  }
}

/// Add or edit a medicine (the Medicine List form).
/// Tests choose the photo here instead of the system's picker
Future<List<({String name, Uint8List bytes})>> Function()? medicinePhotoPicker;

String? _notPast(String v, Map<String, Object?> _) => v.compareTo(today()) < 0 ? 'This expiry date has passed' : null;

Future<void> editMedicine(BuildContext context, WidgetRef ref, Product? p) async {
  final d = await ref.read(pharmacyProvider.future);
  final forms = (await ref.read(recordStoreProvider).rows('formulations')).map((f) => '${f['name']}').toList()..sort();
  final s = d.settings, can = ref.read(permissionsProvider).value ?? const <String>{};
  final batches = p == null ? 0 : (await ref.read(recordStoreProvider).where('batches', 'productId', p.id)).length;
  if (!context.mounted) return;
  // an existing medicine's cost and selling prices need their own rights; a new one's are set as it is added
  final setsCost = p == null || can.contains('costs.edit'), setsPrice = p == null || can.contains('prices.edit');
  // A5: a photo taken or chosen, made small and stored with the pharmacy's files (as prescription scans are)
  Future<String?> pickPhoto() async {
    try {
      final files = await (medicinePhotoPicker ?? () => pickFiles(extensions: const ['jpg', 'jpeg', 'png', 'webp'], multiple: false))();
      if (files.isEmpty) return null;
      final up = await uploadFile(ref.read(cloudApiProvider), medicinePhoto(files.first.bytes), 'medicine.jpg', type: 'image/jpeg');
      return '${up['path'] ?? ''}'.isEmpty ? null : '${up['path']}';
    } catch (e) {
      if (context.mounted) say(context, 'The photo could not be saved: $e', error: true);
      return null;
    }
  }
  final fields = [
    FormFieldSpec('name', 'Medicine name', required: true, look: (v, _) => sameName(v, p?.id, d.products.map((x) => x.raw), 'A medicine called')),
    const FormFieldSpec('generic', 'Generic name'),
    const FormFieldSpec('category', 'Category / class'),
    FormFieldSpec('form', 'Formulation', kind: FieldKind.choice, options: [for (final f in {...forms, if (p != null && p.form.isNotEmpty) p.form}) (f, f)]),
    const FormFieldSpec('strength', 'Strength'),
    // the unit stock is counted in; once there is stock, a different unit converts it (Selling units → Change unit of issue)
    FormFieldSpec('unit', 'Stock unit (smallest sold)', kind: FieldKind.choice, options: [for (final u in {...stockUnits, if (p != null && p.unit.isNotEmpty) p.unit}) (u, u)],
        validate: (v, _) => p != null && p.unit.isNotEmpty && v != p.unit && d.stock.index.everywhere(p.id) != 0
            ? '${p.name} has stock counted in ${p.unit}s. To count it in ${v}s, use Selling units → Change unit of issue (it converts the stock and prices)' : null),
    // D1: checked as each field is left: a barcode another medicine has, a price under the cost, an expiry gone by
    FormFieldSpec('barcode', 'Barcode / SKU (blank = generate)', validate: (v, _) {
      final other = d.products.where((x) => x.barcode == v.trim() && x.id != p?.id).firstOrNull;
      return other == null ? null : 'Another medicine has this barcode (${other.name})';
    }),
    if (setsCost) const FormFieldSpec('cost', 'Cost price', kind: FieldKind.money, required: true),
    if (setsPrice) ...[
      FormFieldSpec('price', 'Retail price (blank = cost +${formatQty(s.retailMarkup)}%)', kind: FieldKind.money,
          validate: (v, all) => moneyValue(v) > 0 && moneyValue('${all['cost'] ?? ''}') > moneyValue(v) ? 'The retail price is below the cost' : null),
      FormFieldSpec('wholesale', 'Wholesale price (blank = cost +${formatQty(s.wholesaleMarkup)}%)', kind: FieldKind.money, help: helpTexts['wholesale'],
          validate: (v, all) => moneyValue(v) > 0 && moneyValue('${all['cost'] ?? ''}') > moneyValue(v) ? 'The wholesale price is below the cost' : null),
    ],
    FormFieldSpec('taxCategory', 'VAT category (blank = ${taxCategory(categoryOf(null, s.raw))!.label.toLowerCase()})', kind: FieldKind.choice, help: helpTexts['taxCategory'],
        options: [('', '—'), for (final o in categoryOptions(s.raw['taxRate'])) (o.value, o.label)]),
    FormFieldSpec('reorder', 'Reorder level', kind: FieldKind.number, help: helpTexts['reorder']),
    const FormFieldSpec('shelf', 'Shelf / location'),
    const FormFieldSpec('photo', 'Photo', kind: FieldKind.photo),
    if (p == null) ...const [
      FormFieldSpec('openingStock', 'Opening stock (quantity)', kind: FieldKind.number),
      FormFieldSpec('openingBatch', 'Opening stock batch no.'),
      FormFieldSpec('openingExpiry', 'Opening stock expiry', kind: FieldKind.date, monthYear: true, validate: _notPast),
    ],
    const FormFieldSpec('rx', 'Prescription only (Rx)', kind: FieldKind.flag),
    const FormFieldSpec('chronic', 'Chronic medicine (refill reminders)', kind: FieldKind.flag),
    const FormFieldSpec('controlled', 'Controlled drug (register: patient & prescriber recorded at sale)', kind: FieldKind.flag),
  ];
  final got = await editRecord(context, pickPhoto: pickPhoto, note: editedLine(p?.raw), title: p == null ? 'Add medicine' : 'Edit ${p.name}', delete: p == null ? null : 'medicine',
      deleteEffects: [if (batches > 0) '$batches batch${batches == 1 ? '' : 'es'} and their history no longer listed under it'],
      initial: p == null ? {'form': 'Tablets', 'unit': 'Piece', 'reorder': 10} : {...p.toRecord(), 'reorder': p.reorder}, fields: fields);
  // only what this form shows is saved: a change made elsewhere meanwhile stays
  final v = got == null || identical(got, deleteRecord) ? got : {for (final f in fields) f.key: got[f.key]};
  if (v == null) return;
  if (identical(v, deleteRecord) && p != null) {
    final by = await _user(ref);
    await ref.read(recordStoreProvider).update((x) {
      x.del('products', p.id);
      x.audit(by, 'Medicine deleted', p.name, d.branch);
    });
    if (context.mounted) say(context, 'Medicine deleted');
    return;
  }
  try {
    // F5: an edit says who made it and when
    final saved = await saveMedicine(ref.read(recordStoreProvider), p == null ? v : {...v, ...editStamp(await _user(ref))}, before: p, all: d.products, settings: s, user: await _user(ref), branchId: d.branch);
    if (context.mounted) say(context, p == null ? '${saved['name']} added' : '${saved['name']} saved');
  } on MedicineProblem catch (e) {
    if (context.mounted) say(context, e.message, error: true);
  }
}

/// Formulations (Tablets, Syrups…): add, edit, how many medicines use each.
class FormulationsScreen extends ConsumerWidget {
  const FormulationsScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rows = ref.watch(tableProvider('formulations')).value;
    final d = ref.watch(pharmacyProvider).value;
    if (rows == null) return const PageSkeleton();
    final count = <String, int>{};
    for (final p in [...?d?.products]) {
      count[p.form] = (count[p.form] ?? 0) + 1;
    }
    final leaving = ref.watch(leavingRowsProvider);
    final list = [for (final r in rows) if (!leaving.contains('${r['id']}')) r]..sort((a, b) => '${a['name']}'.compareTo('${b['name']}'));
    Future<void> edit(Map<String, Object?>? f) async {
      final v = await editRecord(context, title: f == null ? 'Add formulation' : 'Edit ${f['name']}', initial: f ?? const {}, delete: f == null ? null : 'formulation', deleteAsks: false, fields: const [
        FormFieldSpec('name', 'Name', required: true),
        FormFieldSpec('description', 'Description', kind: FieldKind.multiline),
      ]);
      if (v == null) return;
      if (identical(v, deleteRecord) && f != null) {
        if (context.mounted) deleteWithUndo(context, '${f['id']}', 'Formulation', (x) async => x.del('formulations', '${f['id']}'));
        return;
      }
      await ref.read(recordStoreProvider).update((x) => x.put('formulations', {...?f, ...v, 'id': f?['id'] ?? uid()}));
    }

    return PageFrame(
      title: 'Formulations',
      subtitle: '${list.length} formulations',
      actions: [FilledButton.icon(onPressed: () => edit(null), icon: const Icon(Icons.add), label: const Text('Add formulation'))],
      child: ListView(children: [
        for (final f in list)
          ListTile(
            title: Text('${f['name']}'),
            subtitle: '${f['description'] ?? ''}'.isEmpty ? null : Text('${f['description']}'),
            trailing: Text('${count['${f['name']}'] ?? 0} medicines'),
            onTap: () => edit(f),
          ),
      ]),
    );
  }
}

