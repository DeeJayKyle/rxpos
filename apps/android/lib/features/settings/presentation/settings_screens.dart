
import 'printer_card.dart';
import '../../calls/data/phone_calls.dart';
import '../../calls/presentation/call_setup.dart';
import 'package:intl/intl.dart' show NumberFormat;
import 'package:material_ui/material_ui.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:rxpos/core/platform.dart';

import '../../../core/live/live_connection.dart';
import '../../../core/notify/os_notifications.dart';
import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/database/app_database.dart';
import '../../../core/database/vault.dart' show VaultCopy, copiesKept;
import '../../../core/database/vault_gate.dart' show copyProblemKey, vaultProvider;
import '../../../core/network/dio_client.dart' show requestDayProvider;
import '../../../core/network/files.dart';
import '../../../core/network/request_counter.dart' show slowFrom;
import '../../../core/presentation/widgets.dart';
import '../../../core/sound/sounds.dart';
import '../../../core/sync/sync_config.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../sync_status/application/sync_controller.dart';
import '../../../core/update/app_updates.dart';
import '../../auth/application/session_controller.dart' show sessionControllerProvider;
import '../../auth/presentation/account_menu.dart' show AccountCard;
import 'keyboard_settings.dart';
import '../../../widgets/ai_system_doctor_card.dart';

final _thousands = NumberFormat.decimalPattern('en');

/// This device (src/pages/Device.jsx): its branch and look, sync & storage (waiting changes, refused changes, ready to
/// work offline, download everything again), text size and rotation, the date format, and notification sounds.
class DeviceScreen extends ConsumerStatefulWidget {
  const DeviceScreen({super.key});
  @override
  ConsumerState<DeviceScreen> createState() => _DeviceScreenState();
}

class _DeviceScreenState extends ConsumerState<DeviceScreen> {
  int _tick = 0;
  bool _busy = false;

