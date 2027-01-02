// The Stage 4 gate: two devices of one pharmacy, each with the app's real sign-in, live connection, sync and calls,
// against today's cloud code on this machine. Only the sound between them is a stand-in. Fictional people.
//   node apps/android/tool/cloud-tests.mjs test/cloud/calls_gate_test.dart
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/config/app_config.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/live/live_connection.dart';
import 'package:rxpos/core/network/dio_client.dart';
import 'package:rxpos/core/notify/os_notifications.dart';
import 'package:rxpos/core/sound/sounds.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/calls/application/call_controller.dart';
import 'package:rxpos/features/calls/data/phone_calls.dart';
import 'package:rxpos/features/calls/domain/rtc_peer.dart';
import 'package:rxpos/features/sync_status/application/sync_controller.dart';

class _Quiet extends Sounds {
  _Quiet(super.ref);
  @override
  Future<void> play(String kind, {String? tone, double? volume}) async {}
}

class _Phone extends PhoneCalls {
  final said = StreamController<PhoneEvent>.broadcast();
  final rang = <String>[];
  @override
  Stream<PhoneEvent> get events => said.stream;
  @override
  Future<bool> ring(String id, String name) async {
    rang.add(name);
    return true;
  }

  @override
  Future<void> quiet({bool over = true}) async {}
  @override
  Future<bool> talking(String name) async => true;
  @override
  Future<void> ear(bool on) async {}
  @override
  Future<void> over() async {}
  @override
  Future<bool> locked() async => false;
}

class _Peer implements RtcPeer {
  final state = StreamController<String>.broadcast(), ice = StreamController<Map<String, Object?>>.broadcast();
  final got = <String>[];
  String _local = '';
  @override
  Future<Map<String, Object?>> createOffer({bool iceRestart = false}) async => {'type': 'offer', 'sdp': _local = iceRestart ? 'offer again' : 'offer'};
  @override
  Future<Map<String, Object?>> createAnswer() async => {'type': 'answer', 'sdp': _local = 'answer'};
  @override
  Future<void> setRemote(Map<String, Object?> d) async => got.add('${d['sdp']}');
  @override
  Future<void> addIce(Map<String, Object?> c) async => got.add('ice');
  @override
  bool get hasRemote => got.isNotEmpty;
  @override
  Future<Map<String, Object?>> gathered({Duration wait = Duration.zero}) async => {'type': _local, 'sdp': _local};
  @override
  Stream<String> get connectionState => state.stream;
  @override
  Stream<Map<String, Object?>> get iceCandidates => ice.stream;
  @override
  void mute(bool on) {}
  @override
  void hold(bool on) {}
  @override
  Future<List<String>> outputs() async => const ['earpiece', 'speaker'];
  @override
  Future<void> choose(String o) async {}
  @override
  Stream<void> get outputsChanged => const Stream.empty();
  @override
  Future<void> close() async {}
}

class Device {
  Device(String base) {
    box = ProviderContainer(overrides: [
      appConfigProvider.overrideWithValue(AppConfig(cloudUrl: base)),
      appDatabaseProvider.overrideWithValue(db),
      soundsProvider.overrideWith(_Quiet.new),
      phoneCallsProvider.overrideWithValue(phone),
      appInForegroundProvider.overrideWithValue(() => onScreen),
      liveConnectProvider.overrideWithValue((url, onSend) async {
        if (away) throw const SocketException('no network');
        final ws = await WebSocket.connect('$url');
        _ws = ws;
        open++;
        unawaited(ws.done.whenComplete(() => open--));
        onSend(ws.add);
        return lineOf(ws);
      }),
      rtcPeerFactoryProvider.overrideWithValue((_) async {
        return _peer = _Peer();
      }),
    ]);
    box.read(dioProvider).interceptors.insert(0, InterceptorsWrapper(onRequest: (o, h) => away ? h.reject(DioException(requestOptions: o, type: DioExceptionType.connectionError)) : h.next(o)));
  }
  final db = AppDatabase(NativeDatabase.memory());
  final phone = _Phone();
  late final ProviderContainer box;
  late RtcPeer _peer;
  // ignore: library_private_types_in_public_api
  _Peer get peer => _peer as _Peer;
  WebSocket? _ws;
  /// lines open to the cloud
  int open = 0;
  bool onScreen = true, away = false;

