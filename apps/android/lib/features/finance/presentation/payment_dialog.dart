// A payment received from a client or an insurer, or paid to a supplier or a lender (src/pages/Finance.tsx PaymentModal).
// One form for every page that takes one, so a slip is asked about everywhere.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/entry_checks.dart';
import '../../auth/application/session_controller.dart';
import '../../people/domain/balances.dart' show recordPayment;
import '../domain/ledger.dart' show cashDrawer;

const payMethods = ['Cash', 'Mobile Money', 'Bank Transfer', 'Cheque', 'Card'];

/// The accounts money can go into or come out of: (id, name), cash at hand first.
List<(String, String)> accountChoices(Iterable<Map<String, Object?>> banks) => [
      if (!banks.any((b) => b['id'] == cashDrawer)) (cashDrawer, 'Cash at hand'),
      for (final b in banks) ('${b['id']}', '${b['name']}'),
    ];

/// Asks for the payment and records it. True when it was recorded.
Future<bool> takePayment(BuildContext context, WidgetRef ref, {required String title, required String kind, required String partyId, required double owed}) async {
  final store = ref.read(recordStoreProvider), st = ref.read(settingsProvider).value ?? const PharmacySettings();
  final banks = accountChoices(await store.rows('banks')), incoming = kind == 'customer' || kind == 'insurer';
  if (!context.mounted) return false;
  final v = await editRecord(context, title: title, note: 'Outstanding: ${st.money(owed)}', save: 'Record payment', currency: st.currency,
      initial: {'date': today(), 'amount': owed > 0 ? owed : 0, 'method': 'Cash', 'bankId': cashDrawer}, fields: [
    FormFieldSpec('date', 'Date', kind: FieldKind.date, required: true, look: (v, _) => dateWarning(v)),
    FormFieldSpec('amount', 'Amount', kind: FieldKind.money, required: true, validate: (v, _) => moneyValue(v) > 0 ? null : 'A payment is more than 0'),
    FormFieldSpec('method', 'Method', kind: FieldKind.choice, options: [for (final m in payMethods) (m, m)]),
    FormFieldSpec('bankId', incoming ? 'Received into' : 'Paid from', kind: FieldKind.choice, options: banks),
    const FormFieldSpec('note', 'Note'),
  ]);
  if (v == null || !context.mounted) return false;
  final amount = ((v['amount'] as num?) ?? 0).toDouble(), over = overpaid(amount, owed);
  // a slip here once hid what everyone else owed
  if (over > 0.5 && !await confirmAction(context, 'More than is owed', '${st.money(owed > 0 ? owed : 0)} is owed and this payment is ${st.money(amount)}. The other ${st.money(over)} is kept as credit.', 'Keep it as credit')) return false;
  final by = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
  try {
    await recordPayment(store, kind: kind, partyId: partyId, amount: amount, date: '${v['date']}', method: '${v['method'] ?? 'Cash'}', bankId: '${v['bankId'] ?? cashDrawer}', note: '${v['note'] ?? ''}'.trim(), by: by);
    if (context.mounted) say(context, 'Payment of ${st.money(amount)} recorded');
    return true;
  } catch (e) {
    if (context.mounted) say(context, e is ArgumentError ? '${e.message}' : '$e', error: true);
    return false;
  }
}
