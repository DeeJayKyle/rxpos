import { showDate } from '../showdate.ts';
import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Printer, Tag, Trash2 } from 'lucide-react';
import { useStore, put } from '../store.tsx';
import { SearchBox, Empty } from '../ui.tsx';
import { Barcode, newInternalBarcode } from '../barcode.tsx';
import { toast } from '../feedback.tsx';

const SIZES: Record<string, any> = { '38x25': { w: 38, h: 25, label: '38 × 25 mm (small)' }, '50x30': { w: 50, h: 30, label: '50 × 30 mm (standard)' }, '60x40': { w: 60, h: 40, label: '60 × 40 mm (large)' }, 'a4': { w: 63.5, h: 38.1, label: 'A4 sheet, 21 per page' } };

/** Print price & barcode labels for shelves and products (thermal label printer or A4 label sheets). */
export default function Labels() {
  const { db, products, kits, fmt, update } = useStore();
  // kits (1.10.0) get labels too: scanning a kit's label at the till adds the kit (recommendation 4)
  const all = [...kits, ...products];
  const location = useLocation();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<any>([]);
  const [size, setSize] = useState('50x30');
  const [show, setShow] = useState<any>({ price: true, expiry: true, pharmacy: true });
  const ql = q.toLowerCase();
  const matches = q ? all.filter((p) => `${p.name} ${p.generic} ${p.barcode}`.toLowerCase().includes(ql)).slice(0, 10) : [];

  const add = (p: any, qty = 1) => {
    if (!p.barcode) {
      const code = newInternalBarcode(new Set<any>(db.products.map((x: any) => x.barcode)));
      update((d: any) => { put(d, 'products', { ...d.products.find((x: any) => x.id === p.id), barcode: code }); });
      // (a kit's barcode lives on its own record too: the view is rebuilt from it)
      p = { ...p, barcode: code };
      toast(`Barcode ${code} created for ${p.name}`, 'info');
    }
    setItems((list: any) => (list.some((i: any) => i.p.id === p.id) ? list : [...list, { p, qty }]));
    setQ('');
  };
  // Inventory → ticked medicines → Print labels (UI batch 3, C4): those medicines are added once the page opens
  useEffect(() => { for (const id of location.state?.productIds || []) { const p = products.find((x: any) => x.id === id); if (p) add(p, 1); } }, [location.state?.productIds]); // eslint-disable-line react-hooks/exhaustive-deps
  // Kits → "Print label": that kit is added once the page opens
  useEffect(() => { const k = location.state?.kitId && kits.find((x: any) => x.id === location.state.kitId); if (k) add(k, 1); }, [location.state?.kitId]); // eslint-disable-line react-hooks/exhaustive-deps
  const addLowStock = () => products.filter((p: any) => p.stock > 0).slice(0, 60).forEach((p: any) => add(p, 1));
  const labels = items.flatMap((i: any) => Array.from({ length: Math.max(0, Number(i.qty) || 0) }, () => i.p));
  const sz = SIZES[size];

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Barcode Labels</h1><div className="sub"><Tag size={14} /> Price and barcode labels for shelves and products</div></div>
        <div className="row gap">
          <select aria-label="Label size" value={size} onChange={(e) => setSize(e.target.value)}>{Object.entries(SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <button data-act="view" className="btn primary" disabled={!labels.length} onClick={() => window.print()}><Printer size={16} />Print {labels.length} label{labels.length === 1 ? '' : 's'}</button>
        </div>
      </div>
      <div className="grid2">
        <div className="card">
          <h3>Choose medicines</h3>
          <div className="picker">
            <SearchBox value={q} onChange={setQ} placeholder="Search medicine or scan barcode…" />
            {matches.length > 0 && <div className="picker-list">{matches.map((p) => <button key={p.id} onClick={() => add(p)}>{p.isKit && <span className="kit-badge" style={{ '--kit': p.kit.color }}>KIT</span>} {p.name} <small className="muted">{fmt(p.price)} · {p.barcode || 'no barcode yet'}</small></button>)}</div>}
          </div>
          <div className="row gap mb-3">
            <button data-act="go" className="btn sm ghost" onClick={addLowStock}>Add all in-stock items</button>
            {items.length > 0 && <button data-act="stop" className="btn sm ghost" onClick={() => setItems([])}><Trash2 size={14} />Clear</button>}
          </div>
          <table className="lines">
            <thead><tr><th>Medicine</th><th>Barcode</th><th>Labels</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {items.map((i: any, n: any) => (
                <tr key={i.p.id}><td>{i.p.name}</td><td className="muted small">{i.p.barcode}</td>
                  <td><input type="number" min="0" value={i.qty} onChange={(e) => setItems((l: any) => l.map((x: any, j: any) => (j === n ? { ...x, qty: e.target.value } : x)))} /></td>
                  <td><button className="icon-btn" aria-label="Remove this line" title="Remove this line" onClick={() => setItems((l: any) => l.filter((_: any, j: any) => j !== n))}>×</button></td></tr>
              ))}
              {!items.length && <Empty colSpan={4}>Search above to add medicines, then print their labels</Empty>}
            </tbody>
          </table>
          <div className="row gap wrap mt-3 label-opts">
            {[['price', 'Show price'], ['expiry', 'Show expiry'], ['pharmacy', 'Show pharmacy name']].map(([k, l]) => (
              <label key={k} className="field check"><input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} /><span>{l}</span></label>
            ))}
          </div>
        </div>
        <div className="card">
          <h3>Preview</h3>
          <div className={'label-sheet print-area labels-' + size} style={{ '--lw': sz.w + 'mm', '--lh': sz.h + 'mm' }}>
            {labels.map((p: any, n: any) => ( // every label is printed (no longer cut at 200: 2026-11-26)
              <div key={n} className="label">
                {show.pharmacy && <div className="label-shop">{db.settings.name}</div>}
                <div className="label-name">{p.isKit && <b>KIT · </b>}{p.name}</div>
                <Barcode value={p.barcode} height={30} module={1.4} />
                <div className="label-foot">
                  {show.price && <strong>{fmt(p.price)}</strong>}
                  {show.expiry && p.expiry && <span>Exp {showDate(p.expiry)}</span>}
                </div>
              </div>
            ))}
            {!labels.length && <p className="muted">Labels appear here.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
