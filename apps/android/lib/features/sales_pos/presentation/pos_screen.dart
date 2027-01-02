import 'dart:math' as math;
import 'dart:async';
import 'dart:convert';

import '../../../core/presentation/keys_host.dart' show keyMapProvider;
import '../../../core/theme/meaning.dart' show PayChip;
import '../../../core/theme/line_colors.dart';
import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/theme/look.dart';
import 'package:rxpos/core/presentation/medicine_look.dart';
import 'till_medicine.dart';
import 'package:flutter/services.dart';
import 'customer_display.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:rxpos/core/platform.dart';

import '../../../core/display/second_screen.dart';
import '../application/efris_queue.dart';
import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/rules/fefo.dart' show sellable;
import '../../../core/rules/gs1.dart';
import '../../../core/rules/kits.dart';
import '../../kits/presentation/kit_widgets.dart';
import '../../../core/rules/clearance.dart';
import '../../../core/rules/insurance.dart';
import '../../../core/rules/loyalty.dart' show loyaltyOf;
import '../../../core/rules/dates.dart';
import '../../../core/entities/people.dart';
import '../../../core/rules/permissions.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/draft.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart' show PaymentMethod, PharmacySettings;
import '../../../core/presentation/backdrop.dart';
import '../../../core/presentation/hardware_hud.dart';
import '../../../core/presentation/resizable.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/drug_class.dart';
import '../../../core/theme/design_tokens.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/packs.dart';
import '../../../core/rules/branch_rules.dart';
import '../../../core/rules/clinical.dart';
import '../../../core/rules/entry_checks.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart' show num0, rec, recs, truthy;
import '../../../core/rules/missed.dart';
import '../../drug_info/domain/drug_label.dart' show genericKey;
import '../../people/domain/balances.dart' show customerBalance;
import '../../shifts/presentation/shift_prompts.dart' show needsShiftToSell, startShiftHere;
import '../../../core/rules/search.dart';
import '../../auth/application/session_controller.dart';
import '../application/sale_controller.dart';
import '../domain/cart.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/scan/camera_scan.dart';
import '../../../core/scan/scan_catcher.dart';
import 'checkout_dialogs.dart';
import 'fkey_bar.dart';
import '../../cashier_desk/application/desk.dart';
import '../../cashier_desk/presentation/desk_parts.dart';
import 'payment_parts.dart';
import 'momo_parts.dart';
import 'sale_slip.dart';
import '../application/momo_recovery.dart';
import '../../../core/database/app_database.dart' show appDatabaseProvider;
import '../../../core/rules/slip_code.dart';
import '../../../core/sync/sync_config.dart';
import 'pos_dialogs.dart';
import 'receipt.dart';
import '../../../core/presentation/page_tip.dart';
import '../../../core/rules/stock.dart' show mainBranch;
import '../../../screens/ai_vision_scanner_screen.dart';
import '../../ai/presentation/interaction_check.dart';
import '../../../theme/rxpos_theme.dart';
import '../../../widgets/clinical_safety_pill.dart';
import '../../../widgets/glow_status_chip.dart';

/// The till. Type or scan to add (Enter adds the exact barcode, or the first match); F8 back to the search, F9
/// charge, Alt+H hold the sale. On a phone the sale opens from the bar at the bottom.
class PosScreen extends ConsumerStatefulWidget {
  const PosScreen({super.key, this.wholesale = false});

  final bool wholesale;

  @override
  ConsumerState<PosScreen> createState() => _PosScreenState();
}

