// A pharmacy's receipt for what it paid for RxPOS, as an A5 PDF (the owner console)
import { savePdf } from './pdf.ts';
import { showDate } from './showdate.ts';

/** The lines of the receipt: [what, value] */
export const receiptLines = (p: any, t: any): [string, string][] => [
  ['Receipt', p.receipt], ['Date', showDate(p.date)], ['Received from', t.name],
  ['For', `${p.plan || 'RxPOS'}${p.paidUntil ? `, ${p.paidFrom ? `${showDate(p.paidFrom)} to ` : 'until '}${showDate(p.paidUntil)}` : ''}`],
  ['Paid by', p.method + (p.phone ? ` (${p.phone})` : '')], ...(p.txid ? [['Reference', p.txid] as [string, string]] : []), ...(p.note ? [['Note', p.note] as [string, string]] : []),
];

export async function paymentReceipt(p: any, t: any) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  doc.setFont('helvetica', 'bold').setFontSize(20).text('RxPOS', 14, 20);
  doc.setFont('helvetica', 'normal').setFontSize(11).text('Payment receipt', 14, 27);
  let y = 42;
  for (const [k, v] of receiptLines(p, t)) {
    doc.setTextColor(90).text(k, 14, y); doc.setTextColor(0);
    const lines = doc.splitTextToSize(v, 84); doc.text(lines, 50, y); y += 6 * lines.length + 2;
  }
  doc.setLineWidth(0.3).line(14, y, 134, y); y += 10;
  doc.setFont('helvetica', 'bold').setFontSize(15).text('Amount paid', 14, y).text(`${p.currency} ${Number(p.amount).toLocaleString('en-US')}`, 134, y, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(11).text('Thank you.', 14, y + 14);
  return savePdf(`RxPOS receipt ${p.receipt} ${t.slug || ''}`, doc);
}
