// A manager's approval inside a dialog, and why stock was changed by hand (src/components/ManagerApproval.tsx).
import '../../../core/presentation/caps_note.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/rules/stock_control.dart';
import '../application/manager_approval.dart';

/// The approver chosen and their PIN or password; [check] gives the approver's name, or null with [error] saying why not.
class ApprovalBox {
  ApprovalBox(this.approval);
  final ManagerApproval approval;
  final secret = TextEditingController();
  String? approver, error;

  bool get nobody => approval.approvers.isEmpty;

  Future<String?> check() async {
    final who = approval.approvers.where((x) => x.$1 == approver).firstOrNull;
    if (who == null || secret.text.isEmpty) {
      error = 'Choose the manager and enter their PIN or password.';
      return null;
    }
    if (await approval.verify(who.$1, secret.text).catchError((_) => false)) return who.$2;
    secret.clear();
    error = 'That PIN or password is not right for ${who.$2}.';
    return null;
  }

  void dispose() => secret.dispose();
}

class ApprovalFields extends StatelessWidget {
  const ApprovalFields({super.key, required this.box, required this.legend, required this.onChanged, this.name = 'stock', this.toDo = 'make this change'});
  final ApprovalBox box;
  final String legend;
  /// starts the fields' keys ('stock-approver')
  final String name;
  /// what the manager is asked to do when nobody else may approve
  final String toDo;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
      Text(legend, key: Key('$name-approve'), style: const TextStyle(fontWeight: FontWeight.w700)),
      if (box.nobody)
        Text('This pharmacy has no other manager to approve it. Ask a manager to $toDo.', style: t.textTheme.bodySmall)
      else ...[
        DropdownButtonFormField<String>(
          key: Key('$name-approver'),
          initialValue: box.approver,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Manager'),
          items: [for (final (id, who) in box.approval.approvers) DropdownMenuItem(value: id, child: Text(who))],
          onChanged: (v) {
            box
              ..approver = v
              ..error = null;
            onChanged();
          },
        ),
        CapsNote(child: TextField(
          key: Key('$name-secret'),
          controller: box.secret,
          obscureText: true,
          autocorrect: false,
          enableSuggestions: false,
          onChanged: (_) {
            box.error = null;
            onChanged();
          },
          decoration: const InputDecoration(labelText: 'Their PIN or password'),
        )),
      ],
      if (box.error != null) Text(box.error!, style: TextStyle(color: t.colorScheme.error)),
    ]);
  }
}

/// A reason from the list and a note ("Other" needs one).
class ReasonFields extends StatelessWidget {
  const ReasonFields({super.key, required this.reason, required this.note, required this.onReason, required this.onNote});
  final String reason;
  final TextEditingController note;
  final ValueChanged<String> onReason;
  final VoidCallback onNote;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        DropdownButtonFormField<String>(
          key: const Key('stock-reason'),
          initialValue: reason.isEmpty ? null : reason,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Why?', hintText: 'Choose a reason…'),
          items: [for (final e in stockReasons.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
          onChanged: (v) => onReason(v ?? ''),
        ),
        const SizedBox(height: 8),
        TextField(
          key: const Key('stock-note'),
          controller: note,
          maxLength: 200,
          onChanged: (_) => onNote(),
          decoration: InputDecoration(labelText: reason == 'other' ? 'Say why' : 'Note (optional)', hintText: reason == 'damaged' ? 'e.g. bottle broken on the shelf' : null, counterText: ''),
        ),
      ]);
}
