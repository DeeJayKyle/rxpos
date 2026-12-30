// The short code on a printed slip (src/drafts.ts slipCode): made from the held sale's or token's own id, so nothing new
// is stored. Whoever is at the counter types or scans it to open the sale.
const _alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O or 1/I to misread

/// "S-" and 6 letters or digits from the id
String slipCode(Object? id) {
  var h = 2166136261;
  for (final r in '$id'.runes) {
    h = ((h ^ String.fromCharCode(r).codeUnitAt(0)) * 16777619) & 0xFFFFFFFF;
  }
  final out = StringBuffer('S-');
  for (var i = 0; i < 6; i++) {
    out.write(_alphabet[h % 32]);
    final next = h ~/ 32;
    h = next != 0 ? next : ((h + i + 7) * 2654435761) & 0xFFFFFFFF;
  }
  return '$out';
}

/// What was typed or scanned as a slip code, or '' when it isn't one
String asSlipCode(Object? q) {
  final m = RegExp(r'^S-?([2-9A-HJ-NP-Z]{6})$').firstMatch('${q ?? ''}'.trim().toUpperCase().replaceAll(RegExp(r'\s+'), ''));
  return m == null ? '' : 'S-${m[1]}';
}
