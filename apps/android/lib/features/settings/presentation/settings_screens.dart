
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
import '../../auth/application/session_controller.dart' show authRepositoryProvider, sessionControllerProvider;
import '../../auth/presentation/account_menu.dart' show AccountCard;
import '../../auth/domain/offline_secrets.dart' show offlineDays;
import '../../../core/presentation/keymap.dart' show keymapKey;
import '../../../core/presentation/side_menu.dart' show navAllKey, navCollapsedKey, navRailKey;
import '../../../core/rules/show_date.dart' show showDate;
import '../../../core/rules/history_window.dart' show defaultHistoryMonths;
import '../../../core/speed/slow_net.dart';
import '../../../core/speed/speed_log.dart';
import '../../../core/theme/behaviour.dart';
import 'keyboard_settings.dart';
import 'settings_kit.dart';
import '../../../widgets/ai_system_doctor_card.dart';

final _thousands = NumberFormat.decimalPattern('en');

/// This device (src/pages/Device.jsx): its branch and look, sync & storage (waiting changes, refused changes, ready to
/// work offline, download everything again), text size and rotation, the date format, and notification sounds.
class DeviceScreen extends ConsumerStatefulWidget {
  const DeviceScreen({super.key, this.find = ''});
  /// a card or setting to scroll to (from the settings search)
  final String find;
  @override
  ConsumerState<DeviceScreen> createState() => _DeviceScreenState();
}

class _DeviceScreenState extends ConsumerState<DeviceScreen> {
  int _tick = 0;
  bool _busy = false;
  /// can this person sign in here without the internet?
  late final Future<bool> _offline = () async {
    final me = await ref.read(sessionControllerProvider.future);
    return me != null && await ref.read(authRepositoryProvider).secrets.hasOffline(me.tenant, me.userId);
  }();
  late String _find = widget.find.toLowerCase();

