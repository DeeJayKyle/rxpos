// Ctrl+K, or the magnifier on a phone: search and commands in one window (src/components/AiOmnibar.tsx). Everything on
// this phone is found at each letter, with or without internet. The AI is asked only by its button, a "?" in front or
// Shift+Enter; when it can't answer, the search stands. What it suggests goes on the till for a person to check and
// sell, and it opens only pages this person has.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart' show deviceValueProvider;
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/entities/product.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/presentation/keymap.dart' show showKey;
import '../../../core/presentation/keys_host.dart' show keyMapProvider, navPinsProvider, showKeysHelp, togglePin;
import '../../../core/presentation/nav.dart' show Screen;
import '../../../core/presentation/widgets.dart' show Money, showAppDialog;
import '../../../core/rules/js.dart';
import '../../../core/speed/slow_net.dart' show netFactsProvider;
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../../widgets/ai_system_doctor_card.dart' show deviceTelemetry;
import '../../auth/application/session_controller.dart';
import '../../madeup/madeup.dart';
import '../../sales_pos/application/sale_controller.dart';
import '../../stock/presentation/invoice_scan.dart' show matchProduct;
import '../domain/find.dart';
import '../domain/owner_facts.dart';

const _icons = {
  '/pos': Icons.point_of_sale, '/add-stock': Icons.add_box_outlined, '/customers?new=1': Icons.person_add_alt, '/suppliers?new=1': Icons.local_shipping_outlined,
  '/medicines?new=1': Icons.medication_outlined, '/expenses?new=1': Icons.account_balance_wallet_outlined, '/notes?new=1': Icons.edit_note, '/notes?template=opening': Icons.checklist,
  'pin': Icons.push_pin_outlined, 'keys': Icons.keyboard_outlined, '/device?find=keyboard': Icons.keyboard_outlined,
};

/// Signed in to a cloud (or a shop hub), which is what answers questions; the made-up pharmacy has none
final linkedProvider = Provider<bool>((ref) => switch (ref.watch(sessionControllerProvider).value) { null => false, final me => !me.madeUp });

Future<void> openSearch(BuildContext context, List<Screen> pages) =>
    showAppDialog<void>(context: context, builder: (_) => SearchWindow(pages: pages, here: GoRouter.of(context).routeInformationProvider.value.uri.path));

class SearchWindow extends ConsumerStatefulWidget {
  const SearchWindow({super.key, required this.pages, required this.here});
  final List<Screen> pages;
  final String here;
  @override
  ConsumerState<SearchWindow> createState() => _SearchWindowState();
}

class _SearchWindowState extends ConsumerState<SearchWindow> {
  final _input = TextEditingController(), _focus = FocusNode();
  String _q = '';
  int _active = 0, _asked = 0;
  bool _busy = false;
  String _answer = '', _error = '';
  List<Rec> _reorder = const [];
  int _repairs = 0;

  @override
  void dispose() {
    _input.dispose();
    _focus.dispose();
    super.dispose();
  }

  List<String> get _recent {
    try {
      return [for (final x in jsonDecode(ref.watch(deviceValueProvider('recent-search')).value ?? '[]') as List) '$x'];
    } catch (_) {
      return const [];
    }
  }

  void _keepSearch() {
    final t = _q.trim();
    if (t.length < 2 || t.startsWith('/')) return;
    List<String> had = const [];
    try {
      had = [for (final x in jsonDecode(ref.read(deviceValueProvider('recent-search')).value ?? '[]') as List) '$x'];
    } catch (_) {/* unreadable: start again */}
    ref.read(deviceValueProvider('recent-search').notifier).set(jsonEncode([t, ...had.where((x) => x.toLowerCase() != t.toLowerCase())].take(5).toList()));
  }

  void _clearAnswer() {
    _asked++; // an answer to an older question is dropped
    _busy = false;
    _answer = _error = '';
    _reorder = const [];
    _repairs = 0;
  }

  void _type(String text) {
    if (_input.text != text) _input.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
    setState(() {
      _q = text;
      _active = 0;
      _clearAnswer();
    });
  }

  bool get _online => ref.watch(netFactsProvider).value?.type != 'none';
  bool get _linked => ref.watch(linkedProvider);
  Set<String> get _can => ref.watch(permissionsProvider).value ?? const {};

