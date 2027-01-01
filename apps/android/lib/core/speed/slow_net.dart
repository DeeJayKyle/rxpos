// Slow-connection mode (src/slownet.ts; This device → Speed): Automatic, On or Off. On a slow line medicine photos show
// their first letter instead of downloading, so the till and sync get the line. Sales, stock and sync are not changed.
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/device_settings.dart';

const slowNetKey = 'slowNet';
const slowNetChoices = [('auto', 'Automatic (on 2G or data saving)'), ('on', 'On'), ('off', 'Off')];

/// The phone's connection as Android describes it (NetLink.kt); [down] is Android's own estimate, in kbps
class NetFacts {
  const NetFacts({this.type = '', this.down, this.saveData = false});
  final String type;
  final int? down;
  final bool saveData;

  factory NetFacts.of(Map<Object?, Object?> m) => NetFacts(type: '${m['type'] ?? ''}', down: (m['down'] as num?)?.toInt(), saveData: m['saveData'] == true);

  /// data saving is on, or a mobile line as slow as 2G
  bool get slow => saveData || (type == 'mobile' && down != null && down! > 0 && down! <= 250);

  String get text => [
        switch (type) { 'wifi' => 'Wi-Fi', 'mobile' => 'Mobile data', 'cable' => 'Cable', 'none' => 'none', _ => 'unknown' },
        if (down != null && down! > 0) 'about ${down! >= 1000 ? '${(down! / 1000).toStringAsFixed(down! >= 10000 ? 0 : 1)} Mbps' : '$down kbps'}',
        if (saveData) 'data saving on',
      ].join(' · ');
}

/// The connection now and as it changes; null where the phone doesn't say
final netFactsProvider = StreamProvider<NetFacts?>((ref) async* {
  yield null;
  try {
    yield* const EventChannel('rxpos/net').receiveBroadcastStream().map((e) => e is Map ? NetFacts.of(e) : null);
  } on MissingPluginException {/* not on a phone */}
});

/// Android says there is no network at all (flight mode, no signal). False while it doesn't say.
final noNetProvider = Provider<bool>((ref) => ref.watch(netFactsProvider).value?.type == 'none');

final slowNetProvider = Provider<bool>((ref) => switch (ref.watch(deviceValueProvider(slowNetKey)).value) {
      'on' => true,
      'off' => false,
      _ => ref.watch(netFactsProvider).value?.slow ?? false,
    });
