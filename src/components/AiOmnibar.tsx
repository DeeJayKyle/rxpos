// Ctrl+K / Cmd+K: the AI command and action omnibar, a floating bar over the top shell. Offline and instant: pages,
// commands, medicines (the pharmacy's own and the 9,700+ catalog, merged on the device by store.jsx), customers and
// receipts, from what is already on this device (IndexedDB). Online, three AI rows join them (POST /api/ai/copilot): do it at the till ("add 2
// strips of paracetamol"), ask about the stock ("what expires before March?"), or diagnose this device ("sync stuck").
// The search is on the device at every key; the AI is asked only with a "?" in front or Shift+Enter. When it can't
// answer (offline, or its allowance for the day is used up), the search on the device stands, without an error.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Pill, User, ReceiptText, CornerDownLeft, ShoppingCart, Stethoscope, LineChart, WifiOff, Loader2, History } from 'lucide-react';

// F3: the last searches on this device (newest first, at most 5), offered before anything is typed
const RECENT_Q = 'rxpos-recent-search';
export const recentSearches = () => { try { return JSON.parse(localStorage.getItem(RECENT_Q) || '[]'); } catch { return []; } };
const keepSearch = (q: any) => { const t = q.trim(); if (t.length < 2 || t.startsWith('/')) return; try { localStorage.setItem(RECENT_Q, JSON.stringify([t, ...recentSearches().filter((x: any) => x.toLowerCase() !== t.toLowerCase())].slice(0, 5))); } catch { /* storage blocked */ } };
// the actions offered first: what a pharmacy does most
const SUGGESTED = ['New sale', 'Receive stock', 'Add a customer', 'Add an expense'];
import { useStore, useSyncState } from '../store.tsx';
import { aiCopilot, aiOmni } from '../cloud.ts';
import { searchProducts } from '../search.ts';
import { stageForTill } from './aiStage.ts';
import { ownerFacts } from './aiFacts.ts';
import { deviceTelemetry } from './AiSystemDoctor.tsx';

/** What pages were called before: still found by those words (2026-12 audit) */
const OLD_NAMES: Record<string, string> = { '/inventory': 'inventory stock', '/appearance': 'look theme colours text size navigation dates' };

