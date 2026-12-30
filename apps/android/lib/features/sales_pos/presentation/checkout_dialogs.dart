import 'package:material_ui/material_ui.dart';
import '../../../core/presentation/app_dialog.dart';

import '../domain/cart.dart';

/// Yes / no question; true when confirmed.
/// [focusCancel]: Cancel has the focus, so the Enter a barcode scanner sends can't confirm it.
Future<bool> confirm(BuildContext context, String title, String message, String yes, {bool focusCancel = false, bool danger = false}) async =>
    await showAppDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(title: Text(title), content: Text(message), actions: [
        TextButton(autofocus: focusCancel, onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(
          style: danger ? FilledButton.styleFrom(backgroundColor: Theme.of(c).colorScheme.error, foregroundColor: Theme.of(c).colorScheme.onError) : null,
          onPressed: () => Navigator.pop(c, true), child: Text(yes)),
      ]),
    ) ??
    false;

/// A number (price, discount): null when cancelled.
Future<double?> askNumber(BuildContext context, String label, double initial) {
  final ctl = TextEditingController(text: initial == 0 ? '' : (initial == initial.roundToDouble() ? '${initial.toInt()}' : '$initial'));
  return showAppDialog<double>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(label),
      content: TextField(controller: ctl, autofocus: true, keyboardType: const TextInputType.numberWithOptions(decimal: true),
          onSubmitted: (v) => Navigator.pop(c, double.tryParse(v.replaceAll(',', '')) ?? 0)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(c, double.tryParse(ctl.text.replaceAll(',', '')) ?? 0), child: const Text('OK')),
      ],
    ),
  );
}

/// The controlled-drugs register entry for this sale, as today's form: only the registration number may be left out.
Future<ControlledEntry?> askControlled(BuildContext context, {String patient = '', String idNo = '', String prescriber = '', String medicines = ''}) {
  final f = [TextEditingController(text: patient), TextEditingController(text: idNo), TextEditingController(text: prescriber), TextEditingController(), TextEditingController()];
  const labels = ["Patient's name", "Patient's ID no. or phone", 'Prescriber', "Prescriber's registration no. (optional)", 'Prescription no.'];
  return showAppDialog<ControlledEntry>(
    context: context,
    builder: (c) => StatefulBuilder(
      builder: (c, set) => AlertDialog(
        title: const Text('Controlled drug: register details'),
        scrollable: true,
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('$medicines: recorded in the controlled drugs register.'),
          for (var i = 0; i < 5; i++)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: TextField(key: Key('cd-$i'), controller: f[i], decoration: InputDecoration(labelText: labels[i], hintText: i == 2 ? 'Dr …' : null), autofocus: i == 0, onChanged: (_) => set(() {})),
            ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
          FilledButton(
            onPressed: [0, 1, 2, 4].any((i) => f[i].text.trim().isEmpty)
                ? null
                : () => Navigator.pop(c, ControlledEntry(patient: f[0].text.trim(), idNo: f[1].text.trim(), prescriber: f[2].text.trim(),
                    prescriberReg: f[3].text.trim(), rxNo: f[4].text.trim())),
            child: const Text('Record & continue'),
          ),
        ],
      ),
    ),
  );
}

/// The customer paid by Mobile Money to the pharmacy's number: the transaction ID from their message.
Future<String?> askMomoRef(BuildContext context, String amount) {
  final ctl = TextEditingController();
  return showAppDialog<String>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text('Mobile Money – $amount'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Ask the customer to pay to your merchant number, then type the transaction ID from their SMS. The receipt shows it as recorded by staff.'),
        TextField(controller: ctl, autofocus: true, decoration: const InputDecoration(labelText: 'Transaction ID')),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
        FilledButton(onPressed: () => ctl.text.trim().isEmpty ? null : Navigator.pop(c, ctl.text.trim()), child: const Text('Record payment')),
      ],
    ),
  );
}

/// A new client: name, phone, allergies (a customers record).
Future<Map<String, Object?>?> askNewClient(BuildContext context) {
  final name = TextEditingController(), phone = TextEditingController(), allergies = TextEditingController();
  return showAppDialog<Map<String, Object?>>(
    context: context,
    builder: (c) => AlertDialog(
      title: const Text('New client'),
      content: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: name, autofocus: true, decoration: const InputDecoration(labelText: 'Name')),
        TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone')),
        TextField(controller: allergies, decoration: const InputDecoration(labelText: 'Allergies (optional)')),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
        FilledButton(
          onPressed: () => name.text.trim().isEmpty ? null : Navigator.pop(c, {'name': name.text.trim(), 'phone': phone.text.trim(), 'allergies': allergies.text.trim()}),
          child: const Text('Add client'),
        ),
      ],
    ),
  );
}

/// A reason of at least [min] letters, written to the audit log; null when cancelled.
Future<String?> askReason(BuildContext context, {required String title, required String message, required String yes, String no = 'Cancel', int min = 3}) {
  final why = TextEditingController();
  return showAppDialog<String>(
    context: context,
    builder: (c) => StatefulBuilder(builder: (c, set) => AlertDialog(
          title: Text(title),
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(message),
            TextField(key: const Key('reason'), controller: why, autofocus: true, decoration: const InputDecoration(labelText: 'Reason'), onChanged: (_) => set(() {})),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c), child: Text(no)),
            FilledButton(onPressed: why.text.trim().length < min ? null : () => Navigator.pop(c, why.text.trim()), child: Text(yes)),
          ],
        )),
  );
}
