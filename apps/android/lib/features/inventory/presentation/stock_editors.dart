// Correcting stock, selling units and changing a medicine's unit of issue (src/components/StockEditors.tsx and the
// Count / adjust window of src/pages/StockCard.tsx).
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/date_cell.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/packs.dart';
import '../../../core/rules/permissions.dart' show seesCosts;
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock_control.dart';
import '../../../core/theme/themes.dart';
import '../../auth/application/manager_approval.dart';
import '../../auth/application/session_controller.dart';
import '../../auth/presentation/approval_fields.dart';
import '../../sync_status/application/sync_controller.dart';
import '../domain/adjust.dart';
import '../domain/medicines.dart';

Future<String> whoIsHere(WidgetRef ref) async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';

double? _typed(TextEditingController c) => double.tryParse(c.text.replaceAll(',', '').trim());
String unitWord(Product p) => (p.unit.isEmpty ? 'unit' : p.unit).toLowerCase();

/// Fields side by side on a wide screen, one under the other on a phone.
class _Fields extends StatelessWidget {
  const _Fields(this.children, {this.per = 2, this.onPhone = 1});
  final List<Widget> children;
  /// how many beside each other, on a wide screen and on a phone
  final int per, onPhone;
  @override
  Widget build(BuildContext context) {
    final per = MediaQuery.sizeOf(context).width < 600 ? onPhone : this.per;
    return Column(children: [
      for (var i = 0; i < children.length; i += per)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (var k = i; k < i + per; k++) ...[if (k > i) const SizedBox(width: 12), Expanded(child: k < children.length ? children[k] : const SizedBox())],
          ]),
        ),
    ]);
  }
}

/// A figure typed in boxes instead of tablets is caught, and what a figure is in packs is said.
class _PackHint extends StatelessWidget {
  const _PackHint({required this.product, required this.typed, required this.system, required this.onUse});
  final Product product;
  final double? typed, system;
  final ValueChanged<double> onUse;
  @override
  Widget build(BuildContext context) {
    final n = typed, t = Theme.of(context).textTheme.bodySmall;
    if (n == null) return const SizedBox.shrink();
    final slip = system == null ? null : packSlip(product, n, system!), text = packText(product, n);
    if (slip == null) return text.isEmpty ? const SizedBox.shrink() : Text('= $text', style: t);
    return Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
      Text('Counted by the ${slip.pack.name.toLowerCase()}? ${jsText(n)} × ${jsText(slip.pack.size)} = ${jsText(slip.units)} ${unitWord(product)}s.', style: t?.copyWith(color: context.tones.warn)),
      TextButton(key: const Key('use-units'), onPressed: () => onUse(slip.units), child: Text('Use ${jsText(slip.units)}')),
    ]);
  }
}

