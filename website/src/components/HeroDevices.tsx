// The hero's laptop and phone: an RxPOS dashboard and till drawn in HTML with sample data (not a picture, so it stays
// sharp and light on a slow phone). Two small live details: the connection badge goes offline and back, and an
// expiry alert slides in. Both stand still for anyone who asks for reduced motion.
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

const NAV = ['Dashboard', 'POS – Retail', 'Sales History', 'Inventory', 'Expiring', 'Reports'];
const BARS = [38, 52, 44, 70, 58, 86, 64];
const DAYS = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed'];
const SALES = [
  ['Walk-in customer', 'R214 · 09:41', 'UGX 12,500', 'Paid'],
  ['Mukono Clinic', 'R215 · 09:58', 'UGX 86,000', 'Owing'],
  ['Walk-in customer', 'R216 · 10:12', 'UGX 4,000', 'MoMo'],
];
const BASKET = [
  ['Amoxicillin 500mg', '2 × 10 caps', '10,000'],
  ['Paracetamol 500mg', '1 × 20 tabs', '2,000'],
  ['ORS sachet', '3 sachets', '1,500'],
];

function useCycle(ms: number, still: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (still) return undefined;
    const t = window.setInterval(() => setN((x) => x + 1), ms);
    return () => window.clearInterval(t);
  }, [ms, still]);
  return n;
}

