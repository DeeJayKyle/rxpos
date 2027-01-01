import { MiniCountCard } from '../components/MiniCount.tsx';
import { useState, useMemo, useRef, useEffect } from 'react';
import { ClipboardCheck, Plus, Minus, ArrowLeft, Check, EyeOff, Eye, ScanLine, Trash2, PackagePlus, Download, CheckCircle2, AlertTriangle, Play, Ban } from 'lucide-react';
import { DataTable } from '../datatable.tsx';
import { useStore, uid, now, today, put, del, move, addBatch, audit, downloadFile, toCSV, daysUntil } from '../store.tsx';
import { Modal, Tabs, Empty, PdfButton, ExportMenu, PageTip } from '../ui.tsx';
import { ask, toast } from '../feedback.tsx';
import { CameraButton, CameraScanner } from '../camscan.tsx';
import { useMedicineOrder, MedicineOrderPicker, groupedRows, useFolded } from '../medgroups.tsx';
import { ChevronDown } from 'lucide-react';
import { showDate, showDateTime, dateLocale } from '../showdate.ts';
import { DateInput } from '../fields.tsx';
import { countDiff, lotKey, CORRECTIONS, packSlip, packText, scanStep } from '../stockcount.ts';
import { mainPack } from '../packs.ts';
import { useManagerApproval, useApprovalBox } from '../components/ManagerApproval.tsx';
import { lossLimit, needsApproval } from '../stockcontrol.ts';

/*
 * Stock take: count what is physically on the shelves and make RxPOS match it.
 *
 * A count is a `stockCounts` record (what is being counted, at which branch) plus one `countItems` record per medicine
 * counted, so several people can count different shelves at the same time on different devices without overwriting
 * each other. Each counted batch keeps the system quantity at the moment it was counted; posting books the difference
 * (counted − system then) as a "Stock count" movement. Sales made while the count is going on are therefore not lost.
 * Stock audit (26 Nov 2026, src/stockcount.ts): each counted batch also keeps WHEN it was counted (`at`), and the
 * difference is worked out from the ledger as it is when shown and posted: counted + what really moved on that batch
 * since − its stock now. A sale made on another till before the count but synced after it is no longer taken off
 * twice, and a batch corrected by another count (or an inventory edit) in the meantime is not corrected twice.
 */

const LEGACY = 'lb-'; // stock recorded before batches existed (see store.batchesOf)
const itemId = (countId: any, productId: any) => countId + ':' + productId;
const numOr = (v: any, d = 0) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));

/** System batches of a medicine at this branch that hold (or once held) stock, earliest expiry first */
const systemBatches = (batchesOf: any, pid: any) => batchesOf(pid).filter((b: any) => b.qty !== 0);

/** Differences of one counted medicine: [{ ...line, diff, value }]; live (useLive) gives a timed line's stock now */
function linesWithDiff(item: any, p: any, live: any) {
  return (item?.lines || []).map((l: any) => {
    const diff = l.at && live ? countDiff(l, live(item.productId, l)) : numOr(l.qty) - numOr(l.sys);
    return { ...l, diff, value: diff * (numOr(l.cost) || p?.cost || 0) };
  });
}

/**
 * For counted lines with a time: { current, after } of their batch at this branch (src/stockcount.ts countDiff). The
 * real stock changes after the earliest counted time are grouped by batch once, so a full stock take stays quick.
 */
function useLive(items: any, open = true) {
  const { db, stockIndex, branchId } = useStore();
  return useMemo(() => {
    if (!open) return null; // a posted count shows what was counted against the system then (its own posting is in stock now)
    let first = null;
    for (const it of items || []) for (const l of it.lines || []) if (l.at && (!first || l.at < first)) first = l.at;
    const later = new Map<any, any>();
    if (first) for (const m of db.movements) {
      if (String(m.date || '') <= first || CORRECTIONS.has(m.type)) continue;
      const k = lotKey(m.branchId, m.productId, m.batchId);
      (later.get(k) || later.set(k, []).get(k)).push(m);
    }
    return (productId: any, l: any) => {
      if (!l.batchId) return { current: 0, after: 0 }; // a batch found on the shelf that RxPOS didn't have
      const k = lotKey(branchId, productId, String(l.batchId).startsWith(LEGACY) ? null : l.batchId);
      const after = (later.get(k) || []).reduce((a: any, m: any) => a + (String(m.date) > l.at ? Number(m.qty) || 0 : 0), 0);
      return { current: stockIndex.batch.get(k) || 0, after };
    };
  }, [items, open, db.movements, stockIndex, branchId]);
}

function summarise(count: any, items: any, productById: any, live: any) {
  let counted = 0, matched = 0, short = 0, over = 0, shortValue = 0, overValue = 0;
  for (const it of items) {
    counted++;
    const ls = linesWithDiff(it, productById.get(it.productId), live);
    const d = ls.reduce((a: any, l: any) => a + l.diff, 0);
    const v = ls.reduce((a: any, l: any) => a + l.value, 0);
    if (ls.every((l: any) => l.diff === 0)) matched++;
    else if (d < 0 || v < 0) { short++; } else over++;
    for (const l of ls) { if (l.value < 0) shortValue += -l.value; else overValue += l.value; }
  }
  const scope = (count.productIds || []).length;
  return { counted, matched, short, over, shortValue, overValue, net: overValue - shortValue, scope };
}

export default function StockCount() {
  const { db } = useStore();
  const [openId, setOpenId] = useState<any>(null);
  const count = openId && db.stockCounts.find((c: any) => c.id === openId);
  return count ? <CountSheet count={count} onBack={() => setOpenId(null)} /> : <CountList onOpen={setOpenId} />;
}

