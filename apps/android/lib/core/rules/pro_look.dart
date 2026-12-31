// A person's own colour and the colour of a medicine's form (src/prolook.ts)
const _forms = [
  (r'tab|caplet', 0xFF2563EB), (r'caps', 0xFF7C3AED), (r'syr|susp|solution|liquid|mixture|drops?', 0xFFEA580C), (r'inj|vial|amp|infus', 0xFFDC2626),
  (r'cream|oint|gel|lotion', 0xFFDB2777), (r'inhal|spray|nebul', 0xFF0891B2), (r'sachet|powder|granul', 0xFFCA8A04), (r'pess|supp', 0xFF65A30D),
];
final _tests = [for (final (r, c) in _forms) (RegExp(r, caseSensitive: false), c)];

/// The small dot beside a medicine: tablets blue, syrups orange…; null for a form with no colour
int? formColour(String form) => _tests.where((x) => x.$1.hasMatch(form)).firstOrNull?.$2;

/// A hue from a person's name, the same everywhere
int staffHue(String name) {
  var h = 0;
  for (final ch in (name.isEmpty ? '?' : name).runes) {
    // as today: a letter outside the basic plane counts by its first half
    final code = ch > 0xFFFF ? 0xD800 + ((ch - 0x10000) >> 10) : ch;
    h = (h * 31 + code) % 360;
  }
  return h;
}
