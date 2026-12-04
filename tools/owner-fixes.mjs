// Owner fixes: small corrections the owner asked for, planned from the live records and written only on their approval.
//   redate  <delivery number> <YYYY-MM-DD>   a delivery received on a later day than its draft was made: its date (Purchase
//                                            Report, cash flow) becomes the day given; stock and costs stay as they are
//   expired                                  every batch with stock left that has passed its expiry date is written off
//                                            ("Expired write-off", as Inventory → Expired does), branch by branch
//   batchcost <YYYY-MM-DD> [delivery]       batches a delivery since that day added to but which kept an older cost take
//                                            the latest delivery line's cost (the owner's rule, 4 Dec 2026)
//   reprice                                  every medicine whose cost a unit is above its selling price: when the cost is a
//                                            pack's (cost ÷ the pack size in its name or unit is near the price) the cost
//                                            becomes one unit's; otherwise the price becomes cost + the pharmacy's markup
// Dry run by default; APPLY=yes OWNER_APPROVED=yes writes (the owner's law, worker/ownerlaw.ts: only after the owner saw
// this exact list and said yes). Prints medicines, batches, quantities and values only.
//   RXPOS_API=… OWNER_KEY=… [APPLY=yes OWNER_APPROVED=yes] node tools/owner-fixes.mjs <tenant-slug> <redate|expired|reprice> [args]
import { pathToFileURL } from 'node:url';
import { fetchAll, ugDay } from './stock-audit.mjs';
import { packSizeInName } from '../src/deliverychecks.ts';
import { markupPrice } from '../src/pharmacyrules.ts';

const n = (x) => Number(x) || 0;
const r2 = (x) => Math.round(x * 100) / 100;
const strip = (rec) => { const { _f, updatedAt: _u, ...rest } = rec; return rest; };
const rid = () => Math.random().toString(36).slice(2);

/** A delivery's date moved to `day`. → { lines, records } */
export function planRedate(live, number, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new Error(`Not a day: ${day}`);
  const pu = live.purchases.find((x) => x.number === number);
  if (!pu) throw new Error(`No delivery ${number}`);
  if (String(pu.date).slice(0, 10) === day) return { lines: [], records: [] };
  return { lines: [`${number} (${pu.supplierName || ''}, ${n(pu.total)}): date ${pu.date} → ${day}`], records: [{ t: 'purchases', id: pu.id, rec: strip({ ...pu, date: day }) }] };
}

/** Write-offs for every lot with stock left past its expiry on `today` (Uganda day). → { lines, records, value } */
export function planExpired(live, today, { now = new Date().toISOString(), id = rid } = {}) {
  const P = new Map(live.products.map((p) => [p.id, p])), B = new Map(live.batches.map((b) => [b.id, b]));
  const lots = new Map();
  for (const m of live.movements) {
    if (!m.batchId || !B.has(m.batchId) || !P.has(m.productId)) continue;
    const k = (m.branchId || 'main') + '|' + m.batchId;
    lots.set(k, (lots.get(k) || 0) + n(m.qty));
  }
  const lines = [], records = []; let value = 0;
  for (const [k, qty] of [...lots].sort()) {
    const [branchId, bid] = k.split('|'); const b = B.get(bid); const p = P.get(b.productId);
    if (!(qty > 0) || !b.expiry || String(b.expiry).slice(0, 10) >= today) continue;
    const c = n(b.cost) || n(p.cost); value += qty * c;
    lines.push(`${p.name} batch ${b.batch || '-'} (expired ${String(b.expiry).slice(0, 10)}, ${branchId}): ${qty} units, ${Math.round(qty * c)}`);
    records.push({ t: 'movements', id: 'xw-' + id(), rec: { productId: p.id, batchId: bid, branchId, qty: -qty, type: 'Expired write-off', ref: b.batch || '', reason: 'expired', note: 'owner-approved clean-up', user: 'RxPOS owner', date: now } });
  }
  return { lines, records, value: Math.round(value) };
}

/** Batches that kept an older cost when a delivery since `since` added to them: each takes the cost of the latest
 *  delivery line that went into it (only `number`'s lines when given). Sales are left as they are. → { lines, records } */