// ---------------------------------------------------------------------------------------------------------------
function CountList({ onOpen }: any) {
  const { db, fmt, branchId, branch, can, costs } = useStore();
  const [starting, setStarting] = useState(false);
  const mine = db.stockCounts.filter((c: any) => c.branchId === branchId);
  const open = mine.filter((c: any) => c.status === 'open');
  const done = mine.filter((c: any) => c.status !== 'open');
  const counts = useMemo(() => { const m: Record<string, any> = {}; for (const i of db.countItems) m[i.countId] = (m[i.countId] || 0) + 1; return m; }, [db.countItems]);
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Stock Count</h1><div className="sub">{branch?.name} · posting a count corrects the stock</div></div>
        {can('stock.count') || can('stock.adjust') ? <button data-act="go" className="btn primary" onClick={() => setStarting(true)}><Plus size={16} />New stock count</button> : null}
      </div>
      <PageTip id="stock-count" title="How a count works"><div className="count-steps">
        <div><b>1</b><span><strong>Start a count</strong><small>Whole pharmacy, one shelf, a formulation, or a quick spot check</small></span></div>
        <div><b>2</b><span><strong>Count &amp; scan</strong><small>Type or scan what is on the shelf. Several people can count at once</small></span></div>
        <div><b>3</b><span><strong>Review &amp; post</strong><small>See shortages and extras, then post to make stock match</small></span></div>
      </div></PageTip>
      <MiniCountCard onOpen={onOpen} />
      <h3>In progress</h3>
      {!open.length && <div className="card"><Empty>No count in progress. Start one with “New stock count”.</Empty></div>}
      <div className="count-cards">
        {open.map((c: any) => {
          const n = counts[c.id] || 0, of = (c.productIds || []).length;
          const pct = of ? Math.min(100, Math.round((n / of) * 100)) : 0;
          return (
            <button key={c.id} className="card count-card" onClick={() => onOpen(c.id)}>
              <div className="row between"><strong>{c.name}</strong>{c.blind && <span className="badge"><EyeOff size={11} />Blind</span>}</div>
              <small className="muted">{c.scopeLabel} · started by {c.startedBy} {showDateTime(c.startedAt)}</small>
              <div className="progress"><i style={{ width: pct + '%' }} /></div>
              <div className="row between small"><span>{n} of {of} counted</span><span className="row gap"><Play size={13} />Continue</span></div>
            </button>
          );
        })}
      </div>
      <h3>History</h3>
      <DataTable id="stock-counts" className="phone-rows" rows={done} sort={['posted', -1]} csv="stock-counts" empty="No finished counts yet. A stock count you post shows here with what was found over or short." columns={[
        { id: 'name', label: 'Count', key: 'name', render: (c: any) => <><strong>{c.name}</strong><br /><small className="muted">{c.scopeLabel}</small></> },
        { id: 'status', label: 'Status', key: 'status', render: (c: any) => (c.status === 'posted' ? <span className="badge ok">Posted</span> : <span className="badge warn">Cancelled</span>) },
        { id: 'posted', label: 'Posted', sortBy: (c: any) => c.postedAt || '', render: (c: any) => (c.postedAt ? <>{showDate(c.postedAt)}<br /><small className="muted">{c.postedBy}</small></> : '—') },
        { id: 'counted', label: 'Counted', num: true, sortBy: (c: any) => c.summary?.counted ?? null, render: (c: any) => c.summary?.counted ?? '—' },
        { id: 'matched', label: 'Matched', num: true, sortBy: (c: any) => c.summary?.matched ?? null, render: (c: any) => c.summary?.matched ?? '—' },
        { id: 'short', label: 'Short', num: true, sortBy: (c: any) => c.summary?.short ?? null, render: (c: any) => (c.summary ? <span className={c.summary.short ? 'text-danger' : ''}>{c.summary.short}</span> : '—') },
        { id: 'over', label: 'Extra', num: true, sortBy: (c: any) => c.summary?.over ?? null, render: (c: any) => c.summary?.over ?? '—' },
        ...(costs ? [{ id: 'net', label: 'Net value', num: true, sortBy: (c: any) => c.summary?.net ?? null, render: (c: any) => (c.summary ? <span className={c.summary.net < 0 ? 'text-danger' : c.summary.net > 0 ? 'text-ok' : ''}>{fmt(c.summary.net)}</span> : '—') }] : []),
        { id: 'actions', label: 'Actions', noExport: true, className: 'actions', render: (c: any) => <button data-act="view" className="btn sm ghost" onClick={() => onOpen(c.id)}>View</button> },
      ]} />
      {starting && <NewCount onClose={() => setStarting(false)} onStarted={(id: any) => { setStarting(false); onOpen(id); }} />}
    </div>
  );
}

