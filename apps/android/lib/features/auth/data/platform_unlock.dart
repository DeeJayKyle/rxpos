// The phone's own fingerprint / face check with its Keystore key (android/…/FingerprintKey.kt).
import 'package:flutter/services.dart';

import '../domain/device_unlock.dart';

class AndroidUnlock implements UnlockDevice {
  const AndroidUnlock();
  static const _channel = MethodChannel('rxpos/fingerprint');

  @override
  Future<UnlockKind> kind() async {
    try {
      return await _channel.invokeMethod<bool>('ready') == true ? UnlockKind.biometrics : UnlockKind.none;
    } on PlatformException {
      return UnlockKind.none;
    } on MissingPluginException {
      return UnlockKind.none; // tests
    }
  }

  @override
  Future<String?> seal(String id, String reason, String secret) async {
    try {
      return await _channel.invokeMethod<String>('seal', {'id': id, 'reason': reason, 'key': secret});
    } on PlatformException {
      await delete(id);
      return null;
    }
  }

  @override
  Future<({UnlockEnd end, String secret})> open(String id, String reason, String sealed) async {
    try {
      return (end: UnlockEnd.passed, secret: await _channel.invokeMethod<String>('open', {'id': id, 'reason': reason, 'sealed': sealed}) ?? '');
    } on PlatformException catch (e) {
      return (end: e.code == 'gone' ? UnlockEnd.gone : UnlockEnd.notPassed, secret: '');
    }
  }

  @override
  Future<void> delete(String id) async {
    try {
      await _channel.invokeMethod<void>('delete', {'id': id});
    } on PlatformException {
      // nothing usable is left either way
    } on MissingPluginException {
      // tests
    }
  }
}
