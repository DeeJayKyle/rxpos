// Runs integration_test/speed_test.dart on the device and keeps what it measured (build/emulator/<RXPOS_SPEED_OUT>).
import 'dart:convert';
import 'dart:io';

import 'package:integration_test/integration_test_driver.dart';

Future<void> main() => integrationDriver(
      timeout: const Duration(minutes: 15),
      writeResponseOnFailure: true,
      responseDataCallback: (data) async {
        final out = File('build/emulator/${Platform.environment['RXPOS_SPEED_OUT'] ?? 'speed.json'}')..parent.createSync(recursive: true);
        out.writeAsStringSync(const JsonEncoder.withIndent(' ').convert(data ?? const {}));
      },
    );
