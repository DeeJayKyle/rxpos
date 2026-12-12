// The till (src/pages/POS.tsx): the command bar (split out of POS.tsx in 1.42, review item 20)
import { useState, useRef, useEffect, useMemo } from 'react';
import { Command } from 'lucide-react';
import { searchProducts } from '../../search.ts';
















/** Advanced UI command bar: type a command for a numbered line, or a medicine's name to add it. Keeps the keyboard inside. */
export function Omnibar({ cart, products, onAdd, run, onClose, fmt }: any) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [hi, setHi] = useState(0);
  const input = useRef<any>(null), box = useRef<any>(null);
  useEffect(() => {
    input.current?.focus();
    // keep the keyboard inside the bar while it is open (adding a medicine elsewhere moves the cursor away)
    const keep = (e: any) => { if (box.current && !box.current.contains(e.target)) setTimeout(() => input.current?.focus(), 0); };
    document.addEventListener('focusin', keep);
    return () => document.removeEventListener('focusin', keep);
  }, []);
  const isCmd = /^([+-]\s?qty|qty|void|disc|hold|pay|checkout|charge)\b/i.test(text.trim());
  const found = useMemo(() => (!isCmd && text.trim().length >= 2 ? searchProducts(products, text).filter((p: any) => p.stock > 0).slice(0, 6) : []), [text, isCmd, products]);
  useEffect(() => setHi(0), [text]);
  const go = () => {
    if (!isCmd && found[hi]) { onAdd(found[hi]); setText(''); setMsg(`Added ${found[hi].name}`); return; }
    const err = run(text);
    if (err) setMsg(err); else { setMsg('Done'); setText(''); }
  };
  const key = (e: any) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(found.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Tab') { // trap the keyboard inside the bar
      const f = [...box.current.querySelectorAll('input, button')]; const i = f.indexOf(document.activeElement);
      e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
    }
  };
  return (
    <div className="modal-bg omni-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="omni" role="dialog" aria-modal="true" aria-label="Command bar" ref={box} onKeyDown={key}>
        <div className="omni-input"><Command size={18} aria-hidden="true" />
          <input ref={input} value={text} onChange={(e) => { setText(e.target.value); setMsg(''); }} placeholder="+qty 2 · void 2 · disc 2 10 · disc 10 · hold · pay · or a medicine" aria-label="Command" />
          <kbd>Esc</kbd>
        </div>
        {found.length > 0 && (
          <div className="omni-list" role="listbox" aria-label="Medicines">
            {found.map((p: any, i: any) => <button key={p.id} type="button" role="option" aria-selected={i === hi} className={i === hi ? 'hi' : ''} onMouseDown={(e) => { e.preventDefault(); setHi(i); onAdd(p); setText(''); setMsg(`Added ${p.name}`); }}><span>{p.name}</span><small className="muted">{fmt(p.price)} · {p.stock} in stock</small></button>)}
          </div>
        )}
        {msg && <div className={'omni-msg' + (/^(Done|Added)/.test(msg) ? ' ok' : ' warn')} role="status">{msg}</div>}
        <div className="omni-lines">
          {cart.length ? cart.map((l: any, i: any) => <span key={l.id}><b>{i + 1}</b> {l.name} × {l.pack ? `${l.qty / l.pack.size} ${l.pack.name.toLowerCase()}` : l.qty}</span>) : <span className="muted">No lines yet: type a medicine's name to add one.</span>}
        </div>
      </div>
    </div>
  );
}

