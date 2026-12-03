// A fictional demo pharmacy, so every page can be seen and tested with realistic data and no real pharmacy's data
// anywhere (brief §1: synthetic data only). Deterministic: the same seed gives the same pharmacy, sale for sale, so
// screenshots and tests never change. Everything goes through the real business operations (sale.ts, ops.ts), so the
// demo is also a long test of them. Nothing here ever reaches a cloud: the demo device has no sign-in token.

import { hasPin, rememberOnlineSignIn, setPin } from '../data/unlock.ts';
import type { Sql } from '../data/sql.ts';
import { transaction } from '../data/sql.ts';
import { migrate } from '../data/schema.ts';
import { getRecord, listRecords, putRecord, type WriteCtx } from '../data/records.ts';
import { recordSale, type SaleCtx, type SaleLine, type PaymentMethod } from '../data/sale.ts';
import * as ops from '../data/ops.ts';
import { BUILT_IN_ROLES } from '../domain/permissions.ts';
import { toMicro, type Minor } from '../domain/money.ts';

/** The demo pharmacy's "today": fixed, so its pages look the same on every run */
export const DEMO_TODAY = '2026-12-02';
export const DEMO_NOW = `${DEMO_TODAY}T11:30:00.000Z`;

export const DEMO_STAFF = [
  { id: 'demo-admin', name: 'Grace Achieng', role: 'admin' },
  { id: 'demo-manager', name: 'Peter Okello', role: 'manager' },
  { id: 'demo-pharmacist', name: 'Ruth Nakato', role: 'pharmacist' },
  { id: 'demo-dispenser', name: 'Samuel Mugisha', role: 'dispenser' },
  { id: 'demo-cashier', name: 'Ann Namuli', role: 'cashier' },
] as const;