/// What the dialogs that change stock share: a reason, and a manager's approval over the pharmacy's limit.
mixin _StockChange<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  String reason = '';
  final note = TextEditingController();
  ApprovalBox? approval;
  bool busy = false;
  String? problem;

  @override
  void initState() {
    super.initState();
    // the latest sales from the other tills first: a count is compared with the stock as it is now
    ref.read(syncControllerProvider.notifier).pull();
    _loadApproval();
  }

  Future<void> _loadApproval() async {
    final a = await managerApproval(ref, lossLimit((await ref.read(settingsProvider.future)).raw));
    if (mounted && a != null) setState(() => approval = ApprovalBox(a));
  }

  @override
  void dispose() {
    note.dispose();
    approval?.dispose();
    super.dispose();
  }

  bool asks(double loss) => approval != null && loss > approval!.approval.limit;

  /// Runs [save] with the approver's name once a needed approval is given; closes the dialog when it is saved.
  Future<void> run(double loss, Future<String?> Function(String? approvedBy) save) async {
    if (busy) return;
    setState(() {
          busy = true;
          problem = null;
    });
    String? by, done;
    try {
      if (asks(loss)) {
        by = await approval!.check();
        if (by == null) return;
      }
      done = await save(by);
      if (mounted) Navigator.pop(context, done);
    } on MedicineProblem catch (e) {
      problem = e.message;
    } on AdjustProblem catch (e) {
      problem = e.message;
    } on UnitChangeProblem catch (e) {
      problem = e.message;
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget problemLine() => problem == null ? const SizedBox.shrink() : Padding(
        padding: const EdgeInsets.only(top: 8),
        child: Text(problem!, key: const Key('stock-problem'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
      );

  List<Widget> whyAndWho(double loss, String lossText, String Function(num) money) => [
        const SizedBox(height: 8),
        ReasonFields(reason: reason, note: note, onReason: (v) => setState(() {
          reason = v;
          problem = null;
        }), onNote: () => setState(() => problem = null)),
        if (loss > 0 && lossText.isNotEmpty) Text(lossText, style: Theme.of(context).textTheme.bodySmall),
        if (asks(loss)) ...[
          const SizedBox(height: 8),
          ApprovalFields(box: approval!, legend: 'A manager must approve taking off more than ${money(approval!.approval.limit)}', onChanged: () => setState(() {})),
        ],
      ];
}

List<Widget> _actions(BuildContext context, {required VoidCallback? go, required String label}) => [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
      FilledButton(key: const Key('editor-save'), onPressed: go == null ? null : () => DateCell.refuses(context) ? null : go(), child: Text(label)),
    ];

Future<void> _show(BuildContext context, Widget dialog) async {
  final done = await showAppDialog<String>(context: context, builder: (_) => dialog);
  if (done != null && done.isNotEmpty && context.mounted) say(context, done);
}

// ---- count, add or remove ----

/// Count, add or remove stock of one medicine. Returns true when an adjustment (not a count) was saved.
Future<bool> adjustDialog(BuildContext context, WidgetRef ref, Product p) async {
  final done = await showAppDialog<String>(context: context, builder: (_) => _Adjust(product: p));
  if (done == null) return false;
  if (context.mounted) say(context, done == 'none' ? 'No change' : 'Stock updated');
  return done == 'adjusted';
}

class _Adjust extends ConsumerStatefulWidget {
  const _Adjust({required this.product});
  final Product product;
  @override
  ConsumerState<_Adjust> createState() => _AdjustState();
}

class _AdjustState extends ConsumerState<_Adjust> with _StockChange {
  var _mode = AdjustMode.count;
  String? _batch;
  final _qty = TextEditingController(), _newBatch = TextEditingController();
  String _newExpiry = '';
  bool _touched = false;

  @override
  void initState() {
    super.initState();
    reason = 'count';
  }

  @override
  void dispose() {
    _qty.dispose();
    _newBatch.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, p = widget.product;
    if (d == null) return const SizedBox.shrink();
    final all = d.stock.batchesOf(p.id), offered = _mode == AdjustMode.add ? all : all.where((b) => b.qty > 0).toList();
    var id = _batch ?? offered.where((b) => b.qty > 0).firstOrNull?.id ?? offered.firstOrNull?.id ?? 'new';
    if (id != 'new' && !offered.any((b) => b.id == id)) id = offered.firstOrNull?.id ?? 'new';
    if (id == 'new' && _mode != AdjustMode.add && offered.isNotEmpty) id = offered.first.id;
    final b = offered.where((x) => x.id == id).firstOrNull, system = b?.qty ?? 0, count = _mode == AdjustMode.count;
    if (!_touched) _qty.text = count ? jsText(system) : '1';
    final n = _typed(_qty), unit = unitWord(p);
    final diff = n == null ? 0.0 : count ? n - system : _mode == AdjustMode.remove ? -n : n;
    final loss = diff < 0 ? -diff * ((b?.cost ?? 0) != 0 ? b!.cost : p.cost) : 0.0, money = d.settings.money;
    Future<void> save() async {
      if (n == null || n < 0 || (!count && n < 1)) return setState(() => problem = count ? 'Type the quantity counted' : 'Type how many to ${_mode.name}: 1 or more');
      if (_mode == AdjustMode.add && id == 'new' && _newBatch.text.trim().isEmpty) return setState(() => problem = "Enter the new batch's number");
      await run(loss, (by) async {
        final did = await adjustStock(ref.read(recordStoreProvider), product: p, batches: all, mode: _mode, batchId: id, counted: n, qty: n, reason: reason, note: note.text, approvedBy: by,
            user: await whoIsHere(ref), newBatch: _newBatch.text, newExpiry: _newExpiry, branchId: d.branch);
        return did == 0 ? 'none' : count ? 'counted' : 'adjusted';
      });
    }

    return AlertDialog(
      title: Text('Count / adjust – ${p.name}'),
      content: SizedBox(
        width: dialogMd,
        child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          SegmentedButton<AdjustMode>(
            showSelectedIcon: false,
            segments: const [ButtonSegment(value: AdjustMode.count, label: Text('Count')), ButtonSegment(value: AdjustMode.add, label: Text('Add')), ButtonSegment(value: AdjustMode.remove, label: Text('Remove'))],
            selected: {_mode},
            onSelectionChanged: (v) => setState(() {
              _mode = v.first;
              _touched = false;
            }),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            key: ValueKey('adjust-batch-${_mode.name}-$id'),
            initialValue: id,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Batch'),
            items: [
              for (final x in offered)
                DropdownMenuItem(value: x.id, child: Text('${x.batch.isEmpty ? '—' : x.batch} · expires ${x.expiry.isEmpty ? '—' : showDate(x.expiry)} · ${formatQty(x.qty)} in stock', overflow: TextOverflow.ellipsis)),
              if (_mode == AdjustMode.add || offered.isEmpty) const DropdownMenuItem(value: 'new', child: Text('New batch…')),
            ],
            onChanged: (v) => setState(() {
              _batch = v;
              if (count) _touched = false;
            }),
          ),
          const SizedBox(height: 8),
          if (_mode == AdjustMode.add && id == 'new')
            _Fields([
              TextField(key: const Key('adjust-new-batch'), controller: _newBatch, decoration: const InputDecoration(labelText: 'Batch no.')),
              DateCell(key: const Key('adjust-new-expiry'), label: 'Expiry', value: _newExpiry, format: dateOrder, monthYear: true, width: double.infinity, onChanged: (v) => _newExpiry = v),
            ]),
          TextField(
            key: const Key('adjust-qty'),
            controller: _qty,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(labelText: count ? 'Counted, in ${unit}s (system says ${formatQty(system)})' : 'Quantity to ${_mode.name} (${unit}s)'),
            onTap: () => _qty.selection = TextSelection(baseOffset: 0, extentOffset: _qty.text.length),
            onChanged: (_) => setState(() => _touched = true),
          ),
          _PackHint(product: p, typed: n, system: count ? system : null, onUse: (v) => setState(() {
            _touched = true;
            _qty.text = jsText(v);
          })),
          ...whyAndWho(loss, 'Takes ${money(loss)} of stock off, at cost.', money),
          problemLine(),
        ])),
      ),
      actions: _actions(context, go: busy || (asks(loss) && approval!.nobody) ? null : save, label: 'Save'),
    );
  }
}

