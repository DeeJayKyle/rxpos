// Records from before this device's history window, for a page whose dates go further back (src/history.ts). They are
// fetched for the page only, kept in memory for ten minutes and never stored; a record this device holds wins.
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/pharmacy_providers.dart';
import '../database/app_database.dart';
import '../network/cloud_api.dart';
import '../rules/cust_merge.dart' show asKept;
import 'sync_config.dart';

typedef Rec = Map<String, Object?>;

/// local: nothing older is needed. The others say what became of the older part.
enum OlderState { local, loading, cloud, offline }

/// [has]: only records that mention this id (a medicine), '' for all of them
typedef OlderAsk = ({String from, String tables, String has});
const _keep = Duration(minutes: 10), _most = 4;
final _keptProvider = Provider((_) => <String, ({DateTime at, Map<String, List<Rec>> recs})>{});

/// Every record of [t] dated in [from, to) from the cloud, page by page.
Future<List<Rec>> fetchOlder(CloudApi api, String deviceId, String t, String from, String to, [String has = '']) async {
  final out = <Rec>[];
  Object? after = 0;
  for (var n = 0; n < 200; n++) {
    final j = await api.post('/api/history', {'t': t, 'from': from, 'to': to, 'after': after, 'deviceId': deviceId, if (has.isNotEmpty) 'has': has});
    final page = j['records'];
    if (page is! List) throw Exception('${j['error'] ?? 'The cloud did not send the older records'}');
    out.addAll(page.whereType<Map>().map((r) => r.cast<String, Object?>()));
    if (j['more'] != true) break;
    after = j['after'];
  }
  return out;
}

final _olderProvider = FutureProvider.autoDispose.family<Map<String, List<Rec>>, (OlderAsk, String)>((ref, key) async {
  final (ask, window) = key;
  final kept = ref.watch(_keptProvider), api = ref.watch(cloudApiProvider), cfg = await SyncConfig.load(ref.watch(appDatabaseProvider));
  final id = '${cfg.deviceId}|${cfg.epoch}|$window|${ask.from}|${ask.tables}|${ask.has}', had = kept[id], now = DateTime.now();
  if (had != null && now.difference(had.at) < _keep) return had.recs;
  final tables = ask.tables.split(',');
  final lists = await Future.wait([for (final t in tables) fetchOlder(api, cfg.deviceId, t, ask.from.isEmpty ? '0000-00-00' : ask.from, window, ask.has)]);
  final recs = {for (final (i, t) in tables.indexed) t: lists[i]};
  kept
    ..remove(id)
    ..[id] = (at: now, recs: recs);
  while (kept.length > _most) {
    kept.remove(kept.keys.first);
  }
  return recs;
}, retry: (_, _) => null);

/// The older records of the asked tables ('sales,expenses'), without those this device holds, when [OlderAsk.from]
/// (YYYY-MM-DD; '' = from the beginning) is before the window.
final olderHistoryProvider = Provider.autoDispose.family<({OlderState state, String window, Map<String, List<Rec>> records}), OlderAsk>((ref, ask) {
  final w = ref.watch(balanceWindowProvider).value?.w ?? '';
  if (w.isEmpty || (ask.from.isNotEmpty && ask.from.compareTo(w) >= 0)) return (state: OlderState.local, window: w, records: const {});
  final got = ref.watch(_olderProvider((ask, w)));
  if (got.hasError) return (state: OlderState.offline, window: w, records: const {});
  if (!got.hasValue) return (state: OlderState.loading, window: w, records: const {});
  return (
    state: OlderState.cloud,
    window: w,
    records: {
      for (final e in got.value!.entries)
        e.key: () {
          final have = {for (final r in ref.watch(tableProvider(e.key)).value ?? const <Rec>[]) '${r['id']}'};
          return asKept(e.key, [for (final r in e.value) if (!have.contains('${r['id']}')) r], ref.watch(clientAliasProvider).value ?? const {});
        }(),
    },
  );
});

/// The note a page shows about its older part
String olderNote(OlderState state, String window) => switch (state) {
      OlderState.loading => 'Fetching records before $window from the cloud…',
      OlderState.offline => 'Records before $window are kept in the cloud: connect to the internet to include them',
      OlderState.cloud => 'Includes records before $window from the cloud',
      OlderState.local => '',
    };
