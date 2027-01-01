// The cashier desk as the app uses it (src/usedesk.ts; the rules are in core/rules/cashier_desk.dart): the live lists for
// this branch, and what a person does with a token. The till, the desk page and the alerts share these, so a token is
// changed in one way only.
import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/presentation/widgets.dart' show Money;
import '../../../core/rules/cashier_desk.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart';
import '../../auth/application/session_controller.dart';

typedef Desk = ({bool on, DeskLists lists, Map<String, Rec> sales});
const Desk deskOff = (on: false, lists: noDesk, sales: {});

/// Something about a token can't be done; [message] says why.
class DeskProblem implements Exception {
  DeskProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

bool deskOnAt(PharmacyData d) => deskOn(d.features, d.settings.raw, d.branch);

/// Tokens run out as time passes.
final _halfMinute = StreamProvider.autoDispose<int>((ref) => Stream.periodic(const Duration(seconds: 30), (n) => n));

final deskProvider = Provider.autoDispose<Desk>((ref) {
  final d = ref.watch(pharmacyProvider).value;
  if (d == null || !deskOnAt(d)) return deskOff;
  final drafts = ref.watch(tableProvider('drafts')).value, sales = ref.watch(deskSalesProvider).value;
  if (drafts == null || sales == null) return deskOff;
  ref.watch(_halfMinute);
  final paid = deskSales(sales);
  return (on: true, lists: deskLists(drafts, d.branch, paid), sales: paid);
});

/// Stock less what waiting tokens have reserved (the token being paid may use its own).
PharmacyData lessTokens(PharmacyData d, List<Rec> waiting, String except) {
  final kept = reservedUnits(waiting, except);
  return kept.isEmpty ? d : d.withStock(d.stock.less(kept));
}

final deskActionsProvider = Provider<DeskActions>(DeskActions.new);

class DeskActions {
  DeskActions(this._ref);
  final Ref _ref;

  RecordStore get _store => _ref.read(recordStoreProvider);
  Future<({String id, String name, PharmacyData d})> get _me async {
    final s = await _ref.read(sessionControllerProvider.future);
    return (id: s?.userId ?? '', name: s?.userName ?? '', d: await _ref.read(pharmacyProvider.future));
  }

  /// The desk as the records say now, from the database.
  Future<Desk> now() async {
    final d = await _ref.read(pharmacyProvider.future);
    if (!deskOnAt(d)) return deskOff;
    final paid = deskSales(await _store.rows('sales'));
    return (on: true, lists: deskLists(await _store.rows('drafts'), d.branch, paid), sales: paid);
  }

  Future<bool> _paid(String id) async => deskSales(await _store.rows('sales')).containsKey(id);

  /// The token as it is now, changed; nothing happens when it is gone, paid, or [ok] says no.
  Future<Rec> _change(Rec t, Rec Function(Edit e) patch, {({String action, String words})? log, bool Function(Rec x)? ok}) async {
    final me = await _me;
    return _store.update((e) async {
      final x = await _store.get('drafts', '${t['id']}');
      if (x == null || !(ok?.call(x) ?? true) || await _paid('${t['id']}')) throw DeskProblem('Not saved: this token was changed at another till');
      final out = e.put('drafts', {...x, ...patch(e)});
      if (log != null) e.audit(me.name, log.action, 'Token ${t['token']}: ${log.words}', me.d.branch);
      return out;
    });
  }

