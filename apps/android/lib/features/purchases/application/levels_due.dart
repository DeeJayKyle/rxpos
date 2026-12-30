// The reorder levels waiting for someone's approval (src/reorder.ts useLevelsDue): worked out once a week from sales,
// offered to whoever may manage medicines, and never applied without them.
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../auth/application/session_controller.dart';
import '../../../core/data/sale_list.dart';
import '../../../core/rules/js.dart';
import '../domain/reorder.dart';

({int days, int lead, int safety, bool on}) reorderSettings(Map<String, Object?> s) => (
      days: num0(s['autoReorderDays']) > 0 ? num0(s['autoReorderDays']).round() : 30,
      lead: num0(s['leadDays']) > 0 ? num0(s['leadDays']).round() : 7,
      safety: s['safetyDays'] == null ? 7 : num0(s['safetyDays']).round(),
      on: s['autoReorder'] != false,
    );

final levelsDueProvider = Provider.autoDispose<List<ReorderChange>>((ref) {
  final d = ref.watch(pharmacyProvider).value, sales = ref.watch(saleListProvider);
  if (d == null || sales == null || !(ref.watch(permissionsProvider).value ?? const <String>{}).contains('medicines.manage')) return const [];
  final c = reorderSettings(d.settings.raw), now = DateTime.now(), last = DateTime.tryParse('${d.settings.raw['autoReorderAt'] ?? ''}');
  // a phone that keeps less history than the days asked for would work the levels out too low
  final window = ref.watch(balanceWindowProvider).value?.w ?? '';
  if (!c.on || window.compareTo(now.subtract(Duration(days: c.days)).toUtc().toIso8601String()) > 0) return const [];
  if (last != null && now.difference(last) < const Duration(days: 7)) return const [];
  return [for (final x in computeReorderLevels(sales, d.products, days: c.days, lead: c.lead, safety: c.safety, branch: d.branch)) if (worthChanging(x)) x];
});
