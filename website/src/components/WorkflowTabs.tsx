// The four everyday jobs, each with a short clip recorded from the real app or (expiry) a small preview you can try,
// with sample data. Clips load only when their tab is opened, and play on their own only for people who haven't
// asked for reduced motion or data saving.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

type Clip = { src: string; poster: string; secs: number };
type Props = { clips: { sale: Clip; stock: Clip; day: Clip } };

const TABS = [
  { id: 'sales', label: 'Sales', title: 'A sale in seconds, paid the way your customer pays', points: [
    'Search, scan a barcode or tap a medicine on the till.',
    'Send an MTN MoMo or Airtel Money request to the customer’s phone. Cash, card, bank, insurance, credit and split payments too.',
    'Controlled drugs: patient, prescriber and prescription go into the register as part of the sale.',
  ] },
  { id: 'stock', label: 'Stock', title: 'Stock that matches the shelf', points: [
    'Every delivery is received as a batch with its own expiry date.',
    'Full or blind counts, by shelf or by scan, with several people counting at once.',
    'Every loss needs a reason and, above your limit, a manager’s approval. Reorder suggestions come from what really sold.',
  ] },
  { id: 'expiry', label: 'Expiry', title: 'Catch expiries before they cost you', points: [
    'The till sells the oldest batch first.',
    'Expired stock is blocked at the till unless the pharmacist confirms why.',
    'The dashboard lists what to sell first, so you can move it or return it in time.',
  ] },
  { id: 'reports', label: 'Reports', title: 'Your day, and every branch, at a glance', points: [
    'Sales, profit after cost of goods, expenses and receipts on the dashboard.',
    'An owner’s view of all branches, with a summary email every evening.',
    'Export sales, stock and reports to Excel or CSV at any time.',
  ] },
] as const;
type TabId = (typeof TABS)[number]['id'];

const BATCHES = [
  { name: 'Artemether/Lumefantrine 80/480', batch: 'AL2311', left: 12, days: 30 },
  { name: 'Amoxicillin 500mg capsules', batch: 'AMX0925', left: 140, days: 74 },
  { name: 'Salbutamol 100mcg inhaler', batch: 'SB2208', left: 3, days: -4 },
  { name: 'Cetirizine 10mg tablets', batch: 'CT0127', left: 60, days: 168 },
  { name: 'ORS sachets', batch: 'OR1126', left: 400, days: 52 },
];
const WINDOWS = [30, 90, 180] as const;

function ExpiryPreview() {
  const [within, setWithin] = useState<(typeof WINDOWS)[number]>(90);
  const rows = BATCHES.filter((b) => b.days <= within).sort((a, b) => a.days - b.days);
  return (
    <div className="rounded-2xl bg-[#f4faf9] p-4 text-[#0b1f24] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-lg font-bold">Expiring stock</div>
        <div className="flex rounded-xl bg-white p-1 text-sm font-semibold shadow-sm" role="group" aria-label="Show batches expiring within">
          {WINDOWS.map((w) => (
            <button key={w} type="button" onClick={() => setWithin(w)} aria-pressed={within === w}
              className={'min-h-10 rounded-lg px-3 transition-colors ' + (within === w ? 'bg-[#0d7f74] text-white' : 'text-[#33555b] hover:bg-[#e4f1ef]')}>{w} days</button>
          ))}
        </div>
      </div>
      <ul className="mt-4 divide-y divide-[#dcebe9]">
        <AnimatePresence initial={false}>
          {rows.map((b) => (
            <motion.li key={b.batch} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{b.name}</div>
                  <div className="text-sm text-[#5b7a80]">Batch {b.batch} · {b.left} left</div>
                </div>
                <span className={'shrink-0 rounded-full px-3 py-1 text-sm font-bold ' + (b.days < 0 ? 'bg-red-100 text-red-800' : b.days <= 30 ? 'bg-amber-100 text-amber-900' : 'bg-teal-100 text-teal-900')}>
                  {b.days < 0 ? 'Expired · blocked' : `${b.days} days`}
                </span>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <p className="mt-3 text-sm text-[#5b7a80]">Sample data. Try the buttons above.</p>
    </div>
  );
}

function ClipPlayer({ clip, label }: { clip: Clip; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const still = !!useReducedMotion(); // read only in the effect below, after the first draw
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (still || saver) return;
    v.play().then(() => setPlaying(true)).catch(() => {});
  }, [clip.src, still]);
  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-[0_30px_80px_-30px_rgba(45,212,191,.35)]">
      <video ref={ref} key={clip.src} className="aspect-[16/10] w-full" src={clip.src} poster={clip.poster} muted loop playsInline preload="none"
        controls={playing} onPlay={() => setPlaying(true)} aria-label={`${label}: a ${clip.secs}-second clip recorded from the real RxPOS app`} />
      {!playing && (
        <button type="button" onClick={() => ref.current?.play().then(() => setPlaying(true)).catch(() => {})}
          className="absolute inset-0 grid place-items-center bg-ink-950/30 text-white">
          <span className="flex items-center gap-2 rounded-full bg-ink-950/80 px-5 py-3 font-semibold backdrop-blur"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>Play the {clip.secs}-second clip</span>
        </button>
      )}
    </div>
  );
}

export default function WorkflowTabs({ clips }: Props) {
  const [tab, setTab] = useState<TabId>('sales');
  const reduce = useReducedMotion();
  const [still, setStill] = useState(false);
  useEffect(() => setStill(!!reduce), [reduce]);
  const cur = TABS.find((t) => t.id === tab)!;
  const clip = tab === 'sales' ? clips.sale : tab === 'stock' ? clips.stock : tab === 'reports' ? clips.day : null;
  return (
    <div>
      <div role="tablist" aria-label="Everyday jobs in RxPOS" className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={'tab-' + t.id} aria-selected={tab === t.id} aria-controls="workflow-panel" onClick={() => setTab(t.id)}
            className={'relative min-h-12 shrink-0 rounded-xl px-5 text-base font-semibold transition-colors ' + (tab === t.id ? 'text-ink-950' : 'text-mist hover:text-snow')}>
            {tab === t.id && <motion.span layoutId="tab-pill" className="absolute inset-0 rounded-xl bg-teal-400" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
            <span className="relative">{t.label}</span>
          </button>
        ))}
      </div>
      <div id="workflow-panel" role="tabpanel" aria-labelledby={'tab-' + tab} className="mt-8 grid items-center gap-8 lg:grid-cols-[.9fr_1.1fr] lg:gap-14">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={tab} initial={still ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>
            <h3 className="text-2xl font-bold tracking-tight text-snow sm:text-3xl">{cur.title}</h3>
            <ul className="mt-6 space-y-4">
              {cur.points.map((p) => (
                <li key={p} className="flex gap-3 text-lg leading-relaxed text-mist">
                  <svg className="mt-1.5 shrink-0 text-teal-400" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                  {p}
                </li>
              ))}
            </ul>
          </motion.div>
        </AnimatePresence>
        <div>{clip ? <ClipPlayer clip={clip} label={cur.label} /> : <ExpiryPreview />}</div>
      </div>
    </div>
  );
}
