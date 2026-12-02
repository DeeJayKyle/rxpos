// The till's checks as the live POS makes them (src/pages/POS.jsx checkout/finalize), enforced where the sale is
// saved: the role's discount ceiling, the controlled drugs register, clinical safety, credit limits, a GS1 scan's
// batch first, built-in roles changed by the pharmacy, and the missed-sale note. Each record is checked against the
// live cloud's write policy (worker/policy.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
// @ts-ignore -- live modules, plain JavaScript, imported read-only
import { decide } from '../../worker/policy.js';
// @ts-ignore
import { maxDiscountOf, permissionsOf } from '../../src/access.js';
// @ts-ignore
import { overLimit } from '../../src/credit.js';
// @ts-ignore
import { settleSplit } from '../../src/tenders.js';
// @ts-ignore
import { copayOf } from '../../src/insurance.js';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { migrate } from '../src/data/schema.ts';
import { listRecords, putRecord } from '../src/data/records.ts';
import { recordProforma, recordSale, SaleRefused, type SaleCtx, type SaleInput } from '../src/data/sale.ts';
import { balanceOf, receiveStock, saveKit, saveParty, saveProduct, saveSellingUnits } from '../src/data/ops.ts';
import { roleOf, api as API, type Env } from '../src/app/api.ts';
// @ts-ignore
import { slipCode } from '../../src/drafts.js';
import { toMicro, type Minor } from '../src/domain/money.ts';
import { BUILT_IN_ROLES } from '../src/domain/permissions.ts';

const T0 = '2026-12-02T09:00:00.000Z';
const role = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id)!;
const ctx = (r = 'manager', over: Partial<SaleCtx> = {}): SaleCtx => ({
  user: { id: 'u-' + r, name: r[0]!.toUpperCase() + r.slice(1) + ' One', role: role(r) }, branchId: 'main', till: 2, decimals: 0,
  today: '2026-12-02', now: T0, uid: randomUUID, ...over,
});
const canOf = (r: string) => (p: string) => r === 'admin' || (role(r).permissions as readonly string[]).includes(p);

function fresh() {
  const db = openNodeSqlite();
  migrate(db);
  putRecord(db, { txn: 's', at: T0, uid: randomUUID }, 'branches', { id: 'main', name: 'Main', code: 'MAI' });
  const para = saveProduct(db, ctx(), { name: 'Paracetamol 500mg', generic: 'paracetamol', price: 500 as Minor, cost: 200 as Minor });
  const amox = saveProduct(db, ctx(), { name: 'Amoxicillin 250mg', generic: 'amoxicillin', price: 1200 as Minor, cost: 600 as Minor, rx: true });
  const morph = saveProduct(db, ctx(), { name: 'Morphine 10mg', generic: 'morphine', price: 3000 as Minor, cost: 1500 as Minor, rx: true, controlled: true });
  receiveStock(db, ctx(), { supplierId: 's', invoice: 'INV-1', date: '2026-12-01', paid: 0 as Minor, lines: [
    { productId: para.id, name: 'Paracetamol 500mg', qty: toMicro(50), cost: 200 as Minor, batch: 'PS1', expiry: '2027-01-31' },
    { productId: para.id, name: 'Paracetamol 500mg', qty: toMicro(50), cost: 200 as Minor, batch: 'PL1', expiry: '2028-06-30' },
    { productId: amox.id, name: 'Amoxicillin 250mg', qty: toMicro(20), cost: 600 as Minor, batch: 'AX1', expiry: '2027-08-31' },
    { productId: morph.id, name: 'Morphine 10mg', qty: toMicro(10), cost: 1500 as Minor, batch: 'MO1', expiry: '2027-08-31' },
  ] });
  const allergic = saveParty(db, ctx(), 'customers', { name: 'Fictional Client A', phone: '+256 700 000 001', allergies: 'Penicillin', creditLimit: 5000 as Minor });
  return { db, para, amox, morph, allergic };
}
const sale = (o: Partial<SaleInput> & Pick<SaleInput, 'lines'>): SaleInput => ({ id: randomUUID(), type: 'retail', payment: 'Cash', ...o });
const refusal = (f: () => unknown) => { try { f(); } catch (e) { assert.ok(e instanceof SaleRefused, String(e)); return e; } return assert.fail('not refused'); };

