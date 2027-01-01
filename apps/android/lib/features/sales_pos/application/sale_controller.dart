import 'dart:async';
import 'dart:convert';

import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/device_settings.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/data/json_fields.dart' show numOut;
import '../../../core/entities/draft.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/database/app_database.dart';
import '../../../core/rules/balances.dart' show BalanceWindow;
import '../../../core/rules/cashier_desk.dart' show deskLists, deskSales;
import '../../../core/rules/clearance.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/fefo.dart' show preferFirst;
import '../../../core/rules/ids.dart';
import '../../../core/rules/insurance.dart';
import '../../../core/rules/js.dart' show num0, rec, recs;
import '../../../core/rules/loyalty.dart';
import '../../../core/rules/money.dart' as money;
import '../../../core/rules/packs.dart';
import '../../../core/rules/tenders.dart' show split;
import '../../../core/network/cloud_api.dart';
import '../../../core/rules/permissions.dart' show costlessView;
import '../../../core/sync/sync_config.dart';
import '../../auth/application/session_controller.dart';
import '../../people/domain/balances.dart';
import '../../proformas/domain/proformas.dart';
import '../../cashier_desk/application/desk.dart';
import '../domain/cart.dart';

part 'sale_controller.g.dart';

/// The sale being rung up on one till (retail or wholesale).
/// Training mode (2026-11-18): practise on the real till. A training sale is never saved: no sale, stock movement, cash,
/// audit or sync; hold and proforma are off while it is on.
class TillTraining extends Notifier<bool> {
  @override
  bool build() => false;
  void set(bool on) => state = on;
}

final tillTrainingProvider = NotifierProvider<TillTraining, bool>(TillTraining.new);

/// One part of a split payment, as typed.
class SplitPart {
  const SplitPart({required this.key, required this.method, this.amount});
  final String key, method;
  final double? amount;
}

/// A client's loyalty points now.
Future<double> clientPoints(RecordStore store, String id) async {
  final sales = await store.watchWhere('sales', 'customerId', id).first;
  return _points(id, sales, await store.balanceWindow());
}

double _points(String id, List<Map<String, Object?>> sales, BalanceWindow? win) => win != null
    ? win.one('points', id, {'sales': sales}, sources: [sales])
    : sales.expand(pointsEntries).fold(0.0, (a, e) => a + num0(e['amount']));

final clientPointsProvider = StreamProvider.autoDispose.family<double, String>((ref, id) async* {
  final store = ref.watch(recordStoreProvider);
  await for (final sales in store.watchWhere('sales', 'customerId', id)) {
    yield _points(id, sales, await store.balanceWindow());
  }
});

class SaleState {
  const SaleState({
    this.lines = const [],
    this.customerId = walkIn,
    this.customerName = 'Walk-in Customer',
    this.discount = 0,
    this.method,
    this.tendered,
    this.cursor = -1,
    this.proforma,
    this.ticked = const {},
    this.insured,
    this.parts = const [],
    this.points = 0,
    this.voucher,
    this.desk,
    this.payOk,
    this.recover,
    this.scanned,
    this.controlled,
  });
  /// a scanned prescription's patient and prescriber: they fill the controlled-drugs register when it is asked
  final ({String patient, String prescriber})? scanned;
  /// the register's details, asked once per sale; both stay with this sale only, never the next customer's
  final ControlledEntry? controlled;
  /// a Mobile Money payment already received, which this sale (its saved basket) records
  final Map<String, Object?>? recover;
  /// the token being paid here (cashier desk): its medicines, prices and discount are locked
  final Map<String, Object?>? desk;
  /// a manager let this one payment be taken without the cashier: { by, byId }
  final Map<String, Object?>? payOk;
  /// the parts of a split payment (used while [method] is [splitMethod])
  final List<SplitPart> parts;
  /// points the client spends, and the voucher taken off: never held or kept, they are used when the sale is charged
  final int points;
  final Map<String, Object?>? voucher;
  /// step 22: billed to an insurer (null = not insured)
  final Insured? insured;
  final List<CartLine> lines;
  final String customerId, customerName;
  final double discount;
  final PaymentMethod? method;
  final double? tendered;

  /// the line the keyboard acts on (+ / − / Delete)
  final int cursor;

  /// the proforma being sold (marked converted when the sale completes)
  final Map<String, Object?>? proforma;

  /// lines ticked for "Remove ticked"
  final Set<String> ticked;

  SaleState copyWith({
    List<CartLine>? lines,
    String? customerId,
    String? customerName,
    double? discount,
    PaymentMethod? method,
    double? tendered,
    bool clearTendered = false,
    int? cursor,
    Set<String>? ticked,
    Insured? insured,
    bool clearInsured = false,
    List<SplitPart>? parts,
    int? points,
    Map<String, Object?>? voucher,
    bool clearVoucher = false,
    Map<String, Object?>? payOk,
    ({String patient, String prescriber})? scanned,
    ControlledEntry? controlled,
  }) {
    final l = lines ?? this.lines;
    final same = identical(l, this.lines) && (discount == null || discount == this.discount); // approved for the sale the manager saw
    return SaleState(
      lines: l,
      customerId: customerId ?? this.customerId,
      customerName: customerName ?? this.customerName,
      discount: discount ?? this.discount,
      method: method ?? this.method,
      tendered: clearTendered ? null : (tendered ?? this.tendered),
      cursor: cursor ?? this.cursor,
      proforma: proforma,
      insured: clearInsured ? null : (insured ?? this.insured),
      parts: parts ?? this.parts,
      points: points ?? this.points,
      voucher: clearVoucher ? null : (voucher ?? this.voucher),
      desk: desk,
      recover: recover,
      scanned: scanned ?? this.scanned,
      controlled: controlled ?? (customerId == null || customerId == this.customerId ? this.controlled : null),
      payOk: payOk ?? (same ? this.payOk : null),
      ticked: {
        for (final id in ticked ?? this.ticked)
          if (l.any((x) => x.id == id)) id,
      },
    );
  }

  /// The sale's figures as they stand.
  Totals totals(PharmacySettings st) => totalsOf(lines, discount: discount, settings: st, points: points, voucher: voucher);

