import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/printing/receipt_printer.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/show_date.dart';
import '../../auth/application/session_controller.dart';

const _help = {
  'dialog': 'Receipts open the print dialog. Choose a direct printer to skip the dialog and open the cash drawer.',
  'network': 'A receipt printer on the network or Wi-Fi. Print its self-test page (hold FEED while switching it on) to see its IP address. The port is almost always 9100.',
  'bluetooth': 'Pair the printer first in Android settings → Bluetooth (the PIN is often 0000 or 1234), then pick it here. A Sunmi terminal shows its own printer as InnerPrinter.',
  'ble': 'For small printers that never show up as paired. Switch the printer on and hold it near. Before Android 12, pair it in Android settings first.',
  'usb': 'Plug the printer into the phone or tablet with an OTG cable. Android asks once to let RxPOS use it.',
};

/// This device → Receipt printer (src/components/PrinterCard.tsx): how this phone prints receipts and opens the drawer.
class PrinterCard extends ConsumerStatefulWidget {
  const PrinterCard({super.key});
  @override
  ConsumerState<PrinterCard> createState() => _PrinterCardState();
}

class _PrinterCardState extends ConsumerState<PrinterCard> {
  List<FoundPrinter>? _found;
  String _busy = '', _looked = '';
  final _host = TextEditingController(), _port = TextEditingController();
  bool _filled = false;

  @override
  void dispose() {
    _host.dispose();
    _port.dispose();
    super.dispose();
  }

  Future<void> _set(Rec patch) async {
    final now = await ref.read(receiptPrinterProvider).settings();
    await ref.read(deviceValueProvider(printerKey).notifier).set(now.change(patch));
  }

  Future<void> _find(String mode) async {
    setState(() {
      _busy = 'find';
      _looked = mode;
      _found = null;
    });
    List<FoundPrinter> found = const [];
    try {
      found = await ref.read(receiptPrinterProvider).find(mode);
    } catch (e) {
      if (mounted) say(context, '$e', error: true);
    }
    if (!mounted) return;
    setState(() {
      _busy = '';
      _found = found;
    });
  }

  Future<void> _run(String what, Future<void> Function() job, String done) async {
    setState(() => _busy = what);
    try {
      await job();
      if (mounted) say(context, done);
    } catch (e) {
      if (mounted) say(context, '$e', error: true);
    }
    if (mounted) setState(() => _busy = '');
  }

  @override
  Widget build(BuildContext context) {
    final raw = ref.watch(deviceValueProvider(printerKey)), p = PrinterSettings.read(raw.value), st = ref.watch(settingsProvider).value;
    final printer = ref.read(receiptPrinterProvider), theme = Theme.of(context), pick = const {'bluetooth', 'ble', 'usb'}.contains(p.mode);
    if (raw.hasValue && !_filled) {
      _filled = true;
      _host.text = p.host;
      _port.text = '${p.port}';
      if (pick) WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? _find(p.mode) : null);
    }
    final shared = num0(st?.raw['paperWidth']) == 0 ? 80 : num0(st?.raw['paperWidth']).round();
    final now = p.mode == 'usb' ? p.usb : p.address, list = _looked == p.mode ? _found : null;
    Widget choice<T>(String key, String label, T value, List<(T, String)> options, ValueChanged<T> set) => Padding(
          padding: const EdgeInsets.only(top: 12),
          child: DropdownButtonFormField<T>(
            key: ValueKey('$key-${options.length}-$value'),
            initialValue: value,
            isExpanded: true,
            decoration: InputDecoration(labelText: label),
            items: [for (final (v, l) in options) DropdownMenuItem(value: v, child: Text(l, overflow: TextOverflow.ellipsis))],
            onChanged: (v) => v == null ? null : set(v),
          ),
        );
    Widget tick(String label, bool value, String key) => CheckboxListTile(
        contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, title: Text(label), value: value, onChanged: (v) => _set({key: v == true}));