  Widget _section(String title, IconData icon, List<Widget> children) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [Icon(icon, size: 18), const SizedBox(width: 8), Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium))]),
            const SizedBox(height: 8),
            ...children,
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    final branch = ref.watch(deviceBranchProvider).value;
    final sounds = SoundPrefs.parse(ref.watch(deviceValueProvider(soundPrefsKey)).value);
    final sync = ref.watch(syncControllerProvider);
    final db = ref.watch(appDatabaseProvider);
    final products = ref.watch(tableProvider('products')).value?.length ?? 0;
    Future<void> setSounds(SoundPrefs p) => ref.read(deviceValueProvider(soundPrefsKey).notifier).set(p.encode());
    final wide = MediaQuery.sizeOf(context).width >= 900;
    final cards = <Widget>[
      _section('This device', Icons.devices_outlined, [
        DropdownButtonFormField<String>(
          isExpanded: true,
          initialValue: branches.any((b) => b['id'] == branch) ? branch : null,
          decoration: const InputDecoration(labelText: 'Branch this device works as'),
          items: [for (final b in branches) DropdownMenuItem(value: '${b['id']}', child: Text('${b['name']}'))],
          onChanged: (v) => ref.read(deviceBranchProvider.notifier).set(v!),
        ),
        ListTile(
          key: const Key('appearance-open'),
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.palette_outlined),
          title: const Text('Appearance'),
          subtitle: const Text('Colours, text size, dates, the bottom bar'),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => context.go('/appearance'),
        ),
      ]),
      const AiSystemDoctorCard(),
      _section('Sync & storage', Icons.storage_outlined, [
        const Text('This app keeps the pharmacy on this device and works without internet; changes go to the cloud when it is reachable.'),
        const SizedBox(height: 8),
        FutureBuilder(
          key: ValueKey('facts-$_tick-${sync.pending}-${sync.lastSync}'),
          future: Future.wait([db.select(db.outbox).get(), db.select(db.rejectedOps).get(), SyncConfig.load(db)]),
          builder: (_, snap) {
            final d = snap.data;
            if (d == null) return const SizedBox.shrink();
            final pending = (d[0] as List).length;
            final rejected = (d[1] as List<RejectedRow>);
            final cfg = d[2] as SyncConfig;
            final data = cfg.lastSync != null && products > 0;
            return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('$pending change${pending == 1 ? '' : 's'} waiting for the cloud${cfg.lastSync == null ? '' : ' · last synced ${cfg.lastSync!.replaceFirst('T', ' ').split('.').first}'}'),
              Text('Device id: ${cfg.deviceId}', style: Theme.of(context).textTheme.bodySmall),
              if (rejected.isNotEmpty)
                Card(
                  color: Theme.of(context).colorScheme.errorContainer,
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${rejected.length} change${rejected.length == 1 ? ' was' : 's were'} refused by the cloud', style: const TextStyle(fontWeight: FontWeight.w700)),
                      const Text("They are kept here so nothing disappears silently. Usually the person who made them didn't have permission (ask an administrator to make the change), or the record was too large."),
                      for (final r in rejected.reversed.take(8)) Text('${r.t} · ${r.id} · ${r.at.replaceFirst('T', ' ').split('.').first} — ${r.reason ?? ''}', style: Theme.of(context).textTheme.bodySmall),
                      TextButton(
                        onPressed: () async {
                          if (!await confirmAction(context, 'Clear the refused changes?', 'Only clear them once someone has made them again with the right permission. They are not sent anywhere.', 'Clear')) return;
                          await db.delete(db.rejectedOps).go();
                          setState(() => _tick++);
                        },
                        child: const Text('Reviewed: clear the list'),
                      ),
                    ]),
                  ),
                ),
              const SizedBox(height: 8),
              Row(children: [
                Icon(data ? Icons.check_circle : Icons.warning_amber, size: 16, color: data ? context.tones.ok : context.tones.warn),
                const SizedBox(width: 6),
                Expanded(child: Text(data ? 'Ready to work offline' : 'Not ready to work offline yet', style: const TextStyle(fontWeight: FontWeight.w700))),
              ]),
              Text(data ? 'Pharmacy downloaded ($products medicines)' : 'Downloading the pharmacy… keep the internet on'),
              const Text('You stay signed in on this device, so it opens without the internet.'),
              const SizedBox(height: 4),
              Text("Without internet, sales, stock, prescriptions and reports keep working. Mobile Money requests, SMS, AI prescription reading, drug information look-ups and Google sign-in need the internet; a Mobile Money payment can still be recorded with the customer's transaction ID.",
                  style: Theme.of(context).textTheme.bodySmall),
            ]);
          },
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: _busy
              ? null
              : () async {
                  if (!await confirmAction(context, 'Download everything again?',
                      'This device downloads the whole pharmacy from the cloud again and adds anything it is missing. Nothing is deleted and unsent sales are sent first. It can take a few minutes and uses about as much data as the first download, so use Wi-Fi on a phone.',
                      'Download everything')) {
                    return;
                  }
                  setState(() => _busy = true);
                  final r = await ref.read(syncControllerProvider.notifier).downloadEverything();
                  if (!mounted) return;
                  setState(() => _busy = false);
                  say(this.context, r.error ?? 'Done: everything checked against the cloud');
                },
          icon: const Icon(Icons.cloud_download_outlined),
          label: const Text('Download everything again'),
        ),
      ]),
      _section('Requests to the cloud today', Icons.swap_vert, [
        Consumer(builder: (context, ref, _) {
          final d = ref.watch(requestDayProvider).value;
          if (d == null) return const SizedBox.shrink();
          final kinds = d.counts.entries.toList()..sort((a, b) => b.value.compareTo(a.value));
          return Column(key: const Key('requests-today'), crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${_thousands.format(d.total)} so far', style: const TextStyle(fontWeight: FontWeight.w700)),
            for (final e in kinds) Text('${e.key}: ${_thousands.format(e.value)}'),
            if (d.slowed)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text('Above ${_thousands.format(slowFrom)} today, so this phone looks for changes once a minute until tomorrow. Sales are still sent at once.', style: TextStyle(color: context.tones.warn)),
              ),
            const SizedBox(height: 6),
            Text(d.problem.isEmpty ? 'No request failed today' : 'Last problem: ${d.problem}', style: Theme.of(context).textTheme.bodySmall),
          ]);
        }),
      ]),
      _section('Copies on this phone', Icons.history, [
        FutureBuilder(
          future: (db.select(db.kv)..where((x) => x.k.equals(copyProblemKey))).getSingleOrNull(),
          builder: (context, snap) {
            final copies = ref.watch(vaultProvider)?.copies() ?? const <VaultCopy>[], problem = snap.data?.v ?? '';
            return Column(key: const Key('phone-copies'), crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(copies.isEmpty ? 'No copy yet: the first is made a minute after the app opens' : '${copies.length} encrypted ${copies.length == 1 ? 'copy' : 'copies'}, newest ${copies.first.day}'),
              Text('One a day, the last $copiesKept are kept. If the data can\'t be opened, RxPOS offers them.', style: Theme.of(context).textTheme.bodySmall),
              if (problem.isNotEmpty) Text('The last copy failed: $problem', style: TextStyle(color: context.tones.danger)),
            ]);
          },
        ),
      ]),
      _section('Notification sounds', Icons.volume_up_outlined, [
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          title: const Text('Play sounds on this device'),
          value: sounds.on,
          onChanged: (v) => setSounds(sounds.copyWith(on: v)),
        ),
        Text('Volume · ${(sounds.volume * 100).round()}%'),
        Slider(
          min: 0,
          max: 1,
          divisions: 20,
          value: sounds.volume,
          onChanged: sounds.on ? (v) => setSounds(sounds.copyWith(volume: v)) : null,
          onChangeEnd: (_) => ref.read(soundsProvider).play('message'),
        ),
        for (final (kind, label, _) in soundKinds)
          Row(children: [
            Expanded(child: Text('$label${sounds.toneFor(kind) == 'custom' ? ' · ${sounds.names[kind] ?? 'your file'}' : ''}')),
            // beside the name on a phone too: the tone's name is shortened rather than pushed off the screen
            Flexible(child: DropdownButton<String>(
              key: Key('sound-$kind'),
              isExpanded: true,
              value: sounds.toneFor(kind),
              onChanged: !sounds.on
                  ? null
                  : (tone) async {
                      if (tone == null) return;
                      if (tone == 'custom' && onWeb) {
                        if (context.mounted) say(context, 'Your own sound files work in the installed app; in the browser, choose one of the tones');
                        return;
                      }
                      if (tone == 'custom') {
                        final fs = await pickFiles(extensions: const ['mp3', 'wav', 'ogg', 'm4a'], multiple: false);
                        if (fs.isEmpty) return;
                        if (fs.first.bytes.length > 1500000) {
                          if (context.mounted) say(context, 'Choose a sound under 1.5 MB (a short clip works best)');
                          return;
                        }
                        await (await Sounds.customFile(kind)).writeAsBytes(fs.first.bytes, flush: true);
                        await setSounds(sounds.copyWith(tones: {...sounds.tones, kind: 'custom'}, names: {...sounds.names, kind: fs.first.name}));
                        await ref.read(soundsProvider).play(kind, tone: 'custom');
                        if (context.mounted) say(context, '"${fs.first.name}" will play for ${label.toLowerCase()}');
                        return;
                      }
                      await setSounds(sounds.copyWith(tones: {...sounds.tones, kind: tone}));
                      if (tone != 'off') await ref.read(soundsProvider).play(kind, tone: tone);
                    },
              items: [
                for (final e in tones.entries.where((e) => e.key != 'ringback')) DropdownMenuItem(value: e.key, child: Text(e.value.$1)),
                DropdownMenuItem(value: 'custom', child: Text(sounds.toneFor(kind) == 'custom' ? 'My file (change…)' : 'My own file…')),
                const DropdownMenuItem(value: 'off', child: Text('Silent')),
              ],
            )),
            IconButton(
              tooltip: 'Play it',
              onPressed: !sounds.on || sounds.toneFor(kind) == 'off' ? null : () => ref.read(soundsProvider).play(kind, tone: sounds.toneFor(kind)),
              icon: const Icon(Icons.play_arrow),
            ),
          ]),
        Text('Your own sound can be any short MP3, WAV, OGG or M4A file under 1.5 MB.', style: Theme.of(context).textTheme.bodySmall),
      ]),
      _section('When RxPOS is in the background', Icons.notifications_active_outlined, [
        Text(onAndroid
            ? 'New messages, calls and stock alerts pop up in the phone’s notification shade, with the unread count on the app icon.'
            : 'New messages, calls and stock alerts pop up in the corner of the screen.'),
        const SizedBox(height: 8),
        const _NotifyPermission(),
        if (onAndroid)
          SwitchListTile(
            key: const Key('badges'),
            contentPadding: EdgeInsets.zero,
            title: const Text('Show the unread count on the app icon'),
            value: ref.watch(deviceValueProvider(badgesKey)).value != '0',
            onChanged: (v) => ref.read(deviceValueProvider(badgesKey).notifier).set(v ? '1' : '0'),
          ),
      ]),
      _section('App version', Icons.info_outline, [
        FutureBuilder<PackageInfo>(
          future: PackageInfo.fromPlatform(),
          builder: (_, v) => Text(onWeb ? 'RxPOS 2.0.$webBuild (web, build $webBuild)' : v.data == null ? 'RxPOS' : 'RxPOS ${v.data!.version} (build ${v.data!.buildNumber})', key: const Key('app-version')),
        ),
        const SizedBox(height: 4),
        Text('Live connection: ${ref.watch(liveProvider).up ? 'on (changes from other devices arrive at once)' : 'off (syncing every few seconds instead)'}', key: const Key('live-state')),
        if (ref.watch(phoneCallsProvider).here && (ref.watch(sessionControllerProvider).value?.token ?? '').startsWith('u.'))
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(key: const Key('calls-again'), onPressed: () => setUpCalls(context, ref), icon: const Icon(Icons.phone_in_talk_outlined), label: const Text('Set up calls on this phone')),
          ),
        const SizedBox(height: 4),
        Text(updateText(ref.watch(appUpdaterProvider), ref.watch(updatePlatformProvider)), key: const Key('update-state')),
        if (ref.watch(updatePlatformProvider) != null)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              key: const Key('update-now'),
              onPressed: const {'checking', 'downloading'}.contains(ref.watch(appUpdaterProvider).status) ? null : () => ref.read(appUpdaterProvider.notifier).updateNow(),
              icon: const Icon(Icons.system_update_alt),
              label: Text(ref.watch(appUpdaterProvider).status == 'ready' ? 'Update now' : 'Check for updates'),
            ),
          ),
      ]),
      const PrinterCard(),
      _section('Keyboard', Icons.keyboard_outlined, const [KeyboardSettings()]),
    ];
    return PageFrame(
      title: 'This device',
      subtitle: 'Only changes this ${onAndroid ? 'phone or tablet' : 'computer'}. Everyone else keeps their own setup.',
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        // who is signed in, how they sign in on this device, and Log out
        if (ref.watch(sessionControllerProvider).value case final session?) ...[AccountCard(session: session), const SizedBox(height: 12)],
        wide
            ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Column(children: [for (var i = 0; i < cards.length; i += 2) cards[i]])),
                const SizedBox(width: 12),
                Expanded(child: Column(children: [for (var i = 1; i < cards.length; i += 2) cards[i]])),
              ])
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: cards),
      ]),
    );
  }
}

class _NotifyPermission extends ConsumerStatefulWidget {
  const _NotifyPermission();
  @override
  ConsumerState<_NotifyPermission> createState() => _NotifyPermissionState();
}

class _NotifyPermissionState extends ConsumerState<_NotifyPermission> {
  String? _perm;

  @override
  void initState() {
    super.initState();
    ref.read(osNotifyProvider).permission().then((p) {
      if (mounted) setState(() => _perm = p);
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_perm == 'granted') {
      return Row(key: Key('notify-allowed'), children: [Icon(Icons.check_circle, color: context.tones.ok, size: 18), SizedBox(width: 6), Flexible(child: Text('Notifications are allowed'))]);
    }
    return OutlinedButton.icon(
      key: const Key('notify-allow'),
      onPressed: _perm == null ? null : () async {
        final p = await ref.read(osNotifyProvider).ask();
        if (mounted) setState(() => _perm = p);
      },
      icon: const Icon(Icons.notifications_active_outlined),
      label: Text(_perm == 'denied' ? 'Notifications are blocked: allow them in the system settings' : 'Allow notifications'),
    );
  }
}