// ---- a medicine's details and its batches here ----

/// Edit a medicine's details and its batches here (number, expiry, actual quantity) in one place (inventory.edit).
Future<void> inventoryEditor(BuildContext context, WidgetRef ref, Product p) async {
  final d = await ref.read(pharmacyProvider.future);
  if (context.mounted) await _show(context, _InventoryEditor(product: p, start: d.stock.batchesOf(p.id).where((b) => b.qty != 0).toList()));
}

class _InventoryEditor extends ConsumerStatefulWidget {
  const _InventoryEditor({required this.product, required this.start});
  final Product product;
  final List<BatchStock> start;
  @override
  ConsumerState<_InventoryEditor> createState() => _InventoryEditorState();
}

class _InventoryEditorState extends ConsumerState<_InventoryEditor> with _StockChange {
  static const _labels = {'name': 'Name', 'generic': 'Generic name', 'form': 'Formulation', 'shelf': 'Shelf / location', 'cost': 'Cost price', 'wholesale': 'Wholesale price', 'price': 'Retail price', 'reorder': 'Reorder level'};
  static const _numbers = {'cost', 'wholesale', 'price', 'reorder'};
  late final Map<String, String> _first = () {
    final p = widget.product;
    return {'name': p.name, 'generic': p.generic, 'form': p.form, 'shelf': '${p.raw['shelf'] ?? ''}', 'cost': jsText(p.cost), 'wholesale': jsText(p.wholesale), 'price': jsText(p.price), 'reorder': jsText(p.reorder)};
  }();
  late final _f = {for (final e in _first.entries) e.key: TextEditingController(text: e.value)};
  late final _rows = [
    for (final b in widget.start) (b: b, batch: TextEditingController(text: b.batch), qty: TextEditingController(text: jsText(b.qty)), expiry: ValueNotifier(b.expiry)),
  ];
  final _touched = <String>{};

