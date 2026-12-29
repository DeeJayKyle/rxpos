// Settings → Alerts: the medicines to text about as soon as they run low (1.56; the cloud sends it, worker/lowstock.ts).
import { useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useStore, audit } from '../store.tsx';
import { SearchBox } from '../ui.tsx';
import { toast } from '../feedback.tsx';
import { isKit } from '../kits.ts';

const MAX = 50;
export function LowStockSms({ onSaved }: any) {
  const { db, saveSettings, update, user, branchId, can } = useStore();
  const [f, setF] = useState<any>(() => ({ on: false, ids: [], phones: '', ...(db.settings.lowSms || {}) }));
  const [q, setQ] = useState('');
  const ql = q.trim().toLowerCase();
  const found = ql ? db.products.filter((p: any) => !isKit(p) && !f.ids.includes(p.id) && `${p.name} ${p.generic || ''} ${p.barcode || ''}`.toLowerCase().includes(ql)).slice(0, 8) : [];
  if (!can('settings.manage')) return null;
  const save = async (e: any) => {
    e.preventDefault();
    if (f.on && !f.ids.length) return toast('Choose at least one medicine', 'warn');
    if (f.on && !String(f.phones || db.settings.summaryPhones || '').trim()) return toast('Add a phone number to text', 'warn');
    const lowSms = { on: !!f.on, ids: f.ids, phones: String(f.phones || '').trim() };
    await saveSettings({ ...db.settings, lowSms });
    onSaved?.(lowSms); // the page's own copy, or its next save would put the old list back
    update((d: any) => audit(d, user, 'Settings changed', `Low-stock text: ${f.on ? `on, ${f.ids.length} medicine${f.ids.length === 1 ? '' : 's'}` : 'off'}`, branchId));
    toast('Low-stock text saved');
  };
  return (
    <form className="card" onSubmit={save} data-testid="low-sms">
      <h3><BellRing size={18} />Text me when a medicine runs low</h3>
      <p className="muted small">For the few medicines you can&apos;t be without. One SMS when a medicine reaches its alert level at a branch, between 7 am and 9 pm, and not again until it has been restocked. A medicine with no alert level is texted when none is left. It uses this pharmacy&apos;s SMS account, and sales made offline count once they sync.</p>
      <label className="field check"><input type="checkbox" checked={!!f.on} onChange={(e) => setF({ ...f, on: e.target.checked })} /><span>Send the text</span></label>
      <label className="field full"><span>Phones (up to 3, separated by commas)</span><input type="text" inputMode="tel" value={f.phones || ''} placeholder={db.settings.summaryPhones ? `Same as the daily summary: ${db.settings.summaryPhones}` : '0772 123 456'} onChange={(e) => setF({ ...f, phones: e.target.value })} /></label>
      {f.ids.length < MAX && <div className="picker">
        <SearchBox value={q} onChange={setQ} placeholder="Search a medicine to watch…" />
        {found.length > 0 && <div className="picker-list">{found.map((p: any) => <button key={p.id} type="button" onClick={() => { setF({ ...f, ids: [...f.ids, p.id] }); setQ(''); }}>{p.name} <small className="muted">alert at {p.reorder || 0}</small></button>)}</div>}
      </div>}
      <div className="row gap wrap">{f.ids.map((id: any) => { const p = db.products.find((x: any) => x.id === id); return (
        <span key={id} className="chip">{p?.name || 'Medicine removed'} <small className="muted">at {p?.reorder || 0}</small> <button type="button" className="icon-btn" aria-label={`Stop watching ${p?.name || 'this medicine'}`} onClick={() => setF({ ...f, ids: f.ids.filter((x: any) => x !== id) })}><X size={14} /></button></span>); })}</div>
      <button data-act="go" className="btn primary">Save</button>
    </form>
  );
}
