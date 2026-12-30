// What the client's screen shows (src/components/CustomerDisplay.tsx): the sale as the cashier builds it, and the thanks
// after it. Drawn on the second screen by core/display/second_screen.dart.
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart' show Money;
import '../../../core/rules/money.dart';
import '../application/sale_controller.dart';
import '../domain/cart.dart';

/// What the display shows for a sale on the till (the same fields as the classic app's).
Map<String, Object?> displayMessage(SaleState s, PharmacySettings st, {List<Map<String, Object?>> parts = const []}) {
  final t = s.totals(st), due = dueOf(s.insured, t.total, st);
  final split = s.method == splitMethod ? settledOf(Checkout(method: splitMethod, parts: parts), due, st) : null;
  final tendered = split == null ? s.tendered : split.error == null ? split.tendered : null;
  return {
    'pharmacy': st.name,
    'lines': [for (final l in s.lines) {'name': l.name, 'qty': l.pack != null ? '${formatQty(l.qty / l.pack!.size)} ${l.pack!.name}' : formatQty(l.qty), 'amount': st.money(l.price * l.qty)}],
    'discount': t.discount > 0 ? st.money(t.discount) : '',
    'total': st.money(due),
    'paid': tendered != null ? st.money(tendered) : '',
    'change': tendered != null && tendered > due ? st.money(tendered - due) : '',
  };
}

/// The thank-you after a sale (receipt record from the till).
Map<String, Object?> displayDone(Map<String, Object?> sale, PharmacySettings st) {
  final total = (sale['total'] as num?)?.toDouble() ?? 0, tendered = (sale['tendered'] as num?)?.toDouble() ?? 0;
  return {
    'pharmacy': st.name, 'done': true, 'total': st.money(total),
    'paid': tendered > 0 ? st.money(tendered) : '', 'change': tendered > total ? st.money(tendered - total) : '',
  };
}
