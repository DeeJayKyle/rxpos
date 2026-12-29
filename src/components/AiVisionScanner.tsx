// Vision AI scanner (src/ai/client.ts readScan: Gemini, then the cloud's other reader): a supplier invoice for Add Stock (F4) or a prescription for the till (F2).
// Phone / tablet: the camera; desktop: choose or drop an image or PDF (each PDF page becomes an image on the device).
// What was read is matched to this pharmacy's medicines and shown for checking; nothing is saved or sold from here:
// onConfirm hands the checked lines to Add Stock's review or to the till's cart. A prescription is first cropped to the
// medicines (src/ai/CropBox.tsx). No internet, or no AI left today: the scan waits on the device (src/ai/scans.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, FileUp, Loader2, CheckCircle2, AlertTriangle, WifiOff, Clock, Trash2 } from 'lucide-react';
import { Modal } from '../ui.tsx';
import { useStore, daysUntil } from '../store.tsx';
import { confidenceOf, readScan } from '../ai/client.ts';
import { dropScan, keepScan, readWaiting, scanResult, scans, SCANS_EVENT } from '../ai/scans.ts';
import CropBox from '../ai/CropBox.tsx';
import { keepsData } from '../webpolicy.ts';
import { toast } from '../feedback.tsx';
import { invoicePages, rankProducts, learnedNames } from '../invoiceScan.ts';
import { matchMedicine } from '../pages/Scan.tsx';
import { expiryLevel } from '../fefo.ts';
import { FefoPill } from './FefoPill.tsx';
import { DateInput, MedicinePicker } from '../fields.tsx';

const TITLES: Record<string, any> = { invoice: 'Scan one invoice', prescription: 'Scan Prescription (Rx)' };