  /// A sale from the till becomes a token.
  Future<Rec> send(Rec snap, {required String mode, required double total, String customerName = '', void Function(Edit e)? also}) async {
    final me = await _me, branch = me.d.branch, last = deviceValueProvider('desk-token:$branch'), tillKey = deviceValueProvider('desk-till');
    var till = await _ref.read(tillKey.future);
    if (till == null) await _ref.read(tillKey.notifier).set(till = uid());
    Rec? before;
    try {
      before = rec(jsonDecode(await _ref.read(last.future) ?? 'null'));
    } catch (_) {/* none */}
    final token = await _store.update((e) async {
      final drafts = await _store.rows('drafts');
      final t = deskRecord(snap,
          userId: me.id, user: me.name, branch: branch, mode: mode, till: till!, total: total, customerName: customerName, hours: deskHours(me.d.settings.raw), at: e.now,
          token: nextToken(drafts, await _store.rows('sales'), branch: branch, till: till!, last: before, at: e.now));
      for (final x in oldTokens(drafts)) {
        e.del('drafts', '${x['id']}');
      }
      e.put('drafts', t);
      also?.call(e);
      e.audit(me.name, 'Sent to cashier', 'Token ${t['token']}: ${t['count']} item${t['count'] == 1 ? '' : 's'}, ${me.d.settings.money(total)}', branch);
      return t;
    });
    await _ref.read(last.notifier).set(jsonEncode(lastToken('${token['token']}', '${token['sentAt']}')));
    return token;
  }

  /// A cashier opens it: held for them a few minutes, and it can't run out while they take the money.
  Future<Rec> take(Rec t) async {
    final me = await _me;
    final until = DateTime.now().toUtc().add(const Duration(minutes: 15)), was = DateTime.tryParse('${t['expiresAt']}') ?? until;
    return _change(t, (e) => {'taking': {'byId': me.id, 'by': me.name, 'at': e.now}, 'expiresAt': (was.isAfter(until) ? was : until).toUtc().toIso8601String()},
        ok: (x) => x['status'] == 'waiting' && takenBy(x, me.id).isEmpty);
  }

  Future<void> sendBack(Rec t, String why) async {
    final me = await _me;
    await _change(t, (_) => {'status': 'returned', 'taking': null, 'returnedBy': me.name, 'returnedWhy': why}, log: (action: 'Sent back by the cashier', words: why.isEmpty ? 'no reason given' : why));
  }

  Future<void> sendAgain(Rec t) async {
    final st = (await _me).d.settings, until = DateTime.now().toUtc().add(Duration(milliseconds: (deskHours(st.raw) * 36e5).round()));
    await _change(t, (_) => {'status': 'waiting', 'taking': null, 'expiresAt': until.toIso8601String()}, log: (action: 'Sent to cashier again', words: st.money(num0(t['total']))));
  }

  /// Taken off the desk: to change it at the till ([reopened]), or because the customer left.
  Future<void> remove(Rec t, {required bool reopened, void Function(Edit e)? also}) async {
    final me = await _me;
    await _store.update((e) async {
      final x = await _store.get('drafts', '${t['id']}');
      if (x == null || await _paid('${t['id']}')) throw DeskProblem('Not saved: this token has just been paid');
      final who = takenBy(x, me.id);
      if (who.isNotEmpty) throw DeskProblem('Not saved: $who is taking the payment now');
      e.del('drafts', '${t['id']}');
      also?.call(e);
      e.audit(me.name, reopened ? 'Token taken back' : 'Token cancelled', 'Token ${t['token']}: ${me.d.settings.money(num0(t['total']))}, sent by ${t['userName']}', me.d.branch);
    });
  }

  /// The medicine was given to the customer.
  Future<void> handOver(PaidToken x) async {
    final me = await _me, t = x.token, sale = x.sale;
    await _store.update((e) async {
      final now = await _store.get('drafts', '${t['id']}');
      e.put('drafts', {
        ...now ?? {...({...t}..remove('gone')), 'kind': 'desk', 'data': null},
        'status': 'handed', 'taking': null, 'handedBy': me.name, 'handedById': me.id, 'handedAt': e.now, 'saleId': sale['id'], 'saleNumber': sale['number'],
      });
      e.audit(me.name, 'Medicine handed over', '${sale['number']}, token ${t['token']}: paid to ${sale['cashier']}', me.d.branch);
    });
  }
}
