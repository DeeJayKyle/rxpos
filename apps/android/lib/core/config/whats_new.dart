// What's new in this test build, shown once on a phone that used an earlier one. Today's app lists its own releases
// (src/whatsnew.ts); this app isn't at one of those yet, so it lists what each test build added and only pages it has.
const whatsNewVersion = 'Test 6';
const whatsNewItems = <(String, String)>[
  ('Open RxPOS with your fingerprint or face: turn it on after signing in with your password', '/device'),
  ('The menu follows today’s RxPOS, with each group’s pages in tabs', '/'),
  ('The dashboard has the new cards: Choose cards picks yours', '/'),
  ('Reorder levels are suggested every week and change only when someone approves them', '/reorder'),
];

/// The list's build is newer than the one this device last saw. A device that never saw one shows it only if it was
/// already in use (sales before today).
bool whatsNewDue(String? lastSeen, {required bool usedBefore}) {
  if (lastSeen == whatsNewVersion) return false;
  if (lastSeen == null || lastSeen.isEmpty) return usedBefore;
  return true;
}
