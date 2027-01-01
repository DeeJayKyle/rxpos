import '../domain/delivery_check.dart';
import '../../../core/network/cloud_api.dart' show cloudApiProvider;
import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:rxpos/core/platform.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/near_screen.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/theme/line_colors.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/gs1.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/packs.dart';
import '../../../core/rules/show_date.dart' show formatDate;
import '../../../core/theme/design_tokens.dart' show tokensOf;
import '../../sales_history/presentation/held_sales.dart' show isOldDraft;
import '../../../core/rules/search.dart';
import '../../../core/rules/typed_dates.dart';
import '../../../core/presentation/date_cell.dart';
import '../../auth/application/session_controller.dart';
import '../../purchases/domain/reorder.dart' show supplierPrices, SupplierPrice;
import '../../../core/rules/show_date.dart' show dateOrder;
import '../../../core/scan/camera_scan.dart';
import '../../../core/scan/scan_catcher.dart';
import '../domain/delivery.dart';
import '../domain/delivery_checks.dart';
import '../domain/stock_form.dart';
import 'invoice_scan.dart';
import '../../../screens/ai_vision_scanner_screen.dart';
import '../../../core/presentation/page_tip.dart';
import '../../../core/presentation/page_menu.dart' show registerPageMenu;

/// Add Stock (src/pages/Purchases.jsx AddStock): a delivery laid out like the supplier's invoice. Search or scan each
/// medicine (not in the list? add it as new); type the line total (the unit cost is shown, worked out as total ÷ qty,
/// and cannot be typed) and the retail price (a medicine in the list keeps its price until you type one; cost + markup
/// is offered, applied only when tapped); batch and expiry per line. Columns can be moved (kept on
/// this device); dates are typed in this device's format. Save as draft (synced) or receive. The unfinished delivery
/// is kept on this device. [po]: receive a purchase order; [draft]: carry on a saved draft.
class AddStockScreen extends ConsumerStatefulWidget {
  const AddStockScreen({super.key, this.po = '', this.draft = ''});
  final String po, draft;
  @override
  ConsumerState<AddStockScreen> createState() => _AddStockScreenState();
}

class _AddStockScreenState extends ConsumerState<AddStockScreen> {
  Map<String, Object?>? _form;
  bool _restored = false, _busy = false, _checked = false;
  Map<String, Object?>? _scanned;
  Map<String, Object?>? _saved;
  String _q = '';
  final _search = TextEditingController();
  int _round = 0; // rebuilds the typed boxes after the form is replaced
  final _totalRev = <String, int>{}; // rebuilds one line's total box when the app changes the total (not while it is typed)
  Timer? _keep;

  String get _draftKey => 'addstock-draft-${ref.read(pharmacyProvider).value?.branch ?? 'main'}';

  @override
  void dispose() {
    _keep?.cancel();
    _search.dispose();
    _dcode.dispose();
    _dnode.dispose();
    _searchNode.dispose();
    _page.dispose();
    for (final n in _nodes.values) {
      n.dispose();
    }
    super.dispose();
  }

  Future<void> _init(PharmacyData d) async {
    final s = d.settings;
    if (widget.draft.isNotEmpty) {
      final dr = await ref.read(recordStoreProvider).get('drafts', widget.draft);
      if (dr != null) {
        return setState(() {
          _form = formFromDraft(dr, s);
          // a scanned one: its pages and what was read come back with it
          if (dr['scan'] is Map) _scanned = {...rec(dr['scan']), 'pagePaths': rec(dr['scan'])['pages'] ?? const []};
        });
      }
    }
    if (widget.po.isNotEmpty) {
      final po = await ref.read(recordStoreProvider).get('purchaseOrders', widget.po);
      if (po != null) {
        final ls = linesFromPo(po, d.byId, s);
        return setState(() => _form = {...blankForm(s), 'supplierId': po['supplierId'] ?? '', 'poId': po['id'], 'lines': ls.isEmpty ? [blankLine()] : ls});
      }
    }
    final raw = await ref.read(deviceValueProvider(_draftKey).future);
    if (raw != null) {
      try {
        final f = (jsonDecode(raw) as Map).cast<String, Object?>();
        final ls = lines(f).where((l) => l['productId'] == newMedicine || d.byId.containsKey(l['productId'])).toList();
        if (ls.isNotEmpty) {
          return setState(() {
            _form = {...blankForm(s), ...f, 'lines': ls};
            _restored = true;
          });
        }
      } catch (_) {/* no usable draft */}
    }
    setState(() => _form = blankForm(s));
  }

  void _set(Map<String, Object?> f) {
    setState(() => _form = f);
    _keep?.cancel();
    _keep = Timer(const Duration(milliseconds: 300), () {
      final has = lines(f).any((l) => '${l['productId'] ?? ''}'.isNotEmpty);
      ref.read(deviceValueProvider(_draftKey).notifier).set(has ? jsonEncode(f) : null).ignore();
      if (mounted) setState(() => _draftAt = has ? DateTime.now() : null);
    });
  }
  // D2: "Draft saved 10:42" under the title, each time the delivery is kept on this device
  DateTime? _draftAt;

  void _setLine(String key, Map<String, Object?> patch) {
    final f = _form!;
    final next = [for (final l in lines(f)) l['key'] == key ? editLine(l, patch) : l];
    final before = lines(f).where((l) => l['key'] == key).firstOrNull, after = next.where((l) => l['key'] == key).firstOrNull;
    if (!patch.containsKey('total') && before?['total'] != after?['total']) _totalRev[key] = (_totalRev[key] ?? 0) + 1;
    _set({...f, 'lines': next});
  }

  String? _activeLine; // G1: the line last edited, outlined on the invoice
  DeliveryCheck? _dcheck; // G2: the order being checked by scan (null until started)
  String _dmsg = '';
  final _dcode = TextEditingController();
  final _dnode = FocusNode();
  void _replaceLine(String key, Line line) {
    _activeLine = key;
    _set({..._form!, 'lines': [for (final l in lines(_form!)) l['key'] == key ? {...line, 'key': key} : l]});
  }

  String _placeLine(Line line) {
    final ls = lines(_form!);
    final empty = ls.where((l) => '${l['productId'] ?? ''}'.isEmpty).firstOrNull;
    if (empty != null) {
      _replaceLine('${empty['key']}', line);
    } else {
      _set({..._form!, 'lines': [...ls, line]});
    }
    _search.clear();
    setState(() {
      _q = '';
      _round++; // the boxes show the placed line
    });
    final key = '${empty?['key'] ?? line['key']}';
    setState(() {
      _activeLine = key;
      _open.add(key); // its batch and expiry are still to be typed
    });
    return key;
  }

  List<Rec> _bought() => newestFirst(ref.read(tableProvider('purchases')).value ?? const []);

  void _pick(Product p, PharmacyData d) => _placeLine(lineFor(p, d.settings, extra: habitPack(p, _bought(), '${_form!['supplierId'] ?? ''}')));
  void _addNew(String name, {String barcode = ''}) => _focusLine(_placeLine({...blankLine(), 'productId': newMedicine, 'name': name.trim(), if (barcode.isNotEmpty) 'barcode': barcode}));

  /// A GS1 pack code (workplan step 21): the medicine with that product number gets a line with the batch and expiry
  /// filled; an unknown product number starts a new medicine with them filled. Returns what to tell the user.
  Scanned _receivePack(Gs1 g, PharmacyData d) {
    final p = d.byGtin(g.gtin);
    final extra = {if (g.batch.isNotEmpty) 'batch': g.batch, if (g.expiry.isNotEmpty) 'expiry': g.expiry};
    if (p != null) {
      _placeLine(lineFor(p, d.settings, extra: extra));
      final no = [if (g.batch.isNotEmpty) 'batch ${g.batch}', if (g.expiry.isNotEmpty) 'expiry ${formatDate(g.expiry, dateOrder)}'].join(', ');
      return Scanned('${p.name} added${no.isEmpty ? '' : ' ($no)'}');
    }
    _focusLine(_placeLine({...blankLine(), 'productId': newMedicine, 'name': '', 'barcode': g.gtin, ...extra}));
    return const Scanned('New product number: type the medicine name', close: true);
  }

  /// A code from the camera or a scanner: the medicine's line, or a new medicine with that barcode to be named.
  Scanned _scanCode(String code) {
    final d = ref.read(pharmacyProvider).requireValue;
    final g = parseGs1(code);
    if (g != null) return _receivePack(g, d);
    final p = d.byBarcode[code];
    if (p != null) {
      _pick(p, d);
      return Scanned('${p.name} added');
    }
    _addNew('', barcode: code);
    return const Scanned('New barcode: type the medicine name', close: true);
  }

