// The shared table (the owner's request, 2026-11-26: every list and table works the way Add Stock's lines do). A page
// describes its columns; the table gives every one of them the same things:
//   · columns moved by dragging a heading (or its ← → arrows), resized by dragging its right edge, shown or hidden
//     from the Columns button, all kept on this device per table (tablekit.jsx: useColumns, ColTh)
//   · click a heading to sort by it (kept too)
//   · the first 100 rows, then more as the list scrolls, always with "Showing 100 of 2,340": no silent limits
//   · CSV of the rows and columns as they are shown
// <DataTable id="reorder" columns={[{ id, label, render(row), sortBy(row), csv(row), num, fixed, className }]} rows={…} />
import { showDateTime, showDate } from './showdate.ts';
import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Download } from 'lucide-react';
import { useColumns, ColTh, useLoadMore } from './tablekit.tsx';
import { VirtualRows } from './virtualrows.tsx';
import { useBrief } from './brieflist.tsx';
import { useSort, Empty, moneyCell, PdfButton, ExportMenu, useTitleRow } from './ui.tsx';
import { useStore, downloadFile, toCSV } from './store.tsx';

const textOf = (v: any) => (v == null || typeof v === 'boolean' ? '' : typeof v === 'string' || typeof v === 'number' ? v : '');

/**
 * id: the table's name for its saved layout · columns: [{ id, label, render(row, i), sortBy(row) (or key), key,
 * csv(row), num, fixed, className, tdClass(row) }] (the first column is fixed unless another is) · rows · rowKey(row)
 * (default row.id) · sort: [column id, 1 | -1] to start with (null: as given) · empty: what an empty list says ·
 * rowProps(row, i): more props for a row · foot: a <tfoot> row (cols) => node · csv: file name, or false ·
 * pdf: { title, subtitle } adds a PDF of every row · column noExport: left out of the CSV and PDF ·
 * inHead: the Columns and Download buttons sit in the page's title row (a page's main table; else over the table) ·
 * downloads: more choices for the Download menu · tools: false hides the Columns / CSV buttons, or a node shown beside them · step: rows per "more" · className
 */
/** A stored day or time (2026-12-29, 2026-12-29T09:15…) as the pharmacy writes dates; anything else as it is. Used on screen and
 *  in the PDF; a CSV keeps the stored form, which spreadsheets sort and read the same everywhere. */
const asShown = (v: any) => (typeof v !== 'string' ? v : /^\d{4}-\d\d-\d\d$/.test(v) ? showDate(v) : /^\d{4}-\d\d-\d\dT\d\d:/.test(v) ? showDateTime(v) : v);