function NewCount({ onClose, onStarted }: any) {
  const { db, products, batchesOf, update, user, branchId, fmt, numberFor, costs } = useStore();
  const stocked = useMemo(() => products.filter((p: any) => p.stock !== 0), [products]);
  const shelves = useMemo(() => [...new Set<any>(stocked.map((p: any) => (p.shelf || '').trim()).filter(Boolean))].sort(), [stocked]);
  const forms = useMemo(() => [...new Set<any>(stocked.map((p: any) => p.form).filter(Boolean))].sort(), [stocked]);
  const warn = db.settings.expiryWarnDays || 90;
  const [f, setF] = useState<any>({ name: `Stock count ${new Date().toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })}`, scope: 'all', shelf: shelves[0] || '', form: forms[0] || '', size: 20, blind: true });
  const value = (p: any) => batchesOf(p.id).reduce((a: any, b: any) => a + Math.max(0, b.qty) * (b.cost || p.cost || 0), 0);
  const pickList = () => {
    switch (f.scope) {
      case 'shelf': return stocked.filter((p: any) => (p.shelf || '').trim() === f.shelf);
      case 'form': return stocked.filter((p: any) => p.form === f.form);
      case 'expiring': return stocked.filter((p: any) => batchesOf(p.id).some((b: any) => b.qty > 0 && b.expiry && daysUntil(b.expiry) <= warn));
      case 'value': return stocked.slice().sort((a: any, b: any) => value(b) - value(a)).slice(0, Math.max(1, numOr(f.size, 20)));
      case 'random': return stocked.slice().sort(() => Math.random() - 0.5).slice(0, Math.max(1, numOr(f.size, 20)));
      case 'empty': return [];
      default: return stocked;
    }
  };
  const list = pickList();
  const label = { all: 'All medicines in stock', shelf: `Shelf ${f.shelf}`, form: f.form, expiring: `Expiring within ${warn} days`, value: `Top ${f.size} by value`, random: `Spot check of ${f.size}`, empty: 'Scan as you go' }[f.scope as 'all'];
  const start = (e: any) => {
    e.preventDefault();
    if (f.scope !== 'empty' && !list.length) return toast('Nothing to count in that choice', 'warn');
    const byShelf = (a: any, b: any) => (a.shelf || '~').localeCompare(b.shelf || '~') || a.name.localeCompare(b.name);
    const rec = { id: uid(), number: '', name: f.name.trim() || 'Stock count', date: now(), branchId, scope: f.scope, scopeLabel: label,
      productIds: (f.scope === 'random' ? list : list.slice().sort(byShelf)).map((p: any) => p.id), blind: !!f.blind, status: 'open', startedBy: user.name, startedAt: now() };
    update((d: any) => { rec.number = numberFor(d, 'SC'); put(d, 'stockCounts', rec); audit(d, user, 'Stock count started', `${rec.name} (${label}, ${rec.productIds.length} items)`, branchId); });
    onStarted(rec.id);
  };
  const opt = (k: any, title: any, sub: any, extra?: any) => (
    <label className={'scope-opt' + (f.scope === k ? ' on' : '')}>
      <input type="radio" name="scope" checked={f.scope === k} onChange={() => setF({ ...f, scope: k })} />
      <span className="grow"><strong>{title}</strong><small className="muted">{sub}</small>{f.scope === k && extra}</span>
    </label>
  );
  return (
    <Modal title="New stock count" onClose={onClose} wide>
      <form onSubmit={start} className="stack">
        <label className="field"><span>Name</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <div className="scope-grid">
          {opt('all', 'Full stock take', `${stocked.length} medicines in stock here, in shelf order`)}
          {opt('shelf', 'One shelf / location', shelves.length ? `${shelves.length} shelves set on medicines` : 'Set shelves in Quick Edit to use this',
            shelves.length > 0 && <select value={f.shelf} onChange={(e) => setF({ ...f, shelf: e.target.value })}>{shelves.map((x) => <option key={x}>{x}</option>)}</select>)}
          {opt('form', 'One formulation', 'e.g. all syrups or all injectables',
            <select value={f.form} onChange={(e) => setF({ ...f, form: e.target.value })}>{forms.map((x) => <option key={x}>{x}</option>)}</select>)}
          {opt('expiring', 'Expiring stock', `Batches expiring within ${warn} days or expired`)}
          {opt('value', 'Highest value items', 'Count the expensive items more often',
            <input type="number" min="1" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} aria-label="How many" />)}
          {opt('random', 'Random spot check', 'A quick daily check of a few items',
            <input type="number" min="1" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} aria-label="How many" />)}
          {opt('empty', 'Scan as you go', 'Start with an empty list; every item you scan or search is added')}
        </div>
        <label className="field check"><input type="checkbox" checked={f.blind} onChange={(e) => setF({ ...f, blind: e.target.checked })} /><span>Blind count: hide the system quantities while counting (gives honest counts; differences show at review)</span></label>
        <div className="form-actions">
          <span className="grow muted small">{f.scope === 'empty' ? 'Items are added as you count them.' : `${list.length} items${costs ? ` · ${fmt(list.reduce((a: any, p: any) => a + value(p), 0))} at cost` : ''}`}</span>
          <button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button data-act="go" className="btn primary"><ClipboardCheck size={16} />Start counting</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------------------