class _PosScreenState extends ConsumerState<PosScreen> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode(), _pageFocus = FocusNode(debugLabel: 'till');
  String _q = '';

  /// The search waits this long after the last key before it filters (Enter acts at once).
  static const _searchPause = Duration(milliseconds: 30);
  Timer? _searchTimer;

  /// The search box's Enter as last built (it needs the data and the results of this build).
  VoidCallback? _submitNow;

  /// A scanner's code read while the search box has no cursor goes into the box and through its Enter.
  void _onScan(String code) {
    if (_submitNow == null) return;
    _search.text = code;
    _submitNow!();
  }

  /// True while a sale is being charged: Charge is disabled and a second F9 / tap does nothing.
  final _charging = ValueNotifier<bool>(false);

  /// Back to the till itself: its keys (F9, Alt+R…) and a scanner work at once, and the on-screen keyboard stays away.
  void _focusSearch() {
    if (mounted) _pageFocus.requestFocus();
  }

  Timer? _wordsTimer;
  List<Product>? _wordsFor;

  /// The medicines' search words, worked out a few at a time once the till is open, so the first search is as quick as
  /// the next (core/rules/search.dart keeps them with each medicine)
  void _prepareWords(List<Product> list) {
    if (identical(list, _wordsFor)) return;
    _wordsFor = list;
    var i = 0;
    void some(Duration wait) => _wordsTimer = Timer(wait, () {
          final spent = Stopwatch()..start();
          while (i < list.length && spent.elapsedMilliseconds < 4) {
            for (final end = math.min(i + 20, list.length); i < end; i++) {
              keptSearchKey(list[i]);
            }
          }
          if (i < list.length) some(const Duration(milliseconds: 4));
        });
    _wordsTimer?.cancel();
    some(const Duration(milliseconds: 300));
  }

  void _searchChanged(String v) {
    _searchTimer?.cancel();
    _searchTimer = Timer(_searchPause, () {
      if (!mounted) return;
      setState(() {
        _q = v;
        _active = 0;
      });
    });
  }

  /// 'instock' (the default: the owner's rule 2026-11-20), '' all, 'fav', 'kits' or 'cat:' + a category (like the
  /// React till's filters); no Recent list
  String _view = 'instock';

  SaleController get _sale => ref.read(saleControllerProvider(widget.wholesale).notifier);

  void _say(String msg, {bool error = false}) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(msg), backgroundColor: error ? Theme.of(context).colorScheme.error : null));
  }

  Future<void> _try(Future<void> Function() f) async {
    try {
      await f();
    } on CartProblem catch (e) {
      _say(e.message, error: true);
    }
  }

  /// Note that a customer asked for something we had none of (`missedSales`); Reorder shows it.
  Future<void> _noteMissed({String? productId, String name = ''}) async {
    try {
      final who = ref.read(sessionControllerProvider).value?.userName ?? '', branch = (await _sale.tillData()).branch;
      final rec = await ref.read(recordStoreProvider).update((d) => d.put('missedSales', missedNote(id: uid(), date: d.now, productId: productId, name: name, user: who, branchId: branch)));
      if (mounted) _say('Noted: a customer asked for ${rec['name']}. Reorder shows it.');
    } on NothingAsked catch (e) {
      _say('$e', error: true);
    }
  }

  /// Out of stock: offer what is in stock with the same active ingredient, or note that it was asked for.
  Future<void> _outOfStock(PharmacyData d, Product p) async {
    final g = genericKey(p.generic.isEmpty ? p.name : p.generic);
    final list = g.isEmpty ? const <Product>[] : [for (final x in d.products) if (x.id != p.id && d.stockOf(x.id) > 0 && genericKey(x.generic.isEmpty ? x.name : x.generic) == g) x].take(8).toList();
    if (list.isEmpty) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(
          content: Text('${p.name} is out of stock at this branch'),
          backgroundColor: Theme.of(context).colorScheme.error,
          duration: const Duration(seconds: 6),
          action: SnackBarAction(label: 'Customer asked: note it', textColor: Theme.of(context).colorScheme.onError, onPressed: () => _noteMissed(productId: p.id, name: p.name)),
        ));
      return;
    }
    final to = await showAppDialog<Object>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('${p.name} is out of stock'),
        content: SizedBox(
          width: dialogSm,
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('In stock with the same active ingredient:'),
              for (final x in list)
                ListTile(
                  key: Key('substitute-${x.id}'),
                  contentPadding: EdgeInsets.zero,
                  title: Text(x.name),
                  subtitle: Text('${formatQty(d.stockOf(x.id))} in stock'),
                  trailing: Text(d.settings.money(priceOf(x, wholesale: widget.wholesale, settings: d.settings.raw, branchId: d.branch))),
                  onTap: () => Navigator.pop(c, x),
                ),
            ]),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('None of these: note that the customer asked for it')),
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
        ],
      ),
    );
    if (to is Product) await _add(to);
    if (to == true) await _noteMissed(productId: p.id, name: p.name);
  }

  /// Add a medicine; when only expired stock is left, the pharmacist may sell it with a reason. True when it was added.
  Future<bool> _add(Product p) async {
    final d = await _sale.tillData();
    if (!mounted) return false;
    if (d.stockOf(p.id) <= 0) {
      await _outOfStock(d, p);
      return false;
    }
    var added = false;
    await _try(() async {
      try {
        await _sale.add(p);
        added = true;
        HapticFeedback.lightImpact(); // a light tap on phones: it was added (2026-11-18)
      } on OnlyExpiredLeft {
        if (!mounted) return;
        final why = await askExpiredReason(context, p.name);
        if (why == null) return;
        await _sale.add(p, expiredReason: why);
        added = true;
      }
    });
    return added;
  }

  /// 1.10 a kit (src/pages/POS.jsx addKit): its warning first (once per sale), then one more kit if its medicines (after
  /// any swap) make one; when one is short, offer to swap it for this sale
  Future<void> _addKit(PharmacyData d, KitView k) => _try(() async {
    final inCart = ref.read(saleControllerProvider(widget.wholesale)).lines.any((l) => l.id == k.id);
    if (!inCart && k.warning.isNotEmpty) {
      final ok = await confirmAction(context, '${k.name}: before you sell it',
          '${k.warning}${k.ack ? '\n\nYou will tick that the client was told before charging.' : ''}', 'Add the kit');
      if (!ok) return;
    }
    try {
      await _sale.addKit(k.rec);
    } on KitShort catch (e) {
      _say(e.message, error: e.component == null);
      if (e.component != null && mounted) await _swapDialog(d, k.rec, e.component!.swappedFrom.isNotEmpty ? e.component!.swappedFrom : e.component!.productId);
    }
  });

  Future<void> _swapDialog(PharmacyData d, Map<String, Object?> rec, String from) => kitSwapDialog(context, ref, d, rec, from, widget.wholesale, _say);

  /// Alt+→ / Alt+←: carry on with the next / previous held sale (the current one is held).
  Future<void> _switchHeld(int by) async {
    final d = await _sale.tillData();
    final held = heldSales(d, widget.wholesale, ref.read(sessionControllerProvider).value?.userId ?? '');
    if (held.isEmpty) return;
    await _try(() => _sale.resume(by > 0 ? held.first : held.last, back: by < 0));
  }

  /// Step 21 (core/rules/gs1.dart): a scanned pack's 2D code names the medicine and its batch, which is sold from
  /// first; an expired pack is refused at once.
  Future<Scanned> _scanPack(PharmacyData d, Gs1 g) async {
    final p = d.byGtin(g.gtin);
    if (p == null) return Scanned.no('No medicine has the product number ${g.gtin}');
    if (g.expiry.isNotEmpty && daysUntil(g.expiry) < 0) {
      return Scanned.no('This ${p.name} pack expired on ${showDate(g.expiry)}: take it off the shelf, don’t sell it');
    }
    ref.read(lastScanProvider.notifier).now();
    if (!await _add(p)) return Scanned.no('${p.name} was not added');
    final b = g.batch.isEmpty ? null : d.stock.batchesOf(p.id).where((x) => x.batch == g.batch && x.qty > 0).firstOrNull;
    if (b != null) _sale.preferBatch(p.id, b.id);
    return Scanned('${p.name} added${g.batch.isEmpty ? '' : ' (batch ${g.batch})'}');
  }

  Future<void> _submitSearch(PharmacyData d, List<Product> results) async {
    final code = _search.text.trim();
    if (code.isEmpty) {
      if (_active > 0 && _active < results.length) await _add(results[_active]); // chosen with the arrow keys
      return;
    }
    if (code.startsWith('/')) return _slash(code.substring(1));
    final slip = asSlipCode(code);
    if (slip.isNotEmpty && await _openSlip(d, slip)) return _clearSearch();
    final g = parseGs1(code);
    if (g != null) {
      final r = await _scanPack(d, g);
      if (!r.ok && mounted) _say(r.text, error: true);
      _clearSearch();
      return;
    }
    final kitCode = d.tillKits.where((k) => k.barcode.isNotEmpty && k.barcode == code).firstOrNull;
    if (kitCode != null) {
      ref.read(lastScanProvider.notifier).now(); // a kit's label scans too
      await _addKit(d, kitCode);
      _clearSearch();
      return;
    }
    final byCode = d.byBarcode[code];
    if (byCode != null) {
      ref.read(lastScanProvider.notifier).now(); // for the hardware status bar
      await _add(byCode);
      _clearSearch();
      return;
    }
    // a scan that matched nothing: never guess
    if (RegExp(r'^\d{6,}$').hasMatch(code)) return _say('No medicine has the barcode $code', error: true);
    if (results.isNotEmpty) {
      await _add(results[_active.clamp(0, results.length - 1)]);
      _clearSearch();
    } else {
      _say('No medicine matches "$code"');
    }
  }

  /// A command typed in the search box after "/": /hold, /pay, /disc 10, /void 2, /qty 2 5
  Future<void> _slash(String text) async {
    final can = ref.read(permissionsProvider).value ?? const <String>{};
    final got = await _sale.command(text, canEditPrice: can.contains('pos.price_edit'), canDiscount: can.contains('pos.discount'));
    if (!mounted) return;
    if (got.error != null) return _say(got.error!, error: true);
    _clearSearch();
    if (got.pay) await _charge();
  }

  /// The medicine chosen with the arrow keys (the first one, until they are used), and how many stand side by side
  int _active = 0;
  bool _keys = false; // shown once an arrow key is used
  int _across = 1;
  void _choose(int by, int count) {
    if (count == 0) return;
    setState(() {
      _active = _keys ? (_active + by).clamp(0, count - 1) : _active;
      _keys = true;
    });
  }

  /// Arrow keys in the search box: up and down always; left and right only from the end (or an empty box).
  KeyEventResult _searchKey(KeyEvent e, int count) {
    final k = e.logicalKey, hw = HardwareKeyboard.instance;
    if (e is KeyUpEvent || hw.isAltPressed || hw.isControlPressed || !_searchFocus.hasFocus) return KeyEventResult.ignored;
    final sel = _search.selection, atEnd = _search.text.isEmpty || (sel.isCollapsed && sel.baseOffset == _search.text.length);
    final by = k == LogicalKeyboardKey.arrowDown
        ? _across
        : k == LogicalKeyboardKey.arrowUp
        ? -_across
        : k == LogicalKeyboardKey.arrowRight && atEnd
        ? 1
        : k == LogicalKeyboardKey.arrowLeft && _search.text.isEmpty
        ? -1
        : 0;
    if (by == 0) return KeyEventResult.ignored;
    _choose(by, count);
    return KeyEventResult.handled;
  }

  void _clearSearch() {
    _searchTimer?.cancel();
    _search.clear();
    setState(() {
      _q = '';
      _active = 0;
    });
    _focusSearch();
  }

  /// The sale line the keyboard works on: the chosen one (Alt+↑/↓), else the last (src/pages/POS.jsx lineAt).
  CartLine? _lineAt() {
    final s = ref.read(saleControllerProvider(widget.wholesale));
    if (s.lines.isEmpty) return null;
    return s.cursor >= 0 && s.cursor < s.lines.length ? s.lines[s.cursor] : s.lines.last;
  }

  bool get _typingElsewhere {
    final f = FocusManager.instance.primaryFocus;
    return f != null && f != _searchFocus && f.context?.widget is EditableText;
  }

  bool get _searchEmpty => _search.text.trim().isEmpty;

  /// Alt+↑ / Alt+↓: choose a line of the sale.
  void _moveCursor(int by) {
    final s = ref.read(saleControllerProvider(widget.wholesale));
    if (s.lines.isEmpty) return;
    final cur = s.cursor >= 0 && s.cursor < s.lines.length ? s.cursor : s.lines.length - 1;
    _sale.cursor((cur + by).clamp(0, s.lines.length - 1));
  }

  /// + / −: one more or one less of the chosen line (from the empty search box); Delete removes it.
  KeyEventResult _lineKey(KeyEvent e) {
    if (ref.read(saleControllerProvider(widget.wholesale)).desk != null) return KeyEventResult.ignored; // a token's lines are locked
    if (e is! KeyDownEvent || _typingElsewhere) return KeyEventResult.ignored;
    final l = _lineAt();
    if (l == null) return KeyEventResult.ignored;
    final k = e.logicalKey, ch = e.character;
    final plus = ch == '+' || k == LogicalKeyboardKey.numpadAdd || k == LogicalKeyboardKey.add;
    final minus = ch == '-' || k == LogicalKeyboardKey.numpadSubtract || k == LogicalKeyboardKey.minus;
    if ((plus || minus) && _searchEmpty) {
      if (minus && l.count <= 1) {
        withUndo(context, _sale, 'Removed ${l.name}', () => _sale.remove(l.id));
      } else {
        unawaited(_try(() async => _sale.step(l.id, plus ? 1 : -1)));
      }
      return KeyEventResult.handled;
    }
    if (e.logicalKey == LogicalKeyboardKey.delete && _searchEmpty) {
      withUndo(context, _sale, 'Removed ${l.name}', () => _sale.remove(l.id));
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  /// Alt+1…9: the payment method in that place.
  Future<void> _methodKey(int n) async {
    final d = await _sale.tillData();
    if (n <= d.methods.length) _sale.method(d.methods[n - 1]);
  }

  /// F10: save the sale as a proforma (staff who may).
  Future<void> _proformaKey() async {
    final d = await _sale.tillData();
    final can = ref.read(permissionsProvider).value ?? const <String>{};
    if (!can.contains('proformas') || d.features['proformas'] == false || !mounted) return;
    if (ref.read(saleControllerProvider(widget.wholesale)).lines.isEmpty) return _say('Add a medicine first: an empty sale has nothing to quote');
    await _proforma(context, ref, widget.wholesale, _say);
  }

  // ---- cashier desk ----
  /// With the desk on, only a role with "Accept payments" charges (or this one sale, once a manager approves).
  bool _mustSend(PharmacyData d, SaleState s) =>
      deskOnAt(d) && !ref.read(tillTrainingProvider) && s.payOk == null && !(ref.read(permissionsProvider).value ?? const <String>{}).contains('pos.pay');

  Future<void> _openToken(Map<String, Object?> t) async {
    final wholesale = t['mode'] == 'wholesale';
    try {
      await ref.read(saleControllerProvider(wholesale).notifier).openToken(t);
      if (mounted && wholesale != widget.wholesale) context.go(wholesale ? '/pos/wholesale' : '/pos');
    } on CartProblem catch (e) {
      _say(e.message, error: true);
    } on DeskProblem catch (e) {
      _say(e.message, error: true);
    }
  }

  Future<void> _tokenBack() async {
    final t = ref.read(saleControllerProvider(widget.wholesale)).desk;
    if (t == null) return;
    final why = await askReason(context, title: 'Send ${t['token']} back?', message: '${t['userName']} can then change it or cancel it. Say why, e.g. "customer wants fewer tablets".', yes: 'Send back', min: 0);
    if (why == null || !mounted) return;
    if (await deskTry(context, () => _sale.sendTokenBack(why))) _say('${t['token']} sent back to ${t['userName']}');
  }

  Future<void> _payHere() async {
    final ok = await askPayApproval(context, ref);
    if (ok == null) return;
    _sale.payApproved(ok.by, ok.byId);
    _say('${ok.by} approved taking this payment here');
  }

  Future<void> _hold() => _try(() async {
    final h = await _sale.hold();
    if (h == null) return _say('Nothing to hold: the sale is empty');
    if (!mounted) return;
    final st = ref.read(pharmacyProvider).value!.settings;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
        content: const Text('Sale on hold. Tap it above the sale to carry on (also in Sales History, Held sales).'),
        duration: const Duration(seconds: 6),
        action: SnackBarAction(label: 'Print a slip', onPressed: () => mounted ? showHeldSlip(context, h, st) : null),
      ));
    _focusSearch();
  });

  /// A slip's code: opens the token at the cashier, or the held sale (whoever held it). False when nothing has it.
  Future<bool> _openSlip(PharmacyData d, String code) async {
    final desk = ref.read(deskProvider), token = desk.on ? desk.lists.waiting.where((t) => slipCode(t['id']) == code).firstOrNull : null;
    if (token != null) {
      if ((ref.read(permissionsProvider).value ?? const <String>{}).contains('pos.pay')) {
        await _openToken(token);
      } else {
        _say('${token['token']} is waiting at the cashier');
      }
      return true;
    }
    final h = d.drafts.where((x) => x.kind == 'sale' && slipCode(x.id) == code).firstOrNull;
    if (h == null) return false;
    final mode = h.mode.isEmpty ? 'retail' : h.mode;
    if (mode != (widget.wholesale ? 'wholesale' : 'retail')) {
      _say('Slip $code is a $mode sale: open it on the $mode till', error: true);
      return true;
    }
    await _try(() async {
      await _sale.resume(h);
      _say('Slip $code opened: ${h.userName.isEmpty ? '' : 'held by ${h.userName}, '}check the items and charge it');
    });
    return true;
  }

  /// The basket of a payment received with no sale, on the till: Charge records it and never asks the phone again.
  Future<bool> _loadPayment(Map<String, Object?> p) async {
    if (!(ref.read(permissionsProvider).value ?? const <String>{}).contains('pos.pay')) {
      _say('Only someone who accepts payments can record it: ask the cashier.', error: true);
      return false;
    }
    final st = ref.read(pharmacyProvider).value!, basket = rec(p['basket']), mode = widget.wholesale ? 'wholesale' : 'retail';
    try {
      await _sale.loadPayment(p);
    } on CartProblem catch (e) {
      _say(e.message, error: true);
      return false;
    }
    final other = truthy(basket['mode']) && basket['mode'] != mode;
    if (other || (truthy(basket['branchId']) && basket['branchId'] != st.branch)) {
      _say('This sale was rung up ${other ? 'as ${basket['mode']}' : 'at another branch'}. Check the basket before charging.', error: true);
    } else {
      _say('Basket loaded for the ${st.settings.money(num0(p['amount']))} payment. Check it, then Charge: the phone is not asked again.');
    }
    return true;
  }

  /// Alt+D: the discount (staff who may).
  Future<void> _discountKey() async {
    final can = ref.read(permissionsProvider).value ?? const <String>{};
    if (!can.contains('pos.discount')) return;
    final v = await askNumber(context, 'Discount (amount)', ref.read(saleControllerProvider(widget.wholesale)).discount);
    if (v != null) _sale.discount(v);
  }

  /// Alt+R: the last receipt at this branch again.
  Future<void> _lastReceipt() async {
    final d = await _sale.tillData();
    final sales = (await ref.read(recordStoreProvider).rows('sales')).where((x) => '${x['branchId'] ?? mainBranch}' == d.branch).toList()
      ..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    if (!mounted) return;
    if (sales.isEmpty) return _say('No sale at this branch yet', error: true);
    final phone = d.customers.where((x) => x.id == sales.first['customerId'] && x.id != walkIn).firstOrNull?.phone ?? '';
    await showReceipt(context, sales.first, d.settings, phone: phone, again: true, fromTill: true);
  }

  Future<void> _endOffers() async {
    for (final name in await _sale.endStaleOffers()) {
      _say('$name: not all of it expires soon any more, so the full price is back');
    }
  }

  /// Charge once: a second F9, Ctrl+Enter or tap while a sale is being charged is ignored.
  Future<void> _charge({bool send = false}) async {
    if (_charging.value) return;
    _charging.value = true;
    try {
      await _chargeNow(send: send);
    } finally {
      _charging.value = false;
    }
  }

  Future<void> _chargeNow({bool send = false}) async {
    final d = await _sale.tillData();
    await _endOffers();
    if (!mounted) return;
    final s = ref.read(saleControllerProvider(widget.wholesale));
    if (s.lines.isEmpty) return;
    if (blankCounts[widget.wholesale]?.isNotEmpty ?? false) return _say('Type the quantity first', error: true);
    send = s.desk == null && (send || _mustSend(d, s));
    if (s.desk != null) {
      final gone = (ref.read(permissionsProvider).value ?? const <String>{}).contains('pos.pay') ? await _sale.tokenGone() : 'Your role does not accept payments.';
      if (gone.isNotEmpty) {
        _sale.clear();
        return _say(gone, error: true);
      }
    }
    final training = ref.read(tillTrainingProvider), session0 = ref.read(sessionControllerProvider).value;
    final store = ref.read(recordStoreProvider);
    // the owner's rule (16 Dec 2026): never a sale outside a shift. None open: start one here, then the sale goes on
    if (!training && !send && needsShiftToSell(await store.rows('shifts'), userId: session0?.userId ?? '', branch: d.branch, features: d.features)) {
      if (!mounted) return;
      if (!await startShiftHere(context, ref, charging: true)) return _say('No sale without a shift: start your shift to charge.', error: true);
    }
    // sent to the cashier: how it is paid is asked there
    final method = send ? _asked : s.method ?? d.methods.first, ins = s.insured, t0 = s.totals(d.settings);
    final lines = asNow(s.lines, d); // Rx and controlled as the medicines are now
    final due = dueOf(ins, t0.total, d.settings);
    // what needs no question first: the kit's tick, the client, the member number, enough cash
    try {
      checkBasics(lines, Checkout(method: method, tendered: s.tendered, customerId: s.customerId, customerName: s.customerName, discount: s.discount, insured: ins, parts: _sale.partsOf(d)), t0, settings: d.settings);
      checkStock(lines, d.stock, branchId: d.branch);
    } on CartProblem catch (e) {
      return _say(e.message, error: true);
    }
    if (send && (s.points > 0 || s.voucher != null)) return _say('Points and vouchers are taken by the cashier: remove them, then send the sale.', error: true);
    // no cash amount typed: the pharmacy may require it, and a large sale is asked about once
    if (method.type == 'cash' && s.tendered == null && due > 0) {
      if (d.settings.raw['cashRequired'] == true) return _say('Type the cash the customer gave', error: true);
      if (largeCash(due, d.settings.raw)) {
        if (!mounted) return;
        final n = lines.length, items = lines.fold<double>(0, (a, l) => a + l.count);
        if (!await confirm(context, 'Take ${d.settings.money(due)} in cash?',
            'This is a large cash sale: $n line${n == 1 ? '' : 's'}, ${formatQty(items)} items. Check the quantities before you charge.', 'Cash received', focusCancel: true)) {
          return;
        }
      }
    }
    // step 20: the role's discount ceiling (a proforma's discount was set by whoever made the quotation)
    final maxDisc = maxDiscountOf((await store.rows('roles')).map(Role.fromRecord), session0?.role ?? '');
    if (!mounted) return;
    if (maxDisc != null && t0.discount > 0 && t0.subtotal > 0 && s.proforma == null && s.desk == null && t0.discount / t0.subtotal * 100 > maxDisc + 1e-9) {
      _say('Your role may give at most ${maxDisc % 1 == 0 ? maxDisc.toInt() : maxDisc}% discount (${d.settings.money((t0.subtotal * maxDisc / 100).floorToDouble())} on this sale)', error: true);
      return;
    }
    ControlledEntry? cd;
    var rx = false;
    // a token's prescriptions and warnings were checked by its dispenser
    final asked = rec(s.desk?['data']);
    if (s.desk != null) {
      rx = true;
      if (truthy(asked['cd'])) cd = ControlledEntry.fromJson(rec(asked['cd']));
    }
    if (s.desk != null && (cd != null || !lines.any((l) => l.controlled))) {
      // nothing to ask
    } else if (lines.any((l) => l.controlled)) {
      final scanned = s.scanned;
      cd = s.controlled ?? await askControlled(context, patient: scanned != null && scanned.patient.isNotEmpty ? scanned.patient : s.customerId == walkIn ? '' : s.customerName, idNo: d.customers.where((x) => x.id == s.customerId && x.id != walkIn).firstOrNull?.phone ?? '', prescriber: scanned?.prescriber ?? '',
          medicines: [for (final l in lines) if (l.controlled) '${l.name} × ${formatQty(l.qty)}'].join(', '));
      if (cd == null) return;
      _sale.register(cd);
    } else if (lines.any((l) => l.rx)) {
      rx = await confirm(context, 'Prescription-only medicine', 'Confirm that a valid prescription has been checked for the Rx items in this sale.', 'Prescription verified', focusCancel: true);
      if (!rx) return;
    }
    // a major allergy or interaction is sold only with a reason, which goes in the audit log
    ({List<String> findings, String reason})? safety;
    final who = d.customers.where((x) => x.id == s.customerId && x.id != walkIn).firstOrNull;
    final major = [
      for (final f in safetyCheck([for (final l in lines) l.id], d.products, customerName: who?.name ?? '', allergies: who?.allergies ?? '').findings)
        if (f.level == 'major') f.text,
    ];
    if (s.desk != null) {
      if (truthy(asked['safety'])) safety = (findings: [for (final x in (rec(asked['safety'])['findings'] as List? ?? const [])) '$x'], reason: '${rec(asked['safety'])['reason'] ?? ''}');
    } else if (major.isNotEmpty) {
      if (!mounted) return;
      if (!await confirm(context, 'Major allergy or interaction', '${major.join('\n')}\n\nSell anyway?', 'Sell anyway', danger: true, focusCancel: true) || !mounted) return;
      final why = await askReason(context, title: 'Why sell despite the warning?', message: 'This is written to the audit log with the sale.', yes: 'Confirm');
      if (why == null) return;
      safety = (findings: major, reason: why);
    }
    if (send) {
      try {
        final token = await _sale.sendToCashier(controlled: cd, safety: safety);
        if (mounted) await showTokenSlip(context, token, d.settings);
        _focusSearch();
      } on CartProblem catch (e) {
        _say(e.message, error: true);
      } catch (e) {
        _say('Not sent to the cashier. $e', error: true);
      }
      return;
    }
    // training mode: a practice receipt, nothing saved, no phone ever asked to pay
    if (training) {
      final rec = await _sale.practice(method: method.name, paid: due, tendered: s.tendered);
      if (!mounted) return;
      await showReceipt(context, rec, d.settings);
      _focusSearch();
      return;
    }
    final client = d.customers.where((x) => x.id == s.customerId && x.id != walkIn).firstOrNull;
    // step 8: a credit sale over the client's limit: Finance roles go on; others give a reason (audited, flagged)
    Map<String, Object?>? creditOver;
    {
      final over = await _sale.creditCheck();
      if (over != null) {
        final can = ref.read(permissionsProvider).value ?? const <String>{};
        final base = <String, Object?>{'limit': over.limit, 'owed': over.owed, 'adds': over.adds};
        if (can.contains('finance')) {
          creditOver = {...base, 'finance': true};
        } else {
          if (!mounted) return;
          String m(double v) => formatMoney(v, currency: d.settings.currency, decimals: d.settings.decimalPlaces);
          final why = await askCreditReason(context, client: s.customerName, owed: m(over.owed), adds: m(over.adds), limit: m(over.limit));
          if (why == null) return;
          creditOver = {...base, 'reason': why};
        }
      }
    }
    // Mobile Money: a payment already received is claimed for this sale first (another till may have recorded it);
    // otherwise the customer's phone is asked
    Map<String, Object?>? momo;
    String? saleId;
    final got = s.recover, payments = ref.read(momoOpenProvider.notifier);
    if (method.type == 'momo' && due > 0) {
      if (got != null) {
        if (due.round() != num0(got['amount']).round()) {
          return _say('This sale comes to ${d.settings.money(due)} but the payment received was ${d.settings.money(num0(got['amount']))}. Make the sale match the payment, or mark the payment handled instead.', error: true);
        }
        saleId = '${got['saleId']}';
        try {
          await payments.claim(got, saleId);
        } catch (e) {
          return _say('$e', error: true);
        }
        momo = {'provider': got['provider'], 'phone': got['phone'], 'ref': got['ref'], 'txid': got['txid'] ?? '', 'recovered': true};
      } else {
        if (!mounted) return;
        final device = await SyncConfig.load(ref.read(appDatabaseProvider));
        if (!mounted) return;
        momo = await askMomo(
          context,
          total: due, // the client's part of an insured sale
          amount: formatMoney(due, currency: d.settings.currency),
          phone: client?.phone ?? '',
          // the basket goes with the request: if this till closes after the customer approves, any till can record it
          basket: {...s.toSnapshot(), 'branchId': d.branch, 'mode': widget.wholesale ? 'wholesale' : 'retail'},
          deviceId: device.deviceId,
        );
        if (momo == null) return;
        saleId = uid();
      }
    }
    final confirmed = momo != null && momo['manual'] != true;
    Map<String, Object?> sale;
    while (true) {
      try {
        sale = await _sale.complete(controlled: cd, momo: momo, rxChecked: rx, creditOver: creditOver, safety: safety, saleId: saleId);
        break;
      } catch (e) {
        final why = e is CartProblem ? e.message : 'The sale was NOT recorded. $e';
        // the customer has paid: offer to save it again, never a second charge to the phone
        if (confirmed && got == null && mounted) {
          if (await askSaveAgain(context, momo: momo, why: why)) continue;
          return;
        }
        return _say(why, error: true); // the sale stays on the screen to charge again
      }
    }
    if (confirmed) {
      final link = {'provider': momo['provider'], 'ref': momo['ref'], 'saleId': sale['id'], 'saleNumber': sale['number']};
      unawaited(payments.link(link).then((said) {
        if (said != null) _say(said, error: true);
      }));
    }
    if (got != null && confirmed) {
      payments.done(got);
      await store.update((x) => x.audit(session0?.userName ?? '', 'Mobile Money payment recorded later',
          '${sale['number']}: ${momoName(got['provider'])} ${d.settings.money(num0(got['amount']))} from ${got['phone']}, paid ${showDateTime('${got['createdAt']}')}${truthy(got['txid']) ? ', transaction ${got['txid']}' : ''}', d.branch));
    }
    ref.read(efrisQueueProvider.notifier).kick(); // the receipt gets its fiscal number
    if (_clientSees) ref.read(secondScreenProvider.notifier).show(displayDone(sale, d.settings));
    if (!mounted) return;
    await showReceipt(context, sale, d.settings, phone: client?.phone ?? '', autoPrint: d.settings.autoPrint, cash: sale['payment'] == 'Cash' && sale['training'] != true && recs(sale['payments']).isEmpty);
    if (!mounted) return;
    if (_saleSheet case final sheet? when sheet.mounted) Navigator.pop(sheet);
    _reorderNote(d, sale);
    _focusSearch();
  }

  /// A quiet note when this sale took a medicine down to its reorder level (it is on the reorder list now).
  void _reorderNote(PharmacyData before, Map<String, Object?> sale) {
    if (!(ref.read(permissionsProvider).value ?? const <String>{}).contains('stock.receive') || before.features['reorder'] == false) return;
    final names = <String>[];
    for (final i in recs(sale['items'])) {
      final p = before.byId['${i['id']}'];
      if (p == null) continue;
      final level = reorderAt(p.raw, before.branch), had = before.stockOf(p.id);
      if (level > 0 && had > level && had - num0(i['qty']) <= level) names.add(p.name);
    }
    if (names.isEmpty) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
        content: Text('${names.join(', ')} ${names.length == 1 ? 'is' : 'are'} now at the reorder level: on the reorder list.'),
        duration: const Duration(seconds: 6),
        action: SnackBarAction(label: 'Open the list', onPressed: () => context.go('/reorder')),
      ));
  }

  /// A second screen is connected and the till shows the sale on it.
  bool get _clientSees => ref.read(secondScreenProvider) && ref.read(deviceValueProvider(customerScreenKey)).value == '1';

  void _showClient() {
    final d = ref.read(pharmacyProvider).value;
    if (d != null && _clientSees) ref.read(secondScreenProvider.notifier).show(displayMessage(ref.read(saleControllerProvider(widget.wholesale)), d.settings, parts: _sale.partsOf(d)));
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _focusSearch());
  }

  @override
  void dispose() {
    blankCounts.remove(widget.wholesale);
    _searchTimer?.cancel();
    _wordsTimer?.cancel();
    _charging.dispose();
    _search.dispose();
    _searchFocus.dispose();
    _pageFocus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ScanCatcher(onScan: _onScan, child: _page(context));

  Widget _page(BuildContext context) {
    final data = ref.watch(pharmacyProvider);
    // a short-expiry offer ends when the line takes stock that keeps longer
    ref.listen(saleControllerProvider(widget.wholesale), (_, _) => _endOffers());
    ref.listen(pharmacyProvider, (_, _) => _endOffers());
    // the customer display in another browser window follows this till's sale
    ref.listen(saleControllerProvider(widget.wholesale), (_, _) => _showClient());
    ref.listen(secondScreenProvider, (_, _) => _showClient());
    ref.listen(deviceValueProvider(customerScreenKey), (_, _) => _showClient());
    return data.when(
      skipLoadingOnReload: true, // a sync refreshing the data keeps the till (and the sale on it) on screen
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Center(child: Text('Could not open the pharmacy on this device: $e')),
      data: (all) {
        final desk = ref.watch(deskProvider), token = ref.watch(saleControllerProvider(widget.wholesale).select((s) => s.desk));
        final d = desk.on ? lessTokens(all, desk.lists.waiting, '${token?['id'] ?? ''}') : all;
        _prepareWords(d.products);
        final favs = _favs(ref.watch(deviceValueProvider('pos-favs')).value);
        // a typed search looks through every medicine (an out-of-stock one is found and says so); before typing, the
        // list follows the chip, A–Z
        final pool = filterProducts(d, _view, favs: favs);
        final searchPool = _view == 'instock' ? d.products : pool;
        final results = _view == 'kits'
            ? const <Product>[]
            : _q.trim().isEmpty
            ? pool.take(120).toList() // in the order of the medicine list, which is by name
            : searchProducts(searchPool, _q, stockOf: (p) => d.stockOf(p.id)).take(120).toList();
        // 1.10 kits first (all, in stock and the Kits filter), matched by name, what they hold or their barcode
        final ql = _q.trim().toLowerCase();
        final kits = _view == '' || _view == 'instock' || _view == 'kits'
            ? [
                for (final k in d.tillKits)
                  if ((ql.isEmpty || '${k.name} ${k.contents} ${k.barcode}'.toLowerCase().contains(ql)) && (_view != 'instock' || ql.isNotEmpty || k.stock > 0)) k,
              ]
            : const <KitView>[];
        final wide = windowClass(context) == WindowClass.expanded;
        final productPanel = _ProductPanel(
          wholesale: widget.wholesale,
          data: d,
          results: results,
          controller: _search,
          focus: _searchFocus,
          onChanged: _searchChanged,
          onSubmit: _submitNow = () {
            // Enter acts on what is typed now, not on the last (debounced) filter
            _searchTimer?.cancel();
            final q = _search.text;
            if (q == _q) {
              _submitSearch(d, results);
              return;
            }
            setState(() {
              _q = q;
              _active = 0;
            });
            _submitSearch(
                d, _view == 'kits' || q.trim().isEmpty ? const <Product>[] : searchProducts(searchPool, q, stockOf: (p) => d.stockOf(p.id)).take(120).toList());
          },
          onPick: _add,
          query: _q.trim(),
          active: _keys ? _active : -1,
          onAcross: (n) => _across = n,
          onAsked: () => _noteMissed(name: _q.trim()),
          kits: kits,
          onKit: (k) => _addKit(d, k),
          view: _view,
          favs: favs,
          categories: categoriesOf(d.products),
          onView: (v) => setState(() {
            _view = v;
            _active = 0;
          }),
          onStar: (p) => _toggleFav(favs, p.id),
          onCommand: () => _openCommandBar(d),
          onRx: d.features['ai'] == false || ref.watch(saleControllerProvider(widget.wholesale).select((x) => x.desk != null)) ? null : () => _scanRx(context, ref, wholesale: widget.wholesale),
          onCamera: canScan
              ? () async {
                  await scanWithCamera(context, title: 'Scan items into the sale', onCode: (code) async {
                    final d = await _sale.tillData();
                    final g = parseGs1(code);
                    if (g != null) return _scanPack(d, g);
                    final slip = asSlipCode(code);
                    if (slip.isNotEmpty && await _openSlip(d, slip)) return Scanned('Slip $slip');
                    final kc = d.tillKits.where((k) => k.barcode.isNotEmpty && k.barcode == code).firstOrNull;
                    final p = kc == null ? d.byBarcode[code] : null;
                    if (kc == null && p == null) return Scanned.none(code);
                    ref.read(lastScanProvider.notifier).now();
                    if (kc != null) {
                      await _addKit(d, kc);
                      return Scanned('${kc.name} added');
                    }
                    return await _add(p!) ? Scanned('${p.name} added') : Scanned.no('${p.name} was not added');
                  });
                  _focusSearch();
                }
              : null,
        );
        final touch = Theme.of(context).platform == TargetPlatform.android;
        final products = LayoutBuilder(builder: (context, room) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          // the first visit: a tip; the 5-step tour only when asked for (the tip, or the till's menu)
          if (MediaQuery.sizeOf(context).height >= 480 || ref.watch(tourOpenProvider) == 'pos') Padding(
            padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
            child: PageTour(id: 'pos', steps: const [
              ('Find or scan', 'Type a medicine\'s name, or scan its barcode: it goes straight on the sale.'),
              ('The client', 'Choose the client for loyalty, credit, allergies and their history. Walk-in is fine too.'),
              ('How they pay', 'Pick Cash, Mobile Money, Card… For cash, type what they give you to see the change.'),
              ('Charge', 'Charge (F9) records the sale and takes it from stock. The receipt comes next.'),
              ('Hold', 'Serving someone else? Hold this sale (Alt+H) and pick it up again from its tab.'),
            // only where it leaves room for the medicines: not once one is searched, nor over an open keyboard on a small phone
            ], otherwise: Visibility(visible: _q.trim().isEmpty && room.maxHeight >= 340, maintainState: true, child: PageTip(
              id: 'pos',
              tour: 'Show me the till, step by step',
              title: 'Selling quickly',
              text: touch
                  ? 'Tap a medicine to add it. The sale waits at the bottom with the total and Charge; tap it to see the lines. The camera button scans barcodes.'
                  : 'Type or scan to add, ↑↓ and Enter to pick. Alt+H holds a sale while you serve the next customer, F9 charges. Press ? for every shortcut.',
            ))),
          ),
          // a token open on a wide screen: the sale beside the list says so
          if (desk.on && !ref.watch(tillTrainingProvider) && (token == null || !wide))
            DeskStrip(settings: d.settings, mayPay: (ref.watch(permissionsProvider).value ?? const <String>{}).contains('pos.pay'), open: token, onOpen: _openToken, onBack: _tokenBack),
          if (!ref.watch(tillTrainingProvider) && d.methods.any((m) => m.type == 'momo')) MomoBanner(settings: d.settings, onLoad: _loadPayment),
          Expanded(child: productPanel),
        ]));
        final hasStrip = wide && d.settings.clientCapture != 'off';
        // 1.14.0: one place to choose the client: with the client strip on screen the sale panel has no second picker
        final sale = _SalePanel(wholesale: widget.wholesale, data: d, onCharge: _charge, charging: _charging, onError: (m) => _say(m, error: true), onHold: _hold, clientStrip: hasStrip,
            deskOn: desk.on, onSend: () => _charge(send: true), onPayHere: _payHere, onTokenBack: _tokenBack);
        final client = hasStrip
            ? _ClientStrip(wholesale: widget.wholesale, data: d, focus: _clientFocus, onDone: _focusSearch)
            : null;
        final till = Focus(
          canRequestFocus: false,
          // "?" opens the shortcuts, except while typing
          onKeyEvent: (_, e) {
            if (e is KeyDownEvent && e.character == '?' && FocusManager.instance.primaryFocus?.context?.widget is! EditableText) {
              showKeyboardHelp(context);
              return KeyEventResult.handled;
            }
            final moved = _searchKey(e, results.length);
            return moved == KeyEventResult.handled ? moved : _lineKey(e);
          },
          child: CallbackShortcuts(
            bindings: {
              const SingleActivator(LogicalKeyboardKey.f1): () => showKeyboardHelp(context),
              const SingleActivator(LogicalKeyboardKey.arrowRight, alt: true): () => _switchHeld(1),
              const SingleActivator(LogicalKeyboardKey.arrowLeft, alt: true): () => _switchHeld(-1),
              const SingleActivator(LogicalKeyboardKey.f8): _searchFocus.requestFocus,
              const SingleActivator(LogicalKeyboardKey.f9): _charge,
              const SingleActivator(LogicalKeyboardKey.enter, control: true): _charge,
              const SingleActivator(LogicalKeyboardKey.keyH, alt: true): _hold,
              const SingleActivator(LogicalKeyboardKey.keyC, alt: true): _clientFocus.requestFocus,
              const SingleActivator(LogicalKeyboardKey.keyD, alt: true): _discountKey,
              const SingleActivator(LogicalKeyboardKey.keyR, alt: true): _lastReceipt,
              const SingleActivator(LogicalKeyboardKey.f10): _proformaKey,
              const SingleActivator(LogicalKeyboardKey.arrowUp, alt: true): () => _moveCursor(-1),
              const SingleActivator(LogicalKeyboardKey.arrowDown, alt: true): () => _moveCursor(1),
              for (final (i, k) in const [
                LogicalKeyboardKey.digit1, LogicalKeyboardKey.digit2, LogicalKeyboardKey.digit3, LogicalKeyboardKey.digit4, LogicalKeyboardKey.digit5,
                LogicalKeyboardKey.digit6, LogicalKeyboardKey.digit7, LogicalKeyboardKey.digit8, LogicalKeyboardKey.digit9,
              ].indexed)
                SingleActivator(k, alt: true): () => _methodKey(i + 1),
            },
            // inside the shortcuts, so a tablet's keyboard works before anything is tapped
            child: Focus(focusNode: _pageFocus, autofocus: true, child: wide
                // the sale panel's width is dragged on the handle beside it (kept on this device)
                ? ResizableSplit(
                    storeKey: 'pos-sale-w',
                    initial: tokensOf(context).splitPane ? 520 : 460,
                    leftMin: 360,
                    left: client == null ? products : Column(children: [client, Expanded(child: products)]),
                    right: sale,
                  )
                // a phone held sideways: the sale stays beside the medicines (src/styles/pro.css), so no bar opens it
                : MediaQuery.sizeOf(context).height <= 520 && MediaQuery.sizeOf(context).width >= 600
                ? Row(key: const Key('till-sideways'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Expanded(flex: 54, child: products),
                    const VerticalDivider(width: 1),
                    Expanded(
                      flex: 46,
                      // on a low screen the whole sale scrolls, so its total and Charge stay under it
                      child: MediaQuery.sizeOf(context).height < 480
                          ? Column(children: [
                              Expanded(child: sale),
                              _SaleBar(wholesale: widget.wholesale, data: d, onDesk: desk.on && !ref.watch(tillTrainingProvider) ? () => _charge(send: true) : null, onCharge: _charge, send: _mustSend(d, ref.watch(saleControllerProvider(widget.wholesale)))),
                            ])
                          : sale,
                    ),
                  ])
                : Column(
                    children: [
                      Expanded(child: products),
                      _SaleBar(wholesale: widget.wholesale, data: d, onDesk: desk.on && !ref.watch(tillTrainingProvider) ? () => _charge(send: true) : null, open: () => _openSale(sale), onCharge: _charge, send: _mustSend(d, ref.watch(saleControllerProvider(widget.wholesale)))),
                    ],
                  )),
          ),
        );
        // the F-key legend under the till on a computer (src/components/FKeyBar.jsx; fkey_bar.dart)
        if (touch || !wide || ref.watch(deviceValueProvider('pos-fkeys')).value == 'off') return till;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Expanded(child: till),
          FKeyBar(
            items: fkeyItems(can: (x) => (ref.read(permissionsProvider).value ?? const <String>{}).contains(x), keys: ref.watch(keyMapProvider), features: ref.watch(pharmacyProvider).value?.features ?? const {}, wholesale: widget.wholesale),
            onGo: (to) => context.go(to),
            onRun: (a) => switch (a) { 'search' => _searchFocus.requestFocus(), 'charge' => _charge(), 'proforma' => _proformaKey(), _ => showKeyboardHelp(context) },
            onHide: () => ref.read(deviceValueProvider('pos-fkeys').notifier).set('off'),
          ),
        ]);
      },
    );
  }

  final _clientFocus = FocusNode();

  Future<void> _openCommandBar(PharmacyData d) async {
    final pay = await showAppDialog<bool>(
      context: context,
      builder: (_) => _CommandBar(wholesale: widget.wholesale, data: d, onAdd: _add),
    );
    if (pay == true) await _charge();
    _focusSearch();
  }

  static Set<String> _favs(String? raw) {
    try {
      return raw == null ? <String>{} : {for (final x in jsonDecode(raw) as List) '$x'};
    } catch (_) {
      return <String>{};
    }
  }

  Future<void> _toggleFav(Set<String> favs, String id) async {
    final next = favs.contains(id) ? ({...favs}..remove(id)) : {...favs, id};
    await ref.read(deviceValueProvider('pos-favs').notifier).set(jsonEncode([...next]));
  }

  /// Phones: the sale as a docked sheet dragged up and down by its handle (DraggableScrollableSheet), 90 % high when
  /// opened, down to 45 % to see the medicines behind it, or swiped away; lines swipe left to remove.
  /// A finished sale closes it: the next one starts at the medicines.
  BuildContext? _saleSheet;
  void _openSale(Widget sale) => showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    showDragHandle: false, // it has its own, below
    builder: (sheet) {
      _saleSheet = sheet;
      return DraggableScrollableSheet(
      expand: false,
      initialChildSize: .9,
      minChildSize: .45,
      maxChildSize: .97,
      snap: true,
      snapSizes: const [.45, .9],
      builder: (ctx, scroll) => ClipRRect(
        borderRadius: const BorderRadius.vertical(top: Radius.circular(kBentoRadiusLarge)),
        child: Material(
          color: Theme.of(ctx).colorScheme.surface,
          child: Column(children: [
            // the handle: dragging here moves the sheet (the lines below keep their own scrolling)
            SingleChildScrollView(
              controller: scroll,
              child: SizedBox(
                height: 28,
                width: double.infinity,
                child: Center(child: Container(width: 40, height: 5, decoration: BoxDecoration(color: Theme.of(ctx).colorScheme.outline, borderRadius: BorderRadius.circular(3)))),
              ),
            ),
            Expanded(child: Semantics(container: true, explicitChildNodes: true, label: 'Current sale', child: sale)),
          ]),
        ),
      ),
    );
    },
  ).whenComplete(() => _saleSheet = null);
}