  /// Saves the delivery and forgets this device's own copy of it in the same step (Edit.device). A power cut, or leaving
  /// the page meanwhile, can't bring a received delivery back as an unfinished one, to be received twice.
  Future<T> _finish<T>(Future<T> Function(void Function(Edit d) also) save) async {
    final key = _draftKey, copy = ref.read(deviceValueProvider(key).notifier);
    _keep?.cancel(); // the copy from before must not be written after it
    try {
      final r = await save((x) => x.device(key, null));
      await copy.set(null); // and the one in memory, also when this page is closed by now
      return r;
    } catch (_) {
      if (mounted) _set(_form!); // nothing was saved: the lines are kept as usual
      rethrow;
    }
  }

  void _discard(PharmacyData d) {
    _keep?.cancel();
    setState(() {
      _form = blankForm(d.settings);
      _scanned = null;
      _checked = false;
      _restored = false;
      _headOpen = null;
      _dcheck = null;
      _open.clear();
      _round++;
    });
    ref.read(deviceValueProvider(_draftKey).notifier).set(null).ignore();
  }

  /// One delivery per press: a second press while the first is asked about or saved is ignored, so stock is never
  /// received twice.
  bool _receiving = false;
  Future<void> _receive(PharmacyData d) async {
    if (_receiving) return;
    _receiving = true;
    try {
      await _receiveOnce(d);
    } finally {
      _receiving = false;
    }
  }

