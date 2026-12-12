// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.43.0',
  items: [
    { text: 'The RxPOS look from our website is now the standard look: a deep teal menu, white cards on a pale mint page', to: '/' },
    { text: 'The side menu is one simple list. An administrator can hide pages from it, or bring back the group headings (Settings, Menu)', to: '/settings' },
    { text: 'More colour themes are back as options: your RxPOS provider can turn them on for your pharmacy', to: '/' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
