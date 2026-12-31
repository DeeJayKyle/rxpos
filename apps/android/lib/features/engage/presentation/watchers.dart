// What runs in the background while the app is open (src/engage.jsx AlertWatcher, MessageWatcher, WeatherLogger,
// HourlyReminder; src/pages/Weekly.jsx WeeklyPopup):
//  • a pop-up with a sound when an alert appears or grows, at most once per kind per day (at the till only urgent ones)
//  • a pop-up for new team messages and client replies (not while Chat is open)
//  • the outside temperature and humidity logged every 6 hours from the weather
//  • at the top of each hour a soft chime with what needs doing; room and fridge readings at 06, 12, 18; greetings with
//    the day's health tip (and WHO alerts nearby) at 08, 14 and 16, also posted to the team chat
//  • last week at a glance, once at the start of each week
// Nothing pops up in quiet hours.
import 'package:rxpos/core/theme/themes.dart' show TonesOfContext;
import 'dart:async';
import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/sound/sounds.dart';
import '../../../core/rules/js.dart' show jsRound, num0, truthy;
import '../../../core/rules/show_date.dart' show showDate;
import '../../reports/presentation/report_table.dart' show countOf;
import '../../cashier_desk/application/desk.dart';
import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/notify/os_notifications.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/branch_rules.dart' show hoursOf;
import '../../../core/rules/dates.dart';
import '../../../core/rules/health_tips.dart';
import '../../ai/data/scans.dart';
import '../../sync_status/application/sync_controller.dart';
import '../../alerts/application/alerts_provider.dart';
import '../../alerts/domain/alerts.dart';
import '../../alerts/presentation/notification_bell.dart';
import '../../auth/application/session_controller.dart';
import '../../chat/domain/chat.dart';
import '../../extras/domain/extras.dart';
import '../../reports/domain/weekly.dart';
import '../../storage/application/weather_controller.dart';
import '../application/popups.dart';
import '../domain/engage.dart';

/// Switched off in tests that don't look at it (pop-ups would cover what they tap).
final engageOnProvider = Provider<bool>((_) => true);

/// The time the reminders follow (replaced in tests).
final engageClockProvider = Provider<DateTime Function()>((_) => DateTime.now);

String _hm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

Widget alertList(BuildContext context, List<Alert> items, VoidCallback close) => Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final a in items)
        InkWell(
          onTap: () {
            close();
            context.go(a.to);
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(children: [Icon(a.icon, size: 15, color: toneColor(context, a.tone)), const SizedBox(width: 8), Expanded(child: Text(a.text))]),
          ),
        ),
    ]);

/// What was said already since the app opened: the closing time's day, and who heard about yesterday
String _closingSaid = '';
final _yesterdaySaid = <String>{};

/// Minutes left until [close] ("21:00"); null when no time is set
int? minutesToClose(String close, DateTime now) {
  final m = RegExp(r'^(\d\d):(\d\d)$').firstMatch(close);
  return m == null ? null : int.parse(m[1]!) * 60 + int.parse(m[2]!) - now.hour * 60 - now.minute;
}

class EngageWatchers extends ConsumerStatefulWidget {
  const EngageWatchers({super.key, required this.location});
  final String location;
  @override
  ConsumerState<EngageWatchers> createState() => EngageWatchersState();
}

class EngageWatchersState extends ConsumerState<EngageWatchers> {
  Timer? _alertTimer, _hourTimer, _weeklyTimer, _closingTimer, _yesterdayTimer, _scanTimer, _scansTimer;
  String? _since; // the newest message seen
  StreamSubscription<String>? _tapped;
  Map<String, Object?>? _who; // WHO alerts, kept for 3 hours
  DateTime? _whoAt;
  final _subs = <ProviderSubscription<Object?>>[];

  bool get _selling => widget.location.startsWith('/pos');

  /// The number on the app icon: unread chat and transfers on their way here (src/App.jsx setBadge).
  int get _unread {
    final c = ref.read(navCountsProvider);
    return (c['chat'] ?? 0) + (c['transfers'] ?? 0);
  }

