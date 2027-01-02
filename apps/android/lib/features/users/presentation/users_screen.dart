import 'package:material_ui/material_ui.dart';
import '../../../core/rules/branch_rights.dart';
import '../../../core/rules/role_ideas.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:flutter/foundation.dart' show setEquals;

import '../../../core/data/device_settings.dart' show deviceBranchProvider;
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/rules/js.dart' show num0;
import '../../../core/rules/stock.dart' show mainBranch;
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../../core/data/record_store.dart';
import '../../../core/entities/people.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/permissions.dart';
import '../../auth/application/session_controller.dart';
import '../../extras/domain/extras.dart' show normalizePhone;
import '../domain/users.dart';
import '../../../core/presentation/table_kit.dart' show SwipeOpen;

/// Does this cloud judge a person by all their roles? One that doesn't would refuse what only the second allows, so the
/// staff form asks for a second role only when it says so.
final severalRolesProvider = FutureProvider.autoDispose<bool>((ref) async {
  final r = await ref.watch(cloudApiProvider).get('/api/health');
  return r['severalRoles'] == true;
});

/// Users & Roles (src/pages/Users.jsx): each person signs in with their own account; roles decide what they can see
/// and do. Add / edit, password, disable, reset two-step sign-in, delete; roles with their permissions in groups,
/// copy a role, delete a custom one, reset a built-in one to its defaults. Administrators are managed by the RxPOS
/// provider.
class UsersScreen extends ConsumerStatefulWidget {
  const UsersScreen({super.key});
  @override
  ConsumerState<UsersScreen> createState() => _UsersScreenState();
}

class _UsersScreenState extends ConsumerState<UsersScreen> {
  String _tab = 'users';

  static String? _long(String v, Map<String, Object?> _) => v.length < 10 ? 'At least 10 characters' : null;
  String get _branch => ref.read(deviceBranchProvider).value ?? mainBranch;
  Future<String> _by() async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';

