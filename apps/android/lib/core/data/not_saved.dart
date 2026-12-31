// A save the phone could not make, in plain words (src/storage.ts storageError). SQLite's own text lists the values
// being saved (a client's name, a sale), so it is never shown or reported.
// ignore: experimental_member_use (the only name of what drift's background isolate throws; the version is pinned)
import 'package:drift/remote.dart' show DriftRemoteException;
import 'package:sqlite3/common.dart' show SqlError, SqliteException;

class NotSaved implements Exception {
  const NotSaved(this.message, {this.full = false});
  final String message;
  /// The phone has no storage space left
  final bool full;
  @override
  String toString() => message;
}

/// [e] in plain words when it is the database's; null for anything else.
NotSaved? notSaved(Object e) {
  final x = e is DriftRemoteException ? e.remoteCause : e;
  if (x is! SqliteException) return null;
  if (x.resultCode == SqlError.SQLITE_FULL) {
    return const NotSaved('This device is out of storage space, so the change was not saved. Free some space (or delete old backups on This device) and try again.', full: true);
  }
  return NotSaved('Not saved on this device: ${x.message} (${x.extendedResultCode})');
}
