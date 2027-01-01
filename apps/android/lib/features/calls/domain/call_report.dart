// What happened in the last call, for "Copy report" on a call that failed (src/callreport.ts). Steps and times only: no
// names, numbers, addresses, passes or anything that was said.

/// Call settings when the cloud gives none: enough for two devices on ordinary Wi-Fi
const basicIce = <Object?>[
  {'urls': ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']},
];

class CallReport {
  String _id = '';
  DateTime _at = DateTime(0);
  final _lines = <String>[];

  void start(String id, {required bool out, required bool live}) {
    _id = id;
    _at = DateTime.now();
    _lines
      ..clear()
      ..add('0.0 s ${out ? 'calling' : 'ringing here'}, live line ${live ? 'up' : 'down'}');
  }

  void note(String what) {
    if (_id.isEmpty || _lines.length >= 80) return;
    _lines.add('${(DateTime.now().difference(_at).inMilliseconds / 1000).toStringAsFixed(1)} s $what');
  }

  String text(String version) => [
        'RxPOS call report',
        'App: new Android app $version',
        'Started: ${_id.isEmpty ? 'no call yet' : _at.toUtc().toIso8601String()}',
        'Call: ${_id.length > 8 ? _id.substring(0, 8) : _id}',
        ..._lines,
      ].join('\n');
}