  @override
  Widget build(BuildContext context) {
    final people = ref.watch(tableProvider('users')).value;
    final users = people == null ? null : ([...people]..sort((a, b) => '${a['name']}'.toLowerCase().compareTo('${b['name']}'.toLowerCase())));
    final roleRows = ref.watch(tableProvider('roles')).value ?? const [];
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    final me = ref.watch(sessionControllerProvider).value;
    if (users == null) return const PageSkeleton();
    final roles = rolesOf(roleRows.map(Role.fromRecord));
    String roleName(Object? key) => roleNames(roleRows.map(Role.fromRecord), '$key');
    final several = ref.watch(severalRolesProvider).value ?? false;
    String worksAt(Map<String, Object?> u) {
      final at = tickedBranches(u['role'] == 'admin' ? null : u, branches), names = [for (final b in branches) if (at.contains(b['id'])) '${b['name']}'];
      final home = branches.where((b) => b['id'] == u['branchId']).firstOrNull?['name'];
      return names.isNotEmpty ? names.join(', ') : home == null ? 'Any branch' : 'Any branch, home $home';
    }

    bool adminRow(Map<String, Object?> u) => u['role'] == 'admin' && u['id'] != me?.userId;
    final th = Theme.of(context);

    Future<void> edit(Map<String, Object?>? u, [Map<String, Object?>? typed]) async {
      final mine = u != null && u['id'] == me?.userId;
      final v = await editRecord(context, title: u == null ? 'Add user' : 'Edit ${u['name']}', save: u == null ? 'Add user' : 'Save', initial: {...?u, 'role': u?['role'], 'branchId': u == null ? _branch : u['branchId'] ?? '', ...?typed}, fields: [
        const FormFieldSpec('name', 'Full name', required: true),
        const FormFieldSpec('email', 'Email – signs in and recovers the password', hint: 'name@example.com'),
        const FormFieldSpec('username', 'Username (optional) – sign in with this and the pharmacy name, no email needed', hint: 'e.g. mary'),
        const FormFieldSpec('phone', 'Phone (SMS recovery)', hint: '07XX XXX XXX'),
        const FormFieldSpec('whatsapp', 'WhatsApp number', hint: 'Same as phone if empty'),
        if (!mine)
          FormFieldSpec('role', 'Role', kind: FieldKind.choice, required: true, options: [for (final r in roles.where((r) => r.id != 'admin' || u?['role'] == 'admin')) (r.id, r.name)]),
        if (!mine && several && u?['role'] != 'admin')
          FormFieldSpec('roles', 'Also works as', kind: FieldKind.many, help: 'Someone who does two jobs may do everything either role allows.', options: [for (final r in roles) if (r.id != 'admin') (r.id, r.name)]),
        if (branches.length > 1 && !mine && u?['role'] != 'admin')
          FormFieldSpec('branchIds', 'Works at', kind: FieldKind.many, help: 'They choose one of these after signing in, and can change nothing at the others. None ticked: any branch.',
              options: [for (final b in branches) ('${b['id']}', '${b['name']}')]),
        if (branches.length > 1) FormFieldSpec('branchId', 'Home branch', kind: FieldKind.choice, options: [('', 'Any branch'), for (final b in branches) ('${b['id']}', '${b['name']}')]),
        if (u == null) const FormFieldSpec('password', 'Password (10+ characters)', kind: FieldKind.password, required: true),
      ]);
      if (v == null) return;
      // the first role is not listed twice, and the home branch is one they work at
      if (v['roles'] case final List<Object?> more) v['roles'] = [for (final r in more) if (r != v['role']) r];
      if (v['branchIds'] case final List<Object?> at when at.isNotEmpty && '${v['branchId'] ?? ''}'.isNotEmpty && !at.contains(v['branchId'])) v['branchId'] = at.first;
      final whole = {...v}, pw = '${v.remove('password') ?? ''}';
      if ('${v['phone'] ?? ''}'.trim().isNotEmpty && normalizePhone('${v['phone']}').length < 12 && context.mounted) {
        say(context, 'Check the phone number. It should look like 0772 123 456.', error: true);
      }
      try {
        await saveUser(ref.read(recordStoreProvider), {...?u, ...v}, password: pw.isEmpty ? null : pw, others: users, by: await _by(), roleName: roleName(roleKey({...?u, ...v})), branch: _branch);
        if (context.mounted) say(context, u == null ? '${v['name']} can now sign in' : 'User saved');
      } on UserProblem catch (e) {
        if (!context.mounted) return;
        say(context, e.message, error: true);
        await edit(u, whole); // what was typed stays
      }
    }

    Future<void> password(Map<String, Object?> u) async {
      final v = await editRecord(context, title: 'New password for ${u['name']}', save: 'Set password', fields: const [FormFieldSpec('password', 'New password (10+ characters)', kind: FieldKind.password, required: true, validate: _long)]);
      if (v == null) return;
      try {
        await resetPassword(ref.read(recordStoreProvider), u, '${v['password']}', by: await _by(), branch: _branch);
        if (context.mounted) say(context, 'Password updated: they are signed out on their other devices. Tell them their new password.');
      } on UserProblem catch (e) {
        if (context.mounted) say(context, e.message, error: true);
      }
    }

    Future<void> resetTwoStep(Map<String, Object?> u) async {
      if (!await confirmAction(context, 'Switch off two-step sign-in for ${u['name']}?', 'Only if they lost their phone. They sign in with the password and can set it up again.', 'Switch off')) return;
      try {
        await ref.read(cloudApiProvider).post('/api/2fa/reset', {'uid': u['id']});
        if (context.mounted) say(context, 'Two-step sign-in switched off for ${u['name']}');
      } catch (e) {
        if (context.mounted) say(context, '$e'.replaceFirst('Exception: ', ''), error: true);
      }
    }

    // 2026-11 audit (src/pages/Users.jsx): end every sign-in of a staff member (a lost phone, someone who left); their account stays
    Future<void> signOutEverywhere(Map<String, Object?> u) async {
      if (!await confirmAction(context, 'Sign ${u['name']} out on every device?',
          'Every phone, computer and browser signed in as them needs their password again. A till that syncs as them stops syncing until someone signs in on it with the internet; nothing on it is lost.',
          'Sign out everywhere')) {
        return;
      }
      try {
        await ref.read(cloudApiProvider).post('/api/sessions/end', {'uid': u['id']}, timeout: const Duration(seconds: 15));
        if (context.mounted) say(context, '${u['name']} is signed out on every device');
      } catch (e) {
        if (context.mounted) say(context, '$e'.replaceFirst('Exception: ', ''), error: true);
      }
    }

    Future<void> editRole(Role? r, {bool copy = false}) async {
      final isNew = r == null || copy;
      final chosen = {...?r?.permissions};
      final name = TextEditingController(text: copy ? '${r!.name} (copy)' : r?.name ?? '');
      final maxDisc = TextEditingController(text: r?.raw['maxDiscount'] == null ? '' : '${r!.raw['maxDiscount']}');
      final ok = await showAppDialog<bool>(
        context: context,
        builder: (c) => StatefulBuilder(
          builder: (c, set) => AlertDialog(
            title: Text(isNew ? 'New role' : 'Permissions – ${r.name}'),
            content: SizedBox(
              // as wide as the screen allows, with the groups side by side (1.63.1)
              width: 1440,
              // room for the first field's raised label
              child: ListView(shrinkWrap: true, padding: const EdgeInsets.only(top: 8), children: [
                TextField(key: const Key('role-name'), controller: name, enabled: isNew || !r.builtIn, decoration: const InputDecoration(labelText: 'Role name', hintText: 'e.g. Store keeper')),
                const SizedBox(height: 12),
                TextField(key: const Key('role-max-discount'), controller: maxDisc, keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Largest discount this role may give (% of the sale)', hintText: 'empty = no limit')),
                const SizedBox(height: 8),
                LayoutBuilder(builder: (c, box) {
                  final n = ((box.maxWidth + 16) / (280 + 16)).floor().clamp(1, permissionGroups.length);
                  return Wrap(spacing: 16, runSpacing: 8, children: [
                  for (final (group, list) in permissionGroups)
                    SizedBox(
                      width: ((box.maxWidth - 16 * (n - 1)) / n).floorToDouble(),
                      child: Card(
                        child: Padding(
                          padding: const EdgeInsets.all(8),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Row(children: [
                              Expanded(child: Text(group, style: const TextStyle(fontWeight: FontWeight.w700))),
                              TextButton(onPressed: () => set(() {
                                final all = list.every((x) => chosen.contains(x.$1));
                                for (final (k, _) in list) {
                                  all ? chosen.remove(k) : chosen.add(k);
                                }
                              }), child: Text(list.every((x) => chosen.contains(x.$1)) ? 'None' : 'All')),
                            ]),
                            for (final (k, label) in list)
                              CheckboxListTile(dense: true, contentPadding: EdgeInsets.zero, value: chosen.contains(k), title: Text(label),
                                  onChanged: (on) => set(() => on == true ? chosen.add(k) : chosen.remove(k))),
                          ]),
                        ),
                      ),
                    ),
                  ]);
                }),
              ]),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
              FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Save role')),
            ],
          ),
        ),
      );
      if (ok != true) return;
      try {
        await saveRole(ref.read(recordStoreProvider), id: isNew ? null : r.id, name: name.text, permissions: [for (final (_, list) in permissionGroups) for (final (k, _) in list) if (chosen.contains(k)) k],
            by: await _by(), existingIds: {for (final x in roles) x.id}, maxDiscount: double.tryParse(maxDisc.text.trim()), branch: _branch);
        if (context.mounted) say(context, 'Role saved. It applies on every device after the next sync.');
      } on UserProblem catch (e) {
        if (context.mounted) say(context, e.message, error: true);
      }
    }

