// Sending with the app closed. Android runs this at most every 15 minutes, when there is a connection and it sees fit
// (WorkManager's limit). It sends what is waiting and nothing else: with nothing waiting it makes no request at all.
// - An app that is open sends by itself: it is asked first, and does the work.
// - This never creates or upgrades the phone's data (that is the open app's work), never finishes a first download, and
//   never tries a sign-in that has ended: that waits for the person.
import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;
import 'dart:isolate';
import 'dart:ui' show IsolateNameServer;

import 'package:clock/clock.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:workmanager/workmanager.dart';

import '../../features/madeup/madeup.dart' show madeUpTenant;
import '../../features/sync_status/application/sync_controller.dart' show thisApp;
import '../data/app_dirs.dart';
import '../database/app_database.dart';
import '../database/vault.dart';
import '../database/vault_key.dart';
import '../network/api_failure.dart';
import '../network/dio_client.dart';
import '../network/pass.dart';
import 'sync_config.dart';
import 'sync_engine.dart';

const backgroundWork = 'rxpos-send', _appPort = 'rxpos-app-open';

/// Requests in one go: enough for thousands of changes; the next time carries on.
const backgroundRequests = 40;

@pragma('vm:entry-point')
void backgroundMain() => Workmanager().executeTask((_, _) async {
      try {
        if (!await askOpenApp()) await sendFromFile(Vault(dir: await databaseDir(), keys: const PhoneKeys()));
      } catch (_) {/* nothing is lost: the changes wait on the phone, and Android calls again */}
      return true;
    });

/// Asks Android to call every 15 minutes while someone is signed in to a real pharmacy; [off] takes it back.
class BackgroundSending {
  const BackgroundSending();
  static bool get _here => Platform.isAndroid;

  Future<void> on() async {
    if (!_here) return;
    await Workmanager().initialize(backgroundMain);
    await Workmanager().registerPeriodicTask(backgroundWork, backgroundWork,
        frequency: const Duration(minutes: 15), initialDelay: const Duration(minutes: 15), existingWorkPolicy: ExistingPeriodicWorkPolicy.keep, constraints: Constraints(networkType: NetworkType.connected));
  }

  Future<void> off() async {
    if (_here) await Workmanager().cancelByUniqueName(backgroundWork);
  }
}

final backgroundSendingProvider = Provider<BackgroundSending>((_) => const BackgroundSending());

/// The open app answers here, so the two never work on the same data at once. [onAsked]: send what is waiting.
ReceivePort answerBackground(void Function() onAsked) {
  final port = ReceivePort();
  IsolateNameServer.removePortNameMapping(_appPort); // one left by an app that Android closed
  IsolateNameServer.registerPortWithName(port.sendPort, _appPort);
  port.listen((m) {
    if (m is! SendPort) return;
    m.send(true);
    onAsked();
  });
  return port;
}

/// Is the app open? Then it was just asked to send.
Future<bool> askOpenApp({Duration wait = const Duration(seconds: 3)}) async {
  final app = IsolateNameServer.lookupPortByName(_appPort);
  if (app == null) return false;
  final answer = ReceivePort();
  try {
    app.send(answer.sendPort);
    return await answer.first.timeout(wait, onTimeout: () => false) == true;
  } finally {
    answer.close();
  }
}

/// Opens the phone's data as it is (or leaves it alone) and sends what is waiting.
Future<int> sendFromFile(Vault vault, {ProviderContainer Function(AppDatabase db)? container}) async {
  final file = await vault.openExisting(schema: AppDatabase.schema);
  if (file == null) return 0;
  final db = AppDatabase(file);
  final c = container?.call(db) ?? ProviderContainer(overrides: [appDatabaseProvider.overrideWithValue(db)]);
  try {
    return await sendWaiting(c);
  } finally {
    c.dispose();
    await db.close();
  }
}

/// How many changes were sent.
Future<int> sendWaiting(ProviderContainer c) async {
  final db = c.read(appDatabaseProvider);
  if ((await db.customSelect('SELECT 1 FROM outbox LIMIT 1').get()).isEmpty) return 0;
  final kept = await (db.select(db.kv)..where((x) => x.k.equals('session'))).getSingleOrNull();
  if (kept == null) return 0; // signed out: they go after the next sign-in
  final session = (jsonDecode(kept.v) as Map).cast<String, Object?>();
  if (session['tenant'] == madeUpTenant) return 0;
  final cfg = await SyncConfig.load(db);
  if (cfg.lastSync == null || cfg.fullInProgress) return 0;
  final key = '${session['token'] ?? ''}', ends = passExpiry(key);
  if ('${session['refresh'] ?? ''}'.isEmpty && ends > 0 && ends < clock.now().millisecondsSinceEpoch) return 0;
  c.read(authTokenProvider.notifier).set(key);
  try {
    final r = await SyncEngine(dio: c.read(dioProvider), db: db, cloudUrl: c.read(appConfigProvider).cloudUrl, maxRequests: backgroundRequests, client: thisApp).run();
    return r.sent;
  } on ApiFailure {
    return 0; // no connection, refused, or a cloud problem: shown when the app opens
  } finally {
    await c.read(requestCounterProvider).flush();
  }
}
