// What this phone notes for one pharmacy (a sale being made, the branch, favourites, a delivery half typed, read marks).
// Two pharmacies used on one phone never see each other's: on a switch they are put away under that pharmacy's cloud ID
// and come back when it is opened again. Notes about the phone itself (its look, printer, text size) stay.
import '../../../core/database/app_database.dart';

const _away = 'away:';

/// `device:` notes that belong to the phone, not to the pharmacy. Anything not named here is the pharmacy's.
const phoneNotes = {
  'offline-v1', 'requests', 'look', 'last-email', 'remember-choice', 'zoom', 'rotation', 'amountStyle', 'compactTables', 'dateFormat', 'friendlyDates',
  'look-before-hc', 'theme-folds', 'colours', 'dashTiles', 'sideTone', 'bottomBar', 'sounds', 'keymap', 'pos-fkeys', 'behaviour', 'printer', 'customerScreen',
  'slowNet', 'calls-setup', 'updatedFrom', 'whatsNewSeen', 'navRail', 'pharmacy-names',
};
/// and those that already carry a pharmacy's ID, or are the same everywhere
const _phoneStarts = ['logins:', '2fa-ok:', 'recent-staff:', 'tip:'];

bool pharmacyNote(String k) {
  if (k == 'branch' || k.startsWith('before|')) return true;
  if (!k.startsWith('device:')) return false;
  final name = k.substring(7);
  return !phoneNotes.contains(name) && !_phoneStarts.any(name.startsWith);
}

/// Puts [from]'s notes away and brings back [to]'s. Call it in the transaction that switches the pharmacy.
Future<void> swapPharmacyNotes(AppDatabase db, {required String from, required String to}) async {
  final keys = [for (final r in await db.customSelect('SELECT k FROM kv').get()) r.read<String>('k')];
  Future<void> rename(String a, String b) async {
    await db.customStatement('DELETE FROM kv WHERE k = ?', [b]);
    await db.customStatement('UPDATE kv SET k = ? WHERE k = ?', [b, a]);
  }

  for (final k in keys.where(pharmacyNote)) {
    await rename(k, '$_away$from|$k');
  }
  final back = '$_away$to|';
  for (final k in keys.where((k) => k.startsWith(back))) {
    await rename(k, k.substring(back.length));
  }
}
