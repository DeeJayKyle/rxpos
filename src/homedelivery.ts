// Home deliveries (1.56): a sale taken to the customer. Off until the pharmacy switches it on (Settings → Quick switches).
//   homeDeliveries: { id, date, branchId, saleId, saleNumber, customerId, customerName, phone, address, rider, riderPhone,
//     fee, collect, status, by, sentAt, doneAt, … }        status: To send → On the way → Delivered | Came back
// The stock and the sale are the till's, as always: nothing here moves stock. Money is recorded once, by a fixed id, so two
// devices pressing at the same time count it once: the fee as cash paid into the drawer, a debt as a customer payment.
import { clientOwes } from './insurance.ts';

export const STATUS = { wait: 'To send', out: 'On the way', done: 'Delivered', back: 'Came back' };
export const deliveriesOn = (settings: any) => settings?.homeDeliveries === true;
const num = (v: any) => Math.max(0, Number(v) || 0);
export const isOpenDelivery = (r: any) => r?.status === STATUS.wait || r?.status === STATUS.out;
/** Is anything still to be paid? The fee until someone says who has it, and the medicine's own balance */
export const feeOwed = (r: any) => (r?.status !== STATUS.back && !r?.feeTo ? num(r?.fee) : 0);
export const saleOwed = (r: any) => (r?.collectedAt || r?.status === STATUS.back ? 0 : num(r?.collect));
export const feeId = (r: any) => `hd-fee-${r.id}`;
export const payId = (r: any) => `hd-pay-${r.id}`;

/** A delivery for this sale. What is left to collect is what the sale still owed when it was sent */
export function deliveryOf(sale: any, f: any, { id, user, branchId, at }: any) {
  return { id, date: at, branchId: sale.branchId || branchId, saleId: sale.id, saleNumber: sale.number, items: (sale.items || []).reduce((a: number, i: any) => a + (Number(i.qty) || 0), 0),
    customerId: sale.customerId && sale.customerId !== 'walk-in' ? sale.customerId : '', customerName: String(f.name || '').trim(), phone: String(f.phone || '').trim(), address: String(f.address || '').trim(),
    rider: String(f.rider || '').trim(), riderPhone: String(f.riderPhone || '').trim(), fee: num(f.fee), collect: sale.customerId && sale.customerId !== 'walk-in' ? Math.round(num(clientOwes(sale))) : 0,
    note: String(f.note || '').trim().slice(0, 300), status: STATUS.wait, by: user?.name || '', byId: user?.id || '' };
}
/** What is wrong with the form, or '' */
export const deliveryProblem = (f: any) => (!String(f.address || '').trim() ? 'Say where it is going' : !String(f.phone || '').trim() ? 'Add a phone number the rider can call' : Number(f.fee) < 0 ? 'A fee is 0 or more' : '');
/** The message for the rider */
export function riderText(r: any, name: string, fmt: (n: any) => string) {
  const take = saleOwed(r) + feeOwed(r);
  return [`${name}: delivery ${r.saleNumber || ''}`.trim(), `To: ${r.customerName || 'Customer'}, ${r.phone}`, `Where: ${r.address}`, take > 0 ? `Collect: ${fmt(take)}` : 'Already paid', r.note && `Note: ${r.note}`].filter(Boolean).join('\n');
}
export const deliveryTotals = (list: any[]) => ({ waiting: list.filter((r) => r.status === STATUS.wait).length, out: list.filter((r) => r.status === STATUS.out).length,
  toCollect: list.reduce((a, r) => a + saleOwed(r) + feeOwed(r), 0) });
