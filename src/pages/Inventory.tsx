import { typedPrice } from '../pricelog.ts';
import { count as countOf } from '../plural.ts';
import { branchReorderOf, withBranchReorder, reorderAt, setReorderHere } from '../branchrules.ts';

import { sameName } from '../entrychecks.ts';


import MedicineViews from '../components/MedicineViews.tsx';
import MedicineInsight from '../components/MedicineInsight.tsx';
import { useState, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Download, Barcode as BarcodeIcon, Save, Undo2, Pencil, ScrollText, Boxes, Tag, SpellCheck } from 'lucide-react';
import { CrudPage, SearchBox, Empty, PdfButton, FilterChips, ExportMenu, useSort } from '../ui.tsx';
import { useStore, today, daysUntil, put, move, addBatch, audit, downloadFile, toCSV, batchValue, stockValue, markupPrice, putMany } from '../store.tsx';
import { ask, askText, toast } from '../feedback.tsx';
import { formatQty } from '../money.ts';
import { TAX_CATEGORIES, taxCategory, categoryOf, categoryOptions } from '../tax.ts';

import { newInternalBarcode } from '../barcode.tsx';
import { useHoverCard, useListControls } from '../listcontrols.tsx';
import { HELP } from '../forms.tsx';


import { VirtualRows } from '../virtualrows.tsx';
import { useLoadMore, useColumns, ColTh, BulkBar, useWide, DetailsPane, HealthBar } from '../tablekit.tsx';
import { DataTable } from '../datatable.tsx';
import { ProductArt } from '../idleart.tsx';
import { useMedicineOrder, MedicineOrderPicker, groupedRows, useFolded, GroupHeadingRow } from '../medgroups.tsx';
import { BranchStockList } from '../components/BranchStock.tsx';
import { showDate } from '../showdate.ts';


import NameCheck from '../components/NameCheck.tsx';
import { usePageMenu } from '../pagemenu.ts';
import { PacksEditor, InventoryEditor } from '../components/StockEditors.tsx';
export { PacksEditor, UnitChange } from '../components/StockEditors.tsx';




export { Expiry } from './Expiry.tsx';
export { StockCard } from './StockCard.tsx';

export const expiryClass = (expiry: any, warn: any) => {
  if (!expiry) return '';
  const d = daysUntil(expiry);
  return d < 0 ? 'text-danger' : d <= warn ? 'text-warn' : '';
};
/** Stock and expiry status in words (not colour alone), from the same rules as the stock and expiry columns */
const StockStatus = ({ p, warn }: any) => {
  const d = p.expiry ? daysUntil(p.expiry) : null;
  const tags: any[] = [
    // 1.16.0 (the owner's clean-up): only what needs a look gets a tag; a medicine in stock and in date has none
    p.stock <= 0 ? ['danger', 'Out of stock'] : p.stock <= (p.reorder || 0) ? ['warn', 'Low stock'] : null,
    d != null && p.stock > 0 && (d < 0 ? ['danger', 'Expired'] : d <= warn ? ['warn', 'Expiring soon'] : null),
  ].filter(Boolean);
  return <span className="status-tags">{tags.map(([tone, label]) => <span key={label} className={'status ' + tone}><i aria-hidden="true" />{label}</span>)}</span>;
};
export const UNITS = ['Piece', 'Tablet', 'Strip', 'Pack', 'Box', 'Bottle', 'Tube', 'Vial', 'Ampoule', 'Sachet', 'Unit'];

/** Things worth a look in a medicine record (imported or legacy data). Read-only: nothing is changed automatically. */
const recordIssues = (p: any, dupBarcodes: any) => [
  !(Number(p.price) > 0) && 'No retail price',
  Number(p.price) > 0 && Number(p.cost) > Number(p.price) && 'Retail below cost',
  !(Number(p.cost) > 0) && 'No cost price',
  !p.form && 'No formulation',
  !p.unit && 'No selling unit',
  p.barcode && dupBarcodes.has(p.barcode) && 'Barcode used twice',
  p.name && p.name !== p.name.trim() && 'Spaces around the name',
].filter(Boolean);

/** A medicine's stock and batches, shown while the pointer rests on its name (the owner's request: mouse functions) */
function StockPeek({ p }: any) {
  const { db, fmt, batchesOf } = useStore();
  const bs = (batchesOf(p.id) || []).filter((b: any) => b.qty > 0).sort((a: any, b: any) => String(a.expiry).localeCompare(String(b.expiry)));
  return (<>
    <strong>{p.name}</strong><br />
    <span className="muted">{formatQty(p.stock)} {(p.unit || 'unit').toLowerCase()}s in stock · {fmt(p.price)} each</span>
    {bs.length ? <table><tbody>{bs.slice(0, 6).map((b: any) => <tr key={b.id}><td>{b.batch || '—'}</td><td>{showDate(b.expiry) || '—'}{b.expiry && daysUntil(b.expiry) < 0 ? ' (expired)' : ''}</td><td className="num">{formatQty(b.qty)}</td></tr>)}</tbody></table> : <div className="muted small">No batches in stock</div>}
    {bs.length > 6 && <div className="muted small">+{bs.length - 6} more batches</div>}
    {/* G4: the same medicine in the other branches */}
    {db.branches.length > 1 && <><div className="muted small" style={{ marginTop: 6 }}>In each branch</div><BranchStockList p={p} /></>}
  </>);
}

