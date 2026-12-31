// Speed on a real Android system (tool/emulator.sh, in profile mode): the first run fills the phone with a pharmacy of
// 2,000 medicines and 15,000 sales; the next ones open the app from nothing, as a person would, and time it. The app is
// opened by Android's own launcher, with no test tool attached (one pauses it at the start), and says what it measured
// in the phone's log: a line SPEED {…} for each figure, then SPEED-DONE, or SPEED-FAILED and why.
import 'dart:convert';
import 'dart:developer' show Timeline;
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/main.dart' as app;

import '../test/speed/speed_flow.dart';

/// How long ago Android started this app's process
int _age() {
  final stat = File('/proc/self/stat').readAsStringSync();
  final ticks = int.parse(stat.substring(stat.lastIndexOf(')') + 2).split(' ')[19]); // field 22, in hundredths of a second since the phone started
  return Timeline.now ~/ 1000 - ticks * 10; // the same clock, which an app may read (/proc/uptime it may not)
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;
  // ignore: avoid_print
  void tell(String what) => print(what);
  testWidgets('the large pharmacy', (tester) async {
    try {
      Future<void> until(Finder f, String what) async {
        final end = DateTime.now().add(const Duration(seconds: 90));
        while (DateTime.now().isBefore(end)) {
          if (f.evaluate().isNotEmpty) return;
          await tester.pump(const Duration(milliseconds: 4));
        }
        fail('waited too long for $what');
      }

      final run = SpeedRun(tester, until: until, settle: () => tester.pump(const Duration(milliseconds: 900)));
      final started = _age();
      app.main();
      await until(find.byType(MaterialApp), 'the first picture');
      final drawn = _age();
      final madeUp = find.byKey(const Key('made-up')), first = find.byKey(const Key('greeting'));
      await until(find.byWidgetPredicate((w) => w.key == const Key('made-up') || w.key == const Key('greeting')), 'the app');
      if (madeUp.evaluate().isNotEmpty) {
        await tester.tap(madeUp);
        await until(first, 'the made-up pharmacy');
        final store = ProviderScope.containerOf(tester.element(first)).read(recordStoreProvider);
        await addEverything(store);
        await tester.pump(const Duration(seconds: 5));
        return tell('SPEED-DONE filled');
      }
      final opened = _age();
      await run.openPage('/pos', run.search);
      await until(find.byKey(const Key('till-list')), 'the medicines');
      run.times
        ..['test begins'] = started // Android starting the process, and Flutter
        ..['app there'] = drawn
        ..['opened'] = opened
        ..['till after opening'] = _age()
        ..['memory MB'] = ProcessInfo.currentRss ~/ 1048576;
      await run.settle();
      await run.all();
      run.times['memory MB at the end'] = ProcessInfo.currentRss ~/ 1048576;
      run.times.forEach((k, v) => tell('SPEED ${jsonEncode({k: v})}'));
      tell('SPEED-DONE');
    } catch (e) {
      tell('SPEED-FAILED ${'$e'.split('\n').take(3).join(' ')}');
      rethrow;
    }
  }, timeout: const Timeout(Duration(minutes: 12)));
}