  Future<void> _receiveOnce(PharmacyData d) async {
    final f = _form!;
    if (DateCell.refuses(context, '; nothing was received')) return;
    final problem = checkForm(f, scanned: _scanned != null, checked: _checked);
    if (problem != null) return say(context, problem, error: true);
    // G2: what is missing or extra after a check by scan is said before anything is received
    if (_dcheck != null) {
      final probs = checkProblems(_dcheck!, lines(f), (l) => d.byId['${l['productId']}']?.name ?? '${l['name'] ?? 'A medicine'}');
      if (probs.isNotEmpty &&
          !await confirmAction(context, 'Not everything matches the scan', 'Receive the quantities on the lines as they are? You can still change them first.', 'Receive stock', effects: probs)) {
        return;
      }
      if (!mounted) return;
    }
    // the review before receiving (domain/delivery_checks.dart, the owner's request 2026-11-22): what is about to go in,
    // and anything worth a second look (the date, the same invoice again, the invoice total, costs, quantities, expiry)
    final fmt = ref.read(deviceValueProvider('dateFormat')).value ?? 'dmy';
    final purchases = ref.read(tableProvider('purchases')).value ?? const <Map<String, Object?>>[];
    final supplierId = '${f['supplierId'] ?? ''}';
    // what would refuse it is said first, so the review is only for a delivery that can be received
    final List<DeliveryLine> use;
    try {
      use = checkDelivery(deliveryLines(f), d.byId, settings: d.settings).use;
    } on DeliveryProblem catch (e) {
      // on a phone the box it asks for may be folded away
      setState(() => _open.addAll([for (final l in lines(f)) '${l['key']}']));
      return say(context, e.message, error: true);
    }
    final review = deliveryReview(
      lines: [
        for (final l in use)
          ReviewLine(productId: l.isNew ? null : l.productId, name: l.isNew ? l.newName.trim().replaceAll(RegExp(r'\s+'), ' ') : (d.byId[l.productId]?.name ?? ''),
              qty: l.units, cost: l.baseCost, price: l.price, expiry: l.expiry),
      ],
      known: {for (final p in d.products) p.id: (cost: p.cost, price: p.price)},
      purchases: purchases,
      supplierId: supplierId,
      supplierName: d.suppliers.where((x) => x.id == supplierId).firstOrNull?.name ?? '',
      invoice: '${f['invoice'] ?? ''}',
      date: '${f['date'] ?? ''}'.isEmpty ? today() : '${f['date']}',
      today: today(),
      total: formTotal(f, d.settings.decimalPlaces),
      invoiceTotal: f['invoiceTotal'],
      dateRead: f['dateRead'] == true,
      money: d.settings.money,
      showDate: (x) => showDate(x, fmt),
    );
    final n = review.warnings.length;
    if (!await confirmAction(context, n > 0 ? 'Check before receiving: $n thing${n == 1 ? '' : 's'} to look at' : 'Receive this delivery?', review.summary.join('\n'),
        n > 0 ? 'Receive anyway' : 'Yes, receive', effects: review.warnings, no: 'Go back and fix')) {
      return;
    }
    if (!mounted) return;
    setState(() => _busy = true);
    try {
      final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
      final rec = await _finish((also) => receiveForm(ref.read(recordStoreProvider), f, data: d, user: user, scanned: _scanned != null, also: also));
      if (!mounted) return;
      _discard(d);
      setState(() => _saved = rec);
      // what was received is said at the top; the search is ready there for the next delivery (a phone's keyboard would hide it)
      if (_page.hasClients) _page.jumpTo(0);
      MediaQuery.sizeOf(context).width >= 600 ? _searchNode.requestFocus() : FocusScope.of(context).unfocus();
    } on DeliveryProblem catch (e) {
      if (mounted) say(context, e.message, error: true);
    } catch (e) {
      if (mounted) say(context, 'The delivery was NOT received: $e Nothing was added to stock; the lines are still here to try again.', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveDraft(PharmacyData d) async {
    final session = await ref.read(sessionControllerProvider.future);
    try {
      final scan = _scanned == null
          ? null
          : ({...?_scanned, 'pages': _scanned!['pagePaths'] ?? const [], 'unclear': toCheck(lines(_form!))}
            ..remove('pagePaths')
            ..remove('pageImages'));
      await _finish((also) => saveDeliveryDraft(ref.read(recordStoreProvider), _form!, also: also, data: d, userId: session?.userId ?? '', userName: session?.userName ?? '', scan: scan));
      if (!mounted) return;
      say(context, 'Delivery saved as a draft${scan != null && (scan['pages']! as List).isEmpty ? ' (the invoice photos stay on this device only)' : ''}. Find it in Purchase History → Drafts.');
      _discard(d);
    } on DeliveryProblem catch (e) {
      if (mounted) say(context, e.message, error: true);
    }
  }

  Future<void> _newSupplier(PharmacyData d) async {
    final v = await editRecord(context, title: 'New supplier', save: 'Add supplier', fields: const [
      FormFieldSpec('name', 'Supplier name', required: true, hint: 'e.g. Aim Pharmaceuticals Ltd'),
      FormFieldSpec('phone', 'Phone'),
      FormFieldSpec('contact', 'Contact person'),
      FormFieldSpec('email', 'Email'),
    ]);
    if (v == null) return;
    try {
      final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
      final r = await addSupplier(ref.read(recordStoreProvider), d.suppliers, name: '${v['name']}', phone: '${v['phone'] ?? ''}', contact: '${v['contact'] ?? ''}',
          email: '${v['email'] ?? ''}', user: user, branchId: d.branch);
      _set({..._form!, 'supplierId': r.id});
      if (mounted) say(context, r.existed ? '${v['name']} is already in your suppliers: chosen' : 'Supplier ${v['name']} added');
    } on DeliveryProblem catch (e) {
      if (mounted) say(context, e.message, error: true);
    }
  }

  Future<void> _rename(Product p, PharmacyData d) async {
    final v = await editRecord(context, title: 'Rename medicine', save: 'Save name', initial: {'name': p.name}, fields: const [
      FormFieldSpec('name', 'Medicine name', required: true, hint: 'The new name is used everywhere; stock, prices and history stay as they are'),
    ]);
    if (v == null) return;
    try {
      final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
      await renameMedicine(ref.read(recordStoreProvider), p, '${v['name']}', d.products, user: user, branchId: d.branch);
      if (mounted) say(context, 'Renamed to ${v['name']}');
    } on DeliveryProblem catch (e) {
      if (mounted) say(context, e.message, error: true);
    }
  }

  Future<void> _choose(Line l, PharmacyData d) async {
    final picked = await showAppDialog<Object>(context: context, builder: (_) => _MedicinePicker(data: d, hint: (l['read'] as Map?)?['name'] as String?));
    if (picked == null) return;
    if (picked is Product) return _chooseProduct(l, picked, d);
    _replaceLine('${l['key']}', {...l, 'productId': newMedicine, 'name': '$picked', 'auto': true});
    _open.add('${l['key']}');
    setState(() => _round++);
  }

  void _chooseProduct(Line l, Product p, PharmacyData d) {
    // a scanned line's batch / expiry not read well: the chosen medicine's last delivery's, to check (invoice_scan.dart withLast)
    final next = lineFor(p, d.settings, extra: withLast({'qty': l['qty'], 'batch': l['batch'], 'expiry': l['expiry'], if (l['read'] != null) 'read': l['read']}, p.id, d));
    // and it keeps the cost read off the invoice
    final read = l['read'] != null && ('${l['cost'] ?? ''}'.isNotEmpty || '${l['total'] ?? ''}'.isNotEmpty);
    _replaceLine('${l['key']}', read ? editLine(next, l['by'] == 'total' ? {'total': l['total']} : {'cost': l['cost']}) : next);
    _open.add('${l['key']}');
    setState(() => _round++);
  }

  // ---- the delivery being typed ----
  final _open = <String>{}; // on a phone: the lines whose batch, expiry and price are shown
  bool? _headOpen; // the invoice details folded to one line once a supplier is chosen (null: automatic)
  int _hi = 0; // the match highlighted under the search (up, down, Enter)
  final _nodes = <String, FocusNode>{}; // each line's medicine box
  final _searchNode = FocusNode();
  final _page = ScrollController();
  FocusNode _node(String key) => _nodes[key] ??= FocusNode(debugLabel: 'line $key');

  /// The medicine box of a line, once it is drawn (a new line: its name)
  void _focusLine(String key) => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        if (_activeLine == key) return _node(key).requestFocus();
        setState(() => _activeLine = key); // made now, if it was far down a long delivery
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _node(key).requestFocus();
        });
      });

  /// Enter in a line goes on to the next line, and on the last one adds a new line: it never receives the delivery
  void _nextLine(String key) {
    final ls = lines(_form!), at = ls.indexWhere((l) => '${l['key']}' == key);
    if (at >= 0 && at < ls.length - 1) return _focusLine('${ls[at + 1]['key']}');
    _addLine();
  }

  void _addLine() {
    final l = blankLine();
    _set({..._form!, 'lines': [...lines(_form!), l]});
    _focusLine('${l['key']}');
  }

  void _scanDone(Map<String, Object?> result, PharmacyData d, {List<String> paths = const [], List<String> images = const []}) {
    final applied = applyScan(result, _form!, d, user: ref.read(sessionControllerProvider).value?.userName ?? '', purchases: _bought());
    setState(() {
      _form = applied.form;
      _scanned = {...applied.summary, 'pagePaths': paths, 'pageImages': images};
      _checked = false;
      _round++;
    });
    _set(applied.form);
  }

  Future<void> _scanInvoices(PharmacyData d) async {
    final r = await scanInvoices(context, ref);
    if (r == null || !mounted) return;
    if (r.drafts) return context.go('/purchases?tab=drafts');
    _scanDone(r.result!, d, paths: r.pagePaths, images: r.pageImages);
  }

  /// One invoice read by the camera (screens/ai_vision_scanner_screen.dart): the checked lines go on the form like a
  /// scanned invoice, in single units (boxes × units a box, the cost a unit), to be confirmed before receiving.
  Future<void> _scanOne(PharmacyData d) async {
    final r = await openVisionScanner(context, 'invoice');
    if (r is! List<VisionInvoiceLine> || r.isEmpty || !mounted) return;
    final items = [
      for (final l in r)
        {
          'name': d.byId[l.productId]?.name ?? l.name, 'batch': l.batch, 'expiry': l.expiry, 'qty': l.units, 'unitCost': l.unitCost, 'lineTotal': l.units * l.unitCost,
          'unclear': l.productId == null, 'confidence': ?l.confidence,
        },
    ];
    _scanDone({'supplier': '', 'invoiceNo': '', 'date': '', 'total': 0, 'linesTotal': items.fold<double>(0, (a, x) => a + (x['lineTotal'] as num)), 'totalMatches': true, 'readings': 1, 'items': items}, d);
  }

  /// A typed box, as wide as the room it is given. [on] null: shown, not typed. [next]: the next box to fill, outlined.
  Widget _box(String key, String label, Object? value, ValueChanged<String>? on, {bool number = true, String? hint, bool next = false, FocusNode? node, VoidCallback? enter}) {
    final edge = Theme.of(context).colorScheme.primary;
    return TextFormField(
      key: Key('$key-$_round'),
      focusNode: node,
      initialValue: '${value ?? ''}',
      readOnly: on == null,
      decoration: InputDecoration(labelText: label, hintText: hint, isDense: true, filled: on == null,
          enabledBorder: next ? OutlineInputBorder(borderRadius: BorderRadius.circular(tokensOf(context).controlRadius.clamp(0, 12).toDouble()), borderSide: BorderSide(color: edge, width: 2)) : null),
      keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
      onChanged: on,
      onFieldSubmitted: enter == null ? null : (_) => enter(),
    );
  }

  /// What the invoice said for a line, what to check on it, and the medicines it could be
  Widget _readNote(Line l, PharmacyData d) {
    final r = l['read'] as Map, th = Theme.of(context), key = '${l['key']}', chosen = '${l['productId'] ?? ''}'.isNotEmpty;
    final doubt = !chosen || r['unclear'] == true, check = checkTextOf(r), sure = confidenceOf(r['confidence']);
    final could = [
      if (l['productId'] != newMedicine && doubt)
        for (final x in ((r['suggest'] as List?) ?? const []).whereType<Map>())
          if (x['id'] != l['productId'] && d.byId[x['id']] != null) (p: d.byId[x['id']]!, why: '${x['why'] ?? ''}'),
    ];
    final page = r['page'] is num && (r['page'] as num) > 1 ? ' p.${r['page']}' : '';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('Invoice$page: ${r['name']}${check.isEmpty ? '' : ' · check $check'}${'${r['note'] ?? ''}'.isEmpty ? '' : ' · ${r['note']}'}${r['ok'] == true ? ' · checked' : ''}',
          style: th.textTheme.bodySmall?.copyWith(color: needsCheck(l) ? context.tones.warn : null)),
      if (sure != null)
        Text(sure.$2, key: const Key('confidence'), style: th.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w700, color: switch (sure.$1) { 'ok' => context.tones.ok, 'warn' => context.tones.warn, _ => context.tones.danger })),
      if (could.isNotEmpty)
        Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
          Text(chosen ? 'Or is it:' : 'Is it:', style: th.textTheme.bodySmall),
          for (final x in could) ActionChip(key: Key('could-${x.p.id}'), tooltip: x.why.isEmpty ? null : x.why, label: Text(x.p.name), onPressed: () => _chooseProduct(l, x.p, d)),
        ]),
      if (needsCheck(l) && chosen)
        OutlinedButton(key: ValueKey('checked-$key'), onPressed: () => _replaceLine(key, {...l, 'read': {...r.cast<String, Object?>(), 'ok': true}}), child: const Text('✓ Checked')),
    ]);
  }

  /// One cell of a line: the same boxes in the table and on a phone's card.
  Widget _cell(String c, Line l, int index, PharmacyData d, {required Set<String> can, required String dateFmt, required Map<String, List<SupplierPrice>> prices, required String? next}) {
    final th = Theme.of(context), quiet = th.textTheme.bodySmall, s = d.settings, f = _form!, key = '${l['key']}', p = d.byId['${l['productId']}'];
    final isNew = l['productId'] == newMedicine, cost = baseCost(l), price = num0(l['price']), suggested = markupFor(l, f['markup'], s);
    final packs = p == null ? const <Pack>[] : packsOf(p), size = num0(l['recvSize'] ?? 1);
    final unit = p != null && p.unit.isNotEmpty ? p.unit : unitForForm('${l['form'] ?? ''}');
    void enter() => _nextLine(key);
    Widget link(String text, VoidCallback on, {Key? k}) => InkWell(key: k, onTap: on, child: Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Text(text, style: quiet?.copyWith(color: th.colorScheme.tertiary, fontWeight: FontWeight.w700))));
    return switch (c) {
      'medicine' => Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          if (isNew) ...[
            Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
              const Chip(label: Text('New'), visualDensity: VisualDensity.compact),
              TextButton(onPressed: () => _replaceLine(key, {...l, 'productId': ''}), child: const Text('choose existing')),
            ]),
            _box('name-$key', 'New medicine name', l['name'], (v) => _replaceLine(key, {...l, 'name': v}), number: false, hint: 'e.g. Action Tabs 4s', node: _node(key), enter: enter),
            DropdownButton<String>(
              value: medicineForms.contains(l['form']) ? '${l['form']}' : 'Others',
              isDense: true,
              isExpanded: true,
              items: [for (final x in medicineForms) DropdownMenuItem(value: x, child: Text(x))],
              onChanged: (v) => _replaceLine(key, {...l, 'form': v}),
            ),
          ] else
            Row(children: [
              Expanded(
                child: OutlinedButton(
                  key: Key('pick-$index'),
                  focusNode: _node(key),
                  style: OutlinedButton.styleFrom(alignment: Alignment.centerLeft, padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10)),
                  onPressed: () => _choose(l, d),
                  child: Text(p?.name ?? ((l['read'] as Map?)?['name'] != null ? 'Search: ${(l['read'] as Map)['name']}' : 'Search medicine…'), maxLines: 2, overflow: TextOverflow.ellipsis),
                ),
              ),
              if (p != null && can.contains('medicines.manage')) IconButton(tooltip: 'Rename medicine', icon: const Icon(Icons.edit_outlined, size: 18), onPressed: () => _rename(p, d)),
            ]),
          if (l['read'] != null) _readNote(l, d),
        ]),
      'qty' => Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          _box('qty-$key', 'Qty', l['qty'], (v) => _setLine(key, {'qty': v}), next: next == 'qty', enter: enter),
          // received by the box (or any pack), sold by the unit; a pack size the medicine doesn't have is added to it
          if ('${l['productId'] ?? ''}'.isNotEmpty) ...() {
            final known = packs.any((k) => k.name == l['recvPack'] && k.size == size);
            final choice = l['newPack'] == true || (size > 1 && !known) ? newPackChoice : size > 1 ? '${l['recvPack']}' : '';
            return [
              Semantics(
                label: 'Received as',
                child: DropdownButton<String>(
                  key: Key('received-as-$key'),
                  value: choice,
                  isDense: true,
                  isExpanded: true,
                  iconSize: 18,
                  style: th.textTheme.bodySmall?.copyWith(color: th.colorScheme.onSurface, fontWeight: FontWeight.w600),
                  items: [
                    DropdownMenuItem(value: '', child: Text('${unit}s', overflow: TextOverflow.ellipsis)),
                    for (final k in packs) DropdownMenuItem(value: k.name, child: Text('${manyOf(k.name)} of ${formatQty(k.size)}', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: newPackChoice, child: Text(packs.isEmpty ? 'Boxes / packs of…' : 'Other pack size…', overflow: TextOverflow.ellipsis)),
                  ],
                  onChanged: (v) {
                    if (v == newPackChoice) {
                      _replaceLine(key, {...l, 'newPack': true, 'recvPack': '${l['recvPack'] ?? ''}'.isEmpty ? 'Box' : l['recvPack'], 'recvSize': size > 1 ? l['recvSize'] : ''});
                    } else {
                      final k = packs.where((x) => x.name == v).firstOrNull;
                      final sz = k?.size ?? 1;
                      _setLine(key, {'newPack': false, 'recvPack': k?.name ?? '', 'recvSize': sz, if (baseCost(l) > 0) 'cost': numOrBlank(baseCost(l) * sz)});
                    }
                    setState(() => _round++);
                  },
                ),
              ),
              if (choice == newPackChoice)
                Row(children: [
                  Expanded(child: _box('pack-name-$key', 'Pack', l['recvPack'], (v) => _replaceLine(key, {...l, 'recvPack': v}), number: false, hint: 'Box')),
                  const SizedBox(width: 4),
                  Expanded(child: _box('pack-size-$key', '${unit}s', l['recvSize'] == '' ? '' : l['recvSize'], (v) => _setLine(key, {'recvSize': v}), hint: '100')),
                ]),
            ];
          }(),
          if (size > 1) Text('= ${formatQty(num0(l['qty']) * size)} ${unit.toLowerCase()}s', style: quiet),
        ]),
      'cost' => Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          // not typed: line total ÷ quantity (the owner's choice, 2026-11-13)
          _box('cost-$key-${numOrBlank(unitCost(l))}', 'Unit cost', numOrBlank(unitCost(l)), null),
          Text(size > 1 ? 'per ${'${l['recvPack'] ?? 'pack'}'.toLowerCase()} · total ÷ qty' : 'total ÷ qty', style: quiet),
          if (p != null && costUp(cost, p.cost) > 0)
            Tooltip(message: 'Last time ${s.money(p.cost)} a unit', child: Text('↑ ${costUp(cost, p.cost)}% since last time', key: Key('cost-up-$key'), style: quiet?.copyWith(color: context.tones.warn, fontWeight: FontWeight.w700))),
          if ((prices['${l['productId']}'] ?? const <SupplierPrice>[]).where((o) => o.supplierId != f['supplierId']).firstOrNull case final best? when cost > 0 && best.cost < cost)
            Text('${best.supplierName}: ${s.money(best.cost)}', style: quiet?.copyWith(color: context.tones.warn)),
        ]),
      'total' => _box('total-$key-${_totalRev[key] ?? 0}', 'Line total', l['total'], (v) => _setLine(key, {'total': v}), hint: 'Total amount', next: next == 'total', enter: enter),
      'price' => Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          // typed only: never set from the cost, the total, the quantity, the pack or the markup (the owner's choice, 2026-11-13)
          // the hint: an emptied box keeps today's price; a medicine with no price shows cost + markup
          _box('price-$key', 'New retail price', l['price'], (v) => _setLine(key, {'price': v}), hint: p != null && p.price > 0 ? 'keeps ${formatQty(p.price)}' : suggested > 0 ? formatQty(suggested) : 'retail price', enter: enter),
          Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            if (p != null && p.price > 0 && '${l['price']}' != formatQty(p.price) && price != p.price)
              link('↺ undo', () {
                _setLine(key, {'price': ''});
                setState(() => _round++);
              }),
            // cost + markup is offered, applied only when tapped
            if (suggested > 0 && suggested != price)
              link('Use ${s.money(suggested)}', () {
                _setLine(key, {'price': formatQty(suggested)});
                setState(() => _round++);
              }, k: Key('use-price-$key')),
            if (cost > 0 && price > 0)
              Text(jsRound((price - cost) / cost * 100) < 0 ? 'below the cost' : 'margin ${jsText(jsRound((price - cost) / cost * 100))}%', style: quiet?.copyWith(color: price < cost ? th.colorScheme.error : null)),
            if (p != null && price != p.price && p.price > 0) Text('was ${s.money(p.price)}', style: quiet),
          ]),
        ]),
      'batch' => _box('batch-$key', 'Batch', l['batch'], (v) => _replaceLine(key, {...l, 'batch': v}), number: false, next: next == 'batch', enter: enter),
      'expiry' => DecoratedBox(
          position: DecorationPosition.foreground,
          decoration: BoxDecoration(border: next == 'expiry' ? Border.all(color: th.colorScheme.primary, width: 2) : null, borderRadius: BorderRadius.circular(6)),
          child: DateCell(key: Key('expiry-$key-$_round'), label: 'Expiry', value: '${l['expiry'] ?? ''}', format: dateFmt, monthYear: true, tight: true, width: double.infinity,
              onChanged: (v) => _replaceLine(key, {...l, 'expiry': v})),
        ),
      _ => const SizedBox(),
    };
  }

  static const _least = {'medicine': 190.0, 'qty': 104.0, 'cost': 112.0, 'total': 108.0, 'price': 134.0, 'batch': 96.0, 'expiry': 150.0};
  static const _share = {'medicine': 5, 'qty': 1, 'cost': 1, 'total': 2, 'price': 2, 'batch': 2, 'expiry': 1};

  /// The delivery's lines: a table laid out like the invoice when all its columns fit, a card a line when they don't.
  Widget _lines(List<String> cols, PharmacyData d, {required Set<String> can, required String dateFmt, required Map<String, List<SupplierPrice>> prices}) {
    final th = Theme.of(context), tones = context.tones, surface = th.colorScheme.surface, ls = lines(_form!), text = MediaQuery.textScalerOf(context).scale(14) / 14;
    const ends = 40.0, close = 44.0;
    final least = {for (final e in _least.entries) e.key: e.value * text};
    final needed = ends + close + least.values.fold<double>(0, (a, b) => a + b);
    final active = ls.any((l) => '${l['key']}' == _activeLine) ? _activeLine : null;
    // the next box to fill, on the line being worked on
    String? nextOf(Line l, int i) => '${l['productId'] ?? ''}'.isEmpty || (active == null ? i != ls.length - 1 : '${l['key']}' != active)
        ? null
        : ['qty', 'total', 'batch', 'expiry'].where((f) => f == 'total' ? '${l['total'] ?? ''}'.isEmpty && '${l['cost'] ?? ''}'.isEmpty : '${l[f] ?? ''}'.trim().isEmpty).firstOrNull;
    void remove(Line l) {
      _nodes.remove('${l['key']}')?.dispose();
      _set({..._form!, 'lines': ls.length > 1 ? ls.where((x) => x['key'] != l['key']).toList() : [blankLine()]});
      setState(() => _round++);
    }

    return LayoutBuilder(builder: (context, box) {
      final wide = box.maxWidth >= needed, phone = box.maxWidth < 560 * text;
      final spare = wide ? (box.maxWidth - needed - 6) / _share.values.fold<int>(0, (a, b) => a + b) : 0.0;
      double widthOf(String c) => least[c]! + spare * _share[c]!;
      Future<void> moveCol(String c, int to) =>
          ref.read(deviceValueProvider('stock-cols').notifier).set(jsonEncode(([...cols]..remove(c))..insert(to.clamp(0, cols.length - 1), c)));
      Widget badge(Line l, int i) => Column(mainAxisSize: MainAxisSize.min, children: [
            CircleAvatar(radius: 12, backgroundColor: Color.lerp(lineColorOf(context, l['hue'], i), Colors.black, .15), child: Text('${i + 1}', textScaler: TextScaler.noScaling, style: th.textTheme.labelSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800))),
            // G2: packs scanned of this line's quantity, ticked when all are in
            if (_dcheck != null && '${l['productId'] ?? ''}'.isNotEmpty)
              () {
                final got = _dcheck!.counts['${l['productId']}'] ?? 0, want = num0(l['qty']);
                return Text('${got >= want ? '✓' : ''}$got/${jsText(want)}', key: Key('dcheck-${l['key']}'), style: th.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w700, color: got >= want ? tones.ok : null));
              }(),
          ]);
      // each line its own colour: a stripe, a numbered badge and a light tint
      // a long delivery makes only the lines near the screen (and the one being worked on, with its neighbours)
      final at = ls.indexWhere((l) => '${l['key']}' == active);
      Widget framed(Line l, int i, double height, Widget Function() child) => Focus(
            key: ValueKey('line-${l['key']}'),
            canRequestFocus: false,
            skipTraversal: true,
            onFocusChange: (on) {
              if (on && _activeLine != '${l['key']}') setState(() => _activeLine = '${l['key']}');
            },
            child: Container(
              decoration: BoxDecoration(
                color: needsCheck(l) ? tones.warnSoft : tint(lineColorOf(context, l['hue'], i), surface, tones.rowTint + 2.0),
                border: Border(left: BorderSide(color: lineColorOf(context, l['hue'], i), width: 5), bottom: BorderSide(color: th.colorScheme.outlineVariant)),
              ),
              child: NearScreen(estimate: height, keep: ls.length <= 30 || i >= ls.length - 2 || (at >= 0 && (i - at).abs() <= 1), builder: (_) => child()),
            ),
          );
      Widget cell(String c, Line l, int i) => _cell(c, l, i, d, can: can, dateFmt: dateFmt, prices: prices, next: nextOf(l, i));

      if (wide) {
        return Column(key: const Key('stock-table'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            const SizedBox(width: ends),
            for (final (i, c) in cols.indexed)
              Container(
                width: widthOf(c),
                decoration: BoxDecoration(color: tint(columnColorOf(context, c), surface, tones.headTint.toDouble()),
                    border: Border(top: BorderSide(color: columnColorOf(context, c), width: 3), right: BorderSide(color: th.colorScheme.outlineVariant))),
                child: PopupMenuButton<int>(
                  tooltip: 'Move ${stockColumns[c]}',
                  onSelected: (to) => moveCol(c, to),
                  itemBuilder: (_) => [
                    PopupMenuItem(value: i - 1, enabled: i > 0, child: const Text('Move left')),
                    PopupMenuItem(value: i + 1, enabled: i < cols.length - 1, child: const Text('Move right')),
                  ],
                  child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 48), child: Align(alignment: Alignment.centerLeft, widthFactor: 1, child: Padding(padding: const EdgeInsets.symmetric(horizontal: 6),
                      child: Text(stockColumns[c]!, maxLines: 2, overflow: TextOverflow.ellipsis, style: th.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w700))))),
                ),
              ),
          ]),
          for (final (i, l) in ls.indexed)
            framed(l, i, 76 * text, () => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: ends - 5, child: Padding(padding: const EdgeInsets.only(top: 14), child: badge(l, i))),
              for (final c in cols) SizedBox(width: widthOf(c), child: Padding(padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8), child: cell(c, l, i))),
              SizedBox(width: close, child: IconButton(tooltip: 'Remove line', icon: const Icon(Icons.close), onPressed: () => remove(l))),
            ])),
        ]);
      }
      Widget pair(Widget a, Widget b) => Padding(padding: const EdgeInsets.only(top: 10), 
          // with large text the two don't fit beside each other
          child: box.maxWidth < 260 * text
              ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [a, const SizedBox(height: 10), b])
              : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: a), const SizedBox(width: 10), Expanded(child: b)]));
      return Column(key: const Key('stock-cards'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (final (i, l) in ls.indexed)
          framed(l, i, (phone ? 180 : 300) * text, () => Padding(
            padding: const EdgeInsets.fromLTRB(8, 8, 8, 10),
            child: () {
              final key = '${l['key']}', chosen = '${l['productId'] ?? ''}'.isNotEmpty, open = !phone || _open.contains(key);
              return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Padding(padding: const EdgeInsets.only(top: 10, right: 8), child: badge(l, i)),
                  Expanded(child: cell('medicine', l, i)),
                  IconButton(tooltip: 'Remove line', icon: const Icon(Icons.close), onPressed: () => remove(l)),
                ]),
                if (chosen || l['read'] != null) ...[
                  pair(cell('qty', l, i), cell('total', l, i)),
                  if (open) ...[pair(cell('batch', l, i), cell('expiry', l, i)), pair(cell('cost', l, i), cell('price', l, i))],
                  if (phone)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton(key: Key('more-$key'), onPressed: () => setState(() => open ? _open.remove(key) : _open.add(key)),
                          child: Text(open ? 'Fewer details' : ['Batch, expiry, price…', if ('${l['batch'] ?? ''}'.isNotEmpty) '${l['batch']}', if ('${l['expiry'] ?? ''}'.isNotEmpty) formatDate('${l['expiry']}', dateFmt)].join('  '))),
                    ),
                ],
              ]);
            }(),
          )),
      ]);
    });
  }

  /// The supplier and the invoice's own details; folded to one line once a supplier is chosen.
  Widget _head(PharmacyData d, {required Set<String> can, required String dateFmt, required double total}) {
    final f = _form!, s = d.settings, th = Theme.of(context), quiet = th.textTheme.bodySmall, warn = quiet?.copyWith(color: context.tones.warn);
    final supplier = d.suppliers.where((x) => x.id == f['supplierId']).firstOrNull;
    final printed = num0(f['invoiceTotal']), off = printed > 0 && (printed - total).abs() >= 1;
    final diff = !off ? null : Text('The lines add up to ${s.money(total)}: ${s.money((printed - total).abs())} ${printed > total ? 'short of' : 'over'} the invoice', key: const Key('invoice-total-diff'), style: warn);
    final dated = '${f['date'] ?? ''}'.isEmpty || f['date'] == today()
        ? null
        : Wrap(key: const Key('date-note'), crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(f['dateRead'] == true ? 'Read from the invoice: check it' : 'Not today', style: f['dateRead'] == true ? warn : quiet),
            TextButton(
              key: const Key('use-today'),
              onPressed: () {
                _set({...f, 'date': today(), 'dateRead': false});
                setState(() => _round++);
              },
              child: const Text('Use today'),
            ),
          ]);
    if (!(_headOpen ?? supplier == null)) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Material(
          color: tint(lineColorOf(context, 0, 0), th.colorScheme.surface, 7),
          borderRadius: BorderRadius.circular(tokensOf(context).radius.clamp(0, 12).toDouble()),
          child: InkWell(
            key: const Key('invoice-summary'),
            onTap: () => setState(() => _headOpen = true),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Row(children: [
                Expanded(
                  child: Wrap(spacing: 14, runSpacing: 2, children: [
                    Text(supplier?.name ?? 'No supplier', style: const TextStyle(fontWeight: FontWeight.w800)),
                    Text('${f['invoice'] ?? ''}'.isEmpty ? 'no invoice number' : 'Invoice ${f['invoice']}'),
                    Text(formatDate('${f['date'] ?? today()}', dateFmt)),
                    Text('markup ${'${f['markup'] ?? ''}'.isEmpty ? 0 : f['markup']}%'),
                  ]),
                ),
                const SizedBox(width: 8),
                Text('Change', style: TextStyle(color: th.colorScheme.tertiary, fontWeight: FontWeight.w700)),
              ]),
            ),
          ),
        ),
        ?diff,
        ?dated,
      ]);
    }
    final from = _Panel(
      color: lineColorOf(context, 0, 0),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        DropdownButtonFormField<String>(
          key: Key('supplier-$_round-${f['supplierId']}'),
          initialValue: supplier?.id,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Supplier'),
          items: [
            for (final x in [...d.suppliers]..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()))) DropdownMenuItem(value: x.id, child: Text(x.name, overflow: TextOverflow.ellipsis)),
            if (can.contains('suppliers') || can.contains('stock.receive')) const DropdownMenuItem(value: '__new_supplier__', child: Text('➕ New supplier…')),
          ],
          onChanged: (v) {
            if (v == '__new_supplier__') {
              _newSupplier(d);
              return;
            }
            // the markup used with this supplier last time is offered again
            final m = lastFrom(_bought(), v ?? '')?.markup;
            _set({...f, 'supplierId': v ?? '', if (m != null && m != '') 'markup': jsText(num0(m))});
            setState(() => _round++);
          },
        ),
        if (supplier != null) Text([supplier.contact, supplier.phone, supplier.email, supplier.address].where((x) => x.isNotEmpty).join(' · '), style: quiet),
        const SizedBox(height: 8),
        Text('Delivered to', style: th.textTheme.labelSmall),
        Text(s.name, style: const TextStyle(fontWeight: FontWeight.w700)),
        Text([s.address, s.phone].where((x) => x.isNotEmpty).join(' · '), style: quiet),
      ]),
    );
    final about = _Panel(
      color: lineColorOf(context, 1, 0),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Purchase invoice', style: th.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
        Text('Goods received', style: quiet),
        const SizedBox(height: 8),
        _box('invoice', 'Invoice no.', f['invoice'], (v) => _set({..._form!, 'invoice': v}), number: false, hint: 'as on the invoice'),
        const SizedBox(height: 8),
        _box('invoiceTotal', 'Invoice total', f['invoiceTotal'], (v) => _set({..._form!, 'invoiceTotal': v}), hint: 'as printed on the invoice'),
        ?diff,
        const SizedBox(height: 8),
        Row(children: [
          Expanded(child: DateCell(key: Key('date-$_round-$dateFmt'), label: 'Date', value: '${f['date'] ?? ''}', format: dateFmt, width: double.infinity, onChanged: (v) => _set({..._form!, 'date': v.isEmpty ? today() : v, 'dateRead': false}))),
          const SizedBox(width: 8),
          DropdownButton<String>(
            value: dateFmt,
            items: [for (final (k, l) in dateFormats) DropdownMenuItem(value: k, child: Text(l, style: quiet))],
            onChanged: (v) {
              ref.read(deviceValueProvider('dateFormat').notifier).set(v);
              setState(() => _round++);
            },
          ),
        ]),
        ?dated,
        const SizedBox(height: 8),
        // only the offered cost + markup price follows it; no retail price changes on its own
        _box('markup', 'Retail markup %', f['markup'], (v) => _set({..._form!, 'markup': v})),
        if (supplier != null) Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => setState(() => _headOpen = false), child: const Text('Done: fold these details'))),
      ]),
    );
    return LayoutBuilder(builder: (_, box) => box.maxWidth < 600
        ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [from, const SizedBox(height: 10), about])
        : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: from), const SizedBox(width: 16), Expanded(child: about)]));
  }

  /// A scanner's code read while no box has the cursor: a pack of the order being checked, else a line of the delivery.
  void _onScan(String code) {
    if (_form == null || !ref.read(pharmacyProvider).hasValue) return;
    if (_dcheck == null) return say(context, _scanCode(code).text);
    _checkPack(code);
  }

  void _checkPack(String code) {
    final r = scanInto(_dcheck!, lines(_form!), ref.read(pharmacyProvider).requireValue.products, code);
    setState(() { _dcheck = r.check; _dmsg = r.text; if (r.lineKey != null) _activeLine = r.lineKey; });
  }

  @override
  Widget build(BuildContext context) => ScanCatcher(onScan: _onScan, child: _screen(context));

  Widget _screen(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    if (d == null) return const PageSkeleton();
    if (_form == null) {
      Future.microtask(() => _init(d));
      return const PageSkeleton();
    }
    final f = _form!;
    final s = d.settings;
    final th = Theme.of(context), quiet = th.textTheme.bodySmall;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final cols = columnOrder(((jsonDecode(ref.watch(deviceValueProvider('stock-cols')).value ?? '[]') as List).cast<String>()));
    final dateFmt = ref.watch(deviceValueProvider('dateFormat')).value ?? 'dmy';
    final banks = ref.watch(tableProvider('banks')).value ?? const [];
    final purchases = ref.watch(tableProvider('purchases')).value ?? const [];
    final session = ref.watch(sessionControllerProvider).value;
    final myDrafts = d.drafts.where((x) => x.kind == 'delivery' && x.userId == session?.userId && x.id != f['draftId']).toList();
    final prices = supplierPrices(purchases);
    final total = formTotal(f, s.decimalPlaces);
    final ql = _q.trim().toLowerCase();
    final matches = ql.isEmpty ? <Product>[] : searchProducts(d.products, _q, stockOf: (p) => d.stockOf(p.id)).take(12).toList();
    final exactName = ql.isNotEmpty && d.products.any((p) => p.name.trim().toLowerCase() == ql);
    final canAdd = !exactName && ql.length > 1, last = matches.length - (canAdd ? 0 : 1);
    final paidNow = '${f['paid'] ?? ''}'.trim().isEmpty ? total : num0(f['paid']).clamp(0, double.infinity).toDouble();
    final scanned = _scanned, started = lines(f).any((l) => '${l['productId'] ?? ''}'.isNotEmpty);
    final scanFirst = scanned == null && !started && '${f['poId'] ?? ''}'.isEmpty;
    final pages = <String>[
      for (final x in ((scanned?['pageImages'] as List?) ?? const [])) '$x',
      if (((scanned?['pageImages'] as List?) ?? const []).isEmpty)
        for (final x in ((scanned?['pagePaths'] as List?) ?? const [])) ref.read(cloudApiProvider).fileUrl('$x'),
    ].where((x) => x.isNotEmpty).toList();

    registerPageMenu('/add-stock', () => [
          (label: 'Scan invoices', icon: Icons.document_scanner_outlined, onTap: () => _scanInvoices(d)),
          (label: 'Scan one invoice', icon: Icons.photo_camera_outlined, onTap: () => _scanOne(d)),
          (label: 'New medicine', icon: Icons.add, onTap: () => _addNew('')),
          (label: 'Save as draft', icon: Icons.save_outlined, onTap: () => _saveDraft(d)),
          if ('${f['supplierId'] ?? ''}'.isNotEmpty) (label: 'Change supplier, invoice no., date', icon: Icons.edit_outlined, onTap: () => setState(() => _headOpen = true)),
        ]);
    final marked = tint(th.colorScheme.primary, th.colorScheme.surface, 14); // the match Enter adds
    void choose(int i) {
      if (i < matches.length) {
        _pick(matches[i], d);
      } else if (canAdd) {
        _addNew(_q);
      }
    }

    final scanButtons = [
      FilledButton.icon(onPressed: () => _scanInvoices(d), icon: const Icon(Icons.document_scanner_outlined), label: const Text('Scan invoices')),
      OutlinedButton.icon(key: const Key('ai-scan-invoice'), onPressed: () => _scanOne(d), icon: const Icon(Icons.photo_camera_outlined), label: const Text('Scan one invoice')),
    ];
    final list = ListView(controller: _page, padding: const EdgeInsets.all(12), children: [
      PageHead(title: 'Add Stock', actions: scanFirst ? const [] : scanButtons, inset: true),
      if (_draftAt != null)
        Padding(
          key: const Key('draft-saved'),
          padding: const EdgeInsets.only(bottom: 6),
          child: Row(children: [
            Container(width: 7, height: 7, decoration: BoxDecoration(shape: BoxShape.circle, color: context.tones.ok)),
            const SizedBox(width: 6),
            Text('Draft saved ${_draftAt!.hour.toString().padLeft(2, '0')}:${_draftAt!.minute.toString().padLeft(2, '0')}', style: quiet),
          ]),
        ),
      // 1 (2026-11-20): start with the supplier's invoice; typing the lines is the other way
      if (scanFirst)
        Card(
          key: const Key('scan-first'),
          color: tint(th.colorScheme.primary, th.colorScheme.surface, 10),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Wrap(spacing: 12, runSpacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text("Start with the supplier's invoice", style: th.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
                  Text('Take a photo or choose a PDF: the lines are read and matched to your medicines for you to check. Or search below to type them.', style: quiet),
                ]),
              ),
              ...scanButtons,
            ]),
          ),
        ),
      const PageTip(
        id: 'add-stock',
        title: 'Receiving a delivery',
        text: 'Search or scan each medicine (not in the list? type its name and choose “Add as a new medicine”). Type the line total from the invoice: the unit cost is worked out from it. The retail price changes only when you type a new one (tap “Use” for cost + markup). Scan invoices reads a photo for you.',
      ),
      if (f['draftId'] != null && '${f['draftId']}'.isNotEmpty)
        const _Notice('Continuing a saved draft. Receiving it removes it from Drafts; "Save as draft" keeps your changes in it.'),
      if (myDrafts.isNotEmpty)
        _Notice('You have ${myDrafts.length} saved deliver${myDrafts.length == 1 ? 'y' : 'ies'}${myDrafts.any(isOldDraft) ? ', one waiting over a day' : ''}.', action: ('Open drafts', () => context.go('/purchases?tab=drafts'))),
      if (_restored && scanned == null)
        _Notice('Your unfinished delivery was kept on this device. Carry on, or start again.', action: ('Start again', () => _discard(d)), action2: ('Carry on', () => setState(() => _restored = false))),
      // G2: receiving an order: scan each pack; its line ticks and counts up, anything not on the order is listed
      if (f['poId'] != null && '${f['poId']}'.isNotEmpty)
        Card(
          key: const Key('dcheck'),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                const Icon(Icons.qr_code_scanner, size: 18),
                const SizedBox(width: 6),
                const Expanded(child: Text('Check the delivery by scan', style: TextStyle(fontWeight: FontWeight.w700))),
                _dcheck == null
                    ? OutlinedButton(key: const Key('dcheck-start'), onPressed: () => setState(() { _dcheck = const DeliveryCheck(); _dmsg = 'Scan each pack (or type its barcode and press Enter)'; }), child: const Text('Start checking'))
                    : TextButton(onPressed: () => setState(() { _dcheck = null; _dmsg = ''; }), child: const Text('Stop checking')),
              ]),
              if (_dcheck != null) ...[
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 360),
                  child: TextField(
                    key: const Key('dcheck-input'),
                    controller: _dcode,
                    focusNode: _dnode,
                    autofocus: true,
                    decoration: const InputDecoration(labelText: 'Scan a pack', isDense: true),
                    onSubmitted: (v) {
                      if (v.trim().isEmpty) return;
                      _checkPack(v);
                      _dcode.clear();
                      _dnode.requestFocus(); // ready for the next pack
                    },
                  ),
                ),
                if (_dmsg.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_dmsg, key: const Key('dcheck-msg'))),
                if (leftToScan(_dcheck!, lines(f), (l) => d.byId['${l['productId']}']?.name ?? '${l['name'] ?? ''}') case final left when left.isNotEmpty)
                  Text('Still to scan: $left.', key: const Key('dcheck-left'), style: quiet),
                if (_dcheck!.extra.isNotEmpty)
                  Text('Not on the order: ${_dcheck!.extra.map((x) => x.name.isEmpty ? x.code : x.name).join(', ')}', style: quiet?.copyWith(color: context.tones.warn)),
              ],
            ]),
          ),
        ),
      if (scanned != null) ScanNotice(scanned: scanned, pages: pages, form: f, total: total, settings: s, onDiscard: () => _discard(d), onAddSupplier: () async {
        final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
        try {
          final r = await addSupplier(ref.read(recordStoreProvider), d.suppliers, name: '${scanned['supplier']}', user: user, branchId: d.branch);
          _set({..._form!, 'supplierId': r.id});
          setState(() => _scanned = {...scanned, 'supplierMatched': true});
        } on DeliveryProblem catch (e) {
          if (context.mounted) say(context, e.message, error: true);
        }
      }),
      if (_saved != null)
        _Notice('Received ${(_saved!['items'] as List).length} item(s) worth ${s.money((_saved!['total'] as num?) ?? 0)} from ${_saved!['supplierName']}'
            '${switch ((_saved!['items'] as List).cast<Map>().where((i) => i['added'] == true).length) { 0 => '', final n => ' ($n new medicine${n == 1 ? '' : 's'} added to the list)' }}.'
            '${((_saved!['paid'] as num?) ?? 0) < ((_saved!['total'] as num?) ?? 0) ? ' ${s.money(((_saved!['total'] as num?) ?? 0) - ((_saved!['paid'] as num?) ?? 0))} added to creditors.' : ''}'),
      Card(
        child: Padding(
          padding: EdgeInsets.all(MediaQuery.sizeOf(context).width < 600 ? 10 : 16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _head(d, can: can, dateFmt: dateFmt, total: total),
            const SizedBox(height: 12),
            Row(children: [
              if (canScan) ...[
                IconButton.filledTonal(tooltip: 'Scan medicines into the delivery', icon: const Icon(Icons.qr_code_scanner), onPressed: () => scanWithCamera(context, title: 'Scan medicines into the delivery', onCode: (code) async => _scanCode(code))),
                const SizedBox(width: 8),
              ],
              Expanded(
                child: CallbackShortcuts(
                  bindings: {
                    const SingleActivator(LogicalKeyboardKey.arrowDown): () => setState(() => _hi = (_hi + 1).clamp(0, last < 0 ? 0 : last)),
                    const SingleActivator(LogicalKeyboardKey.arrowUp): () => setState(() => _hi = (_hi - 1).clamp(0, last < 0 ? 0 : last)),
                    const SingleActivator(LogicalKeyboardKey.escape): () {
                      _search.clear();
                      setState(() => _q = '');
                    },
                  },
                  child: TextField(
                    key: const Key('stock-search'),
                    controller: _search,
                    focusNode: _searchNode,
                    decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search or scan a medicine to add…'),
                    onChanged: (v) => setState(() {
                      _q = v;
                      _hi = 0;
                    }),
                    onSubmitted: (_) {
                      if (ql.isEmpty) return;
                      final g = parseGs1(_q);
                      if (g != null) {
                        say(context, _receivePack(g, d).text);
                        return;
                      }
                      final code = d.byBarcode.entries.where((e) => e.key.toLowerCase() == ql).firstOrNull?.value;
                      code != null ? _pick(code, d) : choose(_hi);
                      _searchNode.requestFocus();
                    },
                  ),
                ),
              ),
            ]),
            if (ql.isNotEmpty)
              Card(
                key: const Key('stock-matches'),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 320),
                  child: SingleChildScrollView(child: Column(children: [
                    for (final (i, p) in matches.indexed)
                      ListTile(dense: true, selected: i == _hi, selectedTileColor: marked, title: Text(p.name),
                          subtitle: Text('${d.stockOf(p.id) > 0 ? '${formatQty(d.stockOf(p.id))} in stock' : 'none in stock'} · cost ${s.money(p.cost)} · retail ${s.money(p.price)}'), onTap: () => choose(i)),
                    if (matches.isEmpty) Padding(padding: const EdgeInsets.all(10), child: Text('No medicine matches “${_q.trim()}”.', style: quiet)),
                    if (canAdd)
                      ListTile(dense: true, selected: _hi == matches.length, selectedTileColor: marked, leading: const Icon(Icons.add), title: Text('Add “${_q.trim()}” as a new medicine'), onTap: () => choose(matches.length)),
                  ])),
                ),
              ),
            const SizedBox(height: 8),
            _lines(cols, d, can: can, dateFmt: dateFmt, prices: prices),
            Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
              TextButton(onPressed: _addLine, child: const Text('+ Add line')),
              TextButton.icon(onPressed: () => _addNew(''), icon: const Icon(Icons.add, size: 16), label: const Text('New medicine')),
              if (cols.join() != stockColumns.keys.join()) TextButton(onPressed: () => ref.read(deviceValueProvider('stock-cols').notifier).set(null), child: const Text('reset column order')),
              Text('Quantity and line total from the invoice; the unit cost is worked out. Enter: next line.', style: quiet),
            ]),
            const Divider(),
            const SizedBox(height: 8),
            LayoutBuilder(builder: (_, box) {
              final text = MediaQuery.textScalerOf(context).scale(14) / 14;
              final notes = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                TextFormField(key: Key('notes-$_round'), initialValue: '${f['notes'] ?? ''}', maxLines: 3,
                    decoration: const InputDecoration(labelText: 'Remarks', hintText: 'e.g. 2 cartons short, supplier to deliver Friday'), onChanged: (v) => _set({..._form!, 'notes': v})),
                const SizedBox(height: 10),
                () {
                  final paid = _box('paid', 'Amount paid now', f['paid'], (v) => _set({..._form!, 'paid': v}), hint: 'blank = paid in full');
                  final from = DropdownButtonFormField<String>(
                    initialValue: banks.any((b) => b['id'] == f['bankId']) ? '${f['bankId']}' : null,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Paid from', isDense: true),
                    items: [for (final b in banks) DropdownMenuItem(value: '${b['id']}', child: Text('${b['name']}', overflow: TextOverflow.ellipsis))],
                    onChanged: (v) => _set({..._form!, 'bankId': v ?? 'cash-drawer'}),
                  );
                  return box.maxWidth < 400 * text
                      ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [paid, const SizedBox(height: 10), from])
                      : Row(crossAxisAlignment: CrossAxisAlignment.end, children: [Expanded(child: paid), const SizedBox(width: 12), Expanded(child: from)]);
                }(),
              ]);
              final sums = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                _TotalRow('Lines', '${lines(f).where((l) => '${l['productId'] ?? ''}'.isNotEmpty).length}'),
                _TotalRow('Sub-total', s.money(total)),
                Container(color: tint(th.colorScheme.primary, th.colorScheme.surface, 12), padding: const EdgeInsets.symmetric(horizontal: 4), child: _TotalRow('Total', s.money(total), bold: true)),
                _TotalRow('Amount paid', s.money(paidNow < total ? paidNow : total)),
                _TotalRow('Balance (on credit)', s.money(total - paidNow > 0 ? total - paidNow : 0), warn: paidNow < total),
              ]);
              return box.maxWidth < 640
                  ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [notes, const SizedBox(height: 12), sums])
                  : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(flex: 3, child: notes), const SizedBox(width: 24), Expanded(flex: 2, child: sums)]);
            }),
            if (scanned != null)
              CheckboxListTile(key: const Key('scan-checked'), contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: _checked, onChanged: (v) => setState(() => _checked = v ?? false),
                  title: const Text('I have checked every line against the invoice (medicine, quantity, cost, batch and expiry)')),
            const SizedBox(height: 8),
            () {
              final note = Text(started ? "Check the lines against the supplier's invoice, then receive." : 'Add the medicines on the invoice.', style: quiet);
              final keep = OutlinedButton(onPressed: _busy ? null : () => _saveDraft(d), child: const Text('Save as draft'));
              final left = toCheck(lines(f));
              final receive = FilledButton(onPressed: _busy || left > 0 || (scanned != null && !_checked) ? null : () => _receive(d),
                  child: Text(_busy ? 'Receiving…' : left > 0 ? '$left of ${lines(f).where((l) => l['read'] != null).length} to check' : 'Receive stock'));
              // a phone: the note above, the two buttons sharing the width under it
              if (MediaQuery.sizeOf(context).width < 600) {
                return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  note,
                  const SizedBox(height: 8),
                  Row(children: [Expanded(child: keep), const SizedBox(width: 8), Expanded(child: receive)]),
                ]);
              }
              return Row(children: [Expanded(child: note), keep, const SizedBox(width: 8), receive]);
            }(),
          ]),
        ),
      ),
    ]);
    // G1: the supplier's invoice beside the form on a wide screen (its pages, the line last edited outlined when its
    // place on the page is known)
    final active = lines(f).where((l) => '${l['key']}' == _activeLine).firstOrNull;
    return LayoutBuilder(
      builder: (_, box) => box.maxWidth >= 1000 && pages.isNotEmpty
          ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: box.maxWidth * .36, child: InvoicePane(pages: pages, box: active?['box'] is Map ? (active!['box'] as Map).cast<String, Object?>() : null)),
              Expanded(child: list),
            ])
          : list,
    );
  }
}