// name, category, unit, price, cost, reorder level, units received (some low, some out), months to expiry of the first batch
const MEDICINES: [string, string, string, number, number, number, number, number][] = [
  ['Paracetamol 500mg', 'Analgesic', 'Tablet', 100, 40, 200, 2000, 18], ['Ibuprofen 400mg', 'Analgesic', 'Tablet', 200, 80, 150, 1200, 14],
  ['Diclofenac 50mg', 'Analgesic', 'Tablet', 200, 70, 100, 800, 2], ['Amoxicillin 500mg', 'Antibiotic', 'Capsule', 500, 220, 200, 1500, 11],
  ['Amoxiclav 625mg', 'Antibiotic', 'Tablet', 1500, 900, 60, 300, 9], ['Ciprofloxacin 500mg', 'Antibiotic', 'Tablet', 500, 200, 100, 600, 1],
  ['Metronidazole 400mg', 'Antibiotic', 'Tablet', 150, 60, 150, 1000, 15], ['Doxycycline 100mg', 'Antibiotic', 'Capsule', 300, 110, 100, 500, 20],
  ['Azithromycin 500mg', 'Antibiotic', 'Tablet', 2000, 1100, 30, 90, 13], ['Cotrimoxazole 960mg', 'Antibiotic', 'Tablet', 150, 55, 100, 700, 7],
  ['Artemether/Lumefantrine 20/120', 'Antimalarial', 'Pack', 8000, 4500, 20, 120, 10], ['Quinine 300mg', 'Antimalarial', 'Tablet', 300, 140, 50, 30, 16],
  ['Metformin 500mg', 'Diabetes', 'Tablet', 150, 60, 200, 1500, 22], ['Glibenclamide 5mg', 'Diabetes', 'Tablet', 100, 35, 100, 600, 19],
  ['Amlodipine 5mg', 'Cardiovascular', 'Tablet', 200, 70, 150, 1000, 24], ['Losartan 50mg', 'Cardiovascular', 'Tablet', 400, 160, 100, 600, 12],
  ['Atenolol 50mg', 'Cardiovascular', 'Tablet', 200, 75, 100, 500, 4], ['Hydrochlorothiazide 25mg', 'Cardiovascular', 'Tablet', 100, 30, 100, 40, 17],
  ['Nifedipine 20mg', 'Cardiovascular', 'Tablet', 250, 90, 80, 400, 21], ['Omeprazole 20mg', 'Gastro', 'Capsule', 300, 100, 150, 900, 13],
  ['Antacid suspension 200ml', 'Gastro', 'Bottle', 5000, 2800, 20, 60, 8], ['ORS sachet', 'Gastro', 'Sachet', 500, 200, 100, 600, 26],
  ['Zinc 20mg', 'Gastro', 'Tablet', 200, 70, 100, 500, 23], ['Loperamide 2mg', 'Gastro', 'Capsule', 200, 60, 50, 0, 15],
  ['Cetirizine 10mg', 'Allergy', 'Tablet', 200, 50, 100, 800, 18], ['Chlorphenamine 4mg', 'Allergy', 'Tablet', 50, 15, 100, 1000, 14],
  ['Salbutamol inhaler', 'Respiratory', 'Inhaler', 12000, 7500, 10, 40, 16], ['Cough syrup 100ml', 'Respiratory', 'Bottle', 6000, 3200, 20, 80, 3],
  ['Prednisolone 5mg', 'Steroid', 'Tablet', 100, 35, 100, 400, 20], ['Hydrocortisone cream 1%', 'Skin', 'Tube', 4000, 2000, 15, 50, 25],
  ['Clotrimazole cream 1%', 'Skin', 'Tube', 3500, 1600, 15, 60, 0], ['Fluconazole 150mg', 'Antifungal', 'Capsule', 1000, 400, 40, 200, 12],
  ['Albendazole 400mg', 'Anthelmintic', 'Tablet', 500, 180, 60, 300, 27], ['Folic acid 5mg', 'Supplement', 'Tablet', 50, 15, 200, 1500, 24],
  ['Ferrous sulphate 200mg', 'Supplement', 'Tablet', 50, 18, 200, 1200, 21], ['Multivitamin', 'Supplement', 'Tablet', 200, 80, 100, 900, 18],
  ['Vitamin C 500mg', 'Supplement', 'Tablet', 100, 35, 100, 700, 15], ['Calcium + D3', 'Supplement', 'Tablet', 300, 120, 60, 300, 19],
  ['Gentamicin eye drops', 'Eye/Ear', 'Bottle', 3000, 1400, 15, 40, 10], ['Chloramphenicol eye ointment', 'Eye/Ear', 'Tube', 2500, 1000, 15, 10, 9],
  ['Normal saline 500ml', 'Infusion', 'Bottle', 3500, 1800, 20, 100, 14], ['Dextrose 5% 500ml', 'Infusion', 'Bottle', 3500, 1900, 20, 80, 13],
  ['Syringe 5ml', 'Consumable', 'Piece', 300, 120, 100, 1000, 36], ['Cannula G22', 'Consumable', 'Piece', 1500, 700, 30, 150, 36],
  ['Gauze roll', 'Consumable', 'Roll', 2000, 900, 20, 100, 48], ['Surgical gloves (pair)', 'Consumable', 'Pair', 500, 220, 100, 800, 30],
  ['Malaria RDT', 'Diagnostic', 'Test', 3000, 1500, 30, 150, 8], ['Pregnancy test', 'Diagnostic', 'Test', 1500, 600, 20, 120, 18],
  ['Condoms (3)', 'Family planning', 'Pack', 1000, 400, 30, 200, 30], ['Emergency contraceptive', 'Family planning', 'Tablet', 5000, 2500, 10, 40, 14],
  ['Diazepam 5mg', 'Controlled', 'Tablet', 200, 80, 50, 200, 11], ['Tramadol 50mg', 'Controlled', 'Capsule', 500, 200, 50, 150, 6],
  ['Insulin (mixtard) 10ml', 'Diabetes', 'Vial', 25000, 18000, 5, 12, 5], ['Ceftriaxone 1g inj', 'Antibiotic', 'Vial', 4000, 2200, 20, 100, 12],
  ['Misoprostol 200mcg', 'Obstetric', 'Tablet', 1000, 450, 20, 60, 10], ['Ranitidine 150mg', 'Gastro', 'Tablet', 150, 50, 50, 0, 1],
  ['Erythromycin 250mg', 'Antibiotic', 'Tablet', 300, 120, 50, 200, -1], ['Mebendazole 100mg', 'Anthelmintic', 'Tablet', 200, 70, 50, 200, 0],
  ['Calamine lotion 100ml', 'Skin', 'Bottle', 3000, 1300, 10, 30, 20], ['Hand sanitiser 500ml', 'Consumable', 'Bottle', 8000, 4500, 10, 25, 24],
];

const CUSTOMERS = ['Moses Kato', 'Esther Auma', 'Joseph Ssempa', 'Mary Nansubuga', 'David Opio', 'Sarah Akello', 'Brian Tumusiime', 'Florence Nabirye', 'Isaac Wasswa', 'Agnes Atim', 'St. Jude Clinic (fictional)', 'Hope Nursing Home (fictional)'];
const SUPPLIERS = ['Lakeview Medical Supplies (fictional)', 'Kampala Pharma Distributors (fictional)', 'Nile Health Wholesalers (fictional)'];

