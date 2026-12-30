import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'core/crash/crash_screen.dart';
import 'core/data/app_dirs.dart';
import 'core/database/vault.dart';
import 'core/database/vault_gate.dart';
import 'core/database/vault_key.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(VaultGate(
    vault: () async => Vault(dir: await databaseDir(), keys: const PhoneKeys()),
    onReady: watchErrors, // private crash reports to the pharmacy's cloud; a broken screen shows the recovery screen
    app: const RxposApp(),
  ));
}
