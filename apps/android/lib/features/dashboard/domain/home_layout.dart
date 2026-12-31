// The dashboard as a home screen (src/components/HomeScreen.tsx homeLayout): every widget, its starting size, and
// this device's own order and sizes, kept in the dashboard's device value under "home".

/// (id, name, starting size, on at first)
typedef HomeWidget = (String, String, String, bool);

const homeSizes = ['s', 'm', 'l'];
const homeSizeNames = {'s': 'Small', 'm': 'Medium', 'l': 'Large'};

/// The small widgets made for the home screen
const smallWidgets = [('clock', 'Clock'), ('w-sales', "Today's sales"), ('w-low', 'Low stock'), ('w-expiry', 'Expiring')];
const _large = {'stockctl', 'figures', 'bento', 'chart', 'busy', 'checks', 'alerts', 'totals'};
const _on = {'clock', 'w-sales', 'w-low', 'w-expiry', 'chart', 'health', 'top', 'recent'};

/// Every widget a person may have: [cards] are the dashboard's (id, name), [sales] the ones about sales and money
List<HomeWidget> homeCatalogue(Iterable<(String, String)> cards, {required bool money, required Set<String> sales}) => [
      for (final (id, name) in [...smallWidgets, ...cards])
        if (money || !(id == 'w-sales' || sales.contains(id))) (id, name, id == 'clock' || id.startsWith('w-') ? 's' : _large.contains(id) ? 'l' : 'm', _on.contains(id)),
    ];

class HomeLayout {
  const HomeLayout(this.order, this.sizes);
  final List<String> order;
  final Map<String, String> sizes;

  factory HomeLayout.of(List<HomeWidget> catalogue, Map<String, Object?> saved) {
    final ids = {for (final w in catalogue) w.$1}, order = saved['order'], sizes = saved['sizes'];
    return HomeLayout(
      order is List ? {for (final x in order) if (ids.contains('$x')) '$x'}.toList() : [for (final w in catalogue) if (w.$4) w.$1],
      {for (final w in catalogue) w.$1: sizes is Map && homeSizes.contains(sizes[w.$1]) ? '${sizes[w.$1]}' : w.$3},
    );
  }

  /// One place earlier (-1) or later (1)
  List<String> step(String id, int by) {
    final o = [...order], i = o.indexOf(id), j = (i + by).clamp(0, o.length - 1);
    o.insert(j, o.removeAt(i));
    return o;
  }

  /// [id] dropped on [target]: it goes just before it
  List<String> dropOn(String id, String target) {
    if (id == target || !order.contains(id)) return order;
    final o = [...order]..remove(id);
    return o..insert(o.indexOf(target), id);
  }

  Map<String, String> next(String id) => {...sizes, id: homeSizes[(homeSizes.indexOf(sizes[id]!) + 1) % homeSizes.length]};
}

/// Rows of a [of]-column grid, filled without holes where a later, smaller widget fits (CSS "dense")
List<List<String>> denseRows(List<String> ids, int Function(String id) span, int of) {
  final rows = <List<String>>[], free = <int>[];
  for (final id in ids) {
    final n = span(id);
    var r = free.indexWhere((f) => f >= n);
    if (r < 0) {
      r = rows.length;
      rows.add([]);
      free.add(of);
    }
    rows[r].add(id);
    free[r] -= n;
  }
  return rows;
}
