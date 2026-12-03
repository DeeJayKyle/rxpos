// Point of sale, retail and wholesale (matrix A1, A2, A5, A6, A16), behaving as today's till (src/pages/POS.jsx):
// the same search (src/search.js), barcode and GS1 scans that never guess, substitutes of the same medicine when one is
// out of stock, the missed-sale note, expired stock only with a reason, Rx and controlled-drug prompts, clinical
// safety, the role's discount ceiling, credit limits and the client's badges. The rules are the live modules,
// unchanged; the data worker checks them again where the sale is saved (sale.ts), in one transaction.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Trash2, Printer, ShoppingCart, Search, UserRound, Repeat, ClipboardList, X, PauseCircle, AlertTriangle, Package, Tag, FileText } from 'lucide-react';
import { AppError, call, useQuery } from '../../app/client.ts';
import type { ControlledDetails, Directions, PaymentMethod } from '../../data/sale.ts';
import { toMicro, toMinor, type Minor } from '../../domain/money.ts';
import { searchProducts, searchKey } from '../../rules/search.js';
import { parseGs1, findByGtin } from '../../rules/gs1.js';
import { genericKey } from '../../rules/druglabel.js';
import { safetyCheck } from '../../rules/clinical.js';
import { overLimit } from '../../rules/credit.js';
import { breakdownLabel, receiptVatRows, lineMark } from '../../rules/tax.js';
import { maxRedeem, checkVoucher, rewardLines, pointsLine } from '../../rules/loyalty.js';
import { slipCode, asSlipCode } from '../../rules/drafts.js';
import { SPLIT, isSplit } from '../../rules/tenders.js';
import { round } from '../../rules/money.js';
import { priceSale } from '../../data/pricing.ts';
import { packPrice, startPack, soldLoose } from '../../rules/packs.js';
import { kitView, basketDemand, shortText, kitContents } from '../../rules/kits.js';
import { Badge, Dialog, ExpiryBadge, Notice, PageHead, dateText, dateTimeText, qty as q, useAction, useAsk, useCan, useMoney, useSession, useToast } from '../kit.tsx';

type Product = NonNullable<ReturnType<typeof useTill>['data']>['products'][number];
type Customer = NonNullable<ReturnType<typeof useTill>['data']>['customers'][number];
/** A pack a line is sold by (src/packs.js): qty stays in stock units, a whole number of packs; price is one pack's */
interface LinePack { name: string; size: number; price: number }
/** A kit line's recipe as the till keeps it (POS.jsx kitLine) */
interface LineKit { icon?: string | undefined; color?: string | undefined; warning: string; ack: boolean; services: { name: string; price: number; cost: number }[]; components: { productId: string; name: string; qty: number; cost: number; swappedFrom?: string; swappedFromName?: string }[] }
interface Line { directions?: Directions | undefined; kit?: LineKit; swaps?: Record<string, string>; acked?: boolean; productId: string; name: string; price: number; cost: number; qty: number; max: number; unit: string; rx: boolean; controlled: boolean; allowExpired?: boolean; expiredReason?: string; preferBatch?: string; pack?: LinePack | null }
const LOYAL_VISITS = 5; // POS.jsx
/** a till line as today's rule modules read a cart line (src/kits.js basketDemand) */
const asCartLine = (l: Line) => ({ id: l.productId, qty: l.qty, ...(l.kit ? { kit: l.kit } : {}) });
/** A held sale as today's till keeps it (POS.jsx snapshot): its cart lines are today's cart lines */
interface HeldLine { directions?: Directions; kit?: LineKit; swaps?: Record<string, string>; acked?: boolean; id: string; name: string; price: number; cost?: number; qty: number; max?: number; rx?: boolean; controlled?: boolean; allowExpired?: boolean; expiredReason?: string; preferBatch?: string; pack?: LinePack | null }
interface HeldSnap { id: string; at: string; cart: HeldLine[]; customerId: string; discount: string | number; payment: string; tendered: string; insKey?: string; memberNo?: string; parts?: { key?: string; method: string; amount: string | number }[] }
const useTill = () => useQuery('till');