/// The payment method of a sale sent to the cashier: asked there.
const _asked = PaymentMethod(id: 'desk', type: 'desk');

/// Quantity boxes left empty on each till (retail / wholesale): Charge asks for the number, it never guesses.
final blankCounts = <bool, Set<String>>{};

/// Wide screens: find the client by name or phone (Alt+C), with their loyalty and balance.
class _ClientStrip extends ConsumerStatefulWidget {
  const _ClientStrip({required this.wholesale, required this.data, required this.focus, required this.onDone});
  final bool wholesale;
  final PharmacyData data;
  final FocusNode focus;
  final VoidCallback onDone;
  @override
  ConsumerState<_ClientStrip> createState() => _ClientStripState();
}

class _ClientStripState extends ConsumerState<_ClientStrip> {
  final _q = TextEditingController();

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  void _pick(String id, String name) {
    ref.read(saleControllerProvider(widget.wholesale).notifier).customer(id, name);
    _q.clear();
    setState(() {});
    widget.onDone();
  }

  @override
  Widget build(BuildContext context) {
    final th = Theme.of(context);
    final s = ref.watch(saleControllerProvider(widget.wholesale));
    final d = widget.data;
    final q = _q.text.trim().toLowerCase();
    final digits = q.replaceAll(RegExp(r'\D'), '');
    final found = q.isEmpty
        ? d.customers.take(0).toList()
        : d.customers
            .where((c) => c.id != walkIn && (c.name.toLowerCase().contains(q) || (digits.length >= 3 && c.phone.replaceAll(RegExp(r'\D'), '').contains(digits))))
            .take(6)
            .toList();
    final c = d.customers.where((x) => x.id == s.customerId && x.id != walkIn).firstOrNull;
    final badges = c == null ? const <(bool, String)>[] : ref.watch(clientBadgesProvider(c.id)).value ?? const <(bool, String)>[];
    return Card(
      margin: const EdgeInsets.fromLTRB(12, 12, 0, 0),
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            const Icon(Icons.people_outline, size: 18),
            const SizedBox(width: 6),
            Text('Client', style: th.textTheme.titleSmall),
            const SizedBox(width: 12),
            Expanded(
              child: TextField(
                key: const Key('find-client'),
                controller: _q,
                focusNode: widget.focus,
                onChanged: (_) => setState(() {}),
                onSubmitted: (_) => found.isEmpty ? null : _pick(found.first.id, found.first.name),
                decoration: InputDecoration(isDense: true, prefixIcon: const Icon(Icons.search, size: 18), hintText: windowClass(context) == WindowClass.compact ? 'Find client: name or phone' : 'Find client: name or phone  (Alt+C)'),
              ),
            ),
          ]),
          for (final x in found)
            ListTile(dense: true, title: Text(x.name), subtitle: x.phone.isEmpty ? null : Text(x.phone), onTap: () => _pick(x.id, x.name)),
          if (q.isNotEmpty && found.isEmpty) Text('No client matches “${_q.text.trim()}”', style: th.textTheme.bodySmall),
          const SizedBox(height: 6),
          Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 8, runSpacing: 4, children: [
            Text(c?.name ?? 'Walk-in customer', style: const TextStyle(fontWeight: FontWeight.w700)),
            if (c != null && c.phone.isNotEmpty) Text(c.phone, style: th.textTheme.bodySmall),
            for (final (warn, text) in badges)
              Chip(label: Text(text), backgroundColor: warn ? context.tones.warnSoft : null, visualDensity: VisualDensity.compact),
            if (c != null && c.allergies.isNotEmpty) Chip(label: Text('Allergies: ${c.allergies}'), backgroundColor: th.colorScheme.errorContainer, visualDensity: VisualDensity.compact),
            if (c != null) TextButton(onPressed: () => _pick(walkIn, 'Walk-in Customer'), child: const Text('Back to walk-in')),
            // 1.14.0: the one place to choose the client on this layout, so adding a new one is here too
            if ((ref.watch(permissionsProvider).value ?? const <String>{}).contains('customers'))
              TextButton.icon(
                key: const Key('strip-add-client'),
                icon: const Icon(Icons.person_add_alt, size: 18),
                label: const Text('New client'),
                onPressed: () async {
                  final rec = await askNewClient(context);
                  if (rec == null) return;
                  final saved = await ref.read(recordStoreProvider).update((d) => d.put('customers', rec));
                  _pick(saved['id'] as String, saved['name'] as String);
                },
              ),
          ]),
        ]),
      ),
    );
  }
}