  Map<String, Object?> toSnapshot() => {
    'id': uid(),
    'at': DateTime.now().toUtc().toIso8601String(),
    'cart': [for (final l in lines) l.toJson()],
    'customerId': customerId,
    'customerName': customerName,
    'discount': discount,
    'payment': method?.name ?? '',
    'methodId': method?.id ?? '',
    'tendered': tendered,
    if (method == splitMethod) 'parts': [for (final p in parts) {'key': p.key, 'method': p.method, 'amount': p.amount == null ? '' : '${numOut(p.amount!)}'}],
    'desk': ?desk,
    if (insured != null) 'insKey': insured!.key,
    if (insured != null) 'memberNo': insured!.memberNo,
  };
}

/// Units of a medicine that may still be sold without the expired-stock override (stock less expired batches).
double sellableOf(PharmacyData d, String id, {DateTime? now}) {
  final expired = d.stock
      .batchesOf(id)
      .where((b) => b.qty > 0 && b.expiry.isNotEmpty && daysUntil(b.expiry, now: now) < 0)
      .fold<double>(0, (a, b) => a + b.qty);
  final left = d.stockOf(id) - expired;
  return left < 0 ? 0 : left;
}

/// Rx and controlled as the medicines are now (a line may have been rung up, or held, before one was changed).
List<CartLine> asNow(List<CartLine> lines, PharmacyData d) => [
  for (final l in lines)
    if (l.kit != null)
      l.copyWith(controlled: l.controlled || l.kit!.components.any((c) => d.byId['${c['productId']}']?.controlled ?? false))
    else if (d.byId[l.id] case final p?)
      l.copyWith(rx: p.rx, controlled: p.controlled)
    else
      l,
];

/// The place before every sale held on this till.
int heldOrderBefore(PharmacyData d, bool wholesale) {
  final mine = d.drafts.where((x) => x.kind == 'sale' && (x.mode.isEmpty || x.mode == (wholesale ? 'wholesale' : 'retail'))).map((x) => x.order.round());
  return mine.isEmpty ? DateTime.now().millisecondsSinceEpoch : mine.reduce((a, b) => a < b ? a : b) - 1;
}

/// Line [n] of [lines] as the command bar numbers them (from 1); null when there is none, or [n] is not a number
/// that can be read (too long).
CartLine? lineNumbered(List<CartLine> lines, String n) {
  final i = (int.tryParse(n.trim()) ?? 0) - 1;
  return i >= 0 && i < lines.length ? lines[i] : null;
}

/// [l] with [pct]% off: its unit price to 2 decimals (a pack's share of a shilling), its pack price to the pharmacy's [decimals].
CartLine discounted(CartLine l, double pct, int decimals) {
  final f = 1 - pct / 100;
  double r(double v) => money.round(v, decimals);
  final k = l.pack;
  return l.copyWith(price: money.round(l.price * f, 2), pack: k == null ? null : LinePack(name: k.name, size: k.size, price: r(k.price * f)));
}

@Riverpod(keepAlive: true)
class SaleController extends _$SaleController {
  @override
  SaleState build(bool wholesale) {
    // the sale in progress is kept on the device, so a restart or a crash loses nothing (like the React till)
    listenSelf((_, next) {
      if (!_restored) return;
      _later?.cancel();
      _later = Timer(const Duration(milliseconds: 250), () => _keep(next));
    });
    ref.onDispose(() => _later?.cancel());
    Future.microtask(_restore);
    return const SaleState();
  }

  /// A token is paid exactly as its dispenser sent it: nothing on this till may change its lines or discount.
  @override
  set state(SaleState v) {
    final now = _restored ? super.state : null;
    if (now?.desk != null && now!.desk!['id'] == v.desk?['id'] && (!identical(v.lines, now.lines) || v.discount != now.discount)) _unlocked();
    super.state = v;
  }

  void _unlocked() {
    final t = _restored ? super.state.desk : null;
    if (t != null) {
      throw CartProblem('Token ${t['token']} is locked: only ${'${t['userName'] ?? ''}'.isEmpty ? 'the dispenser' : t['userName']} changes it. Take the payment or send it back.');
    }
  }

  bool _restored = false;
  String get _key => 'pos-sale-${wholesale ? 'wholesale' : 'retail'}';

  Timer? _later;
  static String? _copyOf(SaleState s) => s.lines.isEmpty ? null : jsonEncode(s.toSnapshot());

  /// Saves an action that leaves [next] on the till, and the till's own copy of it in the same step (Edit.device): when
  /// the power goes, the sale is either still on the till or saved, never both and never neither.
  Future<T> _leaving<T>(Future<T> Function(void Function(Edit d) keep) save, SaleState Function() next) async {
    _later?.cancel(); // the copy from before must not be written after it
    try {
      return await save((d) => d.device(_key, _copyOf(next())));
    } catch (_) {
      unawaited(_keep(state)); // nothing was saved: what is on the till is kept as usual
      rethrow;
    }
  }

  Future<void> _keep(SaleState s) async {
    try {
      await ref.read(deviceValueProvider(_key).notifier).set(_copyOf(s));
    } catch (_) {
      /* the provider was disposed (tests) */
    }
  }

  Future<void> _restore() async {
    try {
      final raw = await ref.read(deviceValueProvider(_key).future);
      if (raw != null && state.lines.isEmpty) {
        final snap = (jsonDecode(raw) as Map).cast<String, Object?>();
        final d = await _data;
        final lines = _linesOf(snap, d);
        if (lines.isNotEmpty) {
          state = SaleState(
            lines: lines,
            customerId: '${snap['customerId'] ?? walkIn}',
            customerName: '${snap['customerName'] ?? 'Walk-in Customer'}',
            discount: ((snap['discount'] as num?) ?? 0).toDouble(),
            method: _methodOf(snap, d),
            parts: _partsIn(snap, d),
            tendered: (snap['tendered'] as num?)?.toDouble(),
            insured: await _insuredOf(snap),
            desk: snap['desk'] is Map ? rec(snap['desk']) : null,
          );
        }
      }
    } catch (_) {
      /* nothing kept, or it could not be read: start with an empty sale */
    }
    _restored = true;
  }

