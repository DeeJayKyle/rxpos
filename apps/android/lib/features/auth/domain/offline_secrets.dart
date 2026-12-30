// Device-bound offline sign-in (src/offline.js, RxPOS security 0.2). Password hashes are not synced to devices; each
// device keeps, only for the people who sign in on it, a slow salted verifier of their password with this device's
// own random salt, and optionally a quick PIN (4–8 digits, five tries, then the password is needed). Nothing here is
// synced or sent to the cloud. A device signs someone in offline only within 30 days of their last sign-in on it
// with the internet.
import 'dart:convert';
import 'package:flutter/foundation.dart' show compute;
import 'dart:math';

import '../../../core/rules/passwords.dart';
import 'device_unlock.dart';

const offlineDays = 30;
const offlineExpired = 'It has been more than $offlineDays days since you last signed in on this device with the internet. Connect once to sign in again.';
const pinMaxTries = 5;

/// Hashing costs (lowered in tests). The cost used is stored with each verifier, so changing these never locks anyone out.
int passwordIterations = 100000, pinIterations = 310000;

/// The unlock key is 32 random bytes, so its hash needs no slowing down beyond this.
int unlockIterations = 1000;

class OfflineError implements Exception {
  const OfflineError(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Where the verifiers live (this device's key–value table; a JSON map of "tenant:userId" → entry).
abstract class SecretsStore {
  Future<String?> read();
  Future<void> write(String json);
}

class OfflineSecrets {
  OfflineSecrets(this.store, {DateTime Function()? now, Random? random}) : _now = now ?? DateTime.now, _random = random ?? Random.secure();
  final SecretsStore store;
  final DateTime Function() _now;
  final Random _random;

  static String _slot(String tenant, String userId) => '$tenant:$userId';

  Future<Map<String, Object?>> _all() async {
    try {
      final v = await store.read();
      return v == null ? {} : (jsonDecode(v) as Map).cast<String, Object?>();
    } catch (_) {
      return {};
    }
  }

  Future<void> _save(Map<String, Object?> all) => store.write(jsonEncode(all));

  String _salt() => base64.encode(List<int>.generate(16, (_) => _random.nextInt(256)));

  static Future<String> _hash(String secret, String salt, int iter) => compute(_pbkdf2, (secret, salt, iter));

  bool _within(Map e) {
    final at = e['at'];
    return at is! num || _now().millisecondsSinceEpoch - at < offlineDays * 86400000;
  }

  /// Remember a person's password on this device so they can sign in offline later (after a password sign-in in the
  /// cloud). A password changed here ([online] false) does not start the 30 days again.
  Future<void> remember(String tenant, String userId, String password, {bool online = true}) async {
    if (userId.isEmpty || password.isEmpty) return;
    final salt = _salt();
    final hash = await _hash(password, salt, passwordIterations);
    final all = await _all();
    final e = ((all[_slot(tenant, userId)] as Map?) ?? {}).cast<String, Object?>();
    all[_slot(tenant, userId)] = {...e, 'pw': {'salt': salt, 'iter': passwordIterations, 'hash': hash}, if (online || e['at'] == null) 'at': _now().millisecondsSinceEpoch};
    await _save(all);
  }

  Future<bool> hasOffline(String tenant, String userId) async {
    final e = (await _all())[_slot(tenant, userId)];
    return e is Map && (e['pw'] != null || e['legacy'] != null);
  }

  /// Check a password offline; throws [OfflineError] when the 30 days are up. An older synced hash the device still
  /// holds ([legacyUser]: the user record with hash / salt / algo) is accepted once and replaced by a verifier.
  Future<bool> verify(String tenant, String userId, String password, {Map<String, Object?>? legacyUser}) async {
    final all = await _all();
    final e = (all[_slot(tenant, userId)] as Map?)?.cast<String, Object?>();
    if (e == null) {
      if (legacyUser != null && verifyPassword(legacyUser, password)) {
        await remember(tenant, userId, password);
        return true;
      }
      return false;
    }
    if (!_within(e)) throw const OfflineError(offlineExpired);
    final pw = e['pw'] as Map?;
    if (pw != null && await _hash(password, '${pw['salt']}', (pw['iter'] as num).toInt()) == pw['hash']) return true;
    return false;
  }

  /// Forget everything this device keeps for a person (password verifier, PIN, device unlock).
  Future<void> forget(String tenant, String userId, {UnlockDevice? device}) async {
    final all = await _all();
    all.remove(_slot(tenant, userId));
    await _save(all);
    await device?.delete(vaultKey(tenant, userId));
  }

  /// Forget the people of [tenant] who are no longer active here (disabled or removed, learnt at the last sync).
  /// Returns how many were forgotten.
  Future<int> prune(String tenant, Set<String> active, {UnlockDevice? device}) async {
    final all = await _all();
    final gone = [for (final k in all.keys) if (k.startsWith('$tenant:') && !active.contains(k.substring(tenant.length + 1))) k];
    if (gone.isEmpty) return 0;
    for (final k in gone) {
      all.remove(k);
      await device?.delete(vaultKey(tenant, k.substring(tenant.length + 1)));
    }
    await _save(all);
    return gone.length;
  }

  // ---------- device unlock (fingerprint / face) ----------

  /// The name of a person's Keystore key on this phone.
  static String vaultKey(String tenant, String userId) => 'rxpos.unlock.$tenant.$userId';

  Future<bool> hasUnlock(String tenant, String userId) async => ((await _all())[_slot(tenant, userId)] as Map?)?['unlock'] != null;

  /// The person of [tenant] who has device unlock on this device ('' when no one).
  Future<String> unlockHolder(String tenant) async {
    for (final e in (await _all()).entries) {
      if (e.key.startsWith('$tenant:') && e.value is Map && (e.value as Map)['unlock'] != null) return e.key.substring(tenant.length + 1);
    }
    return '';
  }

  /// May this person turn device unlock on here? Throws [OfflineError] when not. Only one person per device and
  /// pharmacy (the system check cannot tell staff apart).
  Future<void> mayUnlock(String tenant, String userId) async {
    if (userId.isEmpty || ((await _all())[_slot(tenant, userId)] as Map?)?['pw'] == null) throw const OfflineError('Sign in with your password on this device first.');
    final holder = await unlockHolder(tenant);
    if (holder.isNotEmpty && holder != userId) {
      throw const OfflineError('Someone else already unlocks RxPOS with this device. A fingerprint cannot tell staff apart, so only one person per device can use it. Use a quick PIN instead.');
    }
  }

  /// Turn device unlock on for a person: the phone's check seals a new random key; its hash is kept beside it.
  /// False when the check was not passed.
  Future<bool> enableUnlock(String tenant, String userId, String reason, UnlockDevice device) async {
    await mayUnlock(tenant, userId);
    final key = base64.encode(List<int>.generate(32, (_) => _random.nextInt(256)));
    final sealed = await device.seal(vaultKey(tenant, userId), reason, key);
    if (sealed == null) {
      await clearUnlock(tenant, userId, device); // an older key was replaced by the attempt
      return false;
    }
    final salt = _salt();
    final hash = await _hash(key, salt, unlockIterations);
    final all = await _all();
    final e = ((all[_slot(tenant, userId)] as Map?) ?? {}).cast<String, Object?>();
    all[_slot(tenant, userId)] = {...e, 'unlock': {'salt': salt, 'iter': unlockIterations, 'hash': hash, 'sealed': sealed}};
    await _save(all);
    return true;
  }

  Future<void> clearUnlock(String tenant, String userId, UnlockDevice device) async {
    await device.delete(vaultKey(tenant, userId));
    final all = await _all();
    final e = (all[_slot(tenant, userId)] as Map?)?.cast<String, Object?>();
    if (e == null || e['unlock'] == null) return;
    e.remove('unlock');
    all[_slot(tenant, userId)] = e;
    await _save(all);
  }

  /// The phone's check, then its key: [UnlockEnd.passed] only when both are right. A key that is gone (a fingerprint or
  /// face was added, the phone was restored) removes device unlock: the password is needed.
  Future<UnlockEnd> verifyUnlock(String tenant, String userId, String reason, UnlockDevice device) async {
    final e = ((await _all())[_slot(tenant, userId)] as Map?)?.cast<String, Object?>();
    final u = (e?['unlock'] as Map?)?.cast<String, Object?>();
    if (e == null || u == null) return UnlockEnd.gone;
    if (!_within(e)) throw const OfflineError(offlineExpired);
    final r = await device.open(vaultKey(tenant, userId), reason, '${u['sealed']}');
    if (r.end == UnlockEnd.notPassed) return r.end;
    if (r.end == UnlockEnd.passed && await _hash(r.secret, '${u['salt']}', (u['iter'] as num).toInt()) == u['hash']) return r.end;
    await clearUnlock(tenant, userId, device);
    return UnlockEnd.gone;
  }

  Future<bool> hasPin(String tenant, String userId) async => ((await _all())[_slot(tenant, userId)] as Map?)?['pin'] != null;

  Future<void> setPin(String tenant, String userId, String pin) async {
    if (userId.isEmpty || !RegExp(r'^\d{4,8}$').hasMatch(pin)) throw const OfflineError('A PIN is 4 to 8 digits.');
    final salt = _salt();
    final hash = await _hash(pin, salt, pinIterations);
    final all = await _all();
    final e = ((all[_slot(tenant, userId)] as Map?) ?? {}).cast<String, Object?>();
    all[_slot(tenant, userId)] = {...e, 'pin': {'salt': salt, 'iter': pinIterations, 'hash': hash, 'tries': 0}};
    await _save(all);
  }

  Future<void> clearPin(String tenant, String userId) async {
    final all = await _all();
    final e = (all[_slot(tenant, userId)] as Map?)?.cast<String, Object?>();
    if (e == null || e['pin'] == null) return;
    e.remove('pin');
    all[_slot(tenant, userId)] = e;
    await _save(all);
  }

  /// Check a PIN offline: (ok, tries left). After [pinMaxTries] wrong PINs the PIN is forgotten.
  Future<({bool ok, int left})> verifyPin(String tenant, String userId, String pin) async {
    final all = await _all();
    final e = (all[_slot(tenant, userId)] as Map?)?.cast<String, Object?>();
    final p = (e?['pin'] as Map?)?.cast<String, Object?>();
    if (e == null || p == null) return (ok: false, left: 0);
    if (!_within(e)) throw const OfflineError(offlineExpired);
    final ok = await _hash(pin, '${p['salt']}', (p['iter'] as num).toInt()) == p['hash'];
    if (ok) {
      e['pin'] = {...p, 'tries': 0};
    } else {
      final tries = ((p['tries'] as num?) ?? 0).toInt() + 1;
      if (pinMaxTries - tries <= 0) {
        e.remove('pin');
      } else {
        e['pin'] = {...p, 'tries': tries};
      }
      all[_slot(tenant, userId)] = e;
      await _save(all);
      return (ok: false, left: max(0, pinMaxTries - tries));
    }
    all[_slot(tenant, userId)] = e;
    await _save(all);
    return (ok: true, left: pinMaxTries);
  }
}

/// (top level, for compute: in the background on Windows and Android, in the page on the web)
String _pbkdf2((String, String, int) a) => pbkdf2Hex(a.$1, a.$2, iterations: a.$3);