/// 1.10 a tinted panel with a coloured edge (the supplier and the invoice details)
class _Panel extends StatelessWidget {
  const _Panel({required this.color, required this.child});
  final Color color;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final surface = Theme.of(context).colorScheme.surface;
    return Container(
      padding: const EdgeInsets.fromLTRB(9, 10, 14, 10),
      decoration: BoxDecoration(color: tint(color, surface, 7),
          border: Border(left: BorderSide(color: color, width: 5), top: BorderSide(color: tint(color, surface, 30)), right: BorderSide(color: tint(color, surface, 30)), bottom: BorderSide(color: tint(color, surface, 30)))),
      child: child,
    );
  }
}

class _TotalRow extends StatelessWidget {
  const _TotalRow(this.label, this.value, {this.bold = false, this.warn = false});
  final String label, value;
  final bool bold, warn;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(children: [
          Expanded(child: Text(label, style: TextStyle(fontWeight: bold ? FontWeight.w800 : null))),
          Text(value, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w600, color: warn ? context.tones.warn : null)),
        ]),
      );
}

class _Notice extends StatelessWidget {
  const _Notice(this.text, {this.action, this.action2});
  final String text;
  final (String, VoidCallback)? action, action2;
  @override
  Widget build(BuildContext context) => Card(
        color: Theme.of(context).colorScheme.secondaryContainer,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(children: [
            const Icon(Icons.info_outline, size: 18),
            const SizedBox(width: 8),
            Expanded(child: Text(text)),
            if (action2 != null) TextButton(onPressed: action2!.$2, child: Text(action2!.$1)),
            if (action != null) TextButton(onPressed: action!.$2, child: Text(action!.$1)),
          ]),
        ),
      );
}

