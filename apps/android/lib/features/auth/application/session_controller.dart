import 'package:rxpos/core/web/tab_session_stub.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_riverpod/flutter_riverpod.dart' show Provider, Ref;

import 'package:flutter/services.dart' show rootBundle;

import '../../../core/data/device_settings.dart';
import '../../../core/data/record_store.dart';
import '../../../core/database/app_database.dart';
import '../../../core/entities/people.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/network/dio_client.dart';
import '../../../core/data/pharmacy_providers.dart' show costlessProvider, lastSyncProvider, tableProvider;
import '../../../core/layout/layouts.dart' show layoutsProvider;
import '../../../core/rules/permissions.dart';
import '../data/auth_repository.dart';
import '../data/platform_unlock.dart';
import '../domain/device_unlock.dart';
import '../domain/session.dart';
import '../../calls/data/phone_calls.dart';
import '../../madeup/madeup.dart';
import '../../sales_pos/application/sale_controller.dart' show saleControllerProvider;

part 'session_controller.g.dart';

/// The phone's fingerprint / face check with its Keystore key (overridden in tests)
final unlockDeviceProvider = Provider<UnlockDevice>((_) => const AndroidUnlock());

/// The made-up pharmacy's file (read from disk in tests)
final madeUpAssetProvider = Provider<Future<String> Function()>((_) => () => rootBundle.loadString(madeUpAsset));

@Riverpod(keepAlive: true)
AuthRepository authRepository(Ref ref) => AuthRepository(
    dio: ref.watch(dioProvider), db: ref.watch(appDatabaseProvider), cloudUrl: ref.watch(appConfigProvider).cloudUrl, testList: ref.watch(listOnlyProvider) ? ref.watch(testListProvider) : null, unlock: ref.watch(unlockDeviceProvider));

/// The signed-in session (restored from the device at start-up, so the till opens without internet).
@Riverpod(keepAlive: true)
class SessionController extends _$SessionController {
  @override
  Future<Session?> build() async {
    final s = await ref.read(authRepositoryProvider).restore(appStart: true);
    if (!ref.mounted) return s;
    ref.listen(tableProvider('users'), (_, _) => _follow(), fireImmediately: true);
    ref.listen(lastSyncProvider, (_, _) => _follow());
    ref.read(authTokenProvider.notifier).set(s?.token);
    // E9: this device's recent staff (the apps only): kept when a session is restored or ended, calm moments with no
    // other sign-in writes in flight
    if (s != null && !kIsWeb) await rememberStaff(ref, s).catchError((_) {});
    return s;
  }

  Future<SignInOutcome> signIn({required String email, required String password, String? pharmacy, String? code, bool remember = true, bool allowSwitch = false}) async =>
      _switching(() => ref.read(authRepositoryProvider).signIn(email: email, password: password, pharmacy: pharmacy, code: code, remember: remember, allowSwitch: allowSwitch));

  Future<SignInOutcome> signInWithPin(String login, String pin, {bool remember = true, String? pharmacy}) async =>
      _done(await ref.read(authRepositoryProvider).signInWithPin(login, pin, remember: remember, pharmacy: pharmacy));

  Future<SignInOutcome> signInWithUnlock(String login, {bool remember = true, String? pharmacy}) async =>
      _done(await ref.read(authRepositoryProvider).signInWithUnlock(login, remember: remember, pharmacy: pharmacy));

  /// A sign-in that may change the pharmacy on this phone: nothing of the one before stays in memory.
  Future<SignInOutcome> _switching(Future<SignInOutcome> Function() signIn) async {
    final held = (await ref.read(authRepositoryProvider).link())?['tenant'];
    final out = await signIn();
    if (out is SignedIn && held != null && held != out.session.tenant) {
      ref
        ..invalidate(deviceBranchProvider)
        ..invalidate(deviceValueProvider)
        ..invalidate(layoutsProvider)
        ..invalidate(saleControllerProvider);
    }
    return _done(out);
  }