  /// How a kept or held sale was to be paid, when that method is still in use.
  static PaymentMethod? _methodOf(Map<String, Object?> snap, PharmacyData d) => snap['payment'] == split && _partsIn(snap, d).isNotEmpty
      ? splitMethod
      : d.methods.where((x) => x.id == snap['methodId']).firstOrNull ?? d.methods.where((x) => x.name == snap['payment']).firstOrNull;

  static List<SplitPart> _partsIn(Map<String, Object?> snap, PharmacyData d) => snap['payment'] != split
      ? const []
      : [
          for (final p in recs(snap['parts']))
            if (d.methods.any((m) => m.name == p['method'])) SplitPart(key: '${p['key']}', method: '${p['method']}', amount: '${p['amount'] ?? ''}'.isEmpty ? null : num0(p['amount'])),
        ];

  static List<CartLine> _linesOf(Map<String, Object?> snap, PharmacyData d) => [
    for (final j in ((snap['cart'] as List?) ?? const []).cast<Map>())
      () {
        final l = CartLine.fromJson(j.cast<String, Object?>());
        if (l.kit != null) {
          // a kit: what its medicines (after this sale's swaps) make now
          final rec = d.kits.where((k) => '${k['id']}' == l.id).firstOrNull;
          return rec == null ? l : l.copyWith(max: kitMost(d.kitNow(rec, swaps: l.kit!.swaps), const []));
        }
        return l.copyWith(max: d.stockOf(l.id));
      }(),
  ];

  /// The pharmacy as this till may sell from it: what waiting tokens have reserved is not offered to anyone else.
  Future<PharmacyData> get _data => _dataFor('${super.state.desk?['id'] ?? ''}');

  /// The pharmacy less the stock kept for tokens, except [token]'s own
  Future<PharmacyData> _dataFor(String token) async {
    final d = await ref.read(pharmacyProvider.future);
    if (!deskOnAt(d)) return d;
    final paid = deskSales(await ref.read(recordStoreProvider).deskSaleRows());
    return lessTokens(d, deskLists(await ref.read(tableProvider('drafts').future), d.branch, paid).waiting, token);
  }

  // ---- cashier desk (src/cashierdesk.ts) ----
  /// A token opened here to be paid: held for this cashier; the sale in progress goes on hold first.
  Future<void> openToken(Map<String, Object?> t) async {
    if (state.desk?['id'] == t['id']) return;
    _unlocked();
    if (state.lines.isNotEmpty) await hold();
    final taken = await ref.read(deskActionsProvider).take(t);
    state = await _loaded(rec(t['data']), desk: taken);
  }

  /// The basket saved with a received Mobile Money payment, to record its sale.
  Future<void> loadPayment(Map<String, Object?> p) async {
    _unlocked();
    if (state.lines.isNotEmpty) throw CartProblem('Finish or hold the sale on the till first.');
    final d = await _data, s = await _loaded(rec(p['basket']));
    state = SaleState(lines: s.lines, customerId: s.customerId, customerName: s.customerName, discount: s.discount, insured: s.insured,
        method: d.methods.where((m) => m.type == 'momo').firstOrNull, recover: {...p, 'saleId': uid()});
  }

  /// A token its dispenser took back: on the till again, or on hold when another sale is in progress (then true).
  Future<bool> takeBack(Map<String, Object?> t) async {
    _unlocked();
    final data = {...rec(t['data'])}..removeWhere((k, _) => k == 'cd' || k == 'safety');
    final back = await _loaded(data, token: '${t['id']}'), desk = ref.read(deskActionsProvider);
    if (state.lines.isEmpty) {
      await _leaving((keep) => desk.remove(t, reopened: true, also: keep), () => back);
      state = back;
      return false;
    }
    final held = await _heldOf(back);
    await desk.remove(t, reopened: true, also: (d) => d.put('drafts', held(d.now)));
    return true;
  }

  /// The pharmacy as this till may sell from it.
  Future<PharmacyData> tillData() => _data;

  Future<SaleState> _loaded(Map<String, Object?> data, {Map<String, Object?>? desk, String? token}) async {
    final d = await (token == null ? _data : _dataFor(token)), c = d.customers.where((x) => x.id == data['customerId']).firstOrNull;
    return SaleState(lines: _linesOf(data, d), customerId: c?.id ?? walkIn, customerName: c?.name ?? 'Walk-in Customer', discount: num0(data['discount']), insured: await _insuredOf(data), desk: desk);
  }

  /// The sale goes to the cashier as a token; the till is cleared for the next customer.
  Future<Map<String, Object?>> sendToCashier({ControlledEntry? controlled, ({List<String> findings, String reason})? safety}) async {
    _unlocked();
    if (ref.read(tillTrainingProvider)) throw CartProblem('Training mode is on: nothing is sent to the cashier.');
    final d = await _data, s = state;
    checkStock(s.lines, d.stock, branchId: d.branch);
    final snap = {...s.toSnapshot(), 'payment': '', 'methodId': '', 'tendered': '', 'cd': controlled?.toJson(), 'safety': safety == null ? null : {'findings': safety.findings, 'reason': safety.reason}, 'proformaId': ?s.proforma?['id']}..remove('parts');
    final t = await _leaving((keep) => ref.read(deskActionsProvider).send(snap, also: keep, mode: wholesale ? 'wholesale' : 'retail', total: totalsOf(s.lines, discount: s.discount, settings: d.settings).total, customerName: s.customerId == walkIn ? '' : s.customerName), () => const SaleState());
    clear();
    return t;
  }

  /// The token on this till goes back to its dispenser.
  Future<void> sendTokenBack(String why) async {
    final t = state.desk;
    if (t == null) return;
    final desk = ref.read(deskActionsProvider);
    if (!(await desk.now()).sales.containsKey('${t['id']}')) await desk.sendBack(t, why);
    clear();
  }

