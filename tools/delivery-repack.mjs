// Delivery repack: corrects delivery lines that went in as single units at a box's price (a box received as one tablet).
// Each named line becomes `count` boxes of `size` units: its quantity is count × size, its cost a unit is the line's
// total ÷ that quantity (the line total and the delivery total stay), the batch and the medicine get that cost and a Box
// pack, the missing units go into the same batch as a "Purchase edit" movement, and sale lines since the delivery that
// carry the wrong cost get the cost of the batches they were sold from (each batch at its own delivery's cost; older
// batches are never changed). Dry run by default; APPLY=yes writes.
//   RXPOS_API=… OWNER_KEY=… [APPLY=yes OWNER_APPROVED=yes] node tools/delivery-repack.mjs <tenant-slug> <delivery number> "Name=30" "Other=100" …
// The owner's law (worker/ownerlaw.ts): this writes pharmacy data, so the cloud refuses it unless the owner approved this
// exact list: OWNER_APPROVED=yes is set only after the owner saw it and said yes. It prints medicines, quantities, costs
// and receipt numbers only.
import { pathToFileURL } from 'node:url';
import { fetchAll } from './stock-audit.mjs';
import { allocCost } from '../src/fefo.ts';

const n = (x) => Number(x) || 0;
const r2 = (x) => Math.round(x * 100) / 100;
const r4 = (x) => Math.round(x * 10000) / 10000;
const strip = (rec) => { const { _f, updatedAt: _u, ...rest } = rec; return rest; }; // the change time is now, so it wins on every device

/**
 * Pure plan. live: { products, batches, sales, purchases }; number: the delivery's number; sizes: Map(medicine name
 * lower-case → units in a box). → { purchase, lines: [...], records: [...] } (records ready to write, minus the audit).
 */
