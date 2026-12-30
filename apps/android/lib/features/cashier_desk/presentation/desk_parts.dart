// The cashier desk on the till (src/pages/pos/DeskStrip.tsx): the tokens waiting, a dispenser's own that are paid, the
// slip for the customer, and a manager's approval when the cashier is away.
import 'package:flutter/foundation.dart' show Uint8List;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';

import '../../sales_pos/presentation/sale_slip.dart';

import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/slip_code.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/manager_approval.dart';
import '../../auth/application/session_controller.dart';
import '../../auth/presentation/approval_fields.dart';
import '../application/desk.dart';

/// Runs a desk step; a problem is said on the screen. True when it was done.
Future<bool> deskTry(BuildContext context, Future<void> Function() step) async {
  try {
    await step();
    return true;
  } catch (e) {
    if (context.mounted) say(context, e is DeskProblem ? e.message : 'Not saved: $e', error: true);
    return false;
  }
}

class DeskStrip extends ConsumerWidget {
  const DeskStrip({super.key, required this.settings, required this.mayPay, required this.open, required this.onOpen, required this.onBack});
  final PharmacySettings settings;
  final bool mayPay;
  /// the token being paid on this till
  final Rec? open;
  final ValueChanged<Rec> onOpen;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context), tones = context.tones, token = open;
    if (token != null) {
      return Container(
        key: const Key('desk-open'),
        margin: const EdgeInsets.fromLTRB(8, 8, 8, 0),
        padding: const EdgeInsets.fromLTRB(12, 6, 6, 6),
        decoration: BoxDecoration(color: t.colorScheme.primaryContainer, borderRadius: BorderRadius.circular(10)),
        child: Row(children: [
          Expanded(child: Text('Token ${token['token']} from ${token['userName']}. Take the payment; the medicines and prices are locked.', style: TextStyle(color: t.colorScheme.onPrimaryContainer))),
          TextButton.icon(onPressed: onBack, icon: const Icon(Icons.undo, size: 18), label: const Text('Send back')),
        ]),
      );
    }
    final lists = ref.watch(deskProvider).lists, me = ref.watch(sessionControllerProvider).value?.userId ?? '';
    final paid = lists.paid.where((x) => x.token['userId'] == me).toList(), back = lists.returned.where((x) => x['userId'] == me).toList();
    final mine = lists.waiting.where((x) => x['userId'] == me).length, waiting = lists.waiting.length;
    if (paid.isEmpty && back.isEmpty && (mayPay ? waiting : mine) == 0) return const SizedBox.shrink();
    Widget chip(String text, IconData icon, VoidCallback go, {Color? color}) => Padding(
        padding: const EdgeInsets.only(right: 6), child: ActionChip(avatar: Icon(icon, size: 18, color: color), label: Text(text), onPressed: go));
    return Semantics(
      container: true,
      label: 'Cashier desk',
      child: SingleChildScrollView(
        key: const Key('desk-strip'),
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(8, 6, 8, 0),
        child: Row(children: [
          for (final x in paid.take(6)) chip('${x.token['token']} PAID: hand over', Icons.inventory_2_outlined, () => deskTry(context, () => ref.read(deskActionsProvider).handOver(x)), color: tones.ok),
          for (final x in back) chip("${x['token']} sent back${truthy(x['returnedWhy']) ? ': ${x['returnedWhy']}' : ''}", Icons.undo, () => context.go('/cashier'), color: tones.warn),
          if (mayPay) for (final x in lists.waiting.take(6)) chip('${x['token']} · ${settings.money(num0(x['total']))}', Icons.payments_outlined, () => onOpen(x)),
          TextButton(
            onPressed: () => context.go('/cashier'),
            child: Text(mayPay && waiting > 0 ? '$waiting waiting to pay' : mine > 0 ? '$mine waiting at the cashier' : 'Cashier desk'),
          ),
        ]),
      ),
    );
  }
}

/// The token for the customer: a big number to read out, and a slip with a barcode the cashier can scan.
Future<void> showTokenSlip(BuildContext context, Rec token, PharmacySettings st) => showAppDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Token ${token['token']}'),
        content: SizedBox(
          width: 360,
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              FittedBox(fit: BoxFit.scaleDown, child: Text('${token['token']}', key: const Key('desk-token'), style: const TextStyle(fontSize: 72, fontWeight: FontWeight.w900))),
              Text('To pay ${st.money(num0(token['total']))}', textAlign: TextAlign.center, style: Theme.of(c).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              Text('Tell the customer the number, or print the slip. They pay at the cashier; you see it turn PAID, then hand the medicine over. The stock is kept for them until ${showDateTime('${token['expiresAt']}')}.'),
            ]),
          ),
        ),
        actions: [
          TextButton.icon(onPressed: () => Printing.layoutPdf(onLayout: (_) => tokenSlipPdf(token, st), name: 'Token ${token['token']}'), icon: const Icon(Icons.print), label: const Text('Print slip')),
          FilledButton(autofocus: true, onPressed: () => Navigator.pop(c), child: const Text('Next customer')),
        ],
      ),
    );

Future<Uint8List> tokenSlipPdf(Rec token, PharmacySettings st) => slipPdf(st, big: '${token['token']}', where: 'Pay at the cashier · ${showDateTime('${token['sentAt']}')}',
    cart: recs(rec(token['data'])['cart']), totalLabel: 'To pay', total: num0(token['total']), code: slipCode(token['id']), foot: 'Not a receipt · dispensed by ${token['userName']}');

/// The cashier is away: a manager lets this one payment be taken here, with their PIN or password. Null when cancelled.
Future<({String by, String byId})?> askPayApproval(BuildContext context, WidgetRef ref) async {
  final approval = await managerApproval(ref, 1);
  if (!context.mounted) return null;
  final me = ref.read(sessionControllerProvider).value;
  if (approval == null) return (by: me?.userName ?? '', byId: me?.userId ?? '');
  final box = ApprovalBox(approval);
  try {
    return await showAppDialog<({String by, String byId})>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, set) => AlertDialog(
            title: const Text('Take this payment here'),
            content: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Payments go to the cashier. If the cashier is away, a manager can approve this one sale. The money goes in your drawer and counts in your shift.'),
                const SizedBox(height: 12),
                ApprovalFields(box: box, legend: 'Manager approval', name: 'pay', toDo: 'take the payment', onChanged: () => set(() {})),
              ]),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
              FilledButton(
                onPressed: box.nobody
                    ? null
                    : () async {
                        final by = await box.check();
                        if (!c.mounted) return;
                        by == null ? set(() {}) : Navigator.pop(c, (by: by, byId: box.approver!));
                      },
                child: const Text('Approve'),
              ),
            ],
          )),
    );
  } finally {
    box.dispose();
  }
}
