// Two people calling each other (src/calls.tsx): each has the whole call part of the app; the cloud between them and the
// sound are stand-ins. Fictional people.
import 'dart:async';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/live/live_connection.dart';
import 'package:rxpos/core/network/cloud_api.dart';
import 'package:rxpos/core/notify/os_notifications.dart';
import 'package:rxpos/core/sound/sounds.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/calls/application/call_controller.dart';
import 'package:rxpos/features/calls/data/phone_calls.dart';
import 'package:rxpos/features/calls/domain/rtc_peer.dart';

typedef Msg = Map<String, Object?>;

/// The cloud: carries call messages between the live lines, and keeps those sent by HTTP
class Exchange {
  final line = <String, StreamController<Msg>>{};
  final up = <String>{};
  final kept = <Msg>[], addresses = <Msg>[];
  bool push = false, noServers = false;
  int configAsked = 0;
  /// whose line only looks open: nothing reaches them on it
  final dead = <String>{};
  bool? relay = true;

  void live(String from, Msg m) {
    final to = '${m['to']}';
    if (dead.contains(to)) return;
    if (up.contains(to)) {
      line[to]!.add({'type': 'rtc', 'kind': m['kind'], 'call_id': m['callId'], 'from_uid': from, 'from_name': from.toUpperCase(), 'data': m['data'], 'at': DateTime.now().millisecondsSinceEpoch});
    } else {
      line[from]!.add({'type': 'rtc-offline', 'to': to, 'call_id': m['callId']});
    }
  }

  Msg http(String from, Msg m) {
    kept.add({'id': kept.length + 1, 'to': m['to'], 'type': m['type'], 'call_id': m['callId'], 'from_uid': from, 'from_name': from.toUpperCase(), 'data': m['data'], 'at': DateTime.now().millisecondsSinceEpoch});
    // worker/calls.ts: also to the other person's open line, unless the sender's own line carried it
    if (m['copy'] != true && up.contains('${m['to']}') && !dead.contains('${m['to']}')) live(from, {...m, 'kind': m['type']});
    return {'ok': true, 'push': push};
  }
}

class _Line extends LiveConnection {
  _Line(this.x, this.me);
  final Exchange x;
  final String me;
  @override
  LiveState build() => LiveState(up: x.up.contains(me));
  @override
  Stream<Msg> get rtcMessages => x.line[me]!.stream;
  @override
  bool send(Msg m) {
    if (!x.up.contains(me)) return false;
    x.live(me, m);
    return true;
  }
}

class _Api extends CloudApi {
  _Api(this.x, this.me) : super(Dio(), '');
  final Exchange x;
  final String me;
  @override
  Future<Msg> get(String path) async {
    if (path == '/api/rtc/config') x.configAsked++;
    if (path == '/api/rtc/config') return x.noServers ? {} : {'iceServers': <Object?>[], 'relay': x.relay, 'push': x.push};
    final since = int.parse(path.split('since=').last);
    return {'messages': [for (final m in x.kept) if (m['to'] == me && (m['id']! as int) > since) m], 'last': x.kept.length};
  }

  @override
  Future<Msg> post(String path, Object? body, {Duration timeout = Duration.zero, bool plain = false}) async {
    final m = (body! as Map).cast<String, Object?>();
    if (path != '/api/rtc/push') return x.http(me, m);
    x.addresses.add(m);
    return {'ok': true};
  }
}

class _Signed extends SessionController {
  _Signed(this.me);
  final String me;
  @override
  Future<Session?> build() async => Session(token: 'u.$me', tenant: 't', slug: 'sample', pharmacy: 'Sample Pharmacy', userId: me, userName: me.toUpperCase(), email: '$me@sample.test', role: 'pharmacist', signedInAt: '');
}

class _Sounds extends Sounds {
  _Sounds(super.ref, this.log);
  final List<String> log;
  @override
  Future<void> play(String kind, {String? tone, double? volume}) async => log.add(tone ?? kind);
}