  @override
  void dispose() {
    for (final c in _f.values) {
      c.dispose();
    }
    for (final r in _rows) {
      r.batch.dispose();
      r.qty.dispose();
      r.expiry.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, p = widget.product, can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (d == null) return const SizedBox.shrink();
    final now = {for (final b in d.stock.batchesOf(p.id)) b.id: b};
    // set to what was counted against the stock as it is when saved, not as it was when this was opened
    List<BatchEdit> typed() => [
      for (final r in _rows)
        BatchEdit(now[r.b.id] ?? r.b, batch: r.batch.text, expiry: r.expiry.value, qty: _touched.contains(r.b.id) ? _typed(r.qty) ?? 0 : null),
    ];
    final edits = typed();
    final changed = edits.where((e) => e.change != 0).toList(), money = d.settings.money;
    final loss = lossOf([for (final e in changed) (qty: e.change, cost: e.b.cost != 0 ? e.b.cost : p.cost)]);
    bool locked(String k) => (k == 'cost' && !can.contains('costs.edit')) || ((k == 'price' || k == 'wholesale') && !can.contains('prices.edit'));
    final sees = seesCosts(can);
    Future<void> save() => run(changed.isEmpty ? 0 : loss, (by) async {
          final name = _f['name']!.text.trim();
          if (name.isEmpty) throw MedicineProblem('Enter the medicine name');
          await inventoryEdit(ref.read(recordStoreProvider), p, {for (final e in _f.entries) if (e.value.text != _first[e.key]) e.key: e.value.text.trim()}, typed(), // read now: a batch number or an expiry typed draws nothing again
              reason: reason, note: note.text, approvedBy: by, settings: d.settings, user: await whoIsHere(ref), branchId: d.branch);
          return '$name saved';
        });
    return AlertDialog(
      title: Text('Edit ${p.name}'),
      content: SizedBox(
        width: dialogMd,
        child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          const SizedBox(height: 4),
          _Fields([
            for (final e in _f.entries)
              if (e.key != 'cost' || sees)
                TextField(
                  key: Key('inv-${e.key}'),
                  controller: e.value,
                  readOnly: locked(e.key),
                  enabled: !locked(e.key),
                  keyboardType: _numbers.contains(e.key) ? const TextInputType.numberWithOptions(decimal: true) : null,
                  decoration: InputDecoration(labelText: _labels[e.key], helperText: locked(e.key) ? 'Your role may not change this' : null),
                ),
          ]),
          const SizedBox(height: 8),
          Text('Batches at this branch', style: Theme.of(context).textTheme.titleSmall),
          if (_rows.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('No stock at this branch. Use Add Stock to receive it.')),
          for (final (i, r) in _rows.indexed)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(child: TextField(key: Key('inv-batch-${r.b.id}'), controller: r.batch, enabled: !r.b.legacy, decoration: const InputDecoration(labelText: 'Batch no.'))),
                  const SizedBox(width: 8),
                  Expanded(child: DateCell(key: Key('inv-expiry-${r.b.id}'), label: 'Expiry', value: r.b.expiry, format: dateOrder, monthYear: true, enabled: !r.b.legacy, width: double.infinity, onChanged: (v) => r.expiry.value = v)),
                ]),
                const SizedBox(height: 6),
                Row(children: [
                  Expanded(child: Text('System ${formatQty(edits[i].b.qty)} ${unitWord(p)}s')),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(
                    key: Key('inv-qty-${r.b.id}'),
                    controller: r.qty,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'Actual qty'),
                    onChanged: (_) => setState(() => _touched.add(r.b.id)),
                  )),
                ]),
                _PackHint(product: p, typed: _typed(r.qty), system: _touched.contains(r.b.id) ? edits[i].b.qty : null, onUse: (v) => setState(() {
                  _touched.add(r.b.id);
                  r.qty.text = jsText(v);
                })),
              ]),
            ),
          if (changed.isNotEmpty)
            ...whyAndWho(loss, 'The quantity changes take ${money(loss)} of stock off, at cost. For a stock take, use Stock count instead: it shows every difference for review first.', money),
          problemLine(),
        ])),
      ),
      actions: _actions(context, go: busy || (changed.isNotEmpty && asks(loss) && approval!.nobody) ? null : save, label: 'Save'),
    );
  }
}

