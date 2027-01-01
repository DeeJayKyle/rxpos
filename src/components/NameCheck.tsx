// Tidy names (the owner's request, 2026-11-20): consistent medicine names, suggested by the house style (src/medname.ts)
// and, on request, by AI (POST /api/ai/names). NOTHING is renamed until a person ticks the suggestions they agree
// with (none is ticked at first), may correct them, and approves; every rename is audited.
import { useState } from 'react';
import { SpellCheck, Loader2 } from 'lucide-react';
import { Modal } from '../ui.tsx';
import { useStore, put, audit, del, move, addBatch } from '../store.tsx';
import { mergeGroups, mergedRecord } from '../medmerge.ts';
import { ask, toast } from '../feedback.tsx';
import { aiNames } from '../cloud.ts';
import { nameSuggestions, safeRename } from '../medname.ts';

export default function NameCheck({ onClose }: any) {
  const { db, update, user, branchId, syncCfg, features, products: live, batchesOf, can } = useStore();
  const products = db.products;
  const [rows, setRows] = useState(() => nameSuggestions(products).map((x) => ({ ...x, by: 'style', on: false })));
  const [busy, setBusy] = useState('');
  const [aiFrom, setAiFrom] = useState(0); // the next medicines the AI looks at (60 at a time)
  // the same item under different names: merged only after a person approves each group (src/medmerge.ts)
  const canMerge = can('medicines.manage') && can('stock.adjust');
  const [groups, setGroups] = useState(() => mergeGroups(live).map((g) => ({ ...g, on: false })));
  const setGroup = (i: any, patch: any) => setGroups((list) => list.map((g, k) => (k === i ? { ...g, ...patch } : g)));
  const branches = db.branches?.length ? db.branches.map((b: any) => b.id) : [branchId];
  const stockIn = (id: any) => branches.reduce((a: any, br: any) => a + batchesOf(id, br).reduce((x: any, b: any) => x + Math.max(0, b.qty), 0), 0);
  const merge = async () => {
    const chosen = groups.filter((g) => g.on);
    if (!chosen.length) return;
    const lines = chosen.map((g) => { const k = g.items.find((p: any) => p.id === g.keep); return `${g.items.filter((p: any) => p.id !== g.keep).map((p: any) => p.name).join(', ')} → ${k.name}`; });
    if (!(await ask({ title: `Merge ${chosen.length} group${chosen.length === 1 ? '' : 's'} of the same item?`, message: 'The kept medicine takes over the others\' stock (batch by batch, in every branch, recorded as "Merge" stock moves), their barcode and packs, and keeps their names so searches and invoices still find it. The others are then removed. Past sales and deliveries are not changed.', effects: lines.slice(0, 8).concat(lines.length > 8 ? [`and ${lines.length - 8} more`] : []), confirmText: 'Approve and merge' }))) return;
    try {
      await update((d: any) => {
        d._everyBranch = true;
        for (const g of chosen) {
          const keepRec = d.products.find((p: any) => p.id === g.keep) || g.items.find((p: any) => p.id === g.keep);
          const gone = g.items.filter((p: any) => p.id !== g.keep).map((p: any) => d.products.find((x: any) => x.id === p.id) || p);
          for (const o of gone) for (const br of branches) for (const b of batchesOf(o.id, br)) {
            if (!(b.qty > 0)) continue;
            const nb = addBatch(d, { productId: keepRec.id, batch: b.batch === '—' ? '' : b.batch, expiry: b.expiry, cost: b.cost });
            move(d, { productId: o.id, qty: -b.qty, type: 'Merge', ref: `into ${keepRec.name}`, user: user.name, batchId: b.legacy ? null : b.id, branchId: br });
            move(d, { productId: keepRec.id, qty: b.qty, type: 'Merge', ref: `from ${o.name}`, user: user.name, batchId: nb.id, branchId: br });
          }
          const rec = mergedRecord(keepRec, gone);
          for (const k of ['stock', 'totalStock', 'next']) delete rec[k]; // worked out on each device, never stored
          put(d, 'products', rec);
          for (const o of gone) del(d, 'products', o.id);
          audit(d, user, 'Medicines merged (approved)', `${gone.map((o: any) => o.name).join(', ')} → ${keepRec.name}`, branchId);
        }
      });
      toast(`${chosen.length} group${chosen.length === 1 ? '' : 's'} merged`, 'success');
      setGroups((list) => list.filter((g) => !g.on));
    } catch (e: any) { toast('Nothing was merged: ' + e.message, 'error'); }
  };
  const set = (id: any, patch: any) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const ticked = rows.filter((x) => x.on && safeRename(x.from, x.to));
  const askAi = async () => {
    if (!navigator.onLine) return toast('Suggestions need the internet.', 'warn');
    const done = new Set<any>(rows.map((x) => x.id));
    const next = products.slice(aiFrom).filter((p: any) => !done.has(p.id)).slice(0, 60);
    if (!next.length) return toast('Every medicine has been looked at.');
    setBusy(`Checking ${next.length} names…`);
    try {
      const r = await aiNames(syncCfg, next.map((p: any) => ({ id: p.id, name: p.name, generic: p.generic, form: p.form })));
      const byId = new Map<any, any>(products.map((p: any) => [p.id, p]));
      const add = (r.suggestions || []).filter((x: any) => byId.has(x.id) && !done.has(x.id)).map((x: any) => ({ id: x.id, from: byId.get(x.id).name, to: x.name, why: x.why || 'Suggested', by: 'ai', on: false }));
      setRows((list) => [...list, ...add]);
      setAiFrom(products.indexOf(next.at(-1)) + 1);
      toast(add.length ? `${add.length} suggestion${add.length === 1 ? '' : 's'}: tick the ones you agree with` : 'Nothing to change in these names');
    } catch (e: any) { toast(e.message || 'Suggestions could not be reached', 'error'); }
    finally { setBusy(''); }
  };
  const apply = async () => {
    if (!ticked.length) return;
    if (!(await ask({ title: `Rename ${ticked.length} medicine${ticked.length === 1 ? '' : 's'}?`, message: 'The new names are used everywhere (the till, reports, every device). Stock, prices and history stay as they are.', effects: ticked.slice(0, 6).map((x) => `${x.from} → ${x.to}`).concat(ticked.length > 6 ? [`and ${ticked.length - 6} more`] : []), confirmText: 'Approve and rename' }))) return;
    try {
      await update((d: any) => {
        d._everyBranch = true;
        for (const x of ticked) {
          const rec = d.products.find((p: any) => p.id === x.id);
          if (!rec || rec.name !== x.from) continue; // changed meanwhile: left alone
          put(d, 'products', { ...rec, name: x.to.trim() });
          audit(d, user, 'Medicine renamed (approved suggestion)', `${x.from} → ${x.to.trim()} (${x.by === 'ai' ? 'suggested' : 'house style'})`, branchId);
        }
      });
      toast(`${ticked.length} name${ticked.length === 1 ? '' : 's'} changed`, 'success');
      setRows((r) => r.filter((x) => !ticked.includes(x)));
    } catch (e: any) { toast('Nothing was renamed: ' + e.message, 'error'); }
  };
  return (
    <Modal wide title="Tidy medicine names" onClose={busy ? () => {} : onClose}>
      <p className="muted small">Suggestions for one consistent style (“Paracetamol 500mg Tablets”). Nothing changes until you tick the ones you agree with and approve. You can correct a suggestion before approving. Strengths and pack numbers are never changed.</p>
      <div className="row gap wrap">
        {features.ai !== false && <button data-act="plain" type="button" className="btn ghost" disabled={!!busy} onClick={askAi}>{busy ? <><Loader2 size={16} className="spin" />{busy}</> : <><SpellCheck size={16} />Suggest names ({aiFrom ? 'next 60 names' : 'first 60 names'})</>}</button>}
        {rows.length > 0 && <button data-act="plain" type="button" className="btn ghost" onClick={() => setRows((r) => r.map((x) => ({ ...x, on: true })))}>Tick all</button>}
        {rows.some((x) => x.on) && <button data-act="plain" type="button" className="btn ghost" onClick={() => setRows((r) => r.map((x) => ({ ...x, on: false })))}>Untick all</button>}
      </div>
      <div className="table-wrap scroll-55 mt-3">
        <table className="name-check">
          <thead><tr><th aria-label="Actions" /><th>Now</th><th>Suggested</th><th>Why</th></tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id} className={x.on ? 'on' : ''}>
                <td><input type="checkbox" checked={x.on} onChange={(e) => set(x.id, { on: e.target.checked })} aria-label={`Approve renaming ${x.from}`} /></td>
                <td>{x.from}</td>
                <td><input value={x.to} onChange={(e) => set(x.id, { to: e.target.value })} aria-label={`New name for ${x.from}`} className={safeRename(x.from, x.to) ? '' : 'field-error'} title={safeRename(x.from, x.to) ? '' : 'Keep every number (strength, pack) of the name'} /></td>
                <td className="muted small">{x.why}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={4} className="muted">The names already follow the house style.{features.ai !== false ? ' Press Suggest names to check spelling too.' : ''}</td></tr>}
          </tbody>
        </table>
      </div>
      {groups.length > 0 && (
        <div className="merge-groups" data-testid="merge-groups">
          <h4>The same item under different names ({groups.length})</h4>
          <p className="muted small">Same words, strength and form. Choose the name to keep and tick the groups to merge; nothing is merged until you approve.{!canMerge ? ' Merging needs the permissions to manage medicines and adjust stock.' : ''}</p>
          {groups.map((g, i) => (
            <div key={g.ids.join()} className={'merge-group' + (g.on ? ' on' : '')}>
              <label className="check"><input type="checkbox" disabled={!canMerge} checked={g.on} onChange={(e) => setGroup(i, { on: e.target.checked })} aria-label={`Merge ${g.items.map((p: any) => p.name).join(' and ')}`} /> Merge</label>
              <div className="grow">
                {g.items.map((p: any) => (
                  <label key={p.id} className="merge-item"><input type="radio" name={'keep-' + i} checked={g.keep === p.id} onChange={() => setGroup(i, { keep: p.id })} /> {p.name} <small className="muted">· {stockIn(p.id)} in stock{p.barcode ? ` · ${p.barcode}` : ''}{g.keep === p.id ? ' · kept' : ''}</small></label>
                ))}
              </div>
            </div>
          ))}
          {canMerge && <div className="row end"><button data-act="go" type="button" className="btn primary" disabled={!groups.some((g) => g.on)} onClick={merge}>Approve and merge {groups.filter((g) => g.on).length || ''}</button></div>}
        </div>
      )}
      <div className="form-actions">
        <button data-act="plain" type="button" className="btn ghost" onClick={onClose} disabled={!!busy}>Close</button>
        <button data-act="go" type="button" className="btn primary" disabled={!ticked.length || !!busy} onClick={apply}>Approve and rename {ticked.length || ''}</button>
      </div>
    </Modal>
  );
}