  Future<void> signIn(String email, String password) async {
    await box.read(sessionControllerProvider.future);
    final out = await box.read(sessionControllerProvider.notifier).signIn(email: email, password: password);
    expect(out, isA<SignedIn>());
    box
      ..listen(syncControllerProvider, (_, _) {})
      ..listen(liveProvider, (_, _) {})
      ..listen(callProvider, (_, _) {})
      ..listen(pharmacyProvider, (_, _) {});
    await until(() => box.read(liveProvider).up, 'the live connection');
  }

  Future<void> loseNetwork() async {
    away = true;
    await _ws?.close();
  }

  CallController get calls => box.read(callProvider.notifier);
  CallState? get call => box.read(callProvider);
  String? get status => call?.status;
  Future<List<String>> lines() async => [for (final m in await RecordStore(db).rows('messages')) if (m['call'] case final Map c) '${c['status']}'];
}

Future<void> until(FutureOr<bool> Function() f, String what, {int seconds = 20}) async {
  final end = DateTime.now().add(Duration(seconds: seconds));
  while (!await f()) {
    if (DateTime.now().isAfter(end)) fail('$what: not within $seconds seconds');
    await Future<void>.delayed(const Duration(milliseconds: 50));
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = null; // the real local cloud
  final base = Platform.environment['RXPOS_CLOUD'], ownerKey = Platform.environment['RXPOS_OWNER_KEY'];

  test('two devices ring, answer, decline, miss, lose the network, come back and hang up', () async {
    final owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
    Future<Map<String, Object?>> own(String path, Map<String, Object?> body) async => ((await owner.post<Object?>(path, data: body)).data as Map).cast();
    const password = 'calls-pass-1234';
    final t = (await own('/tenants', {'name': 'Calls Sample Pharmacy', 'admin': {'name': 'Ann Sample', 'email': 'ann@calls.test', 'password': password}}))['tenant']! as Map<String, Object?>;
    await own('/tenants/${t['id']}', {'features': {'catalog': false, 'weather': false, 'promos': false}});
    await own('/tenants/${t['id']}/records', {'records': [
      {'t': 'users', 'id': 'ben', 'rec': {'name': 'Ben Sample', 'email': 'ben@calls.test', 'role': 'pharmacist', 'hash': '${sha256.convert(utf8.encode('pharmapos:$password'))}'}},
    ]});
    final ann = Device(base!), ben = Device(base);
    addTearDown(() async {
      for (final d in [ann, ben]) {
        d.box.dispose();
        await d.db.close();
      }
    });
    await Future.wait([ann.signIn('ann@calls.test', password), ben.signIn('ben@calls.test', password)]);

    Future<void> ring() async {
      await ann.calls.start('ben', 'Ben Sample');
      await until(() => ben.status == 'ringing', 'Ben hears it ring');
    }

    Future<void> gone() => until(() => ann.call == null && ben.call == null, 'both call screens close')
        .catchError((Object e) => fail('$e (Ann ${ann.status} ${ann.call?.reason}, Ben ${ben.status} ${ben.call?.reason})'));
    Future<void> noted(List<String> want) async {
      for (final d in [ann, ben]) {
        await until(() async => (await d.lines()).length == want.length, 'the line in the chat of both');
        expect((await d.lines())..sort(), [...want]..sort());
      }
    }

    // ring, answer, talk
    await ring();
    expect(ben.call!.peerName, 'Ann Sample');
    ben.calls.accept();
    await until(() => ann.status == 'connecting' && ann.peer.got.contains('answer'), 'Ann hears the answer');
    expect(ben.peer.got.first, 'offer');
    ann.peer.ice.add({'candidate': 'candidate:1', 'sdpMid': '0', 'sdpMLineIndex': 0});
    await until(() => ben.peer.got.contains('ice'), 'the route goes over');
    ann.peer.state.add('connected');
    ben.peer.state.add('connected');
    await until(() => ann.status == 'live' && ben.status == 'live', 'both talk');

    // Ann's network goes for 5 seconds and comes back: the same call goes on by a new route
    await ann.loseNetwork();
    ann.peer.state.add('disconnected');
    await until(() => ann.call!.weak, '"Reconnecting…"');
    await Future<void>.delayed(const Duration(seconds: 5));
    expect(ann.status, 'live');
    ann.away = false;
    await until(() => ben.peer.got.contains('offer again') && ann.peer.got.where((x) => x == 'answer').length == 2, 'a new route is agreed');
    ann.peer.state.add('connected');
    await until(() => !ann.call!.weak, 'the call goes on');
    ben.calls.hangup();
    await until(() => ann.status == 'ended', 'Ann sees it end');
    await gone();
    await noted(['done']);

    // Ben's app is behind another one, and declines on the notification
    ben.onScreen = false;
    await ring();
    await until(() => ben.phone.rang.isNotEmpty, 'Android rings');
    ben.phone.said.add((kind: 'decline', value: ben.call!.id));
    await until(() => ann.status == 'declined', 'Ann sees it');
    await gone();
    await noted(['done', 'declined']);

    // Ben's phone has no live line (just woken): he answers through the cloud
    await ben.loseNetwork();
    await until(() => !ben.box.read(liveProvider).up, 'the line is down');
    await ann.calls.start('ben', 'Ben Sample');
    await until(() => ann.call!.offline, 'Ann reads that Ben is not online');
    final id = ann.call!.id;
    ben.away = false;
    ben.phone.said.add((kind: 'answer', value: id));
    await until(() => ann.status == 'connecting', 'his answer arrives');
    ann.calls.hangup();
    await gone();
    await noted(['done', 'declined', 'failed']); // picked up, over before the sound: "could not connect", not "no answer"

    // nobody answers
    await until(() => ben.box.read(liveProvider).up, 'the line is back', seconds: 40);
    await ring();
    await until(() => ann.status == 'no answer' && ben.status == 'missed', 'missed after 45 seconds', seconds: 50);
    await gone();
    await noted(['done', 'declined', 'failed', 'no answer']);
    expect((await owner.post<Object?>('/tenants/${t['id']}/delete', data: {'confirm': t['slug']})).statusCode, 200);
  }, skip: base == null || ownerKey == null ? 'run by tool/cloud-tests.mjs' : null, timeout: const Timeout(Duration(minutes: 3)));

  test('one person on two devices: both ring; answering or declining on one stops the other', () async {
    final owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
    Future<Map<String, Object?>> own(String path, Map<String, Object?> body) async => ((await owner.post<Object?>(path, data: body)).data as Map).cast();
    const password = 'calls-pass-1234';
    final t = (await own('/tenants', {'name': 'Two Devices Pharmacy', 'admin': {'name': 'Ann Sample', 'email': 'ann@two-devices.test', 'password': password}}))['tenant']! as Map<String, Object?>;
    await own('/tenants/${t['id']}', {'features': {'catalog': false, 'weather': false, 'promos': false}});
    await own('/tenants/${t['id']}/records', {'records': [
      {'t': 'users', 'id': 'ben', 'rec': {'name': 'Ben Sample', 'email': 'ben@two-devices.test', 'role': 'pharmacist', 'hash': '${sha256.convert(utf8.encode('pharmapos:$password'))}'}},
    ]});
    final ann = Device(base!), phone = Device(base), tablet = Device(base), all = [ann, phone, tablet];
    addTearDown(() async {
      for (final d in all) {
        d.box.dispose();
        await d.db.close();
      }
    });
    await Future.wait([ann.signIn('ann@two-devices.test', password), phone.signIn('ben@two-devices.test', password), tablet.signIn('ben@two-devices.test', password)]);

    Future<void> ring() async {
      await ann.calls.start('ben', 'Ben Sample');
      await until(() => phone.status == 'ringing' && tablet.status == 'ringing', 'both of Ben\'s devices ring');
    }

    await ring();
    phone.calls.accept();
    await until(() => ann.status == 'connecting' && ann.peer.got.contains('answer'), 'Ann hears the answer');
    await until(() => tablet.call == null, 'the tablet stops ringing');
    ann.peer.state.add('connected');
    phone.peer.state.add('connected');
    await until(() => ann.status == 'live' && phone.status == 'live', 'they talk, undisturbed by the tablet');
    await Future<void>.delayed(const Duration(seconds: 1));
    expect([ann.status, phone.status, tablet.call], ['live', 'live', null]);
    ann.calls.hangup();
    await until(() => ann.call == null && phone.call == null, 'it ends');

    await ring();
    tablet.calls.decline();
    await until(() => ann.status == 'declined', 'Ann sees it');
    await until(() => phone.call == null, 'the phone stops ringing');
    await until(() => ann.call == null, 'it ends');
    expect((await owner.post<Object?>('/tenants/${t['id']}/delete', data: {'confirm': t['slug']})).statusCode, 200);
  }, skip: base == null || ownerKey == null ? 'run by tool/cloud-tests.mjs' : null, timeout: const Timeout(Duration(minutes: 2)));

  test('a phone the administrator used before: signed in as someone else it calls the administrator, who answers, and the call goes on', () async {
    final owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
    Future<Map<String, Object?>> own(String path, Map<String, Object?> body) async => ((await owner.post<Object?>(path, data: body)).data as Map).cast();
    const password = 'calls-pass-1234';
    final t = (await own('/tenants', {'name': 'Shared Phone Pharmacy', 'admin': {'name': 'Ann Sample', 'email': 'ann@shared.test', 'password': password}}))['tenant']! as Map<String, Object?>;
    await own('/tenants/${t['id']}', {'features': {'catalog': false, 'weather': false, 'promos': false}});
    await own('/tenants/${t['id']}/records', {'records': [
      {'t': 'users', 'id': 'ben', 'rec': {'name': 'Ben Sample', 'email': 'ben@shared.test', 'role': 'pharmacist', 'hash': '${sha256.convert(utf8.encode('pharmapos:$password'))}'}},
    ]});
    final pc = Device(base!), phone = Device(base);
    addTearDown(() async {
      for (final d in [pc, phone]) {
        d.box.dispose();
        await d.db.close();
      }
    });
    await Future.wait([pc.signIn('ann@shared.test', password), phone.signIn('ann@shared.test', password)]);
    // the phone comes back on screen twice while its line is being opened
    phone.box.read(liveProvider.notifier)
      ..renew()
      ..renew();
    await until(() => phone.box.read(liveProvider).up, 'the line is back');
    await Future<void>.delayed(const Duration(seconds: 1));
    expect(phone.open, 1, reason: 'one line, not two');
    await phone.box.read(sessionControllerProvider.notifier).signOut();
    await phone.signIn('ben@shared.test', password);
    await Future<void>.delayed(const Duration(seconds: 1));
    expect(phone.open, 1, reason: 'the administrator\'s line was closed');

    final ann = pc.box.read(sessionControllerProvider).value!.userId;
    await phone.calls.start(ann, 'Ann Sample');
    await until(() => pc.status == 'ringing', 'the PC rings');
    pc.calls.accept();
    await until(() => phone.peer.got.contains('answer'), 'the phone hears the answer');
    await Future<void>.delayed(const Duration(seconds: 2));
    expect((phone.status, pc.status), ('connecting', 'connecting'), reason: 'nothing ended it');
    expect((await owner.post<Object?>('/tenants/${t['id']}/delete', data: {'confirm': t['slug']})).statusCode, 200);
  }, skip: base == null || ownerKey == null ? 'run by tool/cloud-tests.mjs' : null, timeout: const Timeout(Duration(minutes: 2)));
}