export function POS({ wholesale = false, proformaId: pfParam }: { wholesale?: boolean; proformaId?: string }) {
  const s = useSession();
  const can = useCan();
  const fmt = useMoney();
  const toast = useToast();
  const { ask, askText, node: askNode } = useAsk();
  const { run, busy } = useAction();
  const [find, setFind] = useState('');
  const [active, setActive] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('');
  const [tendered, setTendered] = useState('');
  const [parts, setParts] = useState<{ key: string; method: string; amount: string }[]>([]);
  const [usePts, setUsePts] = useState(0);
  const [voucher, setVoucher] = useState<Record<string, unknown> | null>(null);
  const [insKey, setInsKey] = useState('');
  const [memberNo, setMemberNo] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [custQ, setCustQ] = useState('');
  const [saleId, setSaleId] = useState(() => crypto.randomUUID());
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [subs, setSubs] = useState<{ p: Product; list: Product[] } | null>(null);
  const [cdForm, setCdForm] = useState<ControlledDetails | null>(null);
  const cdRef = useRef<ControlledDetails | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { data: till } = useTill();
  const mode = wholesale ? 'wholesale' : 'retail';
  const { data: heldDrafts } = useQuery('held', mode);
  const held = (heldDrafts ?? []).map((x) => x['data'] as HeldSnap);
  const [slip, setSlip] = useState<(HeldSnap & { code: string }) | null>(null);
  const products = till?.products ?? [];
  const customers = till?.customers ?? [];
  // Kits (src/kits.js): sold at the till next to the medicines; their stock is what their components make
  const catalog = useMemo(() => [...(till?.kits ?? []), ...(till?.products ?? [])], [till]);
  const byId = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);
  const prodById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const keys = useMemo(() => new Map(catalog.map((p) => [p.id, searchKey(p) as string])), [catalog]);
  const sellable = (pid: string) => prodById.get(pid)?.sellable ?? 0;
  /** a kit as it would be sold now, with this sale's swaps */
  const kitNow = (k: Product, swaps?: Record<string, string>) => kitView(k, prodById, { stockOf: sellable, swaps }) as Product & { canMake: number | null; cost: number; rx: boolean; controlled: boolean; services: LineKit['services']; short: { productId: string; missing: boolean; swappedFrom: string }[]; components: { productId: string; name: string; qty: number; cost: number; have: number; swappedFrom: string }[] };
  // a proforma being sold (Proformas → Sell): its lines, client and discount, and its id on the sale
  const [pfId, setPfId] = useState<string | null>(null);
  const [pfDone, setPfDone] = useState<Record<string, unknown> | null>(null);
  const { data: pfRec } = useQuery('proforma', pfParam ?? '');
  const [labelFor, setLabelFor] = useState<string | null>(null); // the line whose dispensing directions are being edited
  const [swapFor, setSwapFor] = useState<{ kit?: Product; lineId?: string; from: string } | null>(null);
  const customer: Customer | undefined = customers.find((c) => c.id === customerId);
  const priceOf = (p: Product) => (wholesale ? p.wholesale || p.price : p.price);

  // a typed search looks through every medicine (an out-of-stock one is found and says so), best first (src/search.js)
  const resultsFor = (query: string): Product[] => (query.trim() ? (searchProducts(catalog, query, (p: Product) => keys.get(p.id) ?? searchKey(p)) as Product[]).slice(0, 80) : []);
  const results = useMemo(() => resultsFor(find), [find, catalog, keys]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setActive(0), [find]);

  const d = s.decimals;
  const mm = (v: number) => toMinor(v, d);
  // money and payment as today's till (POS.jsx), from the same function the data worker checks the sale with
  const methods = till?.methods ?? [];
  const payment = method || methods[0]?.name || 'Cash';
  const insured = till?.schemes.find((x) => x.key === insKey) ?? null;
  const P = useMemo(() => priceSale({
    lines: lines.map((l) => ({ id: l.productId, price: l.price, qty: l.qty })), products: byId as ReadonlyMap<string, Record<string, unknown>>, settings: till?.settings ?? {}, decimals: d,
    discount: Number(discount) || 0, customerId: customer?.id ?? 'walk-in', pointsBalance: customer?.points ?? 0, usePoints: usePts, voucher, scheme: insured?.scheme ?? null,
    methods, payment, tendered, parts,
  }), [lines, byId, till, d, discount, customer, usePts, voucher, insured, methods, payment, tendered, parts]);
  const { subtotal, disc, vat, total, due, change } = P;
  const ptype = P.ptype;
  const canRedeem = maxRedeem(P.ptsBalance, subtotal - disc - P.rew.voucherValue, P.loyalty) as number;
  const startSplit = () => {
    const cashName = methods.find((m) => m.type === 'cash')?.name || methods[0]?.name || 'Cash';
    const other = methods.find((m) => m.name !== cashName && m.type !== 'momo')?.name || methods.find((m) => m.name !== cashName)?.name || cashName;
    setMethod(SPLIT);
    setParts((p) => (p.length ? p : [{ key: crypto.randomUUID(), method: cashName, amount: '' }, { key: crypto.randomUUID(), method: other, amount: '' }]));
  };
  const askVoucher = async () => {
    const code = await askText({ title: 'Voucher', message: 'Type or scan the voucher code.', confirmText: 'Use voucher', minLength: 3 });
    if (!code) return;
    const r = checkVoucher(till?.vouchers ?? [], code, s.today) as { ok: boolean; error?: string; voucher?: Record<string, unknown> };
    if (!r.ok) return toast('danger', String(r.error));
    const v = r.voucher!;
    if (v['customerId'] && v['customerId'] !== (customer?.id ?? 'walk-in')) return toast('warn', `Voucher ${String(v['code'])} is for ${customers.find((c) => c.id === v['customerId'])?.name || 'another client'}: choose that client first`);
    setVoucher(v);
    toast('ok', `Voucher ${String(v['code'])}: ${fmt(Math.min(Number(v['value']) || 0, subtotal - disc))} off`);
  };

  // ---- sales on hold (POS.jsx): serve the next customer while one is still deciding, then switch back. A held sale is
  // today's draft record with today's cart lines, so it follows its owner to another device, new app or old.
  const snapshot = (): HeldSnap => ({
    id: crypto.randomUUID(), at: new Date().toISOString(),
    cart: lines.map((l) => ({ id: l.productId, name: l.name, price: l.price, cost: l.cost, qty: l.qty, max: l.max, rx: l.rx, controlled: l.controlled, allowExpired: !!l.allowExpired, expiredReason: l.expiredReason ?? '', ...(l.preferBatch ? { preferBatch: l.preferBatch } : {}), ...(l.pack ? { pack: l.pack } : {}), ...(l.kit ? { kit: l.kit, swaps: l.swaps ?? {}, acked: !!l.acked } : {}), ...(l.directions ? { directions: l.directions } : {}) })),
    customerId: customer?.id ?? 'walk-in', discount, payment, tendered, insKey, memberNo, ...(payment === SPLIT ? { parts: parts.map(({ method: m, amount }) => ({ key: crypto.randomUUID(), method: m, amount })) } : {}),
  });
  const loadSale = (x: Partial<HeldSnap>) => {
    cdRef.current = null;
    // stock may have moved while the sale was on hold: each line's limit is today's stock
    setLines((x.cart ?? []).map((l) => {
      const p = byId.get(l.id);
      const pk = l.pack && Number(l.pack.size) > 1 ? { name: String(l.pack.name), size: Number(l.pack.size), price: Number(l.pack.price) || 0 } : null;
      const step = pk?.size ?? 1;
      // a pack line keeps whole packs: what the stock holds now, rounded down to whole packs (at least one)
      const qty = p ? Math.max(step, Math.min(l.qty, Math.floor(Math.max(step, p.stock) / step) * step)) : l.qty;
      return { productId: l.id, name: l.name, price: Number(l.price) || 0, cost: Number(l.cost) || 0, qty, max: p ? p.stock : Number(l.max) || l.qty, unit: p?.unit ?? '', rx: !!(p?.rx ?? l.rx), controlled: !!(p?.controlled ?? l.controlled), allowExpired: !!l.allowExpired, expiredReason: l.expiredReason ?? '', ...(l.preferBatch ? { preferBatch: l.preferBatch } : {}), ...(pk ? { pack: pk } : {}), ...(l.kit ? { kit: l.kit, swaps: l.swaps ?? {}, acked: !!l.acked } : {}), ...(l.directions ? { directions: l.directions } : {}) };
    }));
    setCustomerId(x.customerId && x.customerId !== 'walk-in' ? x.customerId : ''); setDiscount(String(x.discount ?? ''));
    setMethod(methods.some((m) => m.name === x.payment) || (x.payment === SPLIT && x.parts?.length) ? String(x.payment) : ''); setTendered(String(x.tendered ?? ''));
    setParts(x.payment === SPLIT && Array.isArray(x.parts) ? x.parts.filter((p) => methods.some((m) => m.name === p.method)).map((p) => ({ key: p.key || crypto.randomUUID(), method: p.method, amount: String(p.amount ?? '') })) : []);
    setInsKey(x.insKey ?? ''); setMemberNo(x.memberNo ?? '');
    setUsePts(0); setVoucher(null); // points and vouchers are taken when the sale is charged, never held
    setSaleId(crypto.randomUUID());
  };
  const changeHeld = async (out: string[], add: HeldSnap[], first = false) => {
    try { await call('changeHeld', mode, out, add as unknown as Record<string, unknown>[] as never, first); return true; } catch (e) { toast('danger', 'The held sales could not be saved: ' + (e as Error).message); return false; }
  };
  const holdSale = async () => {
    if (s.training) return toast('info', 'Training mode: sales are not held. Turn training off to hold a real sale.');
    if (!lines.length) return toast('info', 'Nothing to hold: the sale is empty');
    const snap = snapshot();
    if (!(await changeHeld([], [snap]))) return;
    loadSale({}); focusSearch();
    toast('info', 'Sale on hold. Tap it above the sale to carry on.', { label: 'Print a slip', run: () => setSlip({ ...snap, code: slipCode(snap.id) as string }) });
  };
  const resumeSale = async (id: string) => {
    const x = held.find((h) => h.id === id);
    if (!x) return;
    if (!(await changeHeld([id], lines.length ? [snapshot()] : []))) return;
    loadSale(x); focusSearch();
  };
  const openSlip = async (code: string) => {
    const d = await call('slip', code).catch(() => null);
    if (!d || String(d['mode'] || 'retail') !== mode) return toast('warn', d ? `Slip ${code} is a ${String(d['mode'])} sale: open it on the ${String(d['mode'])} till` : `No sale on hold here has the slip ${code} (already paid, or held at another branch?)`);
    if (!(await changeHeld([d.id], lines.length ? [snapshot()] : []))) return;
    loadSale(d['data'] as HeldSnap); focusSearch();
    toast('ok', `Slip ${code} opened: ${d['userName'] ? `held by ${String(d['userName'])}, ` : ''}check the items and charge it`);
  };
  const heldLabel = (h: HeldSnap) => {
    const c = customers.find((x) => x.id === h.customerId);
    return c ? c.name.split(/\s+/)[0]! : h.cart[0]?.name.split(/\s+/).slice(0, 2).join(' ') || 'Sale';
  };
  const heldTotal = (h: HeldSnap) => h.cart.reduce((a, l) => a + l.price * l.qty, 0) - (Number(h.discount) || 0);
  const discardHeld = async (h: HeldSnap) => {
    if (!(await ask({ title: 'Discard this held sale?', message: `${h.cart.length} item(s) · ${fmt(heldTotal(h))}`, confirmText: 'Discard', danger: true }))) return;
    await call('discardHeld', h.id, heldLabel(h), fmt(heldTotal(h))).catch((e: Error) => toast('danger', e.message));
  };

  const noteMissed = (what: { productId: string | null; name: string }) => {
    void call('noteMissed', what).then(
      (r) => toast('ok', `Noted: a customer asked for ${String(r['name'] || byId.get(String(r['productId']))?.name || 'it')}. Reorder shows it.`),
      (e: Error) => toast('warn', e.message));
  };

  const focusSearch = () => searchRef.current?.focus();
  // a kit: the warning first (once per sale), then one more kit if its components (after any swap) make one
  const kitMost = (v: ReturnType<typeof kitNow>, id: string) => {
    const others = basketDemand(lines.filter((l) => l.productId !== id).map(asCartLine)) as Map<string, number>; // what the rest of the basket already takes
    return v.canMake == null ? Infinity : Math.min(v.canMake, ...v.components.map((c) => Math.floor((c.have - (others.get(c.productId) || 0)) / c.qty)));
  };
  const kitLine = (k: Product, v: ReturnType<typeof kitNow>, swaps: Record<string, string>, most: number): Line => ({
    productId: k.id, name: k.name, price: priceOf(v), cost: v.cost, qty: 1, max: most, unit: 'Kit', rx: v.rx, controlled: v.controlled, swaps,
    kit: { icon: k.kitInfo?.kit.icon, color: k.kitInfo?.kit.color, warning: k.kitInfo?.kit.warning || '', ack: !!k.kitInfo?.kit.ack, services: v.services,
      components: v.components.map((c) => ({ productId: c.productId, name: c.name, qty: c.qty, cost: c.cost, ...(c.swappedFrom ? { swappedFrom: c.swappedFrom, swappedFromName: prodById.get(c.swappedFrom)?.name || '' } : {}) })) },
  });
  const addKit = async (k: Product) => {
    const inCart = lines.find((l) => l.productId === k.id);
    const w = k.kitInfo?.kit;
    if (!inCart && w?.warning && !(await ask({ title: `${k.name}: before you sell it`, message: w.warning + (w.ack ? '\n\nYou will tick that the client was told before charging.' : ''), confirmText: 'Add the kit' }))) return;
    const v = kitNow(k, inCart?.swaps);
    const most = kitMost(v, k.id);
    const want = (inCart?.qty || 0) + 1;
    if (most < want) {
      const c = v.short?.[0];
      if (c && !c.missing) { toast('warn', `${k.name}: ${String(shortText(v))}. Swap it for another medicine for this sale, or sell fewer kits.`); return setSwapFor({ kit: k, ...(inCart ? { lineId: inCart.productId } : {}), from: c.swappedFrom || c.productId }); }
      return toast('danger', `${k.name}: ${most <= 0 ? 'none can be made' : `only ${most} can be made`} (${String(shortText(v)) || 'not enough stock'})`);
    }
    setLines((ls) => (inCart ? ls.map((l) => (l.productId === k.id ? { ...l, qty: want, max: most } : l)) : [...ls, kitLine(k, v, {}, most)]));
    setFind('');
    focusSearch();
  };
  /** swap one of a kit's medicines for another for this sale only */
  const swapComponent = (to: string) => {
    if (!swapFor) return;
    const { kit: k0, lineId, from } = swapFor;
    const k = k0 || byId.get(lineId!); if (!k) return;
    const line = lines.find((l) => l.productId === (lineId || k.id));
    const swaps = { ...(line?.swaps || {}) };
    if (to === from) delete swaps[from]; else swaps[from] = to;
    const v = kitNow(k, swaps);
    const most = kitMost(v, k.id);
    if (most < (line?.qty || 1)) return toast('warn', `Still not enough: ${String(shortText(v)) || 'not enough stock'}`);
    const next = { ...kitLine(k, v, swaps, most), qty: line?.qty || 1, price: line?.price ?? priceOf(v), acked: line?.acked || false };
    setLines((ls) => (line ? ls.map((l) => (l.productId === line.productId ? next : l)) : [...ls, next]));
    setSwapFor(null);
    if (to !== from) toast('info', `${prodById.get(to)?.name} instead of ${prodById.get(from)?.name} in this ${k.name}`);
  };
  const add = async (p: Product) => {
    if (p.isKit) return addKit(p);
    if (p.stock <= 0) {
      const g = genericKey(p.generic || p.name) as string;
      const list = g ? products.filter((x) => x.id !== p.id && x.stock > 0 && genericKey(x.generic || x.name) === g).slice(0, 8) : [];
      if (list.length) return setSubs({ p, list });
      return toast('danger', `${p.name} is out of stock${till?.branchName ? ` at ${till.branchName}` : ''}`, { label: 'Customer asked: note it', run: () => noteMissed({ productId: p.id, name: p.name }) });
    }
    // FEFO: expired batches are only used if the pharmacist confirms, with a reason (audited, flags the sale)
    const inCart = lines.find((l) => l.productId === p.id);
    let allowExpired = inCart?.allowExpired ?? false;
    let expiredReason = inCart?.expiredReason ?? '';
    const step = inCart?.pack?.size || 1;
    if (inCart && inCart.qty + step > p.stock) return toast('warn', `Only ${p.stock} ${p.unit || 'units'} of ${p.name} in stock`);
    // asked only when what is added now must come from expired batches (the unexpired stock is all in the cart already)
    if (!allowExpired && (inCart?.qty ?? 0) + step > p.sellable) {
      if (!(await ask({ title: 'Only expired stock left', message: `All remaining ${p.name} stock has expired. Sell expired stock anyway?`, confirmText: 'Sell expired', danger: true }))) return;
      const reason = await askText({ title: 'Why sell expired stock?', message: 'This is written to the audit log and flags the sale.', confirmText: 'Confirm', minLength: 3 });
      if (!reason) return;
      allowExpired = true;
      expiredReason = reason;
    }
    // not sold loose (Selling units): only whole packs, so none to sell when the stock is less than the smallest one
    const settings = till?.settings ?? {};
    if (!inCart && !soldLoose(p) && p.packs.length && !startPack(p, settings, wholesale)) return toast('warn', `${p.name} is sold only by ${p.packs.map((k) => k.name.toLowerCase()).join(' or ')}: not a whole one in stock (${p.stock} ${(p.unit || 'unit').toLowerCase()}s)`);
    setLines((ls) => {
      const line = ls.find((l) => l.productId === p.id);
      if (line) return ls.map((l) => (l.productId === p.id ? { ...l, allowExpired, expiredReason, qty: Math.min(l.qty + (l.pack?.size || 1), p.stock) } : l));
      const first: Line = { productId: p.id, name: p.name, price: priceOf(p), cost: p.cost, qty: 1, max: p.stock, unit: p.unit, rx: p.rx, controlled: p.controlled, allowExpired, expiredReason };
      // the unit set for this medicine in Selling units (a strip, a pair…), else retail sells single units and wholesale
      // whole packs (Settings → Receipts & stock); a medicine not sold loose starts on its smallest pack. Switchable.
      const k = startPack(p, settings, wholesale) as Product['packs'][number] | null;
      if (k && Number(k.size) <= p.stock) { const pp = packPrice(k, priceOf(p), wholesale) as number, size = Number(k.size); return [...ls, { ...first, pack: { name: k.name, size, price: pp }, price: pp / size, qty: size }]; }
      return [...ls, first];
    });
    setFind('');
    focusSearch();
  };
  // GS1 DataMatrix: the pack's own expiry and batch (src/gs1.js); an expired pack is refused, its batch is taken first
  const scanPack = async (g: { gtin: string; expiry?: string; batch?: string }) => {
    const p = findByGtin(products, g.gtin) as Product | null;
    if (!p) return toast('warn', `No medicine has the product number ${g.gtin}`);
    if (g.expiry && g.expiry < s.today) return toast('danger', `This ${p.name} pack expired on ${g.expiry}: take it off the shelf, don't sell it`);
    const b = g.batch ? p.batches.find((x) => x.batch === g.batch && x.qty > 0) : undefined;
    await add(p);
    if (b) setLines((ls) => ls.map((l) => (l.productId === p.id ? { ...l, preferBatch: b.id } : l)));
  };
  const setQty = (i: number, v: number) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, qty: Math.max(1, Math.min(Number(v) || 1, l.max)) } : l)));
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  // Packs (strip, box…): stock and line.qty stay in the medicine's smallest unit; a pack line counts whole packs
  const stepOf = (l: Line) => l.pack?.size || 1;
  const setCount = (i: number, n: number | string) => {
    const l = lines[i]; if (!l) return;
    const size = stepOf(l), most = Math.floor(l.max / size);
    if (Number(n) > most) toast('warn', l.kit ? `Only ${most} ${l.name} can be made from the stock` : `Only ${most} ${l.pack ? l.pack.name.toLowerCase() + (most === 1 ? '' : 's') + ' ' : ''}in stock`);
    setQty(i, Math.max(1, Math.min(Math.round(Number(n) || 1), Math.max(1, most))) * size);
  };
  const looseOf = (p: Product | undefined) => !p || !p.packs.length || (soldLoose(p) as boolean); // single units offered?
  const choosePack = (i: number, name: string) => {
    const l = lines[i]; const p = l && byId.get(l.productId); if (!l || !p) return;
    const k = p.packs.find((x) => x.name === name);
    if (!k && !soldLoose(p)) return toast('warn', `${p.name} isn't sold as single ${(p.unit || 'unit').toLowerCase()}s (Selling units)`);
    if (!k) return setLine(i, { pack: null, price: priceOf(p), qty: Math.max(1, Math.min(l.qty, l.max)) });
    const size = Number(k.size);
    if (size > l.max) return toast('warn', `Not a whole ${k.name.toLowerCase()} in stock (${l.max} left)`);
    const pp = packPrice(k, priceOf(p), wholesale) as number; // the pack's own retail or wholesale price, else unit price × size
    setLine(i, { pack: { name: k.name, size, price: pp }, price: pp / size, qty: size });
  };
  const remove = (i: number) => {
    const gone = lines[i];
    if (!gone) return;
    setLines((ls) => ls.filter((_, k) => k !== i));
    toast('info', `Removed ${gone.name}`, { label: 'Undo', run: () => setLines((ls) => (ls.some((l) => l.productId === gone.productId) ? ls : [...ls.slice(0, i), gone, ...ls.slice(i)])) });
  };

  // "/" commands typed in the search box, as in today's till (POS.jsx runCommand)
  const runCommand = (text: string): string | null => {
    const t = text.trim().toLowerCase().replace(/\s+/g, ' ');
    const rowOf = (n: string) => { const i = Number(n) - 1; return Number.isInteger(i) && i >= 0 && i < lines.length ? i : -1; };
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^([+-])\s?qty (\d+)(?: (\d+))?$/))) {
      const i = rowOf(m[2]!); if (i < 0) return `There is no line ${m[2]}`;
      const by = Number(m[3] || 1) * (m[1] === '+' ? 1 : -1), now1 = lines[i]!.qty / stepOf(lines[i]!);
      if (now1 + by <= 0) { remove(i); return `Line ${m[2]} removed`; }
      setCount(i, now1 + by); return null;
    }
    if ((m = t.match(/^qty (\d+) (\d+)$/))) { const i = rowOf(m[1]!); if (i < 0) return `There is no line ${m[1]}`; setCount(i, Number(m[2])); return null; }
    if ((m = t.match(/^void (\d+)$/))) { const i = rowOf(m[1]!); if (i < 0) return `There is no line ${m[1]}`; remove(i); return null; }
    if ((m = t.match(/^disc (\d+) (\d+(?:\.\d+)?)%?$/))) {
      const i = rowOf(m[1]!), pct = Number(m[2]); if (i < 0) return `There is no line ${m[1]}`;
      if (!can('pos.price_edit')) return 'You are not allowed to change prices';
      if (!(pct > 0 && pct < 100)) return 'A discount is between 1 and 99%';
      const fct = 1 - pct / 100;
      setLines((ls) => ls.map((l, k) => (k === i ? { ...l, price: round(l.price * fct, 2) as number, ...(l.pack ? { pack: { ...l.pack, price: round(l.pack.price * fct, d) as number } } : {}) } : l))); return null;
    }
    if ((m = t.match(/^disc (\d+(?:\.\d+)?)%?$/))) {
      if (!can('pos.discount')) return 'You are not allowed to give discounts';
      const pct = Number(m[1]); if (!(pct > 0 && pct < 100)) return 'A discount is between 1 and 99%';
      setDiscount(String(Math.round((subtotal * pct) / 100 * 10 ** d) / 10 ** d)); return null;
    }
    if (t === 'hold') { void holdSale(); return null; }
    if (t === 'pay' || t === 'checkout' || t === 'charge') { void checkout(); return null; }
    return 'Not a command. Try +qty 2, -qty 2, qty 2 5, void 2, disc 2 10, disc 10, hold or pay';
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.altKey || e.ctrlKey) return;
    if (e.key === 'Escape') { setFind(''); setActive(0); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, Math.max(0, results.length - 1))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    if (e.key !== 'Enter') return;
    e.preventDefault(); // the scanner's Enter must not also press a button in a dialog the item opens
    if (!till) return void toast('info', 'The medicines are still loading: scan again in a moment');
    const text = find;
    if (text.startsWith('/')) { const err = runCommand(text.slice(1)); if (err) toast('warn', err); else setFind(''); return; }
    const slipQ = asSlipCode(text) as string;
    if (slipQ) { setFind(''); void openSlip(slipQ); return; }
    const g = parseGs1(text) as { gtin: string; expiry?: string; batch?: string } | null;
    if (g) { setFind(''); void scanPack(g); return; }
    const exact = catalog.find((p) => p.barcode && p.barcode === text.trim()); // a kit's label scans too
    if (exact) return void add(exact);
    if (/^\d{6,}$/.test(text.trim())) return void toast('warn', `No medicine has the barcode ${text.trim()}`); // a scan that matched nothing: never guess
    const shown = resultsFor(text);
    if (shown[active]) void add(shown[active]!);
  };

  // badges: a loyal (regular) client, what they owe or have in credit, else a standard account (POS.jsx custBadges)
  const badges = useMemo(() => {
    if (!customer) return [{ k: 'std', text: 'Walk-in · standard' }];
    const out: { k: string; text: string }[] = [];
    if (customer.visits >= LOYAL_VISITS) out.push({ k: 'loyal', text: `Loyalty member · ${customer.visits} visits` });
    if (customer.owed > 0.5) out.push({ k: 'credit', text: `Balance due ${fmt(customer.owed)}` });
    else if (customer.owed < -0.5) out.push({ k: 'credit', text: `Store credit ${fmt(-customer.owed)}` });
    if (!out.length) out.push({ k: 'std', text: `Standard account${customer.visits ? ` · ${customer.visits} visit${customer.visits === 1 ? '' : 's'}` : ''}` });
    return out;
  }, [customer, fmt]);
  const custMatches = useMemo(() => {
    const f = custQ.trim().toLowerCase();
    if (!f) return [];
    const digits = f.replace(/\D/g, '');
    return customers.filter((c) => c.name.toLowerCase().includes(f) || (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits))).slice(0, 8);
  }, [custQ, customers]);
  const safety = useMemo(() => safetyCheck(lines.map((l) => ({ id: l.productId, name: l.name })), products, customer ?? null) as { level: string; findings: { level: string; text: string }[] }, [lines, products, customer]);

  const reset = () => {
    setLines([]); setDiscount(''); setTendered(''); setParts([]); setCustomerId(''); setMethod(''); setUsePts(0); setVoucher(null); setInsKey(''); setMemberNo('');
    setSaleId(crypto.randomUUID()); cdRef.current = null; setPfId(null);
  };
  // Load a proforma into the basket (Proformas → Sell), once the medicines are here; the link is cleared so a reload
  // or the next sale never converts it again
  useEffect(() => {
    if (!pfParam || !pfRec || !till) return;
    const items = (pfRec['items'] as (HeldLine & { kit?: LineKit })[]) ?? [];
    setLines(items.map((i) => { const p = byId.get(i.id); return { productId: i.id, name: i.name, price: Number(i.price) || 0, cost: Number(i.cost) || 0, qty: Number(i.qty) || 1, max: p?.stock ?? 0, unit: p?.unit ?? '', rx: !!p?.rx, controlled: !!p?.controlled, ...(i.kit ? { kit: i.kit, swaps: i.swaps ?? {} } : {}) }; }));
    setCustomerId(pfRec['customerId'] && pfRec['customerId'] !== 'walk-in' ? String(pfRec['customerId']) : '');
    setDiscount(String(Number(pfRec['discount']) || ''));
    setPfId(String(pfRec.id));
    location.hash = wholesale ? '/pos/wholesale' : '/pos';
  }, [pfParam, pfRec, till]); // eslint-disable-line react-hooks/exhaustive-deps
  /** F10: the basket as a quotation (POS.jsx saveProforma); the till is cleared */
  const saveProforma = async () => {
    if (s.training) return toast('info', 'Training mode: proformas are not saved. Turn training off to make a real one.');
    if (!lines.length) return;
    if (P.rew.total > 0) return toast('warn', 'Take the loyalty points or voucher off first: they are used when the sale is charged, not on a quotation');
    if (!(await ask({ title: 'Save as a proforma?', message: 'The sale is saved as a quotation and the till is cleared.', confirmText: 'Save proforma' }))) return;
    try {
      const pf = await call('saveProforma', {
        id: crypto.randomUUID(), type: wholesale ? 'wholesale' : 'retail',
        lines: lines.map((l) => ({ productId: l.productId, name: l.name, price: (l.price * 10 ** d) as Minor, qty: toMicro(l.qty), cost: mm(l.cost), ...(l.kit ? { kit: { swaps: l.swaps ?? {} } } : {}) })),
        ...(disc ? { discount: mm(disc) as Minor } : {}), ...(customer ? { customerId: customer.id } : {}),
      });
      setPfDone(pf);
      reset();
    } catch (e) { toast('danger', 'The proforma was not saved: ' + (e as Error).message); }
  };

  /** a kit line's medicines and the other lines together must be in stock: the first one short, in words ('' = fine) */
  const basketShort = () => {
    const kitIds = new Set(lines.filter((l) => l.kit).flatMap((l) => l.kit!.components.map((c) => c.productId)));
    const expiredOk = new Set(lines.filter((l) => !l.kit && l.allowExpired).map((l) => l.productId));
    for (const [pid, need] of basketDemand(lines.map(asCartLine)) as Map<string, number>) {
      if (!kitIds.has(pid) || expiredOk.has(pid)) continue;
      const have = sellable(pid);
      if (need > have + 1e-9) return `${prodById.get(pid)?.name || 'A medicine'}: this sale needs ${need} (kits included) but only ${have} can be sold`;
    }
    return '';
  };
  const checkout = async (): Promise<void> => {
    if (!lines.length) return;
    // a kit whose warning must be given: the cashier ticks it on the line before charging
    const unticked = lines.find((l) => l.kit?.ack && !l.acked);
    if (unticked) return toast('warn', `${unticked.name}: tick that the client was given the warning before charging`);
    const short = basketShort();
    if (short) return toast('danger', short);
    if (ptype === 'split' && !P.settled!.ok) return toast('danger', String(P.settled!.error));
    const credit = P.onCredit;
    if (credit && !customer) return toast('warn', 'Select a registered customer for a credit sale');
    if (till?.clientCapture === 'required' && !customer) return toast('warn', 'Choose or add the client for this sale');
    if (insured && !customer) return toast('warn', 'Choose the insured client for this sale');
    if (insured && !memberNo.trim()) return toast('warn', `Enter the client's ${insured.insurer} member number`);
    if (ptype === 'cash' && tendered !== '' && change < 0) return toast('danger', `Amount tendered is less than ${P.split ? 'the client pays' : 'the total'}`);
    const maxDisc = till?.maxDiscount;
    if (maxDisc != null && disc > 0 && subtotal > 0 && !pfId && (disc / subtotal) * 100 > maxDisc + 1e-9)
      return toast('danger', `Your role may give at most ${maxDisc}% discount (${fmt(Math.floor((subtotal * maxDisc) / 100))} on this sale)`);
    // controlled drugs: patient, prescriber and prescription go in the register (asked once per sale)
    if (lines.some((l) => l.controlled) && !cdRef.current) return setCdForm({ patient: customer?.name ?? '', idNo: customer?.phone ?? '', prescriber: '', prescriberReg: '', rxNo: '' });
    // Cancel has the focus: an Enter from a barcode scanner must not confirm a prescription nobody checked
    if (lines.some((l) => l.rx) && !lines.some((l) => l.controlled) && !(await ask({ title: 'Prescription-only medicine', message: 'Confirm that a valid prescription has been checked for the Rx items in this sale.', confirmText: 'Prescription verified', focusCancel: true }))) return;
    let safetyReason: string | undefined;
    if (safety.level === 'major') {
      const major = safety.findings.filter((f) => f.level === 'major').map((f) => f.text);
      if (!(await ask({ title: 'Major allergy or interaction', message: major.join('\n') + '\n\nSell anyway?', confirmText: 'Sell anyway', danger: true }))) return;
      const reason = await askText({ title: 'Why sell despite the warning?', message: 'This is written to the audit log with the sale.', confirmText: 'Confirm', minLength: 3 });
      if (!reason) return;
      safetyReason = reason;
    }
    let creditOverReason: string | undefined;
    if (credit && customer) {
      const over = overLimit({ limit: customer.creditLimit, owed: customer.owed, total: due, tendered: ptype === 'split' ? P.settled!.paid : P.paid }) as { limit: number; owed: number; adds: number } | null;
      if (over && !till?.finance) {
        const reason = await askText({ title: 'Over the credit limit', message: `${customer.name} owes ${fmt(over.owed)}. This sale adds ${fmt(over.adds)} on credit, over the limit of ${fmt(over.limit)}. Why sell on credit anyway? The reason is recorded in the audit log and the owner is told.`, confirmText: 'Sell on credit', minLength: 3 });
        if (!reason) return;
        creditOverReason = reason;
      }
    }
    const r = await run(() => call('sell', {
      id: saleId, type: wholesale ? 'wholesale' : 'retail', payment,
      ...(ptype === 'credit' ? { paid: mm(Number(tendered) || 0) } : {}), ...(ptype === 'cash' && tendered !== '' ? { tendered: mm(Number(tendered) || 0) } : {}),
      ...(ptype === 'split' ? { parts: parts.map((p) => ({ method: p.method, amount: Number(p.amount) || 0 })) } : {}),
      ...(P.rew.points ? { usePoints: P.rew.points } : {}), ...(voucher ? { voucherCode: String(voucher['code']) } : {}),
      ...(insured ? { insurance: { key: insured.key, memberNo } } : {}),
      lines: lines.map((l) => ({
        // the till's own price, unrounded, as today's till keeps it (a line discount leaves cents); a pack line sends its pack
        productId: l.productId, name: l.name, price: (l.price * 10 ** d) as Minor, qty: toMicro(l.qty), cost: mm(l.cost),
        ...(l.pack ? { pack: { name: l.pack.name, size: l.pack.size } } : {}), ...(l.kit ? { kit: { swaps: l.swaps ?? {}, acked: !!l.acked } } : {}), ...(l.directions && !l.kit ? { directions: l.directions } : {}),
        ...(l.allowExpired ? { allowExpired: { reason: l.expiredReason || 'no reason given' } } : {}), ...(l.preferBatch ? { preferBatch: l.preferBatch } : {}),
      })),
      ...(disc ? { discount: mm(disc) as Minor } : {}),
      ...(customer ? { customerId: customer.id, customerName: customer.name } : {}),
      ...(cdRef.current ? { controlled: cdRef.current } : {}), ...(pfId ? { proformaId: pfId } : {}),
      ...(safetyReason ? { safetyReason } : {}), ...(creditOverReason ? { creditOverReason } : {}),
    }).catch((e: unknown) => {
      // another device changed the client or the stock since: the data worker asks for what it needs
      if (e instanceof AppError && e.needs === 'controlled') cdRef.current = null;
      throw e;
    }), (x) => `${String(x.sale['number'])} recorded${x.duplicate ? ' (already saved)' : ''}`);
    if (!r) return;
    setReceiptId(r.sale.id);
    reset();
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'F9' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); void checkout(); }
      if (e.altKey && (e.key === 'h' || e.key === 'H')) { e.preventDefault(); void holdSale(); }
      if (e.key === 'F10') { e.preventDefault(); void saveProforma(); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  if (!can(wholesale ? 'pos.wholesale' : 'pos.sell')) return <Notice tone="warn">Your role cannot sell here.</Notice>;
  return (
    <>
      <PageHead title={wholesale ? 'POS – Wholesale' : 'POS – Retail'} lead="Type a name or scan a barcode. Enter adds the highlighted medicine, F9 completes the sale. Type / for commands (/qty 2 5, /void 2, /disc 10, /pay)." />
      <div className="pos">
        <section className="panel">
          <label className="search"><Search size={18} aria-hidden /><span className="sr">Find a medicine</span>
            <input ref={searchRef} autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a medicine…" autoComplete="off"
              role="combobox" aria-expanded={!!find} aria-controls="pos-results" aria-activedescendant={results[active] ? `res-${results[active]!.id}` : undefined}
              onKeyDown={onSearchKey} />
          </label>
          {find && !find.startsWith('/') && (
            <ul className="results" id="pos-results" role="listbox" aria-label="Matching medicines">
              {results.map((p, i) => (
                <li key={p.id} role="presentation">
                  <button id={`res-${p.id}`} role="option" aria-selected={i === active} onClick={() => void add(p)} onMouseEnter={() => setActive(i)}>
                    {p.kitInfo ? <>
                      {/* a kit looks different from a medicine: its colour, a KIT badge, what it holds and how many can be made */}
                      <span className="nm kit-nm" style={{ '--kit': p.kitInfo.kit.color || '#be185d' } as React.CSSProperties}><Package size={14} aria-hidden className="kit-ic" />{p.name} <span className="kit-badge">KIT</span>
                        <small>{[...p.kitInfo.components.map((c) => `${c.qty} × ${c.name}`), ...p.kitInfo.services.map((x) => x.name)].join(' · ')}</small></span>
                      <span className="st">{p.stock > 0 ? <Badge tone={p.stock <= 3 ? 'warn' : 'ok'}>{p.kitInfo.canMake == null ? 'Always' : `Can make ${p.stock}`}</Badge> : <Badge tone="danger">None can be made</Badge>}
                        {p.kitInfo.kit.warning && <Badge tone="warn">{p.kitInfo.kit.ack ? 'Warning to give' : 'Warning'}</Badge>}
                        {p.stock <= 3 && p.kitInfo.shortText && <small className="muted"> {p.kitInfo.shortText}</small>}</span>
                      <b>{fmt(priceOf(p))}<small className="muted"> / kit</small></b>
                    </> : <>
                    <span className="nm">{p.name}{p.rx && <> <Badge tone="info">Rx</Badge></>}{p.controlled && <> <Badge tone="danger">CD</Badge></>}<small>{[p.generic, p.category, p.unit].filter(Boolean).join(' · ')}</small></span>
                    <span className="st">{p.stock > 0 ? <Badge tone={p.low ? 'warn' : 'ok'}>{q(p.stock)} in stock</Badge> : <Badge tone="danger">Out of stock</Badge>}
                      {p.nextExpiry && <ExpiryBadge level={p.level} date={p.nextExpiry} />}</span>
                    <b>{fmt(priceOf(p))}</b>
                    </>}
                  </button>
                </li>
              ))}
              {!till && <li className="muted pad" role="status">Loading the medicines…</li>}
              {till && !results.length && <li className="muted pad">No medicine matches “{find}”. <button className="ghost sm" onClick={() => { noteMissed({ productId: null, name: find.trim() }); setFind(''); }}>Customer asked for it: note it</button></li>}
            </ul>
          )}
          <div className="sale-tabs" role="group" aria-label="Sales">
            <button aria-current="true" className="sale-tab on"><ShoppingCart size={13} aria-hidden />{lines.length ? `Now · ${fmt(total)}` : 'New sale'}</button>
            {held.map((h) => (
              <span key={h.id} className="sale-tab-wrap">
                <button className="sale-tab" title="Carry on with this sale" onClick={() => void resumeSale(h.id)}><PauseCircle size={13} aria-hidden />{heldLabel(h)} · {fmt(heldTotal(h))}</button>
                <button className="sale-tab-x" aria-label={`Discard held sale ${heldLabel(h)}`} title="Discard this held sale" onClick={() => void discardHeld(h)}><X size={11} /></button>
              </span>
            ))}
            <button className="sale-tab add" disabled={!lines.length} title="Put this sale on hold and start another (Alt+H)" onClick={() => void holdSale()}><Plus size={13} aria-hidden />Hold &amp; new</button>
          </div>
          <table className="tbl cart">
            <caption className="sr">Basket</caption>
            <thead><tr><th>#</th><th>Medicine</th><th className="num">Price</th><th>Quantity</th><th className="num">Amount</th><th><span className="sr">Remove</span></th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.productId} className={l.kit ? 'kit-line' : undefined} style={l.kit ? { '--kit': l.kit.color || '#be185d' } as React.CSSProperties : undefined}>
                  <td className="muted">{i + 1}</td>
                  <td>{l.kit && <Package size={14} aria-hidden className="kit-ic" />}{l.name}{l.kit && <> <span className="kit-badge">KIT</span></>}
                    {/* safety in words, not colour alone (POS.jsx) */}
                    {l.controlled ? <> <Badge tone="danger">CD · register</Badge></> : l.rx && <> <Badge tone="info">Rx only</Badge></>}
                    {l.allowExpired && <div title={`Expired stock, reason: ${l.expiredReason || '—'}`}><Badge tone="danger">Expired stock · reason recorded</Badge></div>}
                    {Number(l.price) < (l.cost || 0) && <small className="text-danger"> below cost{can('reports') ? ` (${fmt(l.cost)})` : ''}</small>}
                    {l.kit && (
                      <div className="kit-parts">
                        <small className="muted">Can make {l.max >= 999999 || l.max === Infinity ? 'any' : l.max} · per kit: </small>
                        {l.kit.components.map((c) => (
                          <span key={c.productId} className={'kit-part' + (c.swappedFrom ? ' swapped' : '')}>
                            {c.qty} × {c.name}{c.swappedFrom && <em> (for {c.swappedFromName})</em>}
                            <button type="button" className="link-btn" onClick={() => setSwapFor({ lineId: l.productId, from: c.swappedFrom || c.productId })} aria-label={`Swap ${c.name} in ${l.name}`}>swap</button>
                          </span>
                        ))}
                        {l.kit.services.map((x) => <span key={x.name} className="kit-part service">{x.name}</span>)}
                        {l.kit.warning && (l.kit.ack
                          ? <label className={'kit-ack' + (l.acked ? ' done' : '')}><input type="checkbox" checked={!!l.acked} onChange={(e) => setLine(i, { acked: e.target.checked })} /><span><AlertTriangle size={12} aria-hidden /> {l.kit.warning} <b>I told the client</b></span></label>
                          : <div className="kit-ack info"><AlertTriangle size={12} aria-hidden /> {l.kit.warning}</div>)}
                      </div>
                    )}
                    {!l.kit && <div className="line-tools"><button className={'link-btn' + (l.directions ? ' text-ok' : '')} title={l.directions ? 'Directions ✓' : 'Directions / label'} onClick={() => setLabelFor(l.productId)}><Tag size={12} aria-hidden />{l.directions ? 'Directions ✓' : 'Directions / label'}</button></div>}
                    <div className="sell-by">{(() => {
                      const p = byId.get(l.productId); const packs = p?.packs ?? [];
                      if (!packs.length) return null;
                      const opts: [string, string][] = [...(looseOf(p) ? [['', p?.unit || 'Unit'] as [string, string]] : []), ...packs.map((k) => [k.name, k.name] as [string, string])];
                      return packs.length <= 3
                        ? <span className="unit-toggle" role="radiogroup" aria-label={`Sell ${l.name} by`}>
                            {opts.map(([v, text]) => <button key={v || 'unit'} type="button" role="radio" aria-checked={(l.pack?.name || '') === v} className={(l.pack?.name || '') === v ? 'on' : ''} onClick={() => choosePack(i, v)}>{text}</button>)}
                          </span>
                        : <select className="pack-select" value={l.pack?.name || ''} onChange={(e) => choosePack(i, e.target.value)} aria-label="Sell by">
                            {looseOf(p) && <option value="">{p?.unit || 'Unit'}</option>}
                            {packs.map((k) => <option key={k.name} value={k.name}>{k.name} ({k.size})</option>)}
                          </select>;
                    })()}</div></td>
                  <td className="num">{l.pack
                      ? <input className="price-input" type="number" step="any" aria-label="Pack price" disabled={!can('pos.price_edit')} value={Math.round(l.price * l.pack.size * 100) / 100} onChange={(e) => { const v = Number(e.target.value); setLine(i, { price: v / l.pack!.size, pack: { ...l.pack!, price: v } }); }} />
                      : <input className="price-input" type="number" step="any" aria-label="Unit price" disabled={!can('pos.price_edit')} value={l.price} onChange={(e) => setLine(i, { price: Number(e.target.value) })} />}
                  </td>
                  <td>
                    <div className="stepper">
                      <button className="icon-btn sm" onClick={() => (l.qty > stepOf(l) ? setCount(i, l.qty / stepOf(l) - 1) : remove(i))} aria-label={`One less ${l.name}`}><Minus size={14} /></button>
                      <input type="number" min="1" value={l.qty / stepOf(l)} onChange={(e) => setCount(i, e.target.value)} aria-label={`Quantity of ${l.name}`} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focusSearch(); } }} />
                      <button className="icon-btn sm" onClick={() => setCount(i, l.qty / stepOf(l) + 1)} aria-label={`One more ${l.name}`}><Plus size={14} /></button>
                    </div>
                  </td>
                  <td className="num">{fmt(l.price * l.qty)}</td>
                  <td><button className="icon-btn sm" onClick={() => remove(i)} aria-label={`Remove ${l.name}`}><Trash2 size={14} /></button></td>
                </tr>
              ))}
              {!lines.length && <tr><td colSpan={6} className="muted pad"><ShoppingCart size={16} aria-hidden /> The basket is empty. Find a medicine above.</td></tr>}
            </tbody>
          </table>
          {safety.findings.length > 0 && (
            <Notice tone={safety.level === 'major' ? 'danger' : 'warn'}>
              <b>{safety.level === 'major' ? 'Major allergy or interaction' : 'Check before selling'}</b>
              <ul className="tight">{safety.findings.map((f) => <li key={f.text}>{f.text}</li>)}</ul>
            </Notice>
          )}
        </section>
        <aside className="panel pay" aria-label="Payment">
          <div className="field cust-find"><span><UserRound size={14} aria-hidden /> Client</span>
            {customer ? (
              <div className="row between"><b>{customer.name}</b><button className="ghost sm" onClick={() => setCustomerId('')} aria-label="Back to walk-in customer"><X size={14} aria-hidden /> Walk-in</button></div>
            ) : (
              <input value={custQ} onChange={(e) => setCustQ(e.target.value)} placeholder="Walk-in Customer · find by name or phone" aria-label="Find a client by name or phone" />
            )}
            {!customer && custMatches.length > 0 && (
              <ul aria-label="Matching clients">{custMatches.map((c) => <li key={c.id}><button onClick={() => { setCustomerId(c.id); setCustQ(''); focusSearch(); }}>{c.name}<small className="muted"> {c.phone}</small></button></li>)}</ul>
            )}
          </div>
          <div className="badges">{badges.map((b) => <Badge key={b.text} tone={b.k === 'credit' ? 'warn' : b.k === 'loyal' ? 'ok' : 'plain'}>{b.text}</Badge>)}</div>
          {customer?.allergies && !/^(none|nil|nkda|no known)/i.test(customer.allergies.trim()) && <Notice tone="danger">Allergy: {customer.allergies}</Notice>}
          {!!till?.schemes.length && (
            <div className="grid2">
              <label className="field"><span>Insurance</span><select value={insKey} onChange={(e) => setInsKey(e.target.value)}>
                <option value="">Not insured</option>{till.schemes.map((x) => <option key={x.key} value={x.key}>{x.insurer} · {String(x.scheme['name'])}</option>)}</select></label>
              {insured && <label className="field"><span>Member number</span><input value={memberNo} onChange={(e) => setMemberNo(e.target.value)} /></label>}
            </div>
          )}
          {customer && P.loyalty.on && (canRedeem > 0 || usePts > 0 || (till?.vouchers.length ?? 0) > 0) && (
            <div className="row gap wrap">
              {(canRedeem > 0 || usePts > 0) && <label className="field grow"><span>Use points (has {P.ptsBalance.toLocaleString()}, up to {canRedeem.toLocaleString()})</span>
                <input inputMode="numeric" value={usePts || ''} onChange={(e) => setUsePts(Math.max(0, Math.min(canRedeem, Math.floor(Number(e.target.value) || 0))))} placeholder="0" /></label>}
            </div>
          )}
          {(till?.vouchers.length ?? 0) > 0 && (voucher
            ? <p className="row between">Voucher {String(voucher['code'])} <button className="ghost sm" onClick={() => setVoucher(null)}>Remove</button></p>
            : <button className="ghost sm" onClick={() => void askVoucher()}>Voucher…</button>)}
          <dl className="sums">
            <dt>Subtotal</dt><dd>{fmt(subtotal)}</dd>
            {can('pos.discount') && <><dt><label htmlFor="disc">Discount{till?.maxDiscount != null ? ` (up to ${till.maxDiscount}%)` : ''}</label></dt><dd><input id="disc" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" /></dd></>}
            {P.rew.pointsValue > 0 && <><dt>Points ({P.rew.points})</dt><dd>−{fmt(P.rew.pointsValue)}</dd></>}
            {P.rew.voucherValue > 0 && <><dt>Voucher</dt><dd>−{fmt(P.rew.voucherValue)}</dd></>}
            {vat.tax > 0 && vat.breakdown.filter((r) => Number(r['tax'])).map((r) => <Fragment key={String(r['category'])}><dt>{breakdownLabel(r) as string}</dt><dd>{fmt(Number(r['tax']))}</dd></Fragment>)}
            <dt className="total">Total</dt><dd className="total">{fmt(total, true)}</dd>
            {P.split && <><dt>{insured?.insurer} pays</dt><dd>{fmt(P.split.insurer)}</dd><dt><b>The client pays</b></dt><dd><b>{fmt(due, true)}</b></dd></>}
          </dl>
          <fieldset className="methods"><legend>Paid by</legend>
            {methods.map((m) => <label key={m.name} className={'chipbtn' + (m.name === payment ? ' on' : '')}><input type="radio" name="pay" checked={m.name === payment} onChange={() => setMethod(m.name)} /> {m.name}</label>)}
            <label className={'chipbtn' + (payment === SPLIT ? ' on' : '')}><input type="radio" name="pay" checked={payment === SPLIT} onChange={startSplit} /> Split</label>
          </fieldset>
          {ptype === 'cash' && (
            <label className="field"><span>Cash given</span><input inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} placeholder={fmt(due)} /></label>
          )}
          {ptype === 'cash' && tendered !== '' && change > 0 && <p className="change">Change: <b>{fmt(change, true)}</b></p>}
          {ptype === 'credit' && (
            <label className="field"><span>Paid now (the rest goes on the client’s account)</span><input inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} placeholder="0" /></label>
          )}
          {ptype === 'split' && (
            <div className="stack" aria-label="Split payment">
              {parts.map((p, i) => (
                <div key={p.key} className="split-row">
                  <select aria-label={`Part ${i + 1}: method`} value={p.method} onChange={(e) => setParts(parts.map((x) => (x.key === p.key ? { ...x, method: e.target.value } : x)))}>
                    {methods.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}</select>
                  <input aria-label={`Part ${i + 1}: amount`} inputMode="decimal" value={p.amount} onChange={(e) => setParts(parts.map((x) => (x.key === p.key ? { ...x, amount: e.target.value } : x)))} placeholder="0" />
                  {parts.length > 2 && <button className="icon-btn sm" aria-label={`Remove part ${i + 1}`} onClick={() => setParts(parts.filter((x) => x.key !== p.key))}><X size={14} /></button>}
                </div>
              ))}
              <button className="ghost sm" onClick={() => setParts([...parts, { key: crypto.randomUUID(), method: methods[0]?.name ?? 'Cash', amount: '' }])}><Plus size={14} aria-hidden /> Another part</button>
              {P.settled && (P.settled.ok ? (P.settled.change > 0 ? <p className="change">Change: <b>{fmt(P.settled.change, true)}</b></p> : null) : <p className="muted">{String(P.settled.error).replace(/^(\d)/, (x) => x)}</p>)}
            </div>
          )}
          <button className="ghost" onClick={() => void saveProforma()} disabled={!lines.length} title="F10"><FileText size={16} aria-hidden /> Proforma</button>
          <button className="primary big-btn" onClick={() => void checkout()} disabled={busy || !lines.length}>{busy ? 'Saving…' : <>Complete sale <kbd>F9</kbd></>}</button>
          {till?.lastSaleId && <button className="ghost sm" onClick={() => setReceiptId(till.lastSaleId)}><Printer size={14} aria-hidden /> Reprint the last receipt</button>}
        </aside>
      </div>
      {subs && (
        <Dialog title={`${subs.p.name} is out of stock`} onClose={() => setSubs(null)}>
          <p className="muted"><Repeat size={14} aria-hidden /> In-stock alternatives with the same active ingredient:</p>
          <div className="subs">
            {subs.list.map((x) => (
              <button key={x.id} onClick={() => { setSubs(null); void add(x); }}><b>{x.name}</b><span>{fmt(priceOf(x))} · <span className="muted">{q(x.stock)} in stock</span></span></button>
            ))}
          </div>
          <div className="row-end"><button className="ghost" onClick={() => { noteMissed({ productId: subs.p.id, name: subs.p.name }); setSubs(null); }}>None of these: note that the customer asked for it</button></div>
        </Dialog>
      )}
      {labelFor && (() => {
        const i = lines.findIndex((l) => l.productId === labelFor);
        const line = lines[i];
        if (!line) return null;
        const dd: Directions = line.directions || { dose: '', freq: '', days: '', notes: [], patient: customer?.name ?? '' };
        const setD = (patch: Partial<Directions>) => setLine(i, { directions: { ...dd, ...patch } });
        const WARN = ['Take after meals', 'Take before meals', 'May cause drowsiness. Do not drive', 'Complete the full course', 'Shake well before use', 'Keep in a fridge (2–8 °C)', 'Avoid alcohol', 'For external use only'];
        const text = [dd.dose, dd.freq, dd.days && `for ${dd.days} days`].filter(Boolean).join(' ');
        const set: Record<string, unknown> = till?.settings ?? {};
        return (
          <Dialog title={`Directions – ${line.name}`} onClose={() => setLabelFor(null)}>
            <div className="grid2">
              <label className="field"><span>Dose</span><input list="dose-list" placeholder="e.g. 1 tablet" value={dd.dose} onChange={(e) => setD({ dose: e.target.value })} data-autofocus="" /></label>
              <label className="field"><span>How often</span><input list="freq-list" placeholder="e.g. 3 times a day" value={dd.freq} onChange={(e) => setD({ freq: e.target.value })} /></label>
              <label className="field"><span>For how many days</span><input type="number" min="0" value={dd.days} onChange={(e) => setD({ days: e.target.value })} /></label>
              <label className="field"><span>Patient name</span><input value={dd.patient} onChange={(e) => setD({ patient: e.target.value })} /></label>
            </div>
            <datalist id="dose-list">{['1 tablet', '2 tablets', '½ tablet', '1 capsule', '5 ml', '10 ml', '2.5 ml', '1 sachet', '2 drops', 'Apply thinly'].map((x) => <option key={x} value={x} />)}</datalist>
            <datalist id="freq-list">{['once a day', 'twice a day', '3 times a day', '4 times a day', 'every 8 hours', 'at night', 'when needed (max 4 times a day)'].map((x) => <option key={x} value={x} />)}</datalist>
            <div className="chips-wrap" role="group" aria-label="Label warnings">{WARN.map((w) => <button key={w} type="button" className={'chip' + (dd.notes.includes(w) ? ' ok' : '')} aria-pressed={dd.notes.includes(w)} onClick={() => setD({ notes: dd.notes.includes(w) ? dd.notes.filter((x) => x !== w) : [...dd.notes, w] })}>{w}</button>)}</div>
            <div className="dispense-label print-area">
              <strong>{String(set['name'] ?? '')}</strong>{!!set['phone'] && <span> · {String(set['phone'])}</span>}
              <div className="dl-drug">{line.name} <span>× {line.qty}</span></div>
              <div className="dl-dir">{text || 'Directions…'}</div>
              {dd.notes.length > 0 && <div className="dl-notes">{dd.notes.join(' · ')}</div>}
              <div className="dl-foot"><span>{dd.patient || 'Patient'}</span><span>{dateText(new Date().toISOString())}</span></div>
            </div>
            <div className="row-end">
              <button className="ghost" onClick={() => { setLine(i, { directions: undefined }); setLabelFor(null); }}>Clear</button>
              <button className="ghost" onClick={() => window.print()}><Printer size={16} aria-hidden /> Print label</button>
              <button className="primary" onClick={() => setLabelFor(null)}>Done</button>
            </div>
          </Dialog>
        );
      })()}
      {swapFor && (() => {
        // the swap list: the same medicine first, then medicines sharing a word of its name (POS.jsx)
        const k = swapFor.kit || byId.get(swapFor.lineId!);
        const from = prodById.get(swapFor.from);
        const g = genericKey(from?.generic || from?.name || '') as string;
        const used = new Set((k ? kitNow(k).components : []).map((c) => c.productId));
        const alike = products.filter((x) => x.id !== swapFor.from && !used.has(x.id) && sellable(x.id) > 0);
        const same = g ? alike.filter((x) => genericKey(x.generic || x.name) === g) : [];
        const words = String(from?.name || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
        const common = (x: Product) => words.filter((w) => x.name.toLowerCase().includes(w)).length;
        const near = alike.filter((x) => !same.includes(x) && common(x) > 0).sort((a, b) => common(b) - common(a));
        const list = [...same, ...near].slice(0, 12);
        return (
          <Dialog title={`Swap ${from?.name || 'a medicine'} in ${k?.name ?? 'the kit'}`} onClose={() => setSwapFor(null)}>
            <p className="muted"><Repeat size={14} aria-hidden /> For this sale only: the kit stays as it is. The swap is written on the receipt and in the audit log.</p>
            <div className="subs">
              {(lines.find((l) => l.productId === k?.id)?.swaps || {})[swapFor.from] && <button onClick={() => swapComponent(swapFor.from)}><b>Back to {from?.name}</b></button>}
              {list.map((x) => (
                <button key={x.id} onClick={() => swapComponent(x.id)}><b>{x.name}</b><span className="muted">{[x.generic, String((x as Record<string, unknown>)['form'] ?? '')].filter(Boolean).join(' · ')} · {q(sellable(x.id))} in stock · cost {fmt(x.cost)}</span></button>
              ))}
              {!list.length && <p className="muted">No other medicine like it is in stock.</p>}
            </div>
          </Dialog>
        );
      })()}
      {cdForm && (
        <Dialog title="Controlled drug: register details" onClose={() => setCdForm(null)}>
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            cdRef.current = { patient: cdForm.patient.trim(), idNo: cdForm.idNo.trim(), prescriber: cdForm.prescriber.trim(), prescriberReg: cdForm.prescriberReg.trim(), rxNo: cdForm.rxNo.trim() };
            setCdForm(null); void checkout();
          }}>
            <p className="muted small"><ClipboardList size={14} aria-hidden /> {lines.filter((l) => l.controlled).map((l) => `${l.name} × ${l.qty}`).join(', ')}: recorded in the controlled drugs register.</p>
            <div className="form-grid">
              <label className="field"><span>Patient's name</span><input data-autofocus="" required value={cdForm.patient} onChange={(e) => setCdForm({ ...cdForm, patient: e.target.value })} /></label>
              <label className="field"><span>Patient's ID no. or phone</span><input required value={cdForm.idNo} onChange={(e) => setCdForm({ ...cdForm, idNo: e.target.value })} /></label>
              <label className="field"><span>Prescriber</span><input required value={cdForm.prescriber} onChange={(e) => setCdForm({ ...cdForm, prescriber: e.target.value })} placeholder="Dr …" /></label>
              <label className="field"><span>Prescriber's registration no.</span><input value={cdForm.prescriberReg} onChange={(e) => setCdForm({ ...cdForm, prescriberReg: e.target.value })} /></label>
              <label className="field"><span>Prescription no.</span><input required value={cdForm.rxNo} onChange={(e) => setCdForm({ ...cdForm, rxNo: e.target.value })} /></label>
            </div>
            <div className="row-end"><button type="button" className="ghost" onClick={() => setCdForm(null)}>Cancel</button><button className="primary">Record &amp; continue</button></div>
          </form>
        </Dialog>
      )}
      {slip && (
        <Dialog title={`Sales slip ${slip.code}`} onClose={() => setSlip(null)}>
          <p className="muted small">The customer takes this slip to any counter at this branch. Typing or scanning {slip.code} in the till's search opens the sale there to charge it. Nothing is charged and no stock is taken until then.</p>
          <div className="receipt sale-slip" id="receipt">
            <b>{String(till?.settings['name'] ?? '')}</b>
            <div className="slip-code">{slip.code}</div>
            <div className="small">Pay at any counter · {dateTimeText(slip.at)}</div>
            <table className="tbl compact"><tbody>{slip.cart.map((l) => <tr key={l.id}><td>{l.name}</td><td className="num">× {l.qty}</td><td className="num">{fmt(l.price * l.qty)}</td></tr>)}</tbody></table>
            <div className="row between"><b>Total</b><b>{fmt(heldTotal(slip))}</b></div>
            <div className="small">Not a receipt · prepared by {s.user.name}</div>
          </div>
          <div className="row-end no-print"><button className="ghost" onClick={() => setSlip(null)}>Close</button><button className="primary" onClick={() => print()}><Printer size={16} aria-hidden /> Print slip</button></div>
        </Dialog>
      )}
      {askNode}
      {pfDone && (
        <Dialog title="Proforma saved" onClose={() => { setPfDone(null); focusSearch(); }}>
          <Receipt sale={{ ...pfDone, proforma: true }} settings={till?.settings ?? {}} />
          <div className="row-end no-print">
            <button className="ghost" onClick={() => { setPfDone(null); focusSearch(); }}>New sale</button>
            <button className="primary" onClick={() => print()} data-autofocus=""><Printer size={16} aria-hidden /> Print</button>
          </div>
        </Dialog>
      )}
      {receiptId && <ReceiptDialog id={receiptId} onClose={() => { setReceiptId(null); focusSearch(); }} />}
    </>
  );
}