  /// Why the token on this till can no longer be paid, or ''.
  Future<String> tokenGone() async {
    final t = state.desk;
    if (t == null) return '';
    final now = await ref.read(deskActionsProvider).now(), sale = now.sales['${t['id']}'];
    if (sale != null) return 'Token ${t['token']} is already paid (${sale['number']}).';
    return now.lists.waiting.any((x) => x['id'] == t['id']) ? '' : 'Token ${t['token']} was taken back, sent back or ran out. The dispenser must send it again.';
  }

  void payApproved(String by, String byId) => state = state.copyWith(payOk: {'by': by, 'byId': byId});

  /// Add a medicine. Throws [OnlyExpiredLeft] when only expired stock is left; call again with the pharmacist's
  /// [expiredReason] to sell it anyway (recorded in the audit log).
  Future<void> add(Product p, {String? expiredReason}) async {
    final d = await _data;
    final lines = addToCart(
      state.lines,
      p,
      stock: d.stockOf(p.id),
      wholesale: wholesale,
      settings: d.settings,
      sellable: sellableOf(d, p.id),
      expiredReason: expiredReason,
      branchId: d.branch,
    );
    state = state.copyWith(lines: lines, cursor: lines.indexWhere((l) => l.id == p.id));
  }

  /// 1.10 one more of a kit (src/pages/POS.jsx addKit). Throws [KitShort] when the stock can't make it (with the
  /// part to swap), [CartProblem] otherwise.
  Future<void> addKit(Map<String, Object?> rec) async {
    final d = await _data;
    final line = state.lines.where((l) => l.id == '${rec['id']}').firstOrNull;
    final v = d.kitNow(rec, swaps: line?.kit?.swaps ?? const {});
    final lines = addKitToCart(state.lines, v, wholesale: wholesale, names: {for (final p in d.products) p.id: p.name});
    state = state.copyWith(lines: lines, cursor: lines.indexWhere((l) => l.id == v.id));
  }

  /// Swap one of a kit's medicines ([from], the kit's own) for [to] on this sale only; [to] == [from] puts it back
  Future<void> swapKitPart(Map<String, Object?> rec, String from, String to) async {
    final d = await _data;
    final lines = swapKitPartIn(state.lines, rec, from, to, now: (sw) => d.kitNow(rec, swaps: sw), wholesale: wholesale,
        names: {for (final p in d.products) p.id: p.name});
    state = state.copyWith(lines: lines, cursor: lines.indexWhere((l) => l.id == '${rec['id']}'));
  }

  /// The kit's warning was given to the client (ticked on the line, recommendation 5)
  void ackKit(String id, bool on) => _replace(id, (l) => l.copyWith(acked: on));

  /// Medicines staged from the AI omnibar or a scanned prescription (src/pages/POS.jsx stageLines): each added as at
  /// the till, then put in the asked unit (a strip or box when the medicine has that pack) and quantity. FEFO batches
  /// are chosen at checkout as for any line. Returns how many were added and the names that couldn't be (not found,
  /// out of stock, only expired stock left).
  Future<({int added, List<String> missed})> stage(List<({Product? product, String name, int qty, String unit, String directions})> items) async {
    var added = 0;
    final missed = <String>[];
    for (final it in items) {
      final p = it.product;
      if (p == null) {
        missed.add(it.name);
        continue;
      }
      try {
        await add(p);
      } catch (_) {
        missed.add(p.name);
        continue;
      }
      final k = it.unit == 'tablet' ? null : packsOf(p).where((x) => x.name.toLowerCase().contains(it.unit)).firstOrNull;
      if (k != null) {
        try {
          await pack(p.id, k);
        } on CartProblem {
          /* not a whole one in stock: it stays in the unit it started on */
        }
      }
      if (it.qty > 1) {
        try {
          count(p.id, it.qty.toDouble());
        } on CartProblem {
          /* fewer in stock: as many as there are */
        }
      }
      if (it.directions.isNotEmpty) directions(p.id, {'dose': it.directions.length > 120 ? it.directions.substring(0, 120) : it.directions});
      added++;
    }
    return (added: added, missed: missed);
  }

  /// The Advanced UI command bar (Ctrl+K), like the React till: "+qty 2", "-qty 2 3", "qty 2 5", "void 2",
  /// "disc 2 10" (10% off line 2), "disc 10" (10% off the sale), "hold", "pay". Lines are numbered from 1.
  /// Returns what went wrong (null when done) and whether to charge now.
  Future<({String? error, bool pay})> command(String text, {required bool canEditPrice, required bool canDiscount}) async {
    final t = text.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    final lines = state.lines;
    CartLine? rowOf(String n) => lineNumbered(lines, n);

    ({String? error, bool pay}) err(String e) => (error: e, pay: false);
    const ok = (error: null, pay: false);
    try {
      RegExpMatch? m;
      if ((m = RegExp(r'^([+-])\s?qty (\d+)(?: (\d+))?$').firstMatch(t)) != null) {
        final l = rowOf(m![2]!);
        if (l == null) return err('There is no line ${m[2]}');
        final n = int.tryParse(m[3] ?? '1');
        if (n == null) return err('${m[3]} is not a quantity');
        final by = n * (m[1] == '+' ? 1 : -1);
        if (l.count + by <= 0) {
          remove(l.id);
          return err('Line ${m[2]} removed');
        }
        count(l.id, l.count + by);
        cursor(lines.indexOf(l));
        return ok;
      }
      if ((m = RegExp(r'^qty (\d+) (\d+)$').firstMatch(t)) != null) {
        final l = rowOf(m![1]!);
        if (l == null) return err('There is no line ${m[1]}');
        final q = int.tryParse(m[2]!);
        if (q == null) return err('${m[2]} is not a quantity');
        count(l.id, q.toDouble());
        cursor(lines.indexOf(l));
        return ok;
      }
      if ((m = RegExp(r'^void (\d+)$').firstMatch(t)) != null) {
        final l = rowOf(m![1]!);
        if (l == null) return err('There is no line ${m[1]}');
        remove(l.id);
        return ok;
      }
      final st = (await _data).settings;
      double round(double v) => money.round(v, st.decimalPlaces);
      if ((m = RegExp(r'^disc (\d+) (\d+(?:\.\d+)?)%?$').firstMatch(t)) != null) {
        final l = rowOf(m![1]!);
        final pct = double.parse(m[2]!);
        if (l == null) return err('There is no line ${m[1]}');
        if (!canEditPrice) return err('You are not allowed to change prices');
        if (!(pct > 0 && pct < 100)) return err('A discount is between 1 and 99%');
        _replace(l.id, (x) => discounted(x, pct, st.decimalPlaces));
        cursor(lines.indexOf(l));
        return ok;
      }
      if ((m = RegExp(r'^disc (\d+(?:\.\d+)?)%?$').firstMatch(t)) != null) {
        if (!canDiscount) return err('You are not allowed to give discounts');
        final pct = double.parse(m![1]!);
        if (!(pct > 0 && pct < 100)) return err('A discount is between 1 and 99%');
        discount(round(totalsOf(lines, discount: 0, settings: st).subtotal * pct / 100));
        return ok;
      }
      if (t == 'hold') {
        await hold();
        return ok;
      }
      if (t == 'pay' || t == 'checkout' || t == 'charge') return (error: null, pay: true);
    } on CartProblem catch (e) {
      return err(e.message);
    }
    return err('Not a command. Try +qty 2, -qty 2, qty 2 5, void 2, disc 2 10, disc 10, hold or pay');
  }

