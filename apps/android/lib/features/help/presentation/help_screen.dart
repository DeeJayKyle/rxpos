import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/presentation/widgets.dart';
import '../../auth/application/session_controller.dart';
import '../../extras/domain/extras.dart' show whatsappLink;
import '../../madeup/madeup.dart';
import '../domain/help_faq.dart';

const _guide = 'https://rxposug.com/#/learn/guide', _anyDesk = 'https://anydesk.com/en/downloads';
Future<void> _open(String url) => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);

/// Get help (src/pages/Help.tsx): RxPOS support on WhatsApp, by phone or email, AnyDesk, the common questions and what is
/// sent to outside services. The support details are the provider's own, read from the cloud and kept for offline use.
/// Nothing here sends pharmacy data: the message says who is writing and the version.
class HelpScreen extends ConsumerStatefulWidget {
  const HelpScreen({super.key});
  @override
  ConsumerState<HelpScreen> createState() => _HelpScreenState();
}

class _HelpScreenState extends ConsumerState<HelpScreen> {
  String _q = '', _version = '';

  @override
  void initState() {
    super.initState();
    _load().ignore();
  }

  Future<void> _load() async {
    final info = await PackageInfo.fromPlatform();
    if (!mounted) return;
    setState(() => _version = info.version);
    final kept = ref.read(deviceValueProvider('support').notifier);
    // the made-up pharmacy asks nothing of the cloud
    if ((await ref.read(sessionControllerProvider.future))?.madeUp ?? true) return;
    if (!mounted) return;
    final got = (await ref.read(cloudApiProvider).get('/api/support'))['support'];
    if (mounted && got is Map) await kept.set(jsonEncode(got));
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), small = t.textTheme.bodySmall;
    final name = ref.watch(settingsProvider).value?.name ?? '', user = ref.watch(sessionControllerProvider).value?.userName ?? '';
    var support = const <String, Object?>{};
    try {
      support = (jsonDecode(ref.watch(deviceValueProvider('support')).value ?? '{}') as Map).cast();
    } catch (_) {}
    String of(String k) => '${support[k] ?? ''}'.trim();
    final phone = intlPhone(of('phone')), email = of('email');
    String message([String extra = '']) => supportMessage(pharmacy: name, user: user, version: _version, extra: extra);
    final list = searchFaq(_q);

    Widget card(String title, IconData icon, List<Widget> children, {Key? key}) => Card(
          key: key,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [Icon(icon, size: 20), const SizedBox(width: 8), Expanded(child: Text(title, style: t.textTheme.titleMedium))]),
              const SizedBox(height: 8),
              ...children,
            ]),
          ),
        );
    Widget steps(List<(String, String)> items) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (final (a, b) in items)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text.rich(TextSpan(children: [TextSpan(text: '$a ', style: const TextStyle(fontWeight: FontWeight.w700)), TextSpan(text: b)])),
            ),
        ]);

    return PageFrame(
      title: 'Get help',
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        card('Talk to RxPOS support', Icons.support_agent, [
          if (phone.isEmpty && email.isEmpty)
            const Text('Your RxPOS provider has not added support details yet. Ask your administrator who to call.')
          else ...[
            if (of('hours').isNotEmpty) Text('Open ${of('hours')}', style: small),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 8, children: [
              if (phone.isNotEmpty) FilledButton.icon(key: const Key('help-whatsapp'), onPressed: () => _open(whatsappLink(phone, message())), icon: const Icon(Icons.chat_outlined), label: const Text('WhatsApp support')),
              if (phone.isNotEmpty) OutlinedButton.icon(onPressed: () => _open('tel:+$phone'), icon: const Icon(Icons.call_outlined), label: Text('Call +$phone')),
              if (email.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () => _open('mailto:$email?subject=${Uri.encodeComponent('RxPOS help: $name')}&body=${Uri.encodeComponent(message())}'),
                  icon: const Icon(Icons.mail_outlined),
                  label: Text(email),
                ),
            ]),
            const SizedBox(height: 8),
            Text('The message says only your name, your pharmacy and the RxPOS version. Add a photo of the screen if it helps.', style: small),
          ],
        ]),
        if (support['remote'] != false)
          card('Let support see your screen', Icons.screen_share_outlined, [
            steps(const [
              ('1.', 'Install AnyDesk on this device (free).'),
              ('2.', 'Open it and read the address under "Your address".'),
              ('3.', 'Send that address to support, then accept their connection.'),
            ]),
            Wrap(spacing: 8, runSpacing: 8, children: [
              OutlinedButton.icon(onPressed: () => _open(_anyDesk), icon: const Icon(Icons.open_in_new), label: const Text('Get AnyDesk')),
              if (phone.isNotEmpty) OutlinedButton.icon(onPressed: () => _open(whatsappLink(phone, message('My AnyDesk address is: '))), icon: const Icon(Icons.send_outlined), label: const Text('Send the address on WhatsApp')),
            ]),
            const SizedBox(height: 8),
            Text('Only accept a connection you asked for, and close AnyDesk when you are done. RxPOS support never asks for your password.', style: small),
          ]),
        card('Common questions', Icons.help_outline, [
          SearchField(hint: 'Search: printer, refund, Mobile Money…', width: double.infinity, onChanged: (v) => setState(() => _q = v)),
          const SizedBox(height: 8),
          for (final f in list)
            ExpansionTile(
              // few answers left: they open by themselves
              key: ValueKey('faq-${f.id}-${_q.isNotEmpty && list.length <= 3}'),
              initiallyExpanded: _q.isNotEmpty && list.length <= 3,
              tilePadding: EdgeInsets.zero,
              childrenPadding: const EdgeInsets.only(bottom: 12),
              expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
              title: Text(f.question),
              children: [Text(f.answer)],
            ),
          if (list.isEmpty) const Text('Nothing matches. Try another word, or ask support.'),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(onPressed: () => _open(_guide), icon: const Icon(Icons.menu_book_outlined), label: const Text('The full help guide, on rxposug.com')),
          ),
        ]),
        card('Privacy', Icons.lock_outline, key: const Key('privacy'), [
          const Text("Your pharmacy's records are kept on your devices and in the RxPOS cloud, or on your own server if you run one."),
          const SizedBox(height: 8),
          const Text('Some features send information to an outside AI service (Google, Anthropic or Cloudflare, depending on how RxPOS is set up for you) and show you the answer. '
              'No person reads it for you, and it can be wrong, so check it before you use it. This is what is sent:'),
          const SizedBox(height: 8),
          steps(const [
            ('Supplier invoices:', 'the pages you scan.'),
            ('Scan Rx at the till:', 'only the part of the photo inside the box you draw.'),
            ('Scan Prescription page:', "the whole photo, including the patient's name if it is in the picture."),
            ('Interaction checks, name suggestions, the full quiz and the idle screen:', 'medicine names and what kind of medicine each is.'),
            ('Questions in the search box:', 'your words and, for stock questions, medicine names, quantities and stock values.'),
            ('Device check-up:', 'counts and error details, never sales or patients.'),
          ]),
          const Text('SMS, email, WhatsApp and Mobile Money messages go through the companies that deliver them. To have the scanning and question features switched off for your pharmacy, ask RxPOS support.'),
        ]),
      ]),
    );
  }
}
