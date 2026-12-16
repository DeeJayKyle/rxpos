// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.44.2',
  items: [
    { text: 'Windows: after installing a new version, the app now always opens the installed one (an older downloaded copy could hide it)', to: '/device' },
    { text: 'A cleaner sign-in: one box in the Windows and Android apps, an offline notice, and a reset link after wrong passwords', to: '/device' },
    { text: 'At the till the ways to pay are bigger buttons, and Charge is the largest thing on the panel', to: '/pos' },
    { text: 'Quicker pop-ups and clearer messages on empty lists', to: '/' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