  /// Tick or untick a line; tick every line; remove the ticked ones.
  void tick(String id) => state = state.copyWith(ticked: state.ticked.contains(id) ? ({...state.ticked}..remove(id)) : {...state.ticked, id});
  void tickAll(bool on) => state = state.copyWith(ticked: on ? {for (final l in state.lines) l.id} : {});
  void removeTicked() => state = state.copyWith(lines: state.lines.where((l) => !state.ticked.contains(l.id)).toList(), ticked: {}, cursor: -1);

  /// Dosage directions for a line's label (empty clears them).
  void directions(String id, Map<String, Object?>? dir) => _replace(id, (x) => dir == null ? x.copyWith(clearDirections: true) : x.copyWith(directions: dir));

  /// Throw a held sale away (recorded in the audit log).
  Future<void> discard(Draft h) async {
    final session = await ref.read(sessionControllerProvider.future);
    final d = await _data;
    await ref.read(recordStoreProvider).update((x) {
      x.del('drafts', h.id);
      x.audit(session?.userName ?? '', 'Draft discarded', '${h.title} · ${h.count.round()} item${h.count.round() == 1 ? '' : 's'}', d.branch);
    });
  }

  /// A scanned or typed barcode: true when it matched a medicine.
  Future<bool> addBarcode(String code) async {
    final p = (await _data).byBarcode[code.trim()];
    if (p == null) return false;
    await add(p);
    return true;
  }

  /// Step 21: sell this line from the scanned pack's batch first.
  void preferBatch(String id, String batchId) => _replace(id, (l) => l.copyWith(preferBatch: batchId));

  void _replace(String id, CartLine Function(CartLine) f) => state = state.copyWith(lines: [for (final l in state.lines) l.id == id ? f(l) : l]);

  void step(String id, int by) {
    final l = state.lines.firstWhere((x) => x.id == id);
    if (l.count + by < 1) return remove(id);
    count(id, l.count + by);
  }

  /// Set how many. More than there are: the most there are, and [CartProblem] says so.
  void count(String id, double n) {
    final l = state.lines.where((x) => x.id == id).firstOrNull;
    if (l == null) return;
    _replace(id, (x) => setCount(x, n));
    final warn = countWarning(l, n);
    if (warn.isNotEmpty) throw CartProblem(warn);
  }

  Future<void> pack(String id, Pack? k) async {
    final d = await _data, p = d.byId[id];
    if (p != null) _replace(id, (x) => choosePack(x, p, k, wholesale: wholesale, settings: d.settings.raw, branchId: d.branch));
  }

  /// A new price for a line (only staff who may change prices: pos.price_edit).
  void price(String id, double perUnitOrPack) => _replace(
    id,
    (x) => x.pack == null
        ? x.copyWith(price: perUnitOrPack)
        : x.copyWith(
            price: perUnitOrPack / x.pack!.size,
            pack: LinePack(name: x.pack!.name, size: x.pack!.size, price: perUnitOrPack),
          ),
  );

  // ---- a payment split over several methods ----
  void startSplit(PharmacyData d) {
    final m = d.methods, cash = (m.where((x) => x.type == 'cash').firstOrNull ?? m.first).name;
    final other = m.where((x) => x.name != cash && x.type != 'momo').firstOrNull ?? m.where((x) => x.name != cash).firstOrNull;
    state = state.copyWith(method: splitMethod, clearTendered: true,
        parts: state.parts.isNotEmpty ? null : [SplitPart(key: uid(), method: cash), SplitPart(key: uid(), method: other?.name ?? cash)]);
  }

  void _setAmount(String key, double? v) => state = state.copyWith(parts: [for (final p in state.parts) p.key == key ? SplitPart(key: key, method: p.method, amount: v) : p]);
  void setPart(String key, {String? method, double? amount}) => method == null
      ? _setAmount(key, amount)
      : state = state.copyWith(parts: [for (final p in state.parts) p.key == key ? SplitPart(key: key, method: method, amount: p.amount) : p]);
  void removePart(String key) => state = state.copyWith(parts: [for (final p in state.parts) if (p.key != key) p]);
  double _left(double due, {String? but}) {
    final left = due - state.parts.where((p) => p.key != but).fold(0.0, (a, p) => a + (p.amount ?? 0));
    return left > 0 ? left : 0;
  }

  /// This part pays the rest of what is due.
  void restPart(String key, double due) => _setAmount(key, _left(due, but: key));
  void addPart(PharmacyData d, double due) {
    final m = d.methods.where((x) => !state.parts.any((p) => p.method == x.name)).firstOrNull ?? d.methods.first;
    state = state.copyWith(parts: [...state.parts, SplitPart(key: uid(), method: m.name, amount: _left(due))]);
  }

