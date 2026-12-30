// Calls and Android (CallLink.kt): a colleague's call rings with Answer and Decline while RxPOS is behind another app or
// the phone is locked, and a call going on keeps its microphone with the screen off. Nothing happens on other devices.
import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// What the person did on a notification, or what the phone says: 'answer' | 'decline' (value: the call's id),
/// 'hangUp', 'phoneCall' (value: true while a normal phone call has the sound), 'pushed' (value: 'call', 'call-end' or
/// 'chat': the cloud woke this phone).
typedef PhoneEvent = ({String kind, Object? value});

class PhoneCalls {
  PhoneCalls() {
    _channel.setMethodCallHandler((c) async => _events.add((kind: c.method, value: c.arguments)));
  }
  static const _channel = MethodChannel('rxpos/calls');
  final _events = StreamController<PhoneEvent>.broadcast();
  Stream<PhoneEvent> get events => _events.stream;

  /// This device rings like a phone (Android)
  bool get here => Platform.isAndroid;

  Future<bool> _ask(String method, [Map<String, Object?>? args]) async {
    try {
      return await _channel.invokeMethod<bool>(method, args ?? const <String, Object?>{}) == true;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }

  /// Ring like a phone call. False when Android may not show notifications for RxPOS: the app then rings by itself.
  Future<bool> ring(String id, String name) => _ask('ring', {'id': id, 'name': name});

  /// Stop ringing. [over]: false keeps the call on a locked screen (it was answered there).
  Future<void> quiet({bool over = true}) => _ask('quiet', {'over': over});

  /// A call is going on: keep the microphone with the screen off. False when Android refused.
  Future<bool> talking(String name) => _ask('talking', {'name': name});

  /// The sound is at the ear: the screen goes dark when held to it.
  Future<void> ear(bool on) => _ask('ear', {'on': on});
  Future<void> over() => _ask('over');
  Future<bool> locked() => _ask('locked');

  /// May a call fill a locked phone's screen? Google leaves this off for many apps from Android 14 on.
  Future<bool> canFullScreen() => _ask('canFullScreen');
  Future<void> askFullScreen() => _ask('askFullScreen');

  /// Someone is signed in here: calls and messages may ring while the app is closed. This phone's address for the cloud,
  /// or null in a build without the owner's Firebase file.
  Future<String?> pushOn() => _address('pushOn');

  /// Signed out: whatever the cloud still sends stays silent on this phone. The address, to have the cloud forget it.
  Future<String?> pushOff() => _address('pushOff');

  Future<String?> _address(String method) async {
    try {
      return await _channel.invokeMethod<String>(method, const <String, Object?>{}).timeout(const Duration(seconds: 10));
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    } on TimeoutException {
      return null;
    }
  }

  /// Bluetooth headsets: Android 12 and newer asks once.
  Future<void> askHeadset() => _ask('askHeadset');
  void dispose() => _events.close();
}

final phoneCallsProvider = Provider<PhoneCalls>((ref) {
  final p = PhoneCalls();
  ref.onDispose(p.dispose);
  return p;
});
