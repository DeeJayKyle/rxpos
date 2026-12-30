import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/efris.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/show_date.dart';
import '../../auth/application/session_controller.dart';
import '../../sales_pos/application/momo_recovery.dart' show momoCloudProvider;

final efrisStatusProvider = FutureProvider.autoDispose<Rec>((ref) => ref.watch(cloudApiProvider).efrisStatus());

/// Settings → Receipts: URA EFRIS fiscal receipts (src/pages/Settings.tsx EfrisSettings). The TIN, device number and key
/// are kept in the cloud only; here the pharmacy switches it on and tests the connection.
class EfrisCard extends ConsumerStatefulWidget {
  const EfrisCard({super.key});
  @override
  ConsumerState<EfrisCard> createState() => _EfrisCardState();
}

class _EfrisCardState extends ConsumerState<EfrisCard> {
  bool _busy = false;

  Future<void> _run(Future<String?> Function() job) async {
    setState(() => _busy = true);
    try {
      final done = await job();
      if (mounted && done != null) say(context, done);
    } catch (e) {
      if (mounted) say(context, '$e'.replaceFirst('Exception: ', ''), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<String?> _toggle(bool on, String env) async {
    if (!on) {
      final sure = await confirmAction(context, 'Issue URA EFRIS fiscal receipts?',
          'From now on every sale is sent to URA${env == 'production' ? '' : ' (TEST environment)'} and gets a fiscal document number, verification code and QR code on its receipt. Refunds become credit notes, which URA approves.', 'Switch on');
      if (!sure) return null;
    }
    final store = ref.read(recordStoreProvider), who = ref.read(sessionControllerProvider).value?.userName ?? '', branch = await ref.read(deviceBranchProvider.future);
    await store.update((d) async {
      d.saveSettings({...await store.settingsRecord(), 'efrisOn': !on, if (!on) 'efrisFrom': d.now});
      d.audit(who, 'Settings changed', 'URA EFRIS ${on ? 'switched off' : 'switched on'}', branch);
    });
    return on ? 'URA EFRIS is off: new receipts are not fiscalised.' : 'URA EFRIS is on.';
  }

  @override
  Widget build(BuildContext context) {
    final cloud = ref.watch(momoCloudProvider), raw = ref.watch(settingsProvider).value?.raw ?? const <String, Object?>{}, on = efrisOn(raw), t = Theme.of(context);
    final status = cloud ? ref.watch(efrisStatusProvider) : null, st = status?.value, ready = truthy(st?['ready']), env = '${st?['env'] ?? ''}';
    return Card(
      key: const Key('efris-card'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [const Icon(Icons.receipt_long_outlined, size: 18), const SizedBox(width: 8), Expanded(child: Text('URA EFRIS fiscal receipts', style: t.textTheme.titleMedium))]),
          const SizedBox(height: 6),
          Text(
              'VAT-registered pharmacies must issue EFRIS e-receipts. With this on, the cloud sends each sale to URA and the receipt carries its fiscal document number (FDN), verification code and QR code. '
              'A sale made offline is fiscalised once the till is back online (reprint it from Sales). A refund becomes a credit note application to URA.',
              style: t.textTheme.bodySmall),
          const SizedBox(height: 8),
          Text(!cloud
              ? 'Connect this device to the RxPOS cloud first.'
              : status!.hasError
                  ? '${status.error}'.replaceFirst('Exception: ', '')
                  : st == null
                      ? 'Checking…'
                      : ready
                          ? 'Keys are set (${env == 'production' ? 'live URA EFRIS' : env == 'custom' ? 'offline enabler / custom address' : 'URA TEST environment'}).'
                          : "Not set up yet: your RxPOS provider adds the pharmacy's TIN, EFRIS device number and private key in the Owner console (Payments & keys)."),
          if (on) Text('On since ${showDateTime(raw['efrisFrom'])}.'),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, children: [
            FilledButton(onPressed: _busy || (!on && !ready) ? null : () => _run(() => _toggle(on, env)), child: Text(on ? 'Switch off' : 'Switch on')),
            OutlinedButton(
                onPressed: _busy || !ready
                    ? null
                    : () => _run(() async {
                          final r = await ref.read(cloudApiProvider).efrisTest();
                          return 'EFRIS answered (${r['env']}): the TIN, device number and key work. URA time ${r['serverTime']}.';
                        }),
                child: const Text('Test the connection')),
          ]),
        ]),
      ),
    );
  }
}