  /// The parts with their type and the account each goes into.
  List<Map<String, Object?>> partsOf(PharmacyData d) => [
    for (final p in state.parts)
      () {
        final type = d.methods.where((m) => m.name == p.method).firstOrNull?.type ?? 'other';
        return {'method': p.method, 'type': type, 'amount': p.amount ?? 0, 'bankId': bankOf(type, d.settings)};
      }(),
  ];

  // ---- points, vouchers, short-expiry offers ----
  void usePoints(int n) => state = state.copyWith(points: n);
  void voucher(Map<String, Object?>? v) => state = v == null ? state.copyWith(clearVoucher: true) : state.copyWith(voucher: v);

  /// The batches each line will come from, as it will be sold.
  Map<String, List<Allocation>> takesOf(PharmacyData d) {
    final prefer = {for (final l in state.lines) l.id: l.preferBatch};
    return basketSplit([for (final l in state.lines) (id: l.id, qty: l.qty, kit: l.kit != null, allowExpired: l.allowExpired)],
        (id) => preferFirst(d.stock.batchesOf(id), prefer[id]));
  }

  /// Give the short-expiry offer on a line, approved by [by]. Says what went wrong, or null.
  Future<String?> giveOffer(String id, double pct, String by) async {
    final d = await _data;
    CartLine? line() => state.lines.where((l) => l.id == id).firstOrNull;
    final l = line();
    if (l == null) return null;
    var price = clearancePrice(l.price, l.cost, pct);
    // a till that isn't told costs asks the cloud, so an offer never goes below cost
    final view = (await SyncConfig.load(ref.read(appDatabaseProvider))).view ?? 'all';
    if (costlessView(view)) {
      try {
        final reply = await ref.read(cloudApiProvider).post('/api/offer-price', {'id': id, 'price': l.price}, timeout: const Duration(seconds: 8));
        price = num0(reply['price']);
      } catch (_) {
        return 'This offer needs the internet: its price could not be checked. Sell at the full price, or try again.';
      }
      if (!(price > 0)) return null;
    }
    if (line()?.price != l.price) return null; // changed while it was asked
    if (!(price < l.price)) return '${l.name} is already at its cost price';
    _replace(id, (x) => _priced(x, price, d.settings.decimalPlaces, {'pct': numOut(pct), 'by': by, 'was': numOut(l.price)}));
    return null;
  }

  static CartLine _priced(CartLine l, double price, int decimals, Map<String, Object?>? offer) {
    final k = l.pack;
    return l.copyWith(price: price, clearance: offer, pack: k == null ? null : LinePack(name: k.name, size: k.size, price: money.round(price * k.size, decimals)));
  }

  Future<void> endOffer(String id) async {
    final d = await _data;
    _replace(id, (l) => l.clearance == null ? l : _priced(l, num0(l.clearance!['was']), d.settings.decimalPlaces, null));
  }

  /// More of a line than expires soon: its full price is back. The names of the lines this happened to.
  Future<List<String>> endStaleOffers() async {
    if (state.desk != null) return const []; // paid as it was sent
    if (!state.lines.any((l) => l.clearance != null)) return const [];
    final d = await _data, rule = clearanceRule(d.settings.raw), takes = takesOf(d);
    final stale = [for (final l in state.lines) if (l.clearance != null && clearanceFor(rule, takes[l.id] ?? const [])?.all != true) l];
    for (final l in stale) {
      await endOffer(l.id);
    }
    return [for (final l in stale) l.name];
  }

  void remove(String id) => state = state.copyWith(lines: state.lines.where((l) => l.id != id).toList(), cursor: -1);
  /// the sale's lines now (for Undo)
  List<CartLine> get lines => state.lines;
  /// Undo: put back the lines as they were before a remove or a clear
  void restoreLines(List<CartLine> lines) => state = state.copyWith(lines: lines, cursor: -1);
  void clear() => state = const SaleState();

  /// Another client: points, and a voucher made for one client, are theirs, not the new one's.
  void customer(String id, String name) {
    final other = id != state.customerId, only = '${state.voucher?['customerId'] ?? ''}';
    state = state.copyWith(customerId: id, customerName: name, points: other ? 0 : null, clearVoucher: only.isNotEmpty && only != id);
  }
  void scannedFor(String patient, String prescriber) => state = state.copyWith(scanned: (patient: patient, prescriber: prescriber));
  void register(ControlledEntry e) => state = state.copyWith(controlled: e);
  void discount(double v) => state = state.copyWith(discount: v < 0 ? 0 : v);
  void method(PaymentMethod m) => state = state.copyWith(method: m, clearTendered: true);
  void tendered(double? v) => state = v == null ? state.copyWith(clearTendered: true) : state.copyWith(tendered: v);
  void cursor(int i) => state = state.copyWith(cursor: i);

  /// step 22: bill an insurer's scheme for this sale (null = not insured); the member number defaults to the client's
  void insure(Insured? x) => state = x == null ? state.copyWith(clearInsured: true) : state.copyWith(insured: x);
  void memberNo(String v) => state.insured == null ? null : state = state.copyWith(insured: state.insured!.withMember(v));

  /// Put the sale on hold (a draft, on every device) and start a new one.
  /// [next]: what the till shows after it (a held sale being opened)
  Future<Draft?> hold({SaleState next = const SaleState()}) async {
    if (ref.read(tillTrainingProvider)) throw CartProblem('Training mode: sales are not held. Turn training off to hold a real sale.');
    if (state.lines.isEmpty) return null;
    final held = await _heldOf(state);
    final rec = await _leaving((keep) => ref.read(recordStoreProvider).update((d) {
      keep(d);
      final open = _resuming;
      if (open != null) d.del('drafts', open);
      return d.put('drafts', held(d.now));
    }), () => next);
    clear();
    return Draft.fromRecord(rec);
  }

