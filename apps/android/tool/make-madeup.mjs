// The made-up pharmacy behind "Try with made-up data": fictional medicines, clients and staff and a month of sales.
// Always gives the same file: node apps/android/tool/make-madeup.mjs   → assets/madeup.json
// Days are counted from `base`; the app moves every date so that `base` becomes today (features/madeup/madeup.dart).
/* global console */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'madeup.json');
const base = '2026-01-01';
let seed = 20261230;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[int(0, a.length - 1)];
const day = (n) => new Date(Date.parse(base) + n * 864e5).toISOString().slice(0, 10);
const at = (n, minutes) => new Date(Date.parse(base) + n * 864e5 + minutes * 6e4).toISOString();
const records = [];
const put = (t, rec, when) => records.push([t, { ...rec, updatedAt: when }]);
const START = -31;

// invented brands on ordinary substance names (the safety rules look at the substance)
const kinds = [
  ['paracetamol', 'Calmex', 'Analgesics', 'Tablets', ['250mg', '500mg'], 100], ['ibuprofen', 'Ibuvane', 'Analgesics', 'Tablets', ['200mg', '400mg'], 150],
  ['diclofenac', 'Diclomar', 'Analgesics', 'Tablets', ['50mg', '100mg'], 150], ['tramadol', 'Tramolin', 'Analgesics', 'Capsules', ['50mg'], 500, 'c'],
  ['amoxicillin', 'Amoxara', 'Antibiotics', 'Capsules', ['250mg', '500mg'], 250, 'rx'], ['azithromycin', 'Azirona', 'Antibiotics', 'Tablets', ['250mg', '500mg'], 1500, 'rx'],
  ['ciprofloxacin', 'Ciprovel', 'Antibiotics', 'Tablets', ['250mg', '500mg'], 400, 'rx'], ['metronidazole', 'Metrona', 'Antibiotics', 'Tablets', ['200mg', '400mg'], 100, 'rx'],
  ['doxycycline', 'Doxilane', 'Antibiotics', 'Capsules', ['100mg'], 250, 'rx'], ['cefixime', 'Cefimar', 'Antibiotics', 'Tablets', ['200mg', '400mg'], 1800, 'rx'],
  ['artemether/lumefantrine', 'Lumarta', 'Antimalarials', 'Tablets', ['20/120mg', '80/480mg'], 600], ['amlodipine', 'Amlodora', 'Heart', 'Tablets', ['5mg', '10mg'], 300, 'rx'],
  ['losartan', 'Losavane', 'Heart', 'Tablets', ['50mg', '100mg'], 500, 'rx'], ['atorvastatin', 'Atorvina', 'Heart', 'Tablets', ['10mg', '20mg'], 700, 'rx'],
  ['warfarin', 'Warfamol', 'Heart', 'Tablets', ['5mg'], 400, 'rx'], ['metformin', 'Metfora', 'Diabetes', 'Tablets', ['500mg', '850mg'], 200, 'rx'],
  ['glimepiride', 'Glimora', 'Diabetes', 'Tablets', ['2mg', '4mg'], 400, 'rx'], ['cetirizine', 'Cetrilo', 'Allergy', 'Tablets', ['10mg'], 200],
  ['loratadine', 'Loravine', 'Allergy', 'Tablets', ['10mg'], 300], ['salbutamol', 'Salbuten', 'Chest', 'Inhalers', ['100mcg'], 12000, 'rx'],
  ['omeprazole', 'Omezana', 'Stomach', 'Capsules', ['20mg', '40mg'], 300], ['oral rehydration salts', 'Hydrasip', 'Stomach', 'Sachets', ['20.5g'], 500],
  ['zinc sulphate', 'Zincara', 'Vitamins', 'Tablets', ['20mg'], 150], ['ascorbic acid', 'Vitacee', 'Vitamins', 'Tablets', ['500mg', '1000mg'], 200],
  ['clotrimazole', 'Clotrimel', 'Skin', 'Creams', ['1%'], 4000], ['hydrocortisone', 'Hydrocora', 'Skin', 'Creams', ['1%'], 5000],
  ['chloramphenicol', 'Chlorovue', 'Eyes', 'Eye Drops', ['0.5%'], 3500, 'rx'], ['promethazine', 'Promelix', 'Coughs', 'Syrups', ['5mg/5ml'], 4500],
  ['diazepam', 'Diazelan', 'Controlled', 'Tablets', ['5mg', '10mg'], 300, 'c'], ['folic acid', 'Folivera', 'Vitamins', 'Tablets', ['5mg'], 100],
];
const makers = ['Kintu', 'Nile', 'Savanna', 'Lakeside', 'Hilltop', 'Baobab', 'Crane', 'Acacia', 'Equator'];
const units = { Tablets: 'Tablet', Capsules: 'Capsule', Inhalers: 'Inhaler', Sachets: 'Sachet', Creams: 'Tube', 'Eye Drops': 'Bottle', Syrups: 'Bottle' };
const products = [];
for (const maker of makers) for (const [generic, brand, category, form, strengths, price0, flag] of kinds) for (const strength of strengths) {
  if (products.length >= 300) break;
  const n = products.length + 1, id = `mu-p${n}`;
  const price = Math.max(50, Math.round((price0 * (0.8 + rnd() * 0.6) * (strength === strengths[1] ? 1.5 : 1)) / 50) * 50);
  const cost = Math.round(price * 0.65), solid = form === 'Tablets' || form === 'Capsules';
  const p = { id, name: `${brand} ${maker} ${strength} ${form === 'Tablets' ? 'Tabs' : form === 'Capsules' ? 'Caps' : form}`, generic, form, strength, unit: units[form], category,
    barcode: `299${String(n).padStart(9, '0')}`, price, wholesale: Math.round(price * 0.85), cost, reorder: solid ? 60 : 5,
    ...(solid ? { packs: [{ name: 'Strip', size: 10 }, { name: 'Box', size: 100 }] } : {}), ...(flag === 'rx' ? { rx: true } : flag === 'c' ? { rx: true, controlled: true } : {}) };
  products.push({ ...p, solid, batches: [], cost });
  put('products', p, at(START, 300));
}