function CountSheet({ count, onBack }: any) {
  const { db, products, batchesOf, update, user, branchId, fmt, can, costs } = useStore();
  const readOnly = count.status !== 'open';
  const [q, setQ] = useState('');
  const [tab, setTab] = useState(readOnly ? 'diff' : 'todo');
  const [shelf, setShelf] = useState('');
  const [reveal, setReveal] = useState(false);
  const [review, setReview] = useState(false);
  const [limit, setLimit] = useState(150);
  const [cam, setCam] = useState<any>(null); // camera scanner: 'find' an item, or 'count' (each scan counts one pack)
  const tally = cam === 'count';
  const searchRef = useRef<any>(null);
  const sheetRef = useRef<any>(null);
  const blind = count.blind && !reveal && !readOnly;
  const productById = useMemo(() => new Map<any, any>(products.map((p: any) => [p.id, p])), [products]);
  const items = useMemo(() => db.countItems.filter((i: any) => i.countId === count.id), [db.countItems, count.id]);
  const live = useLive(items, count.status === 'open');
  const itemBy = useMemo(() => new Map<any, any>(items.map((i: any) => [i.productId, i])), [items]);
  const ids = useMemo(() => { const s = new Set<any>(count.productIds || []); const extra = items.map((i: any) => i.productId).filter((id: any) => !s.has(id)); return [...(count.productIds || []), ...extra]; }, [count.productIds, items]);
  const all = useMemo(() => ids.map((id) => productById.get(id)).filter(Boolean), [ids, productById]);
  const shelves = useMemo(() => [...new Set<any>(all.map((p) => (p.shelf || '').trim()).filter(Boolean))].sort(), [all]);
  const hasDiff = (p: any) => linesWithDiff(itemBy.get(p.id), p, live).some((l: any) => l.diff !== 0);
  const ql = q.trim().toLowerCase();
  const rows = all.filter((p) => (!shelf || (p.shelf || '').trim() === shelf) && (!ql || `${p.name} ${p.generic || ''} ${p.barcode || ''}`.toLowerCase().includes(ql)) &&
    (tab === 'all' || (tab === 'todo' ? !itemBy.has(p.id) : tab === 'done' ? itemBy.has(p.id) : itemBy.has(p.id) && hasDiff(p))));
  const sum = useMemo(() => summarise(count, items, productById, live), [count, items, productById, live]);
  // step 26 (from the Flutter app): the sheet sorted and grouped by class, therapeutic area, form or shelf, per device
  const [order, setOrder] = useMedicineOrder();
  const [folded, toggleFold] = useFolded();
  const pct = all.length ? Math.round((items.length / all.length) * 100) : 0;
  // medicines not on this count's list yet that match the search: add them by tapping (or scanning their barcode)
  const outside = !readOnly && ql.length > 1 ? products.filter((p: any) => !ids.includes(p.id) && `${p.name} ${p.barcode || ''}`.toLowerCase().includes(ql)).slice(0, 6) : [];

  const saveItem = (p: any, lines: any) => {
    update((d: any) => {
      if (!lines) { if (d.countItems.some((x: any) => x.id === itemId(count.id, p.id))) del(d, 'countItems', itemId(count.id, p.id)); return; }
      put(d, 'countItems', { id: itemId(count.id, p.id), countId: count.id, productId: p.id, name: p.name, branchId, lines, total: lines.reduce((a: any, l: any) => a + numOr(l.qty), 0), by: user.name, at: now() });
    });
  };
  const focusNext = (el: any) => {
    const all = [...document.querySelectorAll<any>('[data-count-input]')];
    const i = all.indexOf(el);
    const next = all[i + 1];
    if (next) { next.focus(); next.select?.(); } else searchRef.current?.focus();
  };
  const onSearchKey = (e: any) => {
    if (e.key !== 'Enter' || !ql) return;
    e.preventDefault();
    const code = products.find((p: any) => p.barcode && p.barcode.toLowerCase() === ql) || (rows.length === 1 ? rows[0] : null) || (rows.length ? null : outside[0]);
    if (!code) return;
    if (!ids.includes(code.id)) addToCount(code);
    setTab('all'); setQ(code.barcode && code.barcode.toLowerCase() === ql ? code.name : q);
    setTimeout(() => { const el = document.querySelector<any>(`[data-count-row="${code.id}"] [data-count-input]`); el?.focus(); el?.select?.(); el?.scrollIntoView({ block: 'center' }); }, 60);
  };
  /** One more pack of this medicine, on its earliest-expiry batch (scan-to-count). Stock is in single units (tablets),
   *  so a scan adds the units of the medicine's largest pack (the box the barcode is on): it added ONE tablet per box
   *  scanned before the stock audit of 26 Nov 2026, and posting such a count set 300 tablets to 3. */
  const tallyOne = (p: any) => {
    const step = scanStep(p), k = step > 1 ? mainPack(p) : null;
    const bs = systemBatches(batchesOf, p.id);
    if (!bs.length) return `${p.name}: no batch recorded here. Add the batch you find on its card`;
    const it = itemBy.get(p.id);
    const lines = bs.map((b: any, i: any) => {
      const saved = it?.lines.find((l: any) => l.batchId === b.id);
      if (i > 0) return saved || { key: b.id, batchId: b.id, batch: b.batch, expiry: b.expiry || '', cost: b.cost || p.cost || 0, sys: b.qty, qty: b.qty, skipped: true };
      const counted = saved && !saved.skipped ? numOr(saved.qty) : 0;
      const kept = saved && !saved.skipped;
      return { key: b.id, batchId: b.id, batch: b.batch, expiry: b.expiry || '', cost: b.cost || p.cost || 0, sys: kept ? saved.sys : b.qty, at: (kept && saved.at) || now(), qty: counted + step };
    });
    for (const l of it?.lines || []) if (!lines.some((x: any) => x.batchId && x.batchId === l.batchId)) lines.push(l);
    saveItem(p, lines);
    const unit = String(p.unit || 'unit').toLowerCase();
    return `${p.name}: ${lines[0].qty} counted (batch ${lines[0].batch}), +${k ? `1 ${k.name} of ${step} ${unit}s` : `1 ${unit}`}`;
  };
  const onCameraCode = (code: any) => {
    const p = products.find((x: any) => x.barcode && x.barcode === code);
    if (!p) return false;
    if (!ids.includes(p.id)) addToCount(p);
    if (tally) return tallyOne(p);
    setCam(null); setTab('all'); setQ(p.name);
    setTimeout(() => { const el = document.querySelector<any>(`[data-count-row="${p.id}"] [data-count-input]`); el?.focus(); el?.select?.(); el?.scrollIntoView({ block: 'center' }); }, 120);
    return p.name;
  };
  const addToCount = (p: any) => {
    update((d: any) => { const c = d.stockCounts.find((x: any) => x.id === count.id); if (c && !c.productIds.includes(p.id)) put(d, 'stockCounts', { ...c, productIds: [...c.productIds, p.id] }); });
  };
  const cancel = async () => {
    if (!(await ask({ title: 'Cancel this count?', message: 'Nothing is changed in stock. The counts entered so far are kept in the history.', confirmText: 'Cancel count', danger: true }))) return;
    update((d: any) => { put(d, 'stockCounts', { ...count, status: 'cancelled', postedBy: user.name, postedAt: now(), summary: sum }); audit(d, user, 'Stock count cancelled', count.name, branchId); });
    onBack();
  };
  // a blind count's file leaves out the system quantity, the difference and its value until the count is posted
  // (they would tell the counters what to find)
  const blindNow = count.blind && !readOnly;
  const exportCsv = () => downloadFile(`${count.name.replace(/[^\w-]+/g, '-')}.csv`, toCSV(all.flatMap((p) => {
    const it = itemBy.get(p.id);
    if (!it) return [{ medicine: p.name, shelf: p.shelf || '', batch: '', expiry: '', ...(blindNow ? {} : { system: p.stock }), counted: '', ...(blindNow ? {} : { difference: '', value: '' }), countedBy: '' }];
    return linesWithDiff(it, p, live).map((l: any) => ({ medicine: p.name, shelf: p.shelf || '', batch: l.batch, expiry: l.expiry, ...(blindNow ? {} : { system: l.sys }), counted: l.qty, ...(blindNow ? {} : { difference: l.diff, value: l.value }), countedBy: it.by }));
  })), 'text/csv');
  const sheetData = () => [{ heading: `${count.name} – count sheet`, head: ['Medicine', 'Shelf', 'Batch', 'Expiry', ...(count.blind ? [] : ['System']), 'Counted'],
    body: all.flatMap((p) => { const bs = systemBatches(batchesOf, p.id); return (bs.length ? bs : [{ batch: '', expiry: '', qty: 0 }]).map((b: any, n: any) => [n ? '' : p.name, n ? '' : p.shelf || '', b.batch || '', b.expiry || '', ...(count.blind ? [] : [String(b.qty)]), '']); }) }];

  return (
    <div className="page count-page">
      <div className="page-head">
        <div>
          <button className="link-btn small" onClick={onBack}><ArrowLeft size={13} />All counts</button>
          <h1>{count.name}</h1>
          <div className="sub">{count.scopeLabel} · {readOnly ? (count.status === 'posted' ? `posted by ${count.postedBy} ${showDateTime(count.postedAt)}` : 'cancelled') : `started by ${count.startedBy}`}</div>
        </div>
        <div className="row gap">
          {count.blind && !readOnly && can('stock.adjust') && <button data-act="view" className="btn ghost" onClick={() => setReveal((r) => !r)}>{reveal ? <><EyeOff size={16} />Hide system qty</> : <><Eye size={16} />Show system qty</>}</button>}
          {/* one header pattern (1.45): downloads sit under the one Export menu, like Sales and every list */}
          <ExportMenu>
            <PdfButton data={sheetData} title={count.name} subtitle={`${count.scopeLabel} · ${all.length} items`} label="Count sheet" />
            <button data-act="file" className="btn ghost tool-btn" title="Download as a spreadsheet (CSV)" onClick={exportCsv}><Download size={16} /><span className="tool-label">CSV</span></button>
          </ExportMenu>
          {!readOnly && <button data-act="plain" className="btn ghost" onClick={cancel}><Ban size={16} />Cancel</button>}
          {!readOnly && <button data-act="view" className="btn primary" disabled={!items.length} onClick={() => setReview(true)}><CheckCircle2 size={16} />Review &amp; post</button>}
        </div>
      </div>

      <div className="card count-progress">
        <div className="row between gap wrap">
          <strong>{items.length} of {all.length} counted ({pct}%)</strong>
          <span className="small muted">{sum.matched} match{blind ? '' : <> · <span className="text-danger">{sum.short} short{costs && <> ({fmt(sum.shortValue)})</>}</span> · <span className="text-ok">{sum.over} extra{costs && <> ({fmt(sum.overValue)})</>}</span></>}</span>
        </div>
        <div className="progress big"><i style={{ width: pct + '%' }} /></div>
      </div>

      {!readOnly && (
        <div className="count-search">
          <ScanLine size={20} />
          <input ref={searchRef} autoFocus className="search big" placeholder="Scan a barcode or type a medicine name, then Enter" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} />
          {q && <button className="icon-btn" aria-label="Clear search" onClick={() => { setQ(''); searchRef.current?.focus(); }}>×</button>}
          <CameraButton data-act="plain" className="btn ghost cam-btn" label="Scan to find an item" onClick={() => setCam('find')} />
          {navigator.mediaDevices?.getUserMedia as any && <button data-act="file" type="button" className="btn ghost cam-count" title="Scan & count: each scan counts one pack" onClick={() => setCam('count')}><ScanLine size={16} />Scan &amp; count</button>}
        </div>
      )}
      {cam && <CameraScanner title={tally ? 'Scan & count: each scan counts one pack' : 'Scan to find an item'} onClose={() => setCam(null)} onCode={onCameraCode} continuous={tally}
        extra={tally && <p className="small muted">Each pack goes on its earliest-expiry batch; set other batches on the item's card.</p>} />}
      {outside.length > 0 && (
        <div className="card outside">
          <small className="muted">Not on this count's list. Tap to add and count it:</small>
          <div className="row gap">{outside.map((p: any) => <button key={p.id} className="chip" onClick={() => { addToCount(p); setTab('all'); setQ(p.name); }}><PackagePlus size={13} />{p.name}</button>)}</div>
        </div>
      )}

      <div className="row between gap wrap">
        <Tabs value={tab} onChange={(t: any) => { setTab(t); setLimit(150); }} tabs={[['todo', `To count (${all.length - items.length})`], ['done', `Counted (${items.length})`], ...(blind ? [] : [['diff', `Differences (${sum.short + sum.over})`]]), ['all', 'All']]} />
        <MedicineOrderPicker value={order} onChange={setOrder} />
        {shelves.length > 1 && <select value={shelf} onChange={(e) => setShelf(e.target.value)} aria-label="Shelf"><option value="">All shelves</option>{shelves.map((x) => <option key={x}>{x}</option>)}</select>}
      </div>

      <div className="count-list" ref={sheetRef}>
        {groupedRows(rows.slice(0, limit), order, folded).map((r: any) => (r.heading !== undefined
          ? <button key={'g:' + r.heading} type="button" className="count-group link-btn" aria-expanded={!r.folded} onClick={() => toggleFold(r.heading)}><ChevronDown size={14} style={{ transform: r.folded ? 'rotate(-90deg)' : '' }} /><strong>{r.heading}</strong> <span className="muted">({r.count})</span></button>
          : <CountRow key={r.p.id} p={r.p} item={itemBy.get(r.p.id)} blind={blind} readOnly={readOnly} onSave={saveItem} focusNext={focusNext} live={live} />))}
        {rows.length > limit && <button data-act="view" className="btn ghost block" onClick={() => setLimit((l) => l + 150)}>Show more ({rows.length - limit} left)</button>}
        {!rows.length && <div className="card"><Empty>{tab === 'todo' && all.length ? 'Everything here is counted 🎉 Review & post when ready.' : ql ? 'Nothing matches. Scan or type another name.' : 'Nothing here'}</Empty></div>}
      </div>

      {review && <ReviewPost count={count} items={items} all={all} sum={sum} onClose={() => setReview(false)} onPosted={onBack} />}
    </div>
  );
}

/** One medicine on the count: a single box when it has one batch, a box per batch otherwise; extra batches can be added */
function CountRow({ p, item, blind, readOnly, onSave, focusNext, live }: any) {
  const { batchesOf, db } = useStore();
  const sys = systemBatches(batchesOf, p.id);
  const warn = db.settings.expiryWarnDays || 90;
  // what is shown: every system batch, plus batches found on the shelf that RxPOS didn't know about
  const lines = useMemo(() => {
    const out = sys.map((b: any) => {
      const saved = item?.lines.find((l: any) => l.batchId === b.id);
      return { key: b.id, batchId: b.id, batch: b.batch, expiry: b.expiry || '', cost: b.cost || p.cost || 0, sysNow: b.qty, sys: saved ? saved.sys : b.qty, qty: saved && !saved.skipped ? saved.qty : '' };
    });
    for (const l of item?.lines || []) if (!out.some((o: any) => o.batchId === l.batchId && l.batchId)) out.push({ ...l, key: l.key || l.batchId || l.batch, sysNow: 0 });
    return out;
  }, [sys, item, p.cost]);
  const [draft, setDraft] = useState<any>({});
  const [adding, setAdding] = useState<any>(null);
  useEffect(() => setDraft({}), [item?.at]);
  const valOf = (l: any) => (l.key in draft ? draft[l.key] : l.qty === '' ? '' : String(l.qty));

  /** Save the counted quantities. A batch left blank is not counted: it keeps its system quantity (no change). */
  const commit = (patch: Record<string, any> = {}, extra: any[] = []) => {
    const typed = lines.map((l: any) => ({ ...l, typed: l.key in patch ? patch[l.key] : valOf(l) }));
    if (!extra.length && typed.every((l: any) => l.typed === '')) { if (item) onSave(p, null); setDraft({}); return; }
    const out = typed.map((l: any) => {
      const before = item?.lines.find((x: any) => (x.batchId && x.batchId === l.batchId) || (!x.batchId && x.key === l.key));
      const skipped = l.typed === '';
      const qty = skipped ? l.sysNow : Math.max(0, Math.round(numOr(l.typed)));
      // a batch counted now records the system quantity now; one already counted with the same figure keeps what it had then
      const keep = before && !before.skipped && !skipped && Number(before.qty) === qty;
      const sysAt = keep ? before.sys : l.sysNow;
      // when it was counted (src/stockcount.ts countDiff); a figure kept from an older count without a time keeps none
      const at = keep ? before.at : skipped ? undefined : now();
      return { key: l.key, batchId: l.batchId || null, batch: l.batch, expiry: l.expiry, cost: l.cost, sys: sysAt, qty, ...(at ? { at } : {}), ...(skipped ? { skipped: true } : {}), ...(l.found ? { found: true } : {}) };
    });
    onSave(p, [...out, ...extra]);
  };
  const onKey = (e: any) => { if (e.key === 'Enter') { e.preventDefault(); commit(); focusNext(e.currentTarget); } };
  const step = (l: any, by: any) => { const v = String(Math.max(0, numOr(valOf(l)) + by)); setDraft((d: any) => ({ ...d, [l.key]: v })); commit({ [l.key]: v }); };
  const matchAll = () => commit(Object.fromEntries(lines.map((l: any) => [l.key, String(Math.max(0, l.sysNow))])));
  const addFound = (e: any) => {
    e.preventDefault();
    if (!adding.expiry) return toast('Enter the expiry date on the pack', 'warn');
    commit({}, [{ key: 'found-' + uid(), batchId: null, batch: adding.batch.trim(), expiry: adding.expiry, cost: p.cost || 0, sys: 0, at: now(), qty: Math.max(0, Math.round(numOr(adding.qty))), found: true }]);
    setAdding(null);
  };

  const counted = !!item;
  const diffs = linesWithDiff(item, p, live);
  const diff = diffs.reduce((a: any, l: any) => a + l.diff, 0);
  const totalSys = lines.reduce((a: any, l: any) => a + l.sysNow, 0);
  const unitName = String(p.unit || 'unit').toLowerCase();
  return (
    <div className={'card count-row' + (counted ? (diffs.some((l: any) => l.diff) && !blind ? ' off' : ' ok') : '')} data-count-row={p.id}>
      <div className="count-head">
        <div className="grow">
          <strong>{p.name}</strong>
          <small className="muted">{[p.form, p.shelf && `shelf ${p.shelf}`, p.barcode].filter(Boolean).join(' · ')}</small>
        </div>
        {!blind && <div className="count-sys"><small>System</small><b>{totalSys}</b></div>}
        {counted && (blind ? <span className="badge ok"><Check size={12} />Counted</span>
          : diff === 0 && diffs.every((l: any) => !l.diff) ? <span className="badge ok"><Check size={12} />Matches</span>
            : <span className={'badge ' + (diff < 0 ? 'danger' : 'warn')}>{diff > 0 ? '+' : ''}{diff}</span>)}
      </div>
      <div className="count-lines">
        {lines.map((l: any) => (
          <div key={l.key} className="count-line">
            <span className="grow small">
              {lines.length > 1 || l.found ? <>Batch <strong>{l.batch || '—'}</strong>{l.found && <span className="badge">found</span>}</> : <>Batch {l.batch || '—'}</>}
              {l.expiry && <span className={daysUntil(l.expiry) < 0 ? ' text-danger' : daysUntil(l.expiry) <= warn ? ' text-warn' : ' muted'}> · exp {showDate(l.expiry)}</span>}
              {!blind && lines.length > 1 && <span className="muted"> · system {l.sysNow}</span>}
            </span>
            {readOnly ? <strong className="num">{l.qty === '' ? '—' : l.qty}</strong> : (
              <div className="stepper">
                <button type="button" aria-label="One less" onClick={() => step(l, -1)}><Minus size={16} /></button>
                <input data-count-input type="number" inputMode="numeric" min="0" placeholder={`Count (${unitName}s)`} value={valOf(l)} onChange={(e) => setDraft((d: any) => ({ ...d, [l.key]: e.target.value }))} onBlur={() => (l.key in draft) && commit()} onKeyDown={onKey} aria-label={`Counted quantity of ${p.name} batch ${l.batch}`} />
                <button type="button" aria-label="One more" onClick={() => step(l, 1)}><Plus size={16} /></button>
              </div>
            )}
            {!readOnly && (() => {
              // stock is counted in single units: say what the figure is in packs, and catch a figure typed in packs
              const v = valOf(l), slip = !blind && v !== '' && packSlip(p, v, l.sysNow), txt = v !== '' && packText(p, v);
              if (slip) return <span className="small text-warn count-slip"><AlertTriangle size={12} /> Counted by the {slip.pack.name.toLowerCase()}? {v} × {slip.pack.size} = {slip.units} {unitName}s (stock is counted in {unitName}s).{' '}
                <button type="button" className="link-btn small" onClick={() => { setDraft((d: any) => ({ ...d, [l.key]: String(slip.units) })); commit({ [l.key]: String(slip.units) }); }}>Use {slip.units}</button></span>;
              return txt ? <small className="muted count-packs">= {txt}</small> : null;
            })()}
          </div>
        ))}
        {!lines.length && !adding && <div className="small muted">No batch recorded here. If it is on the shelf, add the batch you find.</div>}
      </div>
      {!readOnly && (
        <div className="row gap count-actions">
          {!blind && lines.length > 0 && <button data-act="go" type="button" className="btn sm ghost" onClick={matchAll}><Check size={14} />Matches system</button>}
          {!adding && <button data-act="plain" type="button" className="btn sm ghost" onClick={() => setAdding({ batch: '', expiry: '', qty: '' })}><PackagePlus size={14} />Found another batch</button>}
          {counted && <button data-act="change" type="button" className="btn sm ghost" onClick={() => onSave(p, null)}><Trash2 size={14} />Clear count</button>}
          {counted && <small className="muted grow">by {item.by}</small>}
        </div>
      )}
      {adding && (
        <form className="found-batch" onSubmit={addFound}>
          <input placeholder="Batch no." value={adding.batch} onChange={(e) => setAdding({ ...adding, batch: e.target.value })} aria-label="Batch number" />
          <DateInput monthYear value={adding.expiry} onChange={(v: any) => setAdding({ ...adding, expiry: v })} aria-label="Expiry" />
          <input type="number" min="0" inputMode="numeric" placeholder="Qty" value={adding.qty} onChange={(e) => setAdding({ ...adding, qty: e.target.value })} aria-label="Quantity found" required />
          <button data-act="go" className="btn sm primary">Add</button>
          <button data-act="plain" type="button" className="btn sm ghost" onClick={() => setAdding(null)}>Cancel</button>
        </form>
      )}
    </div>
  );
}

/** The differences, and posting them: stock becomes what was counted */
function ReviewPost({ count, items, all, sum, onClose, onPosted }: any) {
  const { db, products, batchesOf, update, user, branchId, fmt, can, syncNow, costs } = useStore();
  // the latest sales and deliveries from the other tills first, so the differences are worked out on all of them
  useEffect(() => { if (navigator.onLine) Promise.resolve(syncNow?.()).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [zero, setZero] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<any>(null);
  const byId = useMemo(() => new Map<any, any>(products.map((p: any) => [p.id, p])), [products]);
  const live = useLive(items);
  const diffRows = items.flatMap((it: any) => linesWithDiff(it, byId.get(it.productId), live).filter((l: any) => l.diff !== 0).map((l: any) => ({ ...l, p: byId.get(it.productId), by: it.by })))
    .filter((r: any) => r.p).sort((a: any, b: any) => a.value - b.value);
  const counted = new Set<any>(items.map((i: any) => i.productId));
  const uncounted = all.filter((p: any) => !counted.has(p.id));
  const zeroable = uncounted.flatMap((p: any) => batchesOf(p.id).filter((b: any) => b.qty > 0).map((b: any) => ({ p, b, value: -b.qty * (b.cost || p.cost || 0) })));
  const zeroRows = zero ? zeroable : [];
  const zeroValue = zeroRows.reduce((a: any, r: any) => a + r.value, 0);
  const allowed = can('stock.adjust');
  // stock review (27 Nov 2026): lines over the pharmacy's limit are recounted before posting, and a count that takes
  // off more than the limit needs a manager's approval when someone else posts it (src/stockcontrol.ts)
  const limit = lossLimit(db.settings);
  const big = limit > 0 ? diffRows.filter((r: any) => Math.abs(r.value) > limit) : [];
  const [recounted, setRecounted] = useState(false);
  const countLoss = -diffRows.filter((r: any) => r.value < 0).reduce((a: any, r: any) => a + r.value, 0) - zeroValue;
  const approvalWith = useManagerApproval();
  const approval = approvalWith(limit);
  const ap = useApprovalBox(approval, needsApproval(countLoss, db.settings, user, db));

  const post = async () => {
    if (big.length && !recounted) return toast(`Recount the ${big.length} line${big.length === 1 ? '' : 's'} over ${fmt(limit)} first, then tick that you did`, 'warn');
    const approvedBy = ap.needed ? await ap.check() : null;
    if (ap.needed && !approvedBy) return;
    if (!(await ask({ title: 'Post this stock count?', message: `${diffRows.length} batch quantities${zeroRows.length ? ` and ${zeroRows.length} uncounted batches (set to 0)` : ''} will be corrected so RxPOS matches what was counted. Net change ${fmt(sum.net + zeroValue)} at cost.`, confirmText: 'Post count' }))) return;
    setBusy(true);
    // the count as it is now: posted once only (a second press, or another device that posted or cancelled it)
    let already = false;
    try { await update((d: any) => {
      const cur = d.stockCounts.find((x: any) => x.id === count.id);
      if (!cur || cur.status !== 'open') { already = true; return; }
      const ref2 = count.number || count.name;
      for (const r of diffRows) {
        let batchId = r.batchId && !String(r.batchId).startsWith(LEGACY) ? r.batchId : null;
        if (!r.batchId && r.found) batchId = addBatch(d, { productId: r.p.id, batch: r.batch, expiry: r.expiry, cost: r.cost || r.p.cost }).id;
        move(d, { productId: r.p.id, qty: r.diff, type: 'Stock count', ref: ref2, note: count.name, ...(approvedBy ? { approvedBy } : {}), user: user.name, batchId, branchId });
      }
      for (const z of zeroRows) move(d, { productId: z.p.id, qty: -z.b.qty, type: 'Stock count', ref: ref2, note: `${count.name} (not found)`, ...(approvedBy ? { approvedBy } : {}), user: user.name, batchId: z.b.legacy ? null : z.b.id, branchId });
      const summary = { ...sum, zeroed: zeroRows.length, net: sum.net + zeroValue, shortValue: sum.shortValue - zeroValue };
      put(d, 'stockCounts', { ...cur, status: 'posted', postedBy: user.name, postedAt: now(), postedOn: today(), summary, ...(approvedBy ? { approvedBy } : {}), ...(big.length ? { recounted: big.length } : {}) });
      audit(d, user, 'Stock count posted', `${count.name}: ${sum.counted} counted, ${sum.matched} matched, ${sum.short} short (${fmt(summary.shortValue)}), ${sum.over} extra (${fmt(sum.overValue)})${zeroRows.length ? `, ${zeroRows.length} uncounted batches set to 0` : ''}${big.length ? `, ${big.length} big lines recounted` : ''}${approvedBy ? ` · approved by ${approvedBy}` : ''}`, branchId);
    }); } catch (e: any) { setBusy(false); return toast('The count was NOT posted; stock is unchanged. ' + e.message, 'error'); }
    setBusy(false);
    if (already) { toast('This count was already posted or cancelled; nothing was changed', 'warn'); return onPosted(); }
    toast('Stock count posted: stock now matches what was counted');
    onPosted();
  };
  return (
    <Modal title={`Review – ${count.name}`} onClose={onClose} wide>
      <div className="stats count-stats">
        <div className="card stat"><small>Counted</small><strong>{sum.counted}</strong><span className="muted small">of {all.length}</span></div>
        <div className="card stat"><small>Match</small><strong className="text-ok">{sum.matched}</strong></div>
        <div className="card stat"><small>Short</small><strong className="text-danger">{sum.short}</strong>{costs && <span className="small text-danger">{fmt(sum.shortValue)}</span>}</div>
        <div className="card stat"><small>Extra</small><strong>{sum.over}</strong>{costs && <span className="small">{fmt(sum.overValue)}</span>}</div>
      </div>
      <div ref={ref}>
        <h4>Differences to post</h4>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th className="num">System</th><th className="num">Counted</th><th className="num">Difference</th>{costs && <th className="num">Value</th>}<th>By</th></tr></thead>
            <tbody>
              {diffRows.map((r: any, n: any) => (
                <tr key={n} className={limit > 0 && Math.abs(r.value) > limit ? 'row-warn' : undefined}><td>{r.p.name}{limit > 0 && Math.abs(r.value) > limit && <> <span className="badge warn">Recount</span></>}</td><td>{r.batch || '—'}{r.found && <span className="badge">found</span>}</td><td>{r.expiry || '—'}</td><td className="num">{r.sys}</td><td className="num">{r.qty}</td>
                  <td className={'num ' + (r.diff < 0 ? 'text-danger' : 'text-ok')}>{r.diff > 0 ? '+' : ''}{r.diff}</td>{costs && <td className={'num ' + (r.value < 0 ? 'text-danger' : '')}>{fmt(r.value)}</td>}<td>{r.by}</td></tr>
              ))}
              {!diffRows.length && <Empty colSpan={8}>Everything counted matches the system 🎉</Empty>}
            </tbody>
          </table>
        </div>
      </div>
      {uncounted.length > 0 && (
        <div className="notice warn-notice">
          <AlertTriangle size={15} /> {uncounted.length} item{uncounted.length > 1 ? 's were' : ' was'} not counted. They stay as they are
          <label className="field check"><input type="checkbox" checked={zero} onChange={(e) => setZero(e.target.checked)} /><span>…unless you tick this: not found on the shelf, set them to 0 ({fmt(-zeroable.reduce((x: any, r: any) => x + r.value, 0))} at cost)</span></label>
        </div>
      )}
      {big.length > 0 && allowed && (
        <div className="notice warn-notice">
          <AlertTriangle size={15} /> {big.length} line{big.length === 1 ? ' is' : 's are'} over {fmt(limit)} each (marked Recount, biggest losses first). A slip of the hand or a box counted as a tablet looks like this.
          <label className="field check"><input type="checkbox" checked={recounted} onChange={(e) => setRecounted(e.target.checked)} /><span>I had {big.length === 1 ? 'it' : 'them'} counted again and the figures are right</span></label>
        </div>
      )}
      {allowed && ap.needed && ap.fields(`A manager must approve a count that takes off more than ${fmt(limit)} (this one: ${fmt(countLoss)})`)}
      <div className="form-actions">
        <PdfButton target={ref} title={`${count.name} – differences`} subtitle={`${sum.counted} counted · ${sum.short} short (${fmt(sum.shortValue)}) · ${sum.over} extra (${fmt(sum.overValue)})`} />
        <span className="grow" />
        <button data-act="go" type="button" className="btn ghost" onClick={onClose}>Keep counting</button>
        {allowed ? <button data-act="go" type="button" className="btn primary" disabled={busy || ap.blocked} onClick={post}><CheckCircle2 size={16} />Post count</button>
          : <span className="small text-warn">A manager or pharmacist with “Stock counts, adjustments” permission posts the count.</span>}
      </div>
    </Modal>
  );
}
