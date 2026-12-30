// The windows of Shifts & Cash-up (src/pages/Shifts.tsx): start with a float, count the cash and close, pay in and out,
// the report of a closed shift, and its correction by whoever may.
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/entities/shift.dart';
import '../../../core/presentation/test_mark.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/cash_moves.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/momo_cashup.dart';
import '../../../core/rules/shift_report.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart';
import '../../auth/application/session_controller.dart';
import '../domain/shifts.dart';

final _digits = [FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))];

/// How many of each note and coin, and other coins as an amount.
class CashCount extends StatefulWidget {
  const CashCount({super.key, required this.settings, required this.onChanged, this.initial = const {}, this.enabled = true});
  final PharmacySettings settings;
  final Rec initial;
  final bool enabled;
  final ValueChanged<Map<String, num>> onChanged;
  @override
  State<CashCount> createState() => _CashCountState();
}

class _CashCountState extends State<CashCount> {
  late final _c = {for (final k in [for (final n in shiftNotes) '$n', 'coins']) k: TextEditingController(text: truthy(widget.initial[k]) ? '${widget.initial[k]}' : '')};

  @override
  void dispose() {
    for (final c in _c.values) {
      c.dispose();
    }
    super.dispose();
  }

  void _changed(_) => setState(() => widget.onChanged({for (final e in _c.entries) if (e.value.text.trim().isNotEmpty) e.key: tidy(num0(e.value.text))}));

  @override
  Widget build(BuildContext context) => Wrap(spacing: 12, runSpacing: 12, children: [
        for (final MapEntry(key: k, value: c) in _c.entries)
          SizedBox(
            width: 148,
            child: TextField(
              key: Key('count-$k'),
              controller: c,
              enabled: widget.enabled,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: _digits,
              textInputAction: TextInputAction.next,
              decoration: InputDecoration(
                labelText: k == 'coins' ? 'Other coins (total)' : '${widget.settings.money(int.parse(k))} ×',
                helperText: k != 'coins' && num0(c.text) > 0 ? '= ${widget.settings.money(int.parse(k) * num0(c.text))}' : ' ',
              ),
              onChanged: _changed,
            ),
          ),
      ]);
}

/// The opening float, typed or counted. Null when they chose not to start.
Future<double?> askFloat(BuildContext context, {required PharmacySettings settings, String title = 'Start your shift', String save = 'Start shift', String note = ''}) =>
    showAppDialog<double>(context: context, builder: (_) => _Float(settings: settings, title: title, save: save, note: note));

class _Float extends StatefulWidget {
  const _Float({required this.settings, required this.title, required this.save, required this.note});
  final PharmacySettings settings;
  final String title, save, note;
  @override
  State<_Float> createState() => _FloatState();
}

class _FloatState extends State<_Float> {
  final _float = TextEditingController();
  @override
  void dispose() {
    _float.dispose();
    super.dispose();
  }

  void _start() => Navigator.pop(context, num0(_float.text));

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(widget.title),
        content: SizedBox(
          width: 520,
          child: SingleChildScrollView(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
              if (widget.note.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(widget.note)),
              const SizedBox(height: 4),
              TextField(
                controller: _float,
                autofocus: true,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                inputFormatters: _digits,
                decoration: const InputDecoration(labelText: 'Opening float (cash in the drawer)'),
                onSubmitted: (_) => _start(),
              ),
              ExpansionTile(
                tilePadding: EdgeInsets.zero,
                childrenPadding: const EdgeInsets.only(top: 8),
                title: const Text('Count the notes and coins'),
                children: [CashCount(settings: widget.settings, onChanged: (c) => _float.text = '${tidy(countedOf(c))}')],
              ),
            ]),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(onPressed: _start, child: Text(widget.save)),
        ],
      );
}

/// What this person may see of the drawer: without "See the cash expected in the drawer" the count is always blind and
/// the difference is never shown to them.
({bool seeCash, bool blind}) cashView(PharmacySettings st, Set<String> can) {
  final see = can.contains('shifts.expected') || can.contains('shifts.all');
  return (seeCash: see, blind: st.raw['blindCashUp'] == true || !see);
}