  List<Command> get _commands {
    final has = {for (final p in widget.pages) p.path}, can = _can, map = ref.watch(keyMapProvider);
    String key(String id) => map.keyOf(id).isEmpty ? '' : showKey(map.keyOf(id));
    Command c(String label, String words, String act, [String hint = '']) => (label: label, words: words, hint: hint, act: act);
    return [
      if (has.contains('/pos') && can.contains('pos.sell')) c('New sale', 'sell till pos', '/pos', key('go:/pos')),
      if (has.contains('/add-stock') && can.contains('stock.receive')) c('Receive stock', 'add stock delivery invoice purchase', '/add-stock', key('go:/add-stock')),
      if (has.contains('/customers')) c('Add a customer', 'new client patient', '/customers?new=1'),
      if (has.contains('/suppliers')) c('Add a supplier', 'new supplier', '/suppliers?new=1'),
      if (has.contains('/medicines') && can.contains('medicines.manage')) c('Add a medicine', 'new product drug', '/medicines?new=1'),
      if (has.contains('/expenses')) c('Add an expense', 'new expense spend', '/expenses?new=1'),
      if (has.contains('/notes')) c('New note page', 'note sop page notion write checklist', '/notes?new=1'),
      if (has.contains('/notes')) c('New checklist from a template', 'template opening checklist sop handover', '/notes?template=opening'),
      if (widget.here != '/' && has.contains(widget.here)) c(ref.watch(navPinsProvider).contains(widget.here) ? 'Unpin this page' : 'Pin this page', 'pin favourite menu', 'pin', key('pin')),
      c('Keyboard and mouse help', 'shortcuts keys help', 'keys', key('help')),
      if (has.contains('/device')) c('Change keyboard shortcuts', 'keys remap keyboard settings', '/device?find=keyboard'),
    ];
  }

  List<Hit> _results() {
    final d = ref.watch(pharmacyProvider).value, q = wordsOf(_q).trim(), typed = q.isNotEmpty && !_q.startsWith('/');
    return find(_q,
        commands: _commands,
        pages: [for (final p in widget.pages) (to: p.path, label: p.label, hint: p.keyLabel)],
        recent: _recent,
        products: typed && d != null ? d.products : const [],
        stockOf: (p) => d?.stockOf(p.id) ?? 0,
        clients: typed && d != null && _can.contains('customers') ? d.customers : const [],
        sales: typed && _can.contains('sales.view') ? ref.watch(tableProvider('sales')).value ?? const [] : const [],
        money: (n) => d?.settings.money(n.toDouble()) ?? '$n',
        can: _can,
        online: _online,
        linked: _linked);
  }

  void _go(String link) {
    final router = GoRouter.of(context);
    Navigator.of(context).pop();
    router.go(link);
  }

  void _pick(Hit h) {
    switch (h.kind) {
      case Found.note:
        return;
      case Found.recent:
        return _type(h.act);
      case Found.askTill || Found.askStock || Found.askDevice:
        _ask(h.kind);
        return;
      case Found.command when h.act == 'pin':
        Navigator.of(context).pop();
        return togglePin(ref, context, widget.here);
      case Found.command when h.act == 'keys':
        final nav = Navigator.of(context), map = ref.read(keyMapProvider);
        nav.pop();
        showKeysHelp(nav.context, map, widget.pages);
        return;
      case _:
        _keepSearch();
        String q(String v) => Uri.encodeComponent(v);
        _go(switch (h.kind) { Found.medicine => '/stock-card?id=${q(h.act)}', Found.client => '/customers?q=${q(h.act)}', Found.receipt => '/sales?q=${q(h.act)}', _ => h.act });
    }
  }

  /// Medicines the AI named, put on the till for a person to check and sell
  Future<bool> _toTill(Object? items) async {
    final d = await ref.read(pharmacyProvider.future);
    Product? found(Rec it) => d.products.where((p) => p.id == rec(it['match'])['id'] && d.stockOf(p.id) > 0).firstOrNull ?? matchProduct('${it['name']}', d.products, d.stockOf);
    final list = [for (final it in recs(items)) (product: found(it), name: '${it['name']}', qty: num0(it['qty'] ?? 1).toInt(), unit: '${it['unit'] ?? 'tablet'}', directions: '')];
    if (list.isEmpty || !mounted) return false;
    final till = ref.read(saleControllerProvider(false).notifier), messenger = ScaffoldMessenger.maybeOf(context);
    _go('/pos');
    final done = await till.stage(list);
    if (done.missed.isNotEmpty) messenger?.showSnackBar(SnackBar(content: Text('Added ${done.added}; not found or out of stock: ${done.missed.join(', ')}')));
    return true;
  }

  /// Does what the AI said when it is something this person may do; false: nothing was done
  Future<bool> _act(Rec r) async {
    if (r['action'] == 'ADD_ITEMS' && (ref.read(permissionsProvider).value ?? const {}).contains('pos.sell')) return _toTill(r['items']);
    if (r['action'] == 'NAVIGATE' && widget.pages.any((p) => p.path == r['to'])) {
      _go('${r['to']}');
      return true;
    }
    return false;
  }