  /// Also as a system notification while RxPOS is in the background.
  void _system(String title, String body, {String? to, String? tag}) => ref.read(systemNoticesProvider).notify(title, body, count: _unread, to: to, tag: tag);
  DateTime _now() => ref.read(engageClockProvider)();

  @override
  void initState() {
    super.initState();
    if (!ref.read(engageOnProvider)) return;
    _subs.add(ref.listenManual<List<Alert>>(alertsProvider, (_, next) => _alertsChanged(next), fireImmediately: true));
    _subs.add(ref.listenManual<AsyncValue<List<Map<String, Object?>>>>(tableProvider('messages'), (_, next) {
      final rows = next.value;
      if (rows != null) _messages(rows);
    }, fireImmediately: true));
    _subs.add(ref.listenManual<WeatherState>(weatherProvider, (_, next) => _logWeather(next), fireImmediately: true));
    _subs.add(ref.listenManual<Map<String, int>>(navCountsProvider, (_, next) => ref.read(systemNoticesProvider).countIs((next['chat'] ?? 0) + (next['transfers'] ?? 0))));
    _subs.add(ref.listenManual<Desk>(deskProvider, (_, next) => _desk(next), fireImmediately: true));
    _tapped = ref.read(osNotifyProvider).tapped.listen((to) {
      if (mounted) GoRouter.of(context).go(to);
    });
    _armHour();
    _weeklyTimer = Timer(const Duration(seconds: 9), _weekly);
    _closingTimer = Timer.periodic(const Duration(minutes: 1), (_) => closing());
    _yesterdayTimer = Timer(const Duration(milliseconds: 1200), yesterday);
    _scanTimer = Timer(const Duration(seconds: 20), readScans);
    _scansTimer = Timer.periodic(const Duration(minutes: 10), (_) => readScans());
    _subs.add(ref.listenManual<SyncStatus>(syncControllerProvider, (was, next) {
      if (was?.state == SyncState.offline && next.state != SyncState.offline) readScans(); // the internet is back
    }));
  }

  /// Scans that wait for the AI (features/ai/data/scans.dart): read now if they can be, then a person checks them.
  Future<void> readScans() async {
    if (!mounted || ref.read(syncControllerProvider).state == SyncState.offline) return;
    final n = await ref.read(scanStoreProvider).readWaiting(ref.read(cloudApiProvider));
    if (!mounted || n == 0) return;
    ref.invalidate(waitingScansProvider);
    say(context, '$n scan${n == 1 ? ' has' : 's have'} been read and wait${n == 1 ? 's' : ''} for you to check: Add Stock → Scan one invoice, or Scan Rx at the till.');
  }