/// Choose a medicine by typing (in-stock first), or add a new one by name.
class _MedicinePicker extends StatefulWidget {
  const _MedicinePicker({required this.data, this.hint});
  final PharmacyData data;
  final String? hint;
  @override
  State<_MedicinePicker> createState() => _MedicinePickerState();
}

class _MedicinePickerState extends State<_MedicinePicker> {
  late String _q = widget.hint ?? '';
  @override
  Widget build(BuildContext context) {
    final d = widget.data;
    final found = searchProducts(d.products, _q, stockOf: (p) => d.stockOf(p.id)).take(50).toList();
    return AlertDialog(
      title: TextFormField(key: const Key('picker-search'), initialValue: _q, autofocus: true, decoration: const InputDecoration(hintText: 'Search medicine…', prefixIcon: Icon(Icons.search)),
          onChanged: (v) => setState(() => _q = v)),
      content: SizedBox(
        width: 480,
        height: 420,
        child: ListView(children: [
          for (final p in found)
            ListTile(title: Text(p.name), subtitle: Text(p.generic), trailing: Text(d.stockOf(p.id) > 0 ? '${formatQty(d.stockOf(p.id))} in stock' : 'none in stock'),
                onTap: () => Navigator.pop(context, p)),
          ListTile(leading: const Icon(Icons.add), title: Text('New medicine (not in the list)${_q.trim().isEmpty ? '' : ': ${_q.trim()}'}'), onTap: () => Navigator.pop(context, _q.trim())),
        ]),
      ),
    );
  }
}