// ---- selling units ----

/// The units the till may sell a medicine by (pair, half strip, strip, box), their prices, and which one it starts on.
Future<void> editPacks(BuildContext context, WidgetRef ref, Product p) async {
  final change = await showAppDialog<Object>(context: context, builder: (_) => _SellingUnits(product: p));
  if (!context.mounted) return;
  if (change is String) say(context, change);
  if (change == true) await _show(context, _UnitChange(product: p));
}

class _UnitLine {
  _UnitLine({String name = '', String size = '', String price = '', String wholesale = ''})
      : name = TextEditingController(text: name), size = TextEditingController(text: size), price = TextEditingController(text: price), wholesale = TextEditingController(text: wholesale);
  final TextEditingController name, size, price, wholesale;
  String get key => name.text.trim();
  void dispose() {
    for (final c in [name, size, price, wholesale]) {
      c.dispose();
    }
  }
}

class _SellingUnits extends ConsumerStatefulWidget {
  const _SellingUnits({required this.product});
  final Product product;
  @override
  ConsumerState<_SellingUnits> createState() => _SellingUnitsState();
}

class _SellingUnitsState extends ConsumerState<_SellingUnits> {
  String _own(double v) => v > 0 ? jsText(v) : '';
  late final _rows = [for (final k in widget.product.packs) _UnitLine(name: k.name, size: jsText(k.size), price: _own(k.price), wholesale: _own(k.wholesale))];
  /// what the till starts on: null as the settings say, the string '' a single stock unit, else a line above
  late Object? _start = () {
    final s = widget.product.raw['sellAs'];
    return s == null || s == '' ? s : _rows.where((r) => r.key == s).firstOrNull;
  }();
  late bool _loose = soldLoose(widget.product);
  String? _problem;
  static const _bySettings = 'settings';