  Future<void> _ask(Found kind) async {
    final text = wordsOf(_q).trim(), api = ref.read(cloudApiProvider);
    setState(() {
      _clearAnswer();
      _busy = true;
    });
    final mine = _asked;
    bool old() => !mounted || mine != _asked;
    Future<Rec> copilot(String mode, [Rec more = const {}]) async {
      final r = await api.post('/api/ai/copilot', {'mode': mode, 'text': text, ...more});
      if (r['error'] != null) throw Exception('${r['error']}');
      return r;
    }

    try {
      switch (kind) {
        case Found.askTill:
          final r = await copilot('command');
          if (old() || await _act(r)) return;
          _answer = '${r['reply'] ?? 'You don’t have the page that needs.'}';
        case Found.askStock:
          final d = await ref.read(pharmacyProvider.future), sales = await ref.read(tableProvider('sales').future);
          final r = await copilot('ask', {'facts': ownerFacts(d.products, d.stockOf, d.stock.batchesOf, sales)});
          if (old()) return;
          _answer = '${r['answer'] ?? ''}';
          _reorder = recs(r['reorder']);
        case Found.askDevice:
          final r = await copilot('diagnose', {'telemetry': await deviceTelemetry(ref)});
          if (old()) return;
          _answer = ['${r['summary'] ?? ''}', for (final c in (r['causes'] as List?) ?? const []) '• $c'].join('\n');
          _repairs = (r['actions'] as List?)?.length ?? 0;
        case _:
          // the AI button, "?" or Shift+Enter: what is meant; no answer: the same words searched on this phone
          Rec? r;
          try {
            r = await api.post('/api/ai/omnibar', {'text': text});
            if (r['error'] != null) r = await copilot('command');
          } catch (_) {
            r = null;
          }
          if (old() || r != null && await _act(r)) return;
          if (r?['action'] == 'SEARCH' && '${r!['query'] ?? ''}'.isNotEmpty) return _type('${rec(r['match'])['name'] ?? r['query']}');
          if ('${r?['reply'] ?? ''}'.isEmpty) return _type(text);
          _answer = '${r!['reply']}';
      }
    } catch (e) {
      if (old()) return;
      _error = '$e'.replaceFirst('Exception: ', '');
    }
    if (mounted) setState(() => _busy = false);
  }

  void _askAi() {
    final text = wordsOf(_q).trim();
    if (text.length < 2) return;
    ref.read(netFactsProvider).value?.type == 'none' || !ref.read(linkedProvider) ? _type(text) : _ask(Found.command);
  }

  void _enter(List<Hit> results) {
    if (HardwareKeyboard.instance.isShiftPressed || _q.trim().startsWith('?')) return _askAi();
    if (results.isNotEmpty) _pick(results[_active.clamp(0, results.length - 1)]);
  }

  IconData _icon(Hit h) => switch (h.kind) {
        Found.command => _icons[h.act] ?? Icons.bolt,
        Found.page => widget.pages.firstWhere((p) => p.path == h.act).icon,
        Found.recent => Icons.history,
        Found.medicine => Icons.medication_outlined,
        Found.client => Icons.person_outline,
        Found.receipt => Icons.receipt_long_outlined,
        Found.askTill => Icons.add_shopping_cart,
        Found.askStock => Icons.insights,
        Found.askDevice => Icons.medical_services_outlined,
        Found.note => Icons.wifi_off,
      };

  Widget _said(ThemeData t) => Semantics(
        liveRegion: true,
        child: Container(
          key: const Key('ai-answer'),
          width: double.infinity,
          color: t.colorScheme.surfaceContainerHighest.withValues(alpha: .5),
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            if (_busy) const Row(children: [SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)), SizedBox(width: 12), Text('Looking…')]),
            if (_error.isNotEmpty) Text(_error, style: TextStyle(color: t.colorScheme.error)),
            if (_answer.isNotEmpty) Text(_answer, style: const TextStyle(height: 1.45)),
            if (_reorder.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text('Reorder draft', style: t.textTheme.labelLarge),
              for (final r in _reorder) Row(children: [Expanded(child: Text('${r['name']}')), Text('${r['qty']}', style: const TextStyle(fontWeight: FontWeight.w700))]),
              const SizedBox(height: 8),
              if (widget.pages.any((p) => p.path == '/reorder')) FilledButton(onPressed: () => _go('/reorder'), child: const Text('Open Reorder')),
            ],
            if (_repairs > 0) Padding(padding: const EdgeInsets.only(top: 12), child: OutlinedButton(onPressed: () => _go('/device?find=system%20doctor'), child: Text('Open the device check-up ($_repairs ${_repairs == 1 ? 'fix' : 'fixes'})'))),
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final results = _results(), t = Theme.of(context), size = MediaQuery.sizeOf(context), small = size.width < 600;
    KeyEventResult move(int by) {
      setState(() => _active = (_active + by).clamp(0, results.isEmpty ? 0 : results.length - 1));
      return KeyEventResult.handled;
    }

