import { extra } from '../extra.tsx';
import QtyInput from '../components/QtyInput.tsx';
import { largeCash } from '../entrychecks.ts';
import { useWorkerSearch } from '../usesearch.ts';
import { rankIds } from '../searchindex.ts';
import { retailAt, hoursOf, openNow } from '../branchrules.ts';
import { packPrice, startPack, soldLoose } from '../packs.ts';
import { useState, useRef, useEffect, useMemo, useCallback, useDeferredValue } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import FKeyBar, { fkeyItems, fkeysShown, showFkeys } from '../components/FKeyBar.tsx';
import Tour, { startTour } from '../components/Tour.tsx';
import { DISPLAY_CHANNEL } from '../components/CustomerDisplay.tsx';
import { ScanText, Settings2, ShoppingCart, Trash2, X, FileText, Printer, AlertTriangle, ScanBarcode, Smartphone, UserPlus, Tag, BookMarked, Repeat, PauseCircle, Keyboard, Plus, ClipboardList, Star, Search, Command, LayoutGrid, Users, GraduationCap, Monitor, Pencil, Clock , ChevronDown } from 'lucide-react';
import { DrugInfoPanel, genericKey } from './DrugInfo.tsx';
import { missedNote } from '../missed.ts';
import { loyaltyOf, pointsFor, maxRedeem, applyRewards, checkVoucher, voucherState } from '../loyalty.ts';
import { useStore, useSyncState, uid, now, daysUntil, put, del, move, allocate, audit, normalizePhone, customerBalance, customerPoints, today, DEFAULT_PAYMENT_METHODS } from '../store.tsx';
import { overLimit } from '../credit.ts';
import { parseGs1, findByGtin } from '../gs1.ts';
import { preferFirst, expiryLevel, allocCost } from '../fefo.ts';
import ClinicalSafetyPill, { SafetyBadge } from '../components/ClinicalSafetyPill.tsx';
import { safetyCheck } from '../clinical.ts';
import { FefoPill } from '../components/FefoPill.tsx';
import { takeStaged, onStaged } from '../components/aiStage.ts';
import { matchProduct } from '../invoiceScan.ts';
import { copayOf, schemeChoices } from '../insurance.ts';
import { maxDiscountOf } from '../access.ts';
import { draftsFor, saleDraft, slipCode, asSlipCode, draftBySlip } from '../drafts.ts';
import { keepsData } from '../webpolicy.ts';
import { CASH } from '../finance.ts';
import { SPLIT, settleSplit } from '../tenders.ts';
import { cartSubtotal, round, formatQty } from '../money.ts';
import { clearanceRule, clearanceFor, clearancePrice, basketSplit } from '../clearance.ts';
import { SplitBadge, ClearanceBadge, ClearanceApproval } from './pos/LineBadges.tsx';
import { saleTax, categoryOf, breakdownLabel } from '../tax.ts';
import { searchProducts, searchKey } from '../search.ts';
import { Modal, SearchBox, PageTip, Money } from '../ui.tsx';
import { proUi } from '../surface.ts';
import { MoneyInput, MedThumb } from '../forms.tsx';
import { toast, ask, askText } from '../feedback.tsx';
import { startShift, needsShiftToSell } from '../shiftstart.ts';
import { formColour } from '../prolook.ts';
import { offerPrice, payRequest, payStatus, payVerify, payOpen, payLink, guessNetwork, cloudConfig } from '../cloud.ts';
import { useReceiptPrinter } from './Sales.tsx';
import { openDrawer } from '../printer.ts';
import { efrisOn } from '../efris.ts';
import { kickEfris } from '../efrisqueue.tsx';
import { CameraButton, CameraScanner } from '../camscan.tsx';
import { deviceSettings, setDevice, onDevice } from '../device.ts';
import { kitView, basketDemand, shortText, stockParts } from '../kits.ts';
import KitIcon from '../components/KitIcon.tsx';
import { pharmacyLogo } from '../logo.tsx';
import { BranchStockButton } from '../components/BranchStock.tsx';
import { showDate, showDateTime } from '../showdate.ts';
import { DeskStrip, TokenSlip, PayApproval } from './pos/DeskStrip.tsx';
import { useDesk, useDeskActions } from '../usedesk.ts';
import { reservedUnits, lessReserved, isExpired } from '../cashierdesk.ts';
import { MomoPay } from './pos/MomoPay.tsx';
import { SaleDone } from './pos/SaleDone.tsx';
import { Omnibar } from './pos/CommandBar.tsx';

// AI at the till, loaded only when it is used (src/ai/)
const RxScanner = extra(() => import('../components/AiVisionScanner.tsx'));
const InteractionBadge = extra(() => import('../ai/InteractionBadge.tsx'));

// Receipt numbers must be unique across synced devices, so they are time-based rather than sequential

// A client with this many sales is shown as a loyalty member (repeat client) on the till
const LOYAL_VISITS = 5;
const NO_PACKS: any[] = [];
// the till's layouts (each device keeps its own choice)

// "/" in the till's search box: the command bar's commands (runCommand), with what each one does
const TILL_SLASH = [['pay', 'Charge this sale'], ['hold', 'Put this sale on hold'], ['disc 10', 'Discount the sale by 10%'], ['disc 2 10', 'Line 2: 10% off'],
  ['void 2', 'Remove line 2'], ['qty 2 5', 'Line 2: quantity 5'], ['+qty 2', 'One more of line 2'], ['-qty 2', 'One less of line 2']];

const AZ = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** RxPos Pro: a removed cart line folds away. A copy of it is laid over where it was and faded out, so the sale itself
 *  changes at once (nothing waits for the animation). */
function foldAway(ids: any[]) {
  if (!proUi() || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const id of ids) {
    const el = document.querySelector(`.cart-line[data-line="${CSS.escape(String(id))}"]`) as HTMLElement | null;
    if (!el) continue;
    // an empty box the line's size, in the line's place, that folds away (the line itself is gone at once)
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el), ghost = document.createElement('div');
    Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: '0', zIndex: '50', pointerEvents: 'none',
      background: cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'var(--surface)' : cs.backgroundColor, borderRadius: cs.borderRadius, opacity: '.9' });
    ghost.className = 'line-ghost leaving'; ghost.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ghost);
    setTimeout(() => ghost.remove(), 320);
  }
}

