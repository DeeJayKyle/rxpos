// Get help (29 Nov 2026, from the UgaPOS / POSCream review): reach RxPOS support on WhatsApp, by phone or email, let
// support see the screen with AnyDesk, and search the common questions. The support details are the RxPOS provider's
// own (owner console → Support details), read from the cloud's public /api/support and kept for offline use. Nothing
// here sends pharmacy data: the WhatsApp message says only who is writing and the app version.
import { useEffect, useState } from 'react';
import { LockKeyhole, LifeBuoy, MessageCircle, Phone, Mail, MonitorUp, BookOpen, Search } from 'lucide-react';
import { useStore } from '../store.tsx';
import { DEFAULT_CLOUD, cloudUrl, cleanUrl } from '../cloud.ts';
import { VERSION } from '../update.ts';
import { FAQ, searchFaq, supportMessage, intlPhone } from '../helpfaq.ts';

const CACHE = 'rxpos.support';
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { return null; } };

export default function Help() {
  const { db, user } = useStore();
  const [support, setSupport] = useState(readCache);
  const [q, setQ] = useState<any>('');
  const [open, setOpen] = useState<any>(null);
  useEffect(() => {
    let live = true;
    fetch(cleanUrl(cloudUrl()) + '/api/support', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!live || !j?.support) return;
      setSupport(j.support);
      try { localStorage.setItem(CACHE, JSON.stringify(j.support)); } catch {}
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const phone = intlPhone(support?.phone);
  const msg = (extra: any) => supportMessage({ pharmacy: db.settings.name, user: user?.name, version: VERSION, extra });
  const wa = (extra: any) => `https://wa.me/${phone}?text=${encodeURIComponent(msg(extra))}`;
  const list = searchFaq(q, FAQ);
  return (
    <div className="page help-page">
      <div className="page-head"><h1><LifeBuoy size={22} /> Get help</h1></div>

      <div className="card">
        <h3>Talk to RxPOS support</h3>
        {phone || support?.email ? (
          <>
            {support?.hours && <p className="muted small">Open {support.hours}</p>}
            <div className="row gap wrap">
              {phone && <a data-act="send" className="btn primary" href={wa('')} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp support</a>}
              {phone && <a data-act="send" className="btn ghost" href={`tel:+${phone}`}><Phone size={16} />Call +{phone}</a>}
              {support?.email && <a data-act="send" className="btn ghost" href={`mailto:${support.email}?subject=${encodeURIComponent(`RxPOS help: ${db.settings.name || ''}`)}&body=${encodeURIComponent(msg(''))}`}><Mail size={16} />{support.email}</a>}
            </div>
            <p className="muted small">The message says only your name, your pharmacy and the RxPOS version. Add a photo of the screen if it helps.</p>
          </>
        ) : <p className="muted">Your RxPOS provider has not added support details yet. Ask your administrator who to call.</p>}
      </div>

      {support?.remote !== false && (
        <div className="card">
          <h3><MonitorUp size={18} /> Let support see your screen</h3>
          <ol className="steps">
            <li>Install AnyDesk on this computer: <a href="https://anydesk.com/en/downloads" target="_blank" rel="noreferrer">anydesk.com/en/downloads</a> (free).</li>
            <li>Open it and read the 9-digit address under &quot;Your address&quot;.</li>
            <li>Send that address to support{phone ? <>: <a href={wa('My AnyDesk address is: ')} target="_blank" rel="noreferrer">on WhatsApp</a></> : ''}, then accept their connection.</li>
          </ol>
          <p className="muted small">Only accept a connection you asked for, and close AnyDesk when you are done. RxPOS support never asks for your password.</p>
        </div>
      )}

      <div className="card">
        <h3>Common questions</h3>
        <label className="search-box"><Search size={16} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: printer, refund, Mobile Money…" aria-label="Search the questions" /></label>
        <div className="faq">
          {list.map(([id, question, answer]) => (
            <details key={id} open={open === id || (q && list.length <= 3)} onToggle={(e) => e.currentTarget.open && setOpen(id)}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
          {!list.length && <p className="muted">Nothing matches. Try another word, or ask support.</p>}
        </div>
        <p className="muted small"><BookOpen size={14} /> The full help guide: <a href={`${DEFAULT_CLOUD}/#/learn/guide`} target="_blank" rel="noreferrer">rxposug.com help guide</a></p>
      </div>

      <div className="card" id="privacy" data-testid="privacy">
        <h3><LockKeyhole size={18} /> Privacy</h3>
        <p>Your pharmacy&apos;s records are kept on your devices and in the RxPOS cloud, or on your own server if you run one. The web version keeps no pharmacy records on the computer.</p>
        <p>Some features send information to an outside AI service (Google, Anthropic or Cloudflare, depending on how RxPOS is set up for you) and show you the answer. No person reads it for you, and it can be wrong, so check it before you use it. This is what is sent:</p>
        <ul className="steps">
          <li><strong>Supplier invoices:</strong> the pages you scan.</li>
          <li><strong>Scan Rx at the till:</strong> only the part of the photo inside the box you draw.</li>
          <li><strong>Scan Prescription page:</strong> the whole photo, including the patient&apos;s name if it is in the picture.</li>
          <li><strong>Interaction checks, name suggestions, the full quiz and the idle screen:</strong> medicine names and what kind of medicine each is.</li>
          <li><strong>Questions in the search box:</strong> your words and, for stock questions, medicine names, quantities and stock values.</li>
          <li><strong>Device check-up:</strong> counts and error details, never sales or patients.</li>
        </ul>
        <p>SMS, email, WhatsApp and Mobile Money messages go through the companies that deliver them. To have the scanning and question features switched off for your pharmacy, ask RxPOS support.</p>
      </div>
    </div>
  );
}