export function MedicineList() {
  const { db, products, update, fmt, user, branchId, can, costs } = useStore();
  const navigate = useNavigate();
  const peek = useHoverCard((p: any) => <StockPeek p={p} />);
  // the ticked medicines together (the owner's request: selection and bulk actions); every change is audited
  const bulkPrice = async (rows: any, done: any) => {
    const how = await askText({ title: `Change the retail price of ${rows.length} medicine${rows.length > 1 ? 's' : ''}`, message: 'Type +10% or -5% to raise or lower each price, or an amount (1500) for the same price on all.', placeholder: '+10%', confirmText: 'Change prices' });
    if (!how) return;
    const m = /^\s*([+-]?\d+(?:\.\d+)?)\s*(%?)\s*$/.exec(how);
    if (!m) return toast('Type +10%, -5% or an amount', 'warn');
    const n = Number(m[1]), pct = m[2] === '%';
    if (!pct && !(n > 0)) return toast('A price is above 0', 'warn');
    const priceOf = (p: any) => (pct ? markupPrice(p.price || 0, n, s.priceRound) : typedPrice(n, s, p.cost));
    await update((d: any) => { for (const p of rows) { const price = priceOf(p); if (!(price > 0) || price === p.price) continue; put(d, 'products', { ...d.products.find((x: any) => x.id === p.id) || p, price }); audit(d, user, 'Price changed', `${p.name}: retail ${fmt(p.price)} → ${fmt(price)} (${rows.length} changed together)`, branchId); } });
    toast(`Prices changed for ${rows.length} medicine${rows.length > 1 ? 's' : ''}`); done();
  };
  const bulkField = (key: any, label: any) => async (rows: any, done: any) => {
    const v = await askText({ title: `${label} for ${rows.length} medicine${rows.length > 1 ? 's' : ''}`, message: `The same ${label.toLowerCase()} for all the ticked medicines.`, confirmText: 'Save' });
    if (v === null || v === undefined) return;
    const val: any = key === 'reorder' ? Number(v) : String(v).trim();
    if (key === 'reorder' && !(val >= 0)) return toast('A reorder level is 0 or more', 'warn');
    await update((d: any) => { const byId = new Map<any, any>(d.products.map((x: any) => [x.id, x])); putMany(d, 'products', rows.map((p: any) => (key === 'reorder' ? setReorderHere(byId.get(p.id) || p, branchId, val) : { ...byId.get(p.id) || p, [key]: val }))); audit(d, user, 'Medicines changed', `${label} set to "${val}" for ${rows.length}: ${rows.slice(0, 5).map((p: any) => p.name).join(', ')}${rows.length > 5 ? '…' : ''}`, branchId); });
    toast(`${label} saved for ${rows.length}`); done();
  };
  // VAT per item (src/tax.ts): the ticked medicines put in one tax category, after a yes
  const bulkTax = (cat: any) => async (rows: any, done: any) => {
    const label = taxCategory(cat)!.label;
    if (!(await ask({ title: `${label} for ${rows.length} medicine${rows.length > 1 ? 's' : ''}?`, message: cat === 'standard' ? `VAT at ${s.taxRate || 0}% is added to these at the till.` : 'No VAT is added to these at the till.', confirmText: 'Save' }))) return;
    await update((d: any) => { const byId = new Map<any, any>(d.products.map((x: any) => [x.id, x])); putMany(d, 'products', rows.map((p: any) => ({ ...byId.get(p.id) || p, taxCategory: cat }))); audit(d, user, 'Medicines changed', `VAT category set to ${label} for ${rows.length}: ${rows.slice(0, 5).map((p: any) => p.name).join(', ')}${rows.length > 5 ? '…' : ''}`, branchId); });
    toast(`VAT category saved for ${rows.length}`); done();
  };
  // the list is open to anyone who may see stock; changing it needs medicines.manage (the cloud enforces the same)
  const manage = can('medicines.manage');
  const [packsFor, setPacksFor] = useState<any>(null);
  const [tidy, setTidy] = useState(false);
  usePageMenu([manage && { label: 'Tidy names and merge look-alikes…', Icon: SpellCheck, run: () => setTidy(true) }, { label: 'Stock card', Icon: ScrollText, run: () => navigate('/stock-card') }]); // Tidy names: suggestions approved one by one (components/NameCheck.jsx)
  const [review, setReview] = useState(false);
  const dupBarcodes = useMemo(() => { const seen = new Set<any>(), dup = new Set<any>(); for (const p of products) if (p.barcode) (seen.has(p.barcode) ? dup : seen).add(p.barcode); return dup; }, [products]);
  const issueCount = useMemo(() => products.filter((p: any) => recordIssues(p, dupBarcodes).length).length, [products, dupBarcodes]);
  const s = db.settings;
  const fields = [
    { key: 'name', label: 'Medicine name', required: true, look: (v: any, r: any) => sameName(v, r.id, db.products, 'A medicine called') },
    { key: 'generic', label: 'Generic name' },
    { key: 'category', label: 'Category / class' },
    { key: 'form', label: 'Formulation', type: 'select', options: db.formulations.map((f: any) => f.name) },
    { key: 'strength', label: 'Strength' },
    // the unit stock is counted in; once there is stock, a different unit converts it (Selling units → Change unit of issue)
    { key: 'unit', label: 'Stock unit (smallest sold)', type: 'select', options: UNITS, validate: (v: any, r: any) => { const was = products.find((x: any) => x.id === r.id); return was && was.unit && v !== was.unit && (was.totalStock || 0) !== 0 ? `${was.name} has stock counted in ${was.unit}s. To count it in ${v}s, use Selling units → Change unit of issue (it converts the stock and prices)` : ''; } },
    // D1: checked as each field is left: a barcode another medicine has, a price under the cost, an expiry gone by
    { key: 'barcode', label: 'Barcode / SKU (blank = generate)', validate: (v: any, r: any) => (v && db.products.some((x: any) => x.barcode === String(v).trim() && x.id !== r.id) ? `Another medicine has this barcode (${db.products.find((x: any) => x.barcode === String(v).trim() && x.id !== r.id).name})` : '') },
    // roles review (30 Nov 2026): an existing medicine's cost and selling prices need their own switches (a new one's are set as it is added)
    { key: 'cost', label: 'Cost price', type: 'money', required: true, hidden: (r: any) => !r._new && !can('costs.edit') },
    { key: 'price', label: `Retail price (blank = cost +${s.retailMarkup}%)`, type: 'money', hidden: (r: any) => !r._new && !can('prices.edit'), validate: (v: any, r: any) => (Number(v) > 0 && Number(r.cost) > Number(v) ? 'The retail price is below the cost' : '') },
    { key: 'wholesale', label: `Wholesale price (blank = cost +${s.wholesaleMarkup}%)`, type: 'money', hidden: (r: any) => !r._new && !can('prices.edit'), help: HELP.wholesale, validate: (v: any, r: any) => (Number(v) > 0 && Number(r.cost) > Number(v) ? 'The wholesale price is below the cost' : '') },
    { key: 'taxCategory', label: `VAT category (blank = ${taxCategory(categoryOf(null, s))!.label.toLowerCase()})`, type: 'select', options: categoryOptions(s.taxRate), help: HELP.taxCategory },
    { key: 'reorder', label: 'Reorder level', type: 'number', help: HELP.reorder },
    { key: 'shelf', label: 'Shelf / location' },
    { key: 'photo', label: 'Photo', type: 'photo', full: true },
    { key: 'openingStock', label: 'Opening stock (quantity)', type: 'number', hidden: (r: any) => !r._new },
    { key: 'openingBatch', label: 'Opening stock batch no.', hidden: (r: any) => !r._new },
    { key: 'openingExpiry', label: 'Opening stock expiry', type: 'date', hidden: (r: any) => !r._new, validate: (v: any) => (v && v < today() ? 'This expiry date has passed' : '') },
    { key: 'rx', label: 'Prescription only (Rx)', type: 'checkbox' },
    { key: 'chronic', label: 'Chronic medicine (refill reminders)', type: 'checkbox' },
    { key: 'controlled', label: 'Controlled drug (register: patient & prescriber recorded at sale)', type: 'checkbox' },
  ];
  const onSave = (rec: any, isNew: any, before: any) => {
    const { openingStock, openingBatch, openingExpiry, totalStock, ...p } = rec;
    // batch/expiry shown in lists are derived from the batches; keep the product's own (legacy) values
    const orig = db.products.find((x: any) => x.id === p.id);
    p.batch = orig?.batch; p.expiry = orig?.expiry;
    // the form shows this branch's alert level (1.46): a branch with its own level keeps the usual one unchanged
    if (orig && branchReorderOf(orig, branchId) != null) { const lvl = Number(p.reorder) || 0; Object.assign(p, withBranchReorder({ ...p, reorder: orig.reorder }, branchId, lvl)); }
    if (p.price && p.price !== orig?.price) p.price = typedPrice(p.price, s, p.cost);
    if (p.wholesale && p.wholesale !== orig?.wholesale) p.wholesale = typedPrice(p.wholesale, s, p.cost);
    if (!p.price) p.price = markupPrice(p.cost, s.retailMarkup, s.priceRound);
    if (!p.wholesale) p.wholesale = markupPrice(p.cost, s.wholesaleMarkup, s.priceRound);
    if (!p.barcode) p.barcode = newInternalBarcode(new Set<any>(db.products.map((x: any) => x.barcode)));
    update((d: any) => {
      put(d, 'products', p);
      if (isNew && openingStock) {
        const b = addBatch(d, { productId: p.id, batch: openingBatch, expiry: openingExpiry, cost: p.cost });
        move(d, { productId: p.id, qty: openingStock, type: 'Opening stock', user: user.name, batchId: b.id, branchId });
      }
      if (!isNew && before && (before.price !== p.price || before.cost !== p.cost))
        audit(d, user, 'Price changed', `${p.name}: retail ${fmt(before.price)} → ${fmt(p.price)}, cost ${fmt(before.cost)} → ${fmt(p.cost)}`, branchId);
      if (isNew) audit(d, user, 'Medicine added', p.name, branchId);
    });
  };
  return (
    <>
    {packsFor && <PacksEditor product={packsFor} onClose={() => setPacksFor(null)} />}
    {tidy && <NameCheck onClose={() => setTidy(false)} />}
    <CrudPage
      title="Medicines" singular="Medicine" views={(q: string) => <MedicineViews q={q} />} table="products" rows={products} fields={fields} onSave={onSave} readOnly={!manage}
      deleteEffects={(rs: any) => { const n = rs.reduce((a: any, p: any) => a + db.batches.filter((b: any) => b.productId === p.id).length, 0); return n ? [`${n} batch${n === 1 ? '' : 'es'} and their history no longer listed under ${rs.length === 1 ? 'it' : 'them'}`] : []; }}
      subtitle={review ? `${issueCount.toLocaleString()} records need a look. Open one to fix it; nothing is changed automatically.` : `${products.length.toLocaleString()} medicines and items`}
      filter={review ? (p: any) => recordIssues(p, dupBarcodes).length > 0 : undefined}
      headExtra={<>
        <button data-act="page" type="button" className={'btn ' + (review ? 'primary' : 'ghost')} aria-pressed={review} onClick={() => setReview((r) => !r)} title="Records with missing or inconsistent details">Needs review{issueCount ? ` (${issueCount})` : ''}</button>
        {manage && <button data-act="plain" type="button" className="btn ghost" onClick={() => setTidy(true)} title="Suggestions for consistent names; nothing changes until you approve"><SpellCheck size={16} />Tidy names</button>}
      </>}
      blank={{ form: 'Tablets', unit: 'Piece', reorder: 10, rx: false }}
      bulk={manage ? () => [can('prices.edit') && { label: 'Change price…', run: bulkPrice }, { label: 'Set category…', run: bulkField('category', 'Category') }, { label: 'Set reorder level…', run: bulkField('reorder', 'Reorder level') }, ...TAX_CATEGORIES.map((c) => ({ label: `VAT: ${c.label.toLowerCase()}…`, run: bulkTax(c.id) }))].filter(Boolean) : undefined}
      rowMenu={(p: any) => [
        { label: 'Stock card', Icon: ScrollText, run: () => navigate('/stock-card', { state: { productId: p.id } }) },
        manage && { label: 'Selling units (pair, strip, box…)', Icon: Boxes, run: () => setPacksFor(p) },
      ].filter(Boolean)}
      board={{ groups: [['out', 'Out of stock', 'danger'], ['low', 'Running low', 'warn'], ['ok', 'In stock', 'ok']], of: (p: any) => (p.stock <= 0 ? 'out' : p.stock <= (p.reorder || 0) ? 'low' : 'ok') }}
      card={(p: any) => ({ title: p.name, sub: [p.generic, p.strength, p.form].filter(Boolean).join(' · '), value: fmt(p.price), art: <ProductArt p={p} size={56} />,
        chips: [[`${formatQty(p.stock)} in stock`, p.stock <= 0 ? 'danger' : p.stock <= (p.reorder || 0) ? 'warn' : 'ok'], p.rx && ['Rx'], p.controlled && ['CD', 'danger'], p.shelf && ['Shelf ' + p.shelf]].filter(Boolean) })}
      columns={[
        { label: 'Medicine', sortBy: (p: any) => p.name, render: (p: any) => <><strong {...peek.bind(p)}>{p.name}</strong> {p.rx && <span className="badge">Rx</span>}{p.chronic && <span className="badge ok">Chronic</span>}{p.controlled && <span className="badge danger">CD</span>}<br /><small className="muted">{[p.generic, p.barcode].filter(Boolean).join(' · ')}</small>
          {review && <span className="status-tags">{recordIssues(p, dupBarcodes).map((x) => <span key={x} className="status warn"><i aria-hidden="true" />{x}</span>)}</span>}</> },
        { label: 'Strength', sortBy: (p: any) => p.strength, empty: (p: any) => !p.strength, render: (p: any) => p.strength || <span className="muted">—</span> },
        { label: 'Formulation', key: 'form' },
        { label: 'Category / class', sortBy: (p: any) => p.category, empty: (p: any) => !p.category, render: (p: any) => p.category || <span className="muted">—</span> },
        { label: 'VAT', sortBy: (p: any) => categoryOf(p, s), empty: (p: any) => !p.taxCategory, render: (p: any) => (p.taxCategory ? taxCategory(p.taxCategory)!.label : <span className="muted" title="Not classified yet: the pharmacy's default applies">{taxCategory(categoryOf(p, s))!.label}*</span>) },
        { label: 'Sold as', sortBy: (p: any) => p.unit, render: (p: any) => <>{p.unit || <span className="muted">—</span>}{p.loose === false && <small className="muted"> (not loose)</small>}{p.packs?.filter((k: any) => k.name && Number(k.size) > 1).map((k: any) => <small key={k.name} className="muted nowrap"><br />1 {k.name.toLowerCase()} = {k.size}</small>)}</> },
        ...(costs ? [{ label: 'Cost', num: true, sortBy: (p: any) => Number(p.cost) || 0, render: (p: any) => fmt(p.cost) }] : []),
        { label: 'Wholesale', num: true, sortBy: (p: any) => Number(p.wholesale) || 0, empty: (p: any) => !Number(p.wholesale), render: (p: any) => fmt(p.wholesale) },
        { label: 'Retail', num: true, sortBy: (p: any) => Number(p.price) || 0, render: (p: any) => fmt(p.price) },
        { label: 'Stock', num: true, sortBy: (p: any) => Number(p.stock) || 0, render: (p: any) => <span className={p.stock <= 0 ? 'badge danger' : p.stock <= (p.reorder || 0) ? 'badge warn' : ''}>{formatQty(p.stock)}</span> },
      ]}
    />
    {peek.node}
    </>
  );
}

