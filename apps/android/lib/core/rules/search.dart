// Medicine search, ported from src/search.js: every word typed must appear in the medicine's brand, generic name,
// form, category, strength or barcode, ignoring case, accents, punctuation and common spelling variants
// (amoxycillin / amoxicillin, sulphate / sulfate, paediatric / pediatric, "500 mg" / "500mg").
import '../entities/product.dart';
import 'letters.dart';

bool _letter(int c) => c >= 97 && c <= 122;
bool _digit(int c) => c >= 48 && c <= 57;
bool _word(int c) => _letter(c) || _digit(c);
const _units = ['mg', 'mcg', 'g', 'ml', 'iu'];

/// Lower-case, accents and punctuation gone, strengths joined, spelling variants folded. Written letter by letter, not
/// with regular expressions: a till folds ~12,000 medicines for its first search (test/rules/search_test.dart compares
/// it with the expressions of src/search.js).
String fold(String? s) {
  var t = (s ?? '').toLowerCase();
  for (var i = 0; i < t.length; i++) {
    if (t.codeUnitAt(i) > 127) {
      t = plainLetters(t);
      break;
    }
  }
  // letters, digits, % and . stay; anything else is one space
  final a = <int>[];
  var gap = false;
  for (var i = 0; i < t.length; i++) {
    final c = t.codeUnitAt(i);
    if (_word(c) || c == 37 || c == 46) {
      if (gap) a.add(32);
      gap = false;
      a.add(c);
    } else {
      gap = true;
    }
  }
  if (gap) a.add(32);
  // "500 mg" is "500mg"
  bool unitAt(int i) {
    if (i < a.length && a[i] == 37) return i + 1 < a.length && _word(a[i + 1]);
    for (final u in _units) {
      final end = i + u.length;
      if (end > a.length || (end < a.length && _word(a[end]))) continue;
      var same = true;
      for (var k = 0; same && k < u.length; k++) {
        same = a[i + k] == u.codeUnitAt(k);
      }
      if (same) return true;
    }
    return false;
  }

  final b = <int>[];
  for (var i = 0; i < a.length; i++) {
    if (a[i] == 32 && i > 0 && _digit(a[i - 1]) && unitAt(i + 1)) continue;
    b.add(a[i]);
  }
  // ph → f, ae and oe → e, y → i, ck → k, and a letter written twice is written once: each step on what the last one left
  List<int> pairs(List<int> x, bool Function(int p, int q) hit, int Function(int q) to) {
    final out = <int>[];
    for (var i = 0; i < x.length; i++) {
      if (i + 1 < x.length && hit(x[i], x[i + 1])) {
        out.add(to(x[++i]));
      } else {
        out.add(x[i]);
      }
    }
    return out;
  }

  var c = pairs(b, (p, q) => p == 112 && q == 104, (_) => 102);
  c = pairs(c, (p, q) => (p == 97 || p == 111) && q == 101, (_) => 101);
  for (var i = 0; i < c.length; i++) {
    if (c[i] == 121) c[i] = 105;
  }
  c = pairs(c, (p, q) => p == 99 && q == 107, (_) => 107);
  final out = StringBuffer();
  var last = -1;
  for (final x in c) {
    if (x == last && _letter(x)) continue;
    out.writeCharCode(last = x);
  }
  return out.toString().trim();
}

/// Each medicine's search words, kept with it: worked out once, then reused for every key typed.
final _keys = Expando<String>('search words'), _names = Expando<String>('folded name');

/// One searchable string per medicine (built once, reused for every keystroke).
String keptSearchKey(Product p) => _keys[p] ??= searchKey(p);

String searchKey(Product p) {
  final ingredients = p.raw['ingredients'];
  // aliases: the names (and barcodes) of medicines merged into this one, so they are still found
  return fold([p.name, p.generic, if (ingredients is String) ingredients, p.strength, p.form, p.category, p.barcode, for (final a in (p.raw['aliases'] as List?) ?? const []) '$a']
      .where((x) => x.isNotEmpty)
      .join(' '));
}

/// Medicines matching [query], best first: name starts with it, then a word starts with it, then anywhere; in stock
/// first within each. [stockOf] gives the stock at this branch.
List<Product> searchProducts(List<Product> list, String query, {required double Function(Product) stockOf, String Function(Product)? keyOf}) {
  final q = fold(query);
  if (q.isEmpty) return list;
  final words = q.split(' ');
  final key = keyOf ?? keptSearchKey;
  final out = <(int, int, Product)>[];
  var i = 0;
  for (final p in list) {
    final k = key(p);
    if (!words.every(k.contains)) continue;
    final rank = (_names[p] ??= fold(p.name)).startsWith(q) ? 0 : ' $k'.contains(' ${words.first}') ? 1 : 2;
    out.add((rank, i++, p));
  }
  out.sort((a, b) {
    final r = a.$1.compareTo(b.$1);
    if (r != 0) return r;
    final s = (stockOf(b.$3) > 0 ? 1 : 0) - (stockOf(a.$3) > 0 ? 1 : 0);
    return s != 0 ? s : a.$2.compareTo(b.$2);
  });
  return [for (final x in out) x.$3];
}
