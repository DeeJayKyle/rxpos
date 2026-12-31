// A manager's approval on this device (src/components/ManagerApproval.tsx): over a limit, someone who can't approve needs
// a manager's PIN or password, checked as at sign-in (this device first, then the cloud).
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/record_store.dart';
import '../../../core/entities/people.dart';
import '../../../core/rules/permissions.dart';
import 'session_controller.dart';

/// Who may approve, and the check of their PIN or password.
class ManagerApproval {
  const ManagerApproval({required this.limit, required this.approvers, required this.verify});
  final double limit;
  final List<(String id, String name)> approvers;
  final Future<bool> Function(String userId, String secret) verify;
}

/// Null when nothing has to be approved: no limit, or the person signed in may approve.
Future<ManagerApproval?> managerApproval(WidgetRef ref, double limit) async {
  if (!(limit > 0)) return null;
  final can = ref.read(permissionsProvider.future), who = ref.read(sessionControllerProvider.future), auth = ref.read(authRepositoryProvider), store = ref.read(recordStoreProvider);
  if ((await can).contains('approve')) return null;
  final session = await who;
  final roles = (await store.rows('roles')).map(Role.fromRecord).toList(), users = await store.rows('users');
  return ManagerApproval(
    limit: limit,
    approvers: [
      for (final u in users)
        if (canApprove(roles, '${u['role']}') && u['id'] != session?.userId && u['disabled'] != true && u['active'] != false) ('${u['id']}', '${u['name']}'),
    ],
    verify: (id, secret) => auth.approve(session?.tenant ?? '', id, secret),
  );
}