export function planRepack(live, number, sizes, { now = new Date().toISOString(), id = () => Math.random().toString(36).slice(2) } = {}) {
  const pu = live.purchases.find((x) => x.number === number);
  if (!pu) throw new Error(`No delivery ${number}`);
  const P = new Map(live.products.map((p) => [p.id, p]));
  const lines = [], records = [], fixed = new Map(); // productId → { wrong, cost }
  const items = pu.items.map((i) => {
    const size = sizes.get(String(i.name).toLowerCase());
    if (!size) return i;
    const total = n(i.qty) * n(i.cost);
    const count = i.pack ? n(i.pack.count) : n(i.qty);
    const qty = count * size, cost = r4(total / qty);
    if (qty === n(i.qty)) return i;
    lines.push({ name: i.name, productId: i.productId, batchId: i.batchId, before: `${i.qty} @ ${r2(n(i.cost))}`, after: `${count} boxes of ${size} = ${qty} @ ${r2(cost)}`, add: qty - n(i.qty), wrong: n(i.cost), cost });
    fixed.set(i.productId, { wrong: n(i.cost), cost });
    return { ...i, qty, cost, pack: { name: 'Box', size, count, cost: r2(total / count) } };
  });
  if (!lines.length) return { purchase: pu, lines, records };
  records.push({ t: 'purchases', id: pu.id, rec: strip({ ...pu, items }) });
  for (const l of lines) {
    const b = live.batches.find((x) => x.id === l.batchId);
    if (b) records.push({ t: 'batches', id: b.id, rec: strip({ ...b, cost: l.cost }) });
    records.push({ t: 'movements', id: 'rp-' + id(), rec: { productId: l.productId, batchId: l.batchId || null, branchId: pu.branchId || 'main', qty: l.add, type: 'Purchase edit', ref: pu.number, note: 'received by the box (owner-approved correction)', user: 'RxPOS owner', date: now } });
    const p = P.get(l.productId);
    if (p && Math.abs(n(p.cost) - l.wrong) < 0.005) {
      const size = Number(l.after.split(' of ')[1].split(' ')[0]);
      const packs = (p.packs || []).some((k) => String(k.name).toLowerCase() === 'box') ? p.packs : [...(p.packs || []), { name: 'Box', size }];
      records.push({ t: 'products', id: p.id, rec: strip({ ...p, cost: l.cost, packs }) });
      l.medicine = `${r2(n(p.cost))} → ${r2(l.cost)}`;
    } else l.medicine = p ? `left at ${r2(n(p.cost))} (changed since)` : 'not found';
  }
  const since = pu.createdAt || pu.updatedAt || pu.date;
  // each batch's cost a unit: its own delivery's, with this delivery's corrected batches at their new cost
  const newCost = new Map(lines.map((l) => [l.batchId, l.cost]));
  const costOf = (bid) => (newCost.has(bid) ? newCost.get(bid) : live.batches.find((b) => b.id === bid)?.cost);
  const salesFixed = [];
  for (const s of live.sales) {
    if (String(s.date) < String(since) || s.refund || s.type === 'refund') continue;
    let touched = false;
    const its = (s.items || []).map((i) => { const f = fixed.get(i.id); if (f && Math.abs(n(i.cost) - f.wrong) < 0.005) { touched = true; return { ...i, cost: allocCost(i.alloc || [], costOf, f.cost) }; } return i; });
    if (touched) { records.push({ t: 'sales', id: s.id, rec: strip({ ...s, items: its }) }); salesFixed.push(s.number); }
  }
  return { purchase: pu, lines, records, salesFixed };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [slug, number, ...specs] = process.argv.slice(2);
  if (!slug || !number || !specs.length) { console.error('usage: node tools/delivery-repack.mjs <tenant-slug> <delivery number> "Medicine=units per box" …'); process.exit(2); }
  const sizes = new Map(specs.map((x) => { const k = x.lastIndexOf('='); return [x.slice(0, k).trim().toLowerCase(), Number(x.slice(k + 1))]; }));
  const APPLY = process.env.APPLY === 'yes';
  const API = (process.env.RXPOS_API || 'https://api.rxposug.com').replace(/\/+$/, '');
  const data = await fetchAll();
  const t = data.tenants.find((x) => x.slug === slug || x.id === slug);
  if (!t) throw new Error(`No pharmacy ${slug}`);
  const live = { products: [], batches: [], sales: [], purchases: [] };
  for (const r of data.rows) {
    if (r.tenant !== t.id || r.deleted || r.rec == null || !(r.t in live)) continue;
    let rec; try { rec = typeof r.rec === 'string' ? JSON.parse(r.rec) : r.rec; } catch { continue; }
    if (rec) { rec.id ??= r.id; live[r.t].push(rec); }
  }
  const plan = planRepack(live, number, sizes);
  console.log(`\n### ${t.name} (/${t.slug || t.id}): delivery ${number} — ${APPLY ? 'APPLYING' : 'dry run (nothing written)'}`);
  for (const l of plan.lines) console.log(`  ${l.name}: ${l.before} → ${l.after}; stock +${l.add}; medicine cost ${l.medicine}`);
  console.log(`  sales with the cost corrected: ${(plan.salesFixed || []).join(', ') || 'none'}`);
  console.log(`  records to write: ${plan.records.length}`);
  const unknown = [...sizes.keys()].filter((k) => !plan.lines.some((l) => l.name.toLowerCase() === k));
  if (unknown.length) console.log(`  NOT on the delivery (or already right): ${unknown.join(', ')}`);
  if (APPLY && plan.records.length) {
    plan.records.push({ t: 'audit', id: 'repack-' + Date.now().toString(36), rec: { date: new Date().toISOString(), user: 'RxPOS owner', action: 'Purchase edited', branchId: plan.purchase.branchId || 'main',
      details: `${number}: lines received as single units at a box's price, corrected on the owner's approval: ${plan.lines.map((l) => `${l.name} ${l.before} → ${l.after}`).join('; ')}; sale costs corrected on ${(plan.salesFixed || []).join(', ') || 'none'}`.slice(0, 2000) } });
    const r = await fetch(`${API}/api/owner/tenants/${t.id}/records`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OWNER_KEY, ...(process.env.OWNER_APPROVED === 'yes' ? { 'X-Owner-Approved': 'yes' } : {}) }, body: JSON.stringify({ records: plan.records }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
    console.log(`written: ${j.written}`);
  }
}