test("the role's discount ceiling: the live rule (src/access.js maxDiscountOf), the live words, nothing saved", () => {
  const { db, para } = fresh();
  putRecord(db, { txn: 'r', at: T0, uid: randomUUID }, 'roles', { id: 'pharmacist', name: 'Pharmacist', permissions: [...role('pharmacist').permissions], maxDiscount: 10, permsVersion: 3 });
  const roles = { roles: listRecords(db, 'roles') };
  assert.equal(maxDiscountOf(roles, 'pharmacist'), 10);
  assert.equal(maxDiscountOf(roles, 'admin'), null);
  const c = ctx('pharmacist', { maxDiscountPct: maxDiscountOf(roles, 'pharmacist') });
  const lines = [{ productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(20) }];
  const e = refusal(() => recordSale(db, c, sale({ lines, discount: 1001 as Minor, paid: 8999 as Minor })));
  assert.equal(e.message, 'Your role may give at most 10% discount (1,000 on this sale)');
  assert.equal(listRecords(db, 'sales').length, 0);
  const ok = recordSale(db, c, sale({ lines, discount: 1000 as Minor, paid: 9000 as Minor }));
  assert.equal(ok.sale['discount'], 1000);
});

test('a controlled drug is sold only with the register details, kept on the sale as the live app keeps them', async () => {
  const { db, morph, para } = fresh();
  const lines = [{ productId: morph.id, name: 'Morphine 10mg', price: 3000 as Minor, qty: toMicro(2) }, { productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(2) }];
  const e = refusal(() => recordSale(db, ctx(), sale({ lines })));
  assert.equal((e as SaleRefused).needs, 'controlled');
  refusal(() => recordSale(db, ctx(), sale({ lines, controlled: { patient: 'P', idNo: '', prescriber: 'Dr X', prescriberReg: '', rxNo: '1' } })));
  const r = recordSale(db, ctx(), sale({ lines, controlled: { patient: ' Fictional Patient ', idNo: '0700', prescriber: 'Dr Fictional', prescriberReg: '', rxNo: 'RX-9' } }));
  assert.deepEqual(r.sale['controlled'], { patient: 'Fictional Patient', idNo: '0700', prescriber: 'Dr Fictional', prescriberReg: '', rxNo: 'RX-9' });
  const items = r.sale['items'] as { controlled?: boolean }[];
  assert.equal(items[0]!.controlled, true);
  assert.equal(items[1]!.controlled, undefined);
  assert.deepEqual(await decide({ t: 'sales', id: r.sale.id, rec: r.sale }, null, 'manager', canOf('manager')), { ok: true });
});

test('a major allergy needs the pharmacist\'s reason (src/clinical.js), written to the audit log as the live app writes it', () => {
  const { db, amox, allergic } = fresh();
  const lines = [{ productId: amox.id, name: 'Amoxicillin 250mg', price: 1200 as Minor, qty: toMicro(10) }];
  const who = { customerId: allergic.id, customerName: 'Fictional Client A' };
  const e = refusal(() => recordSale(db, ctx(), sale({ lines, ...who })));
  assert.equal((e as SaleRefused).needs, 'safetyReason');
  assert.equal(e.message, 'Amoxicillin 250mg: penicillin allergy recorded for Fictional Client A');
  refusal(() => recordSale(db, ctx(), sale({ lines, ...who, safetyReason: 'ok' })));
  const r = recordSale(db, ctx(), sale({ lines, ...who, safetyReason: 'Tolerated before, prescriber confirmed' }));
  const a = listRecords(db, 'audit').find((x) => x['action'] === 'Clinical warning overridden')!;
  assert.equal(a['details'], `${String(r.sale['number'])}: Amoxicillin 250mg: penicillin allergy recorded for Fictional Client A · Tolerated before, prescriber confirmed`);
  // walk-in: nothing to check against
  recordSale(db, ctx(), sale({ lines }));
});

