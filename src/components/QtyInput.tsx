// The till's quantity box. 2026-12 audit, fault 3: emptying it put 1 back at once, so typing 25 made 125. What is being
// typed is now kept as text: the box may be empty while typing, a click selects the number, and an empty box goes back
// to the line's quantity when it is left. A number counts as soon as it is typed, so Charge always has what is shown.
import { useRef, useState } from 'react';

export default function QtyInput({ value, max, onCount, onEnter, label = 'Quantity' }: { value: number; max: number; onCount: (n: number) => void; onEnter: () => void; label?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const fresh = useRef(false); // just focused by a click: keep the selection the focus made
  const type = (text: string) => {
    const t = text.replace(/\D/g, '').slice(0, 6), n = Number(t);
    if (!t || n < 1) return setDraft(t);
    setDraft(n > max ? String(Math.max(1, max)) : t);
    onCount(n); // the till says how many there are when it is too many
  };
  return (
    <input type="text" inputMode="numeric" pattern="[0-9]*" value={draft ?? value} aria-label={label} data-empty={draft != null && !(Number(draft) >= 1) ? '' : undefined}
      onFocus={(e) => { fresh.current = true; e.target.select(); }}
      onMouseUp={(e) => { if (fresh.current) { e.preventDefault(); fresh.current = false; } }}
      onChange={(e) => { fresh.current = false; type(e.target.value); }}
      onBlur={() => { fresh.current = false; setDraft(null); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setDraft(null); onEnter(); } }} />
  );
}
