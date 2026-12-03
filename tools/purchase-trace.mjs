// Purchase trace: a pharmacy's latest deliveries, line by line, and everything that moved each medicine's stock and cost
// since. Read-only: it changes nothing. It prints medicine names, quantities, costs and receipt numbers only — never
// customer details.
//   RXPOS_API=https://api.rxposug.com OWNER_KEY=… node tools/purchase-trace.mjs [tenant-slug…] [--last 3]
import { pathToFileURL } from 'node:url';
import { fetchAll, inputFor } from './stock-audit.mjs';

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

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const li = args.indexOf('--last');
  const last = li >= 0 ? Number(args[li + 1]) : 3;
  const only = args.filter((a, k) => !a.startsWith('--') && (li < 0 || k !== li + 1));
  const data = await fetchAll();
  for (const t of data.tenants) {
    if (only.length && !only.includes(t.slug) && !only.includes(t.id)) continue;
    const input = inputFor(data.rows, t.id);
    if (!input.purchases.length) continue;
    const audit = data.rows.filter((r) => r.tenant === t.id && r.t === 'audit' && !r.deleted && r.rec).map((r) => (typeof r.rec === 'string' ? JSON.parse(r.rec) : r.rec));
    console.log(`\n================ ${t.name} (/${t.slug || t.id}) ================`);
    console.log(`purchases ${input.purchases.length}, products ${input.products.length}, movements ${input.movements.length}`);
    console.log(trace({ ...input, audit }, last).join('\n'));
  }
}