class _Phone extends PhoneCalls {
  final log = <String>[];
  final said = StreamController<PhoneEvent>.broadcast();
  bool notices = true, isLocked = false;
  String? address;
  @override
  Future<String?> pushOn() async => address;
  @override
  Future<String?> pushOff() async {
    log.add('push off');
    return address;
  }

  @override
  Stream<PhoneEvent> get events => said.stream;
  @override
  Future<bool> ring(String id, String name) async {
    log.add('ring $name');
    return notices;
  }

  @override
  Future<void> quiet({bool over = true}) async => log.add('quiet $over');
  @override
  Future<bool> talking(String name) async {
    log.add('talking $name');
    return true;
  }

  @override
  Future<void> ear(bool on) async => log.add('ear $on');
  @override
  Future<void> over() async => log.add('over');
  @override
  Future<bool> locked() async => isLocked;
  @override
  Future<void> askHeadset() async {}
}

class _Peer implements RtcPeer {
  final state = StreamController<String>.broadcast(), changed = StreamController<void>.broadcast();
  final got = <String>[];
  List<String> places = ['earpiece', 'speaker'];
  String chosen = '';
  bool muted = false, held = false, closed = false;
  String _local = '';
  @override
  Future<Msg> createOffer({bool iceRestart = false}) async => {'type': 'offer', 'sdp': _local = iceRestart ? 'offer again' : 'offer'};
  @override
  Future<Msg> createAnswer() async => {'type': 'answer', 'sdp': _local = 'answer'};
  @override
  Future<void> setRemote(Msg d) async => got.add('${d['sdp']}');
  @override
  Future<void> addIce(Msg c) async => got.add('ice');
  @override
  bool get hasRemote => got.isNotEmpty;
  @override
  Future<Msg> gathered({Duration wait = Duration.zero}) async => {'type': _local, 'sdp': _local};
  @override
  Stream<String> get connectionState => state.stream;
  @override
  Stream<Msg> get iceCandidates => const Stream.empty();
  @override
  void mute(bool on) => muted = on;
  @override
  void hold(bool on) => held = on;
  @override
  Future<List<String>> outputs() async => places;
  @override
  Future<void> choose(String o) async => chosen = o;
  @override
  Stream<void> get outputsChanged => changed.stream;
  @override
  Future<void> close() async => closed = true;
}

/// One person's phone
class Phone {
  Phone(this.x, this.me, {bool online = true}) {
    x.line[me] = StreamController<Msg>.broadcast();
    if (online) x.up.add(me);
    box = ProviderContainer(overrides: [
      appDatabaseProvider.overrideWithValue(db),
      sessionControllerProvider.overrideWith(() => _Signed(me)),
      liveProvider.overrideWith(() => _Line(x, me)),
      cloudApiProvider.overrideWithValue(_Api(x, me)),
      soundsProvider.overrideWith((ref) => _Sounds(ref, played)),
      phoneCallsProvider.overrideWithValue(phone),
      appInForegroundProvider.overrideWithValue(() => onScreen),
      rtcPeerFactoryProvider.overrideWithValue((_) async {
        if (noMicrophone) throw const MicrophoneRefused();
        final p = _Peer();
        peers.add(p);
        return p;
      }),
    ]);
  }
  final Exchange x;
  final String me;
  final db = AppDatabase(NativeDatabase.memory());
  final phone = _Phone();
  final played = <String>[], peers = <_Peer>[], said = <String>[];
  bool onScreen = true, noMicrophone = false;
  late final ProviderContainer box;

  CallController get calls => box.read(callProvider.notifier);
  CallState? get call => box.read(callProvider);
  String? get status => call?.status;
}