test('credit over the limit (src/credit.js): a reason from anyone without Finance, Finance goes on; both audited', () => {
  const { db, para, allergic } = fresh();
  const lines = (n: number) => [{ productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(n) }];
  const who = { customerId: allergic.id, customerName: 'Fictional Client A', payment: 'Credit' as const, paid: 0 as Minor };
  // walk-in may not buy on credit (live words)
  assert.equal(refusal(() => recordSale(db, ctx('pharmacist'), sale({ lines: lines(1), payment: 'Credit', paid: 0 as Minor }))).message, 'Select a registered customer for a credit sale');
  recordSale(db, ctx('pharmacist'), sale({ lines: lines(8), ...who })); // 4000 of 5000
  assert.deepEqual(overLimit({ limit: 5000, owed: 4000, total: 2000, tendered: 0 }), { limit: 5000, owed: 4000, adds: 2000 });
  const e = refusal(() => recordSale(db, ctx('pharmacist'), sale({ lines: lines(4), ...who })));
  assert.equal((e as SaleRefused).needs, 'creditOverReason');
  assert.match(e.message, /^Fictional Client A owes 4,000\. This sale adds 2,000 on credit, over the limit of 5,000\./);
  const r = recordSale(db, ctx('pharmacist'), sale({ lines: lines(4), ...who, creditOverReason: 'Pays on Friday' }));
  assert.deepEqual(r.sale['creditOver'], { limit: 5000, owed: 4000, adds: 2000, reason: 'Pays on Friday' });
  const f = recordSale(db, ctx('manager'), sale({ lines: lines(2), ...who }));
  assert.equal((f.sale['creditOver'] as { finance?: boolean }).finance, true);
  const audits = listRecords(db, 'audit').filter((x) => x['action'] === 'Credit limit exceeded').map((x) => String(x['details'])).sort();
  assert.equal(audits.length, 2);
  assert.ok(audits.some((x) => x.endsWith('owed 4,000, + 2,000 on credit, limit 5,000 · Pays on Friday')));
});

test("a GS1 scan's batch is taken first (src/fefo.js preferFirst); otherwise first expiry first out", () => {
  const { db, para } = fresh();
  const late = listRecords(db, 'batches').find((b) => b['batch'] === 'PL1')!;
  const line = { productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(3) };
  const fefo = recordSale(db, ctx(), sale({ lines: [line] }));
  assert.equal((fefo.sale['items'] as { alloc: { batch: string }[] }[])[0]!.alloc[0]!.batch, 'PS1');
  const scanned = recordSale(db, ctx(), sale({ lines: [{ ...line, preferBatch: late.id }] }));
  assert.equal((scanned.sale['items'] as { alloc: { batch: string }[] }[])[0]!.alloc[0]!.batch, 'PL1');
});

test("a built-in role the pharmacy changed is used as changed (src/access.js rolesOf), as in the live app", () => {
  const { db } = fresh();
  putRecord(db, { txn: 'r', at: T0, uid: randomUUID }, 'roles', { id: 'cashier', name: 'Till staff', permissions: ['pos.sell', 'pos.discount'], permsVersion: 3 });
  const r = roleOf(db, 'cashier');
  assert.equal(r.name, 'Till staff');
  assert.deepEqual([...r.permissions].sort(), [...(permissionsOf({ roles: listRecords(db, 'roles') }, 'cashier') as Set<string>)].sort());
  assert.ok(r.permissions.includes('pos.discount'));
  assert.equal(roleOf(db, 'admin').permissions.length, (permissionsOf({ roles: [] }, 'admin') as Set<string>).size);
});

test('"Customer asked: note it" writes the live missed-sale note (src/missed.js), accepted by the cloud', async () => {
  const { db, para } = fresh();
  db.run("INSERT INTO records (t, id, data, updated_at) VALUES ('users', 'u1', ?, '')", JSON.stringify({ id: 'u1', name: 'Fictional Cashier', role: 'cashier' }));
  const env = { db, session: { userId: 'u1', branchId: 'main', till: 2, demo: true }, today: () => '2026-12-02', now: () => T0, uid: randomUUID } as unknown as Env;
  const rec = API.noteMissed(env, { productId: para.id, name: 'Paracetamol 500mg' });
  assert.equal(rec['user'], 'Fictional Cashier');
  assert.equal(rec['reason'], 'out');
  assert.equal(listRecords(db, 'missedSales').length, 1);
  assert.deepEqual(await decide({ t: 'missedSales', id: rec.id, rec }, null, 'cashier', canOf('cashier')), { ok: true });
  assert.throws(() => API.noteMissed(env, {}), /Type what the customer asked for/);
});

// ------------------------------------------------------------ payments, insurance, loyalty (POS.jsx finalize)
const T = (id: string) => ({ txn: id, at: T0, uid: randomUUID });
const paraLine = (pid: string, n: number) => [{ productId: pid, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(n) }];