    String? last;
    return SafeArea(
      child: Padding(
        // above the keyboard, so the results can be reached
        padding: EdgeInsets.fromLTRB(12, small ? 12 : 64, 12, 12 + MediaQuery.viewInsetsOf(context).bottom),
        child: Align(
          alignment: Alignment.topCenter,
          child: Material(
            elevation: 12,
            clipBehavior: Clip.antiAlias,
            borderRadius: BorderRadius.circular(14),
            child: ConstrainedBox(
              constraints: BoxConstraints(maxWidth: 640, maxHeight: small ? double.infinity : 560),
              child: Focus(
                onKeyEvent: (_, e) => e is KeyUpEvent
                    ? KeyEventResult.ignored
                    : e.logicalKey == LogicalKeyboardKey.arrowDown
                        ? move(1)
                        : e.logicalKey == LogicalKeyboardKey.arrowUp
                            ? move(-1)
                            : KeyEventResult.ignored,
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Padding(
                    padding: const EdgeInsets.all(8),
                    child: TextField(
                      key: const Key('palette-input'),
                      controller: _input,
                      focusNode: _focus,
                      autofocus: true,
                      textInputAction: TextInputAction.search,
                      decoration: InputDecoration(
                        prefixIcon: const Icon(Icons.search),
                        hintText: small ? 'Search, or ask with ?' : 'Search, or type what you need: “add 2 strips of paracetamol”…',
                        suffixIcon: Row(mainAxisSize: MainAxisSize.min, children: [
                          if (wordsOf(_q).trim().length > 1 && _online && _linked) IconButton(key: const Key('ask-ai'), tooltip: 'Ask the AI (Shift+Enter)', onPressed: _busy ? null : _askAi, icon: const Icon(Icons.auto_awesome)),
                          IconButton(tooltip: _q.isEmpty ? 'Close' : 'Clear', onPressed: () => _q.isEmpty ? Navigator.pop(context) : _type(''), icon: const Icon(Icons.close)),
                        ]),
                      ),
                      onChanged: _type,
                      onSubmitted: (_) {
                        _enter(results);
                        if (mounted) _focus.requestFocus();
                      },
                    ),
                  ),
                  if (_busy || _answer.isNotEmpty || _error.isNotEmpty) Flexible(child: SingleChildScrollView(child: _said(t))),
                  Flexible(
                    flex: 2,
                    child: results.isEmpty
                        ? Padding(padding: const EdgeInsets.all(20), child: Text('Nothing found for “$_q”'))
                        : ListView(shrinkWrap: true, padding: const EdgeInsets.only(bottom: 8), children: [
                            for (final (i, r) in results.indexed) ...[
                              if (r.section != last) Padding(padding: const EdgeInsets.fromLTRB(16, 10, 16, 2), child: Text(last = r.section, style: t.textTheme.labelMedium?.copyWith(color: t.colorScheme.onSurfaceVariant))),
                              ListTile(
                                minTileHeight: 48,
                                enabled: r.kind != Found.note,
                                selected: i == _active,
                                selectedTileColor: t.colorScheme.primary.withValues(alpha: .1),
                                leading: Icon(_icon(r), size: 20),
                                title: Row(children: [
                                  if (r.dot.isNotEmpty)
                                    Padding(
                                      padding: const EdgeInsets.only(right: 8),
                                      child: Icon(r.dot == 'ok' ? Icons.circle : r.dot == 'low' ? Icons.contrast : Icons.circle_outlined,
                                          size: 10, semanticLabel: r.dot == 'out' ? 'Out of stock' : r.dot == 'low' ? 'Low stock' : 'In stock', color: r.dot == 'out' ? t.colorScheme.error : r.dot == 'low' ? context.tones.warn : context.tones.ok),
                                    ),
                                  Flexible(child: Text(r.label)),
                                ]),
                                // keys mean nothing on a phone
                                subtitle: small && r.hint.isNotEmpty && r.kind != Found.page && r.kind != Found.command ? Text(r.hint) : null,
                                trailing: small || r.hint.isEmpty ? null : Text(r.hint, style: t.textTheme.bodySmall),
                                onTap: r.kind == Found.note ? null : () => _pick(r),
                              ),
                            ],
                          ]),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
