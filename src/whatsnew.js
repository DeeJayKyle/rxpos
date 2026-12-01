// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.34.0',
  items: [
    { text: 'The web version opens live from the cloud: the till is ready in moments, with no "Offline" by mistake', to: '/' },
    { text: 'Stock, debts and cash are right from the first screen after signing in', to: '/inventory' },
    { text: 'Computers: a floating Dock that magnifies under the mouse (This device → Extras to turn it off)', to: '/device' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen, { usedBefore }) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