  @override
  void dispose() {
    for (final r in _rows) {
      r.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final p = widget.product, start = _start;
    try {
      await saveSellingUnits(ref.read(recordStoreProvider), p, [for (final r in _rows) (name: r.name.text, size: r.size.text, price: r.price.text, wholesale: r.wholesale.text)],
          sellAs: start is _UnitLine ? start.key : start as String?, loose: _loose, user: await whoIsHere(ref), branchId: (await ref.read(pharmacyProvider.future)).branch);
      if (mounted) Navigator.pop(context, '${p.name}: selling units saved');
    } on MedicineProblem catch (e) {
      if (mounted) setState(() => _problem = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.product, st = ref.watch(settingsProvider).value, can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (st == null) return const SizedBox.shrink();
    final unit = p.unit.isEmpty ? 'Unit' : p.unit, low = unit.toLowerCase(), prices = can.contains('prices.edit'), quiet = Theme.of(context).textTheme.bodySmall;
    final phone = MediaQuery.sizeOf(context).width < 600;
    bool have(String n) => _rows.any((r) => r.key.toLowerCase() == n.toLowerCase());
    final presets = unitPresets([for (final r in _rows) Pack(name: r.key, size: _typed(r.size) ?? 0)]);
    Widget money(TextEditingController c, String label, double each, String key) => TextField(
          key: Key(key), controller: c, enabled: prices, keyboardType: const TextInputType.numberWithOptions(decimal: true), inputFormatters: [MoneyFormatter()],
          decoration: InputDecoration(labelText: label, hintText: each > 0 ? formatQty(each) : null, floatingLabelBehavior: FloatingLabelBehavior.always),
        );
    return AlertDialog(
      title: Text('Selling units – ${p.name}'),
      content: SizedBox(
        width: 760,
        child: SingleChildScrollView(child: RadioGroup<Object>(
          groupValue: _start ?? _bySettings,
          onChanged: (v) => setState(() => _start = v == _bySettings ? null : v),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            Text('Stock is counted in ${unit}s (${st.money(p.price)} each). Add every unit the till may sell it by. Leave a price blank for $low price × size.', style: quiet),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 4, children: [
              for (final k in presets)
                ActionChip(
                  key: Key('preset-${k.name}'),
                  tooltip: k.note.isNotEmpty ? k.note : k.size > 0 ? '${jsText(k.size)} ${low}s' : 'Set the strip first',
                  avatar: const Icon(Icons.add, size: 16),
                  label: Text(k.size > 0 ? '${k.name} (${jsText(k.size)})' : k.name),
                  onPressed: have(k.name) ? null : () => setState(() => _rows.add(_UnitLine(name: k.name, size: k.size > 0 ? jsText(k.size) : ''))),
                ),
              ActionChip(key: const Key('preset-other'), avatar: const Icon(Icons.add, size: 16), label: const Text('Other'), onPressed: () => setState(() => _rows.add(_UnitLine()))),
            ]),
            const SizedBox(height: 12),
            Text('The till starts on', style: Theme.of(context).textTheme.titleSmall),
            Row(children: [
              Semantics(label: 'Start on $unit', child: Radio<Object>(key: const Key('start-unit'), value: '', enabled: _loose)),
              Expanded(child: Text('$unit · ${st.money(p.price)}${p.wholesale > 0 ? ' · wholesale ${st.money(p.wholesale)}' : ''}')),
              const Text('Sold loose'),
              Checkbox(
                key: const Key('sold-loose'),
                semanticLabel: 'Sold loose, as single ${low}s',
                value: _loose,
                onChanged: (v) => setState(() {
                  _loose = v ?? true;
                  if (!_loose && _start == '') _start = null;
                }),
              ),
            ]),
            for (final (n, r) in _rows.indexed)
              Padding(
                key: ObjectKey(r),
                padding: const EdgeInsets.only(top: 6),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Semantics(label: 'Start on ${r.key.isEmpty ? 'this unit' : r.key}', child: Radio<Object>(key: Key('start-$n'), value: r, enabled: r.key.isNotEmpty)),
                  Expanded(child: _Fields(per: 4, onPhone: 2, [
                    TextField(key: Key('pack-name-$n'), controller: r.name, onChanged: (_) => setState(() {}), decoration: const InputDecoration(labelText: 'Unit', hintText: 'Strip / Pair / Box')),
                    TextField(key: Key('pack-size-$n'), controller: r.size, keyboardType: TextInputType.number, onChanged: (_) => setState(() {}), decoration: InputDecoration(labelText: '${unit}s in it')),
                    money(r.price, phone ? 'Retail' : 'Retail price', p.price * (_typed(r.size) ?? 0), 'pack-price-$n'),
                    money(r.wholesale, phone ? 'Wholesale' : 'Wholesale price', (p.wholesale > 0 ? p.wholesale : p.price) * (_typed(r.size) ?? 0), 'pack-wholesale-$n'),
                  ])),
                  IconButton(tooltip: 'Remove ${r.key.isEmpty ? 'unit' : r.key}', icon: const Icon(Icons.close), onPressed: () => setState(() {
                    if (identical(_start, r)) _start = null;
                    _rows.removeAt(n);
                    WidgetsBinding.instance.addPostFrameCallback((_) => r.dispose());
                  })),
                ]),
              ),
            Row(children: [
              Semantics(label: 'Start as Settings says', child: const Radio<Object>(key: Key('start-settings'), value: _bySettings)),
              const Expanded(child: Text('As Settings → Receipts & stock says (single units in retail, the largest pack in wholesale)')),
            ]),
            if (can.contains('stock.adjust'))
              Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                Text('Counted in the wrong unit (e.g. boxes when you sell tablets)?', style: quiet),
                TextButton(key: const Key('change-unit'), onPressed: () => Navigator.pop(context, true), child: const Text('Change unit of issue…')),
              ]),
            if (_problem != null) Text(_problem!, key: const Key('stock-problem'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ]),
        )),
      ),
      actions: _actions(context, go: _save, label: 'Save selling units'),
    );
  }
}

