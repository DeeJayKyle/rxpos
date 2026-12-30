// Price change history and typed prices, ported from src/pricelog.ts: one `priceChanges` record per price that changes on
// a medicine (who, when, from what to what, on which page), and a typed price rounded to the pharmacy's step.
import 'js.dart';

const priceKeys = ['price', 'wholesale', 'cost'];
const priceWords = {'price': 'Retail', 'wholesale': 'Wholesale', 'cost': 'Cost'};

/// The prices that differ between a medicine as it was and as it is saved. A price set for the first time is not a change.
List<Rec> priceDiff(Rec? before, Rec? after) => before == null || after == null
    ? const []
    : [
        for (final k in priceKeys)
          if (num0(before[k]) > 0 && (num0(before[k]) - num0(after[k])).abs() > 1e-9)
            {
              'productId': after['id'], 'name': truthy(after['name']) ? after['name'] : before['name'] ?? '', 'k': k,
              'from': tidy(num0(before[k])), 'to': tidy(num0(after[k])),
            },
      ];

const _pages = {
  'add-stock': 'Receiving stock', 'purchases': 'Purchase History', 'inventory': 'Medicines', 'medicines': 'Medicines', 'quick-edit': 'Edit prices', 'branches': 'Branches',
};

/// Where the change was made, in words, from the page's address
String howOf(String address) {
  final page = address.replaceFirst(RegExp(r'^#?/?'), '').split(RegExp(r'[/?]')).first;
  if (page.isEmpty) return 'RxPOS';
  final words = page.replaceAll('-', ' ');
  return _pages[page] ?? '${words[0].toUpperCase()}${words.substring(1)}';
}

/// A price a person typed, rounded to the pharmacy's step when it asked for that (Settings: also round typed prices):
/// to the nearest step, but never to nothing and never below cost when the typed price was not.
double typedPrice(Object? value, Rec settings, [Object? cost = 0]) {
  final v = num0(value).toDouble(), step = num0(settings['priceRound']);
  if (!(v > 0) || !truthy(settings['roundTyped']) || !(step > 1)) return v;
  final near = jsRound(v / step) * step;
  var r = near > step ? near.toDouble() : step.toDouble();
  final c = num0(cost);
  if (r < c && v >= c) r = (c / step).ceil() * step.toDouble();
  return r;
}