test("payment methods are the pharmacy's (Settings → Payment methods); split payments settle as src/tenders.js does", async () => {
  const { db, para, allergic } = fresh();
  const settings = { nonCashBankId: 'bank-1' };
  const c = ctx('manager', { settings });
  // one non-cash method: paid in full, into the non-cash account
  const card = recordSale(db, c, sale({ lines: paraLine(para.id, 4), payment: 'Card' })).sale;
  assert.deepEqual([card['paid'], card['tendered'], card['bankId']], [2000, 2000, 'bank-1']);
  // cash with change; the drawer account
  const cash = recordSale(db, c, sale({ lines: paraLine(para.id, 3), tendered: 2000 as Minor })).sale;
  assert.deepEqual([cash['paid'], cash['tendered'], cash['bankId']], [1500, 2000, 'cash-drawer']);
  // split: 1000 cash + 2000 Mobile Money for 2500 due: 500 change off the cash part
  const parts = [{ method: 'Cash', amount: 1000 }, { method: 'Mobile Money', amount: 2000 }];
  const sp = recordSale(db, c, sale({ lines: paraLine(para.id, 5), payment: 'Split', parts })).sale;
  const live = settleSplit([{ method: 'Cash', amount: 1000, type: 'cash', bankId: 'cash-drawer' }, { method: 'Mobile Money', amount: 2000, type: 'momo', bankId: 'bank-1' }], 2500, 0);
  assert.deepEqual(sp['payments'], live.payments);
  assert.deepEqual([sp['paid'], sp['tendered'], sp['payment'], sp['bankId']], [live.paid, live.tendered, 'Split', 'cash-drawer']);
  // a split with a credit part needs a registered client; not enough given is refused in the live words
  assert.equal(refusal(() => recordSale(db, c, sale({ lines: paraLine(para.id, 2), payment: 'Split', parts: [{ method: 'Cash', amount: 500 }, { method: 'Credit', amount: 500 }] }))).message, 'Select a registered customer for a credit sale');
  assert.equal(refusal(() => recordSale(db, c, sale({ lines: paraLine(para.id, 2), payment: 'Split', parts: [{ method: 'Cash', amount: 500 }, { method: 'Card', amount: 100 }] }))).message, '400 still to pay');
  const sc = recordSale(db, c, sale({ lines: paraLine(para.id, 2), payment: 'Split', parts: [{ method: 'Cash', amount: 400 }, { method: 'Credit', amount: 600 }], customerId: allergic.id })).sale;
  assert.equal(sc['paid'], 400);
  assert.equal(balanceOf(db, 'customer', allergic.id, 0), 600);
  for (const s of [card, cash, sp, sc]) assert.deepEqual(await decide({ t: 'sales', id: s.id, rec: s }, null, 'manager', canOf('manager')), { ok: true });
});

test('an insured sale: the client pays the co-pay, the insurer owes the rest (src/insurance.js copayOf)', async () => {
  const { db, para, allergic } = fresh();
  putRecord(db, T('i'), 'insurers', { id: 'ins1', name: 'Fictional Health Cover', schemes: [{ id: 'gold', name: 'Gold', copayPct: 10, copayFixed: 0, limit: 0 }] });
  const lines = paraLine(para.id, 10); // 5000
  assert.equal(refusal(() => recordSale(db, ctx(), sale({ lines, insurance: { key: 'ins1|gold', memberNo: 'M-1' } }))).message, 'Choose the insured client for this sale');
  assert.equal(refusal(() => recordSale(db, ctx(), sale({ lines, customerId: allergic.id, insurance: { key: 'ins1|gold', memberNo: ' ' } }))).message, "Enter the client's Fictional Health Cover member number");
  const s = recordSale(db, ctx(), sale({ lines, customerId: allergic.id, insurance: { key: 'ins1|gold', memberNo: ' M-1 ' } })).sale;
  assert.deepEqual(copayOf({ copayPct: 10 }, 5000, 0), { copay: 500, insurer: 4500 });
  assert.deepEqual([s['total'], s['paid']], [5000, 500]);
  assert.deepEqual(s['insurance'], { insurerId: 'ins1', insurer: 'Fictional Health Cover', schemeId: 'gold', scheme: 'Gold', memberNo: 'M-1', share: 4500 });
  assert.deepEqual(await decide({ t: 'sales', id: s.id, rec: s }, null, 'manager', canOf('manager')), { ok: true });
});

