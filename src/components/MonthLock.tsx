// Lock a finished month (1.57, src/dayclose.ts): the rows under "Close the day" on the Shifts page.
import { Lock, LockOpen } from 'lucide-react';
import { useStore, put, now, audit, today, MAIN_BRANCH } from '../store.tsx';
import { closeId } from '../dayclose.ts';
import { ask, askText, toast } from '../feedback.tsx';
import { showDate, dateLocale } from '../showdate.ts';

const back = (n: number) => { const d = new Date(today().slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };
export function MonthLock() {
  const { db, update, user, branchId, branch } = useStore();
  const label = (ym: string) => new Date(ym + '-01T00:00:00Z').toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const lockOf = (ym: string) => (db.dayCloses || []).find((c: any) => c.day === ym && (c.branchId || MAIN_BRANCH) === branchId);
  const lock = async (ym: string) => {
    const open = (db.shifts || []).filter((s: any) => !s.closedAt && (s.branchId || MAIN_BRANCH) === branchId && String(s.openedAt).slice(0, 7) <= ym).length;
    if (!(await ask({ title: `Lock ${label(ym)}?`, message: `${open ? `${open} shift${open === 1 ? ' is' : 's are'} still open from then: count ${open === 1 ? 'it' : 'them'} first. ` : ''}Nobody will be able to change or delete ${label(ym)}'s sales, expenses, payments or deliveries${db.branches.length > 1 ? ` at ${branch?.name}` : ''}. Nothing sold then can be refunded either. Only an administrator can unlock the month.`, confirmText: 'Lock the month', focusCancel: open > 0 }))) return;
    try {
      await update((d: any) => { put(d, 'dayCloses', { ...(lockOf(ym) || {}), id: closeId(branchId, ym), branchId, day: ym, open: false, closedBy: user.name, closedAt: now() }); audit(d, user, 'Month locked', ym, branchId); });
      toast(`${label(ym)} is locked`);
    } catch (e: any) { toast('Not locked: ' + e.message, 'error'); }
  };
  const unlock = async (c: any) => {
    const reason = await askText({ title: `Unlock ${label(c.day)}?`, message: 'Its records can be changed again until it is locked once more. Why unlock it? This is written to the audit log.', confirmText: 'Unlock', minLength: 3 });
    if (!reason) return;
    try {
      await update((d: any) => { put(d, 'dayCloses', { ...c, open: true, reopenedBy: user.name, reopenedAt: now(), reason }); audit(d, user, 'Month unlocked', `${c.day}: ${reason}`, branchId); });
      toast(`${label(c.day)} is unlocked`);
    } catch (e: any) { toast('Not unlocked: ' + e.message, 'error'); }
  };
  // 1.63: an administrator also sees every earlier month still locked, to unlock it for a refund
  const last = [1, 2, 3].map(back), months = [...last, ...(user.role === 'admin' ? (db.dayCloses || []).filter((c: any) => /^\d{4}-\d\d$/.test(c.day) && !c.open && c.day < last[2] && (c.branchId || MAIN_BRANCH) === branchId).map((c: any) => c.day).sort().reverse() : [])];
  return (
    <div data-testid="month-lock">
      <h4 className="mt-3">Lock a finished month</h4>
      <small className="muted">Once you have checked a month, lock it so its records stay as they are.</small>
      <table className="compact"><tbody>{months.map((ym) => {
        const c = lockOf(ym), shut = c && !c.open;
        return <tr key={ym} className={shut ? 'closed-day' : ''}><td><strong>{label(ym)}</strong></td>
          <td>{shut ? <><span className="badge ok"><Lock size={12} /> Locked</span> <small className="muted">by {c.closedBy}, {showDate(String(c.closedAt).slice(0, 10))}</small></> : c?.open ? <small className="muted">Unlocked by {c.reopenedBy}: {c.reason}</small> : <small className="muted">Open</small>}</td>
          <td className="actions">{!shut ? <button data-act="change" type="button" className="btn sm" onClick={() => lock(ym)}><Lock size={14} />Lock</button> : user.role === 'admin' && <button data-act="change" type="button" className="btn sm ghost" onClick={() => unlock(c)}><LockOpen size={14} />Unlock</button>}</td></tr>;
      })}</tbody></table>
    </div>
  );
}
