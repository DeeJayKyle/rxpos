// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.42.0',
  items: [
    { text: 'The Android app is updated for Android 16, as Google Play requires. Install the new app once from Google Play or rxposug.com; after that it updates itself again', to: '/device' },
    { text: 'Restoring one pharmacy from a backup no longer makes other pharmacies download everything again', to: '/device' },
    { text: 'The nightly cloud backup now starts on time every night', to: '/device' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
