// Edits and counts report: what stock counts, adjustments, inventory edits, write-offs and cost edits have done to each
// pharmacy's stock and money, as figures for a written report (charts are drawn from the JSON it prints).
// Read-only: it changes nothing. It prints stock and money totals, medicine names and staff names only — never
// customer details.
//   RXPOS_API=https://api.rxposug.com OWNER_KEY=… node tools/edit-count-report.mjs [tenant-slug…] [--out report.json]
//   node tools/edit-count-report.mjs --file decrypted-backup.json [tenant-slug…]
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { auditTenant, inputFor, fetchAll, ugDay } from './stock-audit.mjs';
import { costHistory } from './cost-check.mjs';
import { CORRECTION_TYPES, reasonLabel } from '../src/stockcontrol.js';

const n = (x) => Number(x) || 0;
const r0 = (x) => Math.round(x);
const SOLD = new Set(['Sale', 'Sale edit', 'Refund']);
const monday = (day) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const roundAll = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)));

export function editCountReport({ products = [], batches = [], movements = [], sales = [], purchases = [], audit = [], dead = {}, today }) {
  const P = new Map(products.map((p) => [p.id, p]));
  const B = new Map(batches.map((b) => [b.id, b]));
  const name = (pid) => P.get(pid)?.name || pid;
  const unitCost = (m) => (m.batchId && n(B.get(m.batchId)?.cost)) || n(P.get(m.productId)?.cost);
  const opens = movements.filter((m) => /^Opening stock/.test(m.type)).map((m) => m.date).sort();
  const start = opens[0] ? ugDay(opens[0]) : null;
  const days = start ? Math.round((Date.parse(today) - Date.parse(start)) / 864e5) + 1 : 30;
  const a = auditTenant({ products, batches, movements, sales, purchases, dead, today, days });

  // ---- every hand change (count, adjustment, inventory edit, expired write-off), plus purchase and sale edits ----
  const blank = () => ({ n: 0, lostQty: 0, foundQty: 0, lost: 0, found: 0 });
  const put = (o, k, v, q) => { const x = (o[k] ||= blank()); x.n++; if (v < 0) { x.lost -= v; x.lostQty -= q; } else { x.found += v; x.foundQty += q; } };
  const hand = { byType: {}, byReason: {}, byPerson: {}, byBranch: {}, byMonth: {}, byWeekType: {}, byDayType: {}, sessions: {}, items: {}, approved: blank(), sizes: {} };
  const edits = { 'Purchase edit': blank(), 'Sale edit': blank() };
  const lines = [];
  for (const m of movements) {
    if (start && ugDay(m.date) < start) continue;
    const q = n(m.qty), v = q * unitCost(m);
    if (edits[m.type]) { put(edits, m.type, v, q); continue; }
    if (!CORRECTION_TYPES.has(m.type)) continue;
    const day = ugDay(m.date), wk = monday(day);
    put(hand.byType, m.type, v, q);
    put(hand.byReason, m.type === 'Expired write-off' ? 'Expired' : m.type === 'Stock count' ? 'Stock count' : (m.reason ? reasonLabel(m.reason) : 'No reason given'), v, q);
    put(hand.byPerson, m.user || '—', v, q);
    put(hand.byBranch, m.branchId || 'main', v, q);
    put(hand.byMonth, day.slice(0, 7), v, q);
    put((hand.byWeekType[wk] ||= {}), m.type, v, q);
    put((hand.byDayType[day] ||= {}), m.type, v, q);
    put(hand.sessions, `${day}|${m.type}|${m.user || '—'}`, v, q);
    if (m.approvedBy) put(hand, 'approved', v, q);
    const it = (hand.items[m.productId] ||= { medicine: name(m.productId), n: 0, net: 0, lost: 0, found: 0, netQty: 0, types: {} });
    it.n++; it.net += v; it.netQty += q; if (v < 0) it.lost -= v; else it.found += v; it.types[m.type] = (it.types[m.type] || 0) + v;
    const band = Math.abs(v) < 1000 ? '<1k' : Math.abs(v) < 10000 ? '1k–10k' : Math.abs(v) < 50000 ? '10k–50k' : Math.abs(v) < 200000 ? '50k–200k' : '200k+';
    put(hand.sizes, (v < 0 ? 'loss ' : 'gain ') + band, v, q);
    lines.push({ day, type: m.type, medicine: name(m.productId), qty: q, unitCost: unitCost(m), value: v, by: m.user || '', reason: m.reason ? reasonLabel(m.reason) : '', note: String(m.note || '').slice(0, 60), approvedBy: m.approvedBy || '' });
  }
  const items = Object.values(hand.items);
  hand.topLosses = items.filter((x) => x.net < 0).sort((x, y) => x.net - y.net).slice(0, 30);
  hand.topGains = items.filter((x) => x.net > 0).sort((x, y) => y.net - x.net).slice(0, 15);
  hand.itemsTouched = items.length; hand.itemsNetLoss = items.filter((x) => x.net < 0).length; hand.itemsNetGain = items.filter((x) => x.net > 0).length;
  hand.paretoTop10 = hand.topLosses.slice(0, 10).reduce((s, x) => s - x.net, 0);
  hand.paretoAll = items.filter((x) => x.net < 0).reduce((s, x) => s - x.net, 0);
  delete hand.items;
  hand.sessions = Object.entries(hand.sessions).map(([k, x]) => { const [day, type, by] = k.split('|'); return { day, type, by, ...x, net: x.found - x.lost }; })
    .sort((x, y) => x.net - y.net).slice(0, 25);
  hand.biggestLines = lines.sort((x, y) => x.value - y.value).slice(0, 25);
  hand.biggestGainLines = [...lines].sort((x, y) => y.value - x.value).slice(0, 10);

  // ---- money: sales, cost of sales and gross profit, week by week and month by month ----
  const fin = { weeks: {}, months: {} };
  const row = (o, k) => (o[k] ||= { receipts: 0, revenue: 0, tax: 0, cogs: 0, gp: 0, bought: 0, soldAtCost: 0, handLost: 0, handFound: 0 });
  for (const s of sales) {
    if (s.status === 'refunded' || s.proforma || String(s.number || '').startsWith('PF')) continue;
    const day = ugDay(s.date); if (start && day < start) continue;
    const cogs = (s.items || []).reduce((x, i) => x + n(i.cost) * n(i.qty), 0);
    for (const o of [row(fin.weeks, monday(day)), row(fin.months, day.slice(0, 7))]) {
      if (!s.returnOf) o.receipts++; o.revenue += n(s.total) - n(s.tax); o.tax += n(s.tax); o.cogs += cogs; o.gp += n(s.total) - n(s.tax) - cogs;
    }
  }
  for (const m of movements) {
    const day = ugDay(m.date); if (start && day < start) continue;
    const v = n(m.qty) * unitCost(m);
    const rows = [row(fin.weeks, monday(day)), row(fin.months, day.slice(0, 7))];
    for (const o of rows) {
      if (m.type === 'Purchase' || m.type === 'Purchase edit') o.bought += v;
      else if (SOLD.has(m.type)) o.soldAtCost -= v;
      else if (CORRECTION_TYPES.has(m.type)) { if (v < 0) o.handLost -= v; else o.handFound += v; }
    }
  }
  const tot = Object.values(fin.months).reduce((t, o) => { for (const k in o) t[k] = (t[k] || 0) + o[k]; return t; }, {});
  fin.total = tot;
  fin.netHand = n(tot.handLost) - n(tot.handFound);
  fin.shrinkPctOfCogs = tot.soldAtCost > 0 ? (fin.netHand / tot.soldAtCost) * 100 : null;
  fin.gpMarginBooked = tot.revenue > 0 ? (tot.gp / tot.revenue) * 100 : null;
  fin.gpAfterHand = n(tot.gp) - fin.netHand;
  fin.gpMarginAfterHand = tot.revenue > 0 ? (fin.gpAfterHand / tot.revenue) * 100 : null;

  // ---- cost prices: why they changed, bulk saves, and what a bulk save did to the cost of sales after it ----
  const ch = costHistory({ products, sales, purchases, audit, batches, since: start ? start + 'T00:00:00' : '' });
  const byDay = {};
  for (const c of ch.changes) { const d = ugDay(c.at); (byDay[d] ||= {})[c.cause] = (byDay[d]?.[c.cause] || 0) + 1; }
  const bulkImpact = [];
  for (const b of ch.bulk || []) {
    if (b.n < 15) continue;
    const at = b.at, ids = new Set(products.filter((p) => String(p._f?.cost || p.updatedAt || '').slice(0, 19) === at).map((p) => p.id));
    let lines2 = 0, cogsShift = 0, up = 0, down = 0, valueShift = 0;
    for (const pid of ids) {
      const before = sales.filter((s) => String(s.date) < at).flatMap((s) => (s.items || []).filter((i) => i.id === pid && n(i.cost) > 0).map((i) => ({ at: s.date, cost: n(i.cost) }))).sort((x, y) => String(x.at).localeCompare(String(y.at))).pop();
      if (!before) continue;
      const nowCost = n(P.get(pid)?.cost);
      if (nowCost > before.cost + 0.005) up++; else if (nowCost < before.cost - 0.005) down++;
      for (const s of sales) {
        if (String(s.date) <= at || s.status === 'refunded') continue;
        for (const i of s.items || []) if (i.id === pid && Math.abs(n(i.cost) - before.cost) > 0.005) { lines2++; cogsShift += (n(i.cost) - before.cost) * n(i.qty); }
      }
      const onHand = movements.filter((m) => m.productId === pid).reduce((x, m) => x + n(m.qty), 0);
      if (onHand > 0) valueShift += onHand * (nowCost - before.cost);
    }
    bulkImpact.push({ at, ugTime: ugDay(at + 'Z'), medicines: b.n, costUp: up, costDown: down, salesLinesAtChangedCost: lines2, cogsShift, stockValueShiftNow: valueShift, audit: b.audit.slice(0, 3) });
  }
  const costs = { changes: ch.changes.length, byCause: ch.byCause, byDay, packSlips: ch.changes.filter((c) => c.packRatio).length, bulkImpact,
    differsFromLastDelivery: ch.now.length, biggest: ch.changes.filter((c) => c.from > 0).sort((x, y) => Math.abs(y.to / y.from - 1) - Math.abs(x.to / x.from - 1)).slice(0, 15).map((c) => ({ day: ugDay(c.at), medicine: c.product, from: c.from, to: c.to, cause: c.cause })) };
  const costAudit = audit.filter((e) => /Cost changed|Costs put back|cost/i.test(e.action || '')).map((e) => ({ day: ugDay(e.date), action: e.action, by: e.user, details: String(e.details || '').slice(0, 120) })).slice(-30);

  return roundAll({
    start, today, days, counts: a.counts,
    stockNow: { units: a.stock.units, value: a.stock.value, negative: { lots: a.stock.negative.lots, value: a.stock.negative.value, top: a.stock.negative.top.slice(0, 8).map((x) => ({ medicine: x.medicine, qty: x.qty, value: x.value, mix: x.mix })) } },
    byType: a.byType, hand, edits, fin,
    bugs: {
      duplicates: { n: a.duplicates.n, value: a.duplicates.value, top: a.duplicates.top },
      staleCounts: { counts: a.stale.counts, affected: a.stale.affected, value: a.stale.value, top: a.stale.top.slice(0, 8) },
      packSlips: { n: a.packSlips.n, value: a.packSlips.value, top: a.packSlips.top.slice(0, 8) },
      transfers: { n: a.transfers.n, value: a.transfers.value },
      refunds: { n: a.refunds.n, value: a.refunds.value },
      salesVsStock: { checked: a.sales.checked, ok: a.sales.ok, missing: a.sales.missing, extra: a.sales.extra, orphan: { n: a.sales.orphan.n, value: a.sales.orphan.value }, noCost: a.sales.noCost },
      purchasesMissing: a.purchases.missing,
    },
    daily: a.daily.map((d) => ({ day: d.day, opening: d.opening, closing: d.closing, receiptCost: d.receiptCost, purchases: d.purchases, counts: d.counts, writeOff: d.writeOff })),
    costs, costAudit,
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const fi = args.indexOf('--file'), oi = args.indexOf('--out');
  const only = args.filter((x, k) => !x.startsWith('--') && (fi < 0 || k !== fi + 1) && (oi < 0 || k !== oi + 1));
  const data = fi >= 0 ? (() => { const j = JSON.parse(fs.readFileSync(args[fi + 1], 'utf8')); return { tenants: j.tenants, rows: j.records }; })() : await fetchAll();
  const today = ugDay(new Date().toISOString());
  const out = { generated: new Date().toISOString(), pharmacies: [] };
  for (const t of data.tenants) {
    if (only.length && !only.includes(t.slug) && !only.includes(t.id)) continue;
    const input = inputFor(data.rows, t.id);
    if (!input.movements.length) continue;
    const audit = [];
    for (const r of data.rows) if (r.tenant === t.id && r.t === 'audit' && !r.deleted && r.rec != null) { try { audit.push(typeof r.rec === 'string' ? JSON.parse(r.rec) : r.rec); } catch { /* skip */ } }
    out.pharmacies.push({ name: t.name, slug: t.slug || t.id, ...editCountReport({ ...input, audit, today }) });
  }
  const text = JSON.stringify(out);
  if (oi >= 0) fs.writeFileSync(args[oi + 1], text);
  console.log(out.pharmacies.map((p) => `${p.name}: ${p.counts.movements} movements; hand changes lost ${r0(p.fin.total.handLost || 0)}, found ${r0(p.fin.total.handFound || 0)}; shrinkage ${p.fin.shrinkPctOfCogs == null ? '—' : p.fin.shrinkPctOfCogs.toFixed(1) + '%'}`).join('\n'));
}