  /// Bring the card the search asked for into view, once
  void _show(BuildContext card) {
    _find = '';
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (card.mounted) Scrollable.ensureVisible(card, alignment: .1, duration: const Duration(milliseconds: 300));
    });
  }

  Widget _found(String title, Widget card) => _find.isEmpty || !title.toLowerCase().contains(_find)
      ? card
      : Builder(builder: (c) {
          _show(c);
          return card;
        });

  Widget _section(String title, IconData icon, List<Widget> children) => _found(title, Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [Icon(icon, size: 18), const SizedBox(width: 8), Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium))]),
            const SizedBox(height: 8),
            ...children,
          ]),
        ),
      ));

  /// Folded until it is needed, as today; open when a search asked for it
  Widget _fold(String title, IconData icon, List<Widget> children) => _found(title, Card(
        clipBehavior: Clip.antiAlias,
        child: ExpansionTile(
          key: PageStorageKey('device-fold-$title'),
          initiallyExpanded: widget.find.isNotEmpty && title.toLowerCase().contains(widget.find.toLowerCase()),
          shape: const Border(),
          collapsedShape: const Border(),
          leading: Icon(icon, size: 18),
          title: Text(title, style: Theme.of(context).textTheme.titleMedium),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          children: children,
        ),
      ));

  @override
  Widget build(BuildContext context) {
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    final branch = ref.watch(deviceBranchProvider).value;
    final sounds = SoundPrefs.parse(ref.watch(deviceValueProvider(soundPrefsKey)).value);
    final sync = ref.watch(syncControllerProvider);
    final db = ref.watch(appDatabaseProvider);
    final products = ref.watch(tableProvider('products')).value?.length ?? 0;
    Future<void> setSounds(SoundPrefs p) => ref.read(deviceValueProvider(soundPrefsKey).notifier).set(p.encode());
    final wide = MediaQuery.sizeOf(context).width >= 900, behaviour = ref.watch(behaviourProvider);
    final changedKeys = (ref.watch(deviceValueProvider(keymapKey)).value ?? '').length > 2;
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
        if (sync.clockSkew.abs() > const Duration(minutes: 2))
          Container(
            key: const Key('clock-wrong'),
            margin: const EdgeInsets.only(top: 8),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: context.tones.warn.withValues(alpha: .14), borderRadius: BorderRadius.circular(12)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text("This device's clock is ${(sync.clockSkew.inSeconds.abs() / 60).round()} minutes ${sync.clockSkew.isNegative ? 'behind' : 'ahead of'} the cloud",
                  style: const TextStyle(fontWeight: FontWeight.w700)),
              const Text("Changes are timed by this clock, so a clock that is behind can lose to older changes made on other devices. Set the date and time to automatic in this device's settings."),
            ]),
          ),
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
                      Text('${rejected.length} change${rejected.length == 1 ? ' was' : 's were'} not applied by the cloud', style: const TextStyle(fontWeight: FontWeight.w700)),
                      const Text("They are kept here so nothing disappears silently. Usually the person who made them didn't have permission (ask an administrator to make the change), the record was too large, or the cloud already had a newer copy (then the cloud's copy is now on this device, and the owner can see the version that was not applied under sale checks)."),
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
              FutureBuilder(
                future: _offline,
                builder: (_, s) => Text(s.data ?? false
                    ? 'You can sign in here offline for $offlineDays days after each online sign-in'
                    : 'Sign out and sign in once with the internet so you can sign in here offline'),
              ),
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
        if (sync.state != SyncState.signedOut) ...[const SizedBox(height: 14), const _HistoryKept()],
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
      _fold('Copies on this phone', Icons.history, [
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
      _fold('Notification sounds', Icons.volume_up_outlined, [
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
      _fold('When RxPOS is in the background', Icons.notifications_active_outlined, [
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
      _fold('App version', Icons.info_outline, [
        // asked only when the card is open
        Builder(builder: (_) => FutureBuilder<PackageInfo>(
          future: PackageInfo.fromPlatform(),
          builder: (_, v) => Text(onWeb ? 'RxPOS 2.0.$webBuild (web, build $webBuild)' : v.data == null ? 'RxPOS' : 'RxPOS ${v.data!.version} (build ${v.data!.buildNumber})', key: const Key('app-version')),
        )),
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
      _found('Receipt printer', const PrinterCard()),
      _fold('Speed', Icons.speed, const [_Speed()]),
      _fold('Keyboard shortcuts', Icons.keyboard_outlined, const [KeyboardSettings()]),
    ];
    return PageFrame(
      title: 'This device',
      subtitle: 'Only changes this ${onAndroid ? 'phone or tablet' : 'computer'}. Everyone else keeps their own setup.',
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        // who is signed in, how they sign in on this device, and Log out
        if (ref.watch(sessionControllerProvider).value case final session?) ...[AccountCard(session: session), const SizedBox(height: 12)],
        const SettingsSearch(),
        const SizedBox(height: 12),
        _found('Extras', QuickSwitches(
          label: 'Extras',
          quick: [
            ('Control Centre', 'A button in the top bar with quick switches and sync', Icons.tune, 'cc', behaviour.cc),
            ('App Library', 'Every page as app icons, opened from Control Centre', Icons.apps, 'library', behaviour.library),
            ('Home screen', 'The dashboard as widgets in three sizes, with a dock of pages', Icons.widgets_outlined, 'home', behaviour.home),
          ],
          onQuick: (k, on) => updateBehaviour(ref, (b) => switch (k) { 'cc' => b.copyWith(cc: on), 'home' => b.copyWith(home: on), _ => b.copyWith(library: on) }),
        )),
        wide
            ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Column(children: [for (var i = 0; i < cards.length; i += 2) cards[i]])),
                const SizedBox(width: 12),
                Expanded(child: Column(children: [for (var i = 1; i < cards.length; i += 2) cards[i]])),
              ])
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: cards),
        const SizedBox(height: 16),
        DangerZone([
          if (changedKeys)
            ('Reset all keyboard shortcuts', 'Every key back to the standard one', 'Put every key back as it was?', 'All the shortcuts you changed on this device go back to the standard keys.', 'Reset the keys',
              () async {
                await ref.read(deviceValueProvider(keymapKey).notifier).set(null);
                if (context.mounted) say(context, 'Every key is back to the standard one');
              }),
          ("Reset this device's layout", 'Text size, rotation, the menu and the dashboard back to standard', "Reset this device's layout?",
            'The text size, rotation, folded menu and your dashboard widgets go back to the standard ones on this device only. Nothing in the pharmacy is changed.', 'Reset the layout',
            () async {
              for (final k in const [zoomKey, rotationKey, navRailKey, navCollapsedKey, navAllKey, 'dash']) {
                await ref.read(deviceValueProvider(k).notifier).set(null);
              }
              if (context.mounted) say(context, "This device's layout is back to standard");
            }),
        ]),
      ]),
    );
  }
}