export default function POS({ mode = 'retail' }) {
  const { db, products: allProducts, kits, update, user, fmt, batchesOf: allBatches, branchId, syncCfg, features, can, numberFor, costless } = useStore();
  // ---- cashier desk (src/cashierdesk.ts): off unless the pharmacy has it and switched it on at this branch ----
  const deskAt = useDesk(), deskDo = useDeskActions();
  const [desk, setDesk] = useState<any>(null); // the token being paid on this till: its medicines and prices are locked
  const deskRef = useRef<any>(null);
  const holdDesk = (t: any) => { deskRef.current = t; setDesk(t); };
  const [deskSlip, setDeskSlip] = useState<any>(null); // the token just given out
  const [payOk, setPayOk] = useState<any>(null); // { by, byId }: a manager let this one sale be paid here
  const [payAsk, setPayAsk] = useState(false);
  const deskLocked = () => { if (!deskRef.current) return false; toast(`Token ${deskRef.current.token} is locked: only ${deskRef.current.userName || 'the dispenser'} changes it. Take the payment or send it back.`, 'warn'); return true; };
  // what waiting tokens have reserved is not offered to anyone else (the token being paid may use its own)
  const reserved = useMemo(() => reservedUnits(deskAt.waiting, desk?.id), [deskAt.waiting, desk?.id]);
  const products = useMemo(() => (reserved.size ? allProducts.map((p: any) => (reserved.has(String(p.id)) ? { ...p, stock: Math.max(0, p.stock - reserved.get(String(p.id))!) } : p)) : allProducts), [allProducts, reserved]);
  const batchesOf = useCallback((pid: any): any[] => lessReserved(allBatches(pid), reserved.get(String(pid)) || 0), [allBatches, reserved]);
  const printReceiptNow = useReceiptPrinter();
  // Kits (1.10.0, src/kits.ts): sold at the till next to the medicines; their stock is what their components make
  const catalog = useMemo(() => [...kits.filter((k: any) => k.active !== false), ...products], [kits, products]);
  const prodById = useMemo(() => new Map<any, any>(products.map((p: any) => [p.id, p])), [products]);
  const sellable = (pid: any) => batchesOf(pid).reduce((a: any, b: any) => a + (b.qty > 0 && (!b.expiry || daysUntil(b.expiry) >= 0) ? b.qty : 0), 0);
  /** a kit as it would be sold now, with this sale's swaps */
  const kitNow = (k: any, swaps?: any) => kitView(k, prodById, { stockOf: sellable, swaps });
  const [swapFor, setSwapFor] = useState<any>(null); // { lineId | kit, from } a kit component being swapped for this sale
  const { pending } = useSyncState();
  const [momo, setMomo] = useState<any>(null);
  const [newClient, setNewClient] = useState<any>(null);   // quick 'add client' form
  const [labelFor, setLabelFor] = useState<any>(null);     // cart line whose dispensing directions are being edited
  const [infoFor, setInfoFor] = useState<any>(null);       // medicine whose drug information is shown
  const [subs, setSubs] = useState<any>(null);             // { p, list } substitutes for an out-of-stock medicine
  const capture = db.settings.clientCapture || 'optional';
  const [rxScan, setRxScan] = useState(false);
  const [aiSlot, setAiSlot] = useState<any>(null); // where "Check interactions" shows its answer, above the lines
  const aiHere = features.ai !== false && !!syncCfg?.url && !!syncCfg?.key; // the AI helpers go through the pharmacy's cloud
  const [payCfg, setPayCfg] = useState<any>(null); // which mobile money networks the cloud has switched on
  const location = useLocation();
  const navigate = useNavigate();
  const wholesale = mode === 'wholesale';
  // branch prices (1.46, off by default; src/branchprice.ts): retail only, the medicine's own price everywhere else
  const priceOf = (p: any) => (wholesale ? p.wholesale || p.price : retailAt(p, branchId, db.settings));
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  // the owner's rule (2026-11-20): the till opens on the medicines in stock, A–Z; no Recent list
  const [view, setView] = useState('instock'); // '' (all) | 'instock' | 'fav'
  const favKey = `rxpos-pos-favs:${syncCfg.tenant || 'device'}`;
  const multiBranch = db.branches.length > 1 && features.branches !== false; // G4
  const [favs, setFavs] = useState(() => { try { return new Set<any>(JSON.parse(localStorage.getItem(favKey) as string) || []); } catch { return new Set<any>(); } });
  const toggleFav = (id: any) => setFavs((f) => { const n = new Set<any>(f); n.has(id) ? n.delete(id) : n.add(id); try { localStorage.setItem(favKey, JSON.stringify([...n])); } catch { /* storage blocked */ } return n; });
  const [cart, putCart] = useState<any>([]);
  const setCart = (v: any) => { if (!deskLocked()) putCart(v); };
  // training mode (2026-11-18): practise on the real till; a training sale is never saved (no sale, stock, money, audit
  // or sync), only kept on this device as practice
  const [training, setTraining] = useState(() => { try { return sessionStorage.getItem('rxpos-training') === '1'; } catch { return false; } });
  // who may take the money: with the desk on, only a role with "Accept payments" (or this sale, once a manager approves)
  const mayPay = !deskAt.on || training || can('pos.pay');
  const mustSend = !mayPay && !payOk;
  useEffect(() => { try { if (training) sessionStorage.setItem('rxpos-training', '1'); else sessionStorage.removeItem('rxpos-training'); } catch { /* blocked */ } }, [training]);
  const cartNow = useRef(cart); cartNow.current = cart; // the lines as they are now, for Undo
  const [picked, setPicked] = useState(() => new Set<any>()); // lines ticked on the current sale
  const togglePick = (id: any) => setPicked((s) => { const n = new Set<any>(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // removed at once, with Undo for a few seconds (2026-11-18: undo instead of confirm); the lines go back where they were
  const removeLines = (ids: any, { quiet = false }: Record<string, any> = {}) => {
    if (deskLocked()) return;
    const drop = new Set<any>(ids);
    const gone = cartNow.current.map((l: any, i: any) => [i, l]).filter(([, l]: any) => drop.has(l.id));
    if (!gone.length) return;
    foldAway([...drop]); // RxPos Pro: the line folds away (a picture of it; the sale itself changes at once)
    setCart((c: any) => c.filter((l: any) => !drop.has(l.id))); setPicked((s) => new Set<any>([...s].filter((id) => !drop.has(id))));
    if (quiet) return;
    toast(gone.length === 1 ? `Removed ${gone[0][1].name}` : `Removed ${gone.length} items`, 'info', { action: { label: 'Undo', run: () => setCart((c: any) => {
      const out = c.filter((l: any) => !drop.has(l.id));
      for (const [i, l] of gone) out.splice(Math.min(i, out.length), 0, l);
      return out;
    }) } });
  };
  useEffect(() => { if (!cart.length && picked.size) setPicked(new Set<any>()); }, [cart.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [customerId, setCustomerId] = useState('walk-in');
  const [discount, putDiscount] = useState<any>(0);
  const setDiscount = (v: any) => { if (!deskLocked()) putDiscount(v); };
  // 2026-11-29 (src/loyalty.ts): points the client spends on this sale, and a voucher taken off it
  const [usePts, setUsePts] = useState(0);
  const [voucher, setVoucher] = useState<any>(null);
  useEffect(() => { const to = db._alias?.get(customerId); if (to) setCustomerId(to); }, [customerId, db._alias]); // merged since this sale was held (1.56)
  useEffect(() => { setUsePts(0); setVoucher((v: any) => (v?.customerId && v.customerId !== customerId ? null : v)); }, [customerId]);
  // The sale being rung up is kept on this device so a reload loses nothing. Sales on hold (one per waiting customer)
  // are synced drafts (src/drafts.ts): they belong to the person who held them and follow them to another device.
  const holdKey = `rxpos-pos:${syncCfg.tenant || 'device'}:${branchId}:${mode}`;
  const heldDrafts = draftsFor(db, { user, branchId, kind: 'sale', mode });
  const held = heldDrafts.map((d: any) => d.data);
  const custName = (id: any) => db.customers.find((c: any) => c.id === id)?.name;
  const asDraft = (snap: any, order: any) => saleDraft(snap, { user, branchId, mode, customerName: custName(snap.customerId), order });
  /** Change the held sales in one saved step: take some out, put some in (at the end, or `first` at the front) */
  const changeHeld = (out: any[] = [], add: any[] = [], first = false) => {
    const lo = Math.min(Date.now(), ...heldDrafts.map((d: any) => d.order || 0));
    return update((d: any) => {
      for (const id of out) if (d.drafts.some((x: any) => x.id === id)) del(d, 'drafts', id);
      add.forEach((snap, i) => put(d, 'drafts', asDraft(snap, first ? lo - add.length + i : Date.now() + i)));
    }).catch((e: any) => { toast('The held sales could not be saved: ' + e.message, 'error'); throw e; });
  };
  const [cursor, setCursor] = useState(-1); // cart line chosen with Alt+↑/↓ (−1 = the last one)
  const [active, setActive] = useState(0);  // highlighted medicine card (arrow keys)
  const [help, setHelp] = useState(false);
  const [fkeys, setFkeys] = useState(fkeysShown); // the F-key legend under the till (src/components/FKeyBar.tsx)
  const [tillMenu, setTillMenu] = useState(false);
  const tillMenuRef = useRef<any>(null);
  useEffect(() => {
    if (!tillMenu) return undefined;
    const off = (e: any) => { if (!tillMenuRef.current?.contains(e.target)) setTillMenu(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [tillMenu]);
  const [cam, setCam] = useState(false); // camera barcode scanner
  // Phones and tablets: the sale is a sheet docked at the bottom (total and Charge always in reach), slid up to edit it
  const [narrow, setNarrow] = useState(() => typeof matchMedia === 'function' && matchMedia('(max-width: 900px)').matches);
  // step 26 (from the Flutter app): the sale panel's width and the payment area's height are dragged on their handles,
  // remembered on this device; a double-click on a handle goes back to the standard size (Classic and Standard)
  const [sized, setSized] = useState(() => ({ w: deviceSettings().posSaleW || 0, h: deviceSettings().posPayH || 0 }));
  const posRef = useRef<any>(null), payRef = useRef<any>(null), sizedRef = useRef(sized);
  sizedRef.current = sized;
  const dragTo = (kind: any) => (e: any) => {
    e.preventDefault();
    const box = posRef.current?.getBoundingClientRect(), pay = payRef.current?.getBoundingClientRect();
    if (!box) return;
    const move = (ev: any) => {
      const z = sizedRef.current;
      const next = kind === 'w'
        ? { ...z, w: Math.round(Math.max(320, Math.min(box.width - 360, box.right - ev.clientX - 18))) }
        : { ...z, h: Math.round(Math.max(140, Math.min(window.innerHeight * 0.7, (pay?.bottom || window.innerHeight) - ev.clientY))) };
      sizedRef.current = next; // what is saved when the button comes up, even before it is drawn
      setSized(next);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setDevice({ posSaleW: sizedRef.current.w, posPayH: sizedRef.current.h }); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const resetSize = (kind: any) => { const n = { ...sizedRef.current, [kind]: 0 }; setSized(n); setDevice({ posSaleW: n.w, posPayH: n.h }); };
  useEffect(() => { const m = matchMedia('(max-width: 900px)'); const f = () => setNarrow(m.matches); m.addEventListener?.('change', f); return () => m.removeEventListener?.('change', f); }, []);
  const [sheet, setSheet] = useState(false);
  const [swipe, setSwipe] = useState<any>(null); // { id, x0, y0, dx } while a cart line is being swiped
  const [cdForm, setCdForm] = useState<any>(null); // controlled-drug details being filled in
  const cdRef = useRef<any>(null); // the details for this sale, once given
  const rxRef = useRef<any>(null); // a scanned prescription's patient and prescriber: fills the register when it is asked
  const safetyRef = useRef<any>(null); // a major allergy / interaction the pharmacist acknowledged at this checkout, with the reason
  // Payment methods come from Settings → Payment methods; their type decides the behaviour
  const methods = (db.settings.paymentMethods?.length ? db.settings.paymentMethods : DEFAULT_PAYMENT_METHODS).filter((m: any) => m.type !== 'momo' || features.momo !== false);
  const [payment, setPayment] = useState(methods[0]?.name || 'Cash');
  const momoMethod = methods.find((m: any) => m.type === 'momo')?.name || '';
  const ptype = payment === SPLIT ? 'split' : methods.find((m: any) => m.name === payment)?.type || 'other';
  const [tendered, setTendered] = useState('');
  // Nov 2026 audit item 5: one sale paid several ways (src/tenders.ts): the parts as typed, while "Split" is chosen
  const [parts, setParts] = useState<any>([]);
  const typeOf = (name: any) => methods.find((m: any) => m.name === name)?.type || 'other';
  const bankOf = (type: any) => (type === 'cash' || type === 'credit' ? CASH : db.settings.nonCashBankId || CASH);
  const startSplit = () => {
    const cash = methods.find((m: any) => m.type === 'cash')?.name || methods[0]?.name || 'Cash';
    const other = methods.find((m: any) => m.name !== cash && m.type !== 'momo')?.name || methods.find((m: any) => m.name !== cash)?.name || cash;
    setPayment(SPLIT);
    setParts((p: any) => (p.length ? p : [{ key: uid(), method: cash, amount: '' }, { key: uid(), method: other, amount: '' }]));
  };
  // step 22: the insurer and scheme billed for this sale ('' = not insured) and the patient's member number
  const [insKey, setInsKey] = useState('');
  const [insOpen, setInsOpen] = useState(false); // 2026-12 audit: the insurance boxes show for an insured client, or when asked for
  const [memberNo, setMemberNo] = useState('');
  const [done, setDone] = useState<any>(null);
  const searchRef = useRef<any>();
  const gridRef = useRef<any>();
  const cartRef = useRef<any>();
  const chargeRef = useRef<any>();
  const [cartInView, setCartInView] = useState(true);
  const warn = db.settings.expiryWarnDays || 90;

  // Phones: know whether the cart is on screen, so a floating cart bar can appear when it isn't
  useEffect(() => {
    if (!chargeRef.current || typeof IntersectionObserver !== 'function') return;
    // The bottom 90 px are covered by the phone's bottom navigation, so they don't count as visible
    const io = new IntersectionObserver(([e]) => setCartInView(e.isIntersecting), { threshold: 0.9, rootMargin: '0px 0px -90px 0px' });
    io.observe(chargeRef.current);
    return () => io.disconnect();
  }, []);

  // Keep the cursor in the search box for barcode scanners on PCs; on touch screens that would pop up the keyboard after every tap
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const focusSearch = () => { if (!touch) searchRef.current?.querySelector('input')?.focus(); };
  useEffect(() => { focusSearch(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Bring back the sale that was being rung up (unless a proforma is being loaded)
  useEffect(() => {
    if (location.state?.proforma) return;
    try {
      const saved = JSON.parse(localStorage.getItem(holdKey) as string);
      // sales held on this device before 1.7 (or held in this tab and not yet sent when it reloaded) become drafts
      if (saved?.held?.length) changeHeld([], saved.held).then(() => localStorage.setItem(holdKey, JSON.stringify({ current: saved.current || null })), () => {});
      const resume = location.state?.resumeDraft && (db.drafts || []).find((x: any) => x.id === location.state.resumeDraft);
      if (resume) {
        // Sales History → Held sales → Continue / Take over: the open sale (if any) goes on hold in its place
        const cur = saved?.current?.cart?.length ? [saved.current] : [];
        changeHeld([resume.id], cur).then(() => loadSale(resume.data), () => {});
        return;
      }
      // coming here to pay a token (or change one): the sale left open on this till goes on hold, so it isn't lost
      if (saved?.current?.cart?.length && (location.state?.deskToken || location.state?.deskEdit)) { if (!saved.current.desk) changeHeld([], [saved.current]).catch(() => {}); return; }
      if (saved?.current?.cart?.length) loadSale(saved.current);
    } catch { /* nothing saved */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => {
      // the web version keeps changes in memory until the cloud has them: until then the held sales are also kept in
      // this tab, so a reload before they are sent loses none (they come back as drafts, same ids)
      const backup = !keepsData() && pending > 0 && held.length ? { held } : {};
      try { localStorage.setItem(holdKey, JSON.stringify({ current: cart.length ? snapshot() : null, ...backup })); } catch { /* storage blocked */ }
    }, 250);
    return () => clearTimeout(t);
  }); // after every change

  // Tell the idle shop window (engage.jsx) not to cover a sale that is being rung up
  useEffect(() => { document.body.dataset.saleOpen = cart.length ? '1' : ''; return () => { document.body.dataset.saleOpen = ''; }; }, [cart.length]);

  // Load a proforma into the cart (from Proformas → "Sell")
  useEffect(() => {
    const pf = location.state?.proforma;
    if (!pf) return;
    setCart(pf.items.map((i: any) => ({ ...i, max: catalog.find((p) => p.id === i.id)?.stock ?? 0 })));
    setCustomerId(pf.customerId || 'walk-in');
    setDiscount(pf.discount || 0);
  }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const categories = useMemo(() => [...new Set<any>(products.map((p: any) => p.category).filter(Boolean))].sort().slice(0, 14), [products]);
  // one folded search string per medicine, rebuilt only when the medicine list changes (src/search.ts)
  const keys = useMemo(() => new Map<any, any>(catalog.map((p) => [p.id, searchKey(p)])), [catalog]);
  // the search box shows each key at once; the matching medicines follow a moment later without holding up typing
  const dq = useDeferredValue(q);
  const resultsFor = (query: any) => {
    // a typed search looks through every medicine (an out-of-stock one is found and says so); the list shown before
    // typing follows the chip: in stock (the default), all, or favourites
    let list = catalog.filter((p) => (!category || p.category === category) && (query || view !== 'instock' || p.stock > 0) && (view !== 'fav' || favs.has(p.id)));
    if (query) return searchProducts(list, query, (p) => keys.get(p.id) || searchKey(p)).slice(0, 80);
    return [...list].sort((a, b) => AZ.compare(a.name || '', b.name || '')).slice(0, 80);
  };
  // typed searches are answered by a worker (src/usesearch.ts), so typing never waits for them; until it answers, here
  const found = useWorkerSearch(catalog, dq.trim() ? dq : '');
  const catById = useMemo(() => new Map<string, any>(catalog.map((p) => [p.id, p])), [catalog]);
  const resultsQ = found ? found.q : dq; // what the list on screen answers
  // eslint-disable-next-line react-hooks/exhaustive-deps -- resultsFor reads exactly these
  const results = useMemo(() => (found ? rankIds(found.ranks, catById, (p) => (!category || p.category === category) && (view !== 'fav' || favs.has(p.id)), 80) : resultsFor(dq)), [found, catById, catalog, category, dq, keys, view, favs]);
  useEffect(() => setActive(0), [q, category, view]);
  // how many cards fit across the grid, so ↑/↓ move by a whole row
  const gridCols = () => { const el = gridRef.current; return el ? Math.max(1, getComputedStyle(el).gridTemplateColumns.split(' ').length) : 1; };
  const moveActive = (by: any) => setActive((a) => {
    const n = Math.max(0, Math.min(results.length - 1, a + by));
    setTimeout(() => gridRef.current?.children[n]?.scrollIntoView({ block: 'nearest' }));
    return n;
  });

  // a kit: the warning first (once per sale), then one more kit if its components (after any swap) make one
  const addKit = async (k: any) => {
    const inCart = cart.find((l: any) => l.id === k.id);
    if (!inCart && k.kit?.warning && !(await ask({ title: `${k.name}: before you sell it`, message: k.kit.warning + (k.kit.ack ? '\n\nYou will tick that the client was told before charging.' : ''), confirmText: 'Add the kit' }))) return;
    const v = kitNow(k, inCart?.swaps);
    const others = basketDemand(cart.filter((l: any) => l.id !== k.id)); // what the rest of the basket already takes
    const most = v.canMake == null ? Infinity : Math.min(v.canMake, ...v.components.map((c: any) => Math.floor((c.have - (others.get(c.productId) || 0)) / c.qty)));
    const want = (inCart?.qty || 0) + 1;
    if (most < want) {
      const c = v.short?.[0];
      if (c && !c.missing) { toast(`${k.name}: ${shortText(v)}. Swap it for another medicine for this sale, or sell fewer kits.`, 'warn'); return setSwapFor({ kit: k, lineId: inCart?.id, from: c.swappedFrom || c.productId }); }
      return toast(`${k.name}: ${most <= 0 ? 'none can be made' : `only ${most} can be made`} (${shortText(v) || 'not enough stock'})`, 'error');
    }
    setCart((cs: any) => {
      if (inCart) return cs.map((l: any) => (l.id === k.id ? { ...l, qty: want, max: most } : l));
      return [...cs, kitLine(k, v, {}, most)];
    });
    setQ('');
    focusSearch();
  };
  const kitLine = (k: any, v: any, swaps: any, most: any) => ({ id: k.id, name: k.name, price: priceOf(v), cost: v.cost, qty: 1, max: most, rx: v.rx, controlled: v.controlled, swaps,
    kit: { icon: k.kit.icon, color: k.kit.color, warning: k.kit.warning || '', ack: !!k.kit.ack, services: v.services,
      components: v.components.map((c: any) => ({ productId: c.productId, name: c.name, qty: c.qty, cost: c.cost, ...(c.swappedFrom ? { swappedFrom: c.swappedFrom, swappedFromName: prodById.get(c.swappedFrom)?.name || '' } : {}) })) } });
  /** swap one of a kit's medicines for another for this sale only (recommendation 3) */
  const swapComponent = (to: any) => {
    const { kit: k0, lineId, from } = swapFor;
    const k = k0 || kits.find((x: any) => x.id === lineId);
    const line = cart.find((l: any) => l.id === (lineId || k.id));
    const swaps = { ...(line?.swaps || {}) };
    if (to === from) delete swaps[from]; else swaps[from] = to;
    const v = kitNow(k, swaps);
    const others = basketDemand(cart.filter((l: any) => l.id !== k.id));
    const most = v.canMake == null ? Infinity : Math.min(v.canMake, ...v.components.map((c: any) => Math.floor((c.have - (others.get(c.productId) || 0)) / c.qty)));
    if (most < (line?.qty || 1)) return toast(`Still not enough: ${shortText(v) || 'not enough stock'}`, 'warn');
    const next = { ...kitLine(k, v, swaps, most), qty: line?.qty || 1, price: line?.price ?? priceOf(v), acked: line?.acked || false };
    setCart((cs: any) => (line ? cs.map((l: any) => (l.id === line.id ? next : l)) : [...cs, next]));
    setSwapFor(null);
    if (to !== from) toast(`${prodById.get(to)?.name} instead of ${prodById.get(from)?.name} in this ${k.name}`, 'info');
  };

  // "asked for, we had none" (src/missed.ts): one tap notes the lost sale for Reorder
  const noteMissed = (what: any) => {
    try {
      const rec = missedNote({ ...what, user: user.name, branchId });
      update((d: any) => { put(d, 'missedSales', rec); });
      toast(`Noted: a customer asked for ${rec.name || prodById.get(rec.productId)?.name || 'it'}. Reorder shows it.`, 'success');
    } catch (e: any) { toast(e.message, 'warn'); }
  };
  const add = async (p: any) => {
    if (p.isKit) return addKit(p);
    if (p.stock <= 0) {
      const g = genericKey(p.generic || p.name);
      const list = g ? products.filter((x: any) => x.id !== p.id && x.stock > 0 && genericKey(x.generic || x.name) === g).slice(0, 8) : [];
      if (list.length) return setSubs({ p, list });
      return toast(`${p.name} is out of stock at ${branchName}`, 'error', { action: { label: 'Customer asked: note it', run: () => noteMissed({ productId: p.id, name: p.name }) } });
    }
    // FEFO: sell from the earliest-expiring batch; expired batches are only used if the pharmacist confirms
    const sellable = batchesOf(p.id).filter((b: any) => b.qty > 0 && (!b.expiry || daysUntil(b.expiry) >= 0)).reduce((a: any, b: any) => a + b.qty, 0);
    const inCart = cart.find((l: any) => l.id === p.id);
    let allowExpired = inCart?.allowExpired || false;
    let expiredReason = inCart?.expiredReason || '';
    if (inCart && inCart.qty + (inCart.pack?.size || 1) > p.stock) return toast(`Only ${p.stock} ${p.unit || 'units'} of ${p.name} in stock`, 'warn');
    // asked only when what is added now must come from expired batches (the unexpired stock is all in the cart already)
    if (!allowExpired && (inCart?.qty || 0) + (inCart?.pack?.size || 1) > sellable) {
      if (!(await ask({ title: 'Only expired stock left', message: `All remaining ${p.name} stock has expired. Sell expired stock anyway?`, confirmText: 'Sell expired', danger: true }))) return;
      // 1.6 selling expired stock needs a recorded reason; it is audited and flags the sale at checkout
      const reason = await askText({ title: 'Why sell expired stock?', message: 'This is written to the audit log and flags the sale.', confirmText: 'Confirm', minLength: 3 });
      if (!reason) return;
      allowExpired = true;
      expiredReason = reason;
    }
    // not sold loose (Selling units): only whole packs, so none to sell when the stock is less than the smallest one
    if (!inCart && !soldLoose(p) && packsOf(p.id).length && !startPack(p, db.settings, wholesale)) return toast(`${p.name} is sold only by ${packsOf(p.id).map((k: any) => k.name.toLowerCase()).join(' or ')}: not a whole one in stock (${p.stock} ${(p.unit || 'unit').toLowerCase()}s)`, 'warn');
    setCart((c: any) => {
      const line = c.find((l: any) => l.id === p.id);
      if (line) return c.map((l: any) => (l.id === p.id ? { ...l, allowExpired, expiredReason, qty: Math.min(l.qty + (l.pack?.size || 1), p.stock) } : l));
      const first = { id: p.id, name: p.name, price: priceOf(p), cost: p.cost, qty: 1, max: p.stock, rx: p.rx, controlled: !!p.controlled, allowExpired, expiredReason };
      // the unit set for this medicine in Selling units (a strip, a pair…), else retail sells single units and wholesale
      // whole packs (Settings → Receipts & stock); a medicine not sold loose starts on its smallest pack. Switchable.
      const k = startPack(p, db.settings, wholesale);
      if (k && Number(k.size) <= p.stock) { const pp = packPrice(k, priceOf(p), wholesale), size = Number(k.size); return [...c, { ...first, pack: { name: k.name, size, price: pp }, price: pp / size, qty: size }]; }
      return [...c, first];
    });
    try { if (touch) navigator.vibrate?.(15); } catch { /* not allowed */ } // a light tap on phones: it was added
    setQ('');
    focusSearch();
  };

  const onSearchKey = (e: any) => {
    if (e.altKey || e.ctrlKey) return;
    if (e.key === 'Escape') { setQ(''); setActive(0); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(gridCols()); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-gridCols()); }
    else if (e.key === 'ArrowRight' && (q === '' || e.target.selectionStart === q.length)) { e.preventDefault(); moveActive(1); }
    else if (e.key === 'ArrowLeft' && q === '') { e.preventDefault(); moveActive(-1); }
    if (e.key !== 'Enter') return;
    // the Enter that adds an item (a scanner sends one after every code) must not also press the button of a dialog the
    // item opens (a kit's warning): without this, the warning was confirmed before anyone saw it
    e.preventDefault();
    // "/" commands typed in the search box, as in the command bar: /hold, /pay, /disc 10, /void 2, /qty 2 5 …
    if (q.startsWith('/')) { e.preventDefault(); const err = runCommand(q.slice(1).trim().toLowerCase()); if (err) toast(err, 'warn'); else setQ(''); return; }
    const slipQ = asSlipCode(q);
    const slipToken = slipQ && deskAt.on && deskAt.waiting.find((t: any) => slipCode(t.id) === slipQ);
    if (slipToken) { setQ(''); if (mayPay) payToken(slipToken); else toast(`${slipToken.token} is waiting at the cashier`, 'info'); return; }
    if (slipQ && draftBySlip(db, slipQ, branchId)) { setQ(''); openSlip(slipQ); return; }
    const g = parseGs1(q);
    if (g) { scanPack(g); setQ(''); return; }
    const exact = catalog.find((p) => p.barcode && p.barcode === q.trim()); // a kit's label scans too
    if (exact) return void add(exact);
    if (/^\d{6,}$/.test(q.trim())) return void toast(`No medicine has the barcode ${q.trim()}`, 'warn'); // a scan that matched nothing: never guess
    // Enter acts on what is typed now, even if the list on screen hasn't caught up with the last keys yet
    const shown = q === resultsQ ? results : resultsFor(q);
    if (shown[active] && (q || active > 0)) add(shown[active]);
    else if (shown.length === 1) add(shown[0]);
  };

  // a price set any other way ends a short-expiry offer on the line
  const setLine = (id: any, patch: any) => setCart((c: any) => c.map((l: any) => (l.id === id ? { ...l, ...('price' in patch && l.clearance ? { clearance: null } : {}), ...patch } : l)));
  // the batches each line will come from (as at checkout), for the split badge and the short-expiry offer
  const lineSplit = useMemo(() => basketSplit(cart, (l: any) => preferFirst(batchesOf(l.id), l.preferBatch)), [cart, batchesOf]);
  const clearRule = useMemo(() => clearanceRule(db.settings), [db.settings]);
  const [clearAsk, setClearAsk] = useState<any>(null); // { line, offer } waiting for a manager's PIN
  const applyOffer = async (l: any, offer: any, by: any) => {
    // a till that isn't told costs asks the cloud, so an offer never goes below cost
    let price = clearancePrice(Number(l.price), Number(l.cost) || 0, offer.pct);
    if (costless) {
      try { price = Number((await offerPrice(syncCfg, { id: l.id, price: Number(l.price) })).price); } catch { return toast('This offer needs the internet: its price could not be checked. Sell at the full price, or try again.', 'warn'); }
      if (!(price > 0)) return;
    }
    setClearAsk(null);
    if (!(price < Number(l.price))) return toast(`${l.name} is already at its cost price`, 'info');
    setLine(l.id, { price, clearance: { pct: offer.pct, by, was: Number(l.price) }, ...(l.pack ? { pack: { ...l.pack, price: round(price * l.pack.size, money) } } : {}) });
  };
  const giveOffer = (l: any, offer: any) => (can('pos.price_edit') || clearRule?.cashiers ? applyOffer(l, offer, user.name) : setClearAsk({ line: l, offer }));
  const endOffer = (l: any) => setLine(l.id, { price: l.clearance.was, clearance: null, ...(l.pack ? { pack: { ...l.pack, price: round(l.clearance.was * l.pack.size, money) } } : {}) });
  // more units than the short-dated batches hold: the line is no longer all short-dated, so the full price is back
  useEffect(() => {
    for (const l of cart) if (l.clearance && !clearanceFor(clearRule, lineSplit.get(l.id) || [])?.all) { endOffer(l); toast(`${l.name}: not all of it expires soon any more, so the full price is back`, 'info'); }
  }, [cart, lineSplit, clearRule]); // eslint-disable-line react-hooks/exhaustive-deps
  // Medicines staged from the AI omnibar or a scanned prescription: [{ name | productId, qty, unit }] → cart lines in
  // the asked unit (a strip or box when the medicine has that pack), never more than is in stock. FEFO batches are
  // chosen at checkout as for any line. Returns how many were added.
  const stageLines = (items: any, meta: any) => {
    if (meta && (meta.patient || meta.prescriber)) rxRef.current = { patient: meta.patient || '', prescriber: meta.prescriber || '' };
    const missed = [];
    const adds: any[] = [];
    for (const it of items || []) {
      const p = it.productId ? products.find((x: any) => x.id === it.productId) : matchProduct(it.name, products);
      if (!p || p.stock <= 0) { missed.push(it.name || p?.name || '?'); continue; }
      const k = it.unit && it.unit !== 'tablet' ? packsOf(p.id).find((x: any) => x.name.toLowerCase().includes(it.unit)) : null;
      const size = k ? Number(k.size) : 1;
      const qty = Math.max(1, Math.min(Number(it.qty) || 1, Math.floor(p.stock / size))) * size;
      if (qty > p.stock) { missed.push(p.name); continue; }
      const pp = k ? packPrice(k, priceOf(p), wholesale) : priceOf(p);
      adds.push({ id: p.id, name: p.name, price: k ? pp / size : priceOf(p), cost: p.cost, qty, max: p.stock, rx: p.rx, controlled: !!p.controlled, ...(it.directions ? { directions: String(it.directions).slice(0, 120) } : {}), ...(k ? { pack: { name: k.name, size, price: pp } } : {}) });
    }
    if (adds.length) setCart((c: any) => [...c.filter((l: any) => !adds.some((a) => a.id === l.id)), ...adds]);
    if (adds.length) toast(`Added ${adds.length} medicine${adds.length === 1 ? '' : 's'} to the sale${missed.length ? `; not found or out of stock: ${missed.join(', ')}` : ''}`, missed.length ? 'warn' : 'success');
    else if (missed.length) toast(`Not found or out of stock: ${missed.join(', ')}`, 'warn');
    return adds.length;
  };
  const stageRef = useRef(stageLines);
  stageRef.current = stageLines;
  useEffect(() => {
    const take = () => { for (const x of takeStaged()) stageRef.current(x.items, x.meta); };
    take();
    return onStaged(take);
  }, []);
  // step 21 (src/gs1.ts): a scanned pack's 2D code names the medicine and its batch; that batch is sold from first.
  // An expired pack is refused at once. Returns the medicine, or null when the scan names none of this pharmacy's.
  const scanPack = (g: any) => {
    const p = findByGtin(products, g.gtin);
    if (!p) { toast(`No medicine has the product number ${g.gtin}`, 'warn'); return null; }
    if (g.expiry && daysUntil(g.expiry) < 0) { toast(`This ${p.name} pack expired on ${showDate(g.expiry)}: take it off the shelf, don't sell it`, 'error'); return null; }
    const b = g.batch ? batchesOf(p.id).find((x: any) => x.batch === g.batch && x.qty > 0) : null;
    Promise.resolve(add(p)).then(() => { if (b) setLine(p.id, { preferBatch: b.id }); });
    return p;
  };
  const setQty = (id: any, qty: any) => setCart((c: any) => c.map((l: any) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(Number(qty) || 1, l.max)) } : l)));
  // Packs (strip, box…): stock and line.qty stay in the medicine's smallest unit; a pack line counts whole packs
  // each medicine's packs, looked up by id (a search through every medicine per tile made the grid slow)
  const packsById = useMemo(() => { const m = new Map<any, any>(); for (const p of products) if (p.packs?.length) m.set(p.id, p.packs.filter((k: any) => k.name && Number(k.size) > 1)); return m; }, [products]);
  const packsOf = (id: any) => packsById.get(id) || NO_PACKS;
  const looseOf = (id: any) => { const p = products.find((x: any) => x.id === id); return !p || !packsOf(id).length || soldLoose(p); }; // single units offered?
  const stepOf = (l: any) => l.pack?.size || 1;
  const setCount = (l: any, n: any) => {
    const size = stepOf(l), most = Math.floor(l.max / size);
    if (Number(n) > most) toast(l.kit ? `Only ${most} ${l.name} can be made from the stock` : `Only ${most} ${l.pack ? l.pack.name.toLowerCase() + (most === 1 ? '' : 's') + ' ' : ''}in stock`, 'warn');
    setQty(l.id, Math.max(1, Math.min(Math.round(Number(n) || 1), Math.max(1, most))) * size);
  };
  const choosePack = (l: any, name: any) => {
    const p = products.find((x: any) => x.id === l.id);
    const k = packsOf(l.id).find((x: any) => x.name === name);
    if (!k && !soldLoose(p)) return toast(`${p.name} isn't sold as single ${(p.unit || 'unit').toLowerCase()}s (Selling units)`, 'warn');
    if (!k) return setLine(l.id, { pack: null, price: priceOf(p), qty: Math.max(1, Math.min(l.qty, l.max)) });
    const size = Number(k.size);
    if (size > l.max) return toast(`Not a whole ${k.name.toLowerCase()} in stock (${l.max} left)`, 'warn');
    const pp = packPrice(k, priceOf(p), wholesale); // the pack's own retail or wholesale price, else unit price × size
    setLine(l.id, { pack: { name: k.name, size, price: pp }, price: pp / size, qty: size });
  };
  // Integer-shilling money math (1.5): each line rounds, then they sum, so a pack-split price can't leave a floating
  // tail on the stored total. VAT per line by each medicine's tax category (src/tax.ts): exempt, zero-rated or standard.
  const money = Number(db.settings.decimals ?? 0);
  const subtotal = cartSubtotal(cart, money);
  const disc = Math.max(0, Math.min(round(Number(discount) || 0, money), subtotal)); // a negative discount would raise the total
  // loyalty points and a voucher (src/loyalty.ts) come off before tax, like a discount, kept apart from it
  const loyalty = loyaltyOf(db.settings);
  const isMember = !!customerId && customerId !== 'walk-in';
  const ptsBalance = useMemo(() => (isMember && loyalty.on ? customerPoints(db, customerId) : 0), [customerId, db.sales, db._window, loyalty.on]); // eslint-disable-line react-hooks/exhaustive-deps
  const rew = applyRewards({ amount: subtotal - disc, points: Math.min(usePts, ptsBalance), voucher, cfg: loyalty, decimals: money });
  // VAT per item (src/tax.ts): the rewards are shared over the lines with the discount
  const vat = useMemo(() => {
    const byId = new Map<any, any>(products.map((p: any) => [p.id, p]));
    return saleTax(cart.map((l: any) => ({ ...l, taxCategory: categoryOf(byId.get(l.id), db.settings) })), { discount: disc + rew.total, standardRate: db.settings.taxRate, decimals: money });
  }, [cart, products, disc, rew.total, db.settings, money]);
  const tax = vat.tax;
  const total = round(subtotal - disc - rew.total + tax, money);
  // step 22 (src/insurance.ts): an insured sale is split; the patient pays the co-pay now, the insurer owes the rest
  const schemes = useMemo(() => schemeChoices(db.insurers), [db.insurers]);
  const insured = schemes.find((x: any) => x.key === insKey) || null;
  const split = insured ? copayOf(insured.scheme, total, money) : null;
  const due = split ? split.copay : total; // what is paid at the till
  const earns = pointsFor(due, loyalty, customerId); // points this sale earns the client
  // the row with points and Voucher shows only when it can be used: points the client can spend, or a voucher to take
  const hasVouchers = useMemo(() => (db.vouchers || []).some((v: any) => !v.deleted && voucherState(v, today()) === 'active'), [db.vouchers]);
  const canRedeem = maxRedeem(ptsBalance, subtotal - disc - rew.voucherValue, loyalty);
  const askVoucher = async () => {
    const code = await askText({ title: 'Voucher', message: 'Type or scan the voucher code.', confirmText: 'Use voucher', minLength: 3 });
    if (!code) return;
    const r: any = checkVoucher(db.vouchers || [], code, today());
    if (!r.ok) return toast(r.error, 'error');
    if (r.voucher.customerId && r.voucher.customerId !== customerId) return toast(`Voucher ${r.voucher.code} is for ${db.customers.find((c: any) => c.id === r.voucher.customerId)?.name || 'another client'}: choose that client first`, 'warn');
    setVoucher(r.voucher);
    toast(`Voucher ${r.voucher.code}: ${fmt(Math.min(Number(r.voucher.value) || 0, subtotal - disc))} off`, 'success');
  };
  const change = (Number(tendered) || 0) - due;
  const settled: any = ptype === 'split' ? settleSplit(parts.map((p: any) => ({ ...p, type: typeOf(p.method), bankId: bankOf(typeOf(p.method)) })), due, money, fmt) : null;
  const partsGiven = parts.reduce((a: any, p: any) => a + (Number(p.amount) || 0), 0);
  // the customer display (a second window facing the client): the sale as it is now, sent over a BroadcastChannel
  const displayRef = useRef<any>({ ch: null, last: null });
  useEffect(() => {
    let ch = null;
    const box = displayRef.current;
    try { ch = new BroadcastChannel(DISPLAY_CHANNEL); } catch { return undefined; }
    ch.onmessage = (e) => { if (e.data?.hello && box.last) ch.postMessage(box.last); };
    box.ch = ch;
    return () => { ch.close(); box.ch = null; };
  }, []);
  useEffect(() => {
    const base = { pharmacy: db.settings.name, logo: pharmacyLogo(db) };
    const msg = done && !done.proforma && !done.reprint
      ? { ...base, done: true, total: fmt(done.total), paid: done.tendered ? fmt(done.tendered) : '', change: done.tendered > done.total ? fmt(done.tendered - done.total) : '' }
      : { ...base, lines: cart.map((l: any) => ({ name: l.name, qty: l.pack ? `${l.qty / l.pack.size} ${l.pack.name}` : String(l.qty), amount: fmt(l.price * l.qty) })),
        discount: disc > 0 ? fmt(disc) : '', total: fmt(due), paid: tendered !== '' && ptype === 'cash' ? fmt(Number(tendered) || 0) : settled?.ok ? fmt(settled.tendered) : '', change: tendered !== '' && ptype === 'cash' && change > 0 ? fmt(change) : settled?.ok && settled.change > 0 ? fmt(settled.change) : '' };
    displayRef.current.last = msg;
    try { displayRef.current.ch?.postMessage(msg); } catch { /* closed */ }
  }, [cart, disc, due, tendered, ptype, change, done, db.settings.name, settled?.tendered]); // eslint-disable-line react-hooks/exhaustive-deps
  const openDisplay = () => window.open(location.pathname + '#/display', 'rxpos-display', 'popup,width=1024,height=720');
  const customer = db.customers.find((c: any) => c.id === customerId);
  const items = cart.reduce((a: any, l: any) => a + l.qty, 0);

  const branchName = db.branches.find((b: any) => b.id === branchId)?.name || 'this branch';
  // screen readers hear the sale's total once the cashier pauses (500 ms), not at every key or scan
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSpoken(cart.length ? `Sale total ${fmt(total)}, ${items} item${items === 1 ? '' : 's'}` : ''), 500);
    return () => clearTimeout(t);
  }, [total, items, cart.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- sales on hold: serve the next customer while one is still deciding, then switch back ----
  const snapshot = () => ({ id: uid(), at: now(), cart, customerId, discount, payment, tendered, insKey, memberNo, ...(payment === SPLIT ? { parts } : {}), ...(desk ? { desk } : {}) });
  function loadSale(x: any) {
    cdRef.current = null; rxRef.current = null; safetyRef.current = null; recoverRef.current = null;
    holdDesk(x.desk || null); setPayOk(null);
    // a token is paid exactly as the dispenser sent it (what they checked comes with it); the stock is checked at Charge
    if (x.desk) { cdRef.current = x.desk.data?.cd || null; safetyRef.current = x.desk.data?.safety || null; }
    // stock may have moved while the sale was on hold: each line's limit is today's stock
    putCart(x.desk ? x.cart : (x.cart || []).map((l: any) => { const p = catalog.find((y) => y.id === l.id); return p ? { ...l, max: p.stock, qty: Math.min(l.qty, Math.max(1, p.stock)) } : l; })); setCustomerId(x.customerId || 'walk-in'); putDiscount(x.discount || 0);
    setPayment(methods.some((m: any) => m.name === x.payment) || (x.payment === SPLIT && x.parts?.length) ? x.payment : methods[0]?.name || 'Cash'); setTendered(x.tendered || ''); setPicked(new Set<any>()); setCursor(-1);
    setParts(x.payment === SPLIT && Array.isArray(x.parts) ? x.parts.filter((p: any) => methods.some((m: any) => m.name === p.method)) : []);
    setInsKey(x.insKey || ''); setMemberNo(x.memberNo || '');
    setUsePts(0); setVoucher(null); // points and vouchers are taken when the sale is charged, never held
  }
  const clearSale = () => loadSale({});
  // ---- cashier desk: a token opened here to be paid, or sent back ----
  const payToken = async (t: any) => {
    if (desk?.id === t.id) return;
    if (desk) return void deskLocked();
    if ((t.mode || 'retail') !== mode) return navigate(t.mode === 'wholesale' ? '/pos/wholesale' : '/pos', { state: { deskToken: t.id } });
    if (cart.length) { try { await changeHeld([], [snapshot()]); } catch { return; } }
    if (!(await deskDo.take(t))) return;
    loadSale({ ...t.data, desk: t, payment: '', tendered: '' });
    if (narrow) setSheet(true);
    focusSearch();
  };
  const sendBack = async () => {
    const why = await askText({ title: `Send ${desk.token} back?`, message: `${desk.userName} can then change it or cancel it. Say why, e.g. "customer wants fewer tablets".`, confirmText: 'Send back', minLength: 0 });
    if (why == null) return;
    const t = desk;
    if (!deskAt.sales.has(t.id) && !(await deskDo.sendBack(t, why))) return;
    clearSale(); focusSearch();
    toast(`${t.token} sent back to ${t.userName}`);
  };
  /** the token on this till may still be paid: '' or why not */
  const tokenGone = (t: any) => {
    const sale = deskAt.sales.get(String(t.id)), now1 = (db.drafts || []).find((d: any) => d.id === t.id);
    if (sale) return `Token ${t.token} is already paid (${sale.number}).`;
    if (recoverRef.current) return ''; // the customer's Mobile Money has arrived: it is recorded whatever became of the token
    if (!deskAt.on || !now1 || now1.status !== 'waiting' || isExpired(now1)) return `Token ${t.token} was taken back, sent back or ran out. The dispenser must send it again.`;
    return '';
  };
  const sendToCashier = async () => {
    const t = await deskDo.send({ ...snapshot(), payment: '', tendered: '', parts: undefined, cd: cart.some(isCd) ? cdRef.current : null, safety: safetyRef.current, ...(location.state?.proforma?.id ? { proformaId: location.state.proforma.id } : {}) },
      { mode, total, customerName: customer && customer.id !== 'walk-in' ? customer.name : '' });
    if (!t) return;
    if (location.state) navigate(location.pathname, { replace: true, state: null });
    setSheet(false); clearSale(); setDeskSlip(t);
  };
  useEffect(() => { setPayOk(null); }, [cart, discount]); // approved for the sale the manager saw: a changed one is asked again
  // from the Cashier desk page: a token to pay, or one its dispenser took back to change
  useEffect(() => {
    const { deskToken, deskEdit } = location.state || {};
    if (!deskToken && !deskEdit) return;
    navigate(location.pathname, { replace: true, state: null });
    const t = deskToken && deskAt.waiting.find((x: any) => x.id === deskToken);
    if (t && mayPay) payToken(t);
    else if (deskToken) toast('That token is no longer waiting', 'warn');
    else if (cart.length) changeHeld([], [{ ...deskEdit.data, id: uid() }]).then(() => toast(`${deskEdit.token} is on hold above the sale`, 'info'), () => {});
    else loadSale(deskEdit.data);
  }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const holdSale = async () => {
    if (deskLocked()) return;
    if (training) return toast('Training mode: sales are not held. Turn training off to hold a real sale.', 'info');
    if (!cart.length) return toast('Nothing to hold: the sale is empty', 'info');
    const snap = snapshot();
    try { await changeHeld([], [snap]); } catch { return; }
    clearSale(); focusSearch();
    toast('Sale on hold. Tap it above the sale to carry on (also in Sales History → Held sales).', 'info', { action: { label: 'Print a slip', run: () => setSlip({ ...snap, code: slipCode(snap.id) }) } });
  };
  // a slip from another counter: its code opens that held sale here (whoever held it), with today's stock
  const openSlip = async (code: any) => {
    if (deskLocked()) return;
    const d = draftBySlip(db, code, branchId);
    if (!d || (d.mode || 'retail') !== mode) { toast(d ? `Slip ${code} is a ${d.mode} sale: open it on the ${d.mode} till` : `No sale on hold here has the slip ${code} (already paid, or held at another branch?)`, 'warn'); return; }
    try { await changeHeld([d.id], cart.length ? [snapshot()] : []); } catch { return; }
    loadSale(d.data); focusSearch();
    toast(`Slip ${code} opened: ${d.userName ? `held by ${d.userName}, ` : ''}check the items and charge it`, 'success');
  };
  const [slip, setSlip] = useState<any>(null);
  const resumeSale = async (id: any) => {
    const x = held.find((h: any) => h.id === id);
    if (!x || deskLocked()) return;
    try { await changeHeld([id], cart.length ? [snapshot()] : []); } catch { return; }
    loadSale(x); focusSearch();
  };
  // Alt+→ / Alt+←: go round the held sales (the current one goes on hold in its place)
  const cycleSale = async (dir: any) => {
    if (!held.length || deskLocked()) return;
    const x = dir > 0 ? held[0] : held[held.length - 1];
    try { await changeHeld([x.id], cart.length ? [snapshot()] : [], dir < 0); } catch { return; }
    loadSale(x); focusSearch();
  };
  const heldLabel = (h: any) => {
    if (h.label) return h.label; // a name given to it (RxPos Pro: "Lady in blue")
    const c = db.customers.find((x: any) => x.id === h.customerId);
    return c && c.id !== 'walk-in' ? c.name.split(/\s+/)[0] : h.cart[0]?.name.split(/\s+/).slice(0, 2).join(' ') || 'Sale';
  };
  // RxPos Pro: name a held sale so anyone can find it ("Lady in blue"); double-click its tab or use the pencil
  const nameHeld = async (h: any) => {
    const label = await askText({ title: 'Name this held sale', message: 'A short name anyone at the counter will recognise, e.g. "Lady in blue". Leave it empty for the usual name.', defaultValue: h.label || '', maxLength: 40 });
    if (label == null) return;
    update((d: any) => { const x = d.drafts.find((r: any) => r.id === h.id); if (x) put(d, 'drafts', { ...x, title: label.trim() || x.title, data: { ...x.data, label: label.trim() || undefined } }); }).catch((e: any) => toast(e.message, 'error'));
  };
  const heldTotal = (h: any) => h.cart.reduce((a: any, l: any) => a + l.price * l.qty, 0) - (Number(h.discount) || 0);
  // Rx / controlled status comes from the medicine as it is now (a line may have been rung up before it was changed)
  const isRx = (l: any) => !!(catalog.find((p) => p.id === l.id)?.rx ?? l.rx);
  const isCd = (l: any) => !!(l.kit ? l.controlled || l.kit.components.some((c: any) => prodById.get(c.productId)?.controlled) : products.find((p: any) => p.id === l.id)?.controlled ?? l.controlled);
  const lineAt = cursor >= 0 && cursor < cart.length ? cart[cursor] : cart[cart.length - 1];
  // ---- wide screens (1280px+): the client panel on the left, with the quick actions ----
  const [custQ, setCustQ] = useState('');
  const [custFind, setCustFind] = useState('');
  useEffect(() => { const t = setTimeout(() => setCustFind(custQ.trim().toLowerCase()), 150); return () => clearTimeout(t); }, [custQ]); // 150 ms debounce
  const custRef = useRef<any>(null), discRef = useRef<any>(null);
  const custMatches = useMemo(() => {
    if (!custFind) return [];
    const digits = custFind.replace(/\D/g, '');
    return db.customers.filter((c: any) => c.id !== 'walk-in' && (String(c.name || '').toLowerCase().includes(custFind) || (digits.length >= 3 && String(c.phone || '').replace(/\D/g, '').includes(digits)))).slice(0, 8);
  }, [custFind, db.customers]);
  // badges: a loyal (regular) client, what they owe or have in credit, else a standard account
  const custBadges = useMemo(() => {
    if (!customer || customer.id === 'walk-in') return [{ k: 'std', text: 'Walk-in · standard' }];
    const visits = db.sales.filter((x: any) => x.customerId === customer.id && x.status !== 'refunded').length;
    const owes = customerBalance(db, customer.id);
    const out = [];
    if (visits >= LOYAL_VISITS) out.push({ k: 'loyal', text: `Loyalty member · ${visits} visits` });
    if (loyaltyOf(db.settings).on) { const pts = customerPoints(db, customer.id); if (pts > 0) out.push({ k: 'loyal', text: `${pts.toLocaleString()} points` }); }
    if (owes > 0.5) out.push({ k: 'credit', text: `Balance due ${fmt(owes)}` });
    else if (owes < -0.5) out.push({ k: 'credit', text: `Store credit ${fmt(-owes)}` });
    if (!out.length) out.push({ k: 'std', text: `Standard account${visits ? ` · ${visits} visit${visits === 1 ? '' : 's'}` : ''}` });
    return out;
  }, [customer, db]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastSale = useMemo(() => db.sales.filter((x: any) => (x.branchId || 'main') === (branchId || 'main')).reduce((b: any, x: any) => (!b || String(x.date) > String(b.date) ? x : b), null), [db.sales, branchId]);
  const focusDiscount = () => { const i = discRef.current; if (i) { i.focus(); i.select(); } };
  const printLast = () => (lastSale ? setDone({ ...lastSale, reprint: true }) : toast('No sale at this branch yet', 'warn'));
  const pickCustomer = (id: any) => { setCustomerId(id); setCustQ(''); focusSearch(); };
  // ---- 1.42 (review item 3): one till on every device, the Standard layout fitting itself to the screen. The Classic and
  // Advanced layouts are retired so staff moving between tills see the same screen; the only choice left is the
  // size, Comfortable or Compact (This device's density setting, data-density on <html>) ----
  const useAdvancedLayout = false;
  const [compact, setCompact] = useState(() => !!deviceSettings().compactTables);
  // 1.54: the till starts with what every sale needs; More shows the rest (Proforma, Split pay, each line's label and
  // drug information) and stays open on this device until Fewer is pressed. The keys (F10…) work either way.
  const [more, setMore] = useState(() => !!deviceSettings().tillMore);
  useEffect(() => onDevice((d: any) => { setCompact(!!d.compactTables); setMore(!!d.tillMore); }), []);
  const resizable = !narrow && !useAdvancedLayout; // the panels are sized by dragging in Classic and Standard
  const [omni, setOmni] = useState(false);
  // a line that was just added or changed pulses briefly
  const [pulse, setPulse] = useState<any>({});
  const lastCart = useRef(new Map<any, any>());
  useEffect(() => {
    const before = lastCart.current, now2 = new Map<any, any>(cart.map((l: any) => [l.id, `${l.qty}|${l.price}|${l.pack?.name || ''}`]));
    const changed = [...now2].filter(([id, v]) => before.get(id) !== v).map(([id]) => id);
    lastCart.current = now2;
    if (!changed.length) return undefined; // (only Advanced UI and the Midnight Pro theme show the pulse)
    setPulse((p: any) => { const n = { ...p }; for (const id of changed) n[id] = (p[id] || 0) + 1; return n; });
    const t = setTimeout(() => setPulse((p: any) => { const n = { ...p }; for (const id of changed) delete n[id]; return n; }), 700);
    return () => clearTimeout(t);
  }, [cart]);
  // Command bar (Advanced, Ctrl+K): "+qty 2", "-qty 2", "qty 2 5", "void 2", "disc 2 10" (10% off line 2), "disc 10" (10% off the sale), "hold", "pay"; anything else finds a medicine
  const runCommand = (text: any) => {
    const t = text.trim().toLowerCase().replace(/\s+/g, ' ');
    const rowOf = (n: any) => { const i = Number(n) - 1; return Number.isInteger(i) && i >= 0 && i < cart.length ? cart[i] : null; };
    let m;
    if ((m = t.match(/^([+-])\s?qty (\d+)(?: (\d+))?$/))) {
      const l = rowOf(m[2]); if (!l) return `There is no line ${m[2]}`;
      const by = Number(m[3] || 1) * (m[1] === '+' ? 1 : -1), now1 = l.qty / stepOf(l);
      if (now1 + by <= 0) { removeLines([l.id]); return `Line ${m[2]} removed`; }
      setCount(l, now1 + by); setCursor(cart.indexOf(l)); return null;
    }
    if ((m = t.match(/^qty (\d+) (\d+)$/))) { const l = rowOf(m[1]); if (!l) return `There is no line ${m[1]}`; setCount(l, Number(m[2])); setCursor(cart.indexOf(l)); return null; }
    if ((m = t.match(/^void (\d+)$/))) { const l = rowOf(m[1]); if (!l) return `There is no line ${m[1]}`; removeLines([l.id]); setCursor(-1); return null; }
    if ((m = t.match(/^disc (\d+) (\d+(?:\.\d+)?)%?$/))) {
      const l = rowOf(m[1]), pct = Number(m[2]); if (!l) return `There is no line ${m[1]}`;
      if (!can('pos.price_edit')) return 'You are not allowed to change prices';
      if (!(pct > 0 && pct < 100)) return 'A discount is between 1 and 99%';
      const f = 1 - pct / 100;
      setLine(l.id, { price: round(l.price * f, 2), ...(l.pack ? { pack: { ...l.pack, price: round(l.pack.price * f, money) } } : {}) }); setCursor(cart.indexOf(l)); return null;
    }
    if ((m = t.match(/^disc (\d+(?:\.\d+)?)%?$/))) { if (!can('pos.discount')) return 'You are not allowed to give discounts'; const pct = Number(m[1]); if (!(pct > 0 && pct < 100)) return 'A discount is between 1 and 99%'; setDiscount(String(round(subtotal * pct / 100, money))); return null; }
    if (t === 'hold') { holdSale(); return null; }
    if (t === 'pay' || t === 'checkout' || t === 'charge') { setOmni(false); checkout(); return null; }
    return 'Not a command. Try +qty 2, -qty 2, qty 2 5, void 2, disc 2 10, disc 10, hold or pay';
  };

  /** a kit line's medicines and the other lines together must be in stock: the first one short, in words ('' = fine) */
  const basketShort = () => {
    const kitIds = new Set<any>(cart.filter((l: any) => l.kit).flatMap((l: any) => l.kit.components.map((c: any) => c.productId)));
    const expiredOk = new Set<any>(cart.filter((l: any) => !l.kit && l.allowExpired).map((l: any) => l.id));
    for (const [pid, need] of basketDemand(cart)) {
      if ((!kitIds.has(pid) && !deskAt.on) || expiredOk.has(pid)) continue; // with the desk on, others' tokens may have reserved a line's stock since
      const have = sellable(pid);
      if (need > have + 1e-9) return `${prodById.get(pid)?.name || 'A medicine'}: this sale needs ${need} (kits included) but only ${have} can be sold${reserved.has(String(pid)) ? ` (${reserved.get(String(pid))} kept for customers at the cashier)` : ''}`;
    }
    return '';
  };
  const checkout = async (toDesk?: any) => {
    if (!cart.length) return;
    // 2026-12 audit: a quantity box left empty is asked about, never guessed
    const blank = document.querySelector<any>('.pos-cart .qty input[data-empty]');
    if (blank) { blank.focus(); return toast('Type the quantity first', 'warn'); }
    const send = toDesk === true || mustSend; // the sale goes to the cashier: no money is taken here
    if (desk) {
      const gone = !mayPay ? 'Your role does not accept payments.' : tokenGone(desk);
      if (gone) { toast(gone, 'error'); if (!recoverRef.current) clearSale(); return; }
    }
    // the owner's rule (16 Dec 2026): never a sale outside a shift. No shift open: start one here (with the float), then
    // the sale goes on; not started, nothing is sold. Training sales are never saved, so they need none.
    if (!training && !send && needsShiftToSell(db, user, branchId, features)) {
      const float = await askText({ title: 'Start your shift to sell', message: 'Every sale belongs to a shift, so the cash can be counted at the end. Type the cash already in the drawer (the float), or leave it empty for none.', type: 'number', placeholder: 'Opening float (cash in the drawer)', confirmText: 'Start shift and charge', cancelText: 'Not now', minLength: 0 });
      if (float == null) return toast('No sale without a shift: start your shift to charge.', 'warn');
      await startShift(update, user, branchId, float, fmt);
      toast('Shift started');
    }
    if (!desk) safetyRef.current = null; // acknowledged again at every checkout, for the basket and client as they are now
    // recommendation 5: a kit whose warning must be given: the cashier ticks it on the line before charging
    const unticked = cart.find((l: any) => l.kit?.ack && !l.acked);
    if (unticked) return toast(`${unticked.name}: tick that the client was given the warning before charging`, 'warn');
    const short = basketShort();
    if (short) return toast(short, 'error');
    const credit = !send && (ptype === 'credit' || (ptype === 'split' && settled.credit > 0));
    if (!send) {
    if (ptype === 'split' && !settled.ok) return toast(settled.error, 'error');
    if (credit && customerId === 'walk-in') return toast('Select a registered customer for a credit sale', 'warn');
    }
    if (capture === 'required' && customerId === 'walk-in') return toast('Choose or add the client for this sale', 'warn');
    if (!send && insured && customerId === 'walk-in') return toast('Choose the insured client for this sale', 'warn');
    if (!send && insured && !memberNo.trim()) return toast(`Enter the client's ${insured.insurer.name} member number`, 'warn');
    if (!send && ptype === 'cash' && tendered !== '' && change < 0) return toast(`Amount tendered is less than ${split ? 'the client pays' : 'the total'}`, 'error');
    // 2026-12 audit: no cash amount typed. The pharmacy may require it, and a large sale is asked about once (a slip in a
    // quantity shows here). Cancel has the focus: an Enter from a scanner must not confirm it.
    if (!send && ptype === 'cash' && tendered === '' && due > 0) {
      if (db.settings.cashRequired) { document.querySelector<any>('.tender-row input')?.focus(); return toast('Type the cash the customer gave', 'warn'); }
      if (largeCash(due, db.settings) && !(await ask({ title: `Take ${fmt(due)} in cash?`, message: `This is a large cash sale: ${cart.length} line${cart.length === 1 ? '' : 's'}, ${cart.reduce((a: number, l: any) => a + l.qty / stepOf(l), 0).toLocaleString()} items. Check the quantities before you charge.`, confirmText: 'Cash received', focusCancel: true }))) return;
    }
    if (!desk) { // a token's discount, prescriptions and warnings were checked by its dispenser
    // step 20: the role's discount ceiling (a proforma's discount was set by whoever made the quotation)
    const maxDisc = maxDiscountOf(db, user.role);
    if (maxDisc != null && disc > 0 && subtotal > 0 && !location.state?.proforma && (disc / subtotal) * 100 > maxDisc + 1e-9)
      return toast(`Your role may give at most ${maxDisc}% discount (${fmt(Math.floor((subtotal * maxDisc) / 100))} on this sale)`, 'error');
    // controlled drugs: patient, prescriber and prescription go in the register (asked once per sale)
    if (cart.some(isCd) && !cdRef.current) {
      const c = customer && customer.id !== 'walk-in' ? customer : null;
      const rx = rxRef.current;
      return setCdForm({ toDesk: send, patient: rx?.patient || c?.name || '', idNo: c?.phone || '', prescriber: rx?.prescriber || '', prescriberReg: '', rxNo: '' });
    }
    // Cancel has the focus: an Enter from a barcode scanner must not confirm a prescription nobody checked
    if (cart.some(isRx) && !cart.some(isCd) && !(await ask({ title: 'Prescription-only medicine', message: 'Confirm that a valid prescription has been checked for the Rx items in this sale.', confirmText: 'Prescription verified', focusCancel: true }))) return;
    // clinical safety (src/clinical.ts): a major allergy or interaction is charged only once the pharmacist has
    // acknowledged it with a reason, which goes in the audit log (as for expired stock)
    const safety = safetyCheck(cart, products, customer && customer.id !== 'walk-in' ? customer : null);
    if (safety.level === 'major') {
      const major = safety.findings.filter((f) => f.level === 'major').map((f) => f.text);
      if (!(await ask({ title: 'Major allergy or interaction', message: major.join('\n') + '\n\nSell anyway?', confirmText: 'Sell anyway', danger: true }))) return;
      const reason = await askText({ title: 'Why sell despite the warning?', message: 'This is written to the audit log with the sale.', confirmText: 'Confirm', minLength: 3 });
      if (!reason) return;
      safetyRef.current = { findings: major, reason };
    }
    }
    if (send) return sendToCashier();
    // step 8: a credit sale over the client's limit: Finance roles go on; others give a reason (audited, flagged)
    let creditOver = null;
    if (credit) {
      const over = overLimit({ limit: customer?.creditLimit, owed: customerBalance(db, customerId), total: due, tendered: ptype === 'split' ? settled.paid : tendered });
      if (over && can('finance')) creditOver = { ...over, finance: true };
      else if (over) {
        const reason = await askText({ title: 'Over the credit limit', message: `${customer.name} owes ${fmt(over.owed)}. This sale adds ${fmt(over.adds)} on credit, over the limit of ${fmt(over.limit)}. Why sell on credit anyway? The reason is recorded in the audit log and the owner is told.`, confirmText: 'Sell on credit', minLength: 3 });
        if (!reason) return;
        creditOver = { ...over, reason };
      }
    }
    if (ptype === 'momo' && due > 0 && !training && recoverRef.current) return recordRecovered(creditOver);
    if (ptype === 'momo' && due > 0 && !training) { // training never asks a real phone to pay
      const phone = normalizePhone(customer?.phone || '');
      if (syncCfg.url && navigator.onLine) cloudConfig(syncCfg).then(setPayCfg).catch(() => setPayCfg({}));
      return setMomo({ phone: customer?.phone || '', network: phone ? guessNetwork(phone) : 'mtn', stage: 'enter', ref: '', manualRef: '' });
    }
    finalize(creditOver ? { creditOver } : {});
  };

  // 1.6 a sale is only "complete" once it is saved on the device (sale, stock movements, audit and the note to send it
  // to the cloud, in one transaction); a second press while it is being saved is ignored
  const saving = useRef(false);
  // URA EFRIS: an automatic print waits (at most 15 s) for the fiscal number, so the slip carries FDN and QR; offline it
  // prints at once and says the fiscal receipt is pending (reprint it later from Sales)
  const dbRef = useRef(db);
  dbRef.current = db;
  const printWhenFiscal = (sale: any, opts: any) => {
    const go = () => printReceiptNow(sale, opts);
    if (!efrisOn(db.settings) || !navigator.onLine) return setTimeout(go, 350);
    const until = Date.now() + 15000;
    const tick = () => (dbRef.current.fiscal?.some((f: any) => f.id === sale.id) || Date.now() > until ? go() : setTimeout(tick, 500));
    setTimeout(tick, 350);
  };
  // Returns true once the sale is saved, false when it was not (the basket is then kept)
  const finalize = async (extra: Record<string, any> = {}): Promise<any> => {
    if (saving.current) return false;
    if (mustSend) { toast('Payments go to the cashier: send this sale there.', 'error'); return false; }
    const credit = ptype === 'credit';
    const paid = ptype === 'split' ? settled.paid : credit ? Math.min(Number(tendered) || 0, due) : due;
    // Split each line across batches, earliest expiry first. What one line takes from a batch is not offered to the next
    // (a kit and a plain line, or two kits, may share a medicine).
    const used = new Map<any, any>();
    const batchCostById = new Map<any, any>(db.batches.map((b: any) => [b.id, b.cost]));
    const take = (pid: any, qty: any, opts: any, prefer?: any) => {
      const list = preferFirst(batchesOf(pid), prefer).map((b) => ({ ...b, qty: b.qty - (used.get(b.id) || 0) }));
      const alloc = allocate(list, qty, opts).map(({ batchId, qty: q, batch, expiry }) => ({ batchId, qty: q, batch, expiry }));
      for (const a of alloc) if (a.batchId) used.set(a.batchId, (used.get(a.batchId) || 0) + a.qty);
      return alloc;
    };
    const items = cart.map((l: any, k: any) => ({ ...l, controlled: isCd(l), taxCategory: vat.lines[k].taxCategory, tax: vat.lines[k].tax })).map(({ id, name, price, cost, qty, allowExpired, directions, controlled, pack, preferBatch, clearance, kit, acked, taxCategory, tax: lineTax }: any) => ({ taxCategory, tax: lineTax, ...(kit ? {
      // a kit: one line on the receipt; its medicines leave stock from their own batches (src/kits.ts)
      id, name, price: Number(price), cost, qty, ...(controlled ? { controlled: true } : {}), alloc: [],
      kit: { icon: kit.icon, color: kit.color, ...(kit.ack ? { warning: kit.warning, acked: !!acked } : {}), services: kit.services || [],
        components: kit.components.map((c: any) => ({ id: c.productId, name: c.name, per: c.qty, qty: c.qty * qty, cost: c.cost, ...(c.swappedFrom ? { swappedFrom: c.swappedFrom, swappedFromName: c.swappedFromName } : {}), alloc: take(c.productId, c.qty * qty, {}) })) },
    } : {
      id, name, price: Number(price), cost, qty, ...(directions ? { directions } : {}), ...(controlled ? { controlled: true } : {}),
      ...(clearance ? { clearance: { pct: clearance.pct, by: clearance.by } } : {}),
      ...(pack ? { pack: { name: pack.name, size: pack.size, count: qty / pack.size, price: Number(price) * pack.size } } : {}),
      alloc: take(id, qty, { allowExpired }, preferBatch),
    }) })).map((i: any) => (i.kit ? i : { ...i, cost: allocCost(i.alloc, (bid) => batchCostById.get(bid), i.cost) })); // each batch at its own delivery's cost
    const pfId = desk ? desk.data?.proformaId : location.state?.proforma?.id;
    const sale: Record<string, any> = {
      id: uid(), number: '', date: now(), type: mode, branchId, // numbered in the commit below (step 7)
      items, subtotal, discount: disc, tax, taxRate: Number(db.settings.taxRate) || 0, taxBreakdown: vat.breakdown, total, payment, paid,
      tendered: ptype === 'cash' ? Number(tendered) || due : ptype === 'split' ? settled.tendered : paid,
      // a split sale: each part into its own account (src/tenders.ts); the sale's own account is its first part's
      ...(ptype === 'split' ? { payments: settled.payments, bankId: settled.payments.find((p: any) => p.bankId)?.bankId || CASH }
        : { bankId: ptype === 'cash' || credit ? CASH : db.settings.nonCashBankId || CASH }),
      customerId, customerName: customer?.name || 'Walk-in Customer', cashier: user.name, status: 'completed', ...(pfId ? { proformaId: pfId } : {}),
      ...(desk ? { desk: { id: desk.id, token: desk.token, till: desk.till, by: desk.userName, byId: desk.userId, sentAt: desk.sentAt } } : {}), ...(payOk ? { payApproval: payOk } : {}), ...(cart.some(isCd) && cdRef.current ? { controlled: cdRef.current } : {}), ...(cart.some((l: any) => l.allowExpired) ? { expiredOverride: true } : {}),
      ...(split ? { insurance: { insurerId: insured.insurer.id, insurer: insured.insurer.name, schemeId: insured.scheme.id, scheme: insured.scheme.name, memberNo: memberNo.trim(), share: split.insurer } } : {}), ...extra,
      ...(rew.total > 0 ? { rewards: { ...(rew.points ? { points: rew.points, pointsValue: rew.pointsValue } : {}), ...(voucher && rew.voucherValue ? { voucherId: voucher.id, voucherCode: voucher.code, voucherValue: rew.voucherValue } : {}) } } : {}),
      ...(earns > 0 ? { pointsEarned: earns } : {}), ...(isMember && loyalty.on && (earns || rew.points || ptsBalance) ? { pointsBalance: ptsBalance - rew.points + earns } : {}),
    };
    const expiredLines = cart.filter((l: any) => l.allowExpired); // 1.6
    const safetyAck = safetyRef.current;
    if (training) {
      // nothing is written: no sale, no stock movement, no cash, no audit, nothing to sync. The practice receipt says so.
      let n = 1;
      try { const list = JSON.parse(localStorage.getItem('rxpos-training-sales') || '[]'); n = list.length + 1; localStorage.setItem('rxpos-training-sales', JSON.stringify([...list.slice(-19), { at: sale.date, total: sale.total, items: sale.items.length, by: user.name }])); } catch { /* storage blocked: still practice */ }
      setDone({ ...sale, number: 'TRAINING-' + n, training: true });
      setSheet(false);
      clearSale();
      return true;
    }
    saving.current = true;
    try {
    await update((d: any) => {
      if (desk && (d.sales || []).some((x: any) => x.desk?.id === desk.id && !x.returnOf)) throw new Error(`Token ${desk.token} has just been paid at another till.`);
      sale.number = numberFor(d, 'R'); // saved with the sale: never repeats, even offline
      // the voucher as it is now on this device: another till may have used it since it was entered
      if (sale.rewards?.voucherId) {
        const v = (d.vouchers || []).find((x: any) => x.id === sale.rewards.voucherId);
        const ok = v ? checkVoucher([v], v.code, today()) : { ok: false, error: 'The voucher is no longer there' };
        if (!ok.ok) throw new Error(ok.error + '. Remove it from the sale and charge again.');
        put(d, 'vouchers', { ...v, usedAt: sale.date, usedSaleId: sale.id, usedNumber: sale.number, usedBy: user.name });
      }
      put(d, 'sales', sale);
      for (const a of items.flatMap(stockParts)) move(d, { productId: a.productId, qty: -a.qty, type: 'Sale', ref: sale.number, user: user.name, batchId: a.batchId, branchId });
      // kits: the warning given (recommendation 5) and any medicine swapped for this sale (recommendation 3)
      for (const i of items.filter((x: any) => x.kit)) {
        if (i.kit.acked) audit(d, user, 'Kit warning given', `${sale.number}: ${i.name}: ${i.kit.warning}`, branchId);
        const sw = i.kit.components.filter((c: any) => c.swappedFrom);
        if (sw.length) audit(d, user, 'Kit item swapped', `${sale.number}: ${i.name}: ${sw.map((c: any) => `${c.name} instead of ${c.swappedFromName}`).join(', ')}`, branchId);
      }
      if (desk) {
        const t = (d.drafts || []).find((x: any) => x.id === desk.id);
        if (t) put(d, 'drafts', { ...t, status: 'paid', taking: null, saleId: sale.id, saleNumber: sale.number, paidBy: user.name, paidAt: sale.date });
        audit(d, user, 'Token paid', `${sale.number}: token ${desk.token} from ${desk.userName}, ${fmt(sale.total)}`, branchId);
      }
      if (payOk) audit(d, user, 'Payment without the cashier', `${sale.number}: ${fmt(sale.total)}, approved by ${payOk.by}`, branchId);
      const pf = pfId && d.proformas.find((x: any) => x.id === pfId);
      if (pf) put(d, 'proformas', { ...pf, status: 'Converted', saleNumber: sale.number });
      if (disc > 0) audit(d, user, 'Discount given', `${sale.number}: ${fmt(disc)}${desk ? `, by ${desk.userName}` : ''}`, branchId);
      if (sale.rewards?.points) audit(d, user, 'Loyalty points spent', `${sale.number}: ${sale.customerName}, ${sale.rewards.points} points = ${fmt(sale.rewards.pointsValue)}`, branchId);
      if (sale.rewards?.voucherId) audit(d, user, 'Voucher used', `${sale.number}: ${sale.rewards.voucherCode}, ${fmt(sale.rewards.voucherValue)}`, branchId);
      if (sale.creditOver) audit(d, user, 'Credit limit exceeded', `${sale.number}: ${sale.customerName} owed ${fmt(sale.creditOver.owed)}, + ${fmt(sale.creditOver.adds)} on credit, limit ${fmt(sale.creditOver.limit)}${sale.creditOver.reason ? ' · ' + sale.creditOver.reason : ''}`, branchId);
      // 1.6 an expired-stock sale is recorded in the audit log, with the pharmacist's reason per medicine
      if (expiredLines.length) audit(d, user, 'Expired stock sold', `${sale.number}: ${expiredLines.map((l: any) => `${l.name} (${l.expiredReason || 'no reason given'})`).join('; ')}`, branchId);
      const offers = cart.filter((l: any) => l.clearance);
      if (offers.length) audit(d, user, 'Short-expiry offer given', `${sale.number}: ${offers.map((l: any) => `${l.name} ${l.clearance.pct}% off (${fmt(l.clearance.was)} → ${fmt(l.price)} each, by ${l.clearance.by})`).join('; ')}`, branchId);
      if (safetyAck) audit(d, user, 'Clinical warning overridden', `${sale.number}: ${safetyAck.findings.join('; ')} · ${safetyAck.reason}${desk ? ` (${desk.userName})` : ''}`, branchId);
    });
    } catch (e: any) {
      // nothing was kept: the basket stays as it is so the sale can be charged again
      toast(`The sale was NOT recorded. ${e.message}`, 'error');
      return false;
    } finally { saving.current = false; }
    // the router's state, not only the browser's: a proforma left in it would be converted again by the next sale
    if (location.state) navigate(location.pathname, { replace: true, state: null });
    setDone(sale);
    // RxPos Pro: a quiet note when this sale took a medicine down to its reorder level (it is on the reorder list now)
    const reached = (sale.items || []).map((it: any) => { const p = products.find((x: any) => x.id === it.id); return p && p.reorder > 0 && p.stock > p.reorder && p.stock - it.qty <= p.reorder ? p : null; }).filter(Boolean);
    if (reached.length && can('stock.receive') && features.reorder !== false) setTimeout(() => toast(`${reached.map((p: any) => p.name).join(', ')} ${reached.length === 1 ? 'is' : 'are'} now at the reorder level: on the reorder list.`, 'warn', { action: { label: 'Open the list', run: () => navigate('/reorder') } }), 600);
    setMomo(null);
    setSheet(false);
    clearSale();
    if (efrisOn(db.settings)) kickEfris(); // URA EFRIS: the receipt gets its fiscal number (src/efrisqueue.tsx)
    // the receipt straight to the thermal printer (This device → Receipt printer), and the cash drawer opens on a cash sale
    const cash = ptype === 'cash';
    if (db.settings.autoPrint) printWhenFiscal(sale, { cash });
    else if (cash) openDrawer().catch((e) => toast(`Cash drawer: ${e.message}`, 'warn'));
    return sale; // saved (truthy): its id and number link a Mobile Money payment to it
  };

  // ---- 2026-11-26: Mobile Money received but not recorded (the till closed after the customer approved) ----
  // The cloud keeps every request (worker/payments.ts). Every 2 minutes the till asks for payments received with no
  // sale: one this device already saved is linked to its sale; the rest are shown, and a person records the sale from
  // the saved basket or marks the payment handled. One payment, one sale: the cloud refuses a second link.
  const [unrec, setUnrec] = useState<any>([]);
  const [unrecOpen, setUnrecOpen] = useState(false);
  const recoverRef = useRef<any>(null); // the received payment the loaded basket is being recorded against
  const linksKey = `rxpos-pay-links:${syncCfg.tenant || 'device'}`;
  const queuedLinks = () => { try { return JSON.parse(localStorage.getItem(linksKey) as string) || []; } catch { return []; } };
  const saveLinks = (list: any) => { try { localStorage.setItem(linksKey, JSON.stringify(list.slice(-50))); } catch { /* storage blocked */ } };
  /** Tell the cloud which sale records a payment; kept on this device and sent again if the cloud can't be reached */
  const linkPayment = (l: any) => payLink(syncCfg, l).catch((e) => {
    if (e.status === 409) toast(`${e.message} Check Sales History for a second sale of the same payment.`, 'error');
    else if (!e.status || e.status >= 500) saveLinks([...queuedLinks().filter((x: any) => x.ref !== l.ref), l]);
  });
  const salesNow = useRef(db.sales); salesNow.current = db.sales;
  useEffect(() => {
    if (!syncCfg.url || training || !momoMethod) return undefined;
    let stop = false;
    const run = async () => {
      if (!navigator.onLine) return;
      const queued = queuedLinks();
      if (queued.length) {
        const left: any[] = [];
        for (const l of queued) await payLink(syncCfg, l).catch((e) => { if (!e.status || e.status >= 500) left.push(l); });
        saveLinks(left);
      }
      let r;
      try { r = await payOpen(syncCfg); } catch { return; } // offline, or a role that doesn't sell: nothing to show
      const left = [];
      for (const p of r.payments || []) {
        const s = (salesNow.current || []).find((x: any) => x.momo?.ref === p.ref && x.momo?.provider === p.provider);
        if (s) linkPayment({ provider: p.provider, ref: p.ref, saleId: s.id, saleNumber: s.number }); // recorded here, the link was lost
        else left.push(p);
      }
      if (!stop) setUnrec(left);
    };
    run();
    const t = setInterval(run, 120000);
    return () => { stop = true; clearInterval(t); };
  }, [syncCfg.url, syncCfg.key, training, momoMethod]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Load a received payment's basket on the till; Charge then records it against that payment (no second request) */
  const recoverPayment = (p: any) => {
    if (!mayPay) return toast('Only someone who accepts payments can record it: ask the cashier.', 'warn');
    if (cart.length) return toast('Finish or hold the sale on the till first.', 'warn');
    if (!p.basket?.cart?.length) return toast('This payment has no saved basket. Ring up the sale, or mark the payment handled.', 'warn');
    if ((p.basket.branchId && p.basket.branchId !== branchId) || (p.basket.mode && p.basket.mode !== mode)) toast(`This sale was rung up ${p.basket.mode && p.basket.mode !== mode ? `as ${p.basket.mode}` : 'at another branch'}. Check the basket before charging.`, 'warn');
    loadSale({ ...p.basket, payment: momoMethod, tendered: '' });
    recoverRef.current = { ...p, saleId: uid() };
    setUnrecOpen(false);
    toast(`Basket loaded for the ${fmt(p.amount)} payment. Check it, then Charge: the phone is not asked again.`, 'info');
  };
  const recordRecovered = async (creditOver: any) => {
    const rec = recoverRef.current;
    if (Math.round(due) !== Math.round(rec.amount)) return toast(`This sale comes to ${fmt(due)} but the payment received was ${fmt(rec.amount)}. Make the sale match the payment, or mark the payment handled instead.`, 'error');
    // claim the payment for this sale first: if another till already recorded it, nothing is saved here
    try { await payLink(syncCfg, { provider: rec.provider, ref: rec.ref, saleId: rec.saleId }); } catch (e: any) {
      if (e.status === 409) { recoverRef.current = null; setUnrec((u: any) => u.filter((x: any) => x.ref !== rec.ref)); }
      return toast(e.status ? e.message : `The cloud could not be reached to claim this payment: ${e.message}`, 'error');
    }
    const paid = { provider: rec.provider, phone: rec.phone, ref: rec.ref, txid: rec.txid || '', confirmed: true, recovered: true };
    const saved = await finalize({ ...(creditOver ? { creditOver } : {}), id: rec.saleId, momo: paid });
    if (!saved) return; // still claimed for this sale id: Charge again saves it
    linkPayment({ provider: rec.provider, ref: rec.ref, saleId: saved.id, saleNumber: saved.number });
    setUnrec((u: any) => u.filter((x: any) => x.ref !== rec.ref));
    update((d: any) => audit(d, user, 'Mobile Money payment recorded later', `${saved.number}: ${rec.provider === 'airtel' ? 'Airtel Money' : 'MTN MoMo'} ${fmt(rec.amount)} from ${rec.phone}, paid ${showDateTime(rec.createdAt)}${rec.txid ? ', transaction ' + rec.txid : ''}`, branchId)).catch(() => {});
  };
  const handledElsewhere = async (p: any) => {
    const note = await askText({ title: 'How was this payment handled?', message: `${fmt(p.amount)} from ${p.phone}. For example: refunded to the customer, or recorded by hand as sale R-…. This is kept with the payment and in the audit log.`, confirmText: 'Mark handled', minLength: 3 });
    if (!note) return;
    try { await payLink(syncCfg, { provider: p.provider, ref: p.ref, note }); } catch (e: any) { return toast(e.message, 'error'); }
    setUnrec((u: any) => u.filter((x: any) => x.ref !== p.ref));
    update((d: any) => audit(d, user, 'Mobile Money payment marked handled', `${p.provider === 'airtel' ? 'Airtel Money' : 'MTN MoMo'} ${fmt(p.amount)} from ${p.phone}${p.txid ? ', transaction ' + p.txid : ''}: ${note}`, branchId)).catch(() => {});
  };

  // Mobile Money: ask the customer's phone to approve the payment, then poll until approved/declined
  const pollRef = useRef(0);
  const settledRef = useRef(''); // the request already turned into a sale: the waiting loop and "Verify" may both see it
  /** What the network says about a request: true when that is final (paid and saved, or refused) */
  const settleMomo = async (s: any, { provider, phone, ref }: any) => {
    if (s.status === 'SUCCESSFUL') {
      if (settledRef.current === ref) return true;
      settledRef.current = ref;
      pollRef.current++; // the waiting loop has nothing left to do
      setMomo((m: any) => ({ ...m, stage: 'paid' }));
      toast('Mobile Money payment received');
      const paid = { provider, phone, ref, txid: s.txid || '', confirmed: true }; // confirmed by the network
      if (s.saleId) { setMomo((m: any) => ({ ...m, stage: 'enter', ref: '', sent: null, error: `This payment is already recorded as sale ${s.saleNumber || s.saleId} on another till.` })); return true; }
      // the customer has paid: if the sale could not be saved, keep the payment and offer to save it again,
      // never a second charge to the phone (the same sale id, so the payment links to one sale)
      const saleId = uid();
      const saved = await finalize({ id: saleId, momo: paid });
      if (!saved) setMomo((m: any) => ({ ...m, stage: 'unsaved', paid, saleId }));
      else linkPayment({ provider, ref, saleId, saleNumber: saved.number });
      return true;
    }
    if (s.status === 'FAILED') {
      pollRef.current++;
      setMomo((m: any) => ({ ...m, stage: 'enter', ref: '', sent: null, error: 'The customer declined or the payment failed' + (s.reason ? `: ${s.reason}` : '') }));
      return true;
    }
    return false;
  };
  /** One tap: ask the network again now, while waiting or after the wait ran out (the customer approved late) */
  const verifyMomo = async () => {
    const { ref, sent } = momo;
    if (!ref || !sent) return;
    setMomo((m: any) => ({ ...m, checking: true }));
    try {
      const { payment } = await payVerify(syncCfg, sent.provider, ref);
      if (payment.status === 'SUCCESSFUL' && Math.round(sent.amount) !== Math.round(due)) return setMomo((m: any) => ({ ...m, stage: 'enter', error: `${fmt(sent.amount)} was received, but this sale is now ${fmt(due)}. Close this and use the received payments list to record it.` }));
      if (!(await settleMomo(payment, { ...sent, ref }))) setMomo((m: any) => m && ({ ...m, checked: `Not approved yet (checked ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}).` }));
    } catch (e: any) {
      setMomo((m: any) => m && ({ ...m, checked: `Could not check: ${e.message}` }));
    } finally { setMomo((m: any) => m && ({ ...m, checking: false })); }
  };
  const sendMomo = async () => {
    const phone = normalizePhone(momo.phone);
    if (phone.length < 12) return toast('Enter the customer’s mobile money number', 'warn');
    setMomo((m: any) => ({ ...m, stage: 'waiting', error: '', ref: '', sent: null, checked: '' }));
    const run = ++pollRef.current;
    try {
      const reference = 'PP' + Date.now().toString(36).toUpperCase();
      // the basket goes with the request: if this till closes after the customer approves, the cloud still has the
      // payment and any till of the pharmacy can record this sale from it (worker/payments.ts)
      const { ref } = await payRequest(syncCfg, { provider: momo.network, phone, amount: due, reference, note: `${db.settings.name} payment`, basket: { ...snapshot(), branchId, mode }, deviceId: syncCfg.deviceId });
      setMomo((m: any) => ({ ...m, ref, sent: { provider: momo.network, phone, amount: due } }));
      for (let i = 0; i < 45 && run === pollRef.current; i++) {
        await new Promise((r) => setTimeout(r, 4000));
        if (run !== pollRef.current) return;
        const s = await payStatus(syncCfg, momo.network, ref).catch(() => ({ status: 'PENDING' }));
        if (await settleMomo(s, { provider: momo.network, phone, ref })) return;
      }
      if (run === pollRef.current) setMomo((m: any) => ({ ...m, stage: 'enter', error: 'No answer from the customer’s phone. Try again or record the payment manually.' }));
    } catch (e: any) {
      setMomo((m: any) => ({ ...m, stage: 'enter', error: e.message }));
    }
  };

  const saveProforma = async () => {
    if (deskLocked()) return;
    if (training) return toast('Training mode: proformas are not saved. Turn training off to make a real one.', 'info');
    if (!cart.length) return toast('Add a medicine first: an empty sale has nothing to quote', 'info');
    if (rew.total > 0) return toast('Take the loyalty points or voucher off first: they are used when the sale is charged, not on a quotation', 'warn');
    if (!(await ask({ title: 'Save as a proforma?', message: 'The sale is saved as a quotation and the till is cleared.', confirmText: 'Save proforma' }))) return;
    const pf = {
      id: uid(), number: '', date: now(), type: mode, status: 'Open',
      items: cart.map(({ id, name, price, cost, qty, kit, swaps }: any, k: any) => ({ id, name, price: Number(price), cost, qty, taxCategory: vat.lines[k].taxCategory, tax: vat.lines[k].tax, ...(kit ? { kit, swaps } : {}) })),
      subtotal, discount: disc, tax, taxRate: Number(db.settings.taxRate) || 0, taxBreakdown: vat.breakdown, total, customerId, customerName: customer?.name || 'Walk-in Customer', createdBy: user.name,
    };
    try { await update((d: any) => { pf.number = numberFor(d, 'PF'); put(d, 'proformas', pf); }); } catch (e: any) { return toast('The proforma was not saved: ' + e.message, 'error'); }
    setDone({ ...pf, proforma: true });
    clearSale();
  };

  // POS keyboard (also listed under the ? button): F8 search, F9 / Ctrl+Enter charge, F10 proforma, Alt+H hold,
  // Alt+←/→ switch held sales, Alt+↑/↓ choose a cart line, +/− its quantity, Delete removes it, Alt+1…9 payment method
  useEffect(() => {
    const onKey = (e: any) => {
      if (done || momo || newClient || labelFor || infoFor || subs || swapFor || cdForm || cam || help || omni) return;
      const inSearch = e.target.tagName === 'INPUT' && searchRef.current?.contains(e.target);
      const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !inSearch;
      if (e.key === 'F8') { e.preventDefault(); focusSearch(); }
      else if (e.altKey && e.key.toLowerCase() === 'c') { e.preventDefault(); custRef.current?.focus(); }
      else if (e.altKey && e.key.toLowerCase() === 'd') { e.preventDefault(); focusDiscount(); }
      else if (e.altKey && e.key.toLowerCase() === 'r') { e.preventDefault(); printLast(); }
      else if (e.key === 'F9' || (e.ctrlKey && e.key === 'Enter')) { e.preventDefault(); checkout(); }
      else if (e.key === 'F10') { e.preventDefault(); saveProforma(); }
      else if (e.altKey && e.key.toLowerCase() === 'h') { e.preventDefault(); holdSale(); }
      else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); cycleSale(e.key === 'ArrowRight' ? 1 : -1); }
      else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && cart.length) {
        e.preventDefault();
        setCursor((c) => { const cur = c >= 0 && c < cart.length ? c : cart.length - 1; return Math.max(0, Math.min(cart.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1))); });
      }
      else if (e.altKey && /^[1-9]$/.test(e.key) && methods[Number(e.key) - 1]) { e.preventDefault(); setPayment(methods[Number(e.key) - 1].name); }
      else if (e.key === '?' && !typing && !(inSearch && q)) { e.preventDefault(); setHelp(true); }
      else if ((e.key === '+' || e.key === '-') && inSearch && !q && lineAt) {
        e.preventDefault();
        if (e.key === '-' && lineAt.qty <= stepOf(lineAt)) removeLines([lineAt.id]); else setCount(lineAt, lineAt.qty / stepOf(lineAt) + (e.key === '+' ? 1 : -1));
      }
      else if (e.key === 'Delete' && (inSearch && !q || !typing) && lineAt) { e.preventDefault(); removeLines([lineAt.id]); setCursor(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // F9 (or Ctrl+Enter) is the only charge key, on every theme: F5 always means "sync now" (src/refresh.tsx), as in
  // the Flutter app. Midnight Pro used to charge with F5, so a cashier moving between devices could charge by accident.
  return (
    <>
    <div ref={posRef} className={'pos lay-std' + (resizable && sized.w ? ' sized' : '')} style={resizable && sized.w ? { '--pos-sale-w': sized.w + 'px' } : undefined}>
      {/* wide screens only (CSS): client & loyalty */}
      {(
      <aside className="pos-side" aria-label="Client">
        {capture !== 'off' && (
          <div className="card pos-client accent-teal">
            <h3><Users size={16} /> Client</h3>
            <div className="pos-client-find">
              <Search size={15} aria-hidden="true" />
              <input ref={custRef} value={custQ} onChange={(e) => setCustQ(e.target.value)} placeholder="Find client: name or phone" aria-label="Find client"
                onKeyDown={(e) => { if (e.key === 'Enter' && custMatches[0]) { e.preventDefault(); pickCustomer(custMatches[0].id); } else if (e.key === 'Escape') { setCustQ(''); focusSearch(); } }} />
              <kbd className="kbd-mini">Alt+C</kbd>
            </div>
            {custFind && (
              <div className="pos-client-list" role="listbox" aria-label="Clients found">
                {custMatches.map((c: any) => <button key={c.id} type="button" role="option" aria-selected={c.id === customerId} onClick={() => pickCustomer(c.id)}><strong>{c.name}</strong>{c.phone && <small className="muted">{c.phone}</small>}</button>)}
                {!custMatches.length && <small className="muted">No client matches “{custQ.trim()}”</small>}
              </div>
            )}
            <div className="pos-client-now">
              <strong>{customer && customer.id !== 'walk-in' ? customer.name : 'Walk-in customer'}</strong>
              {customer?.phone && customer.id !== 'walk-in' && <small className="muted">{customer.phone}</small>}
              <div className="cust-badges">{custBadges.map((b) => <span key={b.k + b.text} className={'cust-badge cust-' + b.k}>{b.text}</span>)}</div>
              {customer && customer.id !== 'walk-in' && <button type="button" className="link-btn small" onClick={() => pickCustomer('walk-in')}>Back to walk-in</button>}
            </div>
          </div>
        )}
      </aside>
      )}
      {training && <div className="training-banner" role="status"><GraduationCap size={16} aria-hidden="true" /> <strong>Training mode</strong> · practice only: nothing is saved (no sale, stock, money or sync) <button type="button" className="link-btn small" onClick={() => { setTraining(false); setTimeout(focusSearch, 0); }}>Stop training</button></div>}
      <section className="pos-products">
        <div className="row between gap">
          <h1 className="pos-title"><ShoppingCart size={22} /> Point of sale</h1>
          <div className="row gap">
            {features.wholesale !== false && can('pos.wholesale') && (
              <div className="mode-switch">
                <Link to="/pos" className={!wholesale ? 'on' : ''}>Retail <kbd>F2</kbd></Link>
                <Link to="/pos/wholesale" className={wholesale ? 'on' : ''}>Wholesale <kbd>F3</kbd></Link>
              </div>
            )}
            {/* 1.16.0 (the owner's clean-up): the till's layout, the customer display, training and the keys in one menu */}
            <div className={'till-menu' + (training ? ' training' : '')} ref={tillMenuRef}>
              <button type="button" className="icon-btn till-menu-btn" aria-haspopup="menu" aria-expanded={tillMenu} title="Till options" aria-label="Till options" onClick={() => setTillMenu((o) => !o)}><Settings2 size={19} />{training && <span className="dot" aria-hidden="true" />}</button>
              <div className="till-drop" role="menu" hidden={!tillMenu}>
              <label className="pos-layout" title="How much fits on the screen on this device: also Appearance → Compact">
                <LayoutGrid size={15} aria-hidden="true" />
                <select value={compact ? 'compact' : 'comfortable'} onChange={(e) => setDevice({ compactTables: e.target.value === 'compact' })} aria-label="Till size">
                  <option value="comfortable">Comfortable</option>
                  <option value="compact">Compact</option>
                </select>
              </label>
              <button type="button" className="icon-btn pos-display-btn" title="Customer display: a second window or screen facing the client" aria-label="Customer display" onClick={openDisplay}><Monitor size={18} /></button>
              <button type="button" className={'pos-training' + (training ? ' on' : '')} aria-pressed={training} title="Practise on the till: nothing is saved" onClick={() => { setTraining((t) => !t); setTimeout(focusSearch, 0); }}><GraduationCap size={15} aria-hidden="true" />Training</button>
              <button className="icon-btn" title="Command bar: type +qty, void, disc or a medicine" aria-label="Command bar" onClick={() => setOmni(true)}><Command size={18} /></button>
              <button className="icon-btn" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" onClick={() => setHelp(true)}><Keyboard size={19} /></button>
              </div>
            </div>
            <PageTip id="pos" title="Selling quickly">
              {touch ? 'Tap a medicine to add it. The sale waits at the bottom with the total and Charge; tap it to see the lines, swipe a line left to remove it. The camera button scans barcodes.'
                : 'Type or scan to add, ↑↓←→ and Enter to pick. Alt+H holds a sale while you serve the next customer, F9 charges. Press ? for every shortcut.'}
              <br /><button data-act="view" type="button" className="btn sm ghost mt-2" onClick={() => startTour('pos')}>Show me the till, step by step</button>
            </PageTip>
          </div>
        </div>
        {/* a 5-step tour, only when asked for from the help button */}
        <Tour id="pos" steps={[
          { sel: '.pos-products input.search', title: 'Find or scan', text: 'Type a medicine’s name, or scan its barcode: it goes straight on the sale.' },
          { sel: '.pos-cart select[aria-label="Client"]', title: 'The client', text: 'Choose the client for loyalty, credit, allergies and their history. Walk-in is fine too.' },
          { sel: '.pay-methods', title: 'How they pay', text: 'Pick Cash, Mobile Money, Card… For cash, type what they give you to see the change.' },
          { sel: '.pay-row .btn.primary', title: 'Charge', text: 'Charge (F9) records the sale and takes it from stock. The receipt comes next.' },
          { sel: '.sale-tab.add', title: 'Hold', text: 'Serving someone else? Hold this sale and pick it up again from its tab.' },
        ]} />
        {unrec.length > 0 && !training && (
          <div className="error momo-unrec row between gap" role="alert">
            <span><Smartphone size={16} aria-hidden="true" /> {unrec.length === 1 ? `A Mobile Money payment of ${fmt(unrec[0].amount)} was received but no sale was recorded.` : `${unrec.length} Mobile Money payments were received but no sale was recorded.`}</span>
            <button data-act="view" type="button" className="btn sm" onClick={() => setUnrecOpen(true)}>Review</button>
          </div>
        )}
        <div className="row gap search-row">
          <div ref={searchRef} onKeyDown={onSearchKey} className="grow" style={{ position: 'relative' }}>
            <SearchBox big value={q} onChange={setQ} placeholder={touch ? "Search medicine or scan barcode…" : "Search medicine, scan, or / for commands  (F8)"} />
            {q.startsWith('/') && (
              <div className="till-slash" role="listbox" aria-label="Till commands">
                {TILL_SLASH.filter(([c]) => c.startsWith(q.slice(1).split(' ')[0].toLowerCase())).map(([c, hint]) => (
                  <button key={c} type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => setQ('/' + c.replace(/ .*/, ' '))}><code>/{c}</code><small>{hint}</small></button>
                ))}
              </div>
            )}
          </div>
          <CameraButton data-act="plain" className="btn ghost big cam-btn" onClick={() => setCam(true)} />
          {aiHere && <button data-act="file" type="button" className="btn ghost big cam-btn rx-scan-btn" title="Scan a prescription: its medicines go on the sale for you to check" aria-label="Scan Rx" onClick={() => setRxScan(true)}><ScanText size={18} /></button>}
        </div>
        <div className="till-filters">
        <div className="chips-row" role="toolbar" aria-label="Filter medicines">
          {[['instock', 'In stock'], ['', 'All'], ['fav', `Favourites${favs.size ? ` · ${favs.size}` : ''}`]].map(([k, label]) => (
            <button key={k || 'all'} className={'chip view-chip' + (view === k ? ' active' : '')} aria-pressed={view === k} onClick={() => setView(k)}>{k === 'fav' && <Star size={12} />}{label}</button>
          ))}
        </div>
        {categories.length > 1 && (
          <div className="chips-row">
            <button className={'chip cat-all' + (!category ? ' active' : '')} onClick={() => setCategory('')}>All categories</button>
            {categories.map((c) => <button key={c} className={'chip' + (category === c ? ' active' : '')} aria-pressed={category === c} onClick={() => setCategory(category === c ? '' : c)}>{c}</button>)}
          </div>
        )}
        </div>
        <div className="product-grid" ref={gridRef}>
          {results.map((p: any, i: any) => {
            const d = p.expiry ? daysUntil(p.expiry) : 999;
            if (p.isKit) return (
              // a kit looks different from a medicine: its colour, icon, a KIT badge, what it holds and how many can be made
              <div key={p.id} className="product-wrap">
              <button className={'product kit-tile' + (p.stock <= 0 ? ' disabled' : '') + (i === active && !touch ? ' active' : '')} style={{ '--kit': p.kit.color || '#be185d' }} onClick={() => add(p)} onMouseEnter={() => setActive(i)}>
                <span className="kit-tile-head"><KitIcon icon={p.kit.icon} color={p.kit.color} size={16} /><strong>{p.name}</strong><span className="kit-badge">KIT</span></span>
                <small className="muted kit-contents">{[...p.components.map((c: any) => `${c.qty} × ${c.name}`), ...p.services.map((x: any) => x.name)].join(' · ')}</small>
                <div className="row between">
                  <span className="price">{fmt(priceOf(p))}<small className="per-unit"> / kit</small></span>
                  <span className={'small stock-tag ' + (p.stock <= 0 ? 'text-danger out' : p.stock <= 3 ? 'text-warn low' : 'muted')}>{p.canMake == null ? 'service' : p.stock <= 0 ? 'None can be made' : `Can make ${p.stock}`}</span>
                </div>
                <div className="tags">
                  {p.controlled ? <span className="clinical-pill cd" title="Holds a controlled drug">CD · NDA</span> : p.rx && <span className="clinical-pill rx" title="Holds a prescription-only medicine">Rx only</span>}
                  {p.kit.warning && <span className="kit-warn-tag" title={p.kit.warning}><AlertTriangle size={11} aria-hidden="true" /> {p.kit.ack ? 'Warning to give' : 'Warning'}</span>}
                  {p.stock <= 3 && p.canMake != null && shortText(p) && <span className="kit-short-tag">{shortText(p)}</span>}
                </div>
              </button>
              <button type="button" className={'fav-btn' + (favs.has(p.id) ? ' on' : '')} aria-pressed={favs.has(p.id)} aria-label={(favs.has(p.id) ? 'Remove ' : 'Add ') + p.name + (favs.has(p.id) ? ' from favourites' : ' to favourites')} title={favs.has(p.id) ? 'Favourite' : 'Add to favourites'} onClick={() => toggleFav(p.id)}><Star size={14} /></button>
              </div>
            );
            return (
              <div key={p.id} className="product-wrap">
              <button className={'product' + (p.stock <= 0 ? ' disabled' : '') + (i === active && !touch ? ' active' : '')} onClick={() => add(p)} onMouseEnter={() => setActive(i)}>
                <span className="prod-head"><MedThumb p={p} base={syncCfg?.url} size={30} /><strong><i className={'stock-dot ' + (p.stock <= 0 ? 'out' : p.stock <= (p.reorder || 0) ? 'low' : 'ok')} aria-hidden="true" />{p.name.replace(/\//g, '/\u200b')}</strong></span>
                <small className="muted">{formColour(p.form) && <i className="form-dot" style={{ '--fd': formColour(p.form) } as any} aria-hidden="true" />}{[p.generic, p.form].filter(Boolean).join(' · ')}</small>
                <div className="row between">
                  <span className="price">{fmt(priceOf(p))}<small className="per-unit"> / {(p.unit || 'unit').toLowerCase()}</small></span>
                </div>
                <div className="tags">
                  <span className={'small stock-tag ' + (p.stock <= 0 ? 'text-danger out' : p.stock <= (p.reorder || 0) ? 'text-warn low' : 'muted')}>{p.stock <= 0 ? 'Out of stock' : `${formatQty(p.stock)} left`}</span>
                  {p.controlled ? <span className="clinical-pill cd" title="Controlled drug (NDA register)">CD · NDA</span> : p.rx && <span className="clinical-pill rx" title="Prescription only">Rx only</span>}
                  {p.expiry && p.stock > 0 && <FefoPill level={expiryLevel(p.expiry)} expiry={p.expiry} days={d <= warn ? d : undefined} />}
                  {p.nearExpiryOffer && p.nearExpiryOffer.until >= today() && <span className="badge warn" title={`Approved by ${p.nearExpiryOffer.by || 'a manager'}: give it as a discount on the line`}>Near-expiry offer {fmt(p.nearExpiryOffer.price)}</span>}
                  {packsOf(p.id).length > 0 && <span className="badge pack-badge">{packsOf(p.id).map((k: any) => `1 ${k.name.toLowerCase()} = ${k.size} ${(p.unit || 'unit').toLowerCase()}s · ${fmt(k.price || priceOf(p) * k.size)}`).join(' · ')}</span>}
                </div>
              </button>
              <button type="button" className={'fav-btn' + (favs.has(p.id) ? ' on' : '')} aria-pressed={favs.has(p.id)} aria-label={(favs.has(p.id) ? 'Remove ' : 'Add ') + p.name + (favs.has(p.id) ? ' from favourites' : ' to favourites')} title={favs.has(p.id) ? 'Favourite' : 'Add to favourites'} onClick={() => toggleFav(p.id)}><Star size={14} /></button>
              {p.stock <= 0 && multiBranch && <BranchStockButton p={p} />}{/* G4: an out-of-stock medicine in the other branches */}
              </div>
            );
          })}
          {!results.length && (
            <div className="cart-empty" style={{ gridColumn: '1/-1' }}><ScanBarcode size={36} /><span>{q ? <>No medicines match “{q}”{q.trim().length > 2 && !/^\d{6,}$/.test(q.trim()) && <> · <button type="button" className="link-btn" onClick={() => noteMissed({ name: q.trim() })}>Customer asked for it? Note it</button></>}</> : view === 'fav' ? 'No favourites yet: tap the star on a medicine to keep it here' : view === 'instock' ? 'Nothing in stock here yet' : 'No medicines here'}</span></div>
          )}
        </div>
      {fkeys && !touch && <FKeyBar items={fkeyItems({ can, features, wholesale })} onGo={(to: any) => navigate(to)} onHide={() => { showFkeys(false); setFkeys(false); }}
        onRun={(a: any) => (a === 'search' ? focusSearch() : a === 'charge' ? checkout() : a === 'proforma' ? saveProforma() : setHelp(true))} />}
      </section>

      {!narrow && cart.length > 0 && !cartInView && (
        <button className="cart-bar" onClick={() => cartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          <ShoppingCart size={18} />
          <span className="grow">{items} item{items === 1 ? '' : 's'} · <strong>{fmt(total)}</strong></span>
          <span className="cart-bar-cta">Review & charge</span>
        </button>
      )}

      {narrow && sheet && <div className="sheet-bg" onClick={() => setSheet(false)} aria-hidden="true" />}
      <section className={'pos-cart card' + (more ? '' : ' till-plain') + (narrow ? ' sheet' + (sheet ? ' open' : '') : '')} ref={cartRef}>
        {resizable && <div className="split-handle" role="separator" aria-orientation="vertical" aria-label="Drag to widen or narrow the sale (double-click: standard size)" title="Drag to widen or narrow the sale · double-click: standard size" onPointerDown={dragTo('w')} onDoubleClick={() => resetSize('w')} />}
        {narrow && (
          <div className="sheet-handle" onClick={() => setSheet((x) => !x)}>
            <button type="button" className="sheet-open" aria-expanded={sheet} aria-label={sheet ? 'Hide the sale' : 'Show the sale'} onClick={(e) => { e.stopPropagation(); setSheet((x) => !x); }}><ShoppingCart size={18} /></button>
            <span className="grow"><strong>{items ? `${items} item${items === 1 ? '' : 's'}` : 'No items yet'}</strong>{held.length > 0 && <small className="muted"> · {held.length} on hold</small>}<br /><span className="sheet-total bump" key={total}>{fmt(total)}</span></span>
            <button data-act="money" className="btn primary" disabled={!cart.length} onClick={(e) => { e.stopPropagation(); if (!sheet) setSheet(true); checkout(); }}>{mustSend ? 'Send to cashier' : 'Charge'}</button>
          </div>
        )}
        <div className="pos-ledger">
        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{spoken}</div>
        {deskAt.on && !training && <DeskStrip desk={deskAt} mayPay={mayPay} open={desk} onOpen={payToken} onBack={sendBack} />}
        {!training && !mustSend && needsShiftToSell(db, user, branchId, features) && (
          <div className="notice shift-needed" role="status"><Clock size={16} aria-hidden="true" /><span className="grow">Your shift has not started. Sales need a shift.</span>
            <button data-act="go" type="button" className="btn sm primary" onClick={async () => {
              const float = await askText({ title: 'Start your shift', message: 'Type the cash already in the drawer (the float), or leave it empty for none.', type: 'number', placeholder: 'Opening float', confirmText: 'Start shift', minLength: 0 });
              if (float != null) { await startShift(update, user, branchId, float, fmt); toast('Shift started'); }
            }}>Start shift</button></div>
        )}
        {(() => { // opening hours per branch (1.46): only a note, the till still sells (a late customer, an emergency)
          const h = hoursOf(db.settings, branchId);
          return !training && openNow(h) === false && <div className="notice branch-closed" role="status"><Clock size={16} aria-hidden="true" /><span className="grow">This branch is closed now (open {h.open} to {h.close}).</span></div>;
        })()}
        <div className="cart-head">
          <h3><span className="cart-title">Current sale {items > 0 && <span className="badge bump" key={items}>{items} item{items === 1 ? '' : 's'}</span>}</span> <SafetyBadge cart={cart} products={products} customer={customer} />{aiHere && cart.length > 1 && <InteractionBadge cart={cart} products={products} syncCfg={syncCfg} answerIn={aiSlot} />}</h3>
          {cart.length > 0 && !desk && (
            <div className="row gap cart-tools">
              {cart.length > 1 && <label className="check small" title="Tick every line"><input type="checkbox" checked={picked.size === cart.length} onChange={(e) => setPicked(e.target.checked ? new Set<any>(cart.map((l: any) => l.id)) : new Set<any>())} /><span>All</span></label>}
              {picked.size > 0
                ? <button data-act="stop" className="btn sm danger" onClick={() => removeLines([...picked])}><Trash2 size={14} />Remove {picked.size === 1 ? 'item' : `${picked.size} items`}</button>
                : <button data-act="stop" className="btn sm ghost clear-sale" title="Clear all" aria-label="Clear all" onClick={() => { const was = cart; setCart([]); setPicked(new Set<any>()); toast(`Sale cleared · ${was.length} line${was.length === 1 ? '' : 's'}`, 'info', { action: { label: 'Undo', run: () => setCart(was) } }); }}><Trash2 size={14} /><span className="clear-word">Clear all</span></button>}
            </div>
          )}
        </div>
        <div className="sale-tabs" role="group" aria-label="Sales">
          <button aria-current="true" className="sale-tab on"><ShoppingCart size={13} />{cart.length ? `Now · ${fmt(total)}` : 'New sale'}</button>
          {held.map((h: any, i: any) => (
            <span key={h.id} className="sale-tab-wrap">
              <button className="sale-tab" title={`Carry on with this sale${i === 0 ? ' (Alt+→)' : i === held.length - 1 ? ' (Alt+←)' : ''} · double-click to name it`} onClick={() => resumeSale(h.id)} onDoubleClick={(e) => { e.preventDefault(); nameHeld(h); }}>
                <PauseCircle size={13} />{heldLabel(h)} · {fmt(heldTotal(h))}
              </button>
              <button className="sale-tab-x" aria-label={`Name held sale ${heldLabel(h)}`} title="Name this held sale" onClick={() => nameHeld(h)}><Pencil size={11} /></button>
              <button className="sale-tab-x" aria-label={`Discard held sale ${heldLabel(h)}`} title="Discard this held sale" onClick={async () => { if (await ask({ title: 'Discard this held sale?', message: `${h.cart.length} item(s) · ${fmt(heldTotal(h))}`, confirmText: 'Discard', danger: true })) update((d: any) => { del(d, 'drafts', h.id); audit(d, user, 'Draft discarded', `Held sale "${heldLabel(h)}" (${h.cart.length} items, ${fmt(heldTotal(h))})`, branchId); }).catch((e: any) => toast(e.message, 'error')); }}><X size={11} /></button>
            </span>
          ))}
          <button className="sale-tab add" disabled={!cart.length} title="Put this sale on hold and start another (Alt+H)" onClick={holdSale}><Plus size={13} />Hold &amp; new</button>
        </div>
        {capture !== 'off' && (
          <div className="row gap cart-client">
            <select className="grow" value={customerId} onChange={(e) => setCustomerId(e.target.value)} aria-label="Client">
              {db.customers.map((c: any) => <option key={c.id} value={c.id}>{c.id === 'walk-in' ? (capture === 'required' ? '— choose a client —' : 'Walk-in (no client details)') : `${c.name}${c.phone ? ' · ' + c.phone : ''}`}</option>)}
            </select>
            {can('customers') && <button data-act="go" className="btn ghost" title="Add a new client" onClick={() => setNewClient({ name: '', phone: '', allergies: '' })}><UserPlus size={16} /></button>}
          </div>
        )}
        {customer?.allergies && <div className="error" role="alert"><AlertTriangle size={14} /> Allergies: {customer.allergies}</div>}
        <ClinicalSafetyPill cart={cart} products={products} customer={customer} />
        <div ref={setAiSlot} className="ai-slot" />
        <div className={'cart-lines' + (desk ? ' desk-locked' : '')} {...((desk ? { inert: '' } : {}) as any)}>
          {cart.map((l: any) => (
            <div key={l.id}
              onTouchStart={(e) => setSwipe({ id: l.id, x0: e.touches[0].clientX, y0: e.touches[0].clientY, dx: 0 })}
              onTouchMove={(e) => setSwipe((w: any) => { if (!w || w.id !== l.id) return w; const dx = e.touches[0].clientX - w.x0, dy = e.touches[0].clientY - w.y0; return Math.abs(dx) > Math.abs(dy) ? { ...w, dx: Math.min(0, dx) } : { ...w, dx: 0 }; })}
              onTouchEnd={() => { if (swipe?.id === l.id && swipe.dx < -90) removeLines([l.id]); setSwipe(null); }}
              style={l.kit ? { '--kit': l.kit.color || '#be185d', ...(swipe?.id === l.id && swipe.dx < 0 ? { transform: `translateX(${swipe.dx}px)`, opacity: Math.max(0.35, 1 + swipe.dx / 220) } : {}) } : swipe?.id === l.id && swipe.dx < 0 ? { transform: `translateX(${swipe.dx}px)`, opacity: Math.max(0.35, 1 + swipe.dx / 220) } : undefined}
              data-line={l.id}
              className={'cart-line' + (l.kit ? ' kit-line' : '') + (pulse[l.id] ? (pulse[l.id] % 2 ? ' pulse-a' : ' pulse-b') : '') + (picked.has(l.id) ? ' picked' : '') + (cart.length > 1 && lineAt?.id === l.id && cursor >= 0 ? ' cursor' : '')} onClick={() => setCursor(cart.indexOf(l))}>
              {useAdvancedLayout && <span className="line-num" aria-label={`Line ${cart.indexOf(l) + 1}`}>{cart.indexOf(l) + 1}</span>}
              <input type="checkbox" className="line-check" checked={picked.has(l.id)} onChange={() => togglePick(l.id)} aria-label={`Select ${l.name}`} />
              <div className="grow">{l.kit && <KitIcon icon={l.kit.icon} color={l.kit.color} size={14} className="kit-line-icon" />}<strong>{l.name}</strong>{l.kit && <span className="kit-badge">KIT</span>}
                {/* safety in words, not colour alone */}
                {isCd(l) ? <span className="badge safety-cd" title="Controlled drug: recorded in the register">CD · register</span> : isRx(l) && <span className="badge safety-rx" title="Prescription only">Rx only</span>}
                {l.allowExpired && <span className="badge safety-expired" title={`Expired stock, reason: ${l.expiredReason || '—'}`}><AlertTriangle size={11} aria-hidden="true" /> Expired stock · reason recorded</span>}
                {!l.kit && <SplitBadge takes={lineSplit.get(l.id)} name={l.name} />}
                {!l.kit && <ClearanceBadge line={l} offer={clearanceFor(clearRule, lineSplit.get(l.id) || [])} onGive={giveOffer} onRemove={endOffer} />}
                {Number(l.price) < (l.cost || 0) && <small className="text-danger below-cost"> below cost{can('reports') ? ` (${fmt(l.cost)})` : ''}</small>}
                <small className="muted">
                  {packsOf(l.id).length > 0 && packsOf(l.id).length <= 3 ? (
                    <span className="unit-toggle" role="radiogroup" aria-label={`Sell ${l.name} by`}>
                      {[...(looseOf(l.id) ? [['', products.find((p: any) => p.id === l.id)?.unit || 'Unit']] : []), ...packsOf(l.id).map((k: any) => [k.name, k.name])].map(([v, text]) => (
                        <button key={v || 'unit'} type="button" role="radio" data-value={v} aria-checked={(l.pack?.name || '') === v} className={(l.pack?.name || '') === v ? 'on' : ''} onClick={() => choosePack(l, v)}>{text}</button>
                      ))}
                    </span>
                  ) : packsOf(l.id).length > 0 && (
                    <select className="pack-select" value={l.pack?.name || ''} onChange={(e) => choosePack(l, e.target.value)} aria-label="Sell by">
                      {looseOf(l.id) && <option value="">{products.find((p: any) => p.id === l.id)?.unit || 'Unit'}</option>}
                      {packsOf(l.id).map((k: any) => <option key={k.name} value={k.name}>{k.name} ({k.size})</option>)}
                    </select>
                  )}
                  @ {l.pack
                    ? <input className="price-input" type="number" step="any" aria-label="Pack price" disabled={!can('pos.price_edit')} value={Math.round(l.price * l.pack.size * 100) / 100} onChange={(e) => setLine(l.id, { price: Number(e.target.value) / l.pack.size, pack: { ...l.pack, price: Number(e.target.value) } })} />
                    : <input className="price-input" type="number" step="any" aria-label="Unit price" disabled={!can('pos.price_edit')} value={l.price} onChange={(e) => setLine(l.id, { price: e.target.value })} />}
                </small>
                {l.kit && (
                  <div className="kit-parts">
                    <small className="muted">Can make {l.max >= 999999 ? 'any' : l.max} · per kit: </small>
                    {l.kit.components.map((c: any) => (
                      <span key={c.productId} className={'kit-part' + (c.swappedFrom ? ' swapped' : '')}>
                        {c.qty} × {c.name}{c.swappedFrom && <em> (for {c.swappedFromName})</em>}
                        <button type="button" className="link-btn small" onClick={(e) => { e.stopPropagation(); setSwapFor({ lineId: l.id, from: c.swappedFrom || c.productId }); }} aria-label={`Swap ${c.name} in ${l.name}`}>swap</button>
                      </span>
                    ))}
                    {(l.kit.services || []).map((x: any) => <span key={x.name} className="kit-part service">{x.name}</span>)}
                    {l.kit.warning && (l.kit.ack
                      ? <label className={'kit-ack' + (l.acked ? ' done' : '')} onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!l.acked} onChange={(e) => setLine(l.id, { acked: e.target.checked })} /><span><AlertTriangle size={12} aria-hidden="true" /> {l.kit.warning} <b>I told the client</b></span></label>
                      : <div className="kit-ack info"><AlertTriangle size={12} aria-hidden="true" /> {l.kit.warning}</div>)}
                  </div>
                )}
                {!l.kit && (more || l.directions) && <div className="line-tools">
                  <button className={'link-btn small' + (l.directions ? ' text-ok' : '')} title={l.directions ? 'Directions ✓' : 'Directions / label'} onClick={() => setLabelFor(l)}><Tag size={12} />{l.directions ? 'Directions ✓' : 'Directions / label'}</button>
                  {more && features.drugInfo !== false && <button className="link-btn small" title="Drug info" onClick={() => setInfoFor(products.find((p: any) => p.id === l.id) || l)}><BookMarked size={12} />Drug info</button>}
                </div>}
              </div>
              <div className="qty">
                <button className="qty-step" onClick={() => (l.qty > stepOf(l) ? setCount(l, l.qty / stepOf(l) - 1) : removeLines([l.id]))} aria-label="Less">−</button>
                {/* 1.42 (review item 4): a number keypad on phones, and no mouse wheel changing it by accident on a PC */}
                <QtyInput value={l.qty / stepOf(l)} max={Math.floor(l.max / stepOf(l))} onCount={(n) => setCount(l, n)} onEnter={focusSearch} />
                <button className="qty-step" onClick={() => setCount(l, l.qty / stepOf(l) + 1)} aria-label="More">+</button>
              </div>
              <span className="num line-total">{fmt(l.price * l.qty)}</span>
              <button className="icon-btn line-remove" title={`Remove ${l.name}`} aria-label={`Remove ${l.name}`} onClick={() => removeLines([l.id])}><X size={15} /></button>
            </div>
          ))}
          {!cart.length && <div className="cart-empty"><ShoppingCart size={40} /><span>Tap a medicine or scan a barcode to start a sale</span></div>}
        </div>
        </div>
        <div ref={payRef} className={'pos-pay' + (resizable && sized.h ? ' sized' : '')} style={resizable && sized.h ? { height: sized.h } : undefined}>
        <div className="totals">
          {resizable && <div className="pay-handle" role="separator" aria-orientation="horizontal" aria-label="Drag to make the payment area taller or shorter (double-click: standard size)" title="Drag to size the payment area · double-click: standard size" onPointerDown={dragTo('h')} onDoubleClick={() => resetSize('h')} />}
          <div className="row between gap"><span className="muted">Subtotal <b className="num">{fmt(subtotal)}</b></span>
            <span className="row gap"><span className="muted">Discount</span><MoneyInput inputRef={discRef} aria-label="Discount" className="small-input" value={discount} onChange={(v: any) => setDiscount(v)} disabled={!can('pos.discount')} title={can('pos.discount') ? undefined : 'Giving discounts needs the "Give discounts" permission'} /></span></div>
          {disc > 0 && <div className="row between promo-row"><span className="muted">Promos / member discount</span><span className="num">− {fmt(disc)}</span></div>}
          {/* 2026-11-29: loyalty points and vouchers (src/loyalty.ts) */}
          {rew.points > 0 && <div className="row between reward-row"><span className="muted">Loyalty points ({rew.points.toLocaleString()}) <button type="button" className="link-btn" onClick={() => setUsePts(0)} aria-label="Remove the points">remove</button></span><span className="num">− {fmt(rew.pointsValue)}</span></div>}
          {voucher && <div className="row between reward-row"><span className="muted">Voucher {voucher.code} <button type="button" className="link-btn" onClick={() => setVoucher(null)} aria-label="Remove the voucher">remove</button></span><span className="num">− {fmt(rew.voucherValue)}</span></div>}
          {cart.length > 0 && ((isMember && loyalty.on && (canRedeem > 0 || rew.points > 0)) || hasVouchers) && (
            <div className="row gap wrap loyalty-row">
              {isMember && loyalty.on && <span className="muted small" data-points={ptsBalance}>{ptsBalance.toLocaleString()} points{earns > 0 ? ` · earns ${earns.toLocaleString()}` : ''}</span>}
              {isMember && loyalty.on && !rew.points && canRedeem > 0 && <button data-act="go" type="button" className="btn ghost sm" onClick={() => setUsePts(canRedeem)}>Use {canRedeem.toLocaleString()} points (− {fmt(canRedeem * loyalty.worth)})</button>}
              {!voucher && <button data-act="money" type="button" className="btn ghost sm" onClick={askVoucher}>Voucher</button>}
            </div>
          )}
          {tax > 0 && <div className="row between" title={vat.breakdown.map((r) => `${breakdownLabel(r)}: ${fmt(r.net)}${r.tax ? ' → VAT ' + fmt(r.tax) : ''}`).join('\n')}><span className="muted">VAT ({db.settings.taxRate}% on {fmt(vat.breakdown.find((r) => r.category === 'standard')?.net || 0)})</span><span className="num">{fmt(tax)}</span></div>}
          <div className="row between grand"><span>Total{<small className="grand-sub">Net balance due</small>}</span><span className="num">{proUi() ? <Money value={fmt(total)} /> : <span className="bump" key={total}>{fmt(total)}</span>}</span></div>
          {schemes.length > 0 && !mustSend && !insKey && !insOpen && !customer?.insuranceNo && <div className="row"><button type="button" className="link-btn small" onClick={() => setInsOpen(true)}>Insured client?</button></div>}
          {schemes.length > 0 && !mustSend && (insKey || insOpen || customer?.insuranceNo) && (
            <div className="row gap insure-row">
              <label className="field grow"><span>Insurance</span>
                <select aria-label="Insurance scheme" value={insKey} onChange={(e) => { setInsKey(e.target.value); if (e.target.value && !memberNo) setMemberNo(customer?.insuranceNo || ''); }}>
                  <option value="">Not insured</option>
                  {schemes.map((x: any) => <option key={x.key} value={x.key}>{x.insurer.name} · {x.scheme.name}</option>)}
                </select></label>
              {insured && <label className="field grow"><span>Member no.</span><input aria-label="Member number" value={memberNo} onChange={(e) => setMemberNo(e.target.value)} /></label>}
            </div>
          )}
          {split && <div className="row between"><span className="muted">{insured.insurer.name} pays</span><span className="num">− {fmt(split.insurer)}</span></div>}
          {split && <div className="row between grand"><span>Client pays</span><span className="num">{fmt(due)}</span></div>}
        </div>
        {!mustSend && <><div className="pay-methods">
          {methods.map((m: any, i: any) => <button key={m.id} className={'chip pay-' + (m.type || 'other') + (payment === m.name ? ' active' : '')} onClick={() => setPayment(m.name)} title={i < 9 ? `Alt+${i + 1}` : undefined}>{m.name}{i < 9 && !touch && <kbd>{i + 1}</kbd>}</button>)}
        </div>
        {ptype === 'split' && (
          <div className="split-parts" data-testid="split-parts">
            {parts.map((p: any, n: any) => (
              <div key={p.key} className="row gap split-part">
                <select aria-label={`Part ${n + 1} method`} value={p.method} onChange={(e) => setParts(parts.map((x: any) => (x.key === p.key ? { ...x, method: e.target.value } : x)))}>
                  {methods.map((m: any) => <option key={m.id} value={m.name}>{m.name}</option>)}
                </select>
                <MoneyInput aria-label={`Part ${n + 1} amount`} currency={db.settings.currency || ''} value={p.amount} onChange={(v: any) => setParts(parts.map((x: any) => (x.key === p.key ? { ...x, amount: v === '' ? '' : String(v) } : x)))} />
                <button data-act="plain" type="button" className="btn sm ghost" title="The rest of what is due" onClick={() => { const rest = Math.max(0, due - parts.filter((x: any) => x.key !== p.key).reduce((a: any, x: any) => a + (Number(x.amount) || 0), 0)); setParts(parts.map((x: any) => (x.key === p.key ? { ...x, amount: String(rest) } : x))); }}>Rest</button>
                {parts.length > 2 && <button type="button" className="icon-btn sm" aria-label={`Remove part ${n + 1}`} onClick={() => setParts(parts.filter((x: any) => x.key !== p.key))}><X size={14} /></button>}
              </div>
            ))}
            <div className="row between gap">
              <button data-act="go" type="button" className="btn sm ghost" onClick={() => setParts([...parts, { key: uid(), method: methods.find((m: any) => !parts.some((x: any) => x.method === m.name))?.name || methods[0].name, amount: String(Math.max(0, due - partsGiven)) }])}><Plus size={14} />Add a part</button>
              {settled?.ok
                ? <span className="small">{settled.change > 0 ? <>Change <strong className="num">{fmt(settled.change)}</strong></> : 'Paid in full'}{settled.credit > 0 && <> · <span className="text-warn">on credit {fmt(settled.credit)}</span></>}</span>
                : <span className="small text-warn">{partsGiven < due ? `Still due ${fmt(due - partsGiven)}` : settled?.error}</span>}
            </div>
          </div>
        )}
        {(ptype === 'cash' || ptype === 'credit') && (
          <div className={'row between tender-row' + (tendered !== '' ? ' typing' : '')}>
            <label className="field grow"><span>{ptype === 'credit' ? 'Paid now (rest on credit)' : 'Amount tendered'}</span>
              <MoneyInput currency={db.settings.currency || ''} value={tendered} onChange={(v: any) => setTendered(v === '' ? '' : String(v))} /></label>
            {ptype === 'cash'
              ? <div className={'change' + (tendered !== '' ? ' live' : '') + (tendered !== '' && change < 0 ? ' short' : '')}>{tendered !== '' && change < 0 ? 'Still due' : 'Change'}<br /><strong className="num">{fmt(Math.abs(change) * (tendered === '' ? 0 : 1))}</strong></div>
              : <div className="change">On credit<br /><strong className="text-warn">{fmt(Math.max(due - (Number(tendered) || 0), 0))}</strong></div>}
          </div>
        )}
        </>}
        <div className="row gap pay-row">
          <button data-act="plain" type="button" className="btn ghost till-more" aria-expanded={more} title={more ? 'Show only what every sale needs' : 'Proforma, split pay, labels and drug information'} onClick={() => setDevice({ tillMore: !more })}><ChevronDown size={16} aria-hidden="true" />{more ? 'Fewer' : 'More'}</button>
          {more && <button data-act="plain" className="btn ghost" onClick={saveProforma} disabled={!cart.length} title="F10"><FileText size={16} />Proforma</button>}
          <button data-act="change" className="btn ghost" onClick={holdSale} disabled={!cart.length} title="Alt+H"><PauseCircle size={16} />Hold</button>
          {mustSend && <button data-act="money" type="button" className="btn ghost" disabled={!cart.length} title="The cashier is away: a manager approves this one payment" onClick={() => setPayAsk(true)}>Take payment here</button>}
          {deskAt.on && !training && !mustSend && !desk && <button data-act="send" type="button" className="btn ghost" disabled={!cart.length} onClick={() => checkout(true)}>Send to cashier</button>}
          {(more || payment === SPLIT) && methods.length > 1 && !mustSend && <button data-act="money" type="button" className={'btn ghost split-btn' + (payment === SPLIT ? ' active' : '')} aria-pressed={payment === SPLIT} onClick={payment === SPLIT ? () => setPayment(methods[0].name) : startSplit} title="Pay part one way and part another (cash and card, part on credit…)">Split pay</button>}
          <button data-act="money" ref={chargeRef} className={'btn primary grow big' + (narrow ? ' charge-dup' : '')} onClick={() => checkout()} disabled={!cart.length} title="F9"><span>{mustSend ? 'Send to cashier' : <>{useAdvancedLayout ? 'Process checkout' : 'Charge'} {fmt(due)}</>}{!touch && <small className="kbd-sub">[F9]</small>}</span></button>
        </div>
        </div>
      </section>

      {unrecOpen && (
        <Modal title={<><Smartphone size={18} /> Received, not recorded</>} onClose={() => setUnrecOpen(false)}>
          <p className="muted">The customer paid, but the till closed or lost its connection before the sale was saved. Record the sale from its basket (the phone is not asked again), or say how it was handled.</p>
          {unrec.length === 0 && <p>Nothing waiting.</p>}
          {unrec.map((p: any) => (
            <div key={p.provider + p.ref} className="card stack" style={{ marginBottom: 10 }}>
              <div className="row between gap"><strong>{fmt(p.amount)}</strong><span className="muted">{p.provider === 'airtel' ? 'Airtel Money' : 'MTN MoMo'} · {p.phone}</span></div>
              <span className="muted">{showDateTime(p.createdAt)}{p.cashier ? ` · ${p.cashier}` : ''}{p.txid ? ` · transaction ${p.txid}` : ''}</span>
              {p.basket?.cart?.length ? <span>{p.basket.cart.map((l: any) => `${l.qty} × ${l.name}`).join(', ')}</span> : <span className="muted">No basket was saved with this payment.</span>}
              <div className="row gap">
                <button data-act="go" type="button" className="btn primary" disabled={!p.basket?.cart?.length} onClick={() => recoverPayment(p)}>Load the basket to record the sale</button>
                <button data-act="plain" type="button" className="btn ghost" onClick={() => handledElsewhere(p)}>Handled another way…</button>
              </div>
            </div>
          ))}
        </Modal>
      )}
      {rxScan && <RxScanner mode="prescription" onClose={() => setRxScan(false)} onConfirm={(r: any) => stageLines(r.items.map((i: any) => ({ productId: i.productId, name: i.name, qty: i.qty, unit: i.unit, directions: i.directions })), { patient: r.patient, prescriber: r.prescriber })} />}
      {clearAsk && <ClearanceApproval line={clearAsk.line} offer={clearAsk.offer} onApproved={applyOffer} onClose={() => setClearAsk(null)} />}
      {momo && <MomoPay momo={momo} setMomo={setMomo} due={due} fmt={fmt} payCfg={payCfg} syncCfg={syncCfg} pollRef={pollRef} sendMomo={sendMomo} verifyMomo={verifyMomo} finalize={finalize} linkPayment={linkPayment} />}

      {newClient && (
        <Modal title={<><UserPlus size={18} /> New client</>} onClose={() => setNewClient(null)} size="sm">
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            const c = { id: uid(), name: newClient.name.trim(), phone: newClient.phone.trim(), whatsapp: newClient.phone.trim(), allergies: newClient.allergies.trim() };
            update((d: any) => { put(d, 'customers', c); });
            setCustomerId(c.id); setNewClient(null); toast(`${c.name} added`);
          }}>
            <label className="field"><span>Name</span><input autoFocus required value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} /></label>
            <label className="field"><span>Phone / WhatsApp (optional)</span><input inputMode="tel" placeholder="07XX XXX XXX" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} /></label>
            <label className="field"><span>Allergies (optional)</span><input value={newClient.allergies} onChange={(e) => setNewClient({ ...newClient, allergies: e.target.value })} /></label>
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setNewClient(null)}>Cancel</button><button data-act="go" className="btn primary">Add & select</button></div>
          </form>
        </Modal>
      )}

      {swapFor && (() => {
        const k = swapFor.kit || kits.find((x: any) => x.id === swapFor.lineId);
        const from = prodById.get(swapFor.from);
        const g = genericKey(from?.generic || from?.name || '');
        const used = new Set<any>((k ? kitNow(k).components : []).map((c: any) => c.productId));
        const alike = products.filter((x: any) => x.id !== swapFor.from && !used.has(x.id) && sellable(x.id) > 0);
        const same = g ? alike.filter((x: any) => genericKey(x.generic || x.name) === g) : [];
        // then medicines sharing a word of its name (Blood Lancets → Safety Lancets), most words in common first
        const words = String(from?.name || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
        const common = (x: any) => words.filter((w) => x.name.toLowerCase().includes(w)).length;
        const near = alike.filter((x: any) => !same.includes(x) && common(x) > 0).sort((a: any, b: any) => common(b) - common(a));
        const list = [...same, ...near].slice(0, 12);
        return (
          <Modal title={<><Repeat size={18} /> Swap {from?.name || 'a medicine'} in {k?.name}</>} onClose={() => setSwapFor(null)}>
            <p className="muted">For this sale only: the kit stays as it is. The swap is written on the receipt and in the audit log.</p>
            <div className="stack">
              {(cart.find((l: any) => l.id === k?.id)?.swaps || {})[swapFor.from] && <button data-act="plain" className="btn ghost" onClick={() => swapComponent(swapFor.from)}>Back to {from?.name}</button>}
              {list.map((x) => (
                <button key={x.id} className="product" onClick={() => swapComponent(x.id)}>
                  <strong>{x.name}</strong>
                  <div className="row between"><span className="muted small">{[x.generic, x.form].filter(Boolean).join(' · ')}</span><span className="muted small">{sellable(x.id)} in stock · cost {fmt(x.cost)}</span></div>
                </button>
              ))}
              {!list.length && <p className="muted">No other medicine like it is in stock.</p>}
            </div>
          </Modal>
        );
      })()}

      {deskSlip && <TokenSlip token={deskSlip} onClose={() => { setDeskSlip(null); focusSearch(); }} />}
      {payAsk && <PayApproval onClose={() => setPayAsk(false)} onApproved={(a: any) => { setPayOk(a); setPayAsk(false); toast(`${a.by} approved taking this payment here`); }} />}
      {slip && (
        <Modal title={<><Printer size={18} /> Sales slip {slip.code}</>} onClose={() => setSlip(null)}>
          <p className="muted small">The customer takes this slip to any counter at this branch. Typing or scanning {slip.code} in the till's search opens the sale there to charge it. Nothing is charged and no stock is taken until then.</p>
          <div className={'receipt sale-slip print-area paper-' + (db.settings.paperWidth || 80)}>
            <strong>{db.settings.name}</strong>
            <div className="slip-code">{slip.code}</div>
            <div className="small">Pay at any counter · {showDateTime(slip.at)}</div>
            <table className="compact"><tbody>{slip.cart.map((l: any) => <tr key={l.id + (l.pack?.name || '')}><td>{l.name}</td><td className="num">× {l.qty}</td><td className="num">{fmt(l.price * l.qty)}</td></tr>)}</tbody></table>
            <div className="row between"><strong>Total</strong><strong>{fmt(slip.cart.reduce((a: any, l: any) => a + l.price * l.qty, 0) - (Number(slip.discount) || 0))}</strong></div>
            <div className="small">Not a receipt · prepared by {user.name}</div>
          </div>
          <div className="form-actions"><button data-act="plain" className="btn ghost" onClick={() => setSlip(null)}>Close</button><button data-act="view" className="btn primary" onClick={() => window.print()}><Printer size={16} />Print slip</button></div>
        </Modal>
      )}

      {subs && (
        <Modal title={<><Repeat size={18} /> {subs.p.name} is out of stock</>} onClose={() => setSubs(null)}>
          <p className="muted">In-stock alternatives with the same active ingredient:</p>
          <div className="stack">
            {subs.list.map((x: any) => (
              <button key={x.id} className="product" onClick={() => { setSubs(null); add(x); }}>
                <strong>{x.name}</strong>
                <div className="row between"><span className="price">{fmt(priceOf(x))}</span><span className="muted small">{x.stock} in stock</span></div>
              </button>
            ))}
          </div>
          <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => { noteMissed({ productId: subs.p.id, name: subs.p.name }); setSubs(null); }}>None of these: note that the customer asked for it</button></div>
        </Modal>
      )}

      {labelFor && (() => {
        const line = cart.find((l: any) => l.id === labelFor.id) || labelFor;
        const d = line.directions || { dose: '', freq: '', days: '', notes: [], patient: customer && customer.id !== 'walk-in' ? customer.name : '' };
        const setD = (patch: any) => setLine(line.id, { directions: { ...d, ...patch } });
        const WARN = ['Take after meals', 'Take before meals', 'May cause drowsiness. Do not drive', 'Complete the full course', 'Shake well before use', 'Keep in a fridge (2–8 °C)', 'Avoid alcohol', 'For external use only'];
        const text = [d.dose, d.freq, d.days && `for ${d.days} days`].filter(Boolean).join(' ');
        return (
          <Modal title={<><Tag size={18} /> Directions – {line.name}</>} onClose={() => setLabelFor(null)} wide>
            <div className="form-grid">
              <label className="field"><span>Dose</span><input list="dose-list" placeholder="e.g. 1 tablet" value={d.dose} onChange={(e) => setD({ dose: e.target.value })} /></label>
              <label className="field"><span>How often</span><input list="freq-list" placeholder="e.g. 3 times a day" value={d.freq} onChange={(e) => setD({ freq: e.target.value })} /></label>
              <label className="field"><span>For how many days</span><input type="number" min="0" value={d.days} onChange={(e) => setD({ days: e.target.value })} /></label>
              <label className="field"><span>Patient name</span><input value={d.patient} onChange={(e) => setD({ patient: e.target.value })} /></label>
            </div>
            <datalist id="dose-list">{['1 tablet', '2 tablets', '½ tablet', '1 capsule', '5 ml', '10 ml', '2.5 ml', '1 sachet', '2 drops', 'Apply thinly'].map((x) => <option key={x} value={x} />)}</datalist>
            <datalist id="freq-list">{['once a day', 'twice a day', '3 times a day', '4 times a day', 'every 8 hours', 'at night', 'when needed (max 4 times a day)'].map((x) => <option key={x} value={x} />)}</datalist>
            <div className="ref-links">{WARN.map((w) => <button key={w} type="button" className={'chip' + (d.notes.includes(w) ? ' active' : '')} onClick={() => setD({ notes: d.notes.includes(w) ? d.notes.filter((x: any) => x !== w) : [...d.notes, w] })}>{w}</button>)}</div>
            <div className="dispense-label print-area">
              <strong>{db.settings.name}</strong>{db.settings.phone && <span> · {db.settings.phone}</span>}
              <div className="dl-drug">{line.name} <span>× {line.qty}</span></div>
              <div className="dl-dir">{text || 'Directions…'}</div>
              {d.notes.length > 0 && <div className="dl-notes">{d.notes.join(' · ')}</div>}
              <div className="dl-foot"><span>{d.patient || 'Patient'}</span><span>{showDate(new Date())}</span></div>
            </div>
            <div className="form-actions">
              <button data-act="plain" className="btn ghost" onClick={() => { setLine(line.id, { directions: undefined }); setLabelFor(null); }}>Clear</button>
              <button data-act="view" className="btn ghost" onClick={() => window.print()}><Printer size={16} />Print label</button>
              <button data-act="go" className="btn primary" onClick={() => setLabelFor(null)}>Done</button>
            </div>
          </Modal>
        );
      })()}

      {infoFor && (
        <Modal title={<><BookMarked size={18} /> {infoFor.name}</>} onClose={() => setInfoFor(null)} wide>
          <DrugInfoPanel name={infoFor.name} generic={infoFor.generic} compact />
        </Modal>
      )}

      {cam && (
        <CameraScanner title="Scan items into the sale" onClose={() => { setCam(false); focusSearch(); }} onCode={(code: any) => {
          const g = parseGs1(code);
          if (g) { const sp = scanPack(g); return sp ? `${sp.name} added${g.batch ? ` (batch ${g.batch})` : ''}` : false; }
          const p = catalog.find((x) => x.barcode && x.barcode === code);
          if (!p) return false;
          add(p);
          return `${p.name} added`;
        }} />
      )}

      {cdForm && (
        <Modal title={<><ClipboardList size={18} /> Controlled drug: register details</>} onClose={() => setCdForm(null)} size="sm">
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            cdRef.current = { patient: cdForm.patient.trim(), idNo: cdForm.idNo.trim(), prescriber: cdForm.prescriber.trim(), prescriberReg: cdForm.prescriberReg.trim(), rxNo: cdForm.rxNo.trim() };
            setCdForm(null); checkout(cdForm.toDesk);
          }}>
            <p className="muted small">{cart.filter(isCd).map((l: any) => `${l.name} × ${l.qty}`).join(', ')}: recorded in the controlled drugs register.</p>
            <div className="form-grid">
              <label className="field"><span>Patient's name</span><input autoFocus required value={cdForm.patient} onChange={(e) => setCdForm({ ...cdForm, patient: e.target.value })} /></label>
              <label className="field"><span>Patient's ID no. or phone</span><input required value={cdForm.idNo} onChange={(e) => setCdForm({ ...cdForm, idNo: e.target.value })} /></label>
              <label className="field"><span>Prescriber</span><input required value={cdForm.prescriber} onChange={(e) => setCdForm({ ...cdForm, prescriber: e.target.value })} placeholder="Dr …" /></label>
              <label className="field"><span>Prescriber's registration no.</span><input value={cdForm.prescriberReg} onChange={(e) => setCdForm({ ...cdForm, prescriberReg: e.target.value })} /></label>
              <label className="field"><span>Prescription no.</span><input required value={cdForm.rxNo} onChange={(e) => setCdForm({ ...cdForm, rxNo: e.target.value })} /></label>
            </div>
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setCdForm(null)}>Cancel</button><button data-act="go" className="btn primary">Record &amp; continue</button></div>
          </form>
        </Modal>
      )}

      {help && (
        <Modal title={<><Keyboard size={18} /> POS shortcuts</>} onClose={() => { setHelp(false); focusSearch(); }}>
          <table className="keys">
            <tbody>
              {[['Type or scan', 'Find a medicine (barcode adds it straight away)'], ['↑ ↓ ← →', 'Move through the medicines'], ['Enter', 'Add the highlighted medicine'], ['Esc', 'Clear the search'],
                ['+ / −', 'More / fewer of the chosen cart line'], ['Alt+↑ / Alt+↓', 'Choose a cart line'], ['Delete', 'Remove the chosen cart line'],
                ['Alt+1 … Alt+9', 'Payment method (number shown on each)'], ['F9 or Ctrl+Enter', 'Charge'], ['F10', 'Save as proforma'],
                ['Alt+H', 'Put the sale on hold and serve the next customer'], ['Alt+← / Alt+→', 'Switch between held sales'],
                ['F2 / F3', 'Retail / wholesale'], ['Alt+C', 'Find a client (wide screens)'], ['Alt+D', 'Discount'], ['Alt+R', 'Last receipt again'], ['Ctrl+K', 'Advanced UI: command bar (+qty 2, void 2, disc 2 10, hold, pay)'], ['F8', 'Back to the search box'], ['Ctrl+K', 'Search everything'], ['?', 'This list']].map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}
            </tbody>
          </table>
          {!touch && <label className="row gap small"><input type="checkbox" checked={fkeys} onChange={(e) => { showFkeys(e.target.checked); setFkeys(e.target.checked); }} /> Show the function keys under the till</label>}
        </Modal>
      )}

      {omni && <Omnibar cart={cart} products={products} onAdd={(p: any) => add(p)} run={runCommand} onClose={() => { setOmni(false); focusSearch(); }} fmt={fmt} />}
      {done && <SaleDone done={done} fmt={fmt} onClose={() => { setDone(null); focusSearch(); }} onPrint={printReceiptNow} />}
    </div>
    </>
  );
}
