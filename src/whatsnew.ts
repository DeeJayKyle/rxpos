// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.38.0',
  items: [
    { text: 'A new, calmer look: a dark menu, white cards and big teal page titles. All your pages and tabs are where they were', to: '/device' },
    { text: 'Prefer the old look? Choose Flat in This Device & Updates → Look', to: '/device' },
    { text: 'A new look for the sign-in page, in the colours of the new rxposug.com', to: '/' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