    // everything but Edit sits under the three dots, as today
    List<(String, IconData, VoidCallback)> menu(Map<String, Object?> u) {
      final other = u['id'] != me?.userId, may = !adminRow(u) || me?.role == 'admin', off = u['disabled'] == true || u['active'] == false, store = ref.read(recordStoreProvider);
      return [
        if (!adminRow(u)) ('Password', Icons.key_outlined, () => password(u)),
        if (other && !adminRow(u))
          (off ? 'Enable' : 'Disable', off ? Icons.check_circle_outline : Icons.block, () async => setDisabled(store, u, !off, by: await _by(), branch: _branch)),
        if (other && may && (me?.token.startsWith('u.') ?? false)) ('Sign out on every device', Icons.logout, () => signOutEverywhere(u)),
        if (u['twoFactor'] == true && other && may) ('Reset two-step sign-in (lost phone)', Icons.phonelink_erase, () => resetTwoStep(u)),
        if (other && !adminRow(u))
          ('Delete', Icons.delete_outline, () async {
            if (!await confirmAction(context, 'Delete ${u['name']}?', 'They will no longer be able to sign in on any device. Their past sales stay in the records.', 'Delete user')) return;
            await deleteUser(store, u, by: await _by(), branch: _branch);
          }),
      ];
    }

