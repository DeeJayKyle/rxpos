// Above Settings in the side menu (30 Dec 2026): whether this person's shift is open here, and since when.
import { NavLink } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { useStore } from '../store.tsx';
import { openShiftOf } from '../shiftstart.ts';
import { localDate } from '../dates.ts';
import { showDate, dateLocale } from '../showdate.ts';

export function ShiftLine() {
  const { db, user, branchId, can, features } = useStore();
  if (features.shifts === false || !can('shifts')) return null;
  const s = openShiftOf(db, user, branchId), at = s && new Date(s.openedAt);
  const since = at && `${localDate(at) === localDate() ? '' : showDate(localDate(at)) + ' '}${at.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}`;
  return <NavLink to="/shifts" className={'shift-line' + (s ? ' on' : '')} title="Shifts & Cash-up"><Clock size={14} aria-hidden="true" />{s ? `Shift open since ${since}` : 'No shift open'}</NavLink>;
}