/// The command bar (Till options): a command for a numbered line, or a medicine's name to add it. Pops true to charge.
class _CommandBar extends ConsumerStatefulWidget {
  const _CommandBar({required this.wholesale, required this.data, required this.onAdd});
  final bool wholesale;
  final PharmacyData data;
  final Future<bool> Function(Product) onAdd;
  @override
  ConsumerState<_CommandBar> createState() => _CommandBarState();
}

class _CommandBarState extends ConsumerState<_CommandBar> {
  final _text = TextEditingController();
  final _focus = FocusNode();
  String _msg = '';
  int _hi = 0;

  bool get _isCmd => RegExp(r'^([+-]\s?qty|qty|void|disc|hold|pay|checkout|charge)\b', caseSensitive: false).hasMatch(_text.text.trim());

  List<Product> get _found => !_isCmd && _text.text.trim().length >= 2
      ? searchProducts(widget.data.products, _text.text, stockOf: (p) => widget.data.stockOf(p.id)).where((p) => widget.data.stockOf(p.id) > 0).take(6).toList()
      : const [];

  Future<void> _go() async {
    final found = _found;
    if (!_isCmd && found.isNotEmpty) {
      final p = found[_hi.clamp(0, found.length - 1)];
      final added = await widget.onAdd(p);
      if (!mounted) return;
      setState(() {
        _text.clear();
        _msg = added ? 'Added ${p.name}' : '';
      });
    } else {
      final can = ref.read(permissionsProvider).value ?? const <String>{};
      final r = await ref.read(saleControllerProvider(widget.wholesale).notifier).command(_text.text, canEditPrice: can.contains('pos.price_edit'), canDiscount: can.contains('pos.discount'));
      if (!mounted) return;
      if (r.pay) return Navigator.pop(context, true);
      setState(() {
        _msg = r.error ?? 'Done';
        if (r.error == null) _text.clear();
      });
    }
    _focus.requestFocus();
  }

