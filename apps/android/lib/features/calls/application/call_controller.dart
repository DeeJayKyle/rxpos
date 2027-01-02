// In-app voice calls between staff (src/calls.tsx CallManager): the audio goes directly between the two devices; the
// cloud only passes the short call set-up messages, instantly over the live line, by HTTP when a colleague isn't on
// it, and polled only while this device's live line is down. Ring and ringback, 45 s with no answer, a missed call
// after 46 s, "busy" when already on a call, a fresh route after a network change (~15 s before giving up), mute,
// and the call line in the private chat ("Missed voice call", "Voice call · 2:31"), written once by the caller.
import 'dart:async';

import 'package:flutter/widgets.dart' show AppLifecycleListener;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/database/app_database.dart';
import '../../../core/live/live_connection.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/notify/os_notifications.dart';
import '../../../core/rules/ids.dart';
import '../../../core/network/dio_client.dart' show requestCounterProvider;
import '../../../core/sound/sounds.dart';
import '../../../core/sync/sync_config.dart';
import '../../auth/application/session_controller.dart';
import '../data/phone_calls.dart';
import '../../sync_status/application/sync_controller.dart';
import '../data/webrtc_peer.dart';
import '../domain/call_report.dart';
import '../domain/rtc_peer.dart';

/// How a call's audio connection is made (WebRTC in the apps, a fake in tests).
final rtcPeerFactoryProvider = Provider<RtcPeerFactory>((_) => WebRtcPeer.create);

/// Whether calls run on this device (switched off in tests that don't look at them).
final callsOnProvider = Provider<bool>((_) => true);

/// A message for the person on the screen ("Ben didn't pick up", "Allow the microphone to make calls").
class CallNotice {
  const CallNotice(this.text, {this.warn = false});
  final String text;
  final bool warn;
}

class CallController extends Notifier<CallState?> {
  /// The steps of the last call, for "Copy report"
  final report = CallReport();
  RtcPeer? _pc;
  final _subs = <StreamSubscription<Object?>>[];
  StreamSubscription<Map<String, Object?>>? _live;
  StreamSubscription<PhoneEvent>? _buttons;
  AppLifecycleListener? _life;
  Timer? _ring, _noAnswer, _drop, _connect, _poll, _clear;
  final _pendingIce = <Map<String, Object?>>[];
  final _lastSent = <String, Map<String, Object?>>{};
  /// calls already over: a late copy of their ring (the live line and HTTP both carry it) never rings again
  final _doneIds = <String>{};
  bool _accepted = false, _restarted = false, _rerouted = false, _fetching = false, _tell = false;
  /// the call some of whose messages came through the cloud: the rest may too, even once the live line is back
  String _heardByCloud = '';
  /// Answer was pressed on a notification before the ring itself arrived here
  String _answerWhenHere = '';
  /// until when the cloud is asked too although the live line is up: a ring may have been put there a moment before
  DateTime _lookUntil = DateTime(0);
  /// who the cloud can wake this phone for, and at which address
  String _registered = '';
  /// the audio connection's last state
  String _path = '';
  int _since = 0;
  ({List<Object?> servers, bool? relay, DateTime at})? _ice;
  final _notices = StreamController<CallNotice>.broadcast();

  /// Short messages for the screen (shown as a snack bar).
  Stream<CallNotice> get notices => _notices.stream;

  PhoneCalls? _link;
  PhoneCalls get _phone => ref.read(phoneCallsProvider);

  @override
  CallState? build() {
    ref.onDispose(_stopAll);
    // a changed role never ends a call
    ref.watch(sessionControllerProvider.select((s) => (s.value?.tenant, s.value?.userId, s.value?.signedInAt, s.value?.userName)));
    final s = ref.read(sessionControllerProvider).value;
    if (s == null) _registered = '';
    if (!ref.watch(callsOnProvider) || s == null || !s.token.startsWith('u.')) return null;
    _live = ref.read(liveProvider.notifier).rtcMessages.listen(_fromLive);
    // what was sent while the line was down waits in the cloud, and the last of it may be stored just after it is back
    ref.listen(liveProvider.select((x) => x.up), (was, up) {
      if (up && was == false) _lookFor(const Duration(seconds: 4));
    });
    _link = _phone;
    _buttons = _phone.events.listen(_fromPhone);
    // one look at once when the app opens or comes back on screen: a ring sent while this phone was asleep waits in the
    // cloud for 2 minutes
    _life = AppLifecycleListener(onResume: () => unawaited(_fetchWaiting()));
    unawaited(_iceServers().then((_) {}, onError: (Object _) {}));
    unawaited(_fetchWaiting().whenComplete(() {
      if (!ref.mounted) return;
      if (state == null) unawaited(_phone.quiet()); // rung by a push while closed, and over by now
      _schedulePoll(const Duration(milliseconds: 1500));
    }));
    unawaited(_register(s.userId));
    return null;
  }