/** Small deterministic random numbers (mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const addMonths = (d: string, m: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + m); return x.toISOString().slice(0, 10); };

/** The demo managers' PIN (shown on the demo's sign-in page): a refund over the limit asks a manager for it */
export { DEMO_APPROVER_PIN } from './demo-facts.ts';
import { DEMO_APPROVER_PIN } from './demo-facts.ts';
/** Give the demo's administrator and manager a PIN on this device, as a real sign-in with the internet would */
export async function seedDemoApprovals(db: Sql, now: number): Promise<void> {
  for (const s of DEMO_STAFF.filter((x) => x.role === 'admin' || x.role === 'manager')) {
    if (hasPin(db, DEMO_TENANT, s.id)) continue;
    await rememberOnlineSignIn(db, DEMO_TENANT, s.id, `demo-${s.role}-password`, now);
    await setPin(db, DEMO_TENANT, s.id, DEMO_APPROVER_PIN, now);
  }
}
export const DEMO_TENANT = 'demo';

/** Is this database the demo pharmacy? */
export const isDemo = (db: Sql) => db.get<{ value: string }>("SELECT value FROM kv WHERE key = 'demo'")?.value === '1';

/**
 * Fill an empty database with the demo pharmacy. Refuses a database that holds anything else, so a real pharmacy's
 * device can never be mixed with demo data.
 */