export function planBatchCost(live, since, number) {
  const B = new Map(live.batches.map((b) => [b.id, b])), latest = new Map(); // batchId → { pu, line }
  const at = (pu) => String(pu.createdAt || pu.date || '');
  for (const pu of [...live.purchases].filter((x) => String(x.date || '').slice(0, 10) >= since).sort((a, b) => at(a).localeCompare(at(b))))
    for (const i of pu.items || []) if (i.batchId && n(i.cost) > 0) latest.set(i.batchId, { pu, i });
  const lines = [], records = [];
  for (const [bid, { pu, i }] of latest) {
    const b = B.get(bid);
    if (!b || (number && pu.number !== number) || Math.abs(n(b.cost) - n(i.cost)) < 0.005) continue;
    lines.push(`${i.name} batch ${b.batch || '-'} (${pu.number}): ${r2(n(b.cost))} → ${r2(n(i.cost))}`);
    records.push({ t: 'batches', id: b.id, rec: strip({ ...b, cost: n(i.cost) }) });
  }
  return { lines, records };
}

/** Medicines that cost more a unit than they sell for, each corrected one way. → { lines, records } */
export function planReprice(live, { markup = 50, step = 0 } = {}) {
  const lines = [], records = [];
  for (const p of live.products) {
    const cost = n(p.cost), price = n(p.price);
    if (!(cost > 0 && price > 0 && cost > price)) continue;
    const size = packSizeInName(p.name) || n(String(p.unit || '').match(/(\d+)/)?.[1]);
    const unitCost = size > 1 ? cost / size : 0;
    if (unitCost && unitCost <= price * 1.5 && unitCost >= price * 0.3) { // a pack's cost: one unit's is near the price
      const uc = Math.round(unitCost * 10000) / 10000, np = uc > price ? markupPrice(uc, markup, step) : price;
      lines.push(`${p.name}: cost ${r2(cost)} was a pack of ${size}'s → ${r2(uc)} a unit (price ${np === price ? 'stays ' + price : price + ' → ' + np})`);
      records.push({ t: 'products', id: p.id, rec: strip({ ...p, cost: uc, price: np }) });
    } else {
      const np = markupPrice(cost, markup, step);
      lines.push(`${p.name}: price ${price} → ${np} (cost ${r2(cost)} + ${markup}%)`);
      records.push({ t: 'products', id: p.id, rec: strip({ ...p, price: np }) });
    }
  }
  return { lines, records };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [slug, what, ...args] = process.argv.slice(2);
  if (!slug || !['redate', 'expired', 'reprice', 'batchcost'].includes(what)) { console.error('usage: node tools/owner-fixes.mjs <tenant-slug> <redate NUMBER DAY|expired|reprice>'); process.exit(2); }
  const APPLY = process.env.APPLY === 'yes';
  const API = (process.env.RXPOS_API || 'https://api.rxposug.com').replace(/\/+$/, '');
  const data = await fetchAll();
  const t = data.tenants.find((x) => x.slug === slug || x.id === slug);
  if (!t) throw new Error(`No pharmacy ${slug}`);
  const live = { products: [], batches: [], movements: [], purchases: [], settings: [] };
  for (const r of data.rows) {
    if (r.tenant !== t.id || r.deleted || r.rec == null || !(r.t in live)) continue;
    let rec; try { rec = typeof r.rec === 'string' ? JSON.parse(r.rec) : r.rec; } catch { continue; }
    if (rec) { rec.id ??= r.id; live[r.t].push(rec); }
  }
  const set = live.settings.find((s) => s && s.retailMarkup != null) || {};
  const plan = what === 'redate' ? planRedate(live, args[0], args[1])
    : what === 'batchcost' ? planBatchCost(live, args[0], args[1])
    : what === 'expired' ? planExpired(live, ugDay(new Date().toISOString()))
    : planReprice(live, { markup: set.retailMarkup ?? 50, step: set.priceRound || 0 });
  console.log(`\n### ${t.name} (/${t.slug || t.id}): ${what} — ${APPLY ? 'APPLYING' : 'dry run (nothing written)'}`);
  for (const l of plan.lines) console.log('  ' + l);
  if (plan.value != null) console.log(`  total value: ${plan.value}`);
  console.log(`  records to write: ${plan.records.length}`);
  if (APPLY && plan.records.length) {
    const action = { redate: 'Purchase edited', batchcost: 'Cost changed', expired: 'Expired write-off', reprice: 'Price changed' }[what];
    plan.records.push({ t: 'audit', id: 'fix-' + Date.now().toString(36), rec: { date: new Date().toISOString(), user: 'RxPOS owner', action, branchId: 'main', details: `On the owner's approval: ${plan.lines.join('; ')}`.slice(0, 2000) } });
    const r = await fetch(`${API}/api/owner/tenants/${t.id}/records`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OWNER_KEY, ...(process.env.OWNER_APPROVED === 'yes' ? { 'X-Owner-Approved': 'yes' } : {}) }, body: JSON.stringify({ records: plan.records }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
    console.log(`written: ${j.written}`);
  }
}
