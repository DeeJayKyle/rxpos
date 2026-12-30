// On a real Android system (an emulator on GitHub): the installed app opens the made-up pharmacy and makes a sale.
//   flutter test integration_test/build_test.dart -d <device>
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:rxpos/main.dart' as app;

import '../test/madeup/build_flow.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('open the made-up pharmacy and make a sale', (tester) async {
    app.main();
    await madeUpSale(tester, real: <T>(work) => work(), until: (f, what) async {
      final end = DateTime.now().add(const Duration(seconds: 90));
      while (DateTime.now().isBefore(end)) {
        await tester.pump(const Duration(milliseconds: 100));
        if (f.evaluate().isNotEmpty) {
          await tester.pump(const Duration(milliseconds: 600));
          return;
        }
      }
      fail('waited too long for $what');
    });
  });
}
