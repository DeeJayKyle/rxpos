import 'package:drift/drift.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import 'package:rxpos/core/web/web_keep_stub.dart';

import 'defaults.dart';

part 'app_database.g.dart';

// The device database mirrors the cloud's own shape (and the React app's IndexedDB "pharmapos" v2): every synced
// record is a JSON document keyed by table + id, so sync never has to translate between formats. Typed entities
// (Freezed) are decoded from these rows for the screens.

/// One synced record: table name, id, the record as JSON, and when it last changed.
/// Indexes (schema 2): by table, and expression indexes on the JSON for what the till looks up by key: a medicine by
/// barcode, and a medicine's stock movements and batches. Schema 3: sales by date, and the returns of a sale.
@DataClassName('RecordRow')
@TableIndex(name: 'records_by_table', columns: {#t})
@TableIndex.sql("CREATE INDEX products_by_barcode ON records (json_extract(json, '\$.barcode')) WHERE t = 'products'")
@TableIndex.sql("CREATE INDEX movements_by_product ON records (json_extract(json, '\$.productId')) WHERE t = 'movements'")
@TableIndex.sql("CREATE INDEX batches_by_product ON records (json_extract(json, '\$.productId')) WHERE t = 'batches'")
@TableIndex.sql("CREATE INDEX sales_by_date ON records (json_extract(json, '\$.date')) WHERE t = 'sales'")
@TableIndex.sql("CREATE INDEX sales_by_return ON records (json_extract(json, '\$.returnOf')) WHERE t = 'sales'")
class Records extends Table {
  TextColumn get t => text()();
  TextColumn get id => text()();
  TextColumn get json => text()();
  TextColumn get updatedAt => text().nullable()();
  @override
  Set<Column> get primaryKey => {t, id};
}

/// A record this device deleted (kept so a later download does not bring it back).
@DataClassName('TombstoneRow')
class Tombstones extends Table {
  TextColumn get t => text()();
  TextColumn get id => text()();
  TextColumn get at => text()();
  @override
  Set<Column> get primaryKey => {t, id};
}

/// A change waiting for the cloud, written in the same transaction as the change itself (sync protocol 2).
@DataClassName('OutboxRow')
class Outbox extends Table {
  IntColumn get seq => integer().autoIncrement()();
  TextColumn get op => text().unique()();
  TextColumn get txn => text()();
  TextColumn get t => text()();
  TextColumn get id => text()();
  BoolColumn get deleted => boolean().withDefault(const Constant(false))();
  TextColumn get at => text()();

  /// Who made the change (a staff id; '' for work of the whole pharmacy), so the cloud judges it by them and not by whoever
  /// is signed in when it is sent (worker/branchcheck.ts). Null on a change queued before version 4.
  TextColumn get by => text().nullable()();
}

/// Changes the cloud refused: kept for someone to review, never silently dropped.
@DataClassName('RejectedRow')
class RejectedOps extends Table {
  IntColumn get seq => integer().autoIncrement()();
  TextColumn get op => text()();
  TextColumn get t => text()();
  TextColumn get id => text()();
  TextColumn get at => text()();
  TextColumn get reason => text().nullable()();
}

/// Small values: pharmacy settings, sync cursor and epoch, the signed-in session, device settings.
@DataClassName('KvRow')
class Kv extends Table {
  TextColumn get k => text()();
  TextColumn get v => text()();
  @override
  Set<Column> get primaryKey => {k};
}


@DriftDatabase(tables: [Records, Tombstones, Outbox, RejectedOps, Kv])
class AppDatabase extends _$AppDatabase {
  /// [executor]: the encrypted file (vault.dart), or a database in memory in the tests.
  AppDatabase(super.executor);

  /// 1: records, tombstones, outbox, rejected_ops, kv. 2: lookup indexes. 3: sales by date and by return. 4: who made a change.
  static const schema = 4;
  @override
  int get schemaVersion => schema;

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) => m.createAll(),
        // One step per version, each tested on a real database of the older version (test/database/migration_test.dart,
        // schemas in drift_schemas/). Steps only add: a device's records are never rewritten by an upgrade.
        onUpgrade: (m, from, to) async {
          if (from < 2) {
            // version 1 devices made this index at creation time, outside the schema
            await customStatement('CREATE INDEX IF NOT EXISTS records_by_table ON records (t)');
            await m.create(productsByBarcode);
            await m.create(movementsByProduct);
            await m.create(batchesByProduct);
          }
          if (from < 3) {
            await m.create(salesByDate);
            await m.create(salesByReturn);
          }
          if (from < 4) await m.addColumn(outbox, outbox.by);
        },
        beforeOpen: (details) async {
          await customStatement('PRAGMA foreign_keys = ON');
          await createTableVersions(this);
          await ensureDefaults(this);
          // a browser: put back this tab's sign-in and the appearance preferences it kept
          for (final e in webKept().entries) {
            await into(kv).insertOnConflictUpdate(KvCompanion.insert(k: e.key, v: e.value));
          }
        },
      );
}

@Riverpod(keepAlive: true)
AppDatabase appDatabase(Ref ref) => throw StateError('The database is opened by VaultGate (vault_gate.dart)');

/// A version number per record type, counted by SQLite itself on every write to `records` (whoever writes: the till,
/// sync, sign-out). All record types share one table, and Drift re-runs every watched query on any write to it, so a
/// synced sale used to make every screen re-read and decode its medicines, customers and batches. With these numbers a
/// watched type re-reads only when its own number moves (RecordStore.watch), and `rec_changes` says which records moved
/// it, so a saved sale reads one sale again and not all 15,000. `fresh`: 1 while a record was only ever added since the
/// app opened (stock then just adds the new movement). TEMP: per connection, made at every open, never part of the
/// stored schema (the schema checks and upgrades don't see it).
Future<void> createTableVersions(AppDatabase db) async {
  await db.customStatement('CREATE TEMP TABLE IF NOT EXISTS rec_versions (t TEXT PRIMARY KEY, v INTEGER NOT NULL)');
  await db.customStatement('CREATE TEMP TABLE IF NOT EXISTS rec_changes (t TEXT NOT NULL, id TEXT NOT NULL, v INTEGER NOT NULL, fresh INTEGER NOT NULL, PRIMARY KEY (t, id)) WITHOUT ROWID');
  await db.customStatement('CREATE INDEX IF NOT EXISTS temp.rec_changes_v ON rec_changes (t, v)');
  // before an insert, so a record it replaces is still there to be seen
  for (final (event, row, fresh) in const [
    ('BEFORE INSERT', 'NEW', 'NOT EXISTS (SELECT 1 FROM main.records WHERE t = NEW.t AND id = NEW.id)'),
    ('AFTER UPDATE', 'NEW', '0'),
    ('AFTER DELETE', 'OLD', '0'),
  ]) {
    await db.customStatement('CREATE TEMP TRIGGER IF NOT EXISTS rec_v_${event.split(' ').last.toLowerCase()} $event ON main.records BEGIN '
        'INSERT INTO rec_versions (t, v) VALUES ($row.t, 1) ON CONFLICT (t) DO UPDATE SET v = v + 1; '
        'INSERT INTO rec_changes (t, id, v, fresh) VALUES ($row.t, $row.id, (SELECT v FROM rec_versions WHERE t = $row.t), $fresh) '
        'ON CONFLICT (t, id) DO UPDATE SET v = excluded.v, fresh = 0; END');
  }
}