    return Card(
      key: const Key('printer-card'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [const Icon(Icons.print_outlined, size: 18), const SizedBox(width: 8), Expanded(child: Text('Receipt printer', style: theme.textTheme.titleMedium))]),
          const SizedBox(height: 6),
          Text(_help[p.mode]!, style: theme.textTheme.bodySmall),
          choice('printer-mode', 'How this phone or tablet prints receipts', p.mode, printerModes, (v) async {
            await _set({'mode': v});
            if (mounted && const {'bluetooth', 'ble', 'usb'}.contains(v)) await _find(v);
          }),
          if (pick) ...[
            choice('printer-pick', 'Printer', now, [
              ('', list == null ? 'Looking…' : list.isNotEmpty ? 'Choose the printer' : p.mode == 'bluetooth' ? 'No paired Bluetooth devices' : 'No printers found'),
              if (now.isNotEmpty && !(list ?? const []).any((x) => x.id == now)) (now, p.label),
              for (final x in list ?? const <FoundPrinter>[]) (x.id, x.name),
            ], (v) => _set({p.mode == 'bluetooth' ? 'address' : p.mode: v, 'label': list?.where((x) => x.id == v).firstOrNull?.name ?? ''})),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(onPressed: _busy == 'find' ? null : () => _find(p.mode), icon: const Icon(Icons.refresh, size: 18), label: const Text('Look again')),
            ),
          ],
          if (p.mode == 'network')
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Row(children: [
                Expanded(
                    child: TextField(
                        key: const Key('printer-host'),
                        controller: _host,
                        autocorrect: false,
                        keyboardType: TextInputType.url,
                        decoration: const InputDecoration(labelText: 'IP address', hintText: '192.168.1.100'),
                        onChanged: (v) => _set({'host': v.trim()}))),
                const SizedBox(width: 12),
                SizedBox(
                    width: 96,
                    child: TextField(
                        controller: _port, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Port'), onChanged: (v) => _set({'port': int.tryParse(v.trim()) ?? 0}))),
              ]),
            ),
          if (p.direct) ...[
            choice('printer-paper', 'Paper', p.paper, [
              (0, 'As in Settings (${shared == 210 ? 'A4: uses the print dialog' : '$shared mm'})'),
              (80, '80 mm (48 characters a line)'),
              (58, '58 mm (32 characters a line)'),
            ], (v) => _set({'paper': v})),
            tick('Open the cash drawer on a cash sale (the drawer plugs into the printer)', p.kick, 'kick'),
            if (p.kick) choice('printer-pin', 'Drawer connector', p.kickPin, const [(2, 'Pin 2 (most drawers)'), (5, 'Pin 5 (try this if the drawer stays shut)')], (v) => _set({'kickPin': v})),
            tick('Cut the paper after each receipt', p.cut, 'cut'),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 8, children: [
              FilledButton.icon(
                key: const Key('printer-test'),
                onPressed: _busy.isNotEmpty ? null : () => _run('test', () => printer.testPrint(paper: shared, when: showDateTime(DateTime.now().toUtc().toIso8601String())), 'Test page sent to the printer'),
                icon: const Icon(Icons.print_outlined, size: 18),
                label: Text(_busy == 'test' ? 'Printing…' : 'Test print'),
              ),
              OutlinedButton.icon(
                key: const Key('printer-drawer'),
                onPressed: _busy.isNotEmpty
                    ? null
                    : () => _run('drawer', () async {
                          await printer.openDrawer(always: true);
                          final who = ref.read(sessionControllerProvider).value?.userName ?? '', branch = await ref.read(deviceBranchProvider.future);
                          await ref.read(recordStoreProvider).update((d) async => d.audit(who, 'Cash drawer opened', 'From This device (no sale)', branch));
                        }, 'Cash drawer opened'),
                icon: const Icon(Icons.inventory_2_outlined, size: 18),
                label: const Text('Open the drawer'),
              ),
            ]),
            const SizedBox(height: 8),
            Text("If a receipt can't reach the printer, the print dialog opens instead. The sale is always saved first.", style: theme.textTheme.bodySmall),
          ],
        ]),
      ),
    );
  }
}