/// Close a shift by counting the drawer; true once it is closed. [report]: show its report afterwards (not when the
/// person is on their way out).
Future<bool> closeShiftFlow(BuildContext context, WidgetRef ref, Shift open, {bool report = true}) async {
  final st = ref.read(settingsProvider).value ?? const PharmacySettings();
  final can = await ref.read(permissionsProvider.future);
  if (!context.mounted) return false;
  final closed = await showAppDialog<Rec>(context: context, barrierDismissible: false, builder: (_) => _CloseShift(open: open, settings: st, can: can));
  if (closed == null) return false;
  if (!context.mounted) return true;
  say(context, 'Shift closed. Its report is saved under Shifts.');
  if (report) await showShiftReport(context, ref, '${closed['id']}');
  return true;
}

class _CloseShift extends ConsumerStatefulWidget {
  const _CloseShift({required this.open, required this.settings, required this.can});
  final Shift open;
  final PharmacySettings settings;
  final Set<String> can;
  @override
  ConsumerState<_CloseShift> createState() => _CloseShiftState();
}

class _CloseShiftState extends ConsumerState<_CloseShift> {
  Map<String, num> _counts = const {};
  final _mtn = TextEditingController(), _airtel = TextEditingController(), _note = TextEditingController();
  late final _next = TextEditingController(text: '${widget.open.raw['handover'] ?? ''}');
  late final _see = cashView(widget.settings, widget.can);
  ({ShiftSummary sum, MomoSums momo})? _live;
  bool _revealed = false, _busy = false;

  @override
  void initState() {
    super.initState();
    _look();
  }

  Future<void> _look() async {
    final live = await shiftNow(ref.read(recordStoreProvider), widget.open, widget.settings);
    if (mounted) setState(() => _live = live);
  }

  @override
  void dispose() {
    for (final c in [_mtn, _airtel, _note, _next]) {
      c.dispose();
    }
    super.dispose();
  }

