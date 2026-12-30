import 'package:flutter_riverpod/flutter_riverpod.dart' show ProviderContainer;
import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'core/crash/crash_screen.dart';
import 'core/data/app_dirs.dart';
import 'core/database/vault.dart';
import 'core/database/vault_gate.dart';
import 'core/database/vault_key.dart';
import 'core/sync/background_send.dart';
import 'features/sync_status/application/sync_controller.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  // before the data is opened: work with the app closed asks here, and leaves the data alone while the app is open
  ProviderContainer? app;
  answerBackground(() => app?.read(syncControllerProvider.notifier).pull());
  runApp(VaultGate(
    vault: () async => Vault(dir: await databaseDir(), keys: const PhoneKeys()),
    onReady: (c) {
      app = c;
      watchErrors(c);
    }, // private crash reports to the pharmacy's cloud; a broken screen shows the recovery screen
    app: const RxposApp(),
  ));
}