test('loyalty: points earned and spent, a voucher used once, all as src/loyalty.js and POS.jsx', () => {
  const { db, para, allergic } = fresh();
  const who = { customerId: allergic.id, customerName: 'Fictional Client A' };
  const settings = { loyalty: { on: true, spend: 1000, worth: 10, minRedeem: 100 } };
  // 30 × 500 = 15,000: 15 points; again → 30; and so on until 120 points
  for (let i = 0; i < 8; i++) recordSale(db, ctx('manager', { settings }), sale({ lines: paraLine(para.id, 30), ...who }));
  const last = listRecords(db, 'sales').sort((a, b) => String(a['number']).localeCompare(String(b['number']))).at(-1)!;
  assert.deepEqual([last['pointsEarned'], last['pointsBalance']], [15, 120]);
  // spend 100 points (worth 1,000) on a 2,000 sale: VAT base and total drop by it; 1 point earned on the 1,000 paid
  const spent = recordSale(db, ctx('manager', { settings }), sale({ lines: paraLine(para.id, 4), ...who, usePoints: 100 })).sale;
  assert.deepEqual(spent['rewards'], { points: 100, pointsValue: 1000 });
  assert.deepEqual([spent['total'], spent['paid'], spent['pointsEarned'], spent['pointsBalance']], [1000, 1000, 1, 21]);
  assert.match(String(listRecords(db, 'audit').find((a) => a['action'] === 'Loyalty points spent')!['details']), /Fictional Client A, 100 points = 1,000$/);
  // a voucher: 700 off, then used; a second use is refused in the live words
  putRecord(db, T('v'), 'vouchers', { id: 'v1', code: 'V-ABC234', value: 700, expiry: '2027-12-31' });
  const v = recordSale(db, ctx('manager', { settings }), sale({ lines: paraLine(para.id, 2), voucherCode: 'v-abc234' })).sale;
  assert.deepEqual([v['total'], (v['rewards'] as Record<string, unknown>)['voucherValue']], [300, 700]);
  assert.equal(listRecords(db, 'vouchers')[0]!['usedSaleId'], v.id);
  assert.match(refusal(() => recordSale(db, ctx('manager', { settings }), sale({ lines: paraLine(para.id, 2), voucherCode: 'V-ABC234' }))).message, /^Voucher V-ABC234 was already used \(R-MAI-02-\d{6}\)\. Remove it/);
  // more points than the client has is refused
  refusal(() => recordSale(db, ctx('manager', { settings }), sale({ lines: paraLine(para.id, 40), ...who, usePoints: 500 })));
});

test("held sales are today's drafts (src/drafts.js): saved, listed for their owner, found by slip, discarded with a tombstone", async () => {
  const { db, para } = fresh();
  db.run("INSERT INTO records (t, id, data, updated_at) VALUES ('users', 'u1', ?, '')", JSON.stringify({ id: 'u1', name: 'Fictional Cashier', role: 'cashier' }));
  db.run("INSERT INTO records (t, id, data, updated_at) VALUES ('users', 'u2', ?, '')", JSON.stringify({ id: 'u2', name: 'Other Cashier', role: 'cashier' }));
  const env = (u: string) => ({ db, session: { userId: u, branchId: 'main', till: 2, demo: true }, today: () => '2026-12-02', now: () => T0, uid: randomUUID }) as unknown as Env;
  const snap = { id: 'h1', at: T0, cart: [{ id: para.id, name: 'Paracetamol 500mg', price: 500, cost: 200, qty: 4, max: 100, rx: false, controlled: false }], customerId: 'walk-in', discount: '', payment: 'Cash', tendered: '' };
  API.changeHeld(env('u1'), 'retail', [], [snap]);
  const d = listRecords(db, 'drafts')[0]!;
  assert.deepEqual([d['kind'], d['mode'], d['userId'], d['title'], d['count'], d['total']], ['sale', 'retail', 'u1', 'Paracetamol 500mg', 1, 2000]);
  assert.deepEqual(await decide({ t: 'drafts', id: d.id, rec: d }, null, 'cashier', canOf('cashier')), { ok: true });
  assert.equal(API.held(env('u1'), 'retail').length, 1);
  assert.equal(API.held(env('u2'), 'retail').length, 0, "a cashier sees only their own held sales");
  assert.equal(API.held(env('u1'), 'wholesale').length, 0);
  const code = slipCode('h1');
  assert.equal(API.slip(env('u2'), code.toLowerCase())?.id, 'h1', 'a slip opens at any counter of the branch');
  API.discardHeld(env('u1'), 'h1', 'Paracetamol', 'UGX 2,000');
  assert.equal(listRecords(db, 'drafts').length, 0);
  assert.equal(db.get<{ n: number }>("SELECT COUNT(*) n FROM outbox WHERE t = 'drafts' AND deleted = 1")?.n, 1);
  assert.equal(listRecords(db, 'audit').find((a) => a['action'] === 'Draft discarded')!['details'], 'Held sale "Paracetamol" (1 items, UGX 2,000)');
});