  /// [s] as a held sale's record, ready to be saved
  Future<Map<String, Object?> Function(String now)> _heldOf(SaleState s) async {
    final session = await ref.read(sessionControllerProvider.future);
    final data = await _data;
    final t = totalsOf(s.lines, discount: s.discount, settings: data.settings); // points and vouchers are never held
    final id = uid();
    return (now) => {
      'id': id,
      'kind': 'sale',
      'branchId': data.branch,
      'mode': wholesale ? 'wholesale' : 'retail',
      'userId': session?.userId ?? '',
      'userName': session?.userName ?? '',
      'order': _holdFirst ? heldOrderBefore(data, wholesale) : DateTime.now().millisecondsSinceEpoch,
      'startedAt': now,
      'title': s.customerId != walkIn ? s.customerName : s.lines.first.name,
      'count': s.lines.length,
      'total': t.total,
      'data': {...s.toSnapshot(), 'id': id},
    };
  }

  /// The held sale being opened leaves the list in the same step that holds the current one.
  String? _resuming;
  bool _holdFirst = false;

  /// Give a held sale a name anyone at the counter will recognise ("Lady in blue"); empty: the usual one.
  Future<void> nameHeld(Draft h, String label) async {
    final v = label.trim();
    final store = ref.read(recordStoreProvider);
    await store.update((d) async {
      final rec = await store.get('drafts', h.id);
      if (rec == null) return;
      final data = {...?(rec['data'] as Map?)?.cast<String, Object?>()};
      if (v.isEmpty) {
        data.remove('label');
      } else {
        data['label'] = v;
      }
      d.put('drafts', {...rec, if (v.isNotEmpty) 'title': v, 'data': data});
    });
  }

  /// Carry on with a held sale (it leaves the held list; the current sale, if any, is held first).
  /// [back]: going round the held sales the other way, so the current one goes to the front of the list.
  Future<void> resume(Draft h, {bool back = false}) async {
    _unlocked();
    final data = h.data ?? const {};
    final d = await _data;
    final lines = _linesOf(data, d);
    final c = d.customers.where((x) => x.id == data['customerId']).firstOrNull;
    final next = SaleState(
      lines: lines,
      customerId: c?.id ?? walkIn,
      customerName: c?.name ?? 'Walk-in Customer',
      discount: ((data['discount'] as num?) ?? 0).toDouble(),
      method: _methodOf(data, d),
      parts: _partsIn(data, d),
      tendered: data['tendered'] == null || data['tendered'] == '' ? null : num0(data['tendered']),
      insured: await _insuredOf(data),
      desk: data['desk'] is Map ? rec(data['desk']) : null,
    );
    if (state.lines.isNotEmpty) {
      _resuming = h.id;
      _holdFirst = back;
      try {
        await hold(next: next);
      } finally {
        _resuming = null;
        _holdFirst = false;
      }
    } else {
      await _leaving((keep) => ref.read(recordStoreProvider).update((x) {
        keep(x);
        x.del('drafts', h.id);
      }), () => next);
    }
    state = next;
  }

  /// step 22: the insurer and scheme a kept or held sale was billed to (insKey "insurer|scheme", as the React till keeps it)
  Future<Insured?> _insuredOf(Map<String, Object?> snap) async {
    final key = '${snap['insKey'] ?? ''}';
    if (key.isEmpty) return null;
    final c = schemeChoices(await ref.read(recordStoreProvider).rows('insurers')).where((x) => x.key == key).firstOrNull;
    return c == null ? null : Insured(insurer: c.insurer, scheme: c.scheme, memberNo: '${snap['memberNo'] ?? ''}');
  }

  /// Complete the sale. Returns the saved sale; on any problem nothing is saved and the sale stays as it is.
  /// Step 8: would this credit sale take the client over their credit limit? (what they owe as on the Debtors page)
  Future<({double limit, double owed, double adds})?> creditCheck() async {
    final d = await _data;
    final method = state.method ?? d.methods.first;
    final due = dueOf(state.insured, state.totals(d.settings).total, d.settings);
    final settled = settledOf(Checkout(method: method, parts: partsOf(d)), due, d.settings);
    if ((method.type != 'credit' && !((settled?.credit ?? 0) > 0)) || state.customerId == walkIn) return null;
    final c = d.customers.where((x) => x.id == state.customerId).firstOrNull;
    final limit = (c?.raw['creditLimit'] as num?)?.toDouble() ?? 0;
    if (!(limit > 0)) return null;
    final store = ref.read(recordStoreProvider);
    final owed = customerBalance(state.customerId, (await store.watchWhere('sales', 'customerId', state.customerId).first).map(Sale.fromRecord), await store.keptRows('payments'), win: await store.balanceWindow());
    return overLimit(limit: limit, owed: owed, total: due, tendered: settled?.paid ?? state.tendered);
  }

  /// A practice sale: the receipt's record only. Nothing is written anywhere; the till is cleared.
  Future<Map<String, Object?>> practice({required String method, required double paid, double? tendered}) async {
    final d = await _data;
    final session = await ref.read(sessionControllerProvider.future);
    final t = state.totals(d.settings), rw = t.rewards, settled = settledOf(Checkout(method: state.method ?? d.methods.first, parts: partsOf(d)), paid, d.settings);
    _practiceCount++;
    final rec = <String, Object?>{
      'id': 'training-$_practiceCount', 'number': 'TRAINING-$_practiceCount', 'date': DateTime.now().toIso8601String(), 'training': true,
      'items': [
        for (final (k, l) in state.lines.indexed)
          {'id': l.id, 'name': l.name, 'qty': l.qty, 'price': l.price, 'taxCategory': t.lines[k].taxCategory, 'tax': t.lines[k].tax,
            if (l.pack != null) 'pack': {'name': l.pack!.name, 'size': l.pack!.size, 'count': l.count, 'price': l.pack!.price}, if (l.directions != null) 'directions': l.directions},
      ], 'taxRate': d.settings.taxRate, 'taxBreakdown': t.breakdown,
      'subtotal': t.subtotal, 'discount': t.discount, 'tax': t.tax, 'total': t.total, 'paid': settled?.paid ?? paid, 'tendered': settled?.tendered ?? tendered ?? paid,
      if (settled != null) 'payments': settled.payments,
      if (rw.total > 0) 'rewards': {if (rw.points > 0) ...{'points': rw.points, 'pointsValue': rw.pointsValue}, if (rw.voucherValue > 0) ...{'voucherCode': state.voucher!['code'], 'voucherValue': rw.voucherValue}},
      'payment': method, 'customerId': state.customerId, 'customerName': state.customerName, 'cashier': session?.userName ?? '', 'status': 'completed',
    };
    clear();
    return rec;
  }