  /// Half an hour before this branch closes (its own time, else the pharmacy's): once a day, only a message.
  void closing() {
    final at = _now(), today = localDate(at), d = ref.read(pharmacyProvider).value;
    if (!mounted || d == null || _closingSaid == today) return;
    final close = hoursOf(d.settings.raw, d.branch).close, left = minutesToClose(close, at);
    if (left == null || left > 30 || left < 0) return;
    _closingSaid = today;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text('Closing at $close: time to count the cash and close the shift'),
      action: SnackBarAction(label: 'Close my shift', onPressed: () => GoRouter.of(context).go('/shifts')),
    ));
  }

  /// Yesterday's takings at this branch, once at each day's sign-in, for those who may see the sales.
  Future<void> yesterday() async {
    final id = ref.read(sessionControllerProvider).value?.userId, now = _now();
    if (id == null || _yesterdaySaid.contains('$id-${localDate(now)}')) return;
    final can = await ref.read(permissionsProvider.future), d = await ref.read(pharmacyProvider.future);
    if (!can.contains('dashboard.sales')) return;
    final day = localDate(DateTime(now.year, now.month, now.day - 1));
    final rows = [
      for (final s in await ref.read(recordStoreProvider).salesFrom(day))
        if (s['status'] != 'refunded' && s['returnOf'] == null && (truthy(s['branchId']) ? s['branchId'] : 'main') == d.branch && dayOf('${s['date'] ?? ''}') == day) num0(s['total']),
    ];
    if (!mounted || rows.isEmpty) return;
    _yesterdaySaid.add('$id-${localDate(now)}');
    say(context, 'Yesterday: ${rows.length} sale${rows.length == 1 ? '' : 's'}, ${d.settings.money(rows.fold<double>(0, (a, b) => a + b))}');
  }

  @override
  void didUpdateWidget(EngageWatchers oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!ref.read(engageOnProvider) || oldWidget.location == widget.location) return;
    // waiting alerts and last week's summary show once the till is left
    if (oldWidget.location.startsWith('/pos') && !_selling) {
      _alertsChanged(ref.read(alertsProvider));
      _weeklyTimer?.cancel();
      _weeklyTimer = Timer(const Duration(seconds: 9), _weekly);
    }
  }

  @override
  void dispose() {
    for (final t in [_alertTimer, _hourTimer, _weeklyTimer, _closingTimer, _yesterdayTimer, _scanTimer, _scansTimer]) {
      t?.cancel();
    }
    _tapped?.cancel();
    for (final s in _subs) {
      s.close();
    }
    super.dispose();
  }

  Future<Map<String, Object?>?> _device(String k) async {
    try {
      final v = await ref.read(deviceValueProvider(k).future);
      return v == null ? null : (jsonDecode(v) as Map).cast<String, Object?>();
    } catch (_) {
      return null;
    }
  }

  // ---- cashier desk (src/components/DeskWatcher.tsx) ----
  ({String who, Set<String> ids})? _deskSeen;

  /// The dispenser hears their token PAID or sent back; whoever takes payments hears a new one arrive. On a till or the
  /// desk page the lists show it, so only the sound is given there.
  void _desk(Desk desk) {
    final me = ref.read(sessionControllerProvider).value, d = ref.read(pharmacyProvider).value;
    if (!desk.on || me == null || d == null) {
      _deskSeen = null;
      return;
    }
    final who = '${me.userId}|${d.branch}', shown = _selling || widget.location.startsWith('/cashier');
    final mayPay = (ref.read(permissionsProvider).value ?? const <String>{}).contains('pos.pay');
    final facts = <String, (String, String)>{
      for (final x in desk.lists.paid)
        if (x.token['userId'] == me.userId && x.sale['cashier'] != me.userName) 'paid|${x.token['id']}': ('${x.token['token']} is PAID', '${d.settings.money(num0(x.sale['total']))} to ${x.sale['cashier']}. Hand over the medicine.'),
      for (final t in desk.lists.returned)
        if (t['userId'] == me.userId) 'back|${t['id']}': ('${t['token']} was sent back', truthy(t['returnedWhy']) ? '${t['returnedWhy']}' : 'By ${truthy(t['returnedBy']) ? t['returnedBy'] : 'the cashier'}'),
      if (mayPay)
        for (final t in desk.lists.waiting)
          if (t['userId'] != me.userId) 'wait|${t['id']}': ('${t['token']} to pay: ${d.settings.money(num0(t['total']))}', 'From ${t['userName']}'),
    };
    final first = _deskSeen?.who != who, known = first ? const <String>{} : _deskSeen!.ids;
    _deskSeen = (who: who, ids: facts.keys.toSet());
    if (!first) {
      for (final e in facts.entries.where((e) => !known.contains(e.key))) {
        if (shown) {
          unawaited(ref.read(soundsProvider).play('message'));
        } else {
          ref.read(popupsProvider.notifier).show(Popup(id: 'desk-${e.key}', title: e.value.$1, body: e.value.$2, tone: e.key.startsWith('back') ? 'warn' : 'info', icon: Icons.point_of_sale_outlined, to: '/cashier', sound: 'message'));
        }
      }
    }
    for (final id in known) {
      if (shown || !facts.containsKey(id)) ref.read(popupsProvider.notifier).closeId('desk-$id');
    }
  }

  // ---- alerts ----
  void _alertsChanged(List<Alert> alerts) {
    _alertTimer?.cancel();
    if (alerts.isEmpty) return;
    _alertTimer = Timer(const Duration(seconds: 4), () async {
      final d = await ref.read(pharmacyProvider.future);
      if (!mounted || quietNow(d.settings, _now())) return;
      final seen = announcedToday(await _device('announced'), today(_now()));
      final fresh = freshAlerts(ref.read(alertsProvider), seen.keys, selling: _selling);
      if (fresh.isEmpty) return;
      final keys = {...seen.keys, for (final a in fresh) a.key: a.n};
      await ref.read(deviceValueProvider('announced').notifier).set(jsonEncode({'day': seen.day, 'keys': keys}));
      final top = fresh.take(3).toList();
      ref.read(popupsProvider.notifier).show(Popup(
            id: 'alerts',
            tone: top.any((a) => a.tone == 'danger') ? 'danger' : 'warn',
            icon: Icons.notifications_active_outlined,
            title: fresh.length == 1 ? 'Needs attention' : '${fresh.length} things need attention',
            sound: 'alert',
            content: (c, close) => alertList(c, top, close),
          ));
      // an event's title is the staff's own words and may name a patient
      _system('RxPOS', top.map((a) => a.key.startsWith('ev-') ? 'Something in the calendar today' : a.text).join('\n'), tag: 'alerts', to: top.length == 1 ? top.first.to : '/');
    });
  }

  // ---- messages ----
  Future<void> _messages(List<Map<String, Object?>> all) async {
    final latest = all.fold<String>('', (a, m) => '${m['date']}'.compareTo(a) > 0 ? '${m['date']}' : a);
    if (_since == null) {
      _since = latest; // don't announce old messages on start
      return;
    }
    final since = _since!;
    if (latest.compareTo(since) > 0) _since = latest;
    final me = (await ref.read(sessionControllerProvider.future))?.userId ?? '';
    bool mine(Map<String, Object?> m) {
      final conv = '${m['conv'] ?? ''}';
      return m['auto'] != true && m['deleted'] != true && (m['call'] as Map?)?['status'] != 'done' && m['fromId'] != me &&
          (conv == 'team' || (conv.startsWith('dm:') && conv.contains(me)) || (conv.startsWith('client:') && m['channel'] == 'reply'));
    }

    final fresh = all.where((m) => '${m['date']}'.compareTo(since) > 0 && mine(m)).toList()..sort((a, b) => '${a['date']}'.compareTo('${b['date']}'));
    final away = !ref.read(appInForegroundProvider)();
    if (fresh.isEmpty || !mounted || (widget.location == '/chat' && !away)) return;
    final m = fresh.last;
    final conv = '${m['conv']}';
    final where = conv == 'team' ? 'General' : conv.startsWith('dm:') ? 'Private' : 'Client reply';
    final call = m['call'] != null;
    final preview = messagePreview(m);
    if (widget.location != '/chat') {
      ref.read(popupsProvider.notifier).show(Popup(
          id: 'msg',
          tone: call ? 'warn' : 'info',
          icon: call ? Icons.phone_missed_outlined : Icons.forum_outlined,
          title: call ? '${m['fromName']} tried to call you' : '${m['fromName'] ?? 'Message'} · $where',
          body: call ? 'Missed voice call' : '${fresh.length > 1 ? '(${fresh.length} new) ' : ''}${preview.length > 180 ? preview.substring(0, 180) : preview}',
          to: '/chat',
          sound: 'message',
        ));
    }
    // who wrote, never what: messages name patients, and a notification shows on a locked phone
    _system(
      call ? 'Missed call from ${m['fromName']}' : conv.startsWith('client:') ? 'A client replied' : '${m['fromName']} · $where',
      call ? 'Open RxPOS to call back' : fresh.length > 1 ? '${fresh.length} new messages' : 'New message',
      to: '/chat',
      tag: 'msg',
    );
  }

  // ---- outside readings every 6 hours ----
  Future<void> _logWeather(WeatherState w) async {
    if (w.data == null) return;
    final d = await ref.read(pharmacyProvider.future);
    if (d.features['weather'] == false) return;
    final store = ref.read(recordStoreProvider);
    final have = {for (final r in await store.rows('tempLogs')) '${r['id']}'};
    final add = weatherReadings(w.data, have, branch: d.branch, placeName: w.place?.name ?? '');
    if (add.isEmpty) return;
    await store.update((x) {
      for (final r in add) {
        x.put('tempLogs', r);
      }
    });
  }

  // ---- the hourly reminder and greetings ----
  void _armHour() {
    final now = _now();
    final next = DateTime(now.year, now.month, now.day, now.hour + 1);
    _hourTimer?.cancel();
    _hourTimer = Timer(next.difference(now) + const Duration(milliseconds: 800), () {
      _armHour();
      fireHour();
    });
  }

  /// What happens at the top of an hour (public so tests can call it at a chosen time).
  Future<void> fireHour() async {
    final d = await ref.read(pharmacyProvider.future);
    final now = _now();
    if (!mounted || quietNow(d.settings, now)) return;
    final h = now.hour;
    final s = d.settings.raw;
    if (s['dailyGreetings'] != false && greetSlots.contains(h)) return _greet(h, now);
    if (d.features['hourly'] == false || s['hourlyChime'] == false) return;
    final items = [
      if (readingSlots.contains(h) && d.features['weather'] != false)
        const Alert(key: 'read', tone: 'info', icon: Icons.thermostat, text: 'Time to record the room and fridge temperature & humidity', to: '/storage'),
      ...ref.read(alertsProvider).take(3),
    ];
    ref.read(popupsProvider.notifier).show(Popup(
          id: 'hour',
          icon: Icons.schedule,
          title: "It's ${_hm(now)}",
          sound: 'chime',
          ttl: const Duration(seconds: 20),
          content: (c, close) => items.isEmpty ? const Text('Nothing to do right now.') : alertList(c, items, close),
        ));
    _system('RxPOS · ${_hm(now)}', items.isEmpty ? 'Nothing to do right now.' : items.map((x) => x.key.startsWith('ev-') ? 'Something in the calendar today' : x.text).join('\n'), tag: 'hour', to: '/');
  }

  Future<List<({String title, String url, String date})>> _whoNear() async {
    if (_who == null || _whoAt == null || DateTime.now().difference(_whoAt!) > const Duration(hours: 3)) {
      try {
        _who = await ref.read(cloudApiProvider).get('/api/health-alerts');
        _whoAt = DateTime.now();
      } catch (_) {
        // keep the last answer
      }
    }
    return nearAlerts(_who).take(2).toList();
  }

  Future<void> _greet(int h, DateTime now) async {
    final d = await ref.read(pharmacyProvider.future);
    final me = await ref.read(sessionControllerProvider.future);
    final st = d.settings;
    final day = today(now);
    final tip = tipFor(day, h);
    final greeting = greetingMessage(pharmacy: st.name, phone: st.phone, slot: h, date: day, hello: '${st.raw['greetingHello'] ?? ''}', bye: '${st.raw['greetingBye'] ?? ''}');
    final who = await _whoNear();
    final alertText = who.isEmpty ? '' : '\n\n⚠️ Health alert (WHO): ${who.map((x) => x.title).join('; ')}';
    // one shared team post per pharmacy and slot (the same id on every device)
    await ref.read(recordStoreProvider).update((x) => x.put('messages', {
          'id': 'auto-$day-$h', 'date': now.toUtc().toIso8601String(), 'fromId': 'rxpos', 'fromName': 'RxPOS', 'conv': 'team', 'branchId': d.branch, 'channel': 'team', 'auto': true,
          'text': greeting.team + alertText,
        }));
    if (!mounted) return;
    final hello = h == 8 ? 'Good morning' : 'Good afternoon';
    ref.read(popupsProvider.notifier).show(Popup(
          id: 'greet',
          tone: 'ok',
          icon: Icons.favorite_outline,
          wide: true,
          sticky: true,
          sound: 'chime',
          title: '$hello, ${(me?.userName ?? '').split(' ').first} · ${_hm(now)}',
          content: (c, _) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text.rich(TextSpan(children: [
              const TextSpan(text: 'Health tip · ', style: TextStyle(fontWeight: FontWeight.w700)),
              TextSpan(text: '${tip.text} '),
              TextSpan(text: 'Source: ${tip.source}', style: Theme.of(c).textTheme.bodySmall),
            ])),
            for (final x in who)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: InkWell(onTap: () => launchUrl(Uri.parse(x.url), mode: LaunchMode.externalApplication), child: Text('WHO alert · ${x.title} (${x.date})', style: TextStyle(color: context.tones.warn))),
              ),
            const SizedBox(height: 4),
            Text("Share today's message with clients (one tap, free):", style: Theme.of(c).textTheme.bodySmall),
          ]),
          actions: [
            PopupAction('Share on WhatsApp', icon: Icons.share_outlined, primary: true, keep: true, onTap: () => launchUrl(Uri.parse(whatsappLink('', greeting.text)), mode: LaunchMode.externalApplication)),
            const PopupAction('Send to client list', icon: Icons.people_outline, to: '/messages'),
          ],
        ));
  }

  // ---- last week at a glance ----
  Future<void> _weekly() async {
    if (!mounted || _selling) return;
    final can = await ref.read(permissionsProvider.future);
    final d = await ref.read(pharmacyProvider.future);
    if (!can.contains('reports') || d.features['reports'] == false) return;
    final start = weekStart(_now(), -1);
    final key = 'weekly-${localDate(start)}';
    if (await ref.read(deviceValueProvider(key).future) != null) return;
    final sales = await ref.read(recordStoreProvider).rows('sales');
    final w = weeklyStats(sales, start);
    if (w.count == 0 && w.prevCount == 0) return;
    await ref.read(deviceValueProvider(key).notifier).set('1');
    if (!mounted) return;
    final st = d.settings;
    final up = w.total >= w.prevTotal;
    final change = w.prevTotal == 0 ? (w.total == 0 ? 0 : 100) : jsRound(pct(w.total, w.prevTotal).abs()).toInt();
    final peak = w.byDay.fold<double>(1, (a, x) => x.$2 > a ? x.$2 : a);
    ref.read(popupsProvider.notifier).show(Popup(
          id: 'weekly',
          tone: 'ok',
          icon: Icons.bar_chart,
          title: 'Last week’s figures',
          sound: 'report',
          wide: true,
          sticky: true,
          content: (c, _) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Row(children: [
              Expanded(child: Text('${showDate(w.start)} to ${showDate(w.end)}', style: Theme.of(c).textTheme.bodySmall)),
              Icon(up ? Icons.trending_up : Icons.trending_down, size: 14, color: up ? context.tones.ok : Theme.of(c).colorScheme.error),
              Text(' $change%'),
            ]),
            Text(st.money(w.total), key: const Key('weekly-total'), style: Theme.of(c).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
            Text('${countOf(w.count, 'sale')} · best day ${w.best.$1}', style: Theme.of(c).textTheme.bodySmall),
            SizedBox(
              height: 40,
              child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                for (final x in w.byDay)
                  Expanded(child: Container(margin: const EdgeInsets.symmetric(horizontal: 2), height: 4 + 36 * (x.$2 / peak), color: Theme.of(c).colorScheme.primary)),
              ]),
            ),
            if (w.top.isNotEmpty) Text('Top seller: ${w.top.first.name} (${st.money(w.top.first.amount)})'),
            if (w.risers.isNotEmpty) Text('Stood out: ${w.risers.first.name} ${w.risers.first.before > 0 ? 'up ${w.risers.first.growth.round()}%' : 'new this week'}'),
          ]),
          actions: const [PopupAction('Full weekly report', primary: true, to: '/weekly')],
        ));
  }

  @override
  Widget build(BuildContext context) => const SizedBox.shrink();
}