export function seedDemo(db: Sql, seed = 7): void {
  migrate(db);
  if (isDemo(db)) return;
  if (db.get<{ n: number }>('SELECT COUNT(*) AS n FROM records')!.n > 0) throw new Error('This device already holds a pharmacy: the demo is only made on an empty device.');
  const rand = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  let n = 0;
  const uid = () => `demo-${(++n).toString(36).padStart(6, '0')}`;
  const start = addDays(DEMO_TODAY, -34);

  transaction(db, () => {
    const w: WriteCtx = { txn: 'demo-setup', at: `${start}T06:00:00.000Z`, uid };
    putRecord(db, w, 'settings', { id: 'main', name: 'Sunrise Pharmacy (demo)', address: 'Plot 1, Example Road (fictional)', phone: '+256 700 000000', currency: 'UGX', decimals: 0, taxRate: 0, expiryWarnDays: 90, receiptFooter: 'Thank you. Get well soon! (demo receipt)' });
    putRecord(db, w, 'branches', { id: 'main', name: 'Main branch', code: 'SUN' });
    putRecord(db, w, 'branches', { id: 'east', name: 'East branch', code: 'SUE' });
    for (const s of DEMO_STAFF) putRecord(db, w, 'users', { id: s.id, name: s.name, email: `${s.role}@demo.invalid`, role: s.role, branchId: 'main' });
    putRecord(db, w, 'customers', { id: 'walk-in', name: 'Walk-in Customer', phone: '' });
    db.run("INSERT INTO kv (key, value) VALUES ('demo', '1') ON CONFLICT (key) DO UPDATE SET value = '1'");

    const ctxAt = (staff: (typeof DEMO_STAFF)[number], at: string): SaleCtx => ({
      user: { id: staff.id, name: staff.name, role: BUILT_IN_ROLES.find((r) => r.id === staff.role)! }, branchId: 'main', till: 1, decimals: 0,
      today: at.slice(0, 10), now: at, uid,
    });
    const admin = DEMO_STAFF[0], manager = DEMO_STAFF[1];
    const c0 = ctxAt(admin, `${start}T07:00:00.000Z`);
    const suppliers = SUPPLIERS.map((name, k) => ops.saveParty(db, c0, 'suppliers', { name, phone: `+256 77${k} 000 00${k}` }));
    const customers = CUSTOMERS.map((name, k) => ops.saveParty(db, c0, 'customers', { name, phone: `+256 70${k % 10} 111 ${String(100 + k).slice(-3)}`, ...(k === 1 ? { allergies: 'Penicillin' } : {}) }));
    const products = MEDICINES.map(([name, category, unit, price, cost, reorder]) =>
      ops.saveProduct(db, c0, { name, category, unit, price: price as Minor, cost: cost as Minor, reorderLevel: reorder, generic: name.split(' ')[0]!,
        // prescription-only, as a Ugandan pharmacy would mark them: the till asks for the prescription to be checked
        ...(['Antibiotic', 'Cardiovascular', 'Diabetes', 'Steroid'].includes(category) ? { rx: true } : {}) }));
    // selling units (Medicine list → Selling units): strips and boxes, one sold only by the strip
    const byName = (n: string) => products.find((p) => p['name'] === n)!.id;
    ops.saveSellingUnits(db, c0, byName('Paracetamol 500mg'), { packs: [{ name: 'Strip', size: 10 }, { name: 'Box', size: 100, price: 9000 as Minor }], sellAs: null, loose: true });
    ops.saveSellingUnits(db, c0, byName('Amoxicillin 500mg'), { packs: [{ name: 'Strip', size: 10, price: 4500 as Minor }], sellAs: null, loose: true });
    ops.saveSellingUnits(db, c0, byName('Cotrimoxazole 960mg'), { packs: [{ name: 'Strip', size: 10 }], sellAs: 'Strip', loose: false });
    // kits (Kits page): sold at the till from their medicines' stock
    ops.saveKit(db, c0, { name: 'Malaria RDT Kit', icon: 'droplet', color: '#b91c1c', warning: 'Test before treating: give antimalarials only for a positive result.', ack: false,
      items: [{ productId: byName('Malaria RDT'), qty: 1 }, { productId: byName('Surgical gloves (pair)'), qty: 1 }, { service: true, name: 'Testing fee', price: 2000 as Minor, cost: 0 as Minor }] });
    ops.saveKit(db, c0, { name: 'Injection Set', icon: 'syringe', color: '#1d4ed8', warning: 'Single use: one needle and syringe per patient.', ack: true,
      items: [{ productId: byName('Syringe 5ml'), qty: 1 }, { productId: byName('Cannula G22'), qty: 1 }] });

    // deliveries: one per supplier, about a month ago; the first batch of each medicine expires as listed, a second later
    const rec = ctxAt(manager, `${start}T08:00:00.000Z`);
    suppliers.forEach((s, k) => {
      const lines = MEDICINES.map((m, i) => ({ m, i })).filter(({ i }) => i % suppliers.length === k && MEDICINES[i]![6] > 0).flatMap(({ m, i }) => {
        const [name, , , , cost, , units, months] = m;
        const first = Math.max(1, Math.round(units * (months < 6 ? 0.35 : 0.5)));
        const second = units - first;
        const exp1 = months === 0 ? addDays(DEMO_TODAY, 20) : months < 0 ? addDays(DEMO_TODAY, -12) : addMonths(DEMO_TODAY, months);
        const out = [{ productId: products[i]!.id, name, qty: toMicro(first), cost: cost as Minor, batch: `${name.slice(0, 2).toUpperCase()}${100 + i}A`, expiry: exp1 }];
        if (second > 0) out.push({ productId: products[i]!.id, name, qty: toMicro(second), cost: cost as Minor, batch: `${name.slice(0, 2).toUpperCase()}${100 + i}B`, expiry: addMonths(DEMO_TODAY, Math.max(months, 0) + 12) });
        return out;
      });
      const total = lines.reduce((a, l) => a + (l.cost * l.qty) / 1e6, 0);
      ops.receiveStock(db, rec, { supplierId: s.id, invoice: `INV-${2400 + k}`, date: start, lines, paid: (k === 2 ? Math.round(total / 2) : total) as Minor });
    });

    // 34 days of trading: busier on weekdays, most in cash or mobile money, some regulars on credit
    const sellers = [DEMO_STAFF[4], DEMO_STAFF[3], DEMO_STAFF[2]];
    // slow movers that expired on the shelf are never sold; nothing is sold beyond what is left (the demo never oversells)
    const weights = MEDICINES.map(([, , , price, , , , months]): number => (months < 0 ? 0 : price <= 500 ? 6 : price <= 3000 ? 3 : 1));
    const left = MEDICINES.map(([, , , , , , units]): number => units);
    const totalW = weights.reduce((a, b) => a + b, 0);
    const pickProduct = () => { let r = rand() * totalW; for (let i = 0; i < weights.length; i++) { r -= weights[i]!; if (r <= 0) return i; } return 0; };
    for (let d = 0; d <= 34; d++) {
      const date = addDays(start, d);
      const dow = new Date(date + 'T00:00:00Z').getUTCDay();
      const count = date === DEMO_TODAY ? 14 : Math.round((dow === 0 ? 8 : dow === 6 ? 16 : 20) * (0.8 + rand() * 0.4));
      for (let s = 0; s < count; s++) {
        const minutes = 7 * 60 + Math.floor(((date === DEMO_TODAY ? 4.4 : 13) * 60 * (s + rand())) / count);
        const at = `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:${String(Math.floor(rand() * 60)).padStart(2, '0')}.000Z`;
        const seller = pick(sellers);
        const lines: SaleLine[] = [];
        const nLines = 1 + Math.floor(rand() * rand() * 4);
        for (let l = 0; l < nLines; l++) {
          const i = pickProduct();
          if (lines.some((x) => x.productId === products[i]!.id)) continue;
          const [name, , unit, price, cost] = MEDICINES[i]!;
          const qty = unit === 'Tablet' || unit === 'Capsule' ? [6, 10, 10, 14, 20][Math.floor(rand() * 5)]! : 1 + Math.floor(rand() * 2);
          if (qty > left[i]!) continue;
          left[i] = left[i]! - qty;
          lines.push({ productId: products[i]!.id, name, price: price as Minor, qty: toMicro(qty), cost: cost as Minor });
        }
        if (!lines.length) continue;
        const total = lines.reduce((a, l) => a + (l.price * l.qty) / 1e6, 0);
        const r = rand();
        const credit = r > 0.95;
        const payment: PaymentMethod = credit ? 'Credit' : r > 0.62 ? 'Mobile Money' : r > 0.58 ? 'Card' : 'Cash';
        const cust = credit || rand() > 0.8 ? pick(customers) : undefined;
        const tendered = payment === 'Cash' ? Math.ceil(total / 1000) * 1000 + (rand() > 0.6 ? 5000 : 0) : total;
        recordSale(db, ctxAt(seller, at), {
          id: uid(), type: 'retail', lines, payment, paid: (credit ? Math.floor((total * rand()) / 1000) * 1000 : total) as Minor, tendered: tendered as Minor,
          ...(cust ? { customerId: cust.id, customerName: String(cust['name']) } : {}),
          // a major allergy or interaction is charged only with the pharmacist's reason, as at the live till
          safetyReason: 'Pharmacist counselled the client and checked with the prescriber (demo)',
        });
      }
      // running costs
      if (dow === 1) ops.addExpense(db, ctxAt(manager, `${date}T09:00:00.000Z`), { date: `${date}T09:00:00.000Z`, category: 'Transport', description: 'Deliveries from suppliers', amount: 15000 as Minor, method: 'Cash' });
      if (date.endsWith('-01')) {
        ops.addExpense(db, ctxAt(admin, `${date}T08:00:00.000Z`), { date: `${date}T08:00:00.000Z`, category: 'Rent', description: 'Shop rent (demo)', amount: 1200000 as Minor, method: 'Bank', payee: 'Landlord (fictional)' });
        ops.addExpense(db, ctxAt(admin, `${date}T08:05:00.000Z`), { date: `${date}T08:05:00.000Z`, category: 'Utilities', description: 'Electricity tokens', amount: 150000 as Minor, method: 'Mobile Money' });
      }
      if (d % 9 === 4) ops.addExpense(db, ctxAt(manager, `${date}T15:00:00.000Z`), { date: `${date}T15:00:00.000Z`, category: 'Cleaning', description: 'Cleaning materials', amount: 25000 as Minor, method: 'Cash' });
    }

    // a damaged item, a counted shelf, a return, and today's open shift for the cashier
    const para = products[0]!;
    const paraBatch = listRecords(db, 'batches').filter((b) => b['productId'] === para.id).sort((a, b) => String(a['expiry']).localeCompare(String(b['expiry'])))[0]!.id;
    ops.adjustStock(db, ctxAt(manager, `${addDays(DEMO_TODAY, -6)}T10:00:00.000Z`), { productId: para.id, batchId: paraBatch, qty: toMicro(-20), reason: 'Damaged', note: 'Wet carton' });
    const someSale = listRecords(db, 'sales').filter((s) => s['payment'] === 'Cash' && String(s['date']).slice(0, 10) === addDays(DEMO_TODAY, -1)).sort((a, b) => a.id.localeCompare(b.id))[0]!;
    ops.returnSale(db, ctxAt(DEMO_STAFF[2], `${DEMO_TODAY}T08:15:00.000Z`), someSale.id, [{ line: 0, qty: 1 }], 'Client brought back an unopened pack');
    ops.openShift(db, ctxAt(DEMO_STAFF[4], `${DEMO_TODAY}T06:55:00.000Z`), 50000 as Minor);
  });
  // the demo is "already in the cloud": nothing waits to be sent, so the unsent count shows only what is done here
  db.exec('DELETE FROM outbox');
  if (!getRecord(db, 'settings', 'main')) throw new Error('The demo pharmacy was not made.');
}
