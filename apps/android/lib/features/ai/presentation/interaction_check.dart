// "Check interactions" beside the sale (src/ai/InteractionBadge.tsx): a second look at two or more medicines, asked for
// with a tap. It never holds up the sale; RxPOS's own allergy and interaction rules run on every sale without it. Only
// medicine names are sent, never the client.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/database/app_database.dart';
import '../../../core/network/api_failure.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/rules/js.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../data/drug_answers.dart';

class InteractionCheck extends ConsumerStatefulWidget {
  const InteractionCheck({super.key, required this.drugs});
  /// what each medicine contains, or its name; the first 8 are asked about
  final List<String> drugs;
  @override
  ConsumerState<InteractionCheck> createState() => _InteractionCheckState();
}

class _InteractionCheckState extends ConsumerState<InteractionCheck> {
  bool _busy = false;
  Rec? _answer;
  String _error = '';
  String get _key => infoKey('interactions', widget.drugs);
  static String _keyOf(InteractionCheck w) => infoKey('interactions', w.drugs);

  @override
  void didUpdateWidget(InteractionCheck old) {
    super.didUpdateWidget(old);
    if (_keyOf(old) != _key) _clear(); // the sale changed: not this one's answer
  }

  void _clear() {
    _busy = false;
    _answer = null;
    _error = '';
  }

  Future<void> _check() async {
    final asked = _key;
    setState(() {
      _clear();
      _busy = true;
    });
    Rec? answer;
    var error = '';
    try {
      answer = await askDrugs(ref.read(appDatabaseProvider), ref.read(cloudApiProvider), 'interactions', widget.drugs);
    } on Exception catch (e) {
      error = e is ApiFailure && e.status == 403 ? e.message : "The interaction check can't be reached now. RxPOS's own safety checks still run on this sale.";
    }
    if (!mounted || asked != _key) return;
    setState(() {
      _busy = false;
      _answer = answer;
      _error = error;
    });
  }

  @override
  Widget build(BuildContext context) {
    final th = Theme.of(context), tones = context.tones, small = th.textTheme.bodySmall, list = recs(_answer?['interactions']);
    final open = _error.isNotEmpty || _answer != null;
    if (!open) {
      return Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          key: const Key('ai-interactions'),
          onPressed: _busy ? null : _check,
          icon: _busy ? const SizedBox.square(dimension: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.health_and_safety_outlined, size: 18),
          label: Text(_busy ? 'Checking…' : 'Check interactions'),
        ),
      );
    }
    return Semantics(
      liveRegion: true,
      child: Container(
        key: const Key('ai-interactions-answer'),
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
        decoration: BoxDecoration(color: th.colorScheme.surfaceContainerHighest.withValues(alpha: .5), borderRadius: BorderRadius.circular(8)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              if (_error.isNotEmpty) Text(_error, style: small),
              if (_answer != null) ...[
                if (list.isEmpty) Text('The check found no interaction between these.', style: small),
                for (final x in list)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Text.rich(TextSpan(style: small, children: [
                      TextSpan(text: '${x['severity']}  ', style: TextStyle(fontWeight: FontWeight.w700, color: switch (x['severity']) { 'major' => th.colorScheme.error, 'moderate' => tones.warn, _ => tones.ok })),
                      TextSpan(text: ((x['drugs'] as List?) ?? const []).join(' + '), style: const TextStyle(fontWeight: FontWeight.w700)),
                      TextSpan(text: ': ${x['effect']}${truthy(x['advice']) ? ' ${x['advice']}' : ''}'),
                    ])),
                  ),
                for (final s in recs(_answer!['sources']))
                  if ('${s['url']}'.startsWith('https://'))
                    TextButton(onPressed: () => launchUrl(Uri.parse('${s['url']}'), mode: LaunchMode.externalApplication), child: Text(truthy(s['title']) ? '${s['title']}' : 'Source')),
                Text('Automatic check: it can be wrong or miss something. The pharmacist decides.', style: small?.copyWith(color: th.colorScheme.onSurfaceVariant)),
              ],
            ]),
          ),
          IconButton(tooltip: 'Close', icon: const Icon(Icons.close, size: 18), onPressed: () => setState(_clear)),
        ]),
      ),
    );
  }
}
