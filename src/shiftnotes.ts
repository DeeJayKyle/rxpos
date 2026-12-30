// Notes between shifts (1.57): a line left on a shift for whoever comes next ("call the supplier about insulin"). It is
// kept on the shift itself (`handover`, `handoverAt`), and shown to the next person who opens a shift at that branch;
// their "Got it" is kept on their own shift (`readNotes`). Pure.
const KEEP_DAYS = 3; // an older note is history, not news
const at = (s: any) => s.branchId || 'main';

/** The notes this person has yet to read on their open shift: [{ id, user, text, date }], oldest first */
export function notesFor(shifts: any[], mine: any, now = Date.now()) {
  if (!mine || mine.closedAt) return [];
  const since = new Date(now - KEEP_DAYS * 864e5).toISOString(), read = new Set<string>(mine.readNotes || []);
  // already read by someone who opened a shift before mine: it reached the next shift, which is who it was for
  const passed = new Set<string>();
  for (const s of shifts || []) if (s.id !== mine.id && at(s) === at(mine) && s.openedAt < mine.openedAt) for (const id of s.readNotes || []) passed.add(id);
  return (shifts || []).filter((s) => s.id !== mine.id && s.handover && at(s) === at(mine) && String(s.handoverAt || s.closedAt || '') >= since
    && String(s.handoverAt || s.closedAt) <= mine.openedAt // for the next shift, not for someone already at work
    && !read.has(noteKey(s)) && !passed.has(noteKey(s)))
    .map((s) => ({ id: noteKey(s), user: s.user, text: String(s.handover), date: s.handoverAt || s.closedAt })).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
/** A note changed after it was read is news again */
export const noteKey = (s: any) => `${s.id}@${s.handoverAt || ''}`;