  @override
  void dispose() {
    _text.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final th = Theme.of(context);
    final s = ref.watch(saleControllerProvider(widget.wholesale));
    final found = _found;
    final good = _msg.startsWith('Done') || _msg.startsWith('Added');
    return Dialog(
      alignment: Alignment.topCenter,
      insetPadding: const EdgeInsets.only(top: 80, left: 24, right: 24),
      child: SizedBox(
        width: 600,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: CallbackShortcuts(
            bindings: {
              const SingleActivator(LogicalKeyboardKey.arrowDown): () => setState(() => _hi = (_hi + 1).clamp(0, found.isEmpty ? 0 : found.length - 1)),
              const SingleActivator(LogicalKeyboardKey.arrowUp): () => setState(() => _hi = (_hi - 1).clamp(0, found.isEmpty ? 0 : found.length - 1)),
            },
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              TextField(
                key: const Key('command-bar'),
                controller: _text,
                focusNode: _focus,
                autofocus: true,
                onChanged: (_) => setState(() {
                  _msg = '';
                  _hi = 0;
                }),
                onSubmitted: (_) => _go(),
                decoration: const InputDecoration(prefixIcon: Icon(Icons.keyboard_command_key), hintText: '+qty 2 · void 2 · disc 2 10 · disc 10 · hold · pay · or a medicine', suffixText: 'Esc'),
              ),
              for (var i = 0; i < found.length; i++)
                ListTile(
                  dense: true,
                  selected: i == _hi,
                  title: Text(found[i].name),
                  trailing: Text('${widget.data.settings.money(priceOf(found[i], wholesale: widget.wholesale, settings: widget.data.settings.raw, branchId: widget.data.branch))} · ${formatQty(widget.data.stockOf(found[i].id))} in stock'),
                  onTap: () {
                    _hi = i;
                    _go();
                  },
                ),
              if (_msg.isNotEmpty)
                Padding(padding: const EdgeInsets.only(top: 8), child: Text(_msg, style: TextStyle(color: good ? context.tones.ok : th.colorScheme.error))),
              const SizedBox(height: 8),
              Wrap(spacing: 12, runSpacing: 4, children: [
                if (s.lines.isEmpty) Text("No lines yet: type a medicine's name to add one.", style: th.textTheme.bodySmall),
                for (var i = 0; i < s.lines.length; i++)
                  Text('${i + 1}  ${s.lines[i].name} × ${s.lines[i].pack != null ? '${formatQty(s.lines[i].count)} ${s.lines[i].pack!.name.toLowerCase()}' : formatQty(s.lines[i].qty)}'),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}

/// This person's held sales at this branch for this till, oldest first (everyone's are in Sales History).
List<Draft> heldSales(PharmacyData d, bool wholesale, String userId) =>
    d.drafts.where((x) => x.kind == 'sale' && x.userId == userId && (x.mode.isEmpty ? 'retail' : x.mode) == (wholesale ? 'wholesale' : 'retail')).toList()
      ..sort((a, b) => a.order.compareTo(b.order));

/// A held sale's name on its tab: the one given to it, else the client's first name, else its first medicine.
String heldLabel(Draft h, PharmacyData d) {
  final data = h.data ?? const {}, own = '${data['label'] ?? ''}';
  if (own.isNotEmpty) return own;
  final c = d.customers.where((x) => x.id == data['customerId'] && x.id != walkIn).firstOrNull;
  if (c != null && c.name.trim().isNotEmpty) return c.name.trim().split(RegExp(r'\s+')).first;
  final cart = data['cart'], first = cart is List && cart.isNotEmpty && cart.first is Map ? '${(cart.first as Map)['name'] ?? ''}'.trim() : '';
  return first.isEmpty ? 'Sale' : first.split(RegExp(r'\s+')).take(2).join(' ');
}

/// The medicines sold most recently at [branch]: the first 40 distinct, newest first (React: Recent filter).
List<String> recentIds(List<Map<String, Object?>> sales, String branch) {
  final list = sales.map(Sale.fromRecord).where((s) => s.branchId == branch && s.status != 'Refunded').toList()..sort((a, b) => b.date.compareTo(a.date));
  final out = <String>[];
  for (final s in list) {
    for (final i in s.items) {
      if (!out.contains(i.id)) out.add(i.id);
      if (out.length >= 40) return out;
    }
  }
  return out;
}

/// Up to 14 categories, as the till's filter chips.
List<String> categoriesOf(List<Product> products) {
  final out = <String>[];
  for (final p in products) {
    final c = p.category.trim();
    if (c.isNotEmpty && !out.contains(c)) out.add(c);
    if (out.length >= 14) break;
  }
  return out;
}

List<Product> filterProducts(PharmacyData d, String view, {required Set<String> favs}) {
  if (view == 'instock') return d.products.where((p) => d.stockOf(p.id) > 0).toList();
  if (view == 'fav') return d.products.where((p) => favs.contains(p.id)).toList();
  if (view.startsWith('cat:')) return d.products.where((p) => p.category.trim() == view.substring(4)).toList();
  return d.products;
}

class _ProductPanel extends StatelessWidget {
  const _ProductPanel({
    required this.wholesale,
    required this.data,
    required this.results,
    required this.controller,
    required this.focus,
    required this.onChanged,
    required this.onSubmit,
    required this.onPick,
    this.onCamera,
    this.onRx,
    this.view = '',
    this.favs = const {},
    this.categories = const [],
    this.onView,
    this.onStar,
    this.onCommand,
    this.query = '',
    this.active = -1,
    this.onAcross,
    this.onAsked,
    this.kits = const [],
    this.onKit,
  });
  /// 1.10 kits shown first on the till (core/rules/kits.dart), and what a tap on one does
  final List<KitView> kits;
  final ValueChanged<KitView>? onKit;
  /// what is typed, the medicine chosen with the arrow keys (-1: none, a touch screen), and how many stand side by side
  final String query;
  final int active;
  final ValueChanged<int>? onAcross;
  /// nothing matched: note that a customer asked for it
  final VoidCallback? onAsked;
  final VoidCallback? onCommand;
  final String view;
  final Set<String> favs;
  final List<String> categories;
  final ValueChanged<String>? onView;
  final ValueChanged<Product>? onStar;

  final bool wholesale;
  final PharmacyData data;
  final List<Product> results;
  final TextEditingController controller;
  final FocusNode focus;
  final ValueChanged<String> onChanged;
  final VoidCallback onSubmit;
  final ValueChanged<Product> onPick;
  final VoidCallback? onCamera;
  /// scan a prescription: its medicines go on the sale for a person to check
  final VoidCallback? onRx;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = data.settings;
    final phone = windowClass(context) == WindowClass.compact;
    return LayoutBuilder(builder: (context, _) {
    // a phone held sideways, a small one with the keyboard open, or large text: the medicines get the room
    final screen = View.of(context), keyboard = screen.viewInsets.bottom / screen.devicePixelRatio;
    final short = (MediaQuery.sizeOf(context).height - keyboard) / math.max(1, MediaQuery.textScalerOf(context).scale(1)) < 480;
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: 12, vertical: short ? 4 : 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!short) Row(
            children: [
              Expanded(
                child: Text(
                  wholesale ? 'Wholesale' : 'Point of sale',
                  overflow: TextOverflow.ellipsis,
                  style: t.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
              // with large text in a narrow panel the count and the layout menu shrink instead of running off the side;
              // on a phone (1.14.0) the count and the second-screen button make way so the title is not cut off
              if (!phone) Text('${data.products.length} medicines', maxLines: 1, style: t.textTheme.bodySmall),
              _TillOptions(onCommand: onCommand),
            ],
          ),
          Consumer(builder: (context, ref, _) => !ref.watch(tillTrainingProvider)
              ? const SizedBox.shrink()
              : Container(
                  key: const Key('training-banner'),
                  margin: const EdgeInsets.only(top: 8),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(color: context.tones.warnSoft, borderRadius: BorderRadius.circular(12), border: Border.all(color: context.tones.warn, width: 1.5)),
                  child: Row(children: [
                    Icon(Icons.school_outlined, size: 18, color: context.tones.warn),
                    const SizedBox(width: 8),
                    Expanded(child: Text('Training mode · practice only: nothing is saved (no sale, stock, money or sync)', style: TextStyle(color: context.tones.warn, fontWeight: FontWeight.w600))),
                    TextButton(onPressed: () => ref.read(tillTrainingProvider.notifier).set(false), child: const Text('Stop training')),
                  ]),
                )),
          if (!short) const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: controller,
                  focusNode: focus,
                  onChanged: onChanged,
                  onSubmitted: (_) => onSubmit(),
                  // the keyboard shortcut only where there is a keyboard-sized screen (1.14.0: not on phones)
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.search),
                    hintText: windowClass(context) == WindowClass.compact ? 'Search medicine or scan barcode…' : 'Search medicine or scan barcode…  (F8)',
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
              if (onCamera != null) ...[
                const SizedBox(width: 8),
                IconButton.filledTonal(onPressed: onCamera, icon: const Icon(Icons.qr_code_scanner), tooltip: 'Scan with the camera'),
              ],
              if (onRx != null) ...[
                const SizedBox(width: 4),
                IconButton.filledTonal(key: const Key('scan-rx'), onPressed: onRx, icon: const Icon(Icons.document_scanner_outlined), tooltip: 'Scan Prescription (Rx)'),
              ],
              if (short) _TillOptions(onCommand: onCommand),
            ],
          ),
          const SizedBox(height: 8),
          SizedBox(
            height: chipRowHeight(context),
            child: ListView(
              key: const Key('pos-filters'),
              scrollDirection: Axis.horizontal,
              children: [
                for (final (v, label) in [
                  ('instock', 'In stock'),
                  ('', 'All'),
                  ('fav', 'Favourites'),
                  if (data.tillKits.isNotEmpty) ('kits', 'Kits'),
                  for (final c in categories) ('cat:$c', c),
                ])
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      avatar: v == 'fav' && view != v ? Icon(Icons.star_rounded, size: 18, color: context.tones.warn) : null,
                      label: Text(label),
                      selected: view == v,
                      onSelected: (on) => onView?.call(on ? v : ''), // a chosen one pressed again shows all (1.62)
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: results.isEmpty && kits.isEmpty
                ? Center(
                    child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(
                        query.isNotEmpty
                            ? 'No medicine matches “$query”'
                            : view == 'fav'
                            ? 'No favourites yet. Tap the star on a medicine to keep it here.'
                            : view == 'instock'
                            ? 'Nothing in stock here yet'
                            : 'No medicines here',
                        textAlign: TextAlign.center,
                      ),
                      if (query.length > 2 && !RegExp(r'^\d{6,}$').hasMatch(query)) TextButton(key: const Key('note-asked'), onPressed: onAsked, child: const Text('Customer asked for it? Note it')),
                    ])),
                  )
                : CustomScrollView(slivers: [
                    if (kits.isNotEmpty)
                      SliverPadding(
                        padding: EdgeInsets.only(bottom: tokensOf(context).gap),
                        sliver: SliverGrid.builder(
                          gridDelegate: SliverGridDelegateWithMaxCrossAxisExtent(
                            maxCrossAxisExtent: MediaQuery.textScalerOf(context).scale(250),
                            mainAxisExtent: MediaQuery.textScalerOf(context).scale(142),
                            crossAxisSpacing: tokensOf(context).gap, mainAxisSpacing: tokensOf(context).gap),
                          itemCount: kits.length,
                          itemBuilder: (_, i) => _KitTile(v: kits[i], wholesale: wholesale, settings: s, onTap: onKit),
                        ),
                      ),
                    SliverLayoutBuilder(builder: (context, box) {
                    final widest = MediaQuery.textScalerOf(context).scale(lookOf(context).medicine == MedicineStyle.shelf ? 520 : tokensOf(context).tileWidth);
                    onAcross?.call((box.crossAxisExtent / (widest + tokensOf(context).gap)).ceil().clamp(1, 20));
                    return SliverGrid.builder(
                    key: const Key('till-list'),
                    // taller cards when the phone's text size is larger (accessibility), so nothing is cut off; their
                    // size and spacing come from the look (look.dart)
                    gridDelegate: SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: widest,
                      mainAxisExtent: MediaQuery.textScalerOf(context).scale(lookOf(context).medicine == MedicineStyle.shelf ? 84 : tokensOf(context).tileHeight + 32 + 20),
                      crossAxisSpacing: tokensOf(context).gap,
                      mainAxisSpacing: tokensOf(context).gap,
                    ),
                    itemCount: results.length,
                    itemBuilder: (_, i) {
                      final p = results[i];
                      final stock = data.stockOf(p.id);
                      final level = reorderAt(p.raw, data.branch), low = stock > 0 && level > 0 && stock <= level;
                      // the batch the till sells first (FEFO): its expiry as a traffic light
                      final first = data.stock.batchesOf(p.id).where((b) => b.qty > 0 && b.expiry.isNotEmpty).firstOrNull;
                      final style = lookOf(context).medicine;
                      return TillMedicine(
                          product: p, style: style, stock: stock, low: low, expiry: first?.expiry ?? '', warnDays: data.settings.expiryWarnDays.round(),
                          price: s.money(priceOf(p, wholesale: wholesale, settings: s.raw, branchId: data.branch)), active: i == active,
                          notes: _cardNotes(p, s, priceOf(p, wholesale: wholesale, settings: s.raw, branchId: data.branch)),
                          favourite: favs.contains(p.id), onPick: () => onPick(p), onStar: onStar == null ? null : () => onStar!(p));
                    },
                  );
                  })]),
          ),
        ],
      ),
    );
    });
  }
}

/// On a medicine's card: an approved near-expiry offer, and what its packs hold and cost.
String _cardNotes(Product p, PharmacySettings s, double unit) {
  final offer = rec(p.raw['nearExpiryOffer']), name = p.unit.isEmpty ? 'unit' : p.unit.toLowerCase();
  return [
    if ('${offer['until'] ?? ''}'.compareTo(today()) >= 0) 'Near-expiry offer ${s.money(num0(offer['price']))}',
    for (final k in packsOf(p)) '1 ${k.name.toLowerCase()} = ${formatQty(k.size)} ${name}s, ${s.money(k.price > 0 ? k.price : unit * k.size)}',
  ].join(', ');
}

/// The till's options in one menu: how much fits on the screen, the customer display, training, the command bar, the
/// keyboard shortcuts.
class _TillOptions extends ConsumerWidget {
  const _TillOptions({this.onCommand});
  final VoidCallback? onCommand;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final training = ref.watch(tillTrainingProvider), compact = ref.watch(deviceValueProvider(compactTablesKey)).value == '1';
    final client = ref.watch(deviceValueProvider(customerScreenKey)).value == '1', second = ref.watch(secondScreenProvider);
    return PopupMenuButton<VoidCallback>(
      key: const Key('till-options'),
      tooltip: 'Till options',
      icon: Badge(isLabelVisible: training, child: const Icon(Icons.more_vert)),
      onSelected: (f) => f(),
      itemBuilder: (_) => [
        CheckedPopupMenuItem(key: const Key('till-compact'), checked: compact, value: () => ref.read(deviceValueProvider(compactTablesKey).notifier).set(compact ? null : '1'), child: const Text('Compact: fit more on the screen')),
        CheckedPopupMenuItem(key: const Key('pos-training'), checked: training, value: () => ref.read(tillTrainingProvider.notifier).set(!training), child: const Text('Training: practise, nothing is saved')),
        // only with a second screen connected
        if (second)
          CheckedPopupMenuItem(
              key: const Key('pos-display'),
              checked: client,
              value: () {
                ref.read(deviceValueProvider(customerScreenKey).notifier).set(client ? null : '1');
                if (client) ref.read(secondScreenProvider.notifier).hide();
              },
              child: const Text("Show the sale on the customer's screen")),
        if (onCommand != null) PopupMenuItem(key: const Key('pos-command'), value: onCommand, child: const Text('Command bar')),
        PopupMenuItem(key: const Key('pos-tour'), value: () => ref.read(tourOpenProvider.notifier).open('pos'), child: const Text('Show me the till')),
        PopupMenuItem(value: () => showKeyboardHelp(context), child: const Text('Keyboard shortcuts')),
      ],
    );
  }
}

/// Give the offer on short-dated stock: at once by someone who may change prices (or when every cashier may), else with a
/// manager's PIN.
Future<void> _giveOffer(BuildContext context, WidgetRef ref, SaleController c, CartLine l, ClearanceOffer? offer, ClearanceRule rule, ValueChanged<String> onError) async {
  if (offer == null) return;
  final can = ref.read(permissionsProvider).value ?? const <String>{}, me = ref.read(sessionControllerProvider).value?.userName ?? '';
  final by = can.contains('pos.price_edit') || rule.cashiers ? me : await askOfferApproval(context, ref, l, offer, me);
  if (by == null) return;
  final problem = await c.giveOffer(l.id, offer.pct, by);
  if (problem != null && context.mounted) onError(problem);
}

/// Save the sale as a quotation, once confirmed (the till is cleared).
Future<void> _proforma(BuildContext context, WidgetRef ref, bool wholesale, void Function(String msg, {bool error}) say) async {
  if (!await confirm(context, 'Save as a proforma?', 'The sale is saved as a quotation and the till is cleared.', 'Save proforma')) return;
  try {
    final pf = await ref.read(saleControllerProvider(wholesale).notifier).proformaNow();
    if (context.mounted) say('Proforma ${pf['number']} saved (see Proformas)');
  } on CartProblem catch (e) {
    say(e.message, error: true);
  }
}

/// What the till shows beside the client: a regular (5 sales or more), and what they owe or have in credit.
final clientBadgesProvider = StreamProvider.autoDispose.family<List<(bool, String)>, String>((ref, id) async* {
  final store = ref.watch(recordStoreProvider);
  final (st, paid) = await (ref.watch(settingsProvider.future), ref.watch(tableProvider('payments').future)).wait;
  await for (final rows in store.watchWhere('sales', 'customerId', id)) {
    final sales = rows.map(Sale.fromRecord).toList(), visits = sales.where((x) => x.status != 'refunded').length;
    final owes = customerBalance(id, sales, paid, win: await store.balanceWindow());
    final points = loyaltyOf(st.raw).on ? await clientPoints(store, id) : 0.0;
    final out = [
      if (visits >= 5) (false, 'Loyalty member · $visits visits'),
      if (points > 0) (false, '${groupDigits(formatQty(points).replaceAll(',', ''))} points'),
      if (owes > 0.5) (true, 'Balance due ${st.money(owes)}') else if (owes < -0.5) (false, 'Store credit ${st.money(-owes)}'),
    ];
    yield out.isNotEmpty ? out : [(false, 'Standard account${visits == 0 ? '' : ', $visits visit${visits == 1 ? '' : 's'}'}')];
  }
});

