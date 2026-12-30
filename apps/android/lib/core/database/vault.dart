// The phone's encrypted database file, its key and its daily copies.
//
// The file is encrypted by SQLite3 Multiple Ciphers with a random key made on the phone and kept by the Android Keystore
// (vault_key.dart). Opening it either works or says plainly why not: a missing or damaged key, a damaged file. It never
// starts an empty pharmacy in place of one it can't read, and never deletes a file it can't read.
import 'dart:io';
import 'dart:isolate';
import 'dart:math';

import 'package:drift/drift.dart' show QueryExecutor;
import 'package:drift/native.dart';
import 'package:sqlite3/sqlite3.dart';

/// Where the key is kept. [read] gives null when there is none, and throws when the phone can't say.
abstract interface class VaultKeys {
  Future<String?> read();
  Future<void> write(String key);
}

enum VaultFault { keyMissing, keyUnreadable, keyDamaged, fileMissing, fileDamaged, notEncrypted, storage }

/// Why the data on this phone can't be opened, in words for the person holding it.
class VaultLocked implements Exception {
  const VaultLocked(this.fault, [this.detail = '']);
  final VaultFault fault;
  final String detail;

  String get message => switch (fault) {
        VaultFault.keyMissing => 'The key that opens this phone\'s data is missing. The data is still on the phone, but without its key nobody can read it.',
        VaultFault.keyUnreadable => 'Android did not give the key that opens this phone\'s data. Unlock the phone, then try again. Restarting the phone often helps.',
        VaultFault.keyDamaged => 'The key that opens this phone\'s data is damaged. The data is still on the phone, but this key can\'t open it.',
        VaultFault.fileMissing => 'The data file on this phone is missing. A copy made earlier is still here.',
        VaultFault.fileDamaged => 'The data file on this phone is damaged or does not fit its key. It has been left as it is.',
        VaultFault.notEncrypted => 'The data file on this phone is not encrypted, so RxPOS won\'t use it.',
        VaultFault.storage => 'The phone could not open its storage. Free some space, then try again.',
      };

  /// Can one of the daily copies help? (they open with the same key)
  bool get copiesHelp => fault == VaultFault.fileMissing || fault == VaultFault.fileDamaged;

  @override
  String toString() => 'VaultLocked(${fault.name})${detail.isEmpty ? '' : ': $detail'}';
}

typedef VaultCopy = ({String day, File file, int bytes});

const copiesKept = 7;
final _hexKey = RegExp(r'^[0-9a-f]{64}$');
const _plainHeader = 'SQLite format 3\u0000';

class Vault {
  Vault({required this.dir, required this.keys, this.name = 'rxpos', Random? random}) : _random = random ?? Random.secure();
  final Directory dir;
  final VaultKeys keys;
  final String name;
  final Random _random;

  File get file => File('${dir.path}/$name.sqlite');
  Directory get copiesDir => Directory('${dir.path}/$name-copies');

  /// Checks the key and the file, and gives the database ready to use. Throws [VaultLocked].
  Future<QueryExecutor> open() async {
    final key = await _key();
    try {
      _check(file, key);
    } on SqliteException catch (e) {
      throw VaultLocked(e.resultCode == SqlError.SQLITE_CANTOPEN || e.resultCode == SqlError.SQLITE_FULL || e.resultCode == SqlError.SQLITE_IOERR ? VaultFault.storage : VaultFault.fileDamaged, 'code ${e.extendedResultCode}');
    }
    return NativeDatabase.createInBackground(file, setup: _setupWith(key));
  }

  /// For work with the app closed: the data as it is, or null when it can't be used now. It never makes a key or a file, and
  /// never opens data of another [schema] (an updated app upgrades it when it is opened).
  Future<QueryExecutor?> openExisting({required int schema}) async {
    try {
      final key = await keys.read();
      if (key == null || !_hexKey.hasMatch(key) || !file.existsSync() || file.lengthSync() == 0) return null;
      final db = sqlite3.open(file.path, mode: OpenMode.readWrite);
      try {
        _unlock(db, key);
        if (db.select('PRAGMA user_version').first.values.first != schema) return null;
      } finally {
        db.close();
      }
      return NativeDatabase.createInBackground(file, setup: _setupWith(key));
    } catch (_) {
      return null; // the open app says what is wrong
    }
  }

  Future<String> _key() async {
    final String? kept;
    try {
      kept = await keys.read();
    } catch (e) {
      throw VaultLocked(VaultFault.keyUnreadable, '${e.runtimeType}');
    }
    final hasFile = file.existsSync() && file.lengthSync() > 0, hasCopies = copies().isNotEmpty;
    if (kept != null) {
      if (!_hexKey.hasMatch(kept)) throw const VaultLocked(VaultFault.keyDamaged);
      if (!hasFile && hasCopies) throw const VaultLocked(VaultFault.fileMissing);
      return kept;
    }
    if (hasFile || hasCopies) throw const VaultLocked(VaultFault.keyMissing);
    final fresh = [for (var i = 0; i < 32; i++) _random.nextInt(256).toRadixString(16).padLeft(2, '0')].join();
    try {
      await keys.write(fresh);
      // nothing is saved under a key the phone did not really keep
      if (await keys.read() != fresh) throw StateError('not kept');
    } catch (e) {
      throw VaultLocked(VaultFault.keyUnreadable, '${e.runtimeType}');
    }
    return fresh;
  }

