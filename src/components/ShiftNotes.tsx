// The note left for the next shift (1.57, src/shiftnotes.ts): shown once, to the next person who opens a shift here.
import { useMemo } from 'react';
import { Modal } from '../ui.tsx';
import { useStore, put, now, audit } from '../store.tsx';
import { openShiftOf } from '../shiftstart.ts';
import { notesFor } from '../shiftnotes.ts';
import { showDateTime } from '../showdate.ts';
import { askText, toast } from '../feedback.tsx';

export function ShiftNotes() {
  const { db, user, branchId, features, update } = useStore();
  const mine = features.shifts === false ? null : openShiftOf(db, user, branchId);
  const notes = useMemo(() => notesFor(db.shifts, mine), [db.shifts, mine]);
  if (!notes.length) return null;
  const read = () => update((d: any) => {
    const s = d.shifts.find((x: any) => x.id === mine.id);
    if (s) put(d, 'shifts', { ...s, readNotes: [...new Set([...(s.readNotes || []), ...notes.map((n) => n.id)])].slice(-20) });
  }).catch((e: any) => toast('Not saved: ' + e.message, 'error'));
  return (
    <Modal title="Note from the last shift" onClose={read}>
      {notes.map((n) => <div key={n.id} className="notice info-notice" data-testid="shift-note"><p>{n.text}</p><small className="muted">{n.user} · {showDateTime(n.date)}</small></div>)}
      <div className="form-actions"><button data-act="go" type="button" className="btn primary" autoFocus onClick={read}>Got it</button></div>
    </Modal>
  );
}

/** Write or change the note on one's own open shift (Shifts page) */
export async function writeNote(update: any, user: any, shift: any, branchId: string) {
  const text = await askText({ title: 'Note for the next shift', message: 'The next person who opens a shift at this branch sees it.', defaultValue: shift.handover || '', placeholder: 'e.g. Call the supplier about insulin', minLength: 0, confirmText: 'Save note' });
  if (text == null) return;
  const note = String(text).trim().slice(0, 300);
  try {
    await update((d: any) => {
      const s = d.shifts.find((x: any) => x.id === shift.id);
      if (!s) return;
      put(d, 'shifts', { ...s, handover: note, handoverAt: now() });
      audit(d, user, 'Note for the next shift', note || 'removed', branchId);
    });
    toast(note ? 'Note saved for the next shift' : 'Note removed');
  } catch (e: any) { toast('Not saved: ' + e.message, 'error'); }
}