/// G1: the supplier's invoice beside the Add Stock form: its pages one at a time; [box] (page, x, y, w, h as fractions)
/// is outlined on its page.
class InvoicePane extends StatefulWidget {
  const InvoicePane({super.key, required this.pages, this.box});
  final List<String> pages;
  final Map<String, Object?>? box;
  @override
  State<InvoicePane> createState() => _InvoicePaneState();
}

class _InvoicePaneState extends State<InvoicePane> {
  int _page = 0;
  @override
  Widget build(BuildContext context) {
    final n = widget.pages.length;
    final b = widget.box;
    final bp = (b?['page'] as num?)?.toInt();
    final shown = bp != null && bp >= 0 && bp < n ? bp : _page.clamp(0, n - 1);
    final src = widget.pages[shown];
    final img = InvoicePage(src, fit: BoxFit.fitWidth);
    final cs = Theme.of(context).colorScheme;
    return Card(
      key: const Key('invoice-pane'),
      margin: const EdgeInsets.fromLTRB(16, 16, 0, 16),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(n > 1 ? 'Invoice · page ${shown + 1} of $n' : 'Invoice', style: const TextStyle(fontWeight: FontWeight.w700))),
            if (n > 1) IconButton(tooltip: 'Previous page', onPressed: shown == 0 ? null : () => setState(() => _page = shown - 1), icon: const Icon(Icons.chevron_left)),
            if (n > 1) IconButton(tooltip: 'Next page', onPressed: shown == n - 1 ? null : () => setState(() => _page = shown + 1), icon: const Icon(Icons.chevron_right)),
          ]),
          const SizedBox(height: 8),
          LayoutBuilder(builder: (_, c) => Stack(children: [
                img,
                if (b != null && bp == shown)
                  Positioned.fill(
                    child: FractionallySizedBox(
                      alignment: Alignment.topLeft,
                      widthFactor: 1,
                      heightFactor: 1,
                      child: CustomPaint(key: const Key('invoice-mark'), painter: _MarkPainter(b, cs.primary)),
                    ),
                  ),
              ])),
        ]),
      ),
    );
  }
}

class _MarkPainter extends CustomPainter {
  _MarkPainter(this.b, this.color);
  final Map<String, Object?> b;
  final Color color;
  @override
  void paint(Canvas c, Size s) {
    double v(String k) => (b[k] as num).toDouble();
    final r = RRect.fromRectAndRadius(Rect.fromLTWH(v('x') * s.width, v('y') * s.height, v('w') * s.width, v('h') * s.height), const Radius.circular(4));
    c.drawRRect(r, Paint()..color = color.withValues(alpha: .14));
    c.drawRRect(r, Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = 2.5);
  }

  @override
  bool shouldRepaint(_MarkPainter o) => o.b != b || o.color != color;
}