export default function AiVisionScanner({ mode, onClose, onConfirm }: any) {
  const { syncCfg, products, batchesOf, fmt, db, user } = useStore();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const [cropping, setCropping] = useState<any>(null); // a prescription's page, before the box is put over the medicines
  const [waiting, setWaiting] = useState<any[]>([]);
  const fromWaiting = useRef<any>(null); // the kept scan being checked now: removed once its lines are used
  const loadWaiting = useCallback(() => scans(syncCfg?.tenant).then((l) => setWaiting(l.filter((x) => x.kind === mode))).catch(() => {}), [syncCfg?.tenant, mode]);
  useEffect(() => { loadWaiting(); window.addEventListener(SCANS_EVENT, loadWaiting); readWaiting(syncCfg).catch(() => {}); return () => window.removeEventListener(SCANS_EVENT, loadWaiting); }, [loadWaiting]); // eslint-disable-line react-hooks/exhaustive-deps
  const [read, setRead] = useState<any>(null); // invoice: { lines } · prescription: { patient, prescriber, items }
  const camRef = useRef<any>(), fileRef = useRef<any>();
  const online = typeof navigator === 'undefined' || navigator.onLine;

  const scan = async (file: any) => {
    if (!file) return;
    setError(''); setRead(null);
    try {
      setBusy('Preparing the image…');
      const { pages, texts = [] } = await invoicePages(file);
      if (mode === 'invoice') await readPages(pages.slice(0, 6), texts);
      else setCropping(pages[0]); // the patient's details are cut off on this device first; a PDF's own text is not sent
    } catch (e: any) { setError(e.message || String(e)); }
    setBusy('');
  };
  const readPages = async (pages: any, texts: any = []) => {
    const parts: any[] = []; // pages read so far: kept with the scan if the rest has to wait
    setBusy('Reading the page…');
    try {
      setRead(withMatches(await readScan(syncCfg, mode, pages, texts, { parts, onPage: (n, of) => of > 1 && setBusy(`Reading page ${n} of ${of}…`) })));
    } catch (e: any) {
      if (!e.later) { setError(e.message || String(e)); setBusy(''); return; }
      try {
        await keepScan(syncCfg?.tenant, { kind: mode, pages, texts, parts, by: user?.name });
        toast(`It can't be read just now. The ${mode} is kept ${keepsData() ? 'on this device' : 'while this tab stays open'} and read as soon as it can. Carry on meanwhile.`, 'info');
      } catch (x: any) { setError(x.message || String(x)); }
    }
    setBusy('');
  };
  // each line matched to one of this pharmacy's medicines; ticked when it matched
  const withMatches = (r: any) => (mode === 'invoice'
    ? { lines: (() => { const learned = learnedNames(db.purchases); return r.lines.map((l: any, i: any) => {
      const ranked = rankProducts(l.name, products, { learned }), p = ranked[0]?.sure ? ranked[0].p : null;
      const cat = l.match?.id && l.match.id !== p?.id && products.some((x: any) => x.id === l.match.id) ? [l.match.id] : []; // the cloud's own match, offered first
      return { ...l, key: i, productId: p?.id || '', suggest: [...new Set([...cat, ...ranked.filter((x) => x.p.id !== p?.id).map((x) => x.p.id)])].slice(0, 3), use: true };
    }); })() }
    : { patient: r.patient || '', prescriber: r.prescriber || '', items: (r.items || []).map((it: any, i: any) => { const m = matchMedicine({ name: it.name }, products); const p = m.inStock[0] || m.alternatives?.[0]; return { ...it, key: i, productId: p?.id || '', use: !!p }; }) });
  const setLine = (key: any, patch: any) => setRead((r: any) => (mode === 'invoice' ? { ...r, lines: r.lines.map((l: any) => (l.key === key ? { ...l, ...patch } : l)) } : { ...r, items: r.items.map((l: any) => (l.key === key ? { ...l, ...patch } : l)) }));
  const rows = read ? (mode === 'invoice' ? read.lines : read.items) : [];
  const chosen = rows.filter((x: any) => x.use);
  // the earliest sellable batch of a medicine: what the till will sell first (FEFO)
  const firstBatch = useMemo(() => (id: any) => batchesOf(id).filter((b: any) => b.qty > 0 && (!b.expiry || daysUntil(b.expiry) >= 0)).sort((a: any, b: any) => String(a.expiry || '9').localeCompare(String(b.expiry || '9')))[0], [batchesOf]);

  return (
    <Modal wide title={TITLES[mode]} onClose={() => !busy && onClose()}>
      <div className="ai-scanner">
        {!online && <div className="error"><WifiOff size={14} /> No internet: take the photo now, and it is read when the internet is back. Everything else keeps working offline.</div>}
        {!read && !cropping && !busy && waiting.length > 0 && (
          <div className="stack" data-testid="waiting-scans">
            {waiting.map((w) => (
              <div key={w.id} className="row gap notice info-notice">
                <Clock size={14} /><span className="grow">{mode === 'invoice' ? 'Invoice' : 'Prescription'} scanned {new Date(w.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}: {w.state === 'ready' ? 'read, ready to check' : w.state === 'failed' ? `could not be read (${w.error})` : 'waiting to be read'}</span>
                {w.state === 'ready' && <button data-act="change" type="button" className="btn sm primary" onClick={() => { fromWaiting.current = w.id; setRead(withMatches(scanResult(w))); }}>Check it</button>}
                <button type="button" className="icon-btn sm" title="Remove this scan" aria-label="Remove this scan" onClick={() => dropScan(syncCfg?.tenant, w.id)}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
        {cropping && !busy && !read && <CropBox src={cropping} onCancel={() => setCropping(null)} onUse={(pic) => { setCropping(null); readPages([pic]); }} />}
        {!read && !(cropping && !busy) && (
          <div className={'drop-zone' + (drag ? ' over' : '')} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); scan(e.dataTransfer.files?.[0]); }}>
            {busy ? <p className="row gap"><Loader2 size={18} className="spin" />{busy}</p> : <>
              <p className="micro">{mode === 'invoice' ? 'Supplier invoice or delivery note' : 'Prescription (typed or handwritten)'}</p>
              <p className="muted small">Take a photo, or choose or drop an image or PDF here. A clear, flat, well-lit photo reads best.</p>
              <div className="row gap wrap center">
                <button data-act="file" type="button" className="btn primary" onClick={() => camRef.current?.click()}><Camera size={16} />Take photo</button>
                <button data-act="file" type="button" className="btn ghost" onClick={() => fileRef.current?.click()}><FileUp size={16} />Choose image or PDF</button>
              </div>
            </>}
            <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => scan(e.target.files?.[0])} />
            <input ref={fileRef} type="file" accept="image/*,application/pdf" hidden onChange={(e) => scan(e.target.files?.[0])} />
          </div>
        )}
        {error && <div className="error"><AlertTriangle size={14} /> {error}</div>}
        {read && mode === 'prescription' && (
          <div className="row gap wrap">
            <label className="field grow"><span>Patient</span><input value={read.patient} onChange={(e) => setRead({ ...read, patient: e.target.value })} /></label>
            <label className="field grow"><span>Prescriber</span><input value={read.prescriber} onChange={(e) => setRead({ ...read, prescriber: e.target.value })} /></label>
          </div>
        )}
        {read && (
          <div className="ai-lines">
            {!rows.length && <p className="muted">Nothing could be read. Try a clearer photo.</p>}
            {rows.map((l: any) => {
              const p = products.find((x: any) => x.id === l.productId);
              const b = mode === 'prescription' && p ? firstBatch(p.id) : null;
              const exp = mode === 'invoice' ? l.expiry : b?.expiry;
              return (
                <div key={l.key} className={'ai-line bento-tile' + (l.use ? '' : ' off')}>
                  <label className="check"><input type="checkbox" checked={l.use} onChange={(e) => setLine(l.key, { use: e.target.checked })} aria-label={`Use ${l.name}`} /></label>
                  <div className="grow">
                    <span className="micro">Read: {l.name}{(() => { const c = confidenceOf(l.confidence); return c && <> <span className={'badge ' + c[0]} data-testid="confidence">{c[1]}</span></>; })()}</span>
                    {/* a searchable list that drops down from the line itself */}
                    <MedicinePicker products={products} value={l.productId} onPick={(id: any) => setLine(l.key, { productId: id })} placeholder={`Search: ${l.name}`}
                      onNew={() => setLine(l.key, { productId: '' })} newLabel={() => (mode === 'invoice' ? 'New medicine (add it in Add Stock)' : 'Not matched')} />
                    {!l.productId && (l.suggest || []).length > 0 && (
                      <span className="scan-suggest small">Is it: {l.suggest.map((id: any) => products.find((x: any) => x.id === id)).filter(Boolean).map((x: any) => <button key={x.id} type="button" className="chip-btn" onClick={() => setLine(l.key, { productId: x.id })}>{x.name}</button>)}</span>
                    )}
                    {mode === 'invoice' ? (
                      <div className="ai-fields">
                        <label><span className="micro">Batch</span><input value={l.batch} onChange={(e) => setLine(l.key, { batch: e.target.value })} /></label>
                        <label><span className="micro">Expiry</span><DateInput monthYear value={l.expiry} onChange={(v: any) => setLine(l.key, { expiry: v })} /></label>
                        <label><span className="micro">Boxes</span><input type="number" min="0" className="num" value={l.boxes} onChange={(e) => setLine(l.key, { boxes: Number(e.target.value) || 0 })} /></label>
                        <label><span className="micro">Units / box</span><input type="number" min="1" className="num" value={l.unitsPerBox} onChange={(e) => setLine(l.key, { unitsPerBox: Math.max(1, Number(e.target.value) || 1) })} /></label>
                        <label><span className="micro">Unit cost (UGX)</span><input type="number" min="0" className="num" value={l.unitCostUGX} onChange={(e) => setLine(l.key, { unitCostUGX: Number(e.target.value) || 0 })} /></label>
                      </div>
                    ) : (
                      <div className="ai-fields">
                        <label><span className="micro">Quantity</span><input type="number" min="1" className="num" value={l.qty} onChange={(e) => setLine(l.key, { qty: Math.max(1, Number(e.target.value) || 1) })} /></label>
                        <label><span className="micro">Unit</span><select value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })}><option value="tablet">Tablet</option><option value="strip">Strip</option><option value="box">Box</option></select></label>
                        <label className="grow"><span className="micro">Directions</span><input value={l.directions || ''} onChange={(e) => setLine(l.key, { directions: e.target.value })} /></label>
                        {p && <span className="micro">{p.stock > 0 ? `${p.stock} in stock · ${fmt(p.price)}` : 'Out of stock'}{p.controlled ? ' · CD register' : p.rx ? ' · Rx' : ''}</span>}
                      </div>
                    )}
                  </div>
                  {exp && <FefoPill level={expiryLevel(exp)} expiry={exp} />}
                </div>
              );
            })}
          </div>
        )}
        {read && (
          <div className="row gap end modal-foot">
            <button data-act="file" className="btn ghost" onClick={() => { fromWaiting.current = null; setRead(null); }}>Scan again</button>
            <button data-act="go" className="btn primary" disabled={!chosen.length} onClick={() => { onConfirm(mode === 'invoice' ? chosen : { ...read, items: chosen.filter((x: any) => x.productId) }); if (fromWaiting.current) dropScan(syncCfg?.tenant, fromWaiting.current).catch(() => {}); onClose(); }}>
              <CheckCircle2 size={16} />{mode === 'invoice' ? `Use ${chosen.length} line${chosen.length === 1 ? '' : 's'} in Add Stock` : `Add ${chosen.filter((x: any) => x.productId).length} to the sale`}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