void main() {
  tearDown(rootBundle.clear);

  Future<void> run(WidgetTester t, [Duration d = Duration.zero]) async {
    await t.pump(d);
    for (var i = 0; i < 6; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 5)));
      await t.pump();
    }
  }

  Future<(Phone, Phone, Exchange)> two(WidgetTester t, {bool benOnline = true, bool relay = true, String? address}) async {
    final x = Exchange()..relay = relay, ann = Phone(x, 'ann'), ben = Phone(x, 'ben', online: benOnline);
    ben.phone.address = address;
    for (final p in [ann, ben]) {
      await t.runAsync(() => p.box.read(sessionControllerProvider.future));
      p.box.listen(callProvider, (_, _) {});
      p.box.listen(pharmacyProvider, (_, _) {}); // as the app's pages do
      p.calls.notices.listen((n) => p.said.add(n.text));
      addTearDown(() async {
        p.box.dispose();
        await p.db.close();
      });
    }
    await run(t);
    return (ann, ben, x);
  }

  /// Ann calls Ben, Ben answers, and they hear each other
  Future<void> talk(WidgetTester t, Phone ann, Phone ben) async {
    await ann.calls.start('ben', 'Ben');
    await run(t);
    expect([ann.status, ben.status], ['calling', 'ringing']);
    ben.calls.accept();
    await run(t);
    expect([ann.status, ben.status], ['connecting', 'connecting']);
    for (final p in [ann, ben]) {
      p.peers.single.state.add('connected');
    }
    await run(t);
    expect([ann.status, ben.status], ['live', 'live']);
  }

  Future<List<Object?>> line(WidgetTester t, Phone p) async {
    await run(t); // the pharmacy's settings are read before the line is written
    await run(t);
    return (await t.runAsync(() => RecordStore(p.db).rows('messages')))!.map((m) => (m['call']! as Map)['status']).toList();
  }

  testWidgets('ring, answer, talk, mute, another place for the sound, hang up', (t) async {
    final (ann, ben, x) = await two(t);
    await talk(t, ann, ben);
    expect(x.kept.map((m) => m['type']), ['ring', 'offer', 'answer'], reason: 'the ring wakes a closed phone; the rest is kept for a line that only looks open');
    expect([ann.played, ben.played], [contains('ringback'), contains('ring')]);
    expect(ben.phone.log.where((l) => l.startsWith('ring')), isEmpty, reason: 'RxPOS is on screen: it rings itself');
    expect([ann.peers.single.got, ben.peers.single.got], [['answer'], ['offer']]);
    expect([ann.phone.log.contains('talking Ben'), ben.phone.log.contains('talking ANN')], [true, true]);
    expect([ann.call!.output, ann.call!.outputs], ['earpiece', ['earpiece', 'speaker']]);
    expect(ann.phone.log.last, 'ear true', reason: 'the screen goes dark at the ear');
    await ann.calls.sound('speaker');
    expect([ann.peers.single.chosen, ann.call!.output, ann.phone.log.last], ['speaker', 'speaker', 'ear false']);
    // a Bluetooth headset switched on takes the sound; switched off, it goes back to the ear
    ann.peers.single.places = ['earpiece', 'speaker', 'bluetooth'];
    ann.peers.single.changed.add(null);
    await run(t);
    expect(ann.call!.output, 'bluetooth');
    ann.peers.single.places = ['earpiece', 'speaker'];
    ann.peers.single.changed.add(null);
    await run(t);
    expect(ann.call!.output, 'earpiece');
    ann.calls.mute();
    expect(ann.peers.single.muted, isTrue);
    // a normal phone call: this one waits, and goes on after it
    ann.phone.said.add((kind: 'phoneCall', value: true));
    await run(t);
    expect([ann.peers.single.held, callLabel(ann.call!, 5)], [true, 'On hold: a phone call has the sound']);
    ann.phone.said.add((kind: 'phoneCall', value: false));
    await run(t);
    expect([ann.peers.single.held, ann.call!.held], [false, false]);
    ann.phone.said.add((kind: 'hangUp', value: null)); // on the notification
    await run(t);
    expect([ann.status, ben.status, ann.phone.log.last, ben.phone.log.last], ['ended', 'ended', 'over', 'over']);
    expect([await line(t, ann), await line(t, ben)], [hasLength(1), isEmpty], reason: 'the caller writes the line in the chat');
    await run(t, const Duration(seconds: 2));
    expect([ann.call, ben.call], [null, null]);
    // a late copy of the ring, by HTTP
    x.up.remove('ben');
    ben.box.invalidate(liveProvider);
    await run(t, const Duration(seconds: 5));
    expect(ben.call, isNull, reason: 'a call that is over never rings again');
  });

  testWidgets('RxPOS behind another app: Android rings; Decline there; answered on a locked phone', (t) async {
    final (ann, ben, _) = await two(t);
    ben.onScreen = false;
    await ann.calls.start('ben', 'Ben');
    await run(t);
    expect([ben.phone.log.contains('ring ANN'), ben.played], [true, isEmpty], reason: 'one ring, not two');
    ben.phone.said.add((kind: 'decline', value: ben.call!.id));
    await run(t);
    expect([ann.status, ann.said, await line(t, ann)], ['declined', ["Ben can't talk right now"], ['declined']]);
    await run(t, const Duration(seconds: 2));
    ben.phone.isLocked = true;
    await ann.calls.start('ben', 'Ben');
    await run(t);
    ben.phone.said.add((kind: 'answer', value: ben.call!.id));
    await run(t);
    expect([ben.status, ben.call!.locked, ben.phone.log.contains('quiet false')], ['connecting', true, true], reason: 'the call stays over the lock');
    ben.calls.hangup();
    await run(t, const Duration(seconds: 2));
    // no notices allowed: RxPOS rings itself
    ben.phone.notices = false;
    await ann.calls.start('ben', 'Ben');
    await run(t);
    expect(ben.played, contains('ring'));
    ann.calls.hangup();
    await run(t);
    expect(ben.status, 'missed');
    await run(t, const Duration(seconds: 2));
  });

  testWidgets('Answer pressed on a notification that came before the ring', (t) async {
    final (ann, ben, x) = await two(t, benOnline: false);
    await ann.calls.start('ben', 'Ben');
    await run(t);
    final id = ann.call!.id;
    expect(ann.call!.offline, isTrue);
    ben.phone.said.add((kind: 'answer', value: id));
    await run(t);
    expect(ben.status, 'connecting', reason: 'the ring waited in the cloud: answered at once');
    expect([for (final m in x.kept) m['type']], containsAllInOrder(['ring', 'offer']));
    await run(t, const Duration(seconds: 2));
    expect(ann.status, 'connecting', reason: 'the answer went by HTTP and came back');
    ann.calls.hangup();
    await run(t, const Duration(seconds: 2));
  });

  testWidgets('Answer pressed while the line is just back: a ring stored after the first look is still found', (t) async {
    final (ann, ben, x) = await two(t);
    ben.phone.said.add((kind: 'answer', value: 'late-1'));
    await run(t);
    expect(ben.call, isNull, reason: 'nothing waits yet');
    x
      ..http('ann', {'to': 'ben', 'type': 'ring', 'callId': 'late-1'})
      ..http('ann', {'to': 'ben', 'type': 'offer', 'callId': 'late-1', 'data': {'type': 'offer', 'sdp': 'offer'}});
    await run(t, const Duration(seconds: 2));
    expect(ben.status, 'connecting');
    expect(ben.call!.peerName, 'ANN');
    ben.calls.hangup();
    ann.calls.hangup();
    await run(t, const Duration(seconds: 3));
  });

  testWidgets('nobody answers; a colleague who is not in RxPOS; a second caller hears busy', (t) async {
    final (ann, ben, x) = await two(t);
    await ann.calls.start('ben', 'Ben');
    await run(t, const Duration(seconds: 44));
    expect([ann.status, ben.status], ['calling', 'ringing']);
    x.live('cat', {'kind': 'ring', 'to': 'ben', 'callId': 'c9'}..putIfAbsent('data', () => null)); // Cat has no line here: only Ben's answer matters
    x.line['cat'] = StreamController<Msg>.broadcast();
    await run(t, const Duration(seconds: 2));
    expect([ann.status, ben.status, ann.said], ['no answer', 'missed', ["Ben didn't pick up"]]);
    expect(await line(t, ann), ['no answer']);
    await run(t, const Duration(seconds: 2));
    x.up.remove('ben');
    await ann.calls.start('ben', 'Ben');
    await run(t, const Duration(seconds: 46));
    expect([ann.status, ann.call!.reason], ['no answer', startsWith('Ben is not online in RxPOS (the app is closed')]);
    await run(t, const Duration(seconds: 30));
    expect(ann.call, isNotNull, reason: 'the reason stays until it is closed');
    ann.calls.close();
    expect(ann.call, isNull);
    // the cloud could wake the phone: not "not online"
    x.push = true;
    await ann.calls.start('ben', 'Ben');
    await run(t, const Duration(seconds: 46));
    expect([ann.call!.reason, ann.said.last], ['', "Ben didn't pick up"]);
    await run(t, const Duration(seconds: 2));
  });

  testWidgets('the network goes and comes back; it goes for good; no way through', (t) async {
    final (ann, ben, _) = await two(t, relay: false);
    await talk(t, ann, ben);
    ann.peers.single.state.add('disconnected');
    await run(t);
    expect([ann.status, ann.call!.weak, callLabel(ann.call!, 0)], ['live', true, 'Reconnecting…']);
    await run(t, const Duration(seconds: 3));
    expect([ben.peers.single.got, ann.peers.single.got], [['offer', 'offer again'], ['answer', 'answer']], reason: 'a fresh route without hanging up');
    ann.peers.single.state.add('connected');
    await run(t, const Duration(seconds: 13));
    expect([ann.status, ann.call!.weak], ['live', false]);
    // gone for good
    ann.peers.single.state.add('failed');
    await run(t, const Duration(seconds: 13));
    expect([ann.status, ann.call!.reason, ben.status], ['failed', startsWith('The call dropped: the network went away.'), 'ended']);
    ann.calls.close();
    await run(t, const Duration(seconds: 2));
    // answered, but nothing gets through for 25 s
    await ann.calls.start('ben', 'Ben');
    await run(t);
    ben.calls.accept();
    await run(t, const Duration(seconds: 26));
    // the first to give up says why; the other sees that the call ended
    expect(ann.call!.reason + ben.call!.reason, contains('need the call relay, which is not set up'));
    final report = ann.calls.report.text('1');
    expect(report.split('\n').length, greaterThan(5), reason: 'the steps, with their times');
    expect(report, isNot(anyOf(contains('Ben'), contains('ben'))), reason: 'no names');
    await run(t, const Duration(seconds: 2));
  });

  testWidgets('no microphone: said in words, and the colleague stops ringing', (t) async {
    final (ann, ben, _) = await two(t);
    ann.noMicrophone = true;
    await ann.calls.start('ben', 'Ben');
    await run(t);
    expect([ann.status, ann.call!.reason], ['failed', startsWith('Allow the microphone to make calls')]);
    expect(ben.status, 'missed', reason: 'no phone keeps ringing for a call that never started');
    await run(t, const Duration(seconds: 2));
    ann.calls.close();
    await run(t, const Duration(seconds: 2));
    expect([ann.call, ben.call], [null, null]);
  });

  testWidgets('a phone the cloud can wake: registered once, a push fetches the call, silent after signing out', (t) async {
    final (ann, ben, x) = await two(t, benOnline: false, address: 'made-up-phone-address');
    expect(x.addresses, [
      {'token': 'made-up-phone-address', 'platform': 'android-v2'},
    ], reason: 'a build without Firebase (Ann) has no address and registers nothing');
    ben.box.invalidate(sessionControllerProvider); // read again, as when a pass is renewed
    await t.runAsync(() => ben.box.read(sessionControllerProvider.future));
    await run(t);
    expect(x.addresses, hasLength(1));
    ben.onScreen = false;
    await ann.calls.start('ben', 'Ben');
    await run(t);
    ben.phone.said.add((kind: 'pushed', value: 'call'));
    await run(t);
    expect(ben.status, 'ringing');
    ann.calls.hangup();
    await run(t);
    ben.phone.said.add((kind: 'pushed', value: 'call-end'));
    await run(t);
    expect(ben.call?.active ?? false, false);
    await t.runAsync(() => ben.box.read(sessionControllerProvider.notifier).signOut());
    await run(t);
    expect(ben.phone.log, contains('push off'));
    expect(x.addresses.last, {'token': 'made-up-phone-address', 'off': true});
    await run(t, const Duration(seconds: 3));
  });

  // 1 Jan 2027: a call never connected when only one of the two had an open line
  for (final (name, annUp, benUp, benDead) in [("the colleague's line is down", true, false, false), ("the caller's line is down", false, true, false), ("the colleague's line only looks open", true, true, true)]) {
    testWidgets('$name: the call still rings and connects', (t) async {
      final (ann, ben, x) = await two(t, benOnline: benUp);
      if (!annUp) x.up.remove('ann');
      if (benDead) x.dead.add('ben');
      await ann.calls.start('ben', 'Ben');
      for (var i = 0; i < 6 && ben.status != 'ringing'; i++) {
        if (benDead) ben.phone.said.add((kind: 'pushed', value: 'call'));
        await run(t, const Duration(milliseconds: 1500));
      }
      expect(ben.status, 'ringing');
      ben.calls.accept();
      for (var i = 0; i < 4; i++) {
        await run(t, const Duration(milliseconds: 1500));
      }
      expect([ann.status, ben.status], ['connecting', 'connecting']);
      expect([ann.peers.single.got.first, ben.peers.single.got.first], ['answer', 'offer'], reason: 'each has the other’s details');
      for (final p in [ann, ben]) {
        p.peers.single.state.add('connected');
      }
      await run(t);
      expect([ann.status, ben.status], ['live', 'live']);
      ann.calls.hangup();
      ben.peers.single.state.add('disconnected'); // her sound stops
      for (var i = 0; i < 4; i++) {
        await run(t, const Duration(seconds: 2));
      }
      expect([ann.status, ben.status], everyElement(isNot('live')));
    });
  }

  testWidgets('no usable call settings: asked three times, then the call goes on', (t) async {
    final (ann, ben, x) = await two(t);
    await run(t, const Duration(seconds: 4));
    x
      ..noServers = true
      ..configAsked = 0;
    final cat = Phone(x, 'cat');
    await t.runAsync(() => cat.box.read(sessionControllerProvider.future));
    cat.box.listen(callProvider, (_, _) {});
    cat.box.listen(pharmacyProvider, (_, _) {});
    addTearDown(() async {
      cat.box.dispose();
      await cat.db.close();
    });
    await run(t);
    unawaited(cat.calls.start('ben', 'Ben')); // it waits a moment between the tries
    for (var i = 0; i < 5; i++) {
      await run(t, const Duration(seconds: 1));
    }
    expect(x.configAsked, greaterThanOrEqualTo(3));
    expect([cat.status, ben.status], ['calling', 'ringing']);
    expect(cat.calls.report.text('1'), allOf(contains('settings: basic ones'), isNot(contains('CAT')), isNot(contains('Ben'))));
    cat.calls.hangup();
    await run(t, const Duration(seconds: 3));
    expect(ann.call, null);
  });

  testWidgets('they hang up and call again: the new call rings, never "busy"', (t) async {
    final (ann, ben, x) = await two(t);
    x.dead.add('ben');
    await ann.calls.start('ben', 'Ben');
    ben.phone.said.add((kind: 'pushed', value: 'call'));
    await run(t);
    final first = ben.call!.id;
    x.kept.removeWhere((m) => m['type'] == 'hangup');
    ann.calls.hangup();
    await run(t);
    x.kept.removeWhere((m) => m['type'] == 'hangup'); // an older app's hang-up goes over the line only, and was lost
    await run(t, const Duration(seconds: 3));
    x.dead.clear();
    await ann.calls.start('ben', 'Ben');
    await run(t);
    expect([ann.status, ben.status], ['calling', 'ringing']);
    expect(ben.call!.id, isNot(first));
    ann.calls.hangup();
    await run(t, const Duration(seconds: 3));
  });
}
