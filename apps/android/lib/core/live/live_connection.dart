// One live connection per device to the pharmacy's cloud hub (src/live.js, worker/live.js): an instant "something
// changed, pull now" when another device saves. It opens with a short-lived ticket so the sign-in token never appears in
// the address; it is pinged every 20 s and replaced when no answer comes within 15 s; when it drops, RxPOS keeps
// syncing on its timer and reconnects in the background (1 s doubling to 30 s).
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart' show AppLifecycleListener;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/application/session_controller.dart';
import '../../features/sync_status/application/sync_controller.dart';
import '../network/dio_client.dart';
import '../speed/slow_net.dart';
import '../sync/sync_config.dart';
import '../sync/sync_engine.dart';
import 'live_up.dart';
import '../database/app_database.dart';

/// How the line is opened (replaced in tests).
typedef LiveConnect = Future<Stream<Object?>> Function(Uri url, void Function(void Function(String) send) onSend);

final liveConnectProvider = Provider<LiveConnect>((ref) => (url, onSend) async {
      final ws = await WebSocket.connect(url.toString()).timeout(const Duration(seconds: 15));
      onSend(ws.add);
      return lineOf(ws);
    });

/// What a line brings; letting go of it closes it. (Until Build 32 it was only no longer listened to, and the cloud went on
/// taking this phone for the person who had signed in before.)
Stream<Object?> lineOf(WebSocket ws) {
  late final StreamController<Object?> out;
  StreamSubscription<Object?>? from;
  out = StreamController<Object?>(
    onListen: () => from = ws.listen(out.add, onError: out.addError, onDone: out.close),
    onCancel: () {
      unawaited(from?.cancel());
      unawaited(ws.close().then((_) {}, onError: (Object _) {}));
    },
  );
  return out.stream;
}

/// Whether the live line runs (tests switch it off unless they look at it).
final liveOnProvider = Provider<bool>((_) => true);

String liveAddress(String cloudUrl) => syncBase(cloudUrl).replaceFirst(RegExp('^http'), 'ws');

class LiveState {
  const LiveState({this.up = false, this.changes = 0});
  final bool up;
  final int changes;
}

class LiveConnection extends Notifier<LiveState> {
  StreamSubscription<Object?>? _sub;
  final _rtc = StreamController<Map<String, Object?>>.broadcast();

  /// Call set-up messages from colleagues ({type: 'rtc', kind, call_id, from_uid, from_name, data, at}) and
  /// "that colleague isn't on the live line" ({type: 'rtc-offline', to, call_id}).
  Stream<Map<String, Object?>> get rtcMessages => _rtc.stream;
  // F7 (UI batch 3): "Amina is typing…" notices from the cloud (worker/live.js 'typing'); nothing is stored
  final _typing = StreamController<Map<String, Object?>>.broadcast();
  Stream<Map<String, Object?>> get typingMessages => _typing.stream;

  /// Send a message over the live line; false when it is down (the caller then sends it by HTTP).
  bool send(Map<String, Object?> m) {
    if (!state.up || _send == null) return false;
    try {
      _send!(jsonEncode(m));
      return true;
    } catch (_) {
      return false;
    }
  }
  Timer? _retry, _ping;
  int _attempt = 0;
  DateTime _heard = DateTime.fromMillisecondsSinceEpoch(0);
  void Function(String)? _send;
  String _key = '';

  @override
  LiveState build() {
    ref.onDispose(_close);
    // back to the app: look at the line at once
    final life = AppLifecycleListener(onResume: reconnectNow);
    ref.onDispose(life.dispose);
    // flight mode or no signal: the line is gone now, not after 35 silent seconds; from Wi-Fi to mobile data it is a dead one
    ref.listen(netFactsProvider, (was, now) {
      final a = was?.value?.type ?? '', b = now.value?.type ?? '';
      if (a == b || b.isEmpty || _key.isEmpty) return;
      if (b == 'none') return _lost();
      if (a == 'none') return reconnectNow();
      if (a.isNotEmpty) renew();
    });
    final session = ref.watch(sessionControllerProvider).value;
    if (!ref.watch(liveOnProvider) || session == null || !session.token.startsWith('u.')) {
      _close();
      return const LiveState();
    }
    // a renewed pass of the same sign-in keeps the line; another sign-in opens a new one (src/live.ts)
    final key = '${session.tenant}|${session.sid.isNotEmpty ? session.sid : session.token}';
    if (key != _key) {
      _key = key;
      _close();
      scheduleMicrotask(_open);
    }
    return const LiveState();
  }

  /// which opening of the line is the newest: one that is overtaken while it waits for its ticket or the cloud lets go
  int _opening = 0;

  void _close() {
    _opening++;
    _sub?.cancel();
    _sub = null;
    _retry?.cancel();
    _ping?.cancel();
    _send = null;
  }

