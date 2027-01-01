// Users and roles (src/pages/Users.jsx): sign-in by email or username; new users get a password hashed as the React
// app and the cloud expect; custom roles with their permissions.
import '../../../core/rules/permissions.dart' show permsVersion;
import '../../../core/data/record_store.dart';
import '../../../core/entities/people.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/passwords.dart';

class UserProblem implements Exception {
  UserProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

/// What the staff form changes; everything else about a person stays as saved
const _edited = {'name', 'email', 'username', 'phone', 'whatsapp', 'role', 'roles', 'branchId', 'branchIds'};

/// Save a user (new when [user] has no id). [password] is required for a new user (10+ characters).
Future<Map<String, Object?>> saveUser(RecordStore store, Map<String, Object?> user, {String? password, required List<Map<String, Object?>> others,
    required String by, required String roleName, String branch = ''}) {
  final isNew = user['id'] == null;
  final email = '${user['email'] ?? ''}'.trim().toLowerCase();
  final username = '${user['username'] ?? ''}'.trim().toLowerCase();
  if ('${user['name'] ?? ''}'.trim().isEmpty) throw UserProblem('Type the person\'s name');
  if (email.isEmpty && username.isEmpty) throw UserProblem('Give the person an email or a username to sign in with');
  if (username.isNotEmpty && !RegExp(r'^[a-z0-9._-]{3,30}$').hasMatch(username)) {
    throw UserProblem('A username is 3–30 letters, numbers, dot, dash or underscore (no spaces)');
  }
  if (email.isNotEmpty && others.any((u) => u['email'] == email && u['id'] != user['id'])) throw UserProblem('Another user already has that email');
  if (username.isNotEmpty && others.any((u) => '${u['username'] ?? ''}'.toLowerCase() == username && u['id'] != user['id'])) {
    throw UserProblem('Another user already has that username');
  }
  if (isNew && (password ?? '').length < 10) throw UserProblem('Use a password of at least 10 characters');
  final pw = isNew || (password ?? '').isNotEmpty ? makePassword(password!) : const <String, Object?>{};
  return store.update((d) async {
    // the person as they are now: another device may have reset the password or switched them off meanwhile
    final now = isNew ? null : await store.get('users', '${user['id']}');
    final rec = d.put('users', {...user, if (now != null) for (final k in now.keys) if (!_edited.contains(k)) k: now[k], 'id': user['id'] ?? uid(), 'email': email, 'username': username,
      'phone': '${user['phone'] ?? ''}'.trim(), 'whatsapp': '${user['whatsapp'] ?? ''}'.trim(), ...pw}..remove('active')
      ..removeWhere((k, v) => (k == 'roles' || k == 'branchIds') && v is List && v.isEmpty && now?[k] == null));
    d.audit(by, isNew ? 'User added' : (pw.isEmpty ? 'User updated' : 'Password reset'), '${rec['name']} ($roleName)', branch);
    return rec;
  });
}

Future<Map<String, Object?>> saveRole(RecordStore store, {String? id, required String name, required List<String> permissions, required String by, required Set<String> existingIds, double? maxDiscount, String branch = ''}) {
  final rid = id ?? name.trim().toLowerCase().replaceAll(RegExp(r'[^a-z0-9]+'), '-').replaceAll(RegExp(r'^-|-$'), '');
  if (rid.isEmpty || name.trim().isEmpty) throw UserProblem('Give the role a name');
  if (id == null && existingIds.contains(rid)) throw UserProblem('A role with that name exists');
  return store.update((d) {
    // step 20: the role's discount ceiling (% of the sale; null = no limit)
    final r = d.put('roles', {'id': rid, 'name': name.trim(), 'permissions': permissions, 'maxDiscount': maxDiscount?.clamp(0, 100), 'permsVersion': permsVersion});
    d.audit(by, id == null ? 'Role created' : 'Role permissions changed', '${r['name']}: ${permissions.length} permissions', branch);
    return r;
  });
}

/// Set a new password for someone (audited).
Future<void> resetPassword(RecordStore store, Map<String, Object?> user, String password, {required String by, String branch = ''}) {
  if (password.length < 10) throw UserProblem('Use a password of at least 10 characters');
  return store.update((d) async {
    d.put('users', {...await store.get('users', '${user['id']}') ?? user, ...makePassword(password)});
    d.audit(by, 'Password reset', '${user['name']}', branch);
  });
}

/// Disable / enable signing in (the React app's "disabled" flag).
Future<void> setDisabled(RecordStore store, Map<String, Object?> user, bool disabled, {required String by, String branch = ''}) => store.update((d) async {
      d.put('users', {...await store.get('users', '${user['id']}') ?? user, 'disabled': disabled}..remove('active'));
      d.audit(by, disabled ? 'User disabled' : 'User enabled', '${user['name']}', branch);
    });

Future<void> deleteUser(RecordStore store, Map<String, Object?> user, {required String by, String branch = ''}) => store.update((d) {
      d.del('users', '${user['id']}');
      d.audit(by, 'User deleted', '${user['name']}', branch);
    });

/// A custom role can be deleted only when nobody has it.
Future<void> deleteRole(RecordStore store, String id, String name, {required List<Map<String, Object?>> users, required String by, String branch = ''}) {
  if (users.any((u) => u['role'] == id || (u['roles'] is List && (u['roles'] as List).contains(id)))) throw UserProblem('Some users still have the $name role');
  return store.update((d) {
    d.del('roles', id);
    d.audit(by, 'Role deleted', name, branch);
  });
}

/// A built-in role back to what it comes with.
Future<void> resetRole(RecordStore store, Role to, {required String by, String branch = ''}) => store.update((d) {
      d.put('roles', {'id': to.id, 'name': to.name, 'builtIn': true, 'permissions': to.permissions, 'permsVersion': permsVersion});
      d.audit(by, 'Role reset to default', to.name, branch);
    });