const suppliers = ['Kintu Medical Stores', 'Nile Crescent Pharma', 'Savanna Wholesale', 'Hilltop Distributors', 'Baobab Health Supplies']
  .map((name, i) => ({ id: `mu-s${i + 1}`, name, contact: `Desk ${i + 1}`, phone: `+2567000001${String(i).padStart(2, '0')}`, email: '', address: 'Sample Road' }));
suppliers.forEach((s) => put('suppliers', s, at(START, 300)));
// deliveries are paid from a bank account that started with the owner's money, so the cash book and balance sheet make sense
put('banks', { id: 'mu-bank', name: 'Sample Bank', type: 'Bank', opening: 100000000 }, at(START, 300));
const staff = [['Tia Sample', 'admin'], ['Moses Example', 'pharmacist'], ['Ruth Fictional', 'dispenser'], ['Ivan Pretend', 'cashier']]
  .map(([name, role], i) => ({ id: `mu-u${i + 1}`, name, role, email: `${name.split(' ')[0].toLowerCase()}@madeup.test`, username: name.split(' ')[0].toLowerCase(), phone: '', branchId: '', active: true }));
staff.forEach((u) => put('users', u, at(START, 300)));
const first = ['Amina', 'Brian', 'Carol', 'David', 'Esther', 'Fred', 'Grace', 'Henry', 'Irene', 'James'], last = ['Sample', 'Testa', 'Madeup', 'Fiction'];
const customers = [];
for (const l of last) for (const f of first) {
  const c = { id: `mu-c${customers.length + 1}`, name: `${f} ${l}`, phone: `+2567000002${String(customers.length).padStart(2, '0')}`, allergies: customers.length % 11 === 3 ? 'penicillin' : '' };
  customers.push(c);
  put('customers', c, at(START, 310));
}

// stock: each medicine has one or two batches, received in deliveries from the suppliers (kept as purchases)
let moves = 0;
const move = (rec, when) => put('movements', { id: `mu-m${++moves}`, note: '', branchId: 'main', date: when, ...rec }, when);
let grn = 0;
for (let i = 0; i < products.length; i += 25) {
  const d = START + (grn % 3), when = at(d, 330), s = suppliers[grn % suppliers.length], id = `mu-g${++grn}`, invoice = `INV-${1000 + grn}`;
  const items = [];
  for (const p of products.slice(i, i + 25)) for (let k = 0; k < (p.solid ? 2 : 1); k++) {
    const n = Number(p.id.slice(4));
    // a few run out or expire soon, so the lists that watch stock have something to show
    const expiry = day(k === 0 && n % 17 === 0 ? int(5, 25) : k === 0 ? int(60, 300) : int(320, 900));
    const qty = p.solid ? (n % 23 === 0 ? 30 : int(3, 8) * 100) : int(8, 40);
    const b = { id: `${p.id}-b${k + 1}`, productId: p.id, batch: `MU${String(n).padStart(3, '0')}${k ? 'B' : 'A'}`, expiry, cost: p.cost, received: day(d) };
    put('batches', b, when);
    p.batches.push({ ...b, left: qty });
    move({ productId: p.id, qty, type: 'Purchase', ref: invoice, user: 'Moses Example', batchId: b.id }, when);
    items.push({ productId: p.id, name: p.name, qty, cost: p.cost, batch: b.batch, expiry, batchId: b.id });
  }
  for (const p of products.slice(i, i + 25)) p.batches.sort((a, b) => (a.expiry < b.expiry ? -1 : 1));
  const total = items.reduce((a, x) => a + x.qty * x.cost, 0);
  put('purchases', { id, number: `GRN-MU-${String(grn).padStart(4, '0')}`, supplierId: s.id, supplierName: s.name, invoice, notes: '', date: day(d), receivedBy: 'Moses Example', total, paid: grn % 4 === 0 ? Math.round(total / 2) : total, bankId: 'mu-bank', branchId: 'main', items }, when);
}

