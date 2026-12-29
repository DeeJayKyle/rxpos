// "Check interactions" beside the sale (23 Dec 2026): a second look at two or more medicines, asked for with a tap. It
// never holds up the sale; RxPOS's own allergy and interaction rules (src/clinical.ts) run on every sale without it.
// Only medicine names are sent, never the client.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, ShieldAlert } from 'lucide-react';
import { drugInfo } from './druginfo.ts';

const TONE: Record<string, string> = { major: 'danger', moderate: 'warn', minor: 'ok' };
export default function InteractionBadge({ cart, products, syncCfg, answerIn }: any) {
  const drugs = useMemo(() => {
    const byId = new Map<string, any>(products.map((p: any) => [p.id, p]));
    return [...new Set<string>(cart.flatMap((l: any) => (l.kit ? l.kit.components.map((c: any) => c.productId) : [l.id])).map((id: any) => { const p = byId.get(id); return String(p?.generic || p?.name || '').trim(); }).filter(Boolean))].slice(0, 8);
  }, [cart, products]);
  const key = [...drugs].sort().join('|');
  const [r, setR] = useState<any>(null); // { key, busy, answer, error }
  useEffect(() => { setR((x: any) => (x && x.key !== key ? null : x)); }, [key]);
  if (drugs.length < 2) return null;
  const mine = (v: any) => setR((x: any) => (x?.key === key ? { key, ...v } : x)); // the sale changed meanwhile: not this one's answer
  const check = async () => {
    setR({ key, busy: true });
    try { mine({ answer: await drugInfo(syncCfg, 'interactions', drugs) }); } catch (e: any) { mine({ error: e.status === 403 ? e.message : 'The interaction check can\'t be reached now. RxPOS\'s own safety checks still run on this sale.' }); }
  };
  const list = r?.answer?.interactions || [];
  const answer = (r?.error || r?.answer) && (
    <div className="ai-interactions small" data-testid="ai-interactions-answer" role="status">
      {r.error && <span className="muted">{r.error} </span>}
      {r.answer && <>
        {list.length ? <ul className="safety-list">{list.map((x: any, i: number) => <li key={i}><span className={'badge ' + (TONE[x.severity] || '')}>{x.severity}</span> <strong>{(x.drugs || []).join(' + ')}</strong>: {x.effect}{x.advice ? ` ${x.advice}` : ''}</li>)}</ul> : <span>The check found no interaction between these. </span>}
        {(r.answer.sources || []).map((s: any) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.title || 'Source'} </a>)}
        <small className="muted">Automatic check: it can be wrong or miss something. The pharmacist decides. </small>
      </>}
      <button type="button" className="link-btn small" onClick={() => setR(null)}>Close</button>
    </div>
  );
  // the button sits in the sale's title row, so it costs no line of the sale; the answer opens above the lines
  return (
    <>
      <button type="button" className="badge ai-check" data-testid="ai-interactions" title="Check for interactions between these medicines" onClick={check} disabled={r?.busy}>{r?.busy ? <Loader2 size={12} className="spin" /> : <ShieldAlert size={12} aria-hidden="true" />}{r?.busy ? 'Checking…' : 'Check interactions'}</button>
      {answer && answerIn && createPortal(answer, answerIn)}
    </>
  );
}
