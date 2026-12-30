import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Is the live connection working now? (kept apart, so sync can ask without knowing the connection itself)
class LiveUp extends Notifier<bool> {
  @override
  bool build() => false;
  void set(bool up) => state = up;
}

final liveUpProvider = NotifierProvider<LiveUp, bool>(LiveUp.new);
