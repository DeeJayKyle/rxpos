// Proformas (quotations), as the React till saves them: the lines and totals of a sale that was not charged.
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/stock.dart';
import '../../sales_pos/domain/cart.dart';

Future<Map<String, Object?>> saveProforma(RecordStore store, {required List<CartLine> cart, required double discount, required PharmacySettings settings,
    required bool wholesale, required String customerId, required String customerName, required String by, String branchId = mainBranch, void Function(Edit d)? also}) {
  if (cart.isEmpty) throw CartProblem('The sale is empty');
  final t = totalsOf(cart, discount: discount, settings: settings);
  return store.update((d) async {
    also?.call(d);
    return d.put('proformas', {
        'id': uid(), 'number': await d.number('PF', branchId: branchId), 'date': d.now, 'type': wholesale ? 'wholesale' : 'retail', 'status': 'Open',
        'items': [for (final (k, l) in cart.indexed) {'taxCategory': t.lines[k].taxCategory, 'tax': t.lines[k].tax, 'id': l.id, 'name': l.name, 'price': l.price, 'cost': l.cost, 'qty': l.qty, if (l.kit != null) ...{'kit': l.kit!.toJson(), 'swaps': l.kit!.swaps}}],
        'subtotal': t.subtotal, 'discount': t.discount, 'tax': t.tax, 'taxRate': settings.taxRate, 'taxBreakdown': t.breakdown, 'total': t.total, 'customerId': customerId, 'customerName': customerName, 'createdBy': by,
      });
  });
}