  bool get _can {
    final s = ref.read(sessionControllerProvider).value;
    return ref.read(callsOnProvider) && s != null && s.token.startsWith('u.');
  }

  void _say(String t, {bool warn = false}) => _notices.add(CallNotice(t, warn: warn));

  void _stopAll() {
    for (final t in [_ring, _noAnswer, _drop, _connect, _poll, _clear]) {
      t?.cancel();
    }
    _live?.cancel();
    _buttons?.cancel();
    _life?.dispose();
    _live = null;
    _buttons = null;
    _life = null; // signed out: the next clean-up finds nothing left
    for (final s in _subs) {
      s.cancel();
    }
    _subs.clear();
    _pc?.close();
    _pc = null;
    if (_tell) unawaited(_link!.quiet().then((_) => _link!.over()));
    _tell = false;
  }

  // ---- signalling ----
  /// What a call can't do without: also kept in the cloud, for a line that looks open but is dead, and for a phone just
  /// waking (src/calls.tsx KEPT)
  static const _keep = {'offer', 'answer', 'hangup', 'decline', 'busy'};

  Future<void> _signal(String type, String to, String callId, [Object? data]) async {
    if (ref.read(liveProvider.notifier).send({'type': 'rtc', 'kind': type, 'to': to, 'callId': callId, 'data': data})) {
      final sent = {'type': type, 'to': to, 'callId': callId, 'data': data};
      report.note('sent $type (live)');
      if (_keep.contains(type)) {
        unawaited(_http({...sent, 'copy': true}).then((_) {}, onError: (Object _) {}));
      } else {
        _lastSent['$callId:$type'] = sent;
      }
      return;
    }
    report.note('sent $type (cloud)');
    await _http({'type': type, 'to': to, 'callId': callId, 'data': data, 'device': ?await _device()});
  }