  /// Someone's role (or name) changed on another device, or their account was switched off: it counts here at once,
  /// without signing in again. Just after a sign-in the cloud's answer is newer than this phone's copy, so that copy
  /// is believed only once this phone has synced since.
  Future<void> _follow() async {
    final s = state.value, users = ref.read(tableProvider('users')).value;
    final me = users?.where((u) => u['id'] == s?.userId).firstOrNull;
    if (s == null || me == null) return;
    if (!s.madeUp) {
      final synced = DateTime.tryParse(ref.read(lastSyncProvider).value ?? ''), at = DateTime.tryParse(s.signedInAt);
      if (synced == null || (at != null && !synced.isAfter(at))) return;
    }
    if (me['disabled'] == true) return signOut();
    final role = roleKey(me), name = '${me['name'] ?? ''}';
    if (role.isEmpty || (role == s.role && (name.isEmpty || name == s.userName))) return;
    final now = s.copyWith(role: role, userName: name.isEmpty ? null : name);
    state = AsyncData(now);
    await ref.read(authRepositoryProvider).keepPerson(now);
  }

  /// "Try with made-up data": the fictional pharmacy inside the app.
  Future<SignInOutcome> openMadeUpPharmacy() async => _done(SignedIn(await openMadeUp(ref.read(appDatabaseProvider), await ref.read(madeUpAssetProvider)())));

  Future<SignInOutcome> _done(SignInOutcome out) async {
    if (out is SignedIn) {
      if (out.session.tenant != madeUpTenant) {
        await ref.read(deviceValueProvider('ask-branch').notifier).set('1'); // working_branch.dart
        await _note(out.session).catchError((_) {});
      }
      markTabSignedIn(); // a browser keeps this sign-in for the tab
      ref.read(authTokenProvider.notifier).set(out.session.token);
      state = AsyncData(out.session);
    }
    return out;
  }

  /// Each sign-in is in the pharmacy's audit log (src/store.tsx setUser); opening the app again is not one.
  Future<void> _note(Session s) async {
    final branch = await ref.read(deviceBranchProvider.future);
    await ref.read(recordStoreProvider).update((d) => d.audit(s.userName, 'Signed in', 'Android app', branch));
  }

  Future<void> signOut() async {
    final was = state.value;
    // calls and messages for this person no longer wake this phone; offline, the phone itself stays silent
    if (was != null && was.token.startsWith('u.')) {
      final address = await ref.read(phoneCallsProvider).pushOff();
      if (address != null) {
        try {
          await ref.read(cloudApiProvider).post('/api/rtc/push', {'token': address, 'off': true}, timeout: const Duration(seconds: 4));
        } catch (_) {}
      }
    }
    await ref.read(authRepositoryProvider).signOut();
    ref.read(authTokenProvider.notifier).set(null);
    state = const AsyncData(null);
    if (was != null && !kIsWeb) unawaited(rememberStaff(ref, was).catchError((_) {}));
  }
}

/// What the signed-in person may do: their role's permissions, from the pharmacy's roles (src/access.js).
@riverpod
Stream<Set<String>> permissions(Ref ref) async* {
  // everything asked for before the first wait: by then this may have been closed or rebuilt (test/rules/ref_after_wait_test.dart)
  final who = ref.watch(sessionControllerProvider.future), costs = ref.watch(costlessProvider.future), store = ref.watch(recordStoreProvider);
  final session = await who;
  if (session == null) {
    yield const {};
    return;
  }
  final costless = await costs;
  yield* store.watch('roles').map((rows) => {...permissionsOf(rows.map(Role.fromRecord), session.role), if (costless) costlessDevice});
}

/// E9 (1.13; src/components/PinPad.jsx): who signed in on this device lately, newest first, at most 6, names and ids
/// only (never a password or PIN). Kept per pharmacy, on this device only.
String recentStaffKey(String tenant) => 'recent-staff:$tenant';
List<Map<String, Object?>> recentStaffOf(String? raw) {
  try {
    return [for (final x in (jsonDecode(raw ?? '[]') as List)) (x as Map).cast<String, Object?>()].take(6).toList();
  } catch (_) {
    return const [];
  }
}

Future<void> rememberStaff(Ref ref, Session s) async {
  final db = ref.read(appDatabaseProvider), auth = ref.read(authRepositoryProvider);
  final k = 'device:${recentStaffKey(s.tenant)}';
  final old = (await (db.select(db.kv)..where((x) => x.k.equals(k))).getSingleOrNull())?.v;
  final login = s.email.isNotEmpty ? s.email : await auth.loginOf(s.tenant, s.userId);
  final list = recentStaffOf(old).where((x) => x['id'] != s.userId);
  await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: k, v: jsonEncode([{'id': s.userId, 'name': s.userName, 'login': login}, ...list].take(6).toList())));
  if (ref.mounted) ref.invalidate(deviceValueProvider(recentStaffKey(s.tenant)));
}
