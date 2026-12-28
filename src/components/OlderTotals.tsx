// 2026-12 audit, fault 4: a "total" column counts what this device holds. On a device with recent history only, the page
// says from when, with a button that adds the older records from the cloud.
import { useState } from 'react';
import { useStore } from '../store.tsx';
import { useOlderHistory, olderNote } from '../history.ts';
import { showDate } from '../showdate.ts';

/** → { db, since, note }: db with the older `tables` once asked for; since: '' when nothing is missing */
export function useOlderTotals(tables: string[], what: string) {
  const { db, syncCfg } = useStore();
  const [whole, setWhole] = useState(false);
  const W = db?._window?.W || '';
  const older = useOlderHistory(db, syncCfg, whole ? '' : W, tables);
  const full = !W || older.state === 'cloud';
  return {
    db: older.db, since: full ? '' : W,
    note: !W ? null : whole ? <span role="status">{olderNote(older)}</span>
      : <span role="status">{what} since {showDate(W)}. <button type="button" className="link-btn" onClick={() => setWhole(true)}>Include older records</button></span>,
  };
}