// a month of days: a shift, its sales and now and then an expense. Uganda is 3 hours ahead: 8:00 there is 05:00Z.
let receipts = 0;
for (let d = START + 3; d < 0; d++) {
  const cashier = staff[2 + (((d % 2) + 2) % 2)], opened = 300, float = 50000;
  let cash = 0;
  const count = int(18, 30), minutes = Array.from({ length: count }, () => int(opened + 10, opened + 720)).sort((a, b) => a - b);
  for (const m of minutes) {
    const when = at(d, m), number = `R-MU-${String(++receipts).padStart(6, '0')}`, items = [];
    for (let k = int(1, 3); k > 0; k--) {
      const p = products[Math.floor(rnd() * rnd() * products.length)], b = p.batches.find((x) => x.left >= 30 || (!p.solid && x.left >= 2));
      if (!b || items.some((x) => x.id === p.id)) continue;
      const qty = p.solid ? int(1, 3) * 10 : 1;
      b.left -= qty;
      items.push({ id: p.id, name: p.name, price: p.price, cost: p.cost, qty, discount: 0, controlled: !!p.controlled, alloc: [{ batchId: b.id, qty, batch: b.batch, expiry: b.expiry }] });
      move({ productId: p.id, qty: -qty, type: 'Sale', ref: number, user: cashier.name, batchId: b.id }, when);
    }
    if (!items.length) { receipts--; continue; }
    const total = items.reduce((a, x) => a + x.price * x.qty, 0), known = rnd() < 0.35 ? pick(customers) : null, r = rnd();
    const payment = known && r < 0.15 ? 'Credit' : r < 0.4 ? 'Mobile Money' : 'Cash', paid = payment === 'Credit' ? 0 : total;
    if (payment === 'Cash') cash += total;
    put('sales', { id: `mu-r${receipts}`, number, date: when, type: 'retail', branchId: 'main', items, subtotal: total, discount: 0, tax: 0, total, payment, paid, tendered: paid,
      bankId: payment === 'Cash' ? 'cash-drawer' : '', customerId: known ? known.id : 'walk-in', customerName: known ? known.name : 'Walk-in Customer', cashier: cashier.name, status: 'completed' }, when);
  }
  if (d % 5 === 0) put('expenses', { id: `mu-e${-d}`, date: day(d), categoryId: 'expcat-electricity', description: 'Electricity units', amount: 20000, method: 'Mobile Money', bankId: '', payee: 'Sample Power', recordedBy: 'Tia Sample', branchId: 'main' }, at(d, 600));
  const expected = float + cash, variance = d % 9 === 0 ? -500 : 0;
  put('shifts', { id: `mu-h${-d}`, userId: cashier.id, user: cashier.name, branchId: 'main', openedAt: at(d, opened), float, closedAt: at(d, opened + 730), counted: expected + variance, expected, variance, note: '' }, at(d, opened + 730));
}

const settings = { name: 'Made-up Pharmacy', address: 'Sample Road', phone: '+256700000000', currency: 'UGX', decimals: 0, taxRate: 0, locale: 'en-UG', clientCapture: 'optional' };
// the licence allows the cashier desk, so it can be tried: it is still switched on in Settings
put('license', { id: 'license', features: { cashierDesk: true } }, at(-31, 480));
fs.writeFileSync(out, JSON.stringify({ base, settings, records }) + '\n');
const count = {};
for (const [t] of records) count[t] = (count[t] || 0) + 1;
console.log(`${records.length} records, ${Math.round(fs.statSync(out).size / 1024)} KB`, count);