  /// Blind: once the difference has been seen, what was counted is on record, so counting again can't hide it.
  Future<void> _reveal() async {
    setState(() => _busy = true);
    try {
      await _look();
      await noteBlindCount(ref.read(recordStoreProvider), widget.open, _live!.sum, _live!.momo, counts: _counts, mtn: _mtn.text, airtel: _airtel.text, fmt: widget.settings.money);
      _revealed = true;
    } catch (e) {
      if (mounted) say(context, 'Not saved: $e', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _close(double diff, bool offMomo) async {
    final st = widget.settings;
    if (_see.seeCash && (diff != 0 || offMomo) && _note.text.trim().isEmpty) {
      if (!await confirmAction(context, diff != 0 ? 'Cash is ${diff > 0 ? 'over' : 'short'} by ${st.money(diff.abs())}' : 'Mobile money does not balance', 'Close the shift without a note?', 'Close anyway')) return;
    }
    if (!mounted) return;
    setState(() => _busy = true);
    try {
      final rec = await closeShift(ref.read(recordStoreProvider), widget.open, null, counts: _counts, note: _note.text.trim(), blind: _see.blind, mtn: _mtn.text, airtel: _airtel.text,
          handover: _next.text, settings: st, fmt: st.money);
      if (mounted) Navigator.pop(context, rec);
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      say(context, 'The shift was not closed. $e', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final st = widget.settings, live = _live, tones = context.tones, red = Theme.of(context).colorScheme.error, small = Theme.of(context).textTheme.bodySmall;
    final counted = countedOf(_counts), shown = !_see.blind || (_revealed && _see.seeCash), locked = _see.blind && _revealed;
    final diff = counted - (live?.sum.expectedCash ?? 0);
    final momo = live == null ? const <String, Object?>{} : momoCashup(live.momo, mtn: _mtn.text, airtel: _airtel.text);
    final offMomo = momoNetworks.any((n) => num0(rec(momo[n.$1])['variance']) != 0);
    Color tone(double v) => v < 0 ? red : v > 0 ? tones.warn : tones.ok;
    Widget row(String a, String b, {Color? color, bool big = false}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(children: [
            Expanded(child: Text(a, style: TextStyle(color: color, fontWeight: big ? FontWeight.w800 : null))),
            Text(b, style: TextStyle(color: color, fontWeight: big ? FontWeight.w800 : FontWeight.w600)),
          ]),
        );
    return AlertDialog(
      title: const Text('Close shift: count the cash'),
      content: SizedBox(
        width: 660,
        child: SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            const SizedBox(height: 6),
            CashCount(settings: st, enabled: !locked, onChanged: (c) => setState(() => _counts = c)),
            if (takesMomo(st.raw)) ...[
              const SizedBox(height: 4),
              Text('Mobile money totals, from the phones or statements. Leave a box empty if that network is not used.', style: small),
              const SizedBox(height: 10),
              Row(children: [
                for (final (i, (k, label)) in momoNetworks.indexed) ...[
                  if (i > 0) const SizedBox(width: 12),
                  Expanded(
                    child: TextField(
                      key: Key('count-$k'),
                      controller: k == 'mtn' ? _mtn : _airtel,
                      enabled: !locked,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      inputFormatters: _digits,
                      decoration: InputDecoration(labelText: '$label total'),
                      onChanged: (_) => setState(() {}),
                    ),
                  ),
                ],
              ]),
            ],
            const Divider(height: 28),
            if (shown && live != null) row('Expected cash', st.money(live.sum.expectedCash)),
            row('Counted', st.money(counted)),
            if (shown && live != null) ...[
              row(diff == 0 ? 'Balanced' : diff > 0 ? 'Over' : 'Short', st.money(diff.abs()), color: tone(diff), big: true),
              for (final (k, label) in momoNetworks)
                if (rec(momo[k]) case final p when truthy(p['expected']) || p['counted'] != null)
                  row('$label: expected ${st.money(num0(p['expected']))}',
                      p['variance'] == null ? 'not counted' : num0(p['variance']) == 0 ? 'Balanced' : '${num0(p['variance']) > 0 ? 'Over' : 'Short'} ${st.money(num0(p['variance']).abs())}',
                      color: p['variance'] == null ? tones.warn : tone(num0(p['variance']))),
              if (truthy(momo['unknown'])) Text('${st.money(num0(momo['unknown']))} was paid by mobile money without the network recorded: check it against both phones.', style: small),
            ] else if (!shown)
              Text(
                  _see.seeCash
                      ? "Blind cash-up: enter what you counted, then see what the drawer should hold. The count can't be changed after that."
                      : 'Enter what you counted. A manager sees whether the drawer balances.',
                  style: small),
            const SizedBox(height: 14),
            TextField(key: const Key('shift-note'), controller: _note, decoration: const InputDecoration(labelText: 'Note (explain any difference)')),
            const SizedBox(height: 12),
            TextField(
                key: const Key('shift-handover'),
                controller: _next,
                maxLength: 300,
                decoration: const InputDecoration(labelText: 'Note for the next shift (optional)', hintText: 'e.g. Call the supplier about insulin', counterText: '')),
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: _busy ? null : () => Navigator.pop(context), child: const Text('Cancel')),
        if (!shown && _see.seeCash)
          FilledButton(onPressed: _busy || live == null ? null : _reveal, child: const Text('Show the difference'))
        else
          FilledButton(onPressed: _busy || live == null ? null : () => _close(diff, offMomo), child: const Text('Close shift')),
      ],
    );
  }
}

/// Cash into or out of the drawer for anything but a sale; [safe]: moved to the safe. [expected]: what the drawer should
/// hold, when this person may know it.
Future<void> cashMoveFlow(BuildContext context, WidgetRef ref, Shift open, {required bool out, bool safe = false, double? expected}) async {
  final st = ref.read(settingsProvider).value ?? const PharmacySettings(), title = safe ? 'Move cash to the safe' : out ? 'Pay cash out of the drawer' : 'Pay cash into the drawer';
  final v = await editRecord(context, title: title, save: safe ? 'Move to the safe' : out ? 'Pay out' : 'Pay in', currency: st.currency,
      note: safe
          ? 'It leaves this drawer and stays in Cash at hand. When it goes to the bank, record that under Money.'
          : 'Counted in the cash this drawer should hold, and in Cash at hand. An expense or a supplier payment recorded under Money from Cash at hand is counted too, so record each one only once.',
      fields: [
        FormFieldSpec('amount', 'Amount', kind: FieldKind.money, required: true, validate: (t, _) => num0(t.replaceAll(',', '')) > 0 ? null : 'Enter an amount more than 0'),
        if (!safe) FormFieldSpec('reason', 'Reason', kind: FieldKind.choice, required: true, options: [for (final r in out ? payOutReasons : payInReasons) (r, r)]),
        FormFieldSpec('note', safe ? 'Note (optional)' : 'What was it for? (needed for Other)'),
      ]);
  if (v == null || !context.mounted) return;
  final amount = num0(v['amount']), reason = safe ? movedToSafe : '${v['reason']}', note = '${v['note'] ?? ''}'.trim();
  if (reason == 'Other' && note.isEmpty) return say(context, 'Nothing was recorded: say what the cash was for.', error: true);
  if (safe && expected != null && amount > expected) {
    if (!await confirmAction(context, 'More than the drawer should hold', 'The drawer should hold ${st.money(expected)}. Move ${st.money(amount)} anyway?', 'Move it')) return;
  }
  try {
    await payCash(ref.read(recordStoreProvider), open, out: out, amount: amount, reason: reason, note: note, fmt: st.money);
    if (context.mounted) say(context, safe ? '${st.money(amount)} moved to the safe' : '${st.money(amount)} paid ${out ? 'out of' : 'into'} the drawer');
  } catch (e) {
    if (context.mounted) say(context, 'Nothing was recorded: $e', error: true);
  }
}

/// The note for whoever opens the next shift at this branch.
Future<void> handoverFlow(BuildContext context, WidgetRef ref, Shift open) async {
  final v = await editRecord(context, title: 'Note for the next shift', save: 'Save note', note: 'The next person who opens a shift at this branch sees it.',
      initial: {'text': open.raw['handover'] ?? ''}, fields: const [FormFieldSpec('text', 'Note', kind: FieldKind.multiline, hint: 'e.g. Call the supplier about insulin')]);
  if (v == null) return;
  final text = '${v['text'] ?? ''}'.trim();
  await leaveNote(ref.read(recordStoreProvider), open.id, text);
  if (context.mounted) say(context, text.isEmpty ? 'Note removed' : 'Note saved for the next shift');
}

Future<void> showShiftReport(BuildContext context, WidgetRef ref, String id) =>
    showAppDialog<void>(context: context, builder: (_) => ShiftReportDialog(id: id));

class ShiftReportDialog extends ConsumerWidget {
  const ShiftReportDialog({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final x = (ref.watch(tableProvider('shifts')).value ?? const []).where((s) => s['id'] == id).firstOrNull;
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings(), can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (x == null) return const AlertDialog(content: Text('Opening the report…'));
    final see = cashView(st, can).seeCash, small = Theme.of(context).textTheme.bodySmall, edit = canEditShift(can, x);
    return AlertDialog(
      title: const Text('Shift report'),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Column(key: const Key('shift-report'), crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            Text('${x['user']}', style: Theme.of(context).textTheme.titleMedium),
            Text('${showDateTime(x['openedAt'])} – ${showDateTime(x['closedAt'])}', style: small),
            const Divider(),
            for (final (k, v, big) in shiftReportRows(x, st.money, showMoney: see))
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(children: [
                  Expanded(child: Text(k.trimLeft() == k ? k : '    ${k.trim()}', style: TextStyle(fontWeight: big ? FontWeight.w800 : null))),
                  Text(v, style: TextStyle(fontWeight: big ? FontWeight.w800 : FontWeight.w600)),
                ]),
              ),
            if (truthy(x['note'])) Padding(padding: const EdgeInsets.only(top: 8), child: Text('Note: ${x['note']}')),
            for (final l in editLines(x, st.money, showMoney: see)) Padding(padding: const EdgeInsets.only(top: 6), child: Text(l, style: small)),
            if (!edit && !truthy(x['rebuilt']))
              Padding(padding: const EdgeInsets.only(top: 12), child: Text('This closed shift is locked. Only an administrator, manager or pharmacist can change it.', style: small)),
          ]),
        ),
      ),
      actions: [
        if (edit) TextButton.icon(onPressed: () => editShiftFlow(context, ref, x), icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Edit')),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close')),
        TextButton.icon(
            onPressed: () async => Printing.sharePdf(bytes: await shiftReportPdf(x, st, showMoney: see), filename: 'shift-report-${'${x['user']}'.replaceAll(RegExp(r'[^\w]+'), '-')}-${'${x['openedAt']}'.split('T').first}.pdf'),
            icon: const Icon(Icons.share_outlined, size: 18),
            label: const Text('PDF')),
        FilledButton.icon(onPressed: () => Printing.layoutPdf(name: 'Shift report', onLayout: (_) => shiftReportPdf(x, st, showMoney: see)), icon: const Icon(Icons.print_outlined, size: 18), label: const Text('Print')),
      ],
    );
  }
}