export function Formulations() {
  const { products } = useStore();
  const count = useMemo(() => { const m: Record<string, any> = {}; products.forEach((p: any) => (m[p.form] = (m[p.form] || 0) + 1)); return m; }, [products]);
  return (
    <CrudPage
      title="Formulations" singular="Formulation" table="formulations"
      fields={[{ key: 'name', label: 'Name', required: true }, { key: 'description', label: 'Description', full: true }]}
      columns={[{ label: 'Name', key: 'name' }, { label: 'Description', key: 'description' }, { label: 'Medicines', num: true, sortBy: (f: any) => count[f.name] || 0, render: (f: any) => count[f.name] || 0 }]}
    />
  );
}

export function StockLevels() {
  const { db, products, fmt, batchesOf, branch, branchId, can, update, user, costs } = useStore();
  const location = useLocation();
  const [q, setQ] = useState(location.state?.q || '');
  const [filter, setFilter] = useState<any>(location.state?.filter || 'instock');
  const listRef = useRef<any>(null);
  const [open, setOpen] = useState<any>(null);
  const [editing, setEditing] = useState<any>(null);
  const [unitsFor, setUnitsFor] = useState<any>(null);
  const warn = db.settings.expiryWarnDays || 90;
  const multi = db.branches.length > 1;
  const ql = q.toLowerCase();
  // the list and its totals are worked out once per change of medicines, search or filter (not on every redraw)
  const rows = useMemo(() => products.filter((p: any) =>
    (!q || `${p.name} ${p.generic} ${p.barcode} ${p.category}`.toLowerCase().includes(ql)) &&
    (filter === 'all' || (filter === 'instock' && p.stock > 0) || (filter === 'low' && p.stock <= (p.reorder || 0) && p.stock > 0) || (filter === 'out' && p.stock <= 0))), [products, q, ql, filter]);
  const sv = useMemo(() => stockValue(rows, batchesOf), [rows, batchesOf]); // physical stock × the medicine's current cost, expired apart
  const counts = useMemo(() => products.reduce((c: any, p: any) => { if (p.stock > 0) { c.instock++; if (p.stock <= (p.reorder || 0)) c.low++; } else c.out++; return c; }, { instock: 0, low: 0, out: 0 }), [products]);
  const total = sv.value;
  const retail = useMemo(() => rows.reduce((a: any, p: any) => a + Math.max(p.stock, 0) * (p.price || 0), 0), [rows]);
  // step 26 (from the Flutter app): sorted and grouped by class, therapeutic area, form or shelf, per device
  const [order, setOrder] = useMedicineOrder();
  const [folded, toggleFold] = useFolded();
  // UI batch 3 (C): 100 rows then more (C7), columns (C2), ticks and a bottom bar (C4), edit in place (C5), arrow
  // keys (C6), the batches beside the list on wide screens (C8), a stock bar (C9)
  // the shared table (2026-11-26): click a heading to sort by it (inside each group when grouped); kept on this device
  const sorted = useSort(rows, { name: (p: any) => p.name, batch: (p: any) => p.batch || '', expiry: (p: any) => p.expiry || '', shelf: (p: any) => p.shelf || '', reorder: (p: any) => Number(p.reorder) || 0,
    stock: (p: any) => Number(p.stock) || 0, all: (p: any) => Number(p.totalStock) || 0, price: (p: any) => Number(p.price) || 0, value: (p: any) => batchValue(p, batchesOf).value }, null, 1, 'inventory');
  const page = useLoadMore(sorted.rows, { resetKey: q + '|' + filter + '|' + order + '|' + sorted.by + '|' + sorted.dir });
  const shownRows = useMemo(() => groupedRows(page.rows, order, folded), [page.rows, order, folded]);
  const flat = useMemo(() => shownRows.filter((r: any) => r.heading === undefined).map((r: any) => r.p), [shownRows]);
  const searchRef = useRef<any>(null);
  const wide = useWide();
  const lc = useListControls({ rows: flat, onOpen: (p: any) => setOpen(p), onEdit: can('inventory.edit') ? (p: any) => setEditing(p) : null, searchRef, onClearSearch: () => setQ('') });
  const colsK = useColumns('inventory', [{ id: 'name', label: 'Medicine', fixed: true }, { id: 'batch', label: 'Next batch' }, { id: 'expiry', label: 'Expiry' }, { id: 'shelf', label: 'Shelf' },
    { id: 'reorder', label: 'Reorder at' }, { id: 'stock', label: 'In stock' }, ...(multi ? [{ id: 'all', label: 'All branches' }] : []), { id: 'price', label: 'Retail price' }, ...(costs ? [{ id: 'value', label: 'Value (cost)' }] : [])]);
  const cols = colsK.shown.length + 2 + (can('inventory.edit') || can('prices.edit') ? 1 : 0);
  // C5: price (medicines.manage) and reorder level (inventory.edit) edited in the table; Enter saves, Esc cancels;
  // audited like the form
  const [cellEdit, setCellEdit] = useState<any>(null); // { id, k, v }
  const canCell = (k: any) => (k === 'price' ? can('prices.edit') : can('inventory.edit'));
  const saveCell = () => {
    const c = cellEdit; setCellEdit(null);
    if (!c) return;
    const typed = Number(String(c.v).replace(/,/g, '')), was = db.products.find((x: any) => x.id === c.id);
    const v = c.k === 'price' && typed !== was?.price ? typedPrice(typed, db.settings, was?.cost) : typed;
    if (!isFinite(v) || v < 0) return toast('Type a number of 0 or more', 'warn');
    update((d: any) => {
      const cur = d.products.find((x: any) => x.id === c.id);
      if (!cur || Number((c.k === 'reorder' ? reorderAt(cur, branchId) : cur[c.k]) || 0) === v) return;
      put(d, 'products', c.k === 'reorder' ? setReorderHere(cur, branchId, v) : { ...cur, [c.k]: v });
      audit(d, user, c.k === 'price' ? 'Price changed' : 'Inventory edited', c.k === 'price' ? `${cur.name}: ${fmt(cur.price)} → ${fmt(v)} (in the table)` : `${cur.name}: reorder level ${reorderAt(cur, branchId)} → ${v} (in the table)`, branchId);
    });
  };
  const cellFor = (p: any, k: any, text: any) => {
    if (cellEdit?.id === p.id && cellEdit.k === k) return (
      <span className="cell-edit"><input autoFocus inputMode="decimal" aria-label={k === 'price' ? `Retail price of ${p.name}` : `Reorder level of ${p.name}`} value={cellEdit.v} onClick={(e) => e.stopPropagation()}
        onChange={(e) => setCellEdit({ ...cellEdit, v: e.target.value })} onBlur={() => setCellEdit(null)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); saveCell(); } else if (e.key === 'Escape') { e.preventDefault(); setCellEdit(null); } }} /></span>
    );
    if (!canCell(k)) return text;
    return <span className="cell-editable" role="button" tabIndex={0} title="Click to change (Enter saves, Esc cancels)" data-cell={k}
      onClick={(e) => { e.stopPropagation(); setCellEdit({ id: p.id, k, v: String(p[k] || 0) }); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); setCellEdit({ id: p.id, k, v: String(p[k] || 0) }); } }}>{text}</span>;
  };
  // C4: ticked medicines: labels, export, a new price
  const navigate = useNavigate();
  const changePrices = async () => {
    const list = lc.tickedRows;
    const t = await askText({ title: `New retail price for ${list.length} medicine${list.length === 1 ? '' : 's'}`, message: 'An amount (e.g. 1500), or a change in percent (e.g. +10% or -5%).', placeholder: '+10%', confirmText: 'Change prices' });
    if (t == null || !String(t).trim()) return;
    const m = String(t).trim().match(/^([+-]?\d+(?:\.\d+)?)\s*%$/), amount = Number(String(t).replace(/,/g, ''));
    if (!m && !(isFinite(amount) && amount >= 0)) return toast('Type an amount or a percent like +10%', 'warn');
    const dec = Number(db.settings.decimals ?? 0), f10 = 10 ** dec;
    update((d: any) => {
      for (const x of list) {
        const cur = d.products.find((y: any) => y.id === x.id);
        if (!cur) continue;
        const next = typedPrice(m ? Math.round((cur.price || 0) * (1 + Number(m[1]) / 100) * f10) / f10 : amount, db.settings, cur.cost);
        if (next === cur.price) continue;
        put(d, 'products', { ...cur, price: next });
        audit(d, user, 'Price changed', `${cur.name}: ${fmt(cur.price)} → ${fmt(next)} (several at once)`, branchId);
      }
    });
    lc.clear();
    toast(`Prices changed for ${list.length} medicine${list.length === 1 ? '' : 's'}`);
  };
  const csvOf = (list: any) => toCSV(list.flatMap((p: any) => batchesOf(p.id).filter((b: any) => b.qty).map((b: any) => ({ name: p.name, generic: p.generic, form: p.form, batch: b.batch, expiry: b.expiry, qty: b.qty, ...(costs ? { cost: b.cost || p.cost } : {}), price: p.price, ...(costs ? { value: b.qty * (b.cost || p.cost) } : {}) }))));
  const cellOf = (p: any) => ({
    batch: <td key="batch" data-label="Next batch" className="batch-cell">{p.batch || '—'}</td>,
    expiry: <td key="expiry" data-label="Expiry" className={'nowrap ' + expiryClass(p.expiry, warn)}>{showDate(p.expiry) || '—'}</td>,
    shelf: <td key="shelf" data-label="Shelf">{p.shelf}</td>,
    reorder: <td key="reorder" data-label="Reorder at" className="num">{cellFor(p, 'reorder', p.reorder || 0)}</td>,
    stock: <td key="stock" data-label="In stock" className="num"><span className={'stock-pill badge ' + (p.stock <= 0 ? 'danger' : p.stock <= (p.reorder || 0) ? 'warn' : 'ok')} data-state={p.stock <= 0 ? 'out' : p.stock <= (p.reorder || 0) ? 'low' : 'ok'} title={p.stock <= 0 ? 'Out of stock' : p.stock <= (p.reorder || 0) ? `Low: at or below the alert level of ${p.reorder || 0}` : `Above the alert level of ${p.reorder || 0}`}>{formatQty(p.stock)}</span><HealthBar stock={p.stock} reorder={p.reorder} /></td>,
    all: <td key="all" data-label="All branches" className="num muted">{p.totalStock}</td>,
    price: <td key="price" data-label="Retail price" className="num">{cellFor(p, 'price', fmt(p.price))}</td>,
    value: <td key="value" data-label="Value (cost)" className="num">{(() => { const v = batchValue(p, batchesOf); return <>{fmt(v.value)}{v.expired > 0 && <><br /><small className="text-danger">+ {fmt(v.expired)} expired</small></>}</>; })()}</td>,
  });
  const batchesTable = open && (<>
    {costs && <MedicineInsight p={open} />}
    <table>
      <thead><tr><th>Batch</th><th>Expiry</th><th>Received</th>{costs && <th className="num">Cost</th>}<th className="num">Qty</th></tr></thead>
      <tbody>
        {batchesOf(open.id).filter((b: any) => b.qty !== 0).map((b: any, i: any) => (
          <tr key={b.id}><td>{b.batch} {i === 0 && b.qty > 0 && <span className="badge ok">Sells next</span>}</td><td className={'nowrap ' + expiryClass(b.expiry, warn)}>{showDate(b.expiry) || '—'}</td><td>{showDate(b.received) || '—'}</td>{costs && <td className="num">{fmt(b.cost || open.cost)}</td>}<td className="num">{formatQty(b.qty)}</td></tr>
        ))}
        {!batchesOf(open.id).some((b: any) => b.qty) && <Empty colSpan={5} action={can('stock.receive') ? { label: 'Add stock', to: '/add-stock' } : undefined}>No stock of this medicine at this branch. Receive it with Add Stock.</Empty>}
      </tbody>
    </table>
  </>);
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Medicines</h1><div className="sub">{branch?.name} · {countOf(rows.length, 'item')}{costs && <> · {fmt(total)} at cost</>} · {fmt(retail)} at retail{costs && sv.expired > 0 && <> · <span className="text-danger">{fmt(sv.expired)} expired (not included)</span></>}</div></div>
        <div className="row gap">
          <MedicineOrderPicker value={order} onChange={setOrder} />
          <SearchBox value={q} onChange={setQ} inputRef={searchRef} />
          {colsK.button}
          <ExportMenu>
          <button data-act="file" className="btn ghost tool-btn" title="Download as a spreadsheet (CSV)" onClick={() => downloadFile('inventory.csv', csvOf(rows), 'text/csv')}><Download size={16} /><span className="tool-label">CSV</span></button>
          <PdfButton target={listRef} title={{ instock: 'Stock in hand', low: 'Low stock', out: 'Out of stock', all: 'All medicines' }[filter as 'instock']} subtitle={`${branch?.name || ''} · ${rows.length} items${costs ? ` · ${fmt(total)} at cost` : ''} · ${fmt(retail)} at retail${costs && sv.expired > 0 ? ` · ${fmt(sv.expired)} expired (not included)` : ''}`} />
          </ExportMenu>
        </div>
      </div>
      <MedicineViews q={q} />
      <div className="list-filters">
        <FilterChips label="Show" value={filter} onChange={setFilter} options={[['instock', 'In stock', counts.instock], ['low', 'Low stock', counts.low], ['out', 'Out of stock', counts.out], ['all', 'All', products.length]]} />
      </div>
      <div className={'list-and-details' + (open && wide ? ' with-details' : '')}>
      <div className="card table-wrap" ref={listRef}>
        <table className="phone-rows">
          <thead hidden={!rows.length}><tr><th className="tick"><input {...lc.allProps} /></th>{colsK.shown.map((id) => <ColTh key={id} cols={colsK} id={id} sort={sorted} k={id} className={['reorder', 'stock', 'all', 'price', 'value'].includes(id) ? 'num' : ''}>{{ name: 'Medicine', batch: 'Next batch', expiry: 'Expiry', shelf: 'Shelf', reorder: 'Reorder at', stock: 'In stock', all: 'All branches', price: 'Retail price', value: 'Value (cost)' }[id as 'name']}</ColTh>)}{(can('inventory.edit') || can('medicines.manage')) && <th aria-label="Actions" />}</tr></thead>
          <tbody>
            <VirtualRows rows={shownRows} active={lc.active < 0 ? -1 : shownRows.findIndex((x: any) => x.p && x.p === flat[lc.active])} render={(r: any) => r.heading !== undefined ? <GroupHeadingRow key={'g:' + r.heading} row={r} colSpan={cols} onToggle={() => toggleFold(r.heading)} /> : (({ p }) => { const i = flat.indexOf(p); const rp = lc.rowProps(p, i); const c = cellOf(p); return (
              <tr key={p.id} {...rp} className={[rp.className, open?.id === p.id && wide ? 'row-open' : ''].filter(Boolean).join(' ')} onClick={(e: any) => { rp.onClick(e); if (!e.target.closest('button, a, input, select, label, .cell-editable')) setOpen(p); }} style={{ cursor: 'pointer' }}>
                <td className="tick" onClick={(e) => e.stopPropagation()}><input {...lc.tickProps(p, i)} /></td>
                <td className="row-title"><strong>{p.name}</strong><br /><small className="muted">{p.form}</small><StockStatus p={p} warn={warn} /></td>
                {colsK.shown.filter((id) => id !== 'name').map((id: any) => c[id as keyof typeof c])}
                {(can('inventory.edit') || can('prices.edit')) && <td className="actions">{can('inventory.edit') && <button data-act="change" className="btn sm ghost" onClick={(e) => { e.stopPropagation(); setEditing(p); }}><Pencil size={14} />Edit</button>}{can('medicines.manage') && <button data-act="plain" className="btn sm ghost" title="Sell by tablet, pair, half strip, strip, box…" onClick={(e) => { e.stopPropagation(); setUnitsFor(p); }}><Boxes size={14} />Units</button>}</td>}
              </tr>
            ); })(r)} />
            {!rows.length && <Empty colSpan={cols} action={!products.length && can('medicines.manage') ? { label: 'Add a medicine', to: '/medicines' } : can('stock.receive') && filter !== 'low' ? { label: 'Add stock', to: '/add-stock' } : undefined}>
              {q ? `Nothing matches “${q}”. Try the generic name or the barcode.` : { instock: 'No medicines in stock yet. Stock you receive with Add Stock shows here with its batches and value.', low: 'Nothing is low on stock: every medicine is above its reorder level.', out: 'Nothing is out of stock.', all: 'No medicines yet. Add your medicines, then receive stock.' }[filter as 'instock']}</Empty>}
          </tbody>
          {rows.length > 0 && colsK.has('value') && <tfoot><tr className="total-row"><td colSpan={colsK.shown.indexOf('value') + 1}>Inventory value · {countOf(rows.length, 'item')}</td><td className="num">{fmt(total)}</td><td colSpan={Math.max(1, cols - colsK.shown.indexOf('value') - 2)} /></tr></tfoot>}
        </table>
        {page.footer}
      </div>
      {open && wide && <DetailsPane wide title={`${open.name} – batches at ${branch?.name}`} onClose={() => setOpen(null)}>{batchesTable}</DetailsPane>}
      </div>
      <BulkBar count={lc.ticked.size} onClear={lc.clear} actions={[
        can('medicines.manage') && { label: 'Print labels', Icon: BarcodeIcon, run: () => navigate('/labels', { state: { productIds: lc.tickedRows.map((p: any) => p.id) } }) },
        { label: 'Export', Icon: Download, run: () => downloadFile('inventory.csv', csvOf(lc.tickedRows), 'text/csv') },
        can('prices.edit') && { label: 'Change price', Icon: Tag, run: changePrices },
      ]} />
      {editing && <InventoryEditor product={editing} onClose={() => setEditing(null)} />}
      {unitsFor && <PacksEditor product={unitsFor} onClose={() => setUnitsFor(null)} />}
      {open && !wide && <DetailsPane title={`${open.name} – batches at ${branch?.name}`} onClose={() => setOpen(null)}>{batchesTable}</DetailsPane>}
    </div>
  );
}

