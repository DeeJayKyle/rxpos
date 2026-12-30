// Loyalty points and vouchers, ported from src/loyalty.ts. A client's points are never stored as a running figure: each
// sale carries what it earned (`pointsEarned`) and spent (`rewards.points`), and the balance is their sum. Rewards come
// off before tax like a discount, but are kept apart from it (`rewards`).
import 'dart:math' as math;

import 'package:intl/intl.dart';

import 'js.dart';
import 'money.dart';

typedef LoyaltyRules = ({bool on, double spend, double worth, int minRedeem});

/// The pharmacy's loyalty rules (settings.loyalty), with defaults for anything not set.
LoyaltyRules loyaltyOf(Rec? settings) {
  final l = rec(settings?['loyalty']);
  double pos(Object? v, double d) {
    final x = v == null ? double.nan : jsNumber(v);
    return x.isFinite && x > 0 ? x : d;
  }

  return (on: l['on'] != false, spend: pos(l['spend'], 1000), worth: pos(l['worth'], 10), minRedeem: math.max(1, pos(l['minRedeem'], 100).floor()));
}

bool _isClient(Object? id) => id != null && id != '' && id != 'walk-in';

/// Whole points a payment of [amount] earns (none for the walk-in client or with loyalty off).
int pointsFor(num amount, LoyaltyRules? cfg, Object? customerId) =>
    cfg == null || !cfg.on || !_isClient(customerId) ? 0 : math.max(0, (amount / cfg.spend + 1e-9).floor());

/// What [points] are worth off a sale.
double pointsValue(num points, LoyaltyRules cfg, [int decimals = 0]) => round(math.max(0, points.floor()) * cfg.worth, decimals);

/// The most points a client may spend on a sale of [amount]: none below the minimum.
int maxRedeem(num balance, num amount, LoyaltyRules? cfg) {
  if (cfg == null || !cfg.on) return 0;
  final most = math.min(balance.floor(), (amount / cfg.worth + 1e-9).floor());
  return most >= cfg.minRedeem ? most : 0;
}

/// The money a sale's rewards took off (points and voucher).
double rewardOf(Rec? sale) => num0(rec(sale?['rewards'])['pointsValue']) + num0(rec(sale?['rewards'])['voucherValue']);

/// A sale's points for one client: earned − spent on its day; a refund reverses them on the refund's day.
List<Rec> pointsEntries(Rec? r) {
  if (r == null || truthy(r['deleted']) || truthy(r['returnOf']) || !_isClient(r['customerId'])) return [];
  final earned = num0(r['pointsEarned']).floor(), used = num0(rec(r['rewards'])['points']).floor(), day = truthy(r['date']) ? r['date'] : '';
  if (earned == used) return [];
  return [
    {'kind': 'points', 'key': r['customerId'], 'date': day, 'amount': earned - used},
    if (r['status'] == 'refunded') {'kind': 'points', 'key': r['customerId'], 'date': truthy(r['refundedAt']) ? r['refundedAt'] : day, 'amount': used - earned},
  ];
}

// ---- vouchers ----
const _alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L: read out over the phone or typed from a slip

/// A new voucher code, e.g. "V-7KQ2MX".
String voucherCode([math.Random? random]) {
  final r = random ?? math.Random.secure();
  return 'V-${[for (var i = 0; i < 6; i++) _alphabet[r.nextInt(_alphabet.length)]].join()}';
}

/// A code as typed or scanned → its stored form: capitals, no spaces, "V-" in front.
String normCode(Object? c) {
  final t = '${c ?? ''}'.toUpperCase().replaceAll(RegExp('[^A-Z0-9]'), '');
  return t.isEmpty ? '' : 'V-${t.startsWith('V') && t.length == 7 ? t.substring(1) : t}';
}

enum VoucherState { used, cancelled, expired, active }

/// A voucher's state on [day] (YYYY-MM-DD).
VoucherState voucherState(Rec v, String day) {
  if (truthy(v['usedAt']) || truthy(v['usedSaleId'])) return VoucherState.used;
  if (truthy(v['cancelled'])) return VoucherState.cancelled;
  if (truthy(v['expiry']) && firstOf(v['expiry'], 10).compareTo(day) < 0) return VoucherState.expired;
  return VoucherState.active;
}

/// Finds a voucher by its code; [error] says why it can't be used today.
({Rec? voucher, String? error}) checkVoucher(Iterable<Rec> vouchers, Object? code, String day) {
  final c = normCode(code);
  if (c.isEmpty) return (voucher: null, error: 'Enter the voucher code');
  final v = vouchers.where((x) => !truthy(x['deleted']) && normCode(x['code']) == c).firstOrNull;
  if (v == null) return (voucher: null, error: 'No voucher $c');
  final name = 'Voucher ${v['code']}';
  return (
    voucher: v,
    error: switch (voucherState(v, day)) {
      VoucherState.used => '$name was already used${truthy(v['usedNumber']) ? ' (${v['usedNumber']})' : ''}',
      VoucherState.cancelled => '$name was cancelled',
      VoucherState.expired => '$name expired on ${firstOf(v['expiry'], 10)}',
      VoucherState.active => num0(v['value']) > 0 ? null : '$name has no value',
    },
  );
}

(String, double, String, String, bool) _view(Rec v) => ('${v['code'] ?? ''}', num0(v['value']), '${v['expiry'] ?? ''}', '${v['customerId'] ?? ''}', truthy(v['cancelled']));

/// The till marking an unused voucher used by a sale, and nothing else.
bool isUseOnly(Rec? old, Rec? now) =>
    old != null && now != null && !truthy(old['usedAt']) && !truthy(old['usedSaleId']) && truthy(now['usedAt']) && truthy(now['usedSaleId']) && _view(old) == _view(now);

/// What a sale's voucher and points take off [amount] (subtotal − discount), never more than it.
({int points, double pointsValue, double voucherValue, double total}) applyRewards({required num amount, num points = 0, Rec? voucher, LoyaltyRules? cfg, int decimals = 0}) {
  var left = math.max(0.0, amount.toDouble());
  final off = voucher == null ? 0.0 : round(math.min(num0(voucher['value']), left), decimals);
  left -= off;
  final p = math.min(points.floor(), (left / (cfg?.worth ?? 1) + 1e-9).floor());
  final value = p > 0 ? pointsValue(p, cfg!, decimals) : 0.0;
  return (points: p > 0 ? p : 0, pointsValue: value, voucherValue: off, total: off + value);
}

final _grouped = NumberFormat('#,##0.###', 'en_US');

/// A sale's rewards as receipt lines: (label, amount taken off).
List<(String, num)> rewardLines(Rec? sale) {
  final r = rec(sale?['rewards']);
  return [
    if (num0(r['pointsValue']) > 0) ('Loyalty points (${_grouped.format(num0(r['points']))})', tidy(num0(r['pointsValue']))),
    if (num0(r['voucherValue']) > 0) ('Voucher ${r['voucherCode'] ?? ''}'.trim(), tidy(num0(r['voucherValue']))),
  ];
}

/// The receipt's points line, e.g. "Points earned: 12 · Points balance: 340" ('' when the sale has none).
String pointsLine(Rec? sale) => [
      if (truthy(sale?['pointsEarned'])) 'Points earned: ${_grouped.format(num0(sale!['pointsEarned']))}',
      if (sale?['pointsBalance'] != null) 'Points balance: ${_grouped.format(num0(sale!['pointsBalance']))}',
    ].join(' · ');