  /// This phone's id: the cloud stops the person's other devices when this one answers
  Future<String?> _device() async {
    try {
      return (await SyncConfig.load(ref.read(appDatabaseProvider))).deviceId;
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, Object?>> _http(Map<String, Object?> body) async {
    final r = await ref.read(cloudApiProvider).post('/api/rtc', body, timeout: const Duration(seconds: 15));
    if (r['error'] != null) throw Exception(r['error']);
    return r;
  }

  void _look() {
    if (state?.offline == true && state!.active) _schedulePoll(const Duration(milliseconds: 600));
  }

  void _send(String type, CallState c, [Object? data]) => unawaited(_signal(type, c.peerId, c.id, data).catchError((Object _) {}));

  void _fromLive(Map<String, Object?> m) {
    if (m['type'] == 'rtc') {
      _onMessage({'type': m['kind'], 'call_id': m['call_id'], 'from_uid': m['from_uid'], 'from_name': m['from_name'], 'data': m['data'], 'at': m['at']});
    } else if (m['type'] == 'rtc-offline') {
      // that colleague isn't on the live line (older app or poor network): send by HTTP instead
      final id = '${m['call_id']}:';
      for (final k in _lastSent.keys.where((k) => k.startsWith(id)).toList()) {
        unawaited(_http(_lastSent.remove(k)!).then((_) {}, onError: (Object _) {}));
      }
      final c = state;
      if (c != null && c.id == '${m['call_id']}') {
        state = c.copyWith(offline: true);
        _look();
      }
    }
  }

  /// A button on the notification, or what the phone says
  /// The cloud learns this phone's address, so a call can ring with the app closed (worker/callpush.ts). Once for each
  /// sign-in and app start; offline, the next start.
  Future<void> _register(String userId) async {
    final address = await _phone.pushOn();
    if (address == null || !ref.mounted || ref.read(sessionControllerProvider).value?.userId != userId || _registered == '$userId $address') return;
    try {
      await ref.read(cloudApiProvider).post('/api/rtc/push', {'token': address, 'platform': 'android-v2'});
      _registered = '$userId $address';
    } catch (_) {
      // calls still ring while RxPOS is open or behind another app
    }
  }

  void _fromPhone(PhoneEvent e) {
    final c = state;
    switch (e.kind) {
      case 'answer':
        if (c != null && c.id == e.value && c.status == 'ringing') {
          accept();
        } else if (c == null || !c.active) {
          _answerWhenHere = '${e.value}';
          _lookFor(const Duration(seconds: 45)); // until it is here: the ring may be stored a moment after this look
        }
      case 'decline':
        if (c != null && c.id == e.value && c.status == 'ringing') decline();
      case 'hangUp':
        if (c != null && c.active) hangup();
      case 'pushed':
        e.value == 'chat' ? ref.read(syncControllerProvider.notifier).pull() : unawaited(_fetchWaiting());
      case 'phoneCall':
        _pc?.hold(e.value == true);
        if (c != null && c.active) state = c.copyWith(held: e.value == true);
    }
  }

  /// Asks the cloud now, and again for [d], whatever the live line does meanwhile
  void _lookFor(Duration d) {
    final until = DateTime.now().add(d);
    if (until.isAfter(_lookUntil)) _lookUntil = until;
    unawaited(_fetchWaiting().whenComplete(() {
      if (ref.mounted) _schedulePoll(const Duration(milliseconds: 600));
    }));
  }

  void _schedulePoll(Duration d) {
    _poll?.cancel();
    _poll = Timer(d, _pollOnce);
  }

  /// What waits in the cloud for this person
  Future<void> _fetchWaiting() async {
    if (_fetching || !_can) return;
    _fetching = true;
    try {
      final j = await ref.read(cloudApiProvider).get('/api/rtc?since=$_since');
      if (!ref.mounted) return;
      for (final m in (j['messages'] as List?) ?? const []) {
        if (m is! Map) continue;
        await _onMessage(m.cast<String, Object?>());
        if (state?.active == true && state!.id == '${m['call_id']}') _heardByCloud = state!.id;
      }
      // an empty first look is asked again from the beginning: its 'last' is the newest number in the whole cloud, and could
      // step over a ring that was stored a moment after the look
      if (_since > 0 || ((j['messages'] as List?) ?? const []).isNotEmpty) _since = (j['last'] as num?)?.toInt() ?? _since;
    } catch (_) {
      // offline: the next look
    } finally {
      _fetching = false;
    }
  }

  /// Polling only while the live line is down: every 1.5 s, 0.6 s during a call, 8 s in the background; the live line is
  /// looked at every 4 s. A device with many requests today asks once a minute.
  Future<void> _pollOnce() async {
    if (!_can) return;
    // a colleague without a live line answers through the cloud, so during that call it is asked too (today's app only
    // looks while its own line is down, and never hears that answer)
    // until a call has its sound the cloud is asked too: this line, or the other person's, may only look open
    bool byCloud() => !ref.read(liveProvider).up || (state?.active == true && state!.status != 'live') || DateTime.now().isBefore(_lookUntil) || (state?.active == true && (state!.offline || state!.weak || (_heardByCloud == state!.id && state!.status != 'live')));
    if (byCloud()) await _fetchWaiting();
    if (!ref.mounted) return;
    final call = state?.active == true;
    _schedulePoll(!byCloud()
        ? const Duration(seconds: 4)
        : call || _answerWhenHere.isNotEmpty && DateTime.now().isBefore(_lookUntil)
            ? const Duration(milliseconds: 600)
            : ref.read(requestCounterProvider).now.slowed
                ? const Duration(minutes: 1)
                : ref.read(appInForegroundProvider)()
                    ? const Duration(milliseconds: 1500)
                    : const Duration(seconds: 8));
  }

  Future<List<Object?>> _iceServers() async {
    final had = _ice;
    if (had != null && DateTime.now().difference(had.at) < const Duration(hours: 6)) return had.servers;
    for (var n = 1; n <= 3; n++) {
      // one bad answer from the network must not end the call
      try {
        final j = await ref.read(cloudApiProvider).get('/api/rtc/config').timeout(const Duration(seconds: 5));
        if (j['iceServers'] is List) {
          _ice = (servers: j['iceServers']! as List, relay: j['relay'] is bool ? j['relay']! as bool : null, at: DateTime.now());
          report.note('settings: relay ${j['relay'] == true ? 'yes' : 'no'}');
          return _ice!.servers;
        }
        report.note('settings: not usable${j['error'] == null ? '' : ': ${j['error']}'}');
      } catch (e) {
        report.note('settings: ${e.runtimeType}');
      }
      await Future<void>.delayed(Duration(milliseconds: 400 * n));
      if (!ref.mounted) return basicIce;
    }
    // still none: the last good ones (a relay pass lasts a day), else enough for ordinary Wi-Fi; asked again next call
    final good = had != null && DateTime.now().difference(had.at) < const Duration(hours: 20);
    report.note(good ? 'settings: the last good ones' : 'settings: basic ones');
    return good ? had.servers : basicIce;
  }

  // ---- the audio connection ----
  Future<RtcPeer> _newPc(CallState c) async {
    final pc = await ref.read(rtcPeerFactoryProvider)(await _iceServers());
    _pc = pc;
    _path = '';
    _subs.add(pc.iceCandidates.listen((cand) {
      if (state?.id == c.id) _send('ice', c, cand);
    }));
    _subs.add(pc.connectionState.listen((st) => _connection(pc, c, st)));
    _subs.add(pc.outputsChanged.listen((_) => unawaited(_soundPlaces(pc, c))));
    // started while the app is on screen: Android lets the microphone go on with the screen off only then
    _tell = true;
    unawaited(_phone.talking(c.peerName));
    await _soundPlaces(pc, c);
    return pc;
  }

  /// Where the sound can go; a headset just put in takes it, one taken out gives it back
  Future<void> _soundPlaces(RtcPeer pc, CallState c) async {
    final list = await pc.outputs().catchError((Object _) => const <String>[]);
    final now = state;
    if (_pc != pc || now == null || now.id != c.id) return;
    final fresh = [for (final x in list) if (!now.outputs.contains(x)) x];
    final headset = fresh.where((x) => x == 'bluetooth' || x == 'wired-headset').firstOrNull;
    final to = headset ?? (list.contains(now.output) ? now.output : firstOutput(list));
    state = now.copyWith(outputs: list, output: to);
    unawaited(_phone.ear(to == 'earpiece'));
  }

  Future<void> sound(String output) async {
    final c = state, pc = _pc;
    if (c == null || pc == null) return;
    try {
      await pc.choose(output);
    } catch (_) {
      return _say('The sound could not move there', warn: true);
    }
    if (state?.id == c.id) state = state!.copyWith(output: output);
    unawaited(_phone.ear(output == 'earpiece'));
  }

  void _connection(RtcPeer pc, CallState c, String st) {
    if (_pc != pc || state?.id != c.id) return;
    _path = st;
    report.note('sound path: $st');
    if (st == 'connected') {
      _drop?.cancel();
      _connect?.cancel();
      _restarted = false;
      state = state!.copyWith(status: 'live', startedAt: state!.startedAt ?? DateTime.now(), weak: false);
    }
    // a moment of bad signal is normal on phones: wait, try a fresh route, and only give up after ~15 s
    if (st == 'disconnected') {
      state = state!.copyWith(weak: true);
      _drop?.cancel();
      _drop = Timer(const Duration(seconds: 3), () => _restart(c));
    }
    if (st == 'failed') _restarted ? _fail(c) : unawaited(_restart(c));
  }

  /// The call could not connect, or dropped: tell the other side, then show why and offer WhatsApp or a phone call
  void _fail(CallState c) {
    _send('hangup', c);
    _cleanup('failed', reason: failReason(relay: _ice?.relay, started: state?.startedAt != null));
  }

  /// Answered but no sound path after 25 s (a blocked network, or no relay on mobile data): stop and say why
  void _watchConnect(CallState c) {
    _connect?.cancel();
    _connect = Timer(const Duration(seconds: 25), () {
      if (state?.id == c.id && state?.status == 'connecting' && _path != 'connected') _fail(c);
    });
  }

  Future<void> _restart(CallState c) async {
    final pc = _pc;
    if (pc == null || state?.id != c.id || _path == 'connected') return;
    _restarted = true;
    ref.read(liveProvider.notifier).renew();
    _drop?.cancel();
    _drop = Timer(const Duration(seconds: 12), () {
      if (_pc == pc && _path != 'connected') _fail(c);
    });
    if (c.dir != 'out') return;
    // the network may still be away, and a line that died takes what is sent with it: said again until it is answered
    final offer = await pc.createOffer(iceRestart: true).then<Map<String, Object?>?>((o) => o, onError: (Object _) => null);
    if (offer == null) return;
    _rerouted = false;
    while (_pc == pc && _path != 'connected' && !_rerouted) {
      _send('reoffer', c, offer);
      await Future<void>.delayed(const Duration(seconds: 2));
    }
  }

  Future<void> _addIce(Map<String, Object?> cand) async {
    final pc = _pc;
    if (pc == null || !pc.hasRemote) {
      _pendingIce.add(cand);
      return;
    }
    try {
      await pc.addIce(cand);
    } catch (_) {}
  }

  Future<void> _drainIce() async {
    final list = [..._pendingIce];
    _pendingIce.clear();
    for (final c in list) {
      await _addIce(c);
    }
  }

  // ---- the call line in the private chat, written once by the caller ----
  Future<void> _logCall(CallState c, String status) async {
    if (c.dir != 'out' || !const {'calling', 'connecting', 'live'}.contains(c.status)) return;
    final s = ref.read(sessionControllerProvider).value;
    if (s == null) return;
    final secs = c.startedAt == null ? 0 : DateTime.now().difference(c.startedAt!).inSeconds;
    final branch = (await ref.read(pharmacyProvider.future)).branch;
    await ref.read(recordStoreProvider).update((d) => d.put('messages', {
          'id': 'call-${c.id}', 'date': DateTime.now().toUtc().toIso8601String(), 'fromId': s.userId, 'fromName': s.userName, 'conv': dmConv(s.userId, c.peerId),
          'branchId': branch, 'channel': 'team', 'call': {'status': secs > 0 ? 'done' : status == 'ended' && c.status == 'connecting' ? 'failed' : status, 'secs': secs},
        }));
  }

  void _cleanup(String status, {String reason = ''}) {
    for (final t in [_ring, _noAnswer, _drop, _connect]) {
      t?.cancel();
    }
    for (final s in _subs) {
      s.cancel();
    }
    _subs.clear();
    final pc = _pc;
    _pc = null;
    unawaited(pc?.close());
    _pendingIce.clear();
    _accepted = false;
    _restarted = false;
    _tell = false;
    unawaited(_phone.quiet());
    unawaited(_phone.over());
    final c = state;
    if (c == null) return;
    _doneIds.add(c.id);
    report.note('ended: $status${reason.isEmpty ? '' : ' · $reason'}');
    unawaited(_logCall(c, status).catchError((Object _) {}));
    state = c.copyWith(status: status, reason: reason);
    _clear?.cancel();
    // a failed call stays on screen with the reason and the other ways to reach the person, until closed
    if (reason.isEmpty) {
      _clear = Timer(const Duration(milliseconds: 1800), () {
        if (state?.id == c.id && state?.status == status) state = null;
      });
    }
  }

  /// Close a call that stayed on screen with its reason
  void close() {
    if (state?.active != true) state = null;
  }

  void _sound(String kind) => unawaited(ref.read(soundsProvider).play(kind == 'ringback' ? 'ring' : kind, tone: kind == 'ringback' ? 'ringback' : null));

  // ---- outgoing ----
  /// Call a colleague (their user id and name).
  Future<void> start(String peerId, String peerName) async {
    if (!_can) return _say('Calls need the internet and your own sign-in.', warn: true);
    if (state?.active == true) return _say('You are already on a call', warn: true);
    _clear?.cancel();
    final c = CallState(id: uid(), peerId: peerId, peerName: peerName, dir: 'out', status: 'calling');
    state = c;
    report.start(c.id, out: true, live: ref.read(liveProvider).up);
    _tell = true;
    // rings straight away: over the live line, and through the cloud, which also wakes the colleague's phone when their
    // app is closed (they ignore the second copy)
    final rang = ref.read(liveProvider.notifier).send({'type': 'rtc', 'kind': 'ring', 'to': peerId, 'callId': c.id});
    _schedulePoll(const Duration(milliseconds: 1500));
    unawaited(_http({if (rang) 'copy': true, 'type': 'ring', 'to': peerId, 'callId': c.id}).then((j) {
      if (state?.id == c.id && j['push'] == true) state = state!.copyWith(pushed: true);
    }, onError: (Object _) {}));
    try {
      final pc = await _newPc(c);
      await pc.createOffer();
      final offer = await pc.gathered();
      if (state?.id != c.id || state?.active != true) return;
      await _signal('offer', peerId, c.id, offer);
      if (state?.id != c.id || state?.status != 'calling') return; // answered or hung up meanwhile
      _sound('ringback');
      _ring = Timer.periodic(const Duration(seconds: 3), (_) => _sound('ringback'));
      _noAnswer = Timer(const Duration(seconds: 45), () {
        final x = state;
        if (x?.id != c.id || x?.status != 'calling') return;
        _send('hangup', c);
        if (x!.offline && !x.pushed) {
          _cleanup('no answer', reason: '$peerName is not online in RxPOS (the app is closed or the phone has no internet), so the call did not reach them. Try WhatsApp or a normal phone call.');
        } else {
          _say("$peerName didn't pick up");
          _cleanup('no answer');
        }
      });
    } on MicrophoneRefused {
      if (state?.id != c.id) return;
      _send('hangup', c); // the ring has gone out: the colleague's phone stops too
      _cleanup('failed', reason: 'Allow the microphone to make calls (phone Settings → Apps → RxPOS → Permissions).');
    } catch (e) {
      if (state?.id != c.id) return;
      _send('hangup', c);
      _cleanup('failed', reason: _words(e, 'The call could not start.'));
    }
  }

  static String _words(Object e, String other) {
    final t = '$e'.replaceFirst('Exception: ', '').trim();
    return t.isEmpty || t.length > 160 ? other : t;
  }

  // ---- incoming ----
  /// On screen the app rings, with the person's own sound; behind another app or on a locked phone Android rings, with
  /// Answer and Decline. Where Android may not show notices, the app rings by itself.
  Future<void> _ringHere(String id, String name) async {
    if (!ref.read(appInForegroundProvider)() && await _phone.ring(id, name)) {
      if (state?.id != id || state?.status != 'ringing') unawaited(_phone.quiet()); // over before the notice was up
      return;
    }
    if (state?.id != id || state?.status != 'ringing') return;
    _sound('ring');
    _ring?.cancel();
    _ring = Timer.periodic(const Duration(seconds: 3), (_) => _sound('ring'));
  }

  Future<void> _onMessage(Map<String, Object?> m) async {
    final c = state;
    final type = '${m['type']}', callId = '${m['call_id']}', from = '${m['from_uid']}';
    final data = (m['data'] as Map?)?.cast<String, Object?>();
    // about this call, but not from the person on it: meant for another of their devices (answering on one tells the others
    // to stop ringing), and never to end or change this one
    if (c != null && c.id == callId && from != c.peerId) return;
    if (type == 'ice') {
      if (c != null && c.id == callId && data != null) await _addIce(data);
      return;
    }
    if (type == 'offer' && c != null && c.id == callId && c.dir == 'in') {
      // the connection details follow the ring a moment later
      state = c.copyWith(offer: data);
      if (_accepted) {
        _accepted = false;
        await _answer(state!);
      }
      return;
    }
    if (type == 'ring' || type == 'offer') {
      if (_doneIds.contains(callId)) return;
      if (c != null && c.active && c.id != callId && c.status == 'ringing' && c.peerId == from) {
        _doneIds.add(c.id); // they hung up and call again: the new call takes its place
        _ring?.cancel();
      } else if (c != null && c.active) {
        if (c.id != callId) unawaited(_signal('busy', from, callId).catchError((Object _) {}));
        return;
      }
      final at = (m['at'] as num?)?.toInt() ?? DateTime.now().millisecondsSinceEpoch;
      if (DateTime.now().millisecondsSinceEpoch - at > 40000) return;
      var name = '${m['from_name'] ?? ''}';
      if (name.isEmpty) {
        final users = await ref.read(recordStoreProvider).rows('users');
        name = '${users.where((u) => u['id'] == from).firstOrNull?['name'] ?? 'Colleague'}';
      }
      if (state?.active == true && !_doneIds.contains(state!.id) || _doneIds.contains(callId)) return; // while the name was looked up
      _clear?.cancel();
      state = CallState(id: callId, peerId: from, peerName: name, dir: 'in', status: 'ringing', offer: type == 'offer' ? data : null);
      _tell = true;
      report.start(callId, out: false, live: ref.read(liveProvider).up);
      _noAnswer?.cancel();
      _noAnswer = Timer(const Duration(seconds: 46), () {
        if (state?.id == callId && state?.status == 'ringing') _cleanup('missed');
      });
      if (_answerWhenHere == callId) {
        _answerWhenHere = '';
        _lookUntil = DateTime(0);
        return accept();
      }
      await _ringHere(callId, name);
      return;
    }
    if (c == null || c.id != callId || !c.active) return; // over already: a copy
    report.note('got $type');
    switch (type) {
      case 'answer':
        if (c.dir != 'out' || c.status != 'calling') return; // a second copy of the answer
        _ring?.cancel();
        _noAnswer?.cancel();
        state = c.copyWith(status: 'connecting');
        _watchConnect(c);
        try {
          if (data != null) await _pc?.setRemote(data);
        } catch (_) {}
        await _drainIce();
      case 'reoffer': // the caller found a new route after a network change
        final pc = _pc;
        if (pc == null || data == null) return;
        try {
          await pc.setRemote(data);
          await _signal('reanswer', c.peerId, c.id, await pc.createAnswer());
        } catch (_) {}
      case 'reanswer':
        if (_rerouted) return; // the answer to a copy
        _rerouted = true;
        try {
          if (data != null) await _pc?.setRemote(data);
        } catch (_) {}
      case 'decline' || 'busy':
        _say(type == 'busy' ? '${c.peerName} is on another call' : "${c.peerName} can't talk right now");
        _cleanup(type == 'busy' ? 'busy' : 'declined');
      case 'hangup':
        _cleanup(c.status == 'ringing' ? 'missed' : 'ended');
    }
  }

  void accept() {
    final c = state;
    if (c == null || c.status != 'ringing') return;
    _ring?.cancel();
    _noAnswer?.cancel();
    state = c.copyWith(status: 'connecting');
    _watchConnect(c);
    unawaited(_unlockedOrNot(c));
    if (c.offer == null) {
      _accepted = true; // answered before the details arrived: connect as soon as they do
      report.note('answered, waiting for the details');
      _lookFor(const Duration(seconds: 25));
      return;
    }
    unawaited(_answer(state!));
  }

  /// Answered on a locked phone: the call stays over the lock, and nothing else of the app shows
  Future<void> _unlockedOrNot(CallState c) async {
    final locked = await _phone.locked();
    if (state?.id != c.id || state?.active != true) return;
    if (locked) state = state!.copyWith(locked: true);
    await _phone.quiet(over: !locked);
  }

  Future<void> _answer(CallState c) async {
    try {
      final pc = await _newPc(c);
      await pc.setRemote(c.offer!);
      await _drainIce();
      await pc.createAnswer();
      await _signal('answer', c.peerId, c.id, await pc.gathered());
    } on MicrophoneRefused {
      if (state?.id != c.id) return;
      _send('hangup', c);
      _cleanup('failed', reason: 'Allow the microphone to answer calls (phone Settings → Apps → RxPOS → Permissions).');
    } catch (e) {
      if (state?.id != c.id) return;
      _send('hangup', c);
      _cleanup('failed', reason: _words(e, 'The call could not connect.'));
    }
  }

  void decline() {
    final c = state;
    if (c == null) return;
    unawaited(_signal('decline', c.peerId, c.id).catchError((Object _) {}));
    _cleanup('declined');
  }

  void hangup() {
    final c = state;
    if (c == null) return;
    unawaited(_signal('hangup', c.peerId, c.id).catchError((Object _) {}));
    _cleanup('ended');
  }

  void mute() {
    final c = state;
    if (c == null) return;
    _pc?.mute(!c.muted);
    state = c.copyWith(muted: !c.muted);
  }
}

final callProvider = NotifierProvider<CallController, CallState?>(CallController.new);