function ConnectionBadge({ offline }: { offline: boolean }) {
  return (
    <motion.span layout className={'inline-flex items-center gap-[.5em] rounded-full px-[.8em] py-[.35em] text-[.82em] font-semibold ' + (offline ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900')}>
      <span className="relative flex size-[.6em]">
        <span className={'absolute inset-0 rounded-full ' + (offline ? 'bg-amber-500' : 'bg-emerald-500')} />
        <span className={'absolute inset-0 animate-ping rounded-full opacity-60 ' + (offline ? 'bg-amber-500' : 'bg-emerald-500')} />
      </span>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={offline ? 'off' : 'on'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.25 }}>
          {offline ? 'Offline · still selling' : 'Online · all synced'}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}

function Laptop({ offline, alert }: { offline: boolean; alert: boolean }) {
  return (
    <div className="relative">
      <div className="rounded-[1.4rem] border border-white/10 bg-gradient-to-b from-[#1b2740] to-[#0d1526] p-[1.1%] shadow-[0_40px_120px_-30px_rgba(45,212,191,.45)]">
        <div className="[container-type:inline-size] overflow-hidden rounded-[.8rem] bg-[#e4f1ef]">
          <div className="flex aspect-[16/10] text-[clamp(5px,1.45cqw,12.5px)] leading-tight text-[#0b1f24]" role="img" aria-label="The RxPOS dashboard with sample figures: today's sales, profit, expiring batches and the latest sales">
            <aside className="flex w-[19%] flex-col gap-[.45em] bg-[#0b2a2c] p-[.9em] text-[#cfe7e3]">
              <div className="mb-[.6em] flex items-center gap-[.5em] text-[1.15em] font-bold text-white"><img src="/site/favicon.svg" alt="" className="size-[1.6em]" />RxPOS</div>
              {NAV.map((x, i) => (
                <div key={x} className={'rounded-[.5em] px-[.7em] py-[.5em] ' + (i === 0 ? 'bg-[#14a394] font-semibold text-white' : 'border border-white/10')}>
                  {x}{x === 'Expiring' && <span className="ml-[.4em] rounded-full bg-amber-400 px-[.45em] text-[.8em] font-bold text-[#3b2600]">3</span>}
                </div>
              ))}
            </aside>
            <main className="relative flex flex-1 flex-col gap-[.9em] p-[1.1em]">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[.85em] font-semibold text-[#0d7f74]">Kampala Road Pharmacy</div>
                  <div className="flex flex-wrap items-center gap-x-[.8em] gap-y-[.3em]"><span className="text-[1.6em] font-extrabold tracking-tight">Good morning, Amina</span><ConnectionBadge offline={offline} /></div>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-[.7em]">
                {[['Today’s sales', 'UGX 1,284,500', '+12% vs yesterday'], ['Gross profit', 'UGX 356,200', 'after cost of goods'], ['Receipts', '87', 'today'], ['Expiring soon', '3 batches', 'sell first']].map(([k, v, s], i) => (
                  <div key={k} className={'rounded-[.8em] p-[.8em] ' + (i === 3 ? 'bg-[#0d3b3a] text-white' : 'bg-white')}>
                    <div className={'text-[.72em] font-semibold uppercase tracking-wider ' + (i === 3 ? 'text-teal-300' : 'text-[#5b7a80]')}>{k}</div>
                    <div className="mt-[.3em] text-[1.25em] font-extrabold tracking-tight">{v}</div>
                    <div className={'mt-[.2em] text-[.75em] ' + (i === 3 ? 'text-[#b6d7d3]' : 'text-[#5b7a80]')}>{s}</div>
                  </div>
                ))}
              </div>
              <div className="grid flex-1 grid-cols-[1.25fr_1fr] gap-[.7em]">
                <div className="flex flex-col rounded-[.8em] bg-white p-[.9em]">
                  <div className="flex justify-between font-semibold"><span>Daily sales</span><span className="text-[.8em] font-normal text-[#5b7a80]">last 7 days</span></div>
                  <div className="mt-[.6em] flex flex-1 items-end gap-[.6em]">
                    {BARS.map((h, i) => (
                      <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-[.3em]">
                        <div className={'w-full rounded-t-[.4em] ' + (i === 6 ? 'bg-[#0d7f74]' : 'bg-[#5cc2b5]')} style={{ height: `${h}%` }} />
                        <span className="text-[.7em] text-[#5b7a80]">{DAYS[i]}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-[.8em] bg-white p-[.9em]">
                  <div className="mb-[.4em] font-semibold">Latest sales</div>
                  {SALES.map(([who, ref, amt, tag]) => (
                    <div key={ref} className="flex items-center justify-between border-t border-[#e4eeee] py-[.45em]">
                      <div><div className="font-semibold">{who}</div><div className="text-[.75em] text-[#5b7a80]">{ref}</div></div>
                      <div className="text-right"><div className="font-bold">{amt}</div><div className={'text-[.72em] font-semibold ' + (tag === 'Owing' ? 'text-amber-700' : 'text-[#0d7f74]')}>{tag}</div></div>
                    </div>
                  ))}
                </div>
              </div>
              <AnimatePresence>
                {alert && (
                  <motion.div initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                    className="absolute bottom-[1.4em] left-[1.6em] w-[17em] rounded-[.8em] border border-amber-300 bg-[#fffaf0] p-[.8em] shadow-xl">
                    <div className="flex items-center gap-[.5em] font-bold text-amber-900"><span className="grid size-[1.5em] place-items-center rounded-full bg-amber-400 text-[.8em] text-[#3b2600]">!</span>Expires in 30 days</div>
                    <div className="mt-[.3em] text-[.85em] text-[#5a4a2a]">Artemether/Lumefantrine 80/480 · batch AL2311 · 12 left. Sell these first.</div>
                  </motion.div>
                )}
              </AnimatePresence>
            </main>
          </div>
        </div>
      </div>
      <div className="mx-auto h-[.9rem] w-[112%] -translate-x-[5.4%] rounded-b-[1.2rem] bg-gradient-to-b from-[#c9d3df] to-[#7d8899] shadow-[0_20px_40px_-10px_rgba(0,0,0,.6)]" />
    </div>
  );
}

function Phone({ offline }: { offline: boolean }) {
  return (
    <div className="rounded-[2.2rem] border border-white/15 bg-[#0c1424] p-[3.5%] shadow-[0_30px_80px_-20px_rgba(0,0,0,.8),0_0_60px_-10px_rgba(125,249,255,.25)]">
      <div className="[container-type:inline-size] overflow-hidden rounded-[1.8rem] bg-[#f4faf9]">
        <div className="flex aspect-[9/19] flex-col text-[clamp(6px,5.2cqw,13px)] leading-tight text-[#0b1f24]" role="img" aria-label="The RxPOS till on an Android phone with a sample basket">
          <div className="flex items-center justify-between bg-[#0b2a2c] px-[1em] pb-[.8em] pt-[1.6em] text-white">
            <span className="font-bold">Quick sale</span>
            <span className={'rounded-full px-[.6em] py-[.15em] text-[.75em] font-semibold ' + (offline ? 'bg-amber-400 text-[#3b2600]' : 'bg-emerald-400 text-[#053d2a]')}>{offline ? 'Offline' : 'Synced'}</span>
          </div>
          <div className="m-[.8em] rounded-[.7em] border border-[#cfe3e0] bg-white px-[.8em] py-[.6em] text-[.85em] text-[#5b7a80]">Search or scan a barcode…</div>
          <div className="flex-1 px-[.8em]">
            {BASKET.map(([n, q, p]) => (
              <div key={n} className="flex items-center justify-between border-b border-[#e1eceb] py-[.55em]">
                <div><div className="text-[.9em] font-semibold">{n}</div><div className="text-[.72em] text-[#5b7a80]">{q}</div></div>
                <div className="text-[.9em] font-bold">{p}</div>
              </div>
            ))}
            <div className="mt-[.8em] flex gap-[.4em] text-[.72em] font-semibold">
              <span className="rounded-full bg-[#0d7f74] px-[.7em] py-[.3em] text-white">Cash</span>
              <span className="rounded-full border border-[#cfe3e0] px-[.7em] py-[.3em]">MTN MoMo</span>
              <span className="rounded-full border border-[#cfe3e0] px-[.7em] py-[.3em]">Airtel</span>
            </div>
          </div>
          <div className="m-[.8em] rounded-[.8em] bg-white p-[.8em] shadow-sm">
            <div className="flex justify-between font-bold"><span>Total</span><span>UGX 13,500</span></div>
            <div className="mt-[.6em] rounded-[.6em] bg-[#14a394] py-[.6em] text-center font-bold text-white">Charge UGX 13,500</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Reduced motion as the browser asks, read after the first draw (the page is drawn ahead, without it) */
function useStill() {
  const reduce = useReducedMotion();
  const [still, setStill] = useState(false);
  useEffect(() => setStill(!!reduce), [reduce]);
  return still;
}

export default function HeroDevices() {
  const still = useStill();
  const n = useCycle(4200, still);
  const offline = n % 3 === 1;
  const alert = still || n % 3 !== 0;
  return (
    <div className="relative mx-auto w-full max-w-[640px] lg:max-w-none">
      <div className="glow -inset-x-10 top-10 bottom-0 bg-teal-500/20" aria-hidden="true" />
      <div className="rise relative w-[90%]">
        <Laptop offline={offline} alert={alert} />
      </div>
      <div className="rise rise-late absolute -bottom-10 right-0 w-[25%] min-w-[118px]">
        <Phone offline={offline} />
      </div>
    </div>
  );
}