export function DataTable({ pdf, id, columns, rows, rowKey = (r: any) => r.id, sort: initial = null, empty = 'Nothing here yet.', rowProps, foot, csv = id, tools, step = 100, className = '', wrapClass = 'card table-wrap', resetKey = '', caption, inHead = wrapClass === 'card table-wrap', downloads }: any) {
  const { db } = useStore();
  const cur = db.settings?.currency || '';
  const defs = useMemo(() => { const anyFixed = columns.some((c: any) => c.fixed); return columns.map((c: any, i: any) => ({ id: c.id, label: c.label, fixed: anyFixed ? !!c.fixed : i === 0 })); }, [columns]);
  const colsK = useColumns('t:' + id, defs);
  const byId = useMemo(() => Object.fromEntries(columns.map((c: any) => [c.id, c])), [columns]);
  const keys = useMemo(() => Object.fromEntries(columns.map((c: any) => [c.id, c.sortBy || (c.key ? (r: any) => r[c.key] : null)]).filter(([, f]: any) => f)), [columns]);
  const sorted = useSort(rows, keys, initial?.[0] ?? null, initial?.[1] ?? 1, 't:' + id);
  const page = useLoadMore(sorted.rows, { step, resetKey: [resetKey, sorted.by, sorted.dir, rows.length].join('|') });
  const shown = colsK.shown.map((x) => byId[x]).filter(Boolean);
  // what a cell says in a CSV or PDF: its csv(row), else its key, else its sort value, else plain text it renders
  const plain = (c: any, r: any) => (c.csv ? c.csv(r) : c.key ? r[c.key] : c.sortBy ? textOf(c.sortBy(r)) : textOf(c.render?.(r)));
  const out = shown.filter((c) => !c.noExport);
  const exportCsv = () => downloadFile(`${csv}.csv`, toCSV(sorted.rows.map((r: any) => Object.fromEntries(out.map((c) => [c.label, plain(c, r)])))), 'text/csv');
  // the PDF has every row (not only those drawn yet), in the order and columns shown
  const pdfData = () => [{ head: out.map((c) => c.label), body: sorted.rows.map((r: any) => out.map((c) => String(asShown(plain(c, r)) ?? ''))), numeric: out.map((c, i) => (c.num ? i : -1)).filter((i) => i >= 0) }];
  const cell = (c: any, r: any, i: any) => {
    const v = c.render ? c.render(r, i) : asShown(r[c.key]);
    return <td key={c.id} data-label={c.label} className={[c.num ? 'num' : '', c.className || '', c.tdClass?.(r) || ''].filter(Boolean).join(' ') || undefined}>{c.num ? moneyCell(v, cur) : v}</td>;
  };
  // 1.62: reports on a phone: the name, and the figure the table is sorted by (else its first amount of money)
  const nums = shown.filter((c) => c.num), nameCol = shown.find((c) => ['name', 'medicine', 'product'].includes(c.id)) || shown.find((c) => !c.num) || shown[0];
  const valueCol = nums.find((c) => c.id === sorted.by) || nums.find((c) => ['amount', 'total', 'value'].includes(c.id)) || nums[nums.length - 1];
  const brief = useBrief(/^(report-|sales-lines)/.test(id) && !!valueCol, sorted.rows, nameCol?.label, valueCol?.label, (r) => (nameCol.render ? nameCol.render(r) : asShown(r[nameCol.key])), (r) => (valueCol.render ? valueCol.render(r) : asShown(r[valueCol.key])));
  // one row of tools beside the title, one Download menu; an empty list shows neither (29 Dec 2026, approved)
  const { spot, head, drop } = useTitleRow(inHead && tools !== false, id);
  const some = rows.length > 0;
  const files = some && (pdf || csv !== false || downloads) ? <>
    {pdf && <PdfButton title={pdf.title} subtitle={pdf.subtitle} file={pdf.file} data={pdfData} />}
    {csv !== false && <button data-act="file" type="button" className="btn ghost tool-btn" title="Download these rows as a spreadsheet (CSV)" onClick={exportCsv}><Download size={16} /><span className="tool-label">CSV</span></button>}
    {downloads}
  </> : null;
  const closeMenu = () => document.dispatchEvent(new MouseEvent('mousedown'));
  const own = <>{some && colsK.button}{files && !drop && <ExportMenu>{files}</ExportMenu>}</>;
  const here = head === false && (some || caption || tools);
  return (
    <>
      <span ref={spot} hidden />
      {head && createPortal(own, head)}
      {drop && files && createPortal(<span className="dl-more" onClick={closeMenu}>{files}</span>, drop)}
      {tools !== false && (here || caption || tools) && (
        <div className="dt-tools no-print" data-for={id}>
          {caption && <span className="dt-caption muted small">{caption}</span>}
          {tools}
          {head === false && own}
        </div>
      )}
      {brief.bar}
      <div className={[wrapClass, brief.full ? '' : 'brief-off'].filter(Boolean).join(' ') || undefined} data-table={id}>
        <table className={className}>
          <thead hidden={!some}><tr>{shown.map((c) => <ColTh key={c.id} cols={colsK} id={c.id} sort={sorted} k={keys[c.id] ? c.id : undefined} className={[c.num ? 'num' : '', c.className || '', c.id === 'actions' ? 'th-acts' : ''].filter(Boolean).join(' ')}>{c.label}</ColTh>)}</tr></thead>
          <tbody>
            <VirtualRows rows={page.rows} render={(r: any, i: any) => { const k = rowKey(r, i); const extra = rowProps?.(r, i) || {}; return <tr key={k} {...extra}>{shown.map((c) => cell(c, r, i))}</tr>; }} />
            {!rows.length && <Empty colSpan={Math.max(1, shown.length)}>{empty}</Empty>}
          </tbody>
          {foot && rows.length > 0 && <tfoot><tr className="total-row">{shown.map((c, i) => <td key={c.id} className={c.num ? 'num' : ''}>{foot(c.id, sorted.rows, i)}</td>)}</tr></tfoot>}
        </table>
        {page.footer}
      </div>
    </>
  );
}
