// Add Stock: reading an invoice from a photo or PDF (split out, 2026-12; code unchanged)
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { invoicePages, pageBlob, readInvoice } from '../invoiceScan.ts';
import { uid, today } from '../store.tsx';
import { toast } from '../feedback.tsx';
import { uploadAttachment } from '../attach.tsx';
import { Modal } from '../ui.tsx';
import { Camera, FileUp, Plus, AlertTriangle, CheckCircle2, X, ScanText, Loader2 } from 'lucide-react';


/** Photo or PDF of a supplier invoice → read by AI → handed back for the person to check on the Add Stock panel */
export function InvoiceScanner({ cfg, onClose, onRead, onDrafts }: any) {
  const navigate = useNavigate();
  // one or more invoices, each with its pages (photos or a PDF): every invoice becomes one delivery draft
  const [invoices, setInvoices] = useState<any>([]); // [{ id, pages: [dataUrl], note, status, error }]
  const [cur, setCur] = useState(0);
  const [busy, setBusy] = useState('');
  const addFiles = async (files: any, asNew = false) => {
    files = [...(files || [])];
    if (!files.length) return;
    setBusy('Opening…');
    try {
      const pdfs = files.filter((f: any) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)), photos = files.filter((f: any) => !pdfs.includes(f));
      const next = [...invoices];
      // a PDF is one invoice; photos chosen together are the pages of one invoice (added to the open one, if any)
      for (const f of pdfs) { const r: any = await invoicePages(f); next.push({ id: uid(), pages: r.pages, texts: r.texts || [], note: r.total > r.pages.length ? `Only the first ${r.pages.length} of ${r.total} pages will be read.` : '' }); }
      if (photos.length) {
        const pages = []; for (const f of photos) pages.push(...(await invoicePages(f)).pages);
        if (!asNew && next[cur] && !pdfs.length) next[cur] = { ...next[cur], pages: [...next[cur].pages, ...pages] };
        else next.push({ id: uid(), pages, note: '' });
      }
      setInvoices(next);
      setCur(pdfs.length || asNew || !next[cur] ? next.length - 1 : cur);
    } catch (e: any) { toast(e.message || 'That file could not be opened', 'error'); }
    finally { setBusy(''); }
  };
  const removeInvoice = (id: any) => { setInvoices((l: any) => l.filter((x: any) => x.id !== id)); setCur(0); };
  const removePage = (inv: any, n: any) => setInvoices((l: any) => l.map((x: any) => (x.id === inv.id ? { ...x, pages: x.pages.filter((_: any, k: any) => k !== n), texts: (x.texts || []).filter((_: any, k: any) => k !== n) } : x)).filter((x: any) => x.pages.length));
  const pageCount = invoices.reduce((a: any, x: any) => a + x.pages.length, 0);
  const setStatus = (id: any, patch: any) => setInvoices((l: any) => l.map((x: any) => (x.id === id ? { ...x, ...patch } : x)));
  // Keep the pages in the pharmacy's cloud (whoever reviews the draft compares with them), then read them
  const readOne = async (inv: any, k: any) => {
    const label = invoices.length > 1 ? `Invoice ${k + 1} of ${invoices.length}: ` : '';
    setBusy(label + 'reading and comparing…');
    // the pages are kept in the cloud while they are read (side by side, not one after the other)
    const saving = Promise.all(inv.pages.map(async (pg: any, n: any) => (await uploadAttachment(cfg, pageBlob(pg), `invoice-${today()}-${n + 1}.jpg`)).path));
    const [pagePaths, r] = await Promise.all([saving, readInvoice(cfg, inv.pages, (n, of) => setBusy(`${label}reading${of > 1 ? ` page ${n} of ${of}` : ''} and comparing…`), inv.texts)]);
    if (!r.items.length) throw new Error('No medicine lines could be read. Try a sharper, straighter photo in good light.');
    return { r, pagePaths, pages: inv.pages };
  };
  const toDrafts = async () => {
    if (!navigator.onLine) return toast('Reading invoices needs the internet.', 'warn');
    const done = [];
    for (let k = 0; k < invoices.length; k++) {
      const inv = invoices[k];
      if (inv.status === 'saved') continue;
      try { done.push(await readOne(inv, k)); setStatus(inv.id, { status: 'read', error: '' }); }
      catch (e: any) { setStatus(inv.id, { status: 'failed', error: e.message || 'Could not be read' }); }
    }
    setBusy('');
    if (!done.length) return toast('No invoice could be read. See the reason under each one.', 'error');
    try {
      const recs = await onDrafts(done);
      const lines = recs.reduce((a: any, x: any) => a + x.scan.unclear, 0);
      toast(`${recs.length} invoice${recs.length > 1 ? 's' : ''} read and saved as draft${recs.length > 1 ? 's' : ''} for review${lines ? ` (${lines} line${lines > 1 ? 's' : ''} to check)` : ''}. Purchase History → Drafts.`, 'success');
      if (invoices.length > done.length) toast(`${invoices.length - done.length} invoice(s) could not be read: scan them again.`, 'warn');
      navigate('/purchases', { state: { tab: 'drafts' } });
    } catch (e: any) { toast('The drafts were NOT saved: ' + e.message, 'error'); }
  };
  const fillNow = async () => {
    if (!navigator.onLine) return toast('Reading an invoice needs the internet.', 'warn');
    try { const { r, pagePaths, pages } = await readOne(invoices[0], 0); onRead(r, pages, pagePaths); }
    catch (e: any) { toast(e.message || 'The invoice could not be read', 'error'); }
    finally { setBusy(''); }
  };
  return (
    <Modal title="Scan supplier invoices" onClose={busy ? () => {} : onClose} wide>
      <p className="muted small">Photograph each invoice or delivery note (typed or handwritten), or choose images or PDFs. Every page is read twice and compared: each invoice is saved as a <strong>delivery draft waiting for review</strong>, with the lines to check marked. Nothing goes into stock until someone checks it and presses <strong>Receive stock</strong>.</p>
      <div className="row gap wrap">
        <label data-act="file" className="btn ghost"><Camera size={16} />{invoices[cur] ? 'Add a page (photo)' : 'Take photo'}<input hidden type="file" accept="image/*" capture="environment" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} /></label>
        <label data-act="file" className="btn ghost"><FileUp size={16} />Choose images or PDFs<input hidden type="file" multiple accept="image/*,application/pdf,.pdf" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} /></label>
        {invoices.length > 0 && <label data-act="go" className="btn ghost"><Plus size={16} />Another invoice<input hidden type="file" multiple accept="image/*,application/pdf,.pdf" capture="environment" onChange={(e) => { addFiles(e.target.files, true); e.target.value = ''; }} /></label>}
      </div>
      <p className="muted small">Photos taken one after another are pages of the same invoice; use <strong>Another invoice</strong> to start the next one. Flat, straight, in good light, the whole page in the picture.</p>
      {invoices.map((inv: any, k: any) => (
        <div key={inv.id} className={'scan-invoice' + (k === cur ? ' on' : '')} onClick={() => setCur(k)}>
          <div className="row between gap">
            <strong>Invoice {k + 1} · {inv.pages.length} page{inv.pages.length > 1 ? 's' : ''}</strong>
            <span className="row gap">
              {inv.status === 'failed' && <span className="badge danger"><AlertTriangle size={11} /> {inv.error}</span>}
              {inv.status === 'read' && <span className="badge ok"><CheckCircle2 size={11} /> read</span>}
              <button data-act="stop" type="button" className="btn sm ghost" disabled={!!busy} onClick={(e) => { e.stopPropagation(); removeInvoice(inv.id); }}><X size={14} />Remove</button>
            </span>
          </div>
          {inv.note && <p className="small text-warn">{inv.note}</p>}
          <div className="scan-thumbs big">{inv.pages.map((src: any, n: any) => <span key={n} className="scan-page"><img src={src} alt={`Invoice ${k + 1} page ${n + 1}`} /><button type="button" className="icon-btn sm" title="Remove this page" disabled={!!busy} onClick={(e) => { e.stopPropagation(); removePage(inv, n); }}><X size={12} /></button></span>)}</div>
        </div>
      ))}
      <div className="form-actions">
        <button data-act="plain" type="button" className="btn ghost" onClick={onClose} disabled={!!busy}>Cancel</button>
        {invoices.length === 1 && <button data-act="plain" type="button" className="btn ghost" disabled={!pageCount || !!busy} onClick={fillNow}><ScanText size={16} />Read and fill in now</button>}
        <button data-act="page" type="button" className="btn primary" disabled={!pageCount || !!busy} onClick={toDrafts}>{busy ? <><Loader2 size={16} className="spin" />{busy}</> : <><ScanText size={16} />Read {invoices.length > 1 ? `${invoices.length} invoices` : 'invoice'} into draft{invoices.length > 1 ? 's' : ''} for review</>}</button>
      </div>
    </Modal>
  );
}
