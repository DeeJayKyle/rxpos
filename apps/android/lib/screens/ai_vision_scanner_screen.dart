// The scanner for one invoice (Add Stock) or a prescription (the till), as today's components/AiVisionScanner.tsx: the
// camera, a picture or a PDF, read by Gemini and then by the cloud's other reader (features/ai/domain/reader.dart). A
// prescription is first cropped to its medicines. No internet, or no AI left today: the scan waits on this phone. What
// was read is matched to this pharmacy's medicines and shown for checking; nothing is saved or sold here: the screen
// returns the checked lines (Navigator.pop) for Add Stock's own review or the till's cart.
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/data/pharmacy_providers.dart';
import '../core/entities/product.dart';
import '../core/network/cloud_api.dart';
import '../core/network/files.dart';
import '../core/presentation/date_cell.dart';
import '../core/presentation/widgets.dart';
import '../core/rules/invoice_match.dart' show learnedNames, rankProducts;
import '../core/rules/js.dart';
import '../core/rules/money.dart' show formatQty;
import '../core/rules/search.dart' show searchProducts;
import '../core/rules/show_date.dart';
import '../core/theme/themes.dart' show TonesOfContext;
import '../features/ai/data/scans.dart';
import '../features/ai/domain/reader.dart';
import '../features/ai/presentation/crop_box.dart';
import '../features/auth/application/session_controller.dart';
import '../features/prescriptions/presentation/scan_screen.dart' show matchMedicine;
import '../features/stock/presentation/invoice_scan.dart' show confidenceOf;
import '../features/sync_status/application/sync_controller.dart';
import '../theme/rxpos_theme.dart';
import '../widgets/bento_card.dart';
import '../widgets/fefo_batch_badge.dart';

/// One line read off an invoice, as checked by the person
class VisionInvoiceLine {
  VisionInvoiceLine({required this.name, this.productId, this.batch = '', this.expiry = '', this.boxes = 1, this.unitsPerBox = 1, this.unitCost = 0, this.use = true, this.confidence, this.suggest = const []});
  final String name;
  String? productId;
  String batch, expiry;
  int boxes, unitsPerBox;
  double unitCost;
  bool use;
  /// how sure the reader was (0 to 1), null when it didn't say
  final num? confidence;
  final List<String> suggest;
  /// units received: boxes × units per box (Add Stock receives in single units, the cost per unit)
  int get units => (boxes < 1 ? 1 : boxes) * (unitsPerBox < 1 ? 1 : unitsPerBox);
}

/// One medicine read off a prescription
class VisionRxItem {
  VisionRxItem({required this.name, this.productId, this.qty = 1, this.unit = 'tablet', this.directions = '', this.use = true, this.confidence});
  final String name;
  String? productId;
  int qty;
  String unit, directions;
  bool use;
  final num? confidence;
}

/// What a prescription scan returns to the till
class VisionPrescription {
  const VisionPrescription({required this.patient, required this.prescriber, required this.items});
  final String patient, prescriber;
  final List<VisionRxItem> items;
}

/// Open the scanner; returns a `List<VisionInvoiceLine>` (mode 'invoice') or a `VisionPrescription` (mode 'prescription'), or
/// null when closed.
Future<Object?> openVisionScanner(BuildContext context, String mode) =>
    Navigator.of(context, rootNavigator: true).push<Object?>(MaterialPageRoute(builder: (_) => AiVisionScannerScreen(mode: mode), fullscreenDialog: true));

class AiVisionScannerScreen extends ConsumerStatefulWidget {
  const AiVisionScannerScreen({super.key, required this.mode});
  final String mode;
  @override
  ConsumerState<AiVisionScannerScreen> createState() => _AiVisionScannerScreenState();
}

class _AiVisionScannerScreenState extends ConsumerState<AiVisionScannerScreen> {
  String _busy = '', _error = '';
  Uint8List? _cropping; // a prescription's photo, before the box is put over its medicines
  String? _from; // the kept scan being checked now: removed once its lines are used
  List<VisionInvoiceLine>? _lines;
  List<VisionRxItem>? _items;
  final _patient = TextEditingController(), _prescriber = TextEditingController();
  bool get _invoice => widget.mode == 'invoice';
  String get _what => _invoice ? 'invoice' : 'prescription';

