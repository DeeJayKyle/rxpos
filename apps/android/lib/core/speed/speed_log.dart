// How quickly this phone opened the app and its pages since it was started (src/speedlog.ts), shown on This device →
// Speed so an owner can compare phones. Kept in memory only; nothing is sent anywhere.
import 'package:flutter/widgets.dart';

class SpeedLog {
  final _clock = Stopwatch()..start();
  ({String to, int at})? _opening;
  String _last = '';
  int? start;
  List<({String to, int ms})> pages = const [];

  /// the app's first screen is ready
  void started() => start ??= _clock.elapsedMilliseconds;

  /// a page is being opened (the address changed)
  void opening(String to) {
    if (to == _last || _opening?.to == to) return;
    _opening = (to: to, at: _clock.elapsedMilliseconds);
  }

  /// the page is on the screen: two frames after its content is in place
  void shown(String to) {
    _last = to;
    final o = _opening;
    if (o == null || o.to != to) return;
    _opening = null;
    WidgetsBinding.instance.addPostFrameCallback((_) => WidgetsBinding.instance.addPostFrameCallback((_) => add(to, _clock.elapsedMilliseconds - o.at)));
  }

  void add(String to, int ms) {
    final all = [...pages, (to: to, ms: ms)];
    pages = all.length > 40 ? all.sublist(all.length - 40) : all;
  }

  int? get median {
    if (pages.isEmpty) return null;
    final ms = [for (final p in pages) p.ms]..sort();
    return ms[ms.length ~/ 2];
  }

  ({String to, int ms})? get slowest => pages.isEmpty ? null : pages.reduce((a, b) => b.ms > a.ms ? b : a);
}

final speedLog = SpeedLog();

String speedText(int? ms) => ms == null ? '—' : ms < 1000 ? '$ms ms' : '${(ms / 1000).toStringAsFixed(1)} s';
String speedVerdict(int? ms) => ms == null ? '' : ms < 300 ? 'quick' : ms < 1000 ? 'fine' : 'slow: try Slow connection, or close other apps';