/// The report on a till roll.
Future<Uint8List> shiftReportPdf(Rec x, PharmacySettings st, {required bool showMoney}) {
  String plain(String t) => t.replaceAll(RegExp('[\u2013\u2014\u2212]'), '-');
  pw.Widget mid(String t, {double? size, bool bold = false}) => pw.Text(plain(t), textAlign: pw.TextAlign.center, style: pw.TextStyle(fontSize: size, fontWeight: bold ? pw.FontWeight.bold : null));
  final doc = TestPdf()
    ..addPage(pw.Page(
      pageFormat: num0(st.raw['paperWidth']) == 58 ? PdfPageFormat.roll57 : PdfPageFormat.roll80,
      build: (_) => pw.DefaultTextStyle(
        style: const pw.TextStyle(fontSize: 9),
        child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.stretch, children: [
          mid(st.name, size: 13, bold: true),
          mid('SHIFT REPORT (Z)'),
          mid('${x['user']}'),
          mid('${showDateTime(x['openedAt'])} - ${showDateTime(x['closedAt'])}'),
          pw.Divider(),
          for (final (k, v, big) in shiftReportRows(x, st.money, showMoney: showMoney))
            pw.Row(children: [
              pw.Expanded(child: pw.Text(plain(k), style: pw.TextStyle(fontWeight: big ? pw.FontWeight.bold : null))),
              pw.Text(plain(v), style: pw.TextStyle(fontWeight: big ? pw.FontWeight.bold : null)),
            ]),
          if (truthy(x['note'])) pw.Padding(padding: const pw.EdgeInsets.only(top: 6), child: pw.Text(plain('Note: ${x['note']}'))),
          for (final l in editLines(x, st.money, showMoney: showMoney)) pw.Padding(padding: const pw.EdgeInsets.only(top: 4), child: pw.Text(plain(l), style: const pw.TextStyle(fontSize: 8))),
          pw.SizedBox(height: 16),
          mid('Cashier signature ____________'),
          pw.SizedBox(height: 12),
          mid('Supervisor ____________'),
        ]),
      ),
    ));
  return doc.save();
}

