// The phone's encrypted data: real files, the real encrypting library, and every way opening can go wrong.
import 'dart:io';

import 'package:drift/drift.dart' show Variable;
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/database/vault.dart';

class FakeKeys implements VaultKeys {
  String? kept;
  bool broken = false, forgets = false;
  int writes = 0;
  @override
  Future<String?> read() async => broken ? throw StateError('keystore') : kept;
  @override
  Future<void> write(String key) async {
    writes++;
    if (!forgets) kept = key;
  }
}

void main() {
  late Directory dir;
  late FakeKeys keys;
  Vault vault() => Vault(dir: dir, keys: keys);
  setUp(() {
    dir = Directory.systemTemp.createTempSync('vault');
    keys = FakeKeys();
  });
  tearDown(() => dir.deleteSync(recursive: true));

  Future<void> save(Vault v, String id, String name) async {
    final db = AppDatabase(await v.open());
    await RecordStore(db).update((d) => d.put('customers', {'id': id, 'name': name}));
    await db.close();
  }

  Future<List<Object?>> names(Vault v) async {
    final db = AppDatabase(await v.open());
    final out = [for (final r in await RecordStore(db).rows('customers')) r['name']]..remove('Walk-in Customer');
    await db.close();
    return out;
  }

  Matcher locked(VaultFault f) => throwsA(isA<VaultLocked>().having((e) => e.fault, 'fault', f));
  bool readable(String text) => dir.listSync(recursive: true).whereType<File>().any((f) => String.fromCharCodes(f.readAsBytesSync()).contains(text));

  test('a new phone makes one key, and nothing it saves can be read in the files, the write-ahead log included', () async {
    final db = AppDatabase(await vault().open());
    await RecordStore(db).update((d) => d.put('customers', {'id': 'c1', 'name': 'Test Patient Akello'}));
    expect(File('${dir.path}/rxpos.sqlite-wal').lengthSync(), greaterThan(0));
    expect(readable('Akello'), isFalse);
    expect((await db.customSelect('PRAGMA journal_mode').getSingle()).data.values.first, 'wal');
    expect((await db.customSelect('PRAGMA synchronous').getSingle()).data.values.first, 2);
    await db.close();
    expect(readable('Akello'), isFalse);
    expect(isPlain(vault().file), isFalse);
    expect(await names(vault()), ['Test Patient Akello']);
    expect(keys.kept, matches(RegExp(r'^[0-9a-f]{64}$')));
    expect(keys.writes, 1);
  });

  test('without its key, with a damaged or another key, it says so and changes nothing', () async {
    await save(vault(), 'c1', 'Akello');
    final key = keys.kept!, before = vault().file.readAsBytesSync();
    keys.kept = null;
    await expectLater(vault().open(), locked(VaultFault.keyMissing));
    keys.kept = 'not a key';
    await expectLater(vault().open(), locked(VaultFault.keyDamaged));
    keys.kept = 'ab' * 32;
    await expectLater(vault().open(), locked(VaultFault.fileDamaged));
    keys.broken = true;
    await expectLater(vault().open(), locked(VaultFault.keyUnreadable));
    expect(keys.writes, 1, reason: 'no new key is made while there is data');
    expect(vault().file.readAsBytesSync(), before);
    keys
      ..broken = false
      ..kept = key;
    expect(await names(vault()), ['Akello']);
  });

  test('a phone that does not keep the key saves nothing', () async {
    keys.forgets = true;
    await expectLater(vault().open(), locked(VaultFault.keyUnreadable));
    expect(vault().file.existsSync(), isFalse);
  });

  test('a readable (not encrypted) file is refused', () async {
    await save(vault(), 'c1', 'Akello');
    vault().file.writeAsStringSync('SQLite format 3\u0000${'x' * 8192}');
    await expectLater(vault().open(), locked(VaultFault.fileDamaged));
    expect(isPlain(vault().file), isTrue);
  });

  test('one encrypted copy a day while the till is open, seven kept; half a copy is thrown away', () async {
    final v = vault(), db = AppDatabase(await v.open()), store = RecordStore(db);
    Directory('${dir.path}/rxpos-copies').createSync();
    File('${dir.path}/rxpos-copies/2026-12-01.part').writeAsStringSync('half');
    for (var i = 0; i < 9; i++) {
      await store.update((d) => d.put('customers', {'id': 'c$i', 'name': 'Akello $i'}));
      final day = DateTime(2026, 12, 1 + i, 10);
      expect(await v.dailyCopy(now: day), isTrue);
      expect(await v.dailyCopy(now: day.add(const Duration(hours: 3))), isFalse);
    }
    expect([for (final c in v.copies()) c.day], ['2026-12-09', '2026-12-08', '2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03']);
    expect(readable('Akello'), isFalse);
    await db.close();
  });

  test('a damaged file: the copy opens in its place, and the damaged file is kept', () async {
    final v = vault();
    await save(v, 'c1', 'Akello');
    await v.dailyCopy(now: DateTime(2026, 12, 1));
    await save(v, 'c2', 'Okot');
    v.file.writeAsBytesSync(List.filled(20000, 7));
    await expectLater(v.open(), locked(VaultFault.fileDamaged));
    await v.useCopy(v.copies().single);
    expect(await names(v), ['Akello']);
    expect(dir.listSync().where((f) => f.path.contains('rxpos-old-')), isNotEmpty);
    // the file gone altogether, with copies still here: not a new, empty pharmacy
    v.file.deleteSync();
    await expectLater(v.open(), locked(VaultFault.fileMissing));
    // a damaged copy is not used
    v.copies().single.file.writeAsBytesSync(List.filled(9000, 3));
    await expectLater(v.useCopy(v.copies().single), locked(VaultFault.fileDamaged));
  });

  test('setting the phone up again is the person\'s choice, and keeps the old file', () async {
    final v = vault();
    await save(v, 'c1', 'Akello');
    keys.kept = null;
    v.startAgain();
    expect(await names(v), isEmpty);
    expect(dir.listSync().where((f) => f.path.contains('rxpos-old-')), isNotEmpty);
  });

  test('two connections to the same file wait for each other (the app and its background work)', () async {
    await save(vault(), 'first', 'Akello'); // the app has made the file; background work only ever joins it
    final a = AppDatabase(await vault().open()), b = AppDatabase(await vault().open());
    await Future.wait([
      for (var i = 0; i < 20; i++) RecordStore(i.isEven ? a : b).update((d) => d.put('customers', {'id': 'c$i', 'name': 'n$i'})),
    ]);
    final n = await a.customSelect("SELECT count(*) n FROM records WHERE t = ? AND id LIKE 'c%'", variables: [Variable('customers')]).getSingle();
    expect(n.data['n'], 20);
    await a.close();
    await b.close();
  });
}
