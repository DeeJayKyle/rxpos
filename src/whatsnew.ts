// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.47.0',
  items: [
    { text: 'Every theme in three colours: a main colour for the menu and buttons, a second for the active pill and charts, an accent for the best bar', to: '/' },
    { text: 'The dashboard\'s colour tiles are back by default (This device → Look → Dashboard tiles → Calm for the white ones)', to: '/device' },
    { text: 'Faster syncing of big changes on slow lines, and quicker yearly reports', to: '/reports' },
    { text: 'A smaller Android app', to: '/device' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