/// Swap one of a kit's medicines for another for this sale only (recommendation 3)
Future<void> kitSwapDialog(BuildContext context, WidgetRef ref, PharmacyData d, Map<String, Object?> rec, String from, bool wholesale,
  void Function(String msg, {bool error}) say) async {
final sale = ref.read(saleControllerProvider(wholesale).notifier);
  final line = ref.read(saleControllerProvider(wholesale)).lines.where((l) => l.id == '${rec['id']}').firstOrNull;
  final per = kitParts(rec['kit'] is Map ? (rec['kit'] as Map).cast<String, Object?>() : const {}).stock.where((x) => x.$1 == from).firstOrNull?.$2 ?? 1;
  final need = per * (line?.qty ?? 1);
  final own = d.byId[from];
  final inKit = {for (final x in kitParts(rec['kit'] is Map ? (rec['kit'] as Map).cast<String, Object?>() : const {}).stock) x.$1};
  var q = '';
  final to = await showAppDialog<String>(
    context: context,
    builder: (c) => StatefulBuilder(builder: (c, set) {
      final pool = d.products.where((p) => !inKit.contains(p.id) && sellable(d.stock.batchesOf(p.id)) >= need).toList();
      final list = (q.trim().isEmpty ? pool : searchProducts(pool, q, stockOf: (p) => d.stockOf(p.id))).take(12).toList();
      return AlertDialog(
        title: Text('Swap ${own?.name ?? 'a medicine'} in ${rec['name']}'),
        content: SizedBox(
          width: 460,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('For this sale only: the substitute leaves stock instead, and the receipt and the audit log say so. ${formatQty(need)} needed.',
                style: Theme.of(c).textTheme.bodySmall),
            const SizedBox(height: 8),
            TextField(key: const Key('swap-search'), autofocus: true, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search a substitute…'), onChanged: (v) => set(() => q = v)),
            const SizedBox(height: 8),
            if ((line?.kit?.swaps ?? const {}).containsKey(from))
              TextButton(onPressed: () => Navigator.pop(c, from), child: Text('Back to ${own?.name ?? "the kit's own"}')),
            Flexible(
              child: ListView(shrinkWrap: true, children: [
                for (final p in list)
                  ListTile(key: Key('swap-${p.id}'), dense: true, title: Text(p.name), subtitle: Text('${formatQty(sellable(d.stock.batchesOf(p.id)))} in stock'), onTap: () => Navigator.pop(c, p.id)),
                if (list.isEmpty) Padding(padding: const EdgeInsets.all(8), child: Text('Nothing with ${formatQty(need)} in stock${q.trim().isEmpty ? '' : ' matches "$q"'}')),
              ]),
            ),
          ]),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel'))],
      );
    }),
  );
  if (to == null) return;
  try {
    await sale.swapKitPart(rec, from, to);
    if (to != from) say('${d.byId[to]?.name} instead of ${own?.name} in this ${rec['name']}');
  } on CartProblem catch (e) {
    say(e.message, error: true);
  }
}

/// 1.10 a kit on the till (src/pages/POS.jsx kit-tile): its colour, icon, a KIT badge, what it holds, how many can
/// be made and its warning, so it never looks like a medicine
class _KitTile extends StatelessWidget {
  const _KitTile({required this.v, required this.wholesale, required this.settings, this.onTap});
  final KitView v;
  final bool wholesale;
  final PharmacySettings settings;
  final ValueChanged<KitView>? onTap;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), tk = tokensOf(context), c = kitColor(v.color);
    final out = v.stock <= 0;
    final short = kitShortText(v);
    return Card(
      key: Key('kit-${v.id}'),
      margin: EdgeInsets.zero,
      color: Color.alphaBlend(c.withValues(alpha: .07), t.colorScheme.surface),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(tk.radius), side: BorderSide(color: c, width: 2)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap == null ? null : () => onTap!(v),
        child: Container(
          decoration: BoxDecoration(border: Border(left: BorderSide(color: c, width: 6))),
          padding: EdgeInsets.all(tk.cardPadding),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              KitIcon(icon: v.icon, color: v.color, size: 12),
              const SizedBox(width: 6),
              Expanded(child: Text(v.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700))),
              KitBadge(color: v.color),
            ]),
            Text(v.contents, maxLines: 1, overflow: TextOverflow.ellipsis, style: t.textTheme.bodySmall),
            const Spacer(),
            Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, spacing: 4, children: [
              Text('${formatMoney(wholesale ? v.wholesale : v.price, currency: settings.currency, decimals: settings.decimalPlaces)} / kit',
                  style: TextStyle(color: t.colorScheme.onSurface, fontWeight: FontWeight.w800)),
              if (v.controlled) const _Tag('CD · NDA', danger: true) else if (v.rx) const _Tag('Rx only'),
              Text(v.canMake == null ? 'Services only' : out ? "Can't be made" : 'Can make ${formatQty(v.stock)}',
                  style: t.textTheme.bodySmall?.copyWith(color: out ? t.colorScheme.error : v.stock <= 3 ? context.tones.warn : null)),
            ]),
            if (v.warning.isNotEmpty || (v.stock <= 3 && short.isNotEmpty))
              Text([if (v.warning.isNotEmpty) '⚠ ${v.ack ? 'Warning to give' : 'Warning'}', if (v.stock <= 3 && short.isNotEmpty) short].join(' · '),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: t.textTheme.bodySmall?.copyWith(color: context.tones.warn, fontWeight: FontWeight.w600)),
          ]),
        ),
      ),
    );
  }
}

/// A clinical pill on a medicine: prescription only, or controlled (NDA register) in the danger colour
class _Tag extends StatelessWidget {
  const _Tag(this.text, {this.danger = false});
  final String text;
  final bool danger;
  @override
  Widget build(BuildContext context) {
    final (fg, bg) = statusTone(context, danger ? 'error' : 'info');
    return Container(
      margin: const EdgeInsets.only(right: 6),
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
      decoration: BoxDecoration(color: Color.alphaBlend(bg, Theme.of(context).colorScheme.surface), borderRadius: BorderRadius.circular(999), border: danger ? Border.all(color: fg) : null),
      child: Text(text.toUpperCase(), style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: .6, color: fg)),
    );
  }
}

/// Removed at once, with Undo for a few seconds (2026-11-18: undo instead of confirm); the lines go back as they were.
void withUndo(BuildContext context, SaleController c, String message, VoidCallback action) {
  final before = c.lines;
  action();
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message), duration: const Duration(seconds: 6), action: SnackBarAction(label: 'Undo', onPressed: () => c.restoreLines(before))));
}

/// Phones: the sale's count and total, tap to open it; Charge always in reach (2026-11-18).
class _SaleBar extends ConsumerWidget {
  const _SaleBar({required this.wholesale, required this.data, this.open, required this.onCharge, required this.send, this.onDesk});
  /// where the cashier desk is on, for who may also take the money themselves: send this sale to the cashier instead
  final VoidCallback? onDesk;
  /// this person sends the sale to the cashier instead of charging it
  final bool send;
  final bool wholesale;
  final PharmacyData data;
  /// opens the sale; null when it is already on the screen
  final VoidCallback? open;
  final VoidCallback onCharge;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(saleControllerProvider(wholesale));
    final t = totalsOf(s.lines, discount: s.discount, settings: data.settings);
    return Material(
      color: Theme.of(context).colorScheme.primaryContainer,
      child: InkWell(
        onTap: open,
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 14, vertical: open == null ? 4 : ((tokensOf(context).tapTarget - 26) / 2).clamp(14, 24)), // at least the tap target high
          child: Row(
            children: [
              const Icon(Icons.shopping_cart_outlined),
              const SizedBox(width: 10),
              Expanded(child: Text(s.lines.isEmpty ? 'No items yet' : '${s.lines.length} item${s.lines.length == 1 ? '' : 's'}', maxLines: 1, overflow: TextOverflow.ellipsis)),
              // large text on a small phone: the total shrinks to fit rather than pushing Charge off the bar
              // (1.14.0: at most half the room, and only what it needs, so "No items yet" is not cut off; large text
              // still shrinks it to fit)
              Flexible(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerRight,
                  child: Text(
                    formatMoney(t.total, currency: data.settings.currency, decimals: data.settings.decimalPlaces),
                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              if (onDesk != null && !send && s.lines.isNotEmpty && s.desk == null) ...[
                IconButton.outlined(key: const Key('bar-desk'), onPressed: onDesk, tooltip: 'Send to cashier', icon: const Icon(Icons.point_of_sale_outlined)),
                const SizedBox(width: 6),
              ],
              FilledButton(key: const Key('bar-charge'), onPressed: s.lines.isEmpty ? null : onCharge, child: Text(send ? 'Send' : 'Charge')),
            ],
          ),
        ),
      ),
    );
  }
}

/// Scan Prescription (Rx): the checked medicines go on the sale in the read unit and quantity; the patient and
/// prescriber fill the controlled-drugs register when it is asked.
Future<void> _scanRx(BuildContext context, WidgetRef ref, {bool wholesale = false}) async {
  final r = await openVisionScanner(context, 'prescription');
  if (r is! VisionPrescription || !context.mounted) return;
  final d = await ref.read(pharmacyProvider.future);
  final sale = ref.read(saleControllerProvider(wholesale).notifier);
  final done = await sale.stage([
    for (final it in r.items) (product: d.byId[it.productId], name: it.name, qty: it.qty, unit: it.unit, directions: it.directions.trim()),
  ]);
  if (r.patient.isNotEmpty || r.prescriber.isNotEmpty) sale.scannedFor(r.patient, r.prescriber);
  if (context.mounted) say(context, 'Added ${done.added} medicine${done.added == 1 ? '' : 's'} from the prescription${done.missed.isEmpty ? '' : '; not added: ${done.missed.join(', ')}'}', error: done.missed.isNotEmpty);
}

/// What the sale's medicines contain (a kit by its medicines), for the interaction check: at most 8
List<String> _contents(List<CartLine> lines, PharmacyData d) => {
      for (final l in lines)
        for (final id in l.kit == null ? [l.id] : [for (final c in l.kit!.components) '${c['productId']}'])
          if (d.byId[id] case final p?) (p.generic.trim().isEmpty ? p.name : p.generic).trim(),
    }.where((x) => x.isNotEmpty).take(8).toList();

class _SalePanel extends ConsumerWidget {
  const _SalePanel({required this.wholesale, required this.data, required this.onCharge, required this.charging, required this.onError, required this.onHold, required this.onSend, required this.onPayHere, required this.onTokenBack, this.deskOn = false, this.clientStrip = false});
  /// the cashier desk is on at this branch: send the sale there, take this one payment here (a manager approves), send the open token back
  final bool deskOn;
  final VoidCallback onSend, onPayHere, onTokenBack;
  final VoidCallback onHold;
  /// the client strip is on screen (Standard and Advanced layouts on a wide screen): no second client picker here
  final bool clientStrip;
  final bool wholesale;
  final PharmacyData data;
  final VoidCallback onCharge;
  /// true while a sale is being charged (Charge is disabled meanwhile)
  final ValueListenable<bool> charging;
  final ValueChanged<String> onError;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final th = Theme.of(context);
    final short = MediaQuery.sizeOf(context).height < 480; // a phone held sideways: the whole sale scrolls
    final narrow = windowClass(context) == WindowClass.compact || short; // the sale opens as a sheet on a phone
    final s = ref.watch(saleControllerProvider(wholesale));
    final c = ref.read(saleControllerProvider(wholesale).notifier);
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final st = data.settings;
    String fmt(num n) => formatMoney(n, currency: st.currency, decimals: st.decimalPlaces);
    final t = s.totals(st), rule = clearanceRule(st.raw), takes = c.takesOf(data);
    final method = s.method ?? data.methods.first;
    // step 22: insurers' schemes; an insured sale's client pays the co-pay (due), the insurer the rest
    final schemes = schemeChoices(ref.watch(tableProvider('insurers')).value ?? const []);
    final ins = s.insured == null ? null : schemes.where((x) => x.key == s.insured!.key).firstOrNull;
    final due = dueOf(ins == null ? null : s.insured, t.total, st);
    final me = ref.watch(sessionControllerProvider).value;
    final held = heldSales(data, wholesale, me?.userId ?? '');
    final training = ref.watch(tillTrainingProvider), more = ref.watch(deviceValueProvider('tillMore')).value == '1';
    final hours = hoursOf(st.raw, data.branch);
    final customer = data.customers.where((x) => x.id == s.customerId).firstOrNull;
    final locked = s.desk != null, mayPay = !deskOn || training || can.contains('pos.pay'), mustSend = !mayPay && s.payOk == null;
    void guard(void Function() f) {
      try {
        f();
      } on CartProblem catch (e) {
        onError(e.message);
      }
    }

