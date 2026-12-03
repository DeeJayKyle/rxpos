// Purchase trace: a pharmacy's latest deliveries, line by line, and everything that moved each medicine's stock and cost
// since. Read-only: it changes nothing. It prints medicine names, quantities, costs and receipt numbers only — never
// customer details.
//   RXPOS_API=https://api.rxposug.com OWNER_KEY=… node tools/purchase-trace.mjs [tenant-slug…] [--last 3]
import { pathToFileURL } from 'node:url';
import { fetchAll, inputFor, ugDay } from './stock-audit.mjs';
import { packSizeInName, farFrom } from '../src/deliverychecks.ts';

const EAT = 3 * 3600e3;
const ug = (iso) => (iso ? new Date(new Date(iso).getTime() + EAT).toISOString().slice(0, 16).replace('T', ' ') : '?');
const n = (x) => Number(x) || 0;
const r2 = (x) => Math.round(x * 100) / 100;

export function trace({ products = [], batches = [], movements = [], sales = [], purchases = [], audit = [] }, last = 3) {
  const L = [];
  const P = new Map(products.map((p) => [p.id, p]));
  const at = (pu) => pu.createdAt || pu.updatedAt || pu.date;
  const recent = purchases.filter((pu) => !String(pu.id).startsWith('rx-')).sort((a, b) => String(at(b)).localeCompare(String(at(a)))).slice(0, last);
  for (const pu of recent) {
    L.push(`\n--- Delivery ${pu.number} invoice ${pu.invoice || '—'} from ${pu.supplierName} on ${pu.date}, saved ${ug(at(pu))} by ${pu.receivedBy}; total ${pu.total}, ${pu.items?.length} lines${pu.edited || pu.editedAt ? ' (edited)' : ''}`);
    L.push(`    record keys: ${Object.keys(pu).join(',')}`);
    for (const i of pu.items || []) {
      const p = P.get(i.productId);
      const b = batches.find((x) => x.id === i.batchId);
      L.push(`  * ${i.name}: qty ${i.qty} @ cost ${r2(n(i.cost))}${i.pack ? ` (as ${i.pack.count} ${i.pack.name} of ${i.pack.size} @ ${r2(n(i.pack.cost))})` : ''} batch ${i.batch || '—'} exp ${i.expiry}${i.added ? ' NEW' : ''}  line keys: ${Object.keys(i).join(',')}`);
      if (!p) { L.push('      medicine not found'); continue; }
      L.push(`      medicine now: unit ${p.unit} cost ${p.cost} wholesale ${p.wholesale} price ${p.price} packs ${JSON.stringify(p.packs || [])} sellAs ${JSON.stringify(p.sellAs)} loose ${p.loose} stock-field ${p.stock ?? '-'} unitChanges ${JSON.stringify(p.unitChanges || [])} costSetAt ${p._f?.cost || '?'} updatedAt ${p.updatedAt}`);
      L.push(`      batch record: ${b ? JSON.stringify({ batch: b.batch, cost: b.cost, expiry: b.expiry, received: b.received, qty: b.qty }) : 'NONE (' + i.batchId + ')'}`);
      // every movement of this medicine, oldest first, with a running total
      const ms = movements.filter((m) => m.productId === i.productId).sort((a, b) => String(a.date).localeCompare(String(b.date)));
      let run = 0;
      const before = ms.filter((m) => String(m.date) < String(at(pu)));
      for (const m of before) run += n(m.qty);
      L.push(`      stock before this delivery: ${r2(run)} (${before.length} movements)`);
      for (const m of ms.filter((m) => String(m.date) >= String(at(pu))).slice(0, 40)) {
        run += n(m.qty);
        L.push(`        ${ug(m.date)} ${m.type.padEnd(16)} ${String(r2(n(m.qty))).padStart(8)} → ${String(r2(run)).padStart(8)}  ${m.ref || ''} ${m.note || ''} ${m.batchId === i.batchId ? '[this batch]' : m.batchId ? '[batch ' + (batches.find((x) => x.id === m.batchId)?.batch || m.batchId.slice(0, 6)) + ']' : '[no batch]'} by ${m.user} ${m.origin || ''}`);
      }
      // sale lines since: qty, pack, price and cost recorded
      const sl = [];
      for (const s of sales) {
        if (String(s.date) < String(at(pu))) continue;
        for (const it of s.items || []) if (it.id === i.productId) sl.push(`${ug(s.date)} ${s.number}${s.refund || s.type === 'refund' ? ' REFUND' : ''} qty ${it.qty} price ${it.price} cost ${it.cost}${it.pack ? ` pack ${it.pack.name}/${it.pack.size}@${it.pack.price}` : ''} alloc ${JSON.stringify((it.alloc || []).map((a) => [batches.find((x) => x.id === a.batchId)?.batch || a.batchId, a.qty]))}`);
      }
      L.push(`      sales since (${sl.length}): ${sl.length ? '\n        ' + sl.slice(0, 15).join('\n        ') : '-'}`);
      const al = audit.filter((e) => String(e.date) >= String(at(pu)) && String(e.details || '').toLowerCase().includes(String(p.name).toLowerCase())).slice(0, 10);
      if (al.length) L.push(`      audit: \n        ${al.map((e) => `${ug(e.date)} ${e.action} (${e.user}): ${String(e.details).slice(0, 200)}`).join('\n        ')}`);
    }
  }
  // every medicine whose cost of one unit is above its retail price: each sale of it shows a loss (a pack's cost taken
  // as one unit's is the usual cause), with its last delivery line
  const loss = products.filter((p) => n(p.cost) > 0 && n(p.price) > 0 && n(p.cost) > n(p.price));
  L.push(`\n${loss.length} medicines cost more a unit than they sell for:`);
  for (const p of loss) {
    const lastBuy = purchases.filter((pu) => (pu.items || []).some((i) => i.productId === p.id)).sort((a, b) => String(at(b)).localeCompare(String(at(a))))[0];
    const li = lastBuy?.items.find((i) => i.productId === p.id);
    L.push(`  ${p.name}: cost ${r2(n(p.cost))} a ${p.unit || 'unit'}, retail ${p.price}, packs ${(p.packs || []).map((k) => k.name + '/' + k.size).join(' ') || '-'}; last delivery ${lastBuy ? `${lastBuy.number} ${lastBuy.date} qty ${li.qty} @ ${r2(n(li.cost))}${li.pack ? ' (' + li.pack.count + ' ' + li.pack.name + ' of ' + li.pack.size + ')' : ''}${lastBuy.scanned ? ' scanned' : ''}` : '-'}`);
  }
  return L;
}

