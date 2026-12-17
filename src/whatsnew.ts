// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.46.0',
  items: [
    { text: 'Branches: own opening hours and stock alert levels per branch, and own prices per branch if you turn them on', to: '/branches' },
    { text: 'A calmer look: quieter dashboard tiles, Today and Yesterday in lists, clearer low and out-of-stock badges', to: '/' },
    { text: 'Windows: never opens off-screen, full screen for the till, any page in a window of its own, Ctrl + and − for text size', to: '/device' },
    { text: 'Forms ask before closing with unsaved changes; everyday deletions can be undone', to: '/formulations' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