test("selling units (src/packs.js): saved with the editor's checks, a till line starts as the live till starts it, the item records the pack", async () => {
  const { db, para } = fresh();
  // @ts-ignore -- live module
  const live = await import('../../src/packs.js');
  const admin = ctx('admin');
  // the editor's checks, in its words (Inventory.jsx PacksEditor)
  assert.throws(() => saveSellingUnits(db, admin, para.id, { packs: [{ name: 'Strip', size: 1 }], sellAs: null, loose: true }), /Strip: how many tablets are in it\? A whole number, 2 or more/);
  assert.throws(() => saveSellingUnits(db, admin, para.id, { packs: [{ name: 'Strip', size: 10 }, { name: 'strip', size: 20 }], sellAs: null, loose: true }), /Each selling unit needs its own name/);
  assert.throws(() => saveSellingUnits(db, admin, para.id, { packs: [{ name: 'Tablet', size: 10 }], sellAs: null, loose: true }), /"Tablet" is the stock unit itself/);
  assert.throws(() => saveSellingUnits(db, admin, para.id, { packs: [], sellAs: null, loose: false }), /Add the units it is sold in/);
  assert.throws(() => saveSellingUnits(db, admin, para.id, { packs: [{ name: 'Strip', size: 10 }], sellAs: '', loose: false }), /can't start on one/);
  // a role that manages medicines but may not edit prices can set units, not their prices (the editor's boxes are read-only)
  const editor = ctx('admin', { user: { id: 'u-e', name: 'Stock Keeper', role: { id: 'keeper', name: 'Keeper', permissions: ['medicines.manage'] } as never } });
  assert.throws(() => saveSellingUnits(db, editor, para.id, { packs: [{ name: 'Box', size: 100, price: 45000 as Minor }], sellAs: null, loose: true }), /Stock Keeper may not change selling prices/);
  saveSellingUnits(db, editor, para.id, { packs: [{ name: 'Strip', size: 10 }], sellAs: null, loose: true });
  const p = saveSellingUnits(db, admin, para.id, { packs: [{ name: 'Box', size: 100, price: 45000 as Minor }, { name: 'Strip', size: 10 }], sellAs: null, loose: true });
  assert.deepEqual(p['packs'], [{ name: 'Strip', size: 10, price: null }, { name: 'Box', size: 100, price: 45000 }], 'smallest first, a blank price is null');
  assert.equal(listRecords(db, 'audit').filter((a) => a['action'] === 'Selling units changed').map((a) => a['details']).includes('Paracetamol 500mg: Tablet (single), Strip = 10 Tablet, Box = 100 Tablet; the till starts on the settings default'), true);
  assert.deepEqual(await decide({ t: 'products', id: p.id, rec: p }, null, 'admin', canOf('admin')), { ok: true });
  // what a till line starts on: retail a tablet, wholesale the largest pack the stock fills (100 in stock)
  const withStock = { ...p, stock: 100 };
  assert.equal(live.startPack(withStock, {}, false), null);
  assert.equal(live.startPack(withStock, {}, true).name, 'Box');
  assert.equal(live.startPack({ ...withStock, stock: 99 }, {}, true), null, 'not a whole box in stock: single units');
  assert.equal(live.packPrice(p['packs'][0], 500, false), 5000, 'a pack with no price: unit price × size');
  // a wholesale sale of 1 box: qty in tablets, the unit price the box's ÷ 100, the item's pack as POS.jsx finalize writes it
  const r = recordSale(db, ctx('manager'), sale({ type: 'wholesale', lines: [{ productId: para.id, name: 'Paracetamol 500mg', price: 450 as Minor, qty: toMicro(100), pack: { name: 'Box', size: 100 } }] })).sale;
  const item = (r['items'] as Record<string, unknown>[])[0]!;
  assert.deepEqual([item['qty'], item['price'], item['pack'], r['total']], [100, 450, { name: 'Box', size: 100, count: 1, price: 45000 }, 45000]);
  assert.deepEqual(await decide({ t: 'sales', id: r.id, rec: r }, null, 'manager', canOf('manager')), { ok: true });
  // a pack line is whole packs
  assert.match(refusal(() => recordSale(db, ctx('manager'), sale({ lines: [{ productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(15), pack: { name: 'Strip', size: 10 } }] }))).message, /sold by the strip, so a whole number of them/);
});

test("kits (src/kits.js): saved with the editor's checks, sold as one line from their medicines' batches, the warning ticked, a swap recorded", async () => {
  const { db, para, amox } = fresh();
  // @ts-ignore -- live module
  const live = await import('../../src/kits.js');
  const admin = ctx('admin');
  assert.throws(() => saveKit(db, admin, { name: ' ', items: [] }), /Give the kit a name/);
  assert.throws(() => saveKit(db, admin, { name: 'Fever Kit', items: [] }), /A kit needs at least one medicine/);
  assert.throws(() => saveKit(db, admin, { name: 'Fever Kit', items: [{ productId: para.id, qty: 1 }, { productId: para.id, qty: 2 }] }), /A medicine is on two lines/);
  assert.throws(() => saveKit(db, admin, { name: 'paracetamol 500mg', items: [{ productId: para.id, qty: 1 }] }), /There is already a medicine or kit called paracetamol 500mg/);
  assert.throws(() => saveKit(db, ctx('cashier'), { name: 'Fever Kit', items: [{ productId: para.id, qty: 1 }] }), /may not do this/);
  const kit = saveKit(db, admin, { name: 'Fever Kit', warning: 'Check the temperature first.', ack: true,
    items: [{ productId: para.id, qty: 2 }, { productId: amox.id, qty: 1 }, { service: true, name: 'Consultation', price: 1000 as Minor, cost: 0 as Minor }] });
  assert.deepEqual([kit['price'], kit['cost'], kit['rx'], kit['unit'], (kit['barcode'] as string).length], [3200, 1000, true, 'Kit', 12], 'the price and cost are the sum of the parts, Rx from amoxicillin');
  assert.ok(live.isKit(kit));
  assert.deepEqual(await decide({ t: 'products', id: kit.id, rec: kit }, null, 'admin', canOf('admin')), { ok: true });
  const k = (o: Partial<SaleInput['lines'][number]> = {}) => ({ productId: kit.id, name: 'Fever Kit', price: 3200 as Minor, qty: toMicro(2), ...o });
  // the warning must be ticked as given, in the live words
  assert.equal(refusal(() => recordSale(db, ctx(), sale({ lines: [k()] }))).message, 'Fever Kit: tick that the client was given the warning before charging');
  // a kit and a plain line together need more than the stock: refused in the live words (amoxicillin: 20 in stock)
  assert.equal(refusal(() => recordSale(db, ctx(), sale({ lines: [k({ qty: toMicro(5), kit: { acked: true } }), { productId: amox.id, name: 'Amoxicillin 250mg', price: 1200 as Minor, qty: toMicro(16) }], safetyReason: 'n/a' }))).message,
    'Amoxicillin 250mg: this sale needs 21 (kits included) but only 20 can be sold');
  // 2 kits, amoxicillin swapped for a second amoxicillin for this sale
  const amox2 = saveProduct(db, admin, { name: 'Amoxicillin 500mg', generic: 'amoxicillin', price: 1500 as Minor, cost: 700 as Minor });
  receiveStock(db, admin, { supplierId: 's', invoice: 'INV-2', date: '2026-12-01', paid: 0 as Minor, lines: [{ productId: amox2.id, name: 'Amoxicillin 500mg', qty: toMicro(5), cost: 700 as Minor, batch: 'AY1', expiry: '2027-09-30' }] });
  const r = recordSale(db, ctx(), sale({ lines: [k({ kit: { acked: true, swaps: { [amox.id]: amox2.id } } })] })).sale;
  const item = (r['items'] as Record<string, any>[])[0]!;
  assert.deepEqual([item['qty'], item['price'], item['alloc'], r['total']], [2, 3200, [], 6400]);
  assert.deepEqual(item['kit'].components.map((c: any) => [c.name, c.per, c.qty, c.swappedFromName ?? '', c.alloc.map((a: any) => a.batch).join('+')]),
    [['Paracetamol 500mg', 2, 4, '', 'PS1'], ['Amoxicillin 500mg', 1, 2, 'Amoxicillin 250mg', 'AY1']]);
  assert.deepEqual([item['kit'].warning, item['kit'].acked, item['kit'].services], ['Check the temperature first.', true, [{ name: 'Consultation', price: 1000, cost: 0 }]]);
  assert.equal(live.kitContents(item), 'Contains 2 × Paracetamol 500mg, 1 × Amoxicillin 500mg, Consultation · Amoxicillin 500mg instead of Amoxicillin 250mg');
  // one Sale movement per component batch (live stockParts), none for the kit itself
  const moves = db.all<{ product_id: string; q: number }>("SELECT product_id, qty_micro AS q FROM stock_ledger WHERE ref = ?", r['number']);
  assert.deepEqual(moves.map((m) => [m.product_id, m.q / 1e6]).sort(), [[amox2.id, -2], [para.id, -4]].sort());
  const audits = listRecords(db, 'audit').map((a) => `${a['action']}: ${a['details']}`);
  assert.ok(audits.includes(`Kit warning given: ${String(r['number'])}: Fever Kit: Check the temperature first.`));
  assert.ok(audits.includes(`Kit item swapped: ${String(r['number'])}: Fever Kit: Amoxicillin 500mg instead of Amoxicillin 250mg`));
  assert.deepEqual(await decide({ t: 'sales', id: r.id, rec: r }, null, 'manager', canOf('manager')), { ok: true });
});

test('dispensing directions are kept on the sale item as today\'s till writes them, and not on a kit', () => {
  const { db, para } = fresh();
  const directions = { dose: '1 tablet', freq: '3 times a day', days: '5', notes: ['Take after meals'], patient: 'Fictional Patient' };
  const r = recordSale(db, ctx(), sale({ lines: [{ ...paraLine(para.id, 15)[0]!, directions }] })).sale;
  assert.deepEqual((r['items'] as Record<string, unknown>[])[0]!['directions'], directions);
  refusal(() => recordSale(db, ctx(), sale({ lines: [{ ...paraLine(para.id, 1)[0]!, directions: { ...directions, notes: 'x' as never } }] })));
});

test("proformas (POS.jsx saveProforma, worker/anomalies.js proformaVerdict): a quotation numbered PF, sold once with its own discount", async () => {
  const { db, para } = fresh();
  putRecord(db, T('r'), 'roles', { id: 'cashier', name: 'Cashier', permissions: [...role('cashier').permissions, 'pos.discount'], maxDiscount: 5, permsVersion: 3 });
  const cashier = ctx('cashier', { maxDiscountPct: 5, user: { id: 'u-c', name: 'Cashier One', role: { ...role('cashier'), permissions: [...role('cashier').permissions, 'pos.discount'] } as never } });
  const mgr = ctx('manager', { maxDiscountPct: 20 });
  // points and vouchers are taken when a sale is charged, never on a quotation; the role's ceiling applies here
  assert.match(refusal(() => recordProforma(db, cashier, { id: 'x', type: 'retail', lines: paraLine(para.id, 10), usePoints: 5 })).message, /Take the loyalty points or voucher off first/);
  assert.match(refusal(() => recordProforma(db, cashier, { id: 'x', type: 'retail', lines: paraLine(para.id, 10), discount: 1000 as Minor })).message, /at most 5% discount/);
  const pf = recordProforma(db, mgr, { id: 'pf1', type: 'retail', lines: paraLine(para.id, 10), discount: 1000 as Minor });
  assert.match(String(pf['number']), /^PF-MAI-02-000001$/);
  assert.deepEqual([pf['status'], pf['subtotal'], pf['discount'], pf['total'], pf['customerName'], pf['createdBy']], ['Open', 5000, 1000, 4000, 'Walk-in Customer', 'Manager One']);
  assert.deepEqual(await decide({ t: 'proformas', id: pf.id, rec: pf }, null, 'cashier', canOf('cashier')), { ok: true });
  assert.equal(db.get<{ n: number }>("SELECT COUNT(*) n FROM stock_ledger")!.n, 4, 'nothing leaves stock for a quotation');
  // a cashier sells it with the manager's 20% discount; another basket naming it is checked as an ordinary sale
  assert.match(refusal(() => recordSale(db, cashier, sale({ lines: paraLine(para.id, 11), discount: 1000 as Minor, proformaId: 'pf1' }))).message, /at most 5% discount/);
  const r = recordSale(db, cashier, sale({ lines: paraLine(para.id, 10), discount: 1000 as Minor, proformaId: 'pf1' })).sale;
  assert.equal(r['proformaId'], 'pf1');
  const after = listRecords(db, 'proformas')[0]!;
  assert.deepEqual([after['status'], after['saleNumber']], ['Converted', r['number']]);
  // sold already: a second sale of it gets no special discount
  assert.match(refusal(() => recordSale(db, cashier, sale({ lines: paraLine(para.id, 10), discount: 1000 as Minor, proformaId: 'pf1' }))).message, /at most 5% discount/);
});
