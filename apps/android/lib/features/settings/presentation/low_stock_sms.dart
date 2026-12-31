// Settings → Alerts: the medicines to text about as soon as they run low (src/components/LowStockSms.tsx). The cloud
// sends the text (worker/lowstock.ts); here a manager only chooses the medicines and the phones.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/side_menu.dart' show menuSettingsProvider;
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../auth/application/session_controller.dart';

/// the most medicines the cloud watches
const lowSmsMost = 50;

class LowStockSms extends ConsumerStatefulWidget {
  const LowStockSms({super.key});
  @override
  ConsumerState<LowStockSms> createState() => _LowStockSmsState();
}

class _LowStockSmsState extends ConsumerState<LowStockSms> {
  final _search = TextEditingController(), _phones = TextEditingController();
  List<String>? _ids;
  bool _on = false;

  @override
  void dispose() {
    _search.dispose();
    _phones.dispose();
    super.dispose();
  }

  Future<void> _save(String sameAs) async {
    final ids = _ids!, phones = _phones.text.trim();
    if (_on && ids.isEmpty) return say(context, 'Choose at least one medicine');
    if (_on && phones.isEmpty && sameAs.isEmpty) return say(context, 'Add a phone number to text');
    final store = ref.read(recordStoreProvider), who = ref.read(sessionControllerProvider).value?.userName ?? '';
    try {
      await store.update((d) async {
        d.saveSettings({...await store.settingsRecord(), 'lowSms': {'on': _on, 'ids': ids, 'phones': phones}});
        d.audit(who, 'Settings changed', 'Low-stock text: ${_on ? 'on, ${ids.length} medicine${ids.length == 1 ? '' : 's'}' : 'off'}');
      });
      if (mounted) say(context, 'Low-stock text saved');
    } catch (e) {
      if (mounted) say(context, 'Not saved: $e', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(menuSettingsProvider).value, d = ref.watch(pharmacyProvider).value, t = Theme.of(context);
    if (s == null || d == null) return const SizedBox.shrink();
    if (_ids == null) {
      final kept = rec(s['lowSms']);
      _ids = [for (final x in (kept['ids'] as List?) ?? const []) '$x'];
      _on = kept['on'] == true;
      _phones.text = '${kept['phones'] ?? ''}';
    }
    final ids = _ids!, q = _search.text.trim().toLowerCase(), sameAs = '${s['summaryPhones'] ?? ''}'.trim();
    final found = q.isEmpty
        ? const <Product>[]
        : d.products.where((p) => !ids.contains(p.id) && '${p.name} ${p.generic} ${p.barcode}'.toLowerCase().contains(q)).take(8).toList();
    String level(String id) => jsText(num0(d.byId[id]?.raw['reorder']));
    return Card(
      key: const Key('low-sms'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [const Icon(Icons.sms_failed_outlined, size: 18), const SizedBox(width: 8), Expanded(child: Text('Text me when a medicine runs low', style: t.textTheme.titleMedium))]),
          const SizedBox(height: 8),
          Text(
              "For the few medicines you can't be without. One SMS when a medicine reaches its alert level at a branch, between 7 am and 9 pm, and not again until it has been restocked. "
              "A medicine with no alert level is texted when none is left. It uses this pharmacy's SMS account, and sales made offline count once they sync.",
              style: t.textTheme.bodySmall),
          SwitchListTile(key: const Key('low-sms-on'), contentPadding: EdgeInsets.zero, title: const Text('Send the text'), value: _on, onChanged: (v) => setState(() => _on = v)),
          TextField(
            key: const Key('low-sms-phones'),
            controller: _phones,
            keyboardType: TextInputType.phone,
            decoration: InputDecoration(
                labelText: 'Phones (up to 3, separated by commas)',
                hintText: sameAs.isEmpty ? '0772 123 456' : 'Same as the daily summary: $sameAs',
                border: const OutlineInputBorder(),
                isDense: true),
          ),
          const SizedBox(height: 10),
          if (ids.length < lowSmsMost)
            TextField(
              key: const Key('low-sms-search'),
              controller: _search,
              decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search a medicine to watch…', isDense: true),
              onChanged: (_) => setState(() {}),
            ),
          for (final p in found)
            ListTile(
              key: ValueKey('low-sms-add-${p.id}'),
              dense: true,
              title: Text(p.name),
              trailing: Text('alert at ${level(p.id)}'),
              onTap: () => setState(() {
                _ids = [...ids, p.id];
                _search.clear();
              }),
            ),
          const SizedBox(height: 8),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final id in ids)
              InputChip(
                key: ValueKey('low-sms-$id'),
                label: Text('${d.byId[id]?.name ?? 'Medicine removed'}, at ${level(id)}'),
                deleteButtonTooltipMessage: 'Stop watching ${d.byId[id]?.name ?? 'this medicine'}',
                onDeleted: () => setState(() => _ids = [...ids]..remove(id)),
              ),
          ]),
          Align(
              alignment: Alignment.centerRight,
              child: Padding(padding: const EdgeInsets.only(top: 12), child: FilledButton(key: const Key('low-sms-save'), onPressed: () => _save(sameAs), child: const Text('Save')))),
        ]),
      ),
    );
  }
}