  static int _practiceCount = 0;

  Future<Map<String, Object?>> complete({ControlledEntry? controlled, String? momoRef, Map<String, Object?>? momo, bool rxChecked = false, Map<String, Object?>? creditOver, ({List<String> findings, String reason})? safety, String? saleId}) async {
    if (ref.read(tillTrainingProvider)) throw CartProblem('Training mode is on: this sale would not be real.'); // never saved while training
    // the sale as it is now: a line scanned while the sale is being saved is not part of it, and stays on the till
    final d = await _data;
    final s = state.copyWith(lines: asNow(state.lines, d));
    final session = await ref.read(sessionControllerProvider.future);
    final method = s.method ?? d.methods.first, store = ref.read(recordStoreProvider);
    final have = s.customerId == walkIn || !loyaltyOf(d.settings.raw).on ? 0.0 : await clientPoints(store, s.customerId);
    if (s.points > have) throw CartProblem('${s.customerName} has only ${money.formatQty(have)} points now. Remove the points and charge again.');
    // clear only what was sold (by line, so a sold medicine is never left on to be sold twice)
    final sold = {for (final l in s.lines) l.id};
    SaleState left() => SaleState(lines: [for (final l in state.lines) if (!sold.contains(l.id)) l]);
    final sale = await _leaving((keep) => completeSale(
      store,
      cart: s.lines,
      c: Checkout(
        method: method,
        tendered: s.tendered,
        customerId: s.customerId,
        customerName: s.customerName,
        discount: s.discount,
        controlled: controlled,
        momoRef: momoRef,
        momo: momo,
        rxChecked: rxChecked,
        creditOver: creditOver,
        insured: s.insured,
        safety: safety,
        parts: partsOf(d),
        points: s.points,
        pointsHave: have,
        voucher: s.voucher,
      ),
      settings: d.settings,
      stock: d.stock,
      wholesale: wholesale,
      cashier: session?.userName ?? '',
      branchId: d.branch,
      saleId: saleId,
      desk: s.desk,
      payApproval: s.payOk,
      proformaId: s.desk != null ? rec(s.desk!['data'])['proformaId']?.toString() : s.proforma?['id']?.toString(),
      also: (x, sale) {
        keep(x);
        if (s.proforma != null) x.put('proformas', {...s.proforma!, 'status': 'Converted', 'saleNumber': sale['number']});
      },
    ), left);
    state = left();
    return sale;
  }

  /// Save the sale as a proforma (quotation) and start a new one.
  Future<Map<String, Object?>> proformaNow() async {
    if (ref.read(tillTrainingProvider)) throw CartProblem('Training mode: proformas are not saved. Turn training off to make a real one.');
    if (state.points > 0 || state.voucher != null) throw CartProblem('Take the loyalty points or voucher off first: they are used when the sale is charged, not on a quotation');
    final d = await _data;
    final session = await ref.read(sessionControllerProvider.future);
    final pf = await _leaving((keep) => saveProforma(
      also: keep,
      ref.read(recordStoreProvider),
      cart: state.lines,
      discount: state.discount,
      settings: d.settings,
      wholesale: wholesale,
      customerId: state.customerId,
      customerName: state.customerName,
      by: session?.userName ?? '',
      branchId: d.branch,
    ), () => const SaleState());
    clear();
    return pf;
  }

  /// Load a proforma into this till to sell it (prices as quoted, quantities up to what is in stock).
  Future<void> loadProforma(Map<String, Object?> pf) async {
    _unlocked();
    final d = await _data;
    final kitRecs = {for (final k in d.kits) '${k['id']}': k};
    final lines = <CartLine>[
      // a kit on the quotation: its medicines as they are now (with the quotation's swaps), at the quoted price
      for (final i in ((pf['items'] as List?) ?? const []).cast<Map>())
        if (kitRecs['${i['id']}'] != null)
          () {
            final swaps = i['swaps'] is Map ? {for (final e in (i['swaps'] as Map).entries) '${e.key}': '${e.value}'} : const <String, String>{};
            final v = d.kitNow(kitRecs['${i['id']}']!, swaps: swaps);
            final most = kitMost(v, const []);
            return kitCartLine(v, wholesale: wholesale, most: most, swaps: swaps, names: {for (final p in d.products) p.id: p.name})
                .copyWith(price: ((i['price'] as num?) ?? v.price).toDouble(), qty: [((i['qty'] as num?) ?? 1).toDouble(), most].reduce((a, b) => a < b ? a : b));
          }(),
      for (final i in ((pf['items'] as List?) ?? const []).cast<Map>())
        if (kitRecs['${i['id']}'] == null && d.stockOf('${i['id']}') > 0)
          CartLine(
            id: '${i['id']}',
            name: '${i['name']}',
            price: ((i['price'] as num?) ?? 0).toDouble(),
            cost: ((i['cost'] as num?) ?? 0).toDouble(),
            qty: [((i['qty'] as num?) ?? 1).toDouble(), d.stockOf('${i['id']}')].reduce((a, b) => a < b ? a : b),
            max: d.stockOf('${i['id']}'),
            rx: d.byId['${i['id']}']?.rx ?? false,
            controlled: d.byId['${i['id']}']?.controlled ?? false,
            taxCategory: d.byId['${i['id']}']?.raw['taxCategory'] as String?,
          ),
    ];
    state = SaleState(
      lines: lines,
      customerId: '${pf['customerId'] ?? walkIn}',
      customerName: '${pf['customerName'] ?? 'Walk-in Customer'}',
      discount: ((pf['discount'] as num?) ?? 0).toDouble(),
      method: state.method,
      proforma: pf['id'] == null ? null : pf, // medicines from a scanned prescription are not a proforma
    );
  }
}