// ---- the unit stock is counted in ----

class _UnitChange extends ConsumerStatefulWidget {
  const _UnitChange({required this.product});
  final Product product;
  @override
  ConsumerState<_UnitChange> createState() => _UnitChangeState();
}

class _UnitChangeState extends ConsumerState<_UnitChange> with _StockChange {
  late final _from = widget.product.unit.isEmpty ? 'Unit' : widget.product.unit;
  late final _to = TextEditingController(text: _from == 'Tablet' ? '' : 'Tablet');
  final _factor = TextEditingController();

  @override
  void dispose() {
    _to.dispose();
    _factor.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, p = widget.product, branches = ref.watch(tableProvider('branches')).value;
    if (d == null || branches == null) return const SizedBox.shrink();
    final ids = {d.branch, for (final b in branches) '${b['id']}'}, lots = unitLots(d.stock, ids, p.id), held = lots.fold(0.0, (a, l) => a + l.qty);
    final to = _to.text.trim(), f = _typed(_factor) ?? 0, fine = f >= 2 && f == f.truncateToDouble(), money = d.settings.money, from = _from.toLowerCase(), low = to.toLowerCase();
    Future<void> save() async {
      if (to.isEmpty) return setState(() => problem = 'Name the new unit');
      if (!fine) return setState(() => problem = 'How many ${to}s are in one $_from? A whole number, 2 or more');
      final where = {for (final l in lots) l.branchId}.length;
      if (!await confirmAction(context, 'Count ${p.name} in ${to}s?',
          '1 $_from = ${jsText(f)} ${to}s. Stock ${formatQty(held)} ${from}s becomes ${formatQty(held * f)} ${low}s in $where branch${where == 1 ? '' : 'es'}; the price ${money(p.price)} per $from becomes ${money(p.price / f)} per $low.', 'Change unit')) {
        return;
      }
      await run(0, (_) async {
        await changeUnitOfIssue(ref.read(recordStoreProvider), p, to: to, factor: f, stock: d.stock, branchIds: ids, settings: d.settings, user: await whoIsHere(ref), branchId: d.branch);
        return '${p.name} is now counted in ${to}s';
      });
    }

    return AlertDialog(
      title: Text('Change unit of issue – ${p.name}'),
      content: SizedBox(
        width: dialogMd,
        child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          Text('Now counted in ${_from}s: ${formatQty(held)} in stock, ${money(p.price)} each. To sell single ${low.isEmpty ? 'tablet' : low}s, convert the stock: each batch is multiplied, '
              'the prices and cost divided, and the $from stays on sale as a pack at its old price.', style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 12),
          _Fields([
            TextField(key: const Key('unit-to'), controller: _to, onChanged: (_) => setState(() {}), decoration: const InputDecoration(labelText: 'New unit', hintText: 'Tablet')),
            TextField(key: const Key('unit-factor'), controller: _factor, keyboardType: TextInputType.number, onChanged: (_) => setState(() {}),
                decoration: InputDecoration(labelText: '${to.isEmpty ? 'New unit' : to}s in one $_from', hintText: 'e.g. 100')),
          ]),
          if (fine && to.isNotEmpty) ...[
            Text('Stock: ${formatQty(held)} ${from}s → ${formatQty(held * f)} ${low}s', key: const Key('unit-preview'), style: const TextStyle(fontWeight: FontWeight.w700)),
            Text('Retail: ${money(p.price)} → ${money(p.price / f)} per $low · cost ${money(p.cost)} → ${money(p.cost / f)}'),
            Text('Reorder level: ${jsText(p.reorder)} → ${jsText(p.reorder * f)} · packs: ${[for (final k in packsOf(p)) '${k.name} ${jsText(k.size)} → ${jsText(k.size * f)}', '$_from = ${jsText(f)} (new)'].join(', ')}'),
          ],
          problemLine(),
        ])),
      ),
      actions: _actions(context, go: busy ? null : save, label: busy ? 'Changing…' : 'Change unit'),
    );
  }
}