export function ReceiptDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useQuery('sale', id);
  return (
    <Dialog title="Receipt" onClose={onClose}>
      {data ? <Receipt sale={data.sale} settings={data.settings} /> : <p>Loading…</p>}
      <div className="row-end no-print">
        <button className="ghost" onClick={() => print()}><Printer size={16} aria-hidden /> Print</button>
        <button className="primary" onClick={onClose} data-autofocus="">New sale</button>
      </div>
    </Dialog>
  );
}

type Rec = Record<string, unknown>;
/** The till receipt (src/pages/Sales.jsx Receipt): the same lines, totals, payment, returns and refund notes as today */
export function Receipt({ sale, settings, returns = [] }: { sale: Rec; settings: Rec; returns?: readonly Rec[] }) {
  const fmt = useMoney();
  const items = (sale['items'] as { name: string; qty: number; price: number; directions?: Directions; pack?: { name: string; size: number; count: number; price: number }; kit?: unknown; alloc?: { batch?: string; expiry?: string }[] }[]) ?? [];
  const n = (k: string) => Number(sale[k]) || 0;
  const isProforma = !!sale['proforma'] || String(sale['number']).startsWith('PF');
  // step 22: what the client still owes (an insurer's share is billed to the insurer), shown even after a refund
  const ins = sale['insurance'] as Rec | undefined;
  const billed = ins ? Math.max(0, Number(ins['share']) || 0) : 0;
  const paid = Number(sale['paid'] ?? sale['total']) || 0;
  const unpaid = n('total') - paid - billed;
  const ret = !!sale['returnOf'];
  const split = isSplit(sale) as boolean;
  const pays = split ? (sale['payments'] as { method: string; amount: number; type?: string }[]) : [];
  const momo = sale['momo'] as Rec | undefined;
  return (
    <div className="receipt" id="receipt">
      <div className="c"><b>{String(settings['name'] ?? '')}</b>{!!settings['address'] && <><br />{String(settings['address'])}</>}{!!settings['phone'] && <><br />Tel: {String(settings['phone'])}</>}{!!settings['tin'] && <><br />TIN: {String(settings['tin'])}</>}</div>
      {isProforma && <div className="c tag">PROFORMA INVOICE</div>}
      {!!sale['training'] && <div className="c tag">TRAINING – NOT A SALE</div>}
      {!!sale['returnOf'] && <div className="c tag">RETURN · CREDIT NOTE<br />Return of {String(sale['returnOfNumber'])}</div>}
      <div className="row between"><span>{String(sale['number'])}</span><span>{dateTimeText(String(sale['date']))}</span></div>
      <div>{isProforma ? 'Prepared by' : 'Served by'}: {String(sale['cashier'] ?? sale['createdBy'])}</div>
      {!!sale['customerName'] && sale['customerName'] !== 'Walk-in Customer' && <div>Customer: {String(sale['customerName'])}</div>}
      <hr />
      {items.map((i, k) => (
        <div key={k} className="ln"><span>{i.name}{lineMark(sale, i) ? ` (${String(lineMark(sale, i))})` : ''}</span><span className="row between"><span>{i.pack ? `${i.pack.count} × ${i.pack.name} (${i.pack.size}) @ ${fmt(i.pack.price)}` : `${q(i.qty)} × ${fmt(i.price)}`}{i.alloc?.length === 1 && i.alloc[0]!.batch ? ` · B/N ${i.alloc[0]!.batch}` : ''}{i.alloc?.[0]?.expiry ? ` · Exp ${i.alloc[0].expiry}` : ''}{i.kit ? <><br /><small className="receipt-kit">KIT · {String(kitContents(i))}</small></> : null}{i.directions ? <><br /><small className="receipt-dir">{[i.directions.dose, i.directions.freq, i.directions.days && `for ${i.directions.days} days`].filter(Boolean).join(' ')}{i.directions.notes?.length ? ` · ${i.directions.notes.join(', ')}` : ''}</small></> : null}</span><span>{fmt(i.qty * i.price)}</span></span></div>
      ))}
      <hr />
      <div className="row between"><span>Subtotal</span><span>{fmt(n('subtotal'))}</span></div>
      {n('discount') > 0 && <div className="row between"><span>Discount</span><span>-{fmt(n('discount'))}</span></div>}
      {(rewardLines(sale) as [string, number][]).map(([l, v]) => <div key={l} className="row between"><span>{l}</span><span>-{fmt(v)}</span></div>)}
      {(receiptVatRows(sale, (v: number) => fmt(v)) as [string, string][]).map(([k, v]) => <div key={k} className="row between"><span>{k}</span><span>{v}</span></div>)}
      <div className="row between tot"><span>TOTAL</span><span>{fmt(n('total'))}</span></div>
      {!isProforma && <>
      {!!pointsLine(sale) && <div className="row between"><span>{String(pointsLine(sale))}</span></div>}
      {ret && (split ? pays : [{ method: String(sale['payment']), amount: Number(sale['paid'] ?? sale['total']) || 0, type: '' }]).filter((p) => p.amount && p.type !== 'credit').map((p, k) => <div key={k} className="row between"><span>Paid back ({p.method})</span><span>{fmt(-p.amount)}</span></div>)}
      {ret && unpaid < -0.005 && <div className="row between"><span>Taken off the balance on credit</span><span>{fmt(-unpaid)}</span></div>}
      {!ret && split && pays.map((p, k) => <div key={k} className="row between"><span>{p.type === 'credit' ? 'On credit' : `Paid (${p.method})`}</span><span>{fmt(p.amount)}</span></div>)}
      {!ret && split && n('tendered') > n('paid') && <div className="row between"><span>Change</span><span>{fmt(n('tendered') - n('paid'))}</span></div>}
      {!ret && !split && <div className="row between"><span>Paid ({String(sale['payment'])})</span><span>{fmt(sale['payment'] === 'Cash' ? n('tendered') : paid)}</span></div>}
      {!ret && !split && sale['payment'] === 'Cash' && n('tendered') > paid && <div className="row between"><span>Change</span><span>{fmt(n('tendered') - paid)}</span></div>}
      {!!ins && <div className="row between"><span>{String(ins['insurer'])} ({String(ins['scheme'] ?? '')})</span><span>{fmt(billed)}</span></div>}
      {!!ins && <div className="small">Member no. {String(ins['memberNo'] ?? '')}</div>}
      {!split && unpaid > 0.005 && <div className="row between"><span>Balance on credit</span><span>{fmt(unpaid)}</span></div>}
      {!ret && returns.map((r) => <div key={String(r.id)} className="row between small"><span>Returned {String(r['number'])}{r['date'] ? ` · ${dateText(String(r['date']))}` : ''}</span><span>{fmt(Number(r['total']) || 0)}</span></div>)}
      {!!momo?.['txid'] && <div className="row between"><span>{momo['provider'] === 'airtel' ? 'Airtel' : 'MoMo'} Ref</span><span>{String(momo['txid'])}</span></div>}
      {!!momo && <div className="small muted">{momo['confirmed'] ? 'Payment confirmed by the mobile network' : momo['manual'] ? 'Payment recorded by staff (transaction ID from the customer; not confirmed by the network)' : ''}</div>}
      {sale['status'] === 'refunded' && <div className="c tag">REFUNDED</div>}
      {sale['status'] === 'refunded' && !!(sale['refundedAt'] || sale['refundReason']) && <div className="c small muted no-print">{[sale['refundedAt'] && `On ${dateTimeText(String(sale['refundedAt']))}`, sale['refundedBy'] && `by ${String(sale['refundedBy'])}`, sale['refundReason']].filter(Boolean).map(String).join(' · ')}</div>}
      </>}
      <hr />
      <div className="c small">{isProforma ? 'Prices valid for 7 days.' : String(settings['receiptFooter'] ?? '')}</div>
    </div>
  );
}