  Future<void> _open() async {
    final mine = ++_opening;
    bool old() => !ref.mounted || mine != _opening;
    _retry?.cancel();
    final session = ref.read(sessionControllerProvider).value;
    if (session == null) return;
    final cloud = ref.read(appConfigProvider).cloudUrl;
    // the socket does not go through the cloud client, so it asks the same guard
    final guard = ref.read(cloudGuardProvider), line = Uri.parse('${syncBase(cloud)}/api/live');
    if (await guard.refusal(line, authorization: 'Bearer ${session.token}') != null) return;
    String? ticket;
    int? status;
    try {
      final r = await ref.read(dioProvider).post<Object?>('${syncBase(cloud)}/api/live-ticket', options: Options(validateStatus: (_) => true, receiveTimeout: const Duration(seconds: 10)));
      final t = r.data is Map ? (r.data as Map)['ticket'] : null;
      status = r.statusCode;
      if (t is String && t.isNotEmpty) ticket = t;
    } catch (_) {
      // offline or an older cloud: the token below
    }
    if (old()) return;
    if (status == 401 || status == 403) return; // the sign-in ended: the person signs in again; never tried over and over
    final auth = ticket != null ? 'ticket=${Uri.encodeComponent(ticket)}' : 'token=${Uri.encodeComponent(await ref.read(passKeeperProvider).fresh() ?? session.token)}';
    final device = (await SyncConfig.load(ref.read(appDatabaseProvider))).deviceId;
    if (await guard.refusal(line) != null || old()) return; // looked at again: signing in may have changed while the ticket was on its way
    ref.read(requestCounterProvider).count('/api/live');
    void Function(String)? send;
    try {
      final stream = await ref.read(liveConnectProvider)(Uri.parse('${liveAddress(cloud)}/api/live?$auth&device=${Uri.encodeComponent(device)}'), (s) => send = s);
      if (old()) return unawaited(stream.listen((_) {}).cancel());
      _send = send;
      _attempt = 0;
      _heard = clock.now();
      state = LiveState(up: true, changes: state.changes);
      _tell(true);
      _ping = Timer.periodic(const Duration(seconds: 20), (_) {
        if (clock.now().difference(_heard) > const Duration(seconds: 35)) return _drop(); // a silent line: replace it
        try {
          _send?.call('ping');
        } catch (_) {}
      });
      _sub = stream.listen(_message, onDone: _drop, onError: (_) => _drop(), cancelOnError: true);
    } catch (_) {
      if (!old()) _drop();
    }
  }

  void _tell(bool up) {
    ref.read(liveUpProvider.notifier).set(up);
    if (up) ref.read(syncControllerProvider.notifier).pull(); // what changed while the line was down
  }

  void _message(Object? data) {
    _heard = clock.now();
    if (data == 'pong' || data is! String) return;
    Object? m;
    try {
      m = jsonDecode(data);
    } catch (_) {
      return;
    }
    if (m is Map && m['type'] == 'typing') {
      _typing.add(m.cast<String, Object?>());
      return;
    }
    if (m is Map && (m['type'] == 'rtc' || m['type'] == 'rtc-offline')) {
      _rtc.add(m.cast<String, Object?>());
      return;
    }
    if (m is Map && m['type'] == 'changed') {
      state = LiveState(up: true, changes: state.changes + 1);
      ref.read(syncControllerProvider.notifier).heard(); // pull now instead of waiting for the next sync
    }
  }

  void _drop() {
    if (!ref.mounted) return;
    _sub?.cancel();
    _sub = null;
    _ping?.cancel();
    _send = null;
    state = LiveState(changes: state.changes);
    _tell(false);
    if (_key.isEmpty) return;
    final wait = ref.read(requestCounterProvider).now.slowed
        ? const Duration(minutes: 5) // many requests today: each try is two more
        : Duration(milliseconds: (1000 * (1 << _attempt.clamp(0, 5))).clamp(1000, 30000));
    _attempt++;
    _retry = Timer(wait, _open);
  }

  void _lost() {
    _attempt = 0;
    _close();
    state = LiveState(changes: state.changes);
    _tell(false);
    _retry = Timer(const Duration(seconds: 60), _open); // Android may be wrong
  }

  /// Something else noticed that the network went (a call lost its sound): this line may be dead and not know it yet, and
  /// what is sent on it lost. A fresh one, now.
  void renew() {
    if (_key.isEmpty) return;
    _attempt = 0;
    _close();
    state = LiveState(changes: state.changes);
    _tell(false);
    _open();
  }

  /// The internet is back or the app came to the front: try at once instead of waiting.
  void reconnectNow() {
    if (_key.isEmpty) return;
    if (state.up && clock.now().difference(_heard) < const Duration(seconds: 35)) return _send?.call('ping');
    _attempt = 0;
    _close();
    _open();
  }
}

final liveProvider = NotifierProvider<LiveConnection, LiveState>(LiveConnection.new);