Future<void> editShiftFlow(BuildContext context, WidgetRef ref, Rec shift) =>
    showAppDialog<void>(context: context, builder: (_) => _EditShift(shift: shift));

class _EditShift extends ConsumerStatefulWidget {
  const _EditShift({required this.shift});
  final Rec shift;
  @override
  ConsumerState<_EditShift> createState() => _EditShiftState();
}

class _EditShiftState extends ConsumerState<_EditShift> {
  late Rec _counts = rec(widget.shift['counts']);
  String _was(String k) => '${rec(rec(widget.shift['momo'])[k])['counted'] ?? ''}';
  late final _mtn = TextEditingController(text: _was('mtn')), _airtel = TextEditingController(text: _was('airtel')), _note = TextEditingController(text: '${widget.shift['note'] ?? ''}');
  final _why = TextEditingController();

  @override
  void dispose() {
    for (final c in [_mtn, _airtel, _note, _why]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save(PharmacySettings st) async {
    try {
      await saveShiftEdit(ref.read(recordStoreProvider), '${widget.shift['id']}', counts: _counts, note: _note.text, reason: _why.text, mtn: _mtn.text, airtel: _airtel.text,
          by: ref.read(sessionControllerProvider).value?.userName ?? '', fmt: st.money);
      if (!mounted) return;
      say(context, 'Shift updated');
      Navigator.pop(context);
    } catch (e) {
      if (mounted) say(context, 'Nothing was changed: $e', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings(), see = cashView(st, ref.watch(permissionsProvider).value ?? const {}).seeCash;
    final counted = countedOf(_counts), diff = counted - num0(widget.shift['expected']), small = Theme.of(context).textTheme.bodySmall;
    return AlertDialog(
      title: Text("Edit ${widget.shift['user']}'s closed shift"),
      content: SizedBox(
        width: 660,
        child: SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            const SizedBox(height: 6),
            CashCount(settings: st, initial: _counts, onChanged: (c) => setState(() => _counts = c)),
            if (truthy(widget.shift['momo']))
              Row(children: [
                for (final (i, (k, label)) in momoNetworks.indexed) ...[
                  if (i > 0) const SizedBox(width: 12),
                  Expanded(child: TextField(controller: k == 'mtn' ? _mtn : _airtel, keyboardType: const TextInputType.numberWithOptions(decimal: true), inputFormatters: _digits, decoration: InputDecoration(labelText: '$label counted'))),
                ],
              ]),
            const SizedBox(height: 12),
            Text('${see ? 'Expected ${st.money(num0(widget.shift['expected']))} · ' : ''}counted ${st.money(counted)}${!see ? '' : diff == 0 ? ' · balanced' : ' · ${diff > 0 ? 'over' : 'short'} ${st.money(diff.abs())}'}',
                style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            TextField(controller: _note, maxLength: 300, decoration: const InputDecoration(labelText: 'Note on the shift', counterText: '')),
            const SizedBox(height: 12),
            TextField(
                key: const Key('shift-why'),
                controller: _why,
                maxLength: 200,
                decoration: const InputDecoration(labelText: 'Why are you changing it?', helperText: 'Kept on the report and in the audit log', counterText: ''),
                onChanged: (_) => setState(() {})),
            const SizedBox(height: 8),
            Text('The sales and the expected cash stay as they were when the shift closed.', style: small),
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(onPressed: _why.text.trim().length < 3 ? null : () => _save(st), child: const Text('Save changes')),
      ],
    );
  }
}

/// The note the last shift left, shown once to the next person who opens a shift here (src/components/ShiftNotes.tsx).
class NextShiftNotes extends ConsumerStatefulWidget {
  const NextShiftNotes({super.key, required this.child});
  final Widget child;
  @override
  ConsumerState<NextShiftNotes> createState() => _NextShiftNotesState();
}

class _NextShiftNotesState extends ConsumerState<NextShiftNotes> {
  bool _open = false;

  Future<void> _look(List<Rec> shifts) async {
    if (_open || !shifts.any((s) => truthy(s['handover']))) return;
    final me = ref.read(sessionControllerProvider).value, d = await ref.read(pharmacyProvider.future);
    if (me == null || d.features['shifts'] == false || _open || !mounted) return;
    final mine = shifts.where((s) => s['userId'] == me.userId && !truthy(s['closedAt']) && (truthy(s['branchId']) ? s['branchId'] : 'main') == d.branch).firstOrNull;
    final notes = notesFor(shifts, mine);
    if (notes.isEmpty) return;
    _open = true;
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted) return;
    await showAppDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Note from the last shift'),
        content: SizedBox(
          width: 420,
          child: SingleChildScrollView(
            child: Column(key: const Key('shift-note-read'), crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              for (final n in notes) ...[Text(n.text, style: Theme.of(c).textTheme.bodyLarge), Text('${n.user} · ${showDateTime(n.date)}', style: Theme.of(c).textTheme.bodySmall), const SizedBox(height: 12)],
            ]),
          ),
        ),
        actions: [FilledButton(autofocus: true, onPressed: () => Navigator.pop(c), child: const Text('Got it'))],
      ),
    );
    if (!mounted) return;
    await readNotes(ref.read(recordStoreProvider), '${mine!['id']}', [for (final n in notes) n.id]);
    _open = false;
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(tableProvider('shifts'), (_, s) {
      if (s.value != null) _look(s.value!);
    });
    return widget.child;
  }
}