  /// The copies on this phone, newest first.
  List<VaultCopy> copies() {
    if (!copiesDir.existsSync()) return [];
    final name = RegExp(r'^(\d{4}-\d{2}-\d{2})\.sqlite$');
    return [
      for (final f in copiesDir.listSync().whereType<File>())
        if (name.firstMatch(f.uri.pathSegments.last) case final m?) (day: m[1]!, file: f, bytes: f.lengthSync()),
    ]..sort((a, b) => b.day.compareTo(a.day));
  }

  /// Makes today's copy if there is none yet, checks that it opens, and keeps the newest [copiesKept]. It reads beside the
  /// till on its own connection, so a sale never waits for it. True when a copy was made.
  Future<bool> dailyCopy({DateTime? now}) async {
    final t = now ?? DateTime.now(), day = '${t.year}-${'${t.month}'.padLeft(2, '0')}-${'${t.day}'.padLeft(2, '0')}';
    if (!file.existsSync() || copies().any((c) => c.day == day)) return false;
    final key = await keys.read();
    if (key == null || !_hexKey.hasMatch(key)) return false;
    copiesDir.createSync(recursive: true);
    final from = file.path, part = '${copiesDir.path}/$day.part', to = '${copiesDir.path}/$day.sqlite';
    await Isolate.run(() => _copy(from, part, key));
    File(part).renameSync(to);
    for (final old in copies().skip(copiesKept)) {
      old.file.deleteSync();
    }
    return true;
  }

  /// Puts [copy] in place of a missing or damaged data file. The damaged file is kept beside it, renamed.
  Future<void> useCopy(VaultCopy copy) async {
    final key = await keys.read();
    if (key == null) throw const VaultLocked(VaultFault.keyMissing);
    final from = copy.file.path, part = '${file.path}.part';
    try {
      await Isolate.run(() => _whole(from, key));
    } on SqliteException catch (e) {
      throw VaultLocked(VaultFault.fileDamaged, 'copy, code ${e.extendedResultCode}');
    }
    await copy.file.copy(part);
    setAside();
    File(part).renameSync(file.path);
  }

  /// Only when the person chose to start again: renames what can't be read (never deletes it), so the next [open] is new.
  void startAgain() {
    setAside();
    if (copiesDir.existsSync()) copiesDir.renameSync('${copiesDir.path}-old-${_stamp()}');
  }

  void setAside() {
    final stamp = _stamp();
    for (final ext in const ['-wal', '-shm', '']) {
      final f = File('${file.path}$ext');
      if (f.existsSync()) f.renameSync('${dir.path}/$name-old-$stamp.sqlite$ext');
    }
  }

  static String _stamp() => DateTime.now().toUtc().toIso8601String().replaceAll(RegExp('[^0-9]'), '').substring(0, 14);
}

/// Opens the connection with its key. Top level, so it can run in the database's own isolate.
void Function(Database) _setupWith(String key) => (db) => _unlock(db, key);

void _unlock(Database db, String key) {
  // plain SQLite would ignore the key and save everything readable: refuse anything but the encrypting library
  if (db.select('PRAGMA cipher').isEmpty) throw const VaultLocked(VaultFault.notEncrypted, 'library');
  db
    ..execute("PRAGMA key = 'raw:$key'")
    // SQLite does not queue writers fairly: a sale made while a background send writes may have to try for a while
    ..execute('PRAGMA busy_timeout = 30000')
    ..select('SELECT count(*) FROM sqlite_master') // the first read: a wrong key or a damaged file fails here
    ..select('PRAGMA journal_mode = WAL')
    ..execute('PRAGMA synchronous = FULL'); // a saved sale survives a power cut
}

void _check(File file, String key) {
  final db = sqlite3.open(file.path);
  try {
    _unlock(db, key);
    if (db.select('PRAGMA user_version').first.values.first == 0) db.execute('PRAGMA user_version = 0'); // a new file gets its first page
  } finally {
    db.close();
  }
  if (isPlain(file)) throw const VaultLocked(VaultFault.notEncrypted);
}

/// Is this file an ordinary, readable SQLite file?
bool isPlain(File file) {
  if (!file.existsSync() || file.lengthSync() < 16) return false;
  final f = file.openSync();
  try {
    return String.fromCharCodes(f.readSync(16)) == _plainHeader;
  } finally {
    f.closeSync();
  }
}

void _copy(String from, String part, String key) {
  final old = File(part);
  if (old.existsSync()) old.deleteSync(); // half a copy, left when the app was closed
  final db = sqlite3.open(from);
  try {
    _unlock(db, key);
    db.execute('VACUUM INTO ?', [part]);
  } catch (_) {
    if (old.existsSync()) old.deleteSync();
    rethrow;
  } finally {
    db.close();
  }
  _whole(part, key);
  if (isPlain(old)) {
    old.deleteSync();
    throw const VaultLocked(VaultFault.notEncrypted, 'copy');
  }
}

/// Reads every page of the file at [path]; throws when it does not open with [key] or is damaged.
void _whole(String path, String key) {
  final db = sqlite3.open(path, mode: OpenMode.readOnly);
  try {
    db.execute("PRAGMA key = 'raw:$key'");
    final said = db.select('PRAGMA quick_check(1)').first.values.first;
    if (said != 'ok') throw VaultLocked(VaultFault.fileDamaged, '$said');
  } finally {
    db.close();
  }
}
