// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.63.1',
  items: [
    { text: 'A device that changed to another pharmacy and back has all its own sales and staff again', to: '/sales' },
    { text: 'With larger text, every page and pop-up now scrolls to its last line', to: '/device' },
    { text: 'A closed day stays as it was: its sales can\'t be refunded until an administrator reopens the day', to: '/shifts' },
    { text: 'Answering a call no longer ends it when you had once signed in on the caller\'s phone', to: '/chat' },
    { text: 'On a phone: swipe a row to open it, short reports first, and your own buttons at the bottom', to: '/appearance' },
    { text: 'On a phone: clearer lists, a menu that stays put, and more room for your medicines', to: '/pos' },
    { text: 'Choose the branch you are working at when you sign in; each branch keeps its own records', to: '/' },
    { text: 'A person can have more than one role, and ready-made roles are there to add', to: '/users' },
    { text: 'Calls between colleagues connect even when one of you has a weak connection', to: '/chat' },
    { text: 'A mini stock count each day: about ten medicines, fast sellers and costly ones first', to: '/stock-count' },
    { text: 'New reports: price changes, suppliers, branches side by side, and refunds and discounts by person', to: '/reports' },
    { text: 'Leave a note for the next shift, and move cash to the safe during the day', to: '/shifts' },
    { text: 'Lock a finished month so its records stay as they are', to: '/shifts' },
    { text: 'See stock that will expire here but sells at another branch, and send it', to: '/transfers' },
    { text: 'Reorder levels are suggested every week and change only when someone approves them', to: '/reorder' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
