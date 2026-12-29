// The same client saved twice (1.56, src/custmerge.ts): both records side by side, the person chooses which to keep, and
// nothing changes without that yes. Managers only ("Approve with my PIN"); it can be undone from here.
import { useMemo, useState } from 'react';
import { Users, Undo2, AlertTriangle } from 'lucide-react';
import { useStore, put, audit, now, customerBalance, customerPoints } from '../store.tsx';
import { Modal, Empty } from '../ui.tsx';
import { ask, toast } from '../feedback.tsx';
import { duplicateClients, mergeDoubts, keptClient } from '../custmerge.ts';
import { showDate } from '../showdate.ts';

export function MergeCustomers({ picked, onClose }: any) {
  const { db, update, user, branchId, fmt } = useStore();
  const groups = useMemo(() => duplicateClients(db.customers), [db.customers]);
  const [chosen, setChosen] = useState<any[] | null>(picked || null);
  const last = useMemo(() => { const m = new Map<string, string>(); for (const s of db.sales) if (s.customerId && String(s.date) > (m.get(s.customerId) || '')) m.set(s.customerId, String(s.date)); return m; }, [db.sales]);
  const owes = (id: any) => customerBalance(db, id);
  // the one with the latest sale is offered first; the person can choose the other
  const best = (items: any[]) => [...items].sort((a, b) => (last.get(b.id) || '').localeCompare(last.get(a.id) || ''))[0]?.id;
  const [keepId, setKeepId] = useState<any>(picked ? best(picked) : '');
  const open = (items: any[]) => { setChosen(items); setKeepId(best(items)); };
  const merged = db._merged || [];

  const merge = async () => {
    const ids = chosen!.map((c) => c.id), keepNow = db.customers.find((c: any) => c.id === keepId);
    const goneNow = db.customers.filter((c: any) => ids.includes(c.id) && c.id !== keepId);
    if (!keepNow || goneNow.length !== ids.length - 1) return toast('One of these clients was changed on another device. Look again.', 'warn');
    const total = ids.reduce((a, id) => a + owes(id), 0);
    if (!(await ask({ title: `Merge into ${keepNow.name}?`, message: `${goneNow.map((c: any) => c.name).join(', ')} will no longer be listed. Their sales, debt, points, prescriptions and vouchers show under ${keepNow.name}, who then owes ${fmt(Math.max(0, total))}.`,
      effects: ['No sale or payment is changed or deleted', 'You can separate them again on this page'], confirmText: 'Merge', focusCancel: true }))) return;
    try {
      await update((d: any) => {
        const keep = d.customers.find((c: any) => c.id === keepId), gone = ids.filter((id) => id !== keepId).map((id) => d.customers.find((c: any) => c.id === id));
        if (!keep || keep.mergedInto || gone.some((g: any) => !g || g.mergedInto)) throw new Error('one of these clients was changed on another device');
        put(d, 'customers', keptClient(keep, gone));
        for (const g of gone) put(d, 'customers', { ...g, mergedInto: keepId, mergedBy: user.name, mergedAt: now() });
        audit(d, user, 'Customers merged', `${gone.map((g: any) => `${g.name}${g.phone ? ` (${g.phone})` : ''}, owed ${fmt(owes(g.id))}`).join('; ')} into ${keep.name}${keep.phone ? ` (${keep.phone})` : ''}, owed ${fmt(owes(keepId))}`, branchId);
      });
    } catch (e: any) { return toast('Nothing was merged: ' + e.message, 'error'); }
    toast(`Merged into ${keepNow.name}`);
    if (picked) onClose(true); else setChosen(null);
  };
  const separate = async (g: any) => {
    const to = db.customers.find((c: any) => c.id === db._alias?.get(g.id));
    if (!(await ask({ title: `Separate ${g.name} again?`, message: `Sales and payments made as ${g.name} go back to that record. Anything recorded since the merge stays with ${to?.name || 'the client kept'}.`, confirmText: 'Separate' }))) return;
    try {
      await update((d: any) => {
        const cur = d.customers.find((c: any) => c.id === g.id);
        if (!cur?.mergedInto) throw new Error('already separate');
        put(d, 'customers', { ...cur, mergedInto: '', separatedBy: user.name, separatedAt: now() });
        audit(d, user, 'Customers separated', `${g.name} from ${to?.name || '—'}`, branchId);
      });
    } catch (e: any) { return toast('Nothing was changed: ' + e.message, 'error'); }
    toast(`${g.name} is a separate client again`);
  };

  if (chosen) {
    const doubts = mergeDoubts(chosen);
    return (
      <Modal title={<><Users size={18} /> Are these the same person?</>} onClose={() => onClose()} wide>
        {doubts.length > 0 && <div className="notice warn"><AlertTriangle size={15} /> {doubts.join('. ')}. Merge only if you are sure it is one person.</div>}
        <p className="muted small">Choose the record to keep. Its empty boxes are filled from the other, and every allergy and note is kept.</p>
        <div className="branch-grid merge-grid" role="radiogroup" aria-label="Record to keep">
          {chosen.map((c) => (
            <label key={c.id} className={'card branch-card' + (c.id === keepId ? ' current' : '')}>
              <h3><input type="radio" name="keep" checked={c.id === keepId} onChange={() => setKeepId(c.id)} /> {c.name}</h3>
              {[['Phone', c.phone], ['Owes', fmt(Math.max(0, owes(c.id)))], ['Points', customerPoints(db, c.id).toLocaleString()], ['Last sale here', last.get(c.id) ? showDate(last.get(c.id)!.slice(0, 10)) : ''], ['Allergies', c.allergies], ['Date of birth', c.dob && showDate(c.dob)], ['Address', c.address], ['Credit limit', c.creditLimit > 0 && fmt(c.creditLimit)]]
                .map(([k, v]: any) => <div className="kv" key={k}><span>{k}</span><strong className={k === 'Allergies' && v ? 'text-danger' : ''}>{v || '—'}</strong></div>)}
            </label>
          ))}
        </div>
        <div className="form-actions"><button type="button" data-act="plain" className="btn ghost" onClick={() => (picked ? onClose() : setChosen(null))}>{picked ? 'Cancel' : 'Back'}</button><button type="button" data-act="change" className="btn primary" disabled={!keepId} onClick={merge}>Merge…</button></div>
      </Modal>
    );
  }
  return (
    <Modal title={<><Users size={18} /> Clients saved twice</>} onClose={() => onClose()} wide>
      <p className="muted small">Clients with the same phone or the same name. A family can share a phone, so look before merging. To merge two others, tick them in the list.</p>
      <table className="lines"><tbody>
        {groups.map((g) => (
          <tr key={g.items.map((c) => c.id).join()}>
            <td>{g.items.map((c) => <div key={c.id}><strong>{c.name}</strong> <small className="muted">{c.phone || 'no phone'}{owes(c.id) > 0 ? ` · owes ${fmt(owes(c.id))}` : ''}</small></div>)}</td>
            <td><span className={'badge ' + (g.why === 'phone' ? 'warn' : '')}>{g.why === 'phone' ? 'Same phone' : 'Same name'}</span></td>
            <td className="actions"><button type="button" data-act="view" className="btn sm" onClick={() => open(g.items)}>Compare</button></td>
          </tr>))}
        {!groups.length && <Empty colSpan={3}>No client looks saved twice.</Empty>}
      </tbody></table>
      {merged.length > 0 && <><h3>Merged before</h3><table className="lines"><tbody>{merged.map((g: any) => (
        <tr key={g.id}><td>{g.name} <small className="muted">{g.phone}</small></td><td className="muted small">into {db.customers.find((c: any) => c.id === db._alias?.get(g.id))?.name || '—'}{g.mergedAt ? ` · ${showDate(g.mergedAt.slice(0, 10))} by ${g.mergedBy || '—'}` : ''}</td>
          <td className="actions"><button type="button" data-act="change" className="btn sm ghost" onClick={() => separate(g)}><Undo2 size={14} />Separate</button></td></tr>))}</tbody></table></>}
    </Modal>
  );
}