export default function AiOmnibar({ open, onClose, pages, commands = [] }: any) {
  const { db, products, fmt, syncCfg, can, batchesOf } = useStore();
  const { pending, syncStatus } = useSyncState();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [ai, setAi] = useState<any>(null); // { busy, kind, answer, reorder, error }
  const [online, setOnline] = useState(() => navigator.onLine);
  const inputRef = useRef<any>();
  const asked = useRef(0); // an answer to an older question is dropped
  useEffect(() => { asked.current++; if (open) { setQ(''); setActive(0); setAi(null); setTimeout(() => inputRef.current?.focus(), 20); } }, [open]);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener('online', on); window.addEventListener('offline', on);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', on); };
  }, []);
  const linked = !!syncCfg?.url && !!syncCfg?.key;

  const run = async (kind: any, text: any) => {
    setAi({ busy: true, kind });
    try {
      if (kind === 'command') {
        const r = await aiCopilot(syncCfg, { mode: 'command', text });
        if (r.action === 'ADD_ITEMS') { stageForTill(r.items); navigate('/pos'); onClose(); return; }
        if (r.action === 'NAVIGATE' && /^\/(?!\/)[a-z0-9/-]*$/i.test(String(r.to || ''))) { navigate(r.to); onClose(); return; } // only an app page, never another site
        setAi({ kind, answer: r.reply });
      } else if (kind === 'ask') {
        const r = await aiCopilot(syncCfg, { mode: 'ask', text, facts: ownerFacts({ db, products, batchesOf }) });
        setAi({ kind, answer: r.answer, reorder: r.reorder });
      } else {
        const r = await aiCopilot(syncCfg, { mode: 'diagnose', text, telemetry: await deviceTelemetry({ pending, syncStatus, syncCfg, products }) });
        setAi({ kind, answer: [r.summary, ...r.causes.map((c: any) => '• ' + c)].join('\n'), repairs: r.actions });
      }
    } catch (e: any) { setAi({ kind, error: e.message || String(e) }); }
  };

  /** "?…" or Shift+Enter: what is meant, from the cloud's AI; no answer: the same words searched on this device */
  const askAi = async () => {
    const text = q.replace(/^\s*\?\s*/, '').trim();
    if (text.length < 2) return;
    const local = () => { setAi(null); setQ(text); setActive(0); };
    if (!online || !linked) return local();
    setAi({ busy: true, kind: 'omni' });
    const mine = ++asked.current;
    let r: any;
    try { r = await aiOmni(syncCfg, text); } catch { r = await aiCopilot(syncCfg, { mode: 'command', text }).catch(() => null); }
    if (mine !== asked.current) return; // typed on, or closed, meanwhile
    if (r?.action === 'ADD_ITEMS' && r.items?.length && can('pos.sell')) {
      stageForTill(r.items.map((i: any) => (i.match?.id && products.some((p: any) => p.id === i.match.id && p.stock > 0) ? { ...i, productId: i.match.id } : i)));
      navigate('/pos'); onClose(); return;
    }
    if (r?.action === 'NAVIGATE' && pages.some((p: any) => p.to === r.to)) { navigate(r.to); onClose(); return; }
    if (r?.action === 'SEARCH' && r.query) { setAi(null); setQ(r.match?.name || r.query); setActive(0); return; }
    if (r?.reply) { setAi({ kind: 'omni', answer: r.reply }); return; }
    local();
  };
  const results = useMemo(() => {
    // "/" first: commands only (Notion's slash menu), then the pages
    const slash = q.startsWith('/');
    const words = q.replace(/^\s*\?\s*/, ''); // "?" asks the AI (Enter); the search on this device goes on without it
    const s = (slash ? q.slice(1) : words).trim().toLowerCase();
    const has = (...v: any[]) => v.join(' ').toLowerCase().includes(s);
    if (slash) return [
      ...commands.filter((c: any) => !s || has(c.label, c.words || '')).map((c: any) => ({ section: 'Commands', ...c })),
      ...pages.filter((p: any) => s && has(p.label, OLD_NAMES[p.to] || '')).slice(0, 6).map((p: any) => ({ section: 'Pages', label: p.label, Icon: p.Icon, hint: p.key, go: () => navigate(p.to) })),
    ];
    // F3: before anything is typed: the recent searches and the suggested actions, then the pages
    if (!s) {
      const out = recentSearches().map((t: any) => ({ section: 'Recent searches', label: t, Icon: History, keep: true, go: () => { setQ(t); setActive(0); } }));
      out.push(...SUGGESTED.map((l) => commands.find((c: any) => c.label === l)).filter(Boolean).map((c) => ({ section: 'Suggested', ...c })));
      out.push(...pages.slice(0, 6).map((p: any) => ({ section: 'Pages', label: p.label, Icon: p.Icon, hint: p.key, go: () => navigate(p.to) })));
      return out;
    }
    // the owner's request: Ctrl+K also runs commands ("new sale", "receive stock", "add customer"…)
    const out = commands.filter((c: any) => (s ? has(c.label, c.words || '') : true)).slice(0, s ? 5 : 4).map((c: any) => ({ section: 'Commands', ...c }));
    out.push(...pages.filter((p: any) => !s || has(p.label, OLD_NAMES[p.to] || '')).slice(0, s ? 6 : 8).map((p: any) => ({ section: 'Pages', label: p.label, Icon: p.Icon, hint: p.key, go: () => navigate(p.to) })));
    if (s) {
      searchProducts(products, words).slice(0, 6).forEach((p: any) =>
        out.push({ section: 'Medicines', label: p.name, Icon: Pill, hint: `${p.stock} in stock · ${fmt(p.price)}`, dot: p.stock <= 0 ? 'out' : p.stock <= (p.reorder || 0) ? 'low' : 'ok', go: () => navigate('/stock-card', { state: { productId: p.id } }) }));
      db.customers.filter((c: any) => has(c.name, c.phone)).slice(0, 4).forEach((c: any) =>
        out.push({ section: 'Customers', label: c.name, Icon: User, hint: c.phone, go: () => navigate('/customers', { state: { q: c.name } }) }));
      if (can('sales.view')) db.sales.filter((x: any) => has(x.number)).slice(0, 4).forEach((x: any) => // roles review: other people's receipts need "See all sales"
        out.push({ section: 'Receipts', label: x.number, Icon: ReceiptText, hint: fmt(x.total), go: () => navigate('/sales', { state: { q: x.number } }) }));
      if (s.length >= 3) {
        if (!online || !linked) out.push({ section: 'More', label: !linked ? 'Questions need this device linked to the cloud' : 'Questions need the internet: the results above are from this device', Icon: WifiOff, disabled: true, go: () => {} });
        else {
          if (can('pos.sell')) out.push({ section: 'More', label: `Add to sale or open: “${words.trim()}”`, Icon: ShoppingCart, hint: 'till or page', keep: true, go: () => run('command', words.trim()) });
          if (can('reports') || can('inventory.view')) out.push({ section: 'More', label: `Ask about your stock: “${words.trim()}”`, Icon: LineChart, hint: 'expiry, dead stock, reorder', keep: true, go: () => run('ask', words.trim()) });
          out.push({ section: 'More', label: `Check this device: “${words.trim()}”`, Icon: Stethoscope, hint: 'sync, storage, errors', keep: true, go: () => run('diagnose', words.trim()) });
        }
      }
    }
    return out;
    // run is recreated every render; the rows only need the latest q
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, pages, commands, products, db.customers, db.sales, fmt, navigate, online, linked, can]);

  if (!open) return null;
  const pick = (r: any) => { if (r.disabled) return; if (r.section !== 'Recent searches' && r.section !== 'More') keepSearch(q); r.go(); if (!r.keep) onClose(); };
  const onKey = (e: any) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && (e.shiftKey || q.trim().startsWith('?'))) { e.preventDefault(); askAi(); }
    else if (e.key === 'Enter' && results[active]) pick(results[active]);
  };
  let lastSection: any = null;
  return (
    <div className="modal-bg palette-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette ai-omnibar" onKeyDown={onKey} role="dialog" aria-modal="true" aria-label="Search and commands">
        <div className="palette-input"><Search size={18} /><input ref={inputRef} autoFocus value={q} onChange={(e) => { asked.current++; setQ(e.target.value); setActive(0); setAi(null); }} placeholder="Search, or type what you need: “add 2 strips of paracetamol”…" aria-label="Search or command" /><kbd>Esc</kbd></div>
        {ai && (
          <div className="ai-answer" role="status" aria-live="polite">
            {ai.busy ? <p className="row gap"><Loader2 size={16} className="spin" />Looking…</p> : ai.error ? <p className="text-danger">{ai.error}</p> : <>
              <p className="ai-text">{ai.answer}</p>
              {ai.reorder?.length > 0 && (
                <div className="ai-reorder">
                  <span className="micro">Reorder draft</span>
                  <ul>{ai.reorder.map((r: any) => <li key={r.name}><span>{r.name}</span><span className="num">{r.qty}</span></li>)}</ul>
                  <button data-act="view" className="btn sm primary" onClick={() => { navigate('/reorder', { state: { draft: ai.reorder } }); onClose(); }}>Open Reorder</button>
                </div>
              )}
              {ai.repairs?.length > 0 && <button data-act="view" className="btn sm ghost" onClick={() => { navigate('/device', { state: { doctor: true } }); onClose(); }}>Open the device check-up ({ai.repairs.length} fix{ai.repairs.length === 1 ? '' : 'es'})</button>}
            </>}
          </div>
        )}
        <div className="palette-list">
          {results.map((r: any, i: any) => {
            const head = r.section !== lastSection ? <div className="palette-section">{(lastSection = r.section)}</div> : null;
            return (
              <div key={r.section + r.label + i}>
                {head}
                <button className={'palette-item' + (i === active ? ' active' : '') + (r.section === 'More' ? ' ai-row' : '')} disabled={r.disabled} onMouseEnter={() => setActive(i)} onClick={() => pick(r)}>
                  <r.Icon size={17} /><span>{r.dot && <i className={'stock-dot ' + r.dot} title={r.dot === 'out' ? 'Out of stock' : r.dot === 'low' ? 'Low stock' : 'In stock'} />}{r.label}</span>{r.hint && <small>{r.hint}</small>}{i === active && !r.disabled && <CornerDownLeft size={14} />}
                </button>
              </div>
            );
          })}
          {!results.length && <div className="empty">Nothing found for “{q}”</div>}
        </div>
      </div>
    </div>
  );
}
