// The first thing the app does: open the phone's encrypted data. When that works, the app runs with it; when it doesn't, a
// page says why, in place of an empty pharmacy.
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../presentation/test_mark.dart';
import 'app_database.dart';
import 'vault.dart';

class VaultGate extends StatefulWidget {
  const VaultGate({super.key, required this.vault, required this.app, this.onReady});
  final Future<Vault> Function() vault;
  final Widget app;

  /// Called once with the running app's providers (error reports are connected here).
  final void Function(ProviderContainer)? onReady;

  @override
  State<VaultGate> createState() => _VaultGateState();
}

class _VaultGateState extends State<VaultGate> with WidgetsBindingObserver {
  Vault? _vault;
  ProviderContainer? _container;
  VaultLocked? _locked;
  Timer? _copyTimer;
  bool _copying = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _open();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _copyTimer?.cancel();
    _container?.dispose();
    super.dispose();
  }

  Future<void> _open() async {
    try {
      final vault = _vault ??= await widget.vault();
      final db = AppDatabase(await vault.open());
      if (!mounted) {
        await db.close();
        return;
      }
      final container = ProviderContainer(overrides: [vaultProvider.overrideWithValue(vault), appDatabaseProvider.overrideWith((ref) {
        ref.onDispose(db.close);
        return db;
      })]);
      widget.onReady?.call(container);
      setState(() {
        _container = container;
        _locked = null;
      });
      // the day's copy: a minute after opening, then looked at every hour, and when the app comes back
      _copyTimer = Timer(const Duration(minutes: 1), () {
        _copy();
        _copyTimer = Timer.periodic(const Duration(hours: 1), (_) => _copy());
      });
    } catch (e) {
      if (mounted) setState(() => _locked = e is VaultLocked ? e : VaultLocked(VaultFault.storage, '${e.runtimeType}'));
    }
  }

  Future<void> _copy() async {
    final vault = _vault, container = _container;
    if (_copying || vault == null || container == null) return;
    _copying = true;
    String problem = '';
    try {
      await vault.dailyCopy();
    } catch (e) {
      problem = '${DateTime.now().toUtc().toIso8601String()} ${e is VaultLocked ? e : e.runtimeType}';
    } finally {
      _copying = false;
    }
    if (!mounted) return;
    try {
      await container.read(appDatabaseProvider).into(container.read(appDatabaseProvider).kv).insertOnConflictUpdate(KvCompanion.insert(k: copyProblemKey, v: problem));
    } catch (_) {} // shown on This device; the copy itself matters more than the note about it
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _copyTimer?.isActive == true && _container != null) unawaited(_copy());
  }

  @override
  Widget build(BuildContext context) {
    if (_container case final c?) return UncontrolledProviderScope(container: c, child: widget.app);
    final locked = _locked;
    if (locked == null) return const ColoredBox(color: Color(0xFF0F2A3D));
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'RxPOS Test',
      builder: (context, child) => TestMark(detail: 'RxPOS test app', child: child!),
      home: VaultLockedScreen(
        locked: locked,
        copies: _vault?.copies() ?? const [],
        retry: _open,
        useCopy: (c) async {
          await _vault!.useCopy(c);
          await _open();
        },
        startAgain: () async {
          _vault!.startAgain();
          await _open();
        },
      ),
    );
  }
}

/// The open database file and its copies (null in tests that open their own database).
final vaultProvider = Provider<Vault?>((_) => null);

/// The kv entry with the last problem making a daily copy ('' when the last one went well).
const copyProblemKey = 'copy-problem';

/// Why the data can't be opened, and what can be done about it.
class VaultLockedScreen extends StatefulWidget {
  const VaultLockedScreen({super.key, required this.locked, required this.copies, required this.retry, required this.useCopy, required this.startAgain});
  final VaultLocked locked;
  final List<VaultCopy> copies;
  final Future<void> Function() retry, startAgain;
  final Future<void> Function(VaultCopy) useCopy;

  @override
  State<VaultLockedScreen> createState() => _VaultLockedScreenState();
}

class _VaultLockedScreenState extends State<VaultLockedScreen> {
  bool _busy = false;
  String _problem = '';

  Future<void> _do(Future<void> Function() work) async {
    setState(() => _busy = true);
    try {
      await work();
    } catch (e) {
      _problem = e is VaultLocked ? e.message : 'That did not work (${e.runtimeType}).';
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<bool> _sure(String title, String text, String yes) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(title),
          content: Text(text),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(yes)),
          ],
        ),
      ) ??
      false;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), l = widget.locked;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('RxPOS can\'t open this phone\'s data', style: t.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 12),
                Text(l.message),
                const SizedBox(height: 8),
                const Text('Nothing has been deleted. What this phone had already sent is safe in the cloud.'),
                const SizedBox(height: 20),
                FilledButton(key: const Key('vault-retry'), onPressed: _busy ? null : () => _do(widget.retry), child: const Text('Try again')),
                if (l.copiesHelp && widget.copies.isNotEmpty) ...[
                  const SizedBox(height: 24),
                  Text('Copies on this phone', style: t.textTheme.titleMedium),
                  const Text('Anything saved after the copy and not yet sent to the cloud is not in it.'),
                  const SizedBox(height: 8),
                  for (final c in widget.copies)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: OutlinedButton(
                        key: Key('vault-copy-${c.day}'),
                        onPressed: _busy
                            ? null
                            : () async {
                                if (await _sure('Open the copy from ${c.day}?', 'RxPOS goes back to how this phone was on ${c.day}, then downloads what is newer from the cloud. The damaged file is kept.', 'Open the copy')) {
                                  await _do(() => widget.useCopy(c));
                                }
                              },
                        child: Text('Open the copy from ${c.day}'),
                      ),
                    ),
                ],
                if (l.fault != VaultFault.keyUnreadable && l.fault != VaultFault.storage) ...[
                  const SizedBox(height: 24),
                  TextButton(
                    key: const Key('vault-again'),
                    onPressed: _busy
                        ? null
                        : () async {
                            if (await _sure('Set this phone up again?', 'You sign in again and the pharmacy is downloaded from the cloud. Sales on this phone that were not sent yet will not be there. The old file is kept, but it may never open.', 'Set up again')) {
                              await _do(widget.startAgain);
                            }
                          },
                    child: const Text('Set this phone up again'),
                  ),
                ],
                if (_problem.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_problem, style: TextStyle(color: t.colorScheme.error))),
                const SizedBox(height: 16),
                Text('For support: ${l.fault.name}${l.detail.isEmpty ? '' : ' · ${l.detail}'}', style: t.textTheme.bodySmall),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
