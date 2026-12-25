// Drafts (1.7): held sales and unfinished deliveries, kept as synced records in the `drafts` table so they belong to a
// person and a branch rather than to one computer: they follow the person to another device and survive a reload, a
// power cut or a closed browser tab (the web version keeps them in the cloud, nothing on the computer). A draft never
// changes stock or the books; only completing it does (as a normal sale or delivery).
//   { id, kind: 'sale' | 'delivery', branchId, mode?, userId, userName, order, startedAt, title, count, total, data }
export const OLD_DRAFT_HOURS: Record<string, any> = { sale: 4, delivery: 24 };

/** Who may see and take over everyone's drafts (not only their own) */
export const seesAllDrafts = (user: any) => !!user && user.role !== 'cashier';

export const isMine = (d: any, user: any) => !!user && d.userId === user.id;
export const ageHours = (d: any, at = Date.now()) => (at - Date.parse(d.startedAt || d.updatedAt || 0)) / 36e5;
export const isOld = (d: any, at?: number | undefined) => ageHours(d, at) >= (OLD_DRAFT_HOURS[d.kind] || 24);
export function ageText(d: any, at = Date.now()) {
  const m = Math.max(0, Math.round((at - Date.parse(d.startedAt || d.updatedAt || 0)) / 6e4));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/** The drafts a person sees for a branch (their own, or everyone's for a supervisor when `all`), oldest first */
export function draftsFor(db: any, { user, branchId, kind, all = false, mode }: any) {
  return (db.drafts || [])
    .filter((d: any) => (kind ? d.kind === kind : d.kind !== 'desk') && // a cashier desk token is no draft (src/cashierdesk.ts)
       (!branchId || d.branchId === branchId) && (!mode || (d.mode || 'retail') === mode))
    .filter((d: any) => (all && seesAllDrafts(user)) || isMine(d, user))
    .sort((a: any, b: any) => (a.order || 0) - (b.order || 0));
}

/** A held sale (the POS snapshot) as a draft record */
export function saleDraft(snap: any, { user, branchId, mode, customerName, order }: any) {
  const total = snap.cart.reduce((a: number, l: any) => a + l.price * l.qty, 0) - (Number(snap.discount) || 0);
  return {
    id: snap.id, kind: 'sale', branchId, mode, userId: user.id, userName: user.name, order: order ?? Date.now(), startedAt: snap.at,
    title: snap.label || (customerName && customerName !== 'Walk-in Customer' ? customerName : snap.cart[0]?.name || 'Sale'), count: snap.cart.length, total, data: snap,
  };
}

/**
 * An unfinished delivery (the Add Stock form) as a draft record. A scanned invoice adds `scan`: what was read (supplier
 * as written, invoice number, total, how many lines to check) and its pages, stored in the pharmacy's cloud
 * (`pages`: file paths) so whoever reviews it, on any device, can compare every line with the invoice.
 */
export function deliveryDraft(form: any, { id, user, branchId, supplierName, total, startedAt, scan }: any) {
  const lines = form.lines.filter((l: any) => l.productId || l.newName || l.read);
  return {
    id, kind: 'delivery', branchId, userId: user.id, userName: user.name, order: Date.now(), startedAt: startedAt || new Date().toISOString(),
    title: scan ? `Scanned: ${supplierName || scan.supplier || 'invoice'}` : supplierName || 'Delivery', invoice: form.invoice || '', count: lines.length, total, data: { ...form, lines },
    ...(scan ? { scan } : {}),
  };
}

/** How many lines of a scanned delivery still need a person's eye: not matched to a medicine, or flagged when read */
// a line ticked "Checked" by the person (read.ok) no longer counts (Add Stock: the lines still to check)
export const needsCheck = (l: any) => !!l.read && !l.read.ok && (!l.productId || !!l.read.check?.length || !!l.read.unclear);
export const toCheck = (lines: any) => lines.filter(needsCheck).length;
/** "quantity (other reading 24), batch (MTZO931)": what to check on a scanned line, in plain words */
const FIELD: Record<string, any> = { qty: 'quantity', unitCost: 'cost', batch: 'batch', expiry: 'expiry', name: 'medicine name', pack: 'pack size' };
export function checkText(read: any) {
  if (!read?.check?.length) return read?.unclear ? 'hard to read' : '';
  return read.check.map((f: any) => FIELD[f] + (read.alt && read.alt[f] != null && read.alt[f] !== '' ? ` (other reading: ${read.alt[f]})` : '')).join(', ');
}

// Sales slips (27 Nov 2026, from the SmarterPOS review): a held sale printed as a slip with a short code. The customer
// carries it to any counter of the branch; whoever is there types or scans the code and charges the sale. The code
// comes from the held sale's own id, so nothing new is stored; stock is checked again when the slip is opened.
const SLIP_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O or 1/I to misread
/** The slip code of a held sale: "S-" and 6 letters/digits from its id */
export function slipCode(id: any) {
  let h = 2166136261;
  for (const ch of String(id)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  let out = '';
  for (let i = 0; i < 6; i++) { out += SLIP_ALPHABET[h % 32]; h = Math.floor(h / 32) || Math.imul(h + i + 7, 2654435761) >>> 0; }
  return 'S-' + out;
}
/** Tidy what was typed or scanned into a slip code, or '' when it isn't one */
export const asSlipCode = (q: any) => { const m = String(q || '').trim().toUpperCase().replace(/\s+/g, '').match(/^S-?([2-9A-HJ-NP-Z]{6})$/); return m ? 'S-' + m[1] : ''; };
/** The held sale at this branch with this slip code, whoever held it */
export const draftBySlip = (db: any, code: string, branchId: any) => (code ? (db.drafts || []).find((d: any) => d.kind === 'sale' && (!branchId || d.branchId === branchId) && slipCode(d.id) === code) || null : null);