/// How much history this phone keeps (docs/SYNC-HISTORY-WINDOW.md): the rest stays in the cloud
class _HistoryKept extends ConsumerStatefulWidget {
  const _HistoryKept();
  @override
  ConsumerState<_HistoryKept> createState() => _HistoryKeptState();
}

class _HistoryKeptState extends ConsumerState<_HistoryKept> {
  @override
  Widget build(BuildContext context) {
    final sync = ref.watch(syncControllerProvider), db = ref.watch(appDatabaseProvider), usual = defaultHistoryMonths();
    return FutureBuilder(
      key: ValueKey('history-${sync.lastSync}-${sync.state}'),
      future: SyncConfig.load(db),
      builder: (context, snap) {
        final cfg = snap.data;
        if (cfg == null) return const SizedBox.shrink();
        final options = [(0, 'Everything'), (24, 'The last 24 months'), (12, 'The last 12 months'), (6, 'The last 6 months')];
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          DropdownButtonFormField<int>(
            key: ValueKey('history-kept-${cfg.monthsKept}'),
            initialValue: options.any((o) => o.$1 == cfg.monthsKept) ? cfg.monthsKept : null,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'History kept on this device', border: OutlineInputBorder(), isDense: true),
            items: [for (final (m, label) in options) DropdownMenuItem(value: m, child: Text('$label${m == usual ? ' (recommended${m == 6 ? ' for this phone' : ''})' : ''}', overflow: TextOverflow.ellipsis))],
            onChanged: sync.state == SyncState.syncing ? null : (v) => ref.read(syncControllerProvider.notifier).keepHistory(v!),
          ),
          const SizedBox(height: 4),
          Text(
              'Older sales, stock movements and payments stay in the cloud and are never deleted. Stock, debts and cash stay exact. Reports and Sales history fetch the older part from the cloud when your '
              'dates go back further (that needs the internet). Unpaid sales and purchases always stay on this device.${cfg.window.isEmpty ? '' : ' Keeping records from ${showDate(cfg.window)}.'}',
              style: Theme.of(context).textTheme.bodySmall),
        ]);
      },
    );
  }
}

/// How quickly this phone opened the app and its pages, its connection, and the slow-connection mode. Nothing is sent.
class _Speed extends ConsumerWidget {
  const _Speed();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final median = speedLog.median, slowest = speedLog.slowest, n = speedLog.pages.length, facts = ref.watch(netFactsProvider).value, slow = ref.watch(slowNetProvider);
    final pick = ref.watch(deviceValueProvider(slowNetKey)).value;
    return Column(key: const Key('speed'), crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('The app opened in ${speedText(speedLog.start)}'),
      Text(n == 0
          ? 'Open a few pages to see how quickly they open'
          : 'Pages open in about ${speedText(median)} ($n opened, ${speedVerdict(median)})${slowest!.ms > 1000 ? '; slowest ${slowest.to} ${speedText(slowest.ms)}' : ''}'),
      if (facts != null) Text('Connection: ${facts.text}'),
      const SizedBox(height: 10),
      DropdownButtonFormField<String>(
        key: const Key('slow-net'),
        initialValue: slowNetChoices.any((c) => c.$1 == pick) ? pick : 'auto',
        isExpanded: true,
        decoration: const InputDecoration(labelText: 'Slow connection', border: OutlineInputBorder(), isDense: true),
        items: [for (final (id, label) in slowNetChoices) DropdownMenuItem(value: id, child: Text(label, overflow: TextOverflow.ellipsis))],
        onChanged: (v) => ref.read(deviceValueProvider(slowNetKey).notifier).set(v),
      ),
      const SizedBox(height: 4),
      Text('${slow ? 'On now: ' : 'When on, '}medicine photos show their first letter, so the till and sync get the line. Sales, stock and sync work as usual.', style: Theme.of(context).textTheme.bodySmall),
    ]);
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