  @override
  void initState() {
    super.initState();
    Future(() async {
      if (!mounted || ref.read(syncControllerProvider).state == SyncState.offline) return;
      await ref.read(scanStoreProvider).readWaiting(ref.read(cloudApiProvider));
      if (mounted) ref.invalidate(waitingScansProvider);
    });
  }

  @override
  void dispose() {
    _patient.dispose();
    _prescriber.dispose();
    super.dispose();
  }

  void _fail(Object e) {
    if (mounted) setState(() => _error = '$e'.replaceFirst('Exception: ', ''));
  }

  Future<void> _camera() async {
    try {
      final x = await ref.read(cameraPictureProvider)();
      if (x != null) await _scan('photo.jpg', x);
    } catch (e) {
      _fail(e);
    }
  }

  Future<void> _file() async {
    final files = await pickFiles(extensions: const ['jpg', 'jpeg', 'png', 'webp', 'pdf'], multiple: false);
    if (files.isNotEmpty) await _scan(files.first.name, files.first.bytes);
  }

  Future<void> _scan(String name, Uint8List bytes) async {
    if (!mounted) return;
    setState(() {
      _error = '';
      _busy = 'Preparing the image…';
    });
    try {
      final (:pages, total: _, :texts) = await filePages(name, bytes);
      if (_invoice) {
        await _read(pages.take(6).toList(), {for (final (i, p) in pages.indexed) p: texts[i]});
      } else if (mounted) {
        // the patient's details are cut off on this phone first
        final upright = uprightJpeg(pages.first);
        setState(() => _cropping = upright);
      }
    } catch (e) {
      _fail(e);
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _read(List<String> pages, [Map<String, String> texts = const {}]) async {
    final parts = <Rec>[]; // pages read so far: kept with the scan if the rest has to wait
    setState(() {
      _error = '';
      _busy = 'Reading the page…';
    });
    try {
      final r = await readScan(ref.read(cloudApiProvider), widget.mode, pages, parts: parts, texts: texts, onPage: (n, of) {
        if (of > 1 && mounted) setState(() => _busy = 'Reading page $n of $of…');
      });
      await _show(r);
    } on NotRead catch (e) {
      if (!e.later) return _fail(e);
      try {
        await ref.read(scanStoreProvider).keep(widget.mode, pages, parts: parts, by: ref.read(sessionControllerProvider).value?.userName ?? '');
        if (!mounted) return;
        ref.invalidate(waitingScansProvider);
        say(context, "It can't be read just now. The $_what is kept on this device and read as soon as it can. Carry on meanwhile.");
      } catch (x) {
        _fail(x);
      }
    } catch (e) {
      _fail(e);
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  /// Each line matched to one of this pharmacy's medicines; ticked when it matched
  Future<void> _show(Rec r, {String? from}) async {
    final d = await ref.read(pharmacyProvider.future);
    if (!mounted) return;
    int whole(Object? v, [int least = 1]) => num0(v).round() < least ? least : num0(v).round();
    num? sure(Object? v) => v is num ? v : num.tryParse('${v ?? ''}');
    if (_invoice) {
      final learned = learnedNames(await ref.read(tableProvider('purchases').future));
      if (!mounted) return;
      _lines = [
        for (final l in recs(r['lines']))
          () {
            final name = '${l['name'] ?? ''}', ranked = rankProducts(name, d.products, stockOf: (p) => d.stockOf(p.id), learned: learned);
            final p = ranked.isNotEmpty && ranked.first.sure ? ranked.first.p : null, cat = '${rec(l['match'])['id'] ?? ''}';
            return VisionInvoiceLine(
              name: name, productId: p?.id, batch: '${l['batch'] ?? ''}', expiry: '${l['expiry'] ?? ''}', boxes: whole(l['boxes'], 0), unitsPerBox: whole(l['unitsPerBox']),
              unitCost: num0(l['unitCostUGX']).toDouble(), confidence: sure(l['confidence']),
              // the cloud's own match, offered first
              suggest: {if (cat != p?.id && d.byId[cat] != null) cat, for (final x in ranked) if (x.p.id != p?.id) x.p.id}.take(3).toList(),
            );
          }(),
      ];
    } else {
      _patient.text = '${r['patient'] ?? ''}';
      _prescriber.text = '${r['prescriber'] ?? ''}';
      _items = [
        for (final it in recs(r['items']))
          () {
            final m = matchMedicine({'name': it['name']}, d.products, d.stockOf), p = m.inStock.firstOrNull ?? m.alternatives.firstOrNull;
            return VisionRxItem(name: '${it['name']}', productId: p?.id, qty: whole(it['qty']), unit: const {'tablet', 'strip', 'box'}.contains(it['unit']) ? '${it['unit']}' : 'tablet',
                directions: '${it['directions'] ?? ''}', use: p != null, confidence: sure(it['confidence']));
          }(),
      ];
    }
    setState(() => _from = from);
  }

  Future<void> _done() async {
    final nav = Navigator.of(context), out = _invoice
        ? _lines!.where((l) => l.use).toList()
        : VisionPrescription(patient: _patient.text.trim(), prescriber: _prescriber.text.trim(), items: _items!.where((x) => x.use && x.productId != null).toList());
    if (DateCell.refuses(context)) return;
    if (_from != null) await ref.read(scanStoreProvider).drop(_from!);
    nav.pop(out);
  }

  Widget _start(List<Scan> waiting, bool offline) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (offline)
          _note(Icons.wifi_off, 'No internet: take the photo now, and it is read when the internet is back. Everything else keeps working offline.'),
        for (final w in waiting)
          _note(
            Icons.schedule,
            '${_invoice ? 'Invoice' : 'Prescription'} scanned ${showDateTime(w.at.toIso8601String())}: ${switch (w.state) { 'ready' => 'read, ready to check', 'failed' => 'could not be read (${w.error})', _ => 'waiting to be read' }}',
            key: Key('waiting-${w.id}'),
            actions: [
              if (w.state == 'ready') FilledButton(onPressed: () => _show(w.result, from: w.id), child: const Text('Check it')),
              IconButton(tooltip: 'Remove this scan', icon: const Icon(Icons.delete_outline), onPressed: () async {
                await ref.read(scanStoreProvider).drop(w.id);
                if (mounted) ref.invalidate(waitingScansProvider);
              }),
            ],
          ),
        BentoCard(
          label: _invoice ? 'Supplier invoice or delivery note' : 'Prescription (typed or handwritten)',
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Take a photo, or choose an image or PDF. A clear, flat, well-lit photo reads best.'),
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 8, children: [
              if (ref.watch(hasCameraProvider))
                FilledButton.icon(key: const Key('scan-camera'), style: FilledButton.styleFrom(minimumSize: const Size(0, kMinTouch)), onPressed: _camera, icon: const Icon(Icons.photo_camera_outlined), label: const Text('Take photo')),
              OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size(0, kMinTouch)), onPressed: _file, icon: const Icon(Icons.upload_file), label: const Text('Choose image or PDF')),
            ]),
          ]),
        ),
      ]);

  Widget _note(IconData icon, String text, {Key? key, List<Widget> actions = const []}) => Card(
        key: key,
        margin: const EdgeInsets.only(bottom: 12),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
          child: Row(children: [Icon(icon, size: 18, color: context.tones.info), const SizedBox(width: 10), Expanded(child: Text(text)), ...actions]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, cs = Theme.of(context).colorScheme;
    final waiting = (ref.watch(waitingScansProvider).value ?? const <Scan>[]).where((x) => x.kind == widget.mode).toList();
    final offline = ref.watch(syncControllerProvider).state == SyncState.offline;
    final read = _invoice ? _lines != null : _items != null;
    final chosen = _invoice ? (_lines?.where((l) => l.use).length ?? 0) : (_items?.where((x) => x.use && x.productId != null).length ?? 0);
    return Scaffold(
      appBar: AppBar(title: Text(_invoice ? 'Scan one invoice' : 'Scan Prescription (Rx)')),
      body: d == null
          ? const Center(child: CircularProgressIndicator())
          : SafeArea(
              top: false,
              bottom: !read,
              child: Align(
                alignment: Alignment.topCenter,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 900),
                  child: ListView(padding: const EdgeInsets.all(16), children: [
                    if (_busy.isNotEmpty)
                      BentoCard(child: Semantics(liveRegion: true, child: Row(children: [const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2)), const SizedBox(width: 12), Expanded(child: Text(_busy))])))
                    else if (_cropping != null && !read)
                      CropBox(
                        picture: _cropping!,
                        onCancel: () => setState(() => _cropping = null),
                        onUse: (part) {
                          setState(() => _cropping = null);
                          _read([part]);
                        },
                      )
                    else if (!read)
                      _start(waiting, offline),
                    if (_error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error, style: TextStyle(color: cs.error))),
                    if (_items != null) ...[
                      Row(children: [
                        Expanded(child: TextField(controller: _patient, decoration: const InputDecoration(labelText: 'Patient'))),
                        const SizedBox(width: 12),
                        Expanded(child: TextField(controller: _prescriber, decoration: const InputDecoration(labelText: 'Prescriber'))),
                      ]),
                      const SizedBox(height: 12),
                      for (final (i, it) in _items!.indexed) _rxRow(i, it, d),
                    ],
                    if (_lines != null) for (final (i, l) in _lines!.indexed) _invoiceRow(i, l, d),
                    if (read && (_invoice ? _lines!.isEmpty : _items!.isEmpty)) const Padding(padding: EdgeInsets.all(12), child: Text('Nothing could be read. Try a clearer photo.')),
                  ]),
                ),
              ),
            ),
      bottomNavigationBar: !read
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, runSpacing: 8, children: [
                  TextButton(onPressed: () => setState(() => _lines = _items = _from = null), child: const Text('Scan again')),
                  FilledButton.icon(
                    key: const Key('scan-use'),
                    style: FilledButton.styleFrom(minimumSize: const Size(0, kMinTouch)),
                    onPressed: chosen == 0 ? null : _done,
                    icon: const Icon(Icons.check),
                    label: Text(_invoice ? 'Use $chosen line${chosen == 1 ? '' : 's'} in Add Stock' : 'Add $chosen to the sale'),
                  ),
                ]),
              ),
            ),
    );
  }

  /// What was read, how sure, and the medicine it is: tapped to search another
  Widget _medicine(String key, String read, num? confidence, String? id, PharmacyData d, ValueChanged<String?> pick, {required String none, List<String> suggest = const []}) {
    final sure = confidenceOf(confidence), th = Theme.of(context), tones = context.tones;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (sure != null)
        Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: Text(sure.$2, key: Key('sure-$key'), style: th.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w700, color: switch (sure.$1) { 'ok' => tones.ok, 'warn' => tones.warn, _ => th.colorScheme.error })),
        ),
      OutlinedButton(
        key: Key('scan-med-$key'),
        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(kMinTouch), alignment: Alignment.centerLeft),
        onPressed: () async {
          final got = await _choose(d, read, none);
          if (got != null) pick(got.isEmpty ? null : got);
        },
        child: Row(children: [Expanded(child: Text(d.byId[id]?.name ?? 'Search: $read', maxLines: 2, overflow: TextOverflow.ellipsis)), const Icon(Icons.search, size: 18)]),
      ),
      if (id == null && suggest.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
            const Text('Is it:'),
            for (final s in suggest) if (d.byId[s] case final p?) ActionChip(label: Text(p.name), onPressed: () => pick(s)),
          ]),
        ),
    ]);
  }

  /// '' for none of them, null when closed
  Future<String?> _choose(PharmacyData d, String read, String none) {
    var q = '';
    return showAppDialog<String>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, set) {
        final List<Product> list = (q.trim().isEmpty ? d.products : searchProducts(d.products, q, stockOf: (p) => d.stockOf(p.id))).take(30).toList();
        return AlertDialog(
          title: Text('Read: $read'),
          content: SizedBox(width: 460, height: 420, child: Column(children: [
            TextField(key: const Key('scan-search'), autofocus: true, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search medicine…'), onChanged: (v) => set(() => q = v)),
            Expanded(child: ListView(children: [
              ListTile(dense: true, leading: const Icon(Icons.block), title: Text(none), onTap: () => Navigator.pop(c, '')),
              for (final p in list) ListTile(dense: true, title: Text(p.name), subtitle: Text('${formatQty(d.stockOf(p.id))} in stock'), onTap: () => Navigator.pop(c, p.id)),
            ])),
          ])),
          actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel'))],
        );
      }),
    );
  }

  Widget _row(String name, bool use, ValueChanged<bool> on, Widget child) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: BentoCard(
          label: 'Read: $name',
          trailing: Checkbox(value: use, semanticLabel: 'Use $name', onChanged: (v) => setState(() => on(v ?? false))),
          child: child,
        ),
      );

  Widget _invoiceRow(int i, VisionInvoiceLine l, PharmacyData d) => _row(
        l.name,
        l.use,
        (v) => l.use = v,
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _medicine('$i', l.name, l.confidence, l.productId, d, (v) => setState(() => l.productId = v), none: 'New medicine (add it in Add Stock)', suggest: l.suggest),
          const SizedBox(height: 10),
          Wrap(spacing: 10, runSpacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [
            _field('Batch', l.batch, (v) => l.batch = v),
            DateCell(label: 'Expiry', value: l.expiry, format: dateOrder, monthYear: true, width: 170, onChanged: (v) => setState(() => l.expiry = v)),
            _field('Boxes', '${l.boxes}', (v) => setState(() => l.boxes = int.tryParse(v) ?? l.boxes), number: true),
            _field('Units / box', '${l.unitsPerBox}', (v) => setState(() => l.unitsPerBox = int.tryParse(v) ?? l.unitsPerBox), number: true),
            _field('Unit cost (${d.settings.currency})', l.unitCost == 0 ? '' : jsText(l.unitCost), (v) => setState(() => l.unitCost = double.tryParse(v) ?? l.unitCost), number: true),
            if (l.expiry.isNotEmpty) FefoBatchBadge(expiry: l.expiry, batch: l.batch),
          ]),
        ]),
      );

  Widget _rxRow(int i, VisionRxItem it, PharmacyData d) {
    final p = d.byId[it.productId];
    final first = p == null ? null : d.stock.batchesOf(p.id).where((b) => b.qty > 0 && b.expiry.isNotEmpty).firstOrNull;
    return _row(
      it.name,
      it.use,
      (v) => it.use = v,
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _medicine('$i', it.name, it.confidence, it.productId, d, (v) => setState(() {
              it.productId = v;
              if (v != null) it.use = true;
            }), none: 'Not matched'),
        const SizedBox(height: 10),
        Wrap(spacing: 10, runSpacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [
          _field('Quantity', '${it.qty}', (v) => setState(() => it.qty = switch (int.tryParse(v)) { final n? when n > 0 => n, _ => it.qty }), number: true),
          SegmentedButton<String>(
            segments: const [ButtonSegment(value: 'tablet', label: Text('Tablet')), ButtonSegment(value: 'strip', label: Text('Strip')), ButtonSegment(value: 'box', label: Text('Box'))],
            selected: {it.unit},
            onSelectionChanged: (v) => setState(() => it.unit = v.first),
          ),
          _field('Directions', it.directions, (v) => it.directions = v, width: 260),
          if (p != null)
            Text('${d.stockOf(p.id) > 0 ? '${formatQty(d.stockOf(p.id))} in stock · ${d.settings.money(p.price)}' : 'Out of stock'}${p.controlled ? ' · CD register' : p.rx ? ' · Rx' : ''}', style: tabular(Theme.of(context).textTheme.bodySmall)),
          if (first != null) FefoBatchBadge(expiry: first.expiry, batch: first.batch),
        ]),
      ]),
    );
  }

  Widget _field(String label, String value, ValueChanged<String> onChanged, {bool number = false, double width = 150}) => SizedBox(
        width: width,
        child: TextFormField(
          initialValue: value,
          keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
          style: number ? tabular(null) : null,
          decoration: InputDecoration(labelText: label, isDense: true),
          onChanged: onChanged,
        ),
      );
}

/// The camera, for the tests to stand in for
final hasCameraProvider = Provider<bool>((ref) => ImagePicker().supportsImageSource(ImageSource.camera));
final cameraPictureProvider = Provider<Future<Uint8List?> Function()>((ref) => () async => (await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1600, imageQuality: 85))?.readAsBytes());