    return Material(
      color: th.colorScheme.surfaceContainerLow.withValues(alpha: auroraOn(context) ? .6 : 1),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: _scrolls(short, Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (!training && needsShiftToSell(ref.watch(tableProvider('shifts')).value ?? const [], userId: me?.userId ?? '', branch: data.branch, features: data.features))
              _Notice(
                key: const Key('shift-needed'),
                text: 'Your shift has not started. Sales need a shift.',
                action: TextButton(onPressed: () => startShiftHere(context, ref), child: const Text('Start shift')),
              ),
            if (!training && openNow(hours, DateTime.now()) == false) _Notice(key: const Key('branch-closed'), text: 'This branch is closed now (open ${hours.open} to ${hours.close}).'),
            if (locked) _Notice(key: const Key('token-locked'), text: 'Token ${s.desk!['token']} from ${s.desk!['userName']}: locked. Take the payment.', action: TextButton(onPressed: onTokenBack, child: const Text('Send back'))),
            if (s.proforma != null) Text('Selling proforma ${s.proforma!['number']}', style: TextStyle(color: th.colorScheme.tertiary)),
            Row(
              children: [
                Flexible(child: Text(short ? 'Sale' : 'Current sale', maxLines: 1, overflow: TextOverflow.ellipsis, style: th.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
                SafetyBadge(productIds: [for (final l in s.lines) l.id], products: data.products, customerName: customer?.name ?? '', allergies: customer?.allergies ?? ''),
                const Spacer(),
                // a phone: the bin alone, so the title, the safety badge and Scan Rx keep their room
                if (s.lines.isNotEmpty && !locked)
                  narrow
                      ? IconButton(onPressed: () => withUndo(context, c, 'Sale cleared', c.clear), icon: const Icon(Icons.delete_outline), tooltip: 'Clear all')
                      : TextButton.icon(onPressed: () => withUndo(context, c, 'Sale cleared', c.clear), icon: const Icon(Icons.delete_outline, size: 18), label: const Text('Clear all')),
              ],
            ),
            if (data.features['ai'] != false && _contents(s.lines, data).length > 1) InteractionCheck(drugs: _contents(s.lines, data)),
            if (!locked && s.lines.length > (narrow ? 1 : 0))
              Row(
                children: [
                  Checkbox(
                    key: const Key('tick-all'),
                    semanticLabel: 'Tick every line',
                    value: s.ticked.length == s.lines.length
                        ? true
                        : s.ticked.isEmpty
                        ? false
                        : null,
                    tristate: true,
                    onChanged: (_) => c.tickAll(s.ticked.length != s.lines.length),
                  ),
                  const Expanded(child: Text('Tick every line', overflow: TextOverflow.ellipsis)),
                  if (s.ticked.isNotEmpty)
                    TextButton.icon(
                      onPressed: () => withUndo(context, c, 'Removed ${s.ticked.length} item${s.ticked.length == 1 ? '' : 's'}', c.removeTicked),
                      icon: const Icon(Icons.playlist_remove, size: 18),
                      label: Text('Remove ticked (${s.ticked.length})'),
                    ),
                ],
              ),
            if (held.isNotEmpty)
              SizedBox(
                height: chipRowHeight(context),
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  children: [
                    for (final h in held)
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: GestureDetector(
                          onLongPress: () async {
                            final v = await editRecord(context, title: 'Name this held sale', save: 'Save name',
                                note: 'A short name anyone at the counter will recognise, such as "Lady in blue". Leave it empty for the usual name.',
                                fields: const [FormFieldSpec('label', 'Name')], initial: {'label': '${h.data?['label'] ?? ''}'});
                            if (v != null) await c.nameHeld(h, '${v['label'] ?? ''}');
                          },
                          child: InputChip(
                          key: Key('held-${h.id}'),
                          avatar: const Icon(Icons.pause_circle_outline, size: 16),
                          label: Text('${heldLabel(h, data)}, ${fmt(h.total)}'),
                          onPressed: () => c.resume(h),
                          deleteButtonTooltipMessage: 'Discard this held sale',
                          onDeleted: () async {
                            if (await confirm(context, 'Discard held sale?', '${heldLabel(h, data)}, ${fmt(h.total)}, will be thrown away.', 'Discard')) {
                              await c.discard(h);
                            }
                          },
                        )),
                      ),
                  ],
                ),
              ),
            if (st.clientCapture != 'off' && !clientStrip)
              Row(
                children: [
                  Expanded(
                    child: DropdownButton<String>(
                      isExpanded: true,
                      value: data.customers.any((x) => x.id == s.customerId) ? s.customerId : null,
                      hint: Text(st.clientCapture == 'required' ? '— choose a client —' : 'Walk-in (no client details)', maxLines: 1, overflow: TextOverflow.ellipsis),
                      items: [
                        for (final x in data.customers)
                          DropdownMenuItem(
                            value: x.id,
                            child: Text(x.id == walkIn ? 'Walk-in (no client details)' : '${x.name}${x.phone.isEmpty ? '' : ' · ${x.phone}'}', maxLines: 1, overflow: TextOverflow.ellipsis),
                          ),
                      ],
                      onChanged: (id) => c.customer(id!, data.customers.firstWhere((x) => x.id == id).name),
                    ),
                  ),
                  if (can.contains('customers'))
                    IconButton(
                      tooltip: 'Add a new client',
                      icon: const Icon(Icons.person_add_alt),
                      onPressed: () async {
                        final rec = await askNewClient(context);
                        if (rec == null) return;
                        final saved = await ref.read(recordStoreProvider).update((d) => d.put('customers', rec));
                        c.customer(saved['id'] as String, saved['name'] as String);
                      },
                    ),
                ],
              ),
            if (customer != null && customer.allergies.isNotEmpty)
              Container(
                padding: const EdgeInsets.all(8),
                color: th.colorScheme.errorContainer,
                child: Text('Allergies: ${customer.allergies}', style: TextStyle(color: th.colorScheme.onErrorContainer)),
              ),
            const Divider(),
            // the live clinical safety check: allergies, the same medicine twice, interactions
            ClinicalSafetyPill(
              productIds: [for (final l in s.lines) l.id],
              products: data.products,
              customerName: customer?.name ?? '',
              allergies: customer?.allergies ?? '',
            ),
            _room(short,
              s.lines.isEmpty
                  ? const Center(child: Text('Tap a medicine or scan a barcode to start a sale'))
                  : ListView.separated(
                      itemCount: s.lines.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: hued((_, i) {
                        final l = s.lines[i];
                        final p = data.byId[l.id];
                        final packs = p == null ? const <Pack>[] : packsOf(p);
                        final chosen = s.cursor == i;
                        List<Widget> qtyAndTotal() => [
                                Container(
                                  decoration: BoxDecoration(border: Border.all(color: th.colorScheme.outline), borderRadius: BorderRadius.circular(10)),
                                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                                    IconButton(onPressed: () => l.count <= 1 ? withUndo(context, c, 'Removed ${l.name}', () => c.remove(l.id)) : guard(() => c.step(l.id, -1)), icon: const Icon(Icons.remove, size: 18), tooltip: 'Less', style: _stepperFor(context)),
                                    _Count(key: ValueKey('count-${l.id}'), line: l, wholesale: wholesale, onCount: (n) => guard(() => c.count(l.id, n))),
                                    IconButton(onPressed: () => guard(() => c.step(l.id, 1)), icon: const Icon(Icons.add, size: 18), tooltip: 'More', style: _stepperFor(context)),
                                  ]),
                                ),
                                SizedBox(
                                  width: 88,
                                  child: Text(
                                    fmt(l.total),
                                    textAlign: TextAlign.right,
                                    style: const TextStyle(fontWeight: FontWeight.w700),
                                  ),
                                ),
                        ];
                        return IgnorePointer(ignoring: locked, child: Dismissible(
                          key: ValueKey('line-${l.id}'),
                          direction: locked ? DismissDirection.none : DismissDirection.endToStart,
                          background: Container(
                            alignment: Alignment.centerRight,
                            color: th.colorScheme.errorContainer,
                            padding: const EdgeInsets.only(right: 16),
                            child: const Icon(Icons.delete_outline),
                          ),
                          onDismissed: (_) => withUndo(context, c, 'Removed ${l.name}', () => c.remove(l.id)),
                          child: Container(
                            key: chosen ? const Key('line-chosen') : null,
                            // a kit line in its own colour, with a stripe (src/styles/kits.css .kit-line)
                            decoration: BoxDecoration(
                              color: chosen
                                  ? th.colorScheme.primaryContainer.withValues(alpha: 0.5)
                                  : l.kit != null
                                  ? Color.alphaBlend(kitColor(l.kit!.color).withValues(alpha: .07), th.colorScheme.surface)
                                  : null,
                              border: l.kit != null ? Border(left: BorderSide(color: kitColor(l.kit!.color), width: 4)) : null,
                            ),
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: Row(
                              children: [
                                Checkbox(
                                  key: Key('tick-${l.id}'),
                                  semanticLabel: 'Tick ${l.name}',
                                  value: s.ticked.contains(l.id),
                                  onChanged: (_) => c.tick(l.id),
                                ),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      if (l.kit != null)
                                        Row(children: [
                                          KitIcon(icon: l.kit!.icon, color: l.kit!.color, size: 12),
                                          const SizedBox(width: 6),
                                          Flexible(child: Text(l.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15))),
                                          KitBadge(color: l.kit!.color),
                                        ])
                                      else
                                      Text(l.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                                      // a kit: what it holds per kit (each can be swapped for this sale), how many can be made, its warning
                                      if (l.kit != null) ...[
                                        Wrap(spacing: 4, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
                                          Text('Can make ${l.max >= 999999 ? 'any' : formatQty(l.max)} · per kit:', style: th.textTheme.bodySmall),
                                          for (final kc in l.kit!.components)
                                            InkWell(
                                              key: Key('kitpart-${l.id}-${kc['productId']}'),
                                              onTap: () {
                                                final rec = data.kits.where((k) => '${k['id']}' == l.id).firstOrNull;
                                                if (rec == null) return;
                                                final from = '${kc['swappedFrom'] ?? ''}'.isNotEmpty ? '${kc['swappedFrom']}' : '${kc['productId']}';
                                                kitSwapDialog(context, ref, data, rec, from, wholesale, (m, {bool error = false}) => error ? onError(m) : ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m))));
                                              },
                                              child: Container(constraints: const BoxConstraints(minHeight: 48), alignment: Alignment.centerLeft, child: Text(
                                                '${formatQty((kc['qty'] as num?)?.toDouble() ?? 0)} × ${kc['name']}${'${kc['swappedFromName'] ?? ''}'.isNotEmpty ? ' (instead of ${kc['swappedFromName']})' : ''} ⇄',
                                                style: th.textTheme.bodySmall?.copyWith(decoration: TextDecoration.underline, fontWeight: '${kc['swappedFrom'] ?? ''}'.isNotEmpty ? FontWeight.w700 : null),
                                              )),
                                            ),
                                          for (final sv in l.kit!.services) Text('${sv['name']}', style: th.textTheme.bodySmall),
                                        ]),
                                        if (l.kit!.warning.isNotEmpty)
                                          l.kit!.ack
                                              ? Material(type: MaterialType.transparency, child: CheckboxListTile(
                                                  key: Key('kitack-${l.id}'),
                                                  dense: true,
                                                  contentPadding: EdgeInsets.zero,
                                                  controlAffinity: ListTileControlAffinity.leading,
                                                  value: l.acked,
                                                  onChanged: (v) => c.ackKit(l.id, v == true),
                                                  title: Text('⚠ ${l.kit!.warning}', style: TextStyle(fontSize: 12.5, color: l.acked ? null : context.tones.warn, fontWeight: FontWeight.w600)),
                                                  subtitle: const Text('Tick once the client was told'),
                                                ))
                                              : Text('⚠ ${l.kit!.warning}', style: TextStyle(fontSize: 12.5, color: context.tones.warn)),
                                      ],
                                      // safety in words and an icon, never colour alone
                                      if (l.controlled)
                                        const _Tag('CD · register', danger: true)
                                      else if (l.rx)
                                        const _Tag('Rx only'),
                                      if (l.allowExpired)
                                        Row(mainAxisSize: MainAxisSize.min, children: [
                                          Icon(Icons.warning_amber_rounded, size: 14, color: th.colorScheme.error, semanticLabel: 'Warning'),
                                          const SizedBox(width: 3),
                                          Flexible(child: Text('Expired stock · reason recorded: ${l.expiredReason}', style: TextStyle(color: th.colorScheme.error, fontSize: 12))),
                                        ]),
                                      if (l.kit == null) SplitBadge(takes[l.id] ?? const []),
                                      if (l.kit == null)
                                        OfferBadge(
                                          line: l,
                                          offer: clearanceFor(rule, takes[l.id] ?? const []),
                                          onRemove: () => c.endOffer(l.id),
                                          onGive: () => _giveOffer(context, ref, c, l, clearanceFor(rule, takes[l.id] ?? const []), rule!, onError),
                                        ),
                                      if (l.directions != null)
                                        Text(
                                          ['dose', 'freq'].map((k) => '${l.directions![k] ?? ''}').where((x) => x.isNotEmpty).join(' ').ifBlank('Label ready'),
                                          style: th.textTheme.bodySmall,
                                        ),
                                      Wrap(
                                        crossAxisAlignment: WrapCrossAlignment.center,
                                        children: [
                                          if (packs.isNotEmpty)
                                            DropdownButton<String>(
                                              value: l.pack?.name ?? '',
                                              items: [
                                                if (offersSingles(p!) || l.pack == null) DropdownMenuItem(value: '', child: Text(p.unit.isEmpty ? 'Unit' : p.unit)),
                                                for (final k in packs) DropdownMenuItem(value: k.name, child: Text('${k.name} (${formatQty(k.size)})')),
                                              ],
                                              onChanged: (v) =>
                                                  c.pack(l.id, packs.where((k) => k.name == v).firstOrNull).catchError((Object e) => onError('$e')),
                                            ),
                                          const SizedBox(width: 6),
                                          InkWell(
                                            onTap: can.contains('pos.price_edit')
                                                ? () async {
                                                    final v = await askNumber(
                                                      context,
                                                      'Price per ${l.pack?.name.toLowerCase() ?? 'unit'}',
                                                      l.pack?.price ?? l.price,
                                                    );
                                                    if (v != null) c.price(l.id, v);
                                                  }
                                                : null,
                                            child: Container(
                                              constraints: can.contains('pos.price_edit') ? const BoxConstraints(minWidth: 48, minHeight: 48) : null,
                                              alignment: Alignment.centerLeft,
                                              child: Text('@ ${fmt(l.pack?.price ?? l.price)}', style: th.textTheme.bodySmall),
                                            ),
                                          ),
                                          if (l.price < l.cost) Text('  below cost', style: TextStyle(color: th.colorScheme.error, fontSize: 12)),
                                          if (p != null && shelfLabel(p).isNotEmpty) Padding(padding: const EdgeInsets.only(left: 6), child: _ShelfTag(shelfLabel(p))),
                                          if (l.kit == null && (more || l.directions != null))
                                          TextButton.icon(
                                            key: Key('directions-${l.id}'),
                                            style: _lineActionFor(context),
                                            onPressed: () async {
                                              final dir = await askDirections(context, l, st, patient: s.customerId == walkIn ? '' : s.customerName);
                                              if (dir != null) c.directions(l.id, dir.isEmpty ? null : dir);
                                            },
                                            icon: Icon(l.directions == null ? Icons.edit_note : Icons.check_circle, size: 16),
                                            label: Text(l.directions == null ? 'Directions' : 'Edit label'),
                                          ),
                                          if (p != null && more && data.features['drugInfo'] != false)
                                            TextButton.icon(
                                              style: _lineActionFor(context),
                                              onPressed: () => showDrugInfo(context, p, data),
                                              icon: const Icon(Icons.info_outline, size: 16),
                                              label: const Text('Drug info'),
                                            ),
                                        ],
                                      ),
                                      // on a phone the quantity and the line total go under the name, so the name keeps the width
                                      if (narrow)
                                        SizedBox(
                                          width: double.infinity,
                                          child: Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, spacing: 8, children: [qtyAndTotal().first, Text(fmt(l.total), style: const TextStyle(fontWeight: FontWeight.w700))]),
                                        ),
                                    ],
                                  ),
                                ),
                                if (!narrow) ...qtyAndTotal(),
                                IconButton(onPressed: () => withUndo(context, c, 'Removed ${l.name}', () => c.remove(l.id)), icon: const Icon(Icons.close, size: 18), tooltip: 'Remove ${l.name}', color: th.colorScheme.onSurfaceVariant),
                              ],
                            ),
                          ),
                        ));
                      }),
                    ),
            ),
            () {
              final buttons = () {
              final hold = OutlinedButton.icon(
                onPressed: s.lines.isEmpty || training ? null : onHold, // none while practising
                icon: const Icon(Icons.pause_circle_outline),
                label: const Text('Hold'),
              );
              final moreButton = TextButton.icon(
                key: const Key('till-more'),
                onPressed: () => ref.read(deviceValueProvider('tillMore').notifier).set(more ? null : '1'),
                icon: Icon(more ? Icons.expand_less : Icons.expand_more, size: 18),
                label: Text(more ? 'Fewer' : 'More'),
              );
              final proforma = !locked && more && can.contains('proformas') && data.features['proformas'] != false
                  ? OutlinedButton.icon(
                      onPressed: s.lines.isEmpty || training
                          ? null
                          : () => _proforma(context, ref, wholesale, (m, {bool error = false}) => error ? onError(m) : say(context, m)),
                      icon: const Icon(Icons.description_outlined),
                      label: const Text('Proforma'),
                    )
                  : null;
              final charge = ValueListenableBuilder<bool>(
                valueListenable: charging,
                builder: (_, busy, _) => FilledButton(
                  onPressed: s.lines.isEmpty || busy ? null : onCharge,
                  style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 18, horizontal: 16)),
                  child: Text('${mustSend ? busy ? 'Sending…' : 'Send to cashier' : '${busy ? 'Charging…' : 'Charge'} ${fmt(due)}'}${narrow ? '' : '   [F9]'}',
                      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                ),
              );
              final desk = !deskOn || training || locked || s.lines.isEmpty
                  ? null
                  : mustSend
                      ? OutlinedButton(key: const Key('pay-here'), onPressed: onPayHere, child: const Text('Take payment here'))
                      : OutlinedButton(key: const Key('send-cashier'), onPressed: onSend, child: const Text('Send to cashier'));
              // on a phone, and with everything shown (More): the small buttons first, then Charge across the whole width
              if (narrow || proforma != null || desk != null) {
                return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Row(children: [moreButton, const SizedBox(width: 8), Expanded(child: hold), if (proforma != null) ...[const SizedBox(width: 8), Expanded(child: proforma)]]),
                  if (desk != null) Padding(padding: const EdgeInsets.only(top: 8), child: desk),
                  const SizedBox(height: 8),
                  charge,
                ]);
              }
              return Row(children: [
                moreButton,
                hold,
                const SizedBox(width: 8),
                Expanded(child: charge),
              ]);
            }();
              final pay = <Widget>[
              const Divider(),
              Row(
                children: [
                  Expanded(child: Text('Subtotal ${fmt(t.subtotal)}')),
                  if (locked && t.discount > 0) Text('Discount − ${fmt(t.discount)}'),
                  if (!locked && can.contains('pos.discount'))
                    TextButton(
                      onPressed: () async {
                        final v = await askNumber(context, 'Discount (amount)', s.discount);
                        if (v != null) c.discount(v);
                      },
                      child: Text(t.discount > 0 ? 'Discount − ${fmt(t.discount)}' : 'Discount'),
                    ),
                ],
              ),
              RewardRows(sale: s, controller: c, data: data, totals: t, due: due, onSay: (m, {bool error = false}) => error ? onError(m) : say(context, m)),
              if (t.tax > 0) Text('VAT (${formatQty(st.taxRate)}% on ${fmt(num0(t.breakdown.where((r) => r['category'] == 'standard').firstOrNull?['net']))}) ${fmt(t.tax)}'),
              Row(
                children: [
                  Text('Total', style: th.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
                  const SizedBox(width: 8),
                  // large text: the amount shrinks to fit rather than running off the panel
                  Expanded(
                    child: Align(
                      alignment: Alignment.centerRight,
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        // bigger, and bigger still while cash is typed (2026-11-18)
                        child: AnimatedDefaultTextStyle(
                          duration: const Duration(milliseconds: 150),
                          style: (s.tendered != null ? th.textTheme.headlineLarge : th.textTheme.headlineMedium)!.copyWith(fontWeight: FontWeight.w900, color: th.colorScheme.tertiary),
                          child: Text(fmt(t.total), key: const Key('till-total')),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              if (schemes.isNotEmpty && !mustSend)
                _Insured(
                  show: ins != null || truthy(customer?.raw['insuranceNo']),
                  child: Row(children: [
                  Expanded(
                    child: DropdownButton<String>(
                      key: const Key('insurance-scheme'),
                      isExpanded: true,
                      value: ins?.key ?? '',
                      items: [
                        const DropdownMenuItem(value: '', child: Text('Not insured')),
                        for (final x in schemes) DropdownMenuItem(value: x.key, child: Text('${x.insurer['name']} · ${x.scheme['name']}', overflow: TextOverflow.ellipsis)),
                      ],
                      onChanged: (k) {
                        final x = schemes.where((y) => y.key == k).firstOrNull;
                        final member = s.insured?.memberNo.isNotEmpty == true ? s.insured!.memberNo : '${customer?.raw['insuranceNo'] ?? ''}';
                        c.insure(x == null ? null : Insured(insurer: x.insurer, scheme: x.scheme, memberNo: member));
                      },
                    ),
                  ),
                  if (ins != null) ...[
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextFormField(
                        key: ValueKey('member-${ins.key}-${s.lines.isEmpty}'),
                        initialValue: s.insured?.memberNo ?? '',
                        decoration: const InputDecoration(labelText: 'Member no.', isDense: true),
                        onChanged: c.memberNo,
                      ),
                    ),
                  ],
                ])),
              if (ins != null) ...[
                Row(children: [Expanded(child: Text('${ins.insurer['name']} pays')), Text('− ${fmt(t.total - due)}')]),
                Row(children: [
                  Text('Client pays', style: th.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
                  const Spacer(),
                  Text(fmt(due), style: th.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w900)),
                ]),
              ],
              const SizedBox(height: 8),
              if (mustSend)
                Text('The customer pays at the cashier.', style: th.textTheme.bodyMedium)
              // on a phone the payment methods scroll sideways in one row, so the sale lines keep their room
              else if (narrow)
                SingleChildScrollView(
                  key: const Key('pay-methods'),
                  scrollDirection: Axis.horizontal,
                  child: Row(children: [
                    for (final m in data.methods)
                      Padding(padding: const EdgeInsets.only(right: 6), child: PayChip(name: m.name, type: m.type, selected: m.id == method.id, onTap: () => c.method(m))),
                  ]),
                )
              else
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [for (final m in data.methods) PayChip(name: m.name, type: m.type, selected: m.id == method.id, onTap: () => c.method(m))],
                ),
              if (!mustSend && (more || method == splitMethod) && data.methods.length > 1)
                Container(
                  alignment: Alignment.centerLeft,
                  padding: const EdgeInsets.only(top: 6),
                  child: ChoiceChip(
                    key: const Key('split-pay'),
                    avatar: const Icon(Icons.call_split, size: 18),
                    label: const Text('Split pay'),
                    tooltip: 'Pay part one way and part another',
                    selected: method == splitMethod,
                    onSelected: (on) => on ? c.startSplit(data) : c.method(data.methods.first),
                  ),
                ),
              if (!mustSend && method == splitMethod) SplitParts(sale: s, controller: c, data: data, due: due),
              if (!mustSend && (method.type == 'cash' || method.type == 'credit')) ...[
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: AmountBox(
                        key: ValueKey('tendered-${method.id}'),
                        label: method.type == 'credit' ? 'Paid now (rest on credit)' : 'Amount tendered',
                        value: s.tendered,
                        onChanged: c.tendered,
                      ),
                    ),
                    const SizedBox(width: 12),
                    if (method.type == 'cash')
                      // the change grows while cash is typed; short of the total it says what is still due
                      Flexible(child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerRight, child: AnimatedDefaultTextStyle(
                        duration: const Duration(milliseconds: 150),
                        style: th.textTheme.titleMedium!.copyWith(
                          fontWeight: FontWeight.w800,
                          fontSize: s.tendered != null ? 22 : 14,
                          color: s.tendered == null ? th.colorScheme.onSurface : s.tendered! < due ? context.tones.warn : context.tones.ok,
                        ),
                        child: Text(
                          s.tendered != null && s.tendered! < due ? 'Still due ${fmt(due - s.tendered!)}' : 'Change ${fmt((s.tendered ?? due) - due < 0 ? 0 : (s.tendered ?? due) - due)}',
                          key: const Key('till-change'),
                        ),
                      )))
                    else
                      Flexible(child: Text(
                        'On credit ${fmt((due - (s.tendered ?? 0)).clamp(0, double.infinity))}',
                        style: TextStyle(color: context.tones.warn, fontWeight: FontWeight.w700),
                      )),
                  ],
                ),
              ],
              const SizedBox(height: 10),
                buttons,
              ];
              // on a phone, and with Split-Pane (the sale and payment always in full view), the payment area is not resized
              // a phone with large text or a short screen: the payment details fold behind one row so the sale's lines keep
              // their room; the total and Charge always stay in view (the method shown is the one Charge uses)
              // every phone (the owner's choice, 2026-11-20): folded by default, so the cart's lines get the room
              final tight = narrow;
              if (tight) {
                return _FoldablePay(
                  key: const Key('pay-fold'),
                  summary: Row(children: [
                    Text('Total', style: th.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
                    const SizedBox(width: 6),
                    Flexible(flex: 0, child: Text(method.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: th.textTheme.bodySmall)),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Align(
                        alignment: Alignment.centerRight,
                        child: FittedBox(fit: BoxFit.scaleDown, child: PriceLabel(fmt(due), size: 22)),
                      ),
                    ),
                  ]),
                  details: pay.sublist(0, pay.length - 1),
                  buttons: buttons,
                );
              }
              if (narrow || tokensOf(context).splitPane) return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: pay);
              // the payment area's height is dragged on its handle, or it folds down to the total and Charge
              return ResizableSection(
                storeKey: 'pos-pay-h',
                label: 'payment area',
                compact: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
                  Row(children: [
                    Text('Total', style: th.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
                    const Spacer(),
                    Text('${method.name} · ', style: th.textTheme.bodySmall),
                    PriceLabel(fmt(t.total), size: 22),
                  ]),
                  const SizedBox(height: 6),
                  buttons,
                ]),
                children: pay,
              );
            }(),
          ],
        )),
      ),
    );
  }
}

