// PDF downloads: receipts and reports. jsPDF + jspdf-autotable (MIT), loaded only when someone asks for a PDF.
// Web / Windows: the file downloads. Android: it is saved and the share sheet opens (WhatsApp, Drive, Files…).
import { isAndroid } from './platform.ts';
import { rewardLines, pointsLine } from './loyalty.ts';
import { isSplit, payLabel } from './tenders.ts';
import { downloadFile, localDate } from './store.tsx';
import { kitContents } from './kits.ts';
import { pharmacyLogo } from './logo.tsx';
import { showDateTime } from './showdate.ts';
import { receiptVatRows, lineMark } from './tax.ts';
import qrcode from 'qrcode-generator';
import { fiscalText } from './efris.ts';
import type jsPDF from 'jspdf';
import type { Num } from './types.ts';

/** A URA EFRIS QR code as a GIF data URL for jsPDF */
const qrGif = (text: any) => { const q = qrcode(0, 'M'); q.addData(String(text)); q.make(); return q.createDataURL(4, 4); };

const load = async () => {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  return { jsPDF, autoTable };
};
const safeName = (s: any) => String(s || 'rxpos').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');

/** Hand a finished PDF to the person: download it, or on Android save it and open the share sheet */
export async function savePdf(name: string, doc: jsPDF) {
  const file = safeName(name).replace(/(\.pdf)?$/i, '.pdf');
  if (isAndroid) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const data = doc.output('datauristring').split(',')[1];
    const { uri } = await Filesystem.writeFile({ path: file, data, directory: Directory.Cache });
    await Share.share({ title: file, url: uri, dialogTitle: 'Save or send the PDF' });
    return file;
  }
  downloadFile(file, doc.output('blob'), 'application/pdf');
  return file;
}

const money = (fmt: (arg0: any) => string, n: Num) => fmt(n).replace(/\u00a0/g, ' '); // non-breaking spaces from number formatting: the PDF font has none