    // every switch is available to every role, and only an administrator turns them on or off (the cloud refuses others)
    final rolesAdmin = me?.role == 'admin';
    bool off(Map<String, Object?> u) => u['disabled'] == true || u['active'] == false;
    List<Widget> acts(Map<String, Object?> u) => [
                          if (adminRow(u)) Text('Managed by RxPOS provider', style: th.textTheme.bodySmall) else TextButton(onPressed: () => edit(u), child: const Text('Edit')),
                          if (menu(u) case final items when items.isNotEmpty)
                            PopupMenuButton<VoidCallback>(
                              key: Key('user-more-${u['id']}'),
                              tooltip: 'More actions for ${u['name']}',
                              onSelected: (run) => run(),
                              itemBuilder: (_) => [
                                for (final (label, icon, run) in items)
                                  PopupMenuItem(value: run, child: Row(children: [Icon(icon, size: 20, color: label == 'Delete' ? th.colorScheme.error : null), const SizedBox(width: 12), Flexible(child: Text(label))])),
                              ],
                            ),
    ];
    return PageFrame(
      title: 'Users & Roles',
      subtitle: 'Who can sign in, and what they can do',
      actions: [
        if (_tab == 'users') FilledButton.icon(onPressed: () => edit(null), icon: const Icon(Icons.person_add_alt), label: const Text('Add user'))
        else if (rolesAdmin) FilledButton.icon(onPressed: () => editRole(null), icon: const Icon(Icons.add), label: const Text('New role')),
      ],
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Align(
          alignment: Alignment.centerLeft,
          child: SegmentedButton<String>(
            segments: [ButtonSegment(value: 'users', label: Text('Users (${users.length})')), ButtonSegment(value: 'roles', label: Text('Roles & permissions (${roles.length})'))],
            selected: {_tab},
            onSelectionChanged: (v) => setState(() => _tab = v.first),
          ),
        ),
        const SizedBox(height: 8),
        Expanded(
          child: _tab == 'users'
              ? TableOrList(
                  table: (_) => SingleChildScrollView(
                    child: RecordTable<Map<String, Object?>>(
                      id: 'users', rows: users, currency: '', rowKey: (u) => Key('user-${u['id']}'), dim: off, actions: acts, actionsWidth: 170,
                      cols: [
                        RecordCol('name', 'Name', (u) => '${u['name']}', flex: 2, cell: (u) => Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                              Text('${u['name']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                              if (u['id'] == me?.userId) const Chip(label: Text('you'), visualDensity: VisualDensity.compact),
                              if (u['twoFactor'] == true) const Chip(label: Text('2-step'), visualDensity: VisualDensity.compact),
                            ])),
                        RecordCol('email', 'Email', (u) => '${u['email'] ?? ''}', flex: 2, dropEmpty: true),
                        RecordCol('phone', 'Phone / WhatsApp', (u) => [
                              '${u['phone'] ?? ''}'.isEmpty ? '—' : '${u['phone']}', if ('${u['whatsapp'] ?? ''}'.isNotEmpty && u['whatsapp'] != u['phone']) 'WA ${u['whatsapp']}',
                            ].join('\n')),
                        RecordCol('role', 'Role', (u) => roleName(roleKey(u))),
                        if (branches.length > 1) RecordCol('branch', 'Branch', (u) => worksAt(u)),
                        RecordCol('status', 'Status', (u) => off(u) ? 'Disabled' : 'Active'),
                      ],
                    ),
                  ),
                  list: (_) => ListView(children: [
                  if (users.isEmpty) const Padding(padding: EdgeInsets.all(16), child: Text('No staff accounts yet. Add each person who uses RxPOS, so their sales and changes carry their name.')),
                  for (final u in users)
                    Opacity(
                      opacity: u['disabled'] == true || u['active'] == false ? .55 : 1,
                      child: SwipeOpen(left: adminRow(u) ? null : ('Edit', () => edit(u)), child: ListTile(
                        title: Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                          Text('${u['name']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                          if (u['id'] == me?.userId) const Chip(label: Text('you'), visualDensity: VisualDensity.compact),
                          if (u['twoFactor'] == true) const Chip(label: Text('2-step'), visualDensity: VisualDensity.compact),
                          Chip(label: Text(roleName(roleKey(u))), visualDensity: VisualDensity.compact),
                        ]),
                        subtitle: Text([
                          u['email'], if ('${u['username'] ?? ''}'.isNotEmpty) '@${u['username']}', u['phone'],
                          if ('${u['whatsapp'] ?? ''}'.isNotEmpty && u['whatsapp'] != u['phone']) 'WA ${u['whatsapp']}',
                          if (branches.length > 1) worksAt(u),
                          u['disabled'] == true || u['active'] == false ? 'Disabled' : 'Active',
                        ].where((x) => x != null && '$x'.isNotEmpty).join(' · ')),
                        trailing: Row(mainAxisSize: MainAxisSize.min, children: acts(u)),
                      )),
                    ),
                ]))
              : ListView(children: [
                  if (rolesAdmin && roleIdeas.any((x) => !roles.any((r) => r.id == x.id)))
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                        const Text('Ready-made roles:'),
                        for (final x in roleIdeas)
                          if (!roles.any((r) => r.id == x.id))
                            ActionChip(
                              key: Key('role-idea-${x.id}'),
                              avatar: const Icon(Icons.add, size: 16),
                              label: Text(x.name),
                              tooltip: roleWords[x.id],
                              onPressed: () async {
                                if (!await confirmAction(context, 'Add the ${x.name} role?', '${roleWords[x.id]}. You can change what it may do at any time.', 'Add role')) return;
                                try {
                                  await saveRole(ref.read(recordStoreProvider), name: x.name, permissions: x.permissions, by: await _by(), existingIds: {for (final r in roles) r.id}, branch: _branch);
                                  if (context.mounted) say(context, '${x.name} added');
                                } on UserProblem catch (e) {
                                  if (context.mounted) say(context, e.message, error: true);
                                }
                              },
                            ),
                      ]),
                    ),
                  Wrap(spacing: 12, runSpacing: 12, children: [
                    for (final r in roles)
                      () {
                        final saved = roleRows.where((x) => x['id'] == r.id).firstOrNull;
                        return SizedBox(
                        width: 320,
                        child: Card(
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Row(children: [
                                Expanded(child: Text(r.name, style: th.textTheme.titleMedium)),
                                if (r.builtIn) const Chip(label: Text('built-in'), visualDensity: VisualDensity.compact),
                              ]),
                              Text('${r.id == 'admin' ? 'Everything, always.' : '${r.permissions.length} permissions${r.raw['maxDiscount'] == null ? '' : ' · discounts up to ${r.raw['maxDiscount']}%'}'} · ${users.where((u) => roleIds(roleKey(u)).contains(r.id)).length} ${users.where((u) => roleIds(roleKey(u)).contains(r.id)).length == 1 ? 'user' : 'users'}', style: th.textTheme.bodySmall),
                              if (rolesAdmin && r.builtIn && r.id != 'admin' && num0(saved?['permsVersion']) < 2 && saved != null && !setEquals(r.permissions.toSet(), defaultRoles.firstWhere((x) => x.id == r.id).permissions.toSet()))
                                Text('Saved before the roles review of 30 Nov 2026. The new default for ${r.name} is tighter; Reset to default applies it.', style: TextStyle(color: context.tones.warn)),
                              if (roleWords[r.id] case final w?) Text(w, style: th.textTheme.bodySmall),
                              if (!rolesAdmin) Text('Only an administrator changes roles.', style: th.textTheme.bodySmall),
                              if (rolesAdmin) Wrap(spacing: 4, children: [
                                if (r.id != 'admin') TextButton(onPressed: () => editRole(r), child: const Text('Edit permissions')),
                                IconButton(tooltip: 'Copy as a new role', icon: const Icon(Icons.copy, size: 18), onPressed: () => editRole(r, copy: true)),
                                if (!r.builtIn)
                                  IconButton(tooltip: 'Delete role', icon: Icon(Icons.delete_outline, color: th.colorScheme.error), onPressed: () async {
                                    if (!await confirmAction(context, 'Delete the ${r.name} role?', 'Nobody has it any more.', 'Delete')) return;
                                    try {
                                      await deleteRole(ref.read(recordStoreProvider), r.id, r.name, users: users, by: await _by(), branch: _branch);
                                    } on UserProblem catch (e) {
                                      if (context.mounted) say(context, e.message, error: true);
                                    }
                                  }),
                                if (r.builtIn && r.id != 'admin' && saved != null)
                                  TextButton(onPressed: () async {
                                    await resetRole(ref.read(recordStoreProvider), defaultRoles.firstWhere((x) => x.id == r.id), by: await _by(), branch: _branch);
                                    if (context.mounted) say(context, '${r.name} is back to its default');
                                  }, child: const Text('Reset to default')),
                              ]),
                            ]),
                          ),
                        ),
                      );
                      }(),
                  ]),
                ]),
        ),
      ]),
    );
  }
}