Widget _scrolls(bool on, Widget x) => on ? SingleChildScrollView(child: x) : x;
Widget _room(bool short, Widget x) => short ? SizedBox(height: 180, child: x) : Expanded(child: x);

extension on String {
  String ifBlank(String other) => trim().isEmpty ? other : this;
}

/// A phone's payment area (folded by default): the total and Charge always shown; discount, method, amount tendered
/// and the rest behind "Payment options" (scrolls when open, so it never pushes Charge off the screen).
class _FoldablePay extends StatefulWidget {
  const _FoldablePay({super.key, required this.summary, required this.details, required this.buttons});
  final Widget summary, buttons;
  final List<Widget> details;
  @override
  State<_FoldablePay> createState() => _FoldablePayState();
}

class _FoldablePayState extends State<_FoldablePay> {
  bool _open = false;
  @override
  Widget build(BuildContext context) {
    // large text makes everything around the options taller, so they get less of the screen (they scroll)
    final larger = MediaQuery.textScalerOf(context).scale(14) / 14 - 1;
    final room = (MediaQuery.sizeOf(context).height * .2 - (larger > 0 ? larger * 60 : 0)).clamp(88.0, double.infinity);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
      const Divider(height: 8),
      widget.summary,
      Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          key: const Key('pay-options'),
          onPressed: () => setState(() => _open = !_open),
          icon: Icon(_open ? Icons.expand_less : Icons.expand_more),
          label: Text(_open ? 'Hide payment options' : 'Payment options'),
        ),
      ),
      if (_open)
        ConstrainedBox(
          constraints: BoxConstraints(maxHeight: room),
          child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: widget.details)),
        ),
      widget.buttons,
    ]);
  }
}

/// A row of chips that scrolls sideways: a finger's height, and taller with large text
double chipRowHeight(BuildContext context) => math.max(tokensOf(context).tapTarget, MediaQuery.textScalerOf(context).scale(20) + 20);

/// The small actions under a sale line (Directions, Drug info): one line, a finger's size.
ButtonStyle _lineActionFor(BuildContext context) {
  return TextButton.styleFrom(minimumSize: Size(48, tokensOf(context).tapTarget), padding: const EdgeInsets.symmetric(horizontal: 8));
}

/// The − / + of a sale line's quantity.
ButtonStyle _stepperFor(BuildContext context) {
  final size = tokensOf(context).tapTarget;
  return IconButton.styleFrom(minimumSize: Size(size, size), padding: EdgeInsets.zero);
}

/// Where a medicine is kept (its shelf), on the till's cards and sale lines, to find it fast when dispensing.
class _ShelfTag extends StatelessWidget {
  const _ShelfTag(this.shelf);
  final String shelf;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(Icons.shelves, size: 13, color: t.colorScheme.tertiary),
      const SizedBox(width: 3),
      Flexible(child: Text(shelf, maxLines: 1, overflow: TextOverflow.ellipsis, style: t.textTheme.labelSmall?.copyWith(color: t.colorScheme.tertiary, fontWeight: FontWeight.w700))),
    ]);
  }
}

/// A note above the sale (the shift, the opening hours).
class _Notice extends StatelessWidget {
  const _Notice({super.key, required this.text, this.action});
  final String text;
  final Widget? action;
  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(bottom: 8),
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
    decoration: BoxDecoration(color: context.tones.warnSoft, borderRadius: BorderRadius.circular(tokensOf(context).chipRadius)),
    child: Row(children: [
      Icon(Icons.schedule, size: 18, color: context.tones.warn),
      const SizedBox(width: 8),
      Expanded(child: Text(text)),
      ?action,
    ]),
  );
}

/// How many units or packs, typed or stepped. Left empty it stays empty, and Charge asks for the number.
class _Count extends StatefulWidget {
  const _Count({super.key, required this.line, required this.wholesale, required this.onCount});
  final CartLine line;
  final bool wholesale;
  final ValueChanged<double> onCount;
  @override
  State<_Count> createState() => _CountState();
}

class _CountState extends State<_Count> {
  late final _text = TextEditingController(text: _shown);
  final _focus = FocusNode();
  String get _shown => '${widget.line.count.round()}';
  Set<String> get _blank => blankCounts.putIfAbsent(widget.wholesale, () => {});

  @override
  void didUpdateWidget(_Count old) {
    super.didUpdateWidget(old);
    if (old.line.count != widget.line.count) {
      _blank.remove(widget.line.id);
      if (_text.text != _shown) _text.value = TextEditingValue(text: _shown, selection: TextSelection.collapsed(offset: _shown.length));
    }
  }

  void _typed(String v) {
    final n = double.tryParse(v);
    if (n == null || n < 1) {
      _blank.add(widget.line.id);
      return;
    }
    _blank.remove(widget.line.id);
    widget.onCount(n);
    // more than there are: the box shows what the line really holds
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _text.text.isNotEmpty && double.tryParse(_text.text) != widget.line.count) _text.value = TextEditingValue(text: _shown, selection: TextSelection.collapsed(offset: _shown.length));
    });
  }

  @override
  void dispose() {
    _blank.remove(widget.line.id);
    _text.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 48,
    child: TextField(
      key: Key('qty-${widget.line.id}'),
      controller: _text,
      focusNode: _focus,
      textAlign: TextAlign.center,
      keyboardType: TextInputType.number,
      inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
      style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
      decoration: const InputDecoration(isDense: true, filled: false, border: InputBorder.none, enabledBorder: InputBorder.none, focusedBorder: InputBorder.none, contentPadding: EdgeInsets.symmetric(vertical: 14)),
      onTap: () => _text.selection = TextSelection(baseOffset: 0, extentOffset: _text.text.length),
      onChanged: _typed,
    ),
  );
}

/// The insurance boxes: there for an insured client, or when asked for.
class _Insured extends StatefulWidget {
  const _Insured({required this.show, required this.child});
  final bool show;
  final Widget child;
  @override
  State<_Insured> createState() => _InsuredState();
}

class _InsuredState extends State<_Insured> {
  bool _open = false;
  @override
  Widget build(BuildContext context) => widget.show || _open
      ? widget.child
      : Align(alignment: Alignment.centerLeft, child: TextButton(key: const Key('insured-client'), onPressed: () => setState(() => _open = true), child: const Text('Insured client?')));
}