/** A receipt (or proforma) as a PDF the width of the receipt paper (58 / 80 mm), or A4 */
export async function receiptPdf(sale: any, { db, fmt }: any) {
  const { jsPDF } = await load();
  const s = db.settings || {};
  const isProforma = sale.proforma || String(sale.number).startsWith('PF');
  const paper = Number(s.paperWidth) || 80;
  const W = paper <= 80 ? paper : 148; // A4-ish setting: use a tidy A5-width slip
  const M = paper <= 58 ? 3 : 4, inner = W - 2 * M;
  const branch = db.branches.find((b: any) => b.id === (sale.branchId || 'main'));
  const logo = pharmacyLogo(db);
  const head = [
    ...(db.branches.length > 1 && branch ? [branch.name] : []),
    ...(((db.branches.length > 1 && branch?.address) ? branch.address : s.address) ? [(db.branches.length > 1 && branch?.address) ? branch.address : s.address] : []),
    ...(s.phone ? ['Tel: ' + s.phone] : []), ...(s.tin ? ['TIN: ' + s.tin] : []),
    ...(isProforma ? ['PROFORMA INVOICE'] : []),
    `${sale.number} · ${showDateTime(sale.date)}`,
    `${isProforma ? 'Prepared by' : 'Served by'}: ${sale.cashier || sale.createdBy || ''}`,
    ...(sale.customerName && sale.customerName !== 'Walk-in Customer' ? ['Customer: ' + sale.customerName] : []),
  ];
  const totals = [
    ['Subtotal', money(fmt, sale.subtotal ?? sale.total)],
    ...(sale.discount > 0 ? [['Discount', '-' + money(fmt, sale.discount)]] : []),
    ...rewardLines(sale).map(([l, v]) => [l, '-' + money(fmt, v)]),
    ...receiptVatRows(sale, (n) => money(fmt, n)),
    ['TOTAL', money(fmt, sale.total), true],
    ...(!isProforma && sale.returnOf ? [[`Return of ${sale.returnOfNumber || ''}`, ''], [`Paid back (${payLabel(sale) || 'Cash'})`, money(fmt, -(sale.paid ?? sale.total))]] : []),
    // a split sale (src/tenders.ts): each part, and the change from the cash
    ...(!isProforma && !sale.returnOf && isSplit(sale) ? [...sale.payments.map((p) => [p.type === 'credit' ? 'On credit' : `Paid (${p.method})`, money(fmt, p.amount)]), ...(sale.tendered > sale.paid ? [['Change', money(fmt, sale.tendered - sale.paid)]] : [])] : []),
    ...(!isProforma && !sale.returnOf && !isSplit(sale) ? [[`Paid (${sale.payment || 'Cash'})`, money(fmt, sale.payment === 'Cash' ? sale.tendered ?? sale.total : sale.paid ?? sale.total)]] : []),
    ...(!isProforma && !sale.returnOf && sale.payment === 'Cash' && sale.tendered > sale.total ? [['Change', money(fmt, sale.tendered - sale.total)]] : []),
    ...(!isProforma && !sale.returnOf && !isSplit(sale) && (sale.paid ?? sale.total) < sale.total ? [['Balance on credit', money(fmt, sale.total - sale.paid)]] : []),
    ...(sale.momo?.txid ? [[sale.momo.provider === 'airtel' ? 'Airtel Ref' : 'MoMo Ref', sale.momo.txid]] : []),
    ...(!isProforma && pointsLine(sale) ? [[pointsLine(sale), '']] : []),
  ];
  const footer = isProforma ? 'Prices valid for 7 days.' : s.receiptFooter || '';
  const fs = paper <= 58 ? 7 : 8, lh = fs * 0.42;

  // lay out once to measure the height, then draw for real on a page exactly that long
  const draw = (doc: jsPDF) => {
    let y = M;
    if (logo) { try { const p = doc.getImageProperties(logo); const w = Math.min(inner * 0.5, 30), h = (w * p.height) / p.width; doc.addImage(logo, W / 2 - w / 2, y, w, h); y += h + 2; } catch { /* unreadable logo: skip */ } }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(fs + 3);
    for (const t of doc.splitTextToSize(s.name || 'Pharmacy', inner)) { doc.text(t, W / 2, y + 3, { align: 'center' }); y += (fs + 3) * 0.42; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(fs);
    y += 1;
    for (const line of head) for (const t of doc.splitTextToSize(line, inner)) { doc.text(t, W / 2, y + 2.5, { align: 'center' }); y += lh; }
    const rule = () => { y += 1.5; doc.setLineDashPattern([0.6, 0.6], 0); doc.line(M, y, W - M, y); doc.setLineDashPattern([], 0); y += 2.5; };
    rule();
    for (const i of sale.items || []) {
      const amt = money(fmt, i.qty * i.price) + (lineMark(sale, i) ? ' ' + lineMark(sale, i) : '');
      const nameLines = doc.splitTextToSize(i.name || '', inner - doc.getTextWidth(amt) - 2);
      nameLines.forEach((t: any, n: any) => { doc.text(t, M, y + 2.5); if (!n) doc.text(amt, W - M, y + 2.5, { align: 'right' }); y += lh; });
      const meta = [i.pack ? `${i.pack.count} × ${i.pack.name} (${i.pack.size}) @ ${money(fmt, i.pack.price)}` : `${i.qty} × ${money(fmt, i.price)}`, i.alloc?.length === 1 && i.alloc[0].batch ? 'B/N ' + i.alloc[0].batch : '', i.alloc?.[0]?.expiry ? 'Exp ' + i.alloc[0].expiry : ''].filter(Boolean).join(' · ');
      doc.setFontSize(fs - 1); doc.setTextColor(90);
      for (const t of doc.splitTextToSize(meta, inner)) { doc.text(t, M, y + 2.3); y += (fs - 1) * 0.42; }
      if (i.kit) for (const t of doc.splitTextToSize('KIT · ' + kitContents(i), inner)) { doc.text(t, M, y + 2.3); y += (fs - 1) * 0.42; }
      if (i.directions) {
        const d = [i.directions.dose, i.directions.freq, i.directions.days && `for ${i.directions.days} days`].filter(Boolean).join(' ') + (i.directions.notes?.length ? ' · ' + i.directions.notes.join(', ') : '');
        for (const t of doc.splitTextToSize(d, inner)) { doc.text(t, M, y + 2.3); y += (fs - 1) * 0.42; }
      }
      doc.setFontSize(fs); doc.setTextColor(0);
      y += 0.8;
    }
    rule();
    for (const [k, v, big] of totals) {
      if (big) { doc.setFont('helvetica', 'bold'); doc.setFontSize(fs + 2); }
      doc.text(k, M, y + 2.5); doc.text(String(v), W - M, y + 2.5, { align: 'right' });
      y += big ? (fs + 2) * 0.45 : lh;
      if (big) { doc.setFont('helvetica', 'normal'); doc.setFontSize(fs); }
    }
    if (sale.status === 'refunded') { y += 1; doc.setFont('helvetica', 'bold'); doc.text('REFUNDED', W / 2, y + 2.5, { align: 'center' }); doc.setFont('helvetica', 'normal'); y += lh; }
    const fiscal = (db.fiscal || []).find((f: any) => f.id === sale.id);
    if (fiscal && !isProforma) { rule(); for (const l of fiscal.status === 'issued' ? ['URA EFRIS e-receipt', ...fiscalText(fiscal)] : fiscalText(fiscal)) for (const t of doc.splitTextToSize(l, inner)) { doc.text(t, W / 2, y + 2.5, { align: 'center' }); y += lh; } }
    if (fiscal?.qr) { const n = Math.min(inner * 0.5, 30); try { doc.addImage(qrGif(fiscal.qr), 'GIF', W / 2 - n / 2, y + 1, n, n); y += n + 2; } catch { /* no image: the codes above are enough */ } }
    if (footer) { y += 2; for (const t of doc.splitTextToSize(footer, inner)) { doc.text(t, W / 2, y + 2.5, { align: 'center' }); y += lh; } }
    return y + M;
  };
  const height = draw(new jsPDF({ unit: 'mm', format: [W, 1000] }));
  // a short receipt is wider than it is long: say so, or jsPDF turns the page sideways
  const H = Math.max(height, 40);
  const doc = new jsPDF({ unit: 'mm', format: [W, H], orientation: H >= W ? 'portrait' : 'landscape' });
  draw(doc);
  doc.setProperties({ title: `Receipt ${sale.number}`, creator: 'RxPOS' });
  return savePdf(`${isProforma ? 'proforma' : 'receipt'}-${sale.number}`, doc);
}

const cellText = (el: any) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();

/**
 * Turn what is on screen into a report PDF: the summary tiles, then every table with its heading.
 * Action columns (buttons only) and empty-state rows are left out.
 */
export async function pagePdf(root: any, { title, subtitle = '', db, file, landscape, data, branchName = '' }: Record<string, any> = {}) {
  // data: [{ heading, head: [...], body: [[...]], numeric: [colIndex] }] instead of reading tables from the screen
  if (!root && !data) throw new Error('Nothing to export yet');
  // long tables draw only the rows on the screen (src/virtualrows.tsx): have them all there while they are read
  if (root && !data && !root.dataset?.allRows) {
    const every = (on: boolean) => { window.dispatchEvent(new CustomEvent('rxpos-all-rows', { detail: on })); if (root.dataset) { if (on) root.dataset.allRows = '1'; else delete root.dataset.allRows; } };
    every(true);
    try { return await pagePdf(root, { title, subtitle, db, file, landscape, branchName }); } finally { every(false); }
  }
  const { jsPDF, autoTable } = await load();
  const tables = data || !root ? [] : [...root.querySelectorAll('table')].filter((t) => !t.closest('.no-pdf') && (t.offsetParent !== null || t.closest('.brief-off')));
  const wide = landscape ?? (data ? data.some((d: any) => d.head.length > 7) : tables.some((t) => (t.rows[0]?.cells.length || 0) > 7));
  const doc: any = new jsPDF({ unit: 'mm', format: 'a4', orientation: wide ? 'landscape' : 'portrait' });
  const W = doc.internal.pageSize.getWidth(), M = 12;
  const s = db?.settings || {};
  let y = M;
  // 1.46 report cover line: the pharmacy's logo beside its name, and the branch when there are several
  const logo = db ? pharmacyLogo(db) : '';
  let x = M;
  if (logo) { try { const p = doc.getImageProperties(logo); const h = 11, w = Math.min(28, (h * p.width) / p.height); doc.addImage(logo, M, y - 1, w, h); x = M + w + 3; } catch { /* a logo jsPDF can't read: name only */ } }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(s.name || 'RxPOS', x, y + 4);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(100);
  doc.text([branchName && (/branch/i.test(branchName) ? branchName : branchName + ' branch'), s.address, s.phone && 'Tel: ' + s.phone].filter(Boolean).join(' · '), x, y + 9);
  doc.text(`Printed ${showDateTime(new Date())}`, W - M, y + 4, { align: 'right' });
  doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
  y += 17; doc.text(title || 'Report', M, y);
  if (subtitle) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90); y += 5; doc.text(subtitle, M, y); doc.setTextColor(0); }
  y += 4;
  const theme: any = { fontSize: 8, cellPadding: 1.6, lineColor: [220, 224, 230], lineWidth: 0.1 };
  // the RxPos Pro style: navy headings and a gold rule under the pharmacy's name (A4 papers like Pro)
  const pro = typeof document !== 'undefined' && document.documentElement.dataset.ui === 'pro';
  const headStyle: any = { fillColor: pro ? [20, 37, 68] : [13, 148, 136], textColor: 255, fontStyle: 'bold' };
  if (pro) { doc.setDrawColor(232, 184, 109); doc.setLineWidth(0.6); doc.line(M, M + 12, W - M, M + 12); doc.setLineWidth(0.1); }

  // summary tiles (label · value · note)
  const stats = [...(root?.querySelectorAll('.stat') || [])].filter((x) => x.offsetParent !== null && !x.closest('.no-pdf'));
  if (stats.length) {
    const body = stats.map((st) => {
      const label = cellText(st.querySelector(':scope > small') || { innerText: '' }).slice(0, 60);
      const value = cellText(st.querySelector(':scope > strong') || { innerText: '' }).slice(0, 40);
      const note = cellText(st.querySelector(':scope > span.muted') || { innerText: '' }).slice(0, 80);
      return [label, value, note];
    }).filter((r) => r[0] || r[1]);
    autoTable(doc, { startY: y + 2, head: [['Summary', '', '']], body, styles: theme, headStyles: headStyle, columnStyles: { 1: { fontStyle: 'bold', halign: 'right' } }, margin: { left: M, right: M } });
    y = doc.lastAutoTable.finalY + 4;
  }

  for (const t of tables) {
    const card = t.closest('.card');
    let heading = '';
    for (let el = t.previousElementSibling; el; el = el.previousElementSibling) if (/^H[2-4]$/.test(el.tagName)) { heading = cellText(el); break; }
    if (!heading && card) heading = cellText(card.querySelector('h2, h3, h4') || { innerText: '' });
    const headRow = t.tHead?.rows[0];
    const headCells = headRow ? [...headRow.cells] : [];
    const bodyRows = [...(t.tBodies[0]?.rows || [])].filter((r) => !(r.cells.length === 1 && r.cells[0].colSpan > 1));
    const footRows = [...(t.tFoot?.rows || [])];
    const width = Math.max(headCells.length, ...bodyRows.map((r) => r.cells.length), 0);
    // drop columns that only hold buttons (View / Edit…)
    const keep: number[] = [];
    for (let c = 0; c < width; c++) {
      const hText = headCells[c] ? cellText(headCells[c]) : '';
      const onlyButtons = bodyRows.every((r) => { const td = r.cells[c]; return !td || td.classList.contains('actions') || (td.querySelector('button, a') && !cellText(td).replace(/View|Edit|Delete|Print|Refund|Sell|Receive|Count|Write off|Pay/gi, '').trim()); });
      if (hText || !onlyButtons) keep.push(c);
    }
    const pick = (cells: any[]) => keep.map((c) => (cells[c] ? cellText(cells[c]) : ''));
    const body = bodyRows.map((r) => pick([...r.cells]));
    if (!body.length) continue;
    const numeric = new Set(keep.map((c, k) => (headCells[c]?.classList.contains('num') || bodyRows[0]?.cells[c]?.classList.contains('num') ? k : -1)).filter((k) => k >= 0));
    if (y > doc.internal.pageSize.getHeight() - 30) { doc.addPage(); y = M; }
    if (heading) { doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(heading, M, y + 4); y += 6; }
    autoTable(doc, {
      startY: y, head: headCells.length ? [pick(headCells)] : undefined, body, foot: footRows.length ? footRows.map((r) => pick([...r.cells])) : undefined,
      styles: theme, headStyles: headStyle, footStyles: { fillColor: [241, 245, 249], textColor: 20, fontStyle: 'bold' },
      columnStyles: Object.fromEntries([...numeric].map((k) => [k, { halign: 'right' }])), margin: { left: M, right: M },
    });
    y = doc.lastAutoTable.finalY + 6;
  }
  for (const d of data || []) {
    if (y > doc.internal.pageSize.getHeight() - 30) { doc.addPage(); y = M; }
    if (d.heading) { doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(d.heading, M, y + 4); y += 6; }
    autoTable(doc, { startY: y, head: [d.head], body: d.body.map((r: any[]) => r.map((v: null) => (v == null ? '' : String(v)))), foot: d.foot ? [d.foot] : undefined, styles: theme, headStyles: headStyle, footStyles: { fillColor: [241, 245, 249], textColor: 20, fontStyle: 'bold' },
      columnStyles: Object.fromEntries((d.numeric || []).map((k: any) => [k, { halign: 'right' }])), margin: { left: M, right: M } });
    y = doc.lastAutoTable.finalY + 6;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(130); doc.text(`${s.name || 'RxPOS'} · ${title || 'Report'}`, M, doc.internal.pageSize.getHeight() - 6); doc.text(`Page ${i} of ${pages}`, W - M, doc.internal.pageSize.getHeight() - 6, { align: 'right' }); }
  doc.setTextColor(0);
  doc.setProperties({ title: title || 'Report', creator: 'RxPOS' });
  return savePdf(file || `${title || 'report'}-${localDate()}`, doc);
}
