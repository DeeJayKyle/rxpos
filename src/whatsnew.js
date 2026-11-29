// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.29.0',
  items: [
    { text: 'Get help: WhatsApp support and answers to common questions', to: '/help' },
    { text: 'Balance sheet and cash flow statement in Reports → Money', to: '/reports' },
    { text: 'The evening summary can come by SMS: add phones in Settings → Alerts', to: '/settings' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen, { usedBefore }) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