/**
 * Every delivery since a Uganda day, line by line, with what is worth a look: a cost a unit above the retail price, a
 * cost far (2×) from the previous delivery's, a name that says a pack size on a line received in single units, stock
 * moved into the batch that differs from the quantity received, a batch whose cost differs from the line's, and lines
 * that don't add up to the delivery's total. Then the period's stock movements by type and branch.
 */
export function deliveriesSince({ products = [], batches = [], movements = [], purchases = [] }, since) {
  const L = [];
  const P = new Map(products.map((p) => [p.id, p]));
  const B = new Map(batches.map((b) => [b.id, b]));
  const at = (pu) => pu.createdAt || pu.updatedAt || pu.date;
  const all = purchases.filter((pu) => !String(pu.id).startsWith('rx-')).sort((a, b) => String(a.date + at(a)).localeCompare(String(b.date + at(b))));
  const inBatch = new Map(); // batchId → units moved in by receiving (Purchase + Purchase edit)
  for (const m of movements) if (m.batchId && /^Purchase/.test(m.type)) inBatch.set(m.batchId, (inBatch.get(m.batchId) || 0) + n(m.qty));
  const prevCost = (pid, pu) => { let c = 0; for (const x of all) { if (x === pu) break; for (const i of x.items || []) if (i.productId === pid && n(i.cost) > 0) c = n(i.cost); } return c; };
  const list = all.filter((pu) => String(pu.date) >= since);
  let lines = 0, flagged = 0, value = 0;
  for (const pu of list) {
    const sum = (pu.items || []).reduce((a, i) => a + n(i.qty) * n(i.cost), 0);
    value += sum;
    L.push(`\n${pu.date} ${pu.number} ${pu.supplierName} inv ${pu.invoice || '—'} branch ${pu.branchId || 'main'} by ${pu.receivedBy}${pu.scanned ? ' (scanned)' : ''}${pu.editedBy ? ` (edited by ${pu.editedBy})` : ''}: ${pu.items?.length} lines, total ${r2(n(pu.total))}${Math.abs(sum - n(pu.total)) >= 1 ? `  ** lines add to ${r2(sum)}` : ''}`);
    for (const i of pu.items || []) {
      lines++;
      const p = P.get(i.productId), b = B.get(i.batchId), flags = [];
      const cost = n(i.cost), price = n(p?.price), prev = prevCost(i.productId, pu);
      if (!p) flags.push('medicine deleted or merged');
      if (cost > 0 && price > 0 && cost > price) flags.push(`cost ${r2(cost)} > retail ${price}`);
      if (prev && farFrom(cost, prev)) flags.push(`cost ${r2(cost)} vs last delivery ${r2(prev)} (${(cost / prev).toFixed(1)}×)`);
      const named = packSizeInName(p?.name || i.name);
      if (!i.pack && named > 1 && n(i.qty) < named && cost > 0 && price > 0 && cost > price * 0.8 * Math.min(named, 3)) flags.push(`name says ${named}s but received as ${i.qty} single units`);
      if (!b) flags.push('no batch record');
      else if (Math.abs(n(b.cost) - cost) > 0.01) flags.push(`batch cost ${r2(n(b.cost))} ≠ line ${r2(cost)}`);
      const moved = inBatch.get(i.batchId) || 0;
      if (i.batchId && Math.abs(moved - n(i.qty)) > 1e-6) flags.push(`stock moved in ${moved} ≠ received ${i.qty}`);
      if (flags.length) flagged++;
      L.push(`  ${flags.length ? '!!' : 'ok'} ${i.name}: ${i.qty} ${String(p?.unit || 'unit').toLowerCase()}${i.qty === 1 ? '' : 's'} @ ${r2(cost)}${i.pack ? ` (${i.pack.count} ${i.pack.name} of ${i.pack.size} @ ${r2(n(i.pack.cost))})` : ''}, retail ${price || '?'}${flags.length ? '  — ' + flags.join('; ') : ''}`);
    }
  }
  L.unshift(`${list.length} deliveries since ${since}, ${lines} lines, value ${r2(value)}; ${flagged} lines to look at (!!)`);
  // the period's stock movements, by branch and type, valued at each batch's cost (else the medicine's)
  const by = new Map();
  for (const m of movements) {
    if (ugDay(m.date) < since) continue;
    const k = (m.branchId || 'main') + ' | ' + m.type;
    const c = n(B.get(m.batchId)?.cost) || n(P.get(m.productId)?.cost);
    const x = by.get(k) || { n: 0, qty: 0, value: 0 }; x.n++; x.qty += n(m.qty); x.value += n(m.qty) * c; by.set(k, x);
  }
  // receiving movements by the delivery they name: one per line, or something received twice / from elsewhere
  const refs = new Map();
  for (const m of movements) {
    if (ugDay(m.date) < since || !/^Purchase/.test(m.type)) continue;
    const k = `${m.type} ${m.ref || '—'}`;
    const x = refs.get(k) || { n: 0, qty: 0, first: m.date, last: m.date, users: new Set() }; x.n++; x.qty += n(m.qty); x.last = m.date > x.last ? m.date : x.last; x.first = m.date < x.first ? m.date : x.first; x.users.add(m.user); refs.set(k, x);
  }
  L.push(`\nReceiving movements since ${since}, by the delivery they name:`);
  for (const [k, x] of [...refs].sort((a, b) => String(a[1].first).localeCompare(String(b[1].first)))) {
    const pu = purchases.find((q) => k.endsWith(' ' + (q.invoice || q.number)) || k.endsWith(' ' + q.number));
    L.push(`  ${k.padEnd(34)} ${String(x.n).padStart(4)} moves ${String(r2(x.qty)).padStart(7)} units  ${ug(x.first)}–${ug(x.last).slice(11)} by ${[...x.users].join(', ')}${pu ? `  → ${pu.number} (${pu.items?.length} lines, ${pu.items?.reduce((a, i) => a + n(i.qty), 0)} units)` : '  → no delivery with this number'}`);
  }
  L.push(`\nStock movements since ${since} (branch | type: moves, units, value at cost):`);
  for (const [k, x] of [...by].sort()) L.push(`  ${k.padEnd(34)} ${String(x.n).padStart(5)}  ${String(r2(x.qty)).padStart(9)}  ${String(Math.round(x.value)).padStart(12)}`);
  return L;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const li = args.indexOf('--last'), si = args.indexOf('--since');
  const last = li >= 0 ? Number(args[li + 1]) : 3;
  const since = si >= 0 ? args[si + 1] : '';
  const only = args.filter((a, k) => !a.startsWith('--') && (li < 0 || k !== li + 1) && (si < 0 || k !== si + 1));
  const data = await fetchAll();
  for (const t of data.tenants) {
    if (only.length && !only.includes(t.slug) && !only.includes(t.id)) continue;
    const input = inputFor(data.rows, t.id);
    if (!input.purchases.length) continue;
    const audit = data.rows.filter((r) => r.tenant === t.id && r.t === 'audit' && !r.deleted && r.rec).map((r) => (typeof r.rec === 'string' ? JSON.parse(r.rec) : r.rec));
    console.log(`\n================ ${t.name} (/${t.slug || t.id}) ================`);
    console.log(`purchases ${input.purchases.length}, products ${input.products.length}, movements ${input.movements.length}`);
    if (since) console.log(deliveriesSince(input, since).join('\n'));
    else console.log(trace({ ...input, audit }, last).join('\n'));
  }
}
