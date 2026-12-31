// When something breaks (src/main.jsx ErrorBoundary): "Something went wrong", the data is safe on this device, Reload
// RxPOS, or download a copy of everything on this device as a last-resort rescue. The error goes to the crash reports.
import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/not_saved.dart';
import '../data/tables.dart';
import '../data/record_store.dart';
import '../presentation/export.dart';
import 'crash_reports.dart';
import '../../features/auth/application/session_controller.dart' show sessionControllerProvider;
import '../router/app_router.dart' show appRouterProvider;

/// The error the app stopped on (null while all is well); [appRestartProvider] counts reloads.
class AppCrash extends Notifier<Object?> {
  @override
  Object? build() => null;
  /// true when the menu itself can't be drawn either, or there is none (signing in): the whole screen says so
  bool whole = false;
  /// pages guarded by a [CrashGuard] on the screen, and whether its card is already drawn
  int guards = 0;
  bool shown = false;
  void crashed(Object e) {
    whole = whole || guards == 0 || shown;
    state = e;
  }

  /// the page again, the menu and what is open beside it as they are
  void again() {
    whole = shown = false;
    state = null;
  }

  void reload() {
    whole = shown = false;
    state = null;
    ref.read(appRestartProvider.notifier).bump();
  }
}

final appCrashProvider = NotifierProvider<AppCrash, Object?>(AppCrash.new);

class AppRestart extends Notifier<int> {
  @override
  int build() => 0;
  void bump() => state++;
}

final appRestartProvider = NotifierProvider<AppRestart, int>(AppRestart.new);

/// A page that breaks doesn't take the menu with it: its place says so, the other pages still open (1.50)
class CrashGuard extends ConsumerStatefulWidget {
  const CrashGuard({super.key, required this.location, required this.child});
  final String location;
  final Widget child;
  @override
  ConsumerState<CrashGuard> createState() => _CrashGuardState();
}

class _CrashGuardState extends ConsumerState<CrashGuard> {
  late final AppCrash _crash = ref.read(appCrashProvider.notifier);

  @override
  void initState() {
    super.initState();
    _crash.guards++;
  }

  @override
  void dispose() {
    _crash.guards--;
    super.dispose();
  }

  @override
  void didUpdateWidget(CrashGuard old) {
    super.didUpdateWidget(old);
    // another page: try it
    if (old.location != widget.location && ref.read(appCrashProvider) != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _crash.again();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final e = ref.watch(appCrashProvider);
    if (e == null) return widget.child;
    WidgetsBinding.instance.addPostFrameCallback((_) => _crash.shown = mounted && ref.read(appCrashProvider) != null);
    return CrashScreen(error: e, page: true);
  }
}

/// A save that failed on a page that does not say so itself is said here: nobody goes on thinking it was saved.
void sayNotSaved(Object e) {
  final bar = appMessages.currentState;
  if (e is! NotSaved || bar == null) return;
  bar
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(e.message), backgroundColor: Theme.of(bar.context).colorScheme.error));
}

/// Is this framework error one that breaks a screen (not a layout warning)?
bool breaksTheScreen(FlutterErrorDetails d) => d.library == 'widgets library' && !'${d.exception}'.contains('overflowed');

/// The app's message bar, for what no page is waiting for.
final appMessages = GlobalKey<ScaffoldMessengerState>();

/// Wire the app's error hooks: every uncaught error is reported; one that breaks a screen shows [CrashScreen].
void watchErrors(ProviderContainer c) {
  final previous = FlutterError.onError;
  FlutterError.onError = (d) {
    previous?.call(d);
    c.read(crashReportsProvider).report(d.exception, d.stack, breaksTheScreen(d) ? 'crash' : 'error');
    if (breaksTheScreen(d)) c.read(appCrashProvider.notifier).crashed(d.exception);
  };
  WidgetsBinding.instance.platformDispatcher.onError = (e, st) {
    c.read(crashReportsProvider).report(e, st, 'promise');
    sayNotSaved(e);
    return true;
  };
}

/// Everything on this device as JSON: {table: [records]} (src/main.jsx exportData).
Future<String> rescueJson(RecordStore store) async {
  final out = <String, Object?>{};
  for (final t in recordTables) {
    out[t] = await store.rows(t);
  }
  out['settings'] = await store.settingsRecord();
  return jsonEncode(out);
}

class CrashScreen extends ConsumerWidget {
  const CrashScreen({super.key, required this.error, this.page = false});
  final Object error;
  /// in a page's place, with the menu still there
  final bool page;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context);
    return Scaffold(
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              // E10 (as src/main.jsx ErrorBoundary): said plainly, with Try again, the dashboard and Send report
              Text('Something went wrong on this page', style: t.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              Text('Nothing you saved is lost: your sales and stock are kept on this device. ${page ? 'The other pages still work: open one from the menu, or try this one again.' : 'Try the page again, or go back to the dashboard.'}'),
              const SizedBox(height: 16),
              Wrap(spacing: 12, runSpacing: 8, children: [
                FilledButton.icon(onPressed: () => page ? ref.read(appCrashProvider.notifier).again() : ref.read(appCrashProvider.notifier).reload(), icon: const Icon(Icons.refresh), label: const Text('Try again')),
                OutlinedButton.icon(
                  onPressed: () {
                    final crash = ref.read(appCrashProvider.notifier), router = ref.read(appRouterProvider);
                    page ? crash.again() : crash.reload();
                    WidgetsBinding.instance.addPostFrameCallback((_) => router.go('/'));
                  },
                  icon: const Icon(Icons.dashboard_outlined),
                  label: const Text('Go to the dashboard'),
                ),
                const _SendReport(),
              ]),
              const SizedBox(height: 12),
              ExpansionTile(
                tilePadding: EdgeInsets.zero,
                title: Text('Details for support', style: t.textTheme.bodySmall),
                children: [
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: t.colorScheme.surfaceContainerHigh, borderRadius: BorderRadius.circular(8)),
                    child: SelectableText(scrub(error, 300), style: const TextStyle(fontFamily: 'monospace')),
                  ),
                  const SizedBox(height: 8),
                  // everything on this device: for an administrator only
                  if (ref.watch(sessionControllerProvider).value?.role == 'admin') Align(
                    alignment: Alignment.centerLeft,
                    child: OutlinedButton.icon(
                      onPressed: () async {
                        final messenger = ScaffoldMessenger.of(context);
                        final f = await saveDownload('rxpos-rescue.json', utf8.encode(await rescueJson(ref.read(recordStoreProvider))));
                        messenger.showSnackBar(SnackBar(content: Text('Saved ${f.path}')));
                      },
                      icon: const Icon(Icons.download),
                      label: const Text('Download my data'),
                    ),
                  ),
                ],
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Send report: the crash, again, with this person's go-ahead (it was already queued when it happened)
class _SendReport extends ConsumerStatefulWidget {
  const _SendReport();
  @override
  ConsumerState<_SendReport> createState() => _SendReportState();
}

class _SendReportState extends ConsumerState<_SendReport> {
  bool _sent = false;
  @override
  Widget build(BuildContext context) => OutlinedButton.icon(
        key: const Key('send-report'),
        onPressed: _sent
            ? null
            : () {
                final e = ref.read(appCrashProvider);
                if (e != null) ref.read(crashReportsProvider).report(e, null, 'crash', true).ignore();
                setState(() => _sent = true);
              },
        icon: const Icon(Icons.send_outlined),
        label: Text(_sent ? 'Report sent, thank you' : 'Send report'),
      );
}
