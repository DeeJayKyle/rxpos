// Insurers and their schemes (workplan step 22, src/insurance.ts): what each scheme's patient pays at the till, what each
// insurer owes for the sales billed to it, and its payments. Same screen in Flutter: features/insurance.
import { showDate } from '../showdate.ts';
import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../ui.tsx';
import { DataTable } from '../datatable.tsx';
import { useStore, uid, put, audit } from '../store.tsx';
import { toast } from '../feedback.tsx';
import { insurerBalance, insurerShare } from '../insurance.ts';
import { windowSums } from '../balances.ts';
import { PaymentModal } from './Finance.tsx';

const blankScheme = () => ({ id: uid(), name: '', copayPct: 10, copayFixed: 0, limit: 0 });
const describe = (s: any, fmt: any) => [s.copayPct > 0 && `${s.copayPct}%`, s.copayFixed > 0 && `at least ${fmt(s.copayFixed)}`].filter(Boolean).join(', ') || 'no co-pay';

export default function Insurers() {
  const { db, update, user, fmt, can, branchId } = useStore();
  const [edit, setEdit] = useState<any>(null);
  const [pay, setPay] = useState<any>(null);
  const [show, setShow] = useState('');
  const insurers = useMemo(() => db.insurers || [], [db.insurers]);
  const rows = useMemo(() => insurers.map((i: any) => ({ ...i, owed: insurerBalance(db.sales, db.payments, i.id, windowSums(db)) })).sort((a: any, b: any) => (a.archived ? 1 : 0) - (b.archived ? 1 : 0) || b.owed - a.owed || String(a.name).localeCompare(b.name)), [insurers, db]);
  const billed = useMemo(() => db.sales.filter((s: any) => s.insurance && (!show || s.insurance.insurerId === show)).sort((a: any, b: any) => String(b.date).localeCompare(a.date)), [db.sales, show]); // every one (no longer the newest 200: the shared table, 2026-11-26)
  const editable = can('customers') || can('finance');

  const save = async () => {
    const name = edit.name.trim();
    if (!name) return toast('Give the insurer a name', 'warn');
    const schemes = edit.schemes.map((s: any) => ({ ...s, name: String(s.name || '').trim(), copayPct: Number(s.copayPct) || 0, copayFixed: Number(s.copayFixed) || 0, limit: Number(s.limit) || 0 })).filter((s: any) => s.name);
    if (!schemes.length) return toast('Add at least one scheme (e.g. "Gold" or "Corporate")', 'warn');
    if (schemes.some((s: any) => s.copayPct < 0 || s.copayPct > 100)) return toast('A co-pay is between 0 and 100%', 'warn');
    const { _new, ...rec } = edit;
    await update((d: any) => {
      put(d, 'insurers', { ...rec, name, schemes });
      audit(d, user, _new ? 'Insurer added' : 'Insurer changed', `${name}: ${schemes.map((s: any) => `${s.name} (${describe(s, fmt)}${s.limit > 0 ? `, cover up to ${fmt(s.limit)}` : ''})`).join('; ')}`, branchId);
    });
    setEdit(null);
    toast(`${name} saved`);
  };
  const setScheme = (id: any, patch: any) => setEdit((e: any) => ({ ...e, schemes: e.schemes.map((s: any) => (s.id === id ? { ...s, ...patch } : s)) }));

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Insurers</h1><div className="sub">The patient pays the co-pay; the insurer owes the rest</div></div>
        {editable && <button data-act="go" className="btn primary" onClick={() => setEdit({ _new: true, id: uid(), name: '', phone: '', email: '', schemes: [blankScheme()] })}><Plus size={16} />Add insurer</button>}
      </div>
      <div className="card table-wrap">
        <DataTable id="insurers" className="phone-rows" wrapClass="dt-inner" inHead rows={rows} csv="insurers" empty="No insurers yet. Add one to bill insured clients at the till." rowProps={(r: any) => ({ className: r.archived ? 'muted' : undefined })} columns={[
          { id: 'name', label: 'Insurer', key: 'name', render: (r: any) => <><strong>{r.name}</strong>{r.archived && <small> · archived</small>}<br /><small className="muted">{[r.phone, r.email].filter(Boolean).join(' · ')}</small></> },
          { id: 'schemes', label: 'Schemes', sortBy: (r: any) => (r.schemes || []).length, csv: (r: any) => (r.schemes || []).map((x: any) => x.name).join(', '), render: (r: any) => (r.schemes || []).map((x: any) => <div key={x.id}>{x.name}: <span className="muted">{describe(x, fmt)}{x.limit > 0 ? ` · cover up to ${fmt(x.limit)}` : ''}</span></div>) },
          { id: 'owed', label: 'Owes', num: true, sortBy: (r: any) => r.owed, render: (r: any) => <strong className={r.owed > 0.5 ? 'text-warn' : ''}>{fmt(r.owed)}</strong> },
          { id: 'actions', label: 'Actions', noExport: true, className: 'actions', render: (r: any) => <>
            <button data-act="plain" className="btn sm" onClick={() => setShow(show === r.id ? '' : r.id)}>{show === r.id ? 'All sales' : 'Sales'}</button>
            {editable && <button data-act="change" className="btn sm" onClick={() => setEdit({ ...r, schemes: (r.schemes || []).map((x: any) => ({ ...x })) })}>Edit</button>}
            {r.owed > 0.5 && (can('finance') || can('customers')) && <button data-act="money" className="btn sm primary" onClick={() => setPay(r)}>Receive payment</button>}
          </> },
        ]} />
      </div>
      <div className="card table-wrap">
        <h3 className="pad">Sales billed to {show ? insurers.find((i: any) => i.id === show)?.name : 'insurers'}</h3>
        <DataTable id="insured-sales" className="phone-rows" wrapClass="dt-inner" rows={billed} sort={['date', -1]} resetKey={show} csv="insured-sales" empty="No insured sales yet. Choose the insurer at the till for an insured client and the sale shows here to bill."
          rowProps={(x: any) => ({ className: x.status === 'refunded' ? 'muted' : undefined })} columns={[
            { id: 'date', label: 'Date', key: 'date', csv: (x: any) => String(x.date).slice(0, 10), render: (x: any) => showDate(x.date) },
            { id: 'number', label: 'Receipt', key: 'number', render: (x: any) => <>{x.number}{x.status === 'refunded' && <small> · refunded</small>}</> },
            { id: 'client', label: 'Client', key: 'customerName' },
            { id: 'scheme', label: 'Scheme · member', sortBy: (x: any) => `${x.insurance.insurer} · ${x.insurance.scheme} · ${x.insurance.memberNo}`, render: (x: any) => `${x.insurance.insurer} · ${x.insurance.scheme} · ${x.insurance.memberNo}` },
            { id: 'paid', label: 'Patient paid', num: true, sortBy: (x: any) => x.paid ?? 0, render: (x: any) => fmt(x.paid ?? 0) },
            { id: 'insurer', label: 'Insurer', num: true, sortBy: (x: any) => insurerShare(x), render: (x: any) => fmt(insurerShare(x)) },
          ]} />
      </div>
      {pay && <PaymentModal title={`Payment from ${pay.name}`} kind="insurer" partyId={pay.id} max={pay.owed} onClose={() => setPay(null)} />}
      {edit && (
        <Modal title={edit._new ? 'Add insurer' : `Edit ${edit.name}`} onClose={() => setEdit(null)} wide>
          <div className="form-grid">
            <label className="field"><span>Name <b className="text-danger">*</b></span><input autoFocus aria-label="Insurer name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Jubilee Health" /></label>
            <label className="field"><span>Phone</span><input value={edit.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
            <label className="field"><span>Email (for claims)</span><input type="email" value={edit.email || ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
            {!edit._new && <label className="field check"><input type="checkbox" checked={!!edit.archived} onChange={(e) => setEdit({ ...edit, archived: e.target.checked })} /><span>Archived (not offered at the till)</span></label>}
          </div>
          <h4>Schemes</h4>
          <p className="muted">The patient pays the co-pay (the percentage, or the fixed amount if that is more). Above the cover limit per sale, the patient pays the rest. 0 = no limit.</p>
          <div className="table-wrap"><table>
            <thead><tr><th>Scheme</th><th>Co-pay %</th><th>Fixed co-pay</th><th>Cover limit per sale</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {edit.schemes.map((s: any) => (
                <tr key={s.id}>
                  <td><input aria-label="Scheme name" value={s.name} onChange={(e) => setScheme(s.id, { name: e.target.value })} placeholder="e.g. Gold" /></td>
                  <td><input aria-label="Co-pay %" type="number" min="0" max="100" step="any" value={s.copayPct} onChange={(e) => setScheme(s.id, { copayPct: e.target.value })} /></td>
                  <td><input aria-label="Fixed co-pay" type="number" min="0" step="any" value={s.copayFixed} onChange={(e) => setScheme(s.id, { copayFixed: e.target.value })} /></td>
                  <td><input aria-label="Cover limit" type="number" min="0" step="any" value={s.limit} onChange={(e) => setScheme(s.id, { limit: e.target.value })} /></td>
                  <td><button className="icon-btn" aria-label="Remove scheme" onClick={() => setEdit({ ...edit, schemes: edit.schemes.filter((x: any) => x.id !== s.id) })}><Trash2 size={16} /></button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <button data-act="go" className="btn sm" onClick={() => setEdit({ ...edit, schemes: [...edit.schemes, blankScheme()] })}><Plus size={14} />Add scheme</button>
          <div className="form-actions">
            <button data-act="plain" className="btn" onClick={() => setEdit(null)}>Cancel</button>
            <button data-act="go" className="btn primary" onClick={save}>Save</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
