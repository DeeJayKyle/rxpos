// The customer's second screen, through Android's Presentation (SecondScreen.kt): is there one, and what it shows. The
// client sees the sale as it is built; the screen takes no touches.
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../presentation/test_mark.dart';

final secondScreenProvider = NotifierProvider<SecondScreen, bool>(SecondScreen.new);

/// This device setting: the client's screen shows the sale (off until someone at the till turns it on).
const customerScreenKey = 'customerScreen';

/// True while a second screen is connected.
class SecondScreen extends Notifier<bool> {
  static const _channel = MethodChannel('rxpos/second_screen');

  @override
  bool build() {
    _channel.setMethodCallHandler((c) async {
      if (c.method == 'changed') state = c.arguments == true;
    });
    ref.onDispose(() => _channel.setMethodCallHandler(null));
    _ask();
    return false;
  }

  Future<void> _ask() async {
    try {
      final there = await _channel.invokeMethod<bool>('there') == true;
      if (ref.mounted) state = there;
    } on MissingPluginException {
      // a test, or a device without this part
    } on PlatformException {
      // no second screen
    }
  }

  void show(Map<String, Object?> sale) => _channel.invokeMethod<void>('show', {...sale, 'test': '$testMark: not a real sale'}).ignore();
  void hide() => _channel.invokeMethod<void>('hide').ignore();
}
