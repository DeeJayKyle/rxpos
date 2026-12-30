// The daily mini stock count (src/minicount.ts): about ten medicines a day, fast sellers and costly stock first; a
// medicine counted lately waits its turn. Nothing changes in stock until someone allowed to posts the count.
import 'js.dart';

const _restDays = 30;

/// How many a day (Settings → Stock controls); 0 switches it off
int miniSize(Rec s) {
  final v = s['miniCount'];
  return v == null || v == '' || !jsNumber(v).isFinite ? 10 : jsRound(jsNumber(v)).clamp(0, 50).toInt();
}

/// One a day per branch: the same id on every device, so two tills starting it work on the same list
String miniId(String branch, String day) => 'mini-$branch-$day';

/// Medicine → when it was last counted at this branch
Map<String, String> lastCounted(Iterable<Rec> items, String branch) {
  final m = <String, String>{};
  for (final i in items) {
    final at = '${i['at'] ?? ''}', id = '${i['productId']}', b = '${i['branchId'] ?? ''}';
    if ((b.isEmpty ? 'main' : b) == branch && at.compareTo(m[id] ?? '') > 0) m[id] = at;
  }
  return m;
}

typedef MiniMedicine = ({String id, String name, double stock, double sold, double value});

/// Today's medicines, by id (kits left out by the caller). Half the weight is how fast it sells, half what is tied up in it.
List<String> pickMini(Iterable<MiniMedicine> medicines, {required Map<String, String> counted, required String today, int size = 10}) {
  final list = [for (final p in medicines) if (p.stock > 0) p];
  int by(num a, num b, int i, int j) => a == b ? i - j : (b - a).sign.toInt();
  Map<String, double> rank(double Function(MiniMedicine p) of) {
    final s = [for (final (i, p) in list.indexed) (i, p)]..sort((a, b) => by(of(a.$2), of(b.$2), a.$1, b.$1));
    return {for (final (i, (_, p)) in s.indexed) p.id: of(p) > 0 ? 1 - i / s.length : 0};
  }

  final fast = rank((p) => p.sold), costly = rank((p) => p.value);
  final rested = DateTime.parse('${today}T00:00:00Z').subtract(const Duration(days: _restDays)).toIso8601String().substring(0, 10);
  double score(MiniMedicine p) => fast[p.id]! + costly[p.id]!;
  String at(MiniMedicine p) => (counted[p.id] ?? '').length > 10 ? counted[p.id]!.substring(0, 10) : counted[p.id] ?? '';
  final due = [for (final p in list) if (at(p).compareTo(rested) < 0) p]
    ..sort((a, b) => score(a) == score(b) ? a.name.toLowerCase().compareTo(b.name.toLowerCase()) : (score(b) - score(a)).sign.toInt());
  final rest = [for (final p in list) if (at(p).compareTo(rested) >= 0) p]
    ..sort((a, b) => at(a) == at(b) ? (score(b) - score(a)).sign.toInt() : at(a).compareTo(at(b)));
  return [for (final p in [...due, ...rest].take(size)) p.id];
}