/** Spreadsheet-style editing of prices, reorder levels, shelf and barcode. */
export function QuickEdit() {
  const { db, products, update, fmt, user, branchId, can } = useStore();
  const [q, setQ] = useState(useLocation().state?.q || '');
  const [edits, setEdits] = useState<any>({});
  // roles review (30 Nov 2026): Quick Edit saved 139 costs at once with no stock received. Each column now needs its own
  // switch: cost prices, selling prices, or the medicine's details (reorder, shelf, barcode)
  const mayEdit = (k: any) => (k === 'cost' ? can('costs.edit') : k === 'price' || k === 'wholesale' ? can('prices.edit') : can('medicines.manage'));
  // the shared table (2026-11-26): every medicine, no limit (100 rows, then more as the list scrolls); "In stock" first
  const [show, setShow] = useState('instock');
  const ql = q.toLowerCase();
  const stocked = useMemo(() => products.filter((p: any) => p.stock > 0 || p.totalStock > 0), [products]);
  const base = show === 'instock' ? stocked : products;
  const rows = useMemo(() => base.filter((p: any) => !q || `${p.name} ${p.generic || ''} ${p.barcode || ''}`.toLowerCase().includes(ql)), [base, q, ql]);
  const val = (p: any, k: any) => edits[p.id]?.[k] ?? p[k] ?? '';
  const set = (p: any, k: any, v: any) => setEdits((e: any) => ({ ...e, [p.id]: { ...e[p.id], [k]: v } }));
  const count = Object.keys(edits).length;
  const save = async () => {
    // many changes at once are checked first: a slip in a long list must not change hundreds of prices
    if (count > 50 && !(await ask({ title: `Save ${count} changes?`, message: 'Prices, costs and reorder levels of these medicines change on every device.', effects: [`${count} medicines changed`], confirmText: 'Save' }))) return;
    update((d: any) => {
      const changes = [], costs = [];
      for (const [id, patch] of Object.entries<any>(edits)) {
        const p = d.products.find((x: any) => x.id === id);
        if (!p) continue;
        const clean = { ...patch };
        ['cost', 'wholesale', 'price', 'reorder'].forEach((k) => k in clean && (clean[k] = Number(clean[k]) || 0));
        for (const k of ['price', 'wholesale']) if (k in clean && clean[k] !== p[k]) clean[k] = typedPrice(clean[k], db.settings, clean.cost ?? p.cost);
        const { reorder: lvl, ...rest } = clean; // a branch with its own alert level keeps the usual one (1.46)
        put(d, 'products', 'reorder' in clean ? setReorderHere({ ...p, ...rest }, branchId, lvl) : { ...p, ...clean });
        if ('price' in clean && clean.price !== p.price) changes.push(`${p.name}: ${fmt(p.price)} → ${fmt(clean.price)}`);
        // costs and wholesale prices too (27 Nov 2026: 67 costs saved here at once left no trace in the audit log)
        const other = ['cost', 'wholesale'].filter((k) => k in clean && clean[k] !== (Number(p[k]) || 0)).map((k) => `${k} ${fmt(p[k] || 0)} → ${fmt(clean[k])}`);
        if (other.length) costs.push(`${p.name}: ${other.join(', ')}`);
      }
      if (changes.length) audit(d, user, 'Price changed (quick edit)', changes.join('; ').slice(0, 1000), branchId);
      if (costs.length) audit(d, user, 'Cost changed (quick edit)', `${costs.length} medicine${costs.length === 1 ? '' : 's'}: ${costs.join('; ')}`.slice(0, 1000), branchId);
    });
    toast(`${count} medicine${count === 1 ? '' : 's'} updated`);
    setEdits({});
  };
  const fillBarcodes = () => {
    const used = new Set<any>(db.products.map((p: any) => p.barcode).filter(Boolean));
    const missing = db.products.filter((p: any) => !p.barcode);
    if (!missing.length) return toast('Every medicine already has a barcode', 'info');
    update((d: any) => { for (const p of missing) { const code = newInternalBarcode(used); used.add(code); put(d, 'products', { ...d.products.find((x: any) => x.id === p.id), barcode: code }); } });
    toast(`Generated ${missing.length} barcodes`);
  };
  const input = (k: any, type: any, label: any) => ({
    id: k, label, sortBy: (p: any) => (type === 'number' ? Number(p[k]) || 0 : String(p[k] ?? '')), csv: (p: any) => val(p, k),
    render: (p: any) => (mayEdit(k) ? <input type={type} step="any" inputMode={type === 'number' ? 'decimal' : undefined} aria-label={`${label} of ${p.name}`} value={val(p, k)} onChange={(e) => set(p, k, e.target.value)} />
      : <span className="muted">{type === 'number' ? fmt(Number(val(p, k)) || 0) : val(p, k)}</span>),
  });
  const margin = (p: any): any => { const price = Number(val(p, 'price')), cost = Number(val(p, 'cost')); return price ? (price - cost) / price : null; };
  const columns = [
    { id: 'name', label: 'Medicine', sortBy: (p: any) => p.name, csv: (p: any) => p.name, render: (p: any) => <>{p.name}<br /><small className="muted">{formatQty(p.stock)} in stock</small></> },
    { id: 'stock', label: 'In stock', num: true, sortBy: (p: any) => Number(p.stock) || 0, render: (p: any) => formatQty(p.stock) },
    input('cost', 'number', 'Cost'), input('wholesale', 'number', 'Wholesale'), input('price', 'number', 'Retail'), input('reorder', 'number', 'Reorder'),
    input('shelf', 'text', 'Shelf'), input('barcode', 'text', 'Barcode'),
    { id: 'margin', label: 'Margin', num: true, sortBy: (p: any) => margin(p) ?? -Infinity, csv: (p: any) => (margin(p) == null ? '' : Math.round(margin(p) * 100) + '%'),
      render: (p: any) => { const m = margin(p); return <>{m == null ? '—' : Math.round(m * 100) + '%'}<br /><small className="muted">{fmt(Number(val(p, 'price')) - Number(val(p, 'cost')))}</small></>; } },
  ];
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Medicines</h1><div className="sub">{stocked.length.toLocaleString()} in stock · {products.length.toLocaleString()} medicines · edit many prices at once, then save</div></div>
        <div className="row gap">
          <SearchBox value={q} onChange={setQ} />
          {can('medicines.manage') && <button data-act="plain" className="btn ghost" onClick={fillBarcodes}><BarcodeIcon size={16} />Generate missing barcodes</button>}
          <button data-act="stop" className="btn ghost" disabled={!count} onClick={() => setEdits({})}><Undo2 size={16} />Discard</button>
          <button data-act="go" className="btn primary" disabled={!count} onClick={save}><Save size={16} />Save {count || ''} change{count === 1 ? '' : 's'}</button>
        </div>
      </div>
      <MedicineViews q={q} unsaved={count} />
      <DataTable id="quick-edit" className="lines quick-edit" columns={columns} rows={rows} resetKey={q + '|' + show} sort={['name', 1]}
        caption={<FilterChips label="Show" value={show} onChange={setShow} options={[['instock', 'In stock', stocked.length], ['all', 'All medicines', products.length]]} />}
        rowProps={(p: any) => ({ className: edits[p.id] ? 'edited' : undefined })}
        empty={q ? `Nothing matches “${q}”.` : show === 'instock' ? 'No medicines in stock yet. Receive stock with Add Stock, or show all medicines.' : 'No medicines yet.'} />
    </div>
  );
}
