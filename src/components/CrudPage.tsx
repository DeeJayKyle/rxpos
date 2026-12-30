// The list page most sections use: search, table, form, delete with Undo (split out, 2026-12; code unchanged)
import { useStore, uid, del as del1, downloadFile, toCSV } from '../store.tsx';
import { useLocation } from 'react-router-dom';
import { useState, useRef, useMemo, useEffect } from 'react';
import { useSort, SearchBox, ExportMenu, isMoney, moneyCell, Empty, WhoChanged, RecordForm, Modal } from '../ui.tsx';
import { useLoadMore, useColumns, useWide, useSwipe, BulkBar, ColTh, DetailsPane } from '../tablekit.tsx';
import { deviceSettings } from '../device.ts';
import { savedView, saveView, ViewSwitch, BoardView, GalleryView } from './DataViews.tsx';
import { toast, ask } from '../feedback.tsx';
import { useListControls, useContextMenu } from '../listcontrols.tsx';
import { Pencil, CheckSquare, Copy, Download, Trash2, Plus, Ellipsis } from 'lucide-react';
import { showKey, keyOf } from '../keymap.ts';
import { VirtualRows } from '../virtualrows.tsx';


/** Generic searchable list + add/edit/delete for a db table. */
/**
 * A list of records with add / edit / delete, search and CSV export. The owner's request (2026-11-10): the same
 * keyboard, mouse and selection everywhere (src/listcontrols.tsx): arrow keys, Enter, E, Delete, N, /, Space; double-
 * click to edit; right-click for a menu; tick boxes with Shift+click ranges, and the ticked rows exported or deleted
 * together; the columns shown chosen per device; the search kept while the app is open. `bulk(rows)` adds page actions
 * for the ticked rows ([{ label, run }]); `rowMenu(r)` adds items to a row's menu.
 */
/** Lists whose single-row delete is "Deleted · Undo" instead of a question (1.46); everything else still asks */
const UNDO_TABLES = new Set(['formulations', 'expenseCategories']);


export function CrudPage({ title, subtitle, singular, table, fields, columns, blank = {}, extraActions, rowClass, rows: rowsProp, onSave, headExtra, views, canDelete = true, filter, readOnly = false, rowLocked, bulk, rowMenu, card, board, swipeActions, sideDetails, emptyText, totals, deleteEffects, modalSize }: any) {
  const { db, upsert, remove, update, user } = useStore();
  // F5: an edit says who made it and when (shown as "Edited by …" when the record opens again)
  const stamp = (rec: any, isNew: any) => (isNew ? rec : { ...rec, editedBy: user?.name || '', editedAt: new Date().toISOString() });
  const location = useLocation();
  const qKey = 'rxpos-q:' + table + ':' + location.pathname;
  const [q, setQState] = useState(() => { if (location.state?.q) return location.state.q; try { return sessionStorage.getItem(qKey) || ''; } catch { return ''; } });
  const setQ = (v: any) => { setQState(v); try { v ? sessionStorage.setItem(qKey, v) : sessionStorage.removeItem(qKey); } catch { /* storage blocked */ } };
  const [editing, setEditing] = useState<any>(null);
  const searchRef = useRef<any>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set()); // 1.46: deleted, Undo still possible
  const all0 = rowsProp || db[table];
  const all = useMemo(() => (hidden.size ? all0.filter((r: any) => !hidden.has(r.id)) : all0), [all0, hidden]);
  const ql = q.toLowerCase();
  const rows = useMemo(() => all.filter((r: any) => (!filter || filter(r)) && (!q || JSON.stringify(r).toLowerCase().includes(ql))), [all, filter, q, ql]);
  // the shared table (2026-11-26): click a heading to sort by it (a column with a key, or its own sortBy(row)); kept on
  // this device; nothing is sorted until a heading is clicked, so each list keeps its own order
  const sortKeys = useMemo(() => Object.fromEntries(columns.map((c: any) => [c.label, c.sortBy || (c.key ? (r: any) => r[c.key] : null)]).filter(([, f]: any) => f)), [columns]);
  const sorted = useSort(rows, sortKeys, null, 1, 'crud:' + table);
  // UI batch 3: 100 rows then more as the list scrolls (C7)
  const more = useLoadMore(sorted.rows, { resetKey: q + '|' + sorted.by + '|' + sorted.dir });
  const shown = more.rows;
  const name = singular || title.replace(/s$/, '');
  const startNew = () => !readOnly && setEditing({ ...blank, id: uid(), _new: true });
  const editRow = (r: any) => !readOnly && !rowLocked?.(r) && setEditing(r);
  // a command from Ctrl+K ("Add a customer") opens the form at once
  useEffect(() => { if (location.state?.create) startNew(); }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps
  // the columns shown and their order, per device (the first is always shown; UI batch 3, C2)
  const colsK = useColumns('crud:' + table, columns.map((c: any, i: any) => ({ id: c.label, label: c.label, fixed: i === 0 })), deviceSettings().hiddenCols?.[table]);
  // 1.16.0 (the owner's clean-up): a column marked empty(row) is left out while it is empty on every row in the list
  const cols = colsK.shown.map((id) => columns.find((c: any) => c.label === id)).filter(Boolean).filter((c) => !c.empty || rows.some((r: any) => !c.empty(r)));
  const cur = db.settings?.currency || '';
  const wide = useWide(); // C8: the record beside the list on wide screens (pages that ask for it)
  const swipe = useSwipe(); // C10: phones: a row swiped shows its actions (pages that give them)
  // Table / Board / Gallery (pages that describe a card), per page on this device
  const viewKey = table + ':' + location.pathname;
  const [view, setViewState] = useState(() => (card ? savedView(viewKey) : 'table'));
  const setView = (v: any) => { setViewState(v); saveView(viewKey, v); };
  const shownView = !card || (view === 'board' && !board) ? 'table' : view;

  const deletable = (r: any) => canDelete && !readOnly && !rowLocked?.(r);
  const del = async (list: any) => {
    const rs = list.filter(deletable);
    if (!rs.length) return toast(list.length ? 'These rows can\'t be deleted (a closed day, or not allowed)' : 'Nothing to delete', 'warn');
    const one = rs.length === 1;
    // 1.46: an everyday list (formulations, expense categories): one row goes at once with
    // "Deleted · Undo"; it is deleted for good (on every device) only when the 6 s are up. Money, stock and
    // prescriptions, and several rows at once, still ask first.
    if (one && UNDO_TABLES.has(table) && !deleteEffects?.(rs)?.filter(Boolean).length) {
      const r = rs[0];
      setHidden((h: Set<string>) => new Set(h).add(r.id));
      lc.clear();
      toast(`${name} deleted`, 'success', {
        action: { label: 'Undo', run: () => setHidden((h: Set<string>) => { const n = new Set(h); n.delete(r.id); return n; }) },
        done: () => { remove(table, r.id); setHidden((h: Set<string>) => { const n = new Set(h); n.delete(r.id); return n; }); },
      });
      return;
    }
    if (!(await ask({ title: one ? `Delete this ${name.toLowerCase()}?` : `Delete ${rs.length} ${title.toLowerCase()}?`, message: `${one ? '' : rs.slice(0, 5).map((r: any) => r.name || r.description || r.number || r.id).join(', ') + (rs.length > 5 ? '…' : '') + '. '}This cannot be undone.`,
      // D10: what goes, in counts, beside the red button
      effects: [`${rs.length} ${one ? name.toLowerCase() : title.toLowerCase()} removed on every device`, ...(deleteEffects?.(rs) || [])], confirmText: 'Delete', danger: true }))) return;
    if (one) remove(table, rs[0].id); else update((d: any) => { for (const r of rs) del1(d, table, r.id); });
    lc.clear();
    toast(one ? `${name} deleted` : `${rs.length} ${title.toLowerCase()} deleted`);
  };
  const exportRows = (list: any, file = table) => downloadFile(`${file}.csv`, toCSV(list.map(({ updatedAt, ...r }: any) => r)), 'text/csv');
  const lc = useListControls({ rows: shown, onEdit: readOnly ? null : editRow, onDelete: canDelete && !readOnly ? del : null, onNew: readOnly ? null : startNew, searchRef, onClearSearch: () => setQ('') });
  const menu = useContextMenu();
  const rowMenuFor = (e: any, r: any, i: any) => menu.open(e, [
    !readOnly && !rowLocked?.(r) && { label: 'Edit', Icon: Pencil, keyId: 'list:edit', run: () => editRow(r) },
    ...(rowMenu?.(r) || []),
    { label: lc.ticked.has(r.id) ? 'Untick' : 'Tick', Icon: CheckSquare, keyId: 'list:tick', run: () => lc.toggle(i) },
    { label: 'Copy', Icon: Copy, run: () => { const t = cols.map((c) => (c.render ? '' : r[c.key] ?? '')).filter((x) => x !== '').join('\t') || String(r.name || ''); navigator.clipboard?.writeText(t).then(() => toast('Copied'), () => toast('Could not copy', 'warn')); } },
    { label: lc.ticked.size > 1 && lc.ticked.has(r.id) ? `Export ${lc.ticked.size} ticked (CSV)` : 'Export this row (CSV)', Icon: Download, run: () => exportRows(lc.ticked.size > 1 && lc.ticked.has(r.id) ? lc.tickedRows : [r]) },
    deletable(r) && '-',
    deletable(r) && { label: lc.ticked.size > 1 && lc.ticked.has(r.id) ? `Delete ${lc.ticked.size} ticked` : 'Delete', Icon: Trash2, danger: true, keyId: 'list:delete', run: () => del(lc.ticked.size > 1 && lc.ticked.has(r.id) ? lc.tickedRows : [r]) },
  ]);

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{title}</h1>{subtitle && <div className="sub">{subtitle}</div>}</div>
        <div className="row gap">
          {headExtra}
          {(rows.length > 0 || q) && <SearchBox value={q} onChange={setQ} inputRef={searchRef} hint={`Search (${showKey(keyOf('list:search'))})`} />}
          {rows.length > 0 && (card || shownView === 'table') && colsK.menu(card && <ViewSwitch value={shownView} onChange={setView} board={!!board} />, shownView === 'table')}
          {rows.length > 0 && <ExportMenu><button data-act="file" className="btn ghost tool-btn" title="Export CSV (the ticked rows, or all shown)" onClick={() => exportRows(lc.tickedRows.length ? lc.tickedRows : rows)}><Download size={16} /><span className="tool-label">CSV</span></button></ExportMenu>}
          {!readOnly && <button data-act="go" className="btn primary pro-fab" onClick={startNew} title={`Add ${name.toLowerCase()} (${showKey(keyOf('list:new'))})`}><Plus size={16} />Add {name.toLowerCase()}</button>}
        </div>
      </div>
      {views?.(q)}
      <BulkBar count={lc.ticked.size} onClear={lc.clear} actions={[
        { label: 'Export', Icon: Download, run: () => exportRows(lc.tickedRows) },
        ...(bulk?.(lc.tickedRows) || []).map((b: any) => ({ ...b, run: () => b.run(lc.tickedRows, lc.clear) })),
        canDelete && !readOnly && { label: 'Delete', Icon: Trash2, danger: true, run: () => del(lc.tickedRows) },
      ]} />
      {shownView === 'board' && <BoardView rows={rows} board={board} card={card} onOpen={readOnly ? null : editRow} onMenu={(e: any, r: any) => rowMenuFor(e, r, shown.indexOf(r))} />}
      {shownView === 'gallery' && <GalleryView rows={rows} card={card} onOpen={readOnly ? null : editRow} onMenu={(e: any, r: any) => rowMenuFor(e, r, shown.indexOf(r))} />}
      {shownView === 'table' && <div className={'list-and-details' + (sideDetails && wide && editing && !editing._new ? ' with-details' : '')}><div className="card table-wrap">
        <table className="phone-rows">
          <thead hidden={!rows.length}>
            <tr><th className="tick"><input {...lc.allProps} /></th>{cols.map((c) => <ColTh key={c.label} cols={colsK} id={c.label} sort={sorted} k={sortKeys[c.label] ? c.label : undefined} className={c.num ? 'num' : ''}>{c.label}{c.num && cur && shown.some((r: any) => isMoney(c.render ? c.render(r) : r[c.key], cur)) && <small className="th-cur"> ({cur})</small>}</ColTh>)}<th aria-label="Actions" /></tr>
          </thead>
          <tbody>
            <VirtualRows rows={shown} active={lc.active} render={(r: any, i: any) => {
              const rp = lc.rowProps(r, i, rowMenuFor);
              return (
              <tr key={r.id} {...rp} {...(swipeActions ? swipe.props(r.id) : {})} className={[rowClass?.(r), rp.className, sideDetails && wide && editing?.id === r.id ? 'row-open' : ''].filter(Boolean).join(' ')}>
                <td className="tick"><input {...lc.tickProps(r, i)} /></td>
                {cols.map((c, ci) => <td key={c.label} data-label={ci ? c.label : undefined} className={[c.num ? 'num' : '', ci ? '' : 'row-title'].filter(Boolean).join(' ')}>{c.num ? moneyCell(c.render ? c.render(r) : r[c.key], cur) : c.render ? c.render(r) : r[c.key]}</td>)}
                <td className="actions">
                  {extraActions?.(r)}
                  {!readOnly && rowLocked?.(r) && <span className="muted" title="This day is closed: it can't be changed">Day closed</span>}
                  {!readOnly && !rowLocked?.(r) && <button data-act="change" className="btn sm ghost" onClick={() => setEditing(r)}><Pencil size={14} />Edit</button>}
                  {deletable(r) && <button data-act="stop" className="btn sm danger" title="Delete" aria-label="Delete" onClick={() => del([r])}><Trash2 size={14} /></button>}
                  <button type="button" className="icon-btn sm row-more" title="More actions" aria-label="More actions" onClick={(e) => rowMenuFor(e, r, i)}><Ellipsis size={16} /></button>
                  {swipeActions && swipe.openId === r.id && <span className="swipe-acts">{swipeActions(r).filter(Boolean).map((a: any) => (a.href
                    ? <a data-act="plain" key={a.label} className="btn sm" href={a.href} target={a.href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" onClick={swipe.close}>{a.Icon && <a.Icon size={14} />}{a.label}</a>
                    : <button data-act="plain" key={a.label} type="button" className="btn sm" onClick={() => { swipe.close(); a.run(); }}>{a.Icon && <a.Icon size={14} />}{a.label}</button>))}</span>}
                </td>
              </tr>
              );
            }} />
            {!rows.length && <Empty colSpan={cols.length + 2}>{q ? `No ${title.toLowerCase()} match “${q}”. Try fewer letters or another word.` : emptyText || `No ${title.toLowerCase()} yet.${readOnly ? '' : ` Add the first one and it shows here.`}`}</Empty>}
          </tbody>
          {/* C1: a money total pinned at the bottom (totals: { [column label]: (rows) => text }) */}
          {totals && rows.length > 0 && <tfoot><tr className="total-row"><td />{cols.map((c, ci) => <td key={c.label} className={c.num ? 'num' : ''}>{totals[c.label] ? totals[c.label](rows) : ci === 0 ? `Total · ${rows.length.toLocaleString()}` : ''}</td>)}<td /></tr></tfoot>}
        </table>
        {more.footer}
      </div>
      {sideDetails && wide && editing && !editing._new && (
        <DetailsPane wide title={'Edit ' + name.toLowerCase()} onClose={() => setEditing(null)}>
          <WhoChanged keyText={editing.name || editing.number || editing.description} by={editing.editedBy} at={editing.editedAt} />
          <RecordForm key={editing.id} fields={fields} initial={editing} onCancel={() => setEditing(null)}
            onSave={({ _new, stock, ...raw }: any) => { const rec = stamp(raw, _new); onSave ? onSave(rec, _new, editing) : upsert(table, rec); setEditing(null); toast(`${name} saved`, 'success', { sync: true }); }} />
        </DetailsPane>
      )}
      </div>}
      {menu.node}
      {editing && !(sideDetails && wide && !editing._new && shownView === 'table') && (
        <Modal title={(editing._new ? 'Add ' : 'Edit ') + name.toLowerCase()} onClose={() => setEditing(null)} size={modalSize || (fields.length > 12 ? 'lg' : 'md')}>
          {!editing._new && <WhoChanged keyText={editing.name || editing.number || editing.description} by={editing.editedBy} at={editing.editedAt} />}
          <RecordForm fields={fields} initial={editing} onCancel={() => setEditing(null)}
            onSave={({ _new, stock, ...raw }: any) => {
              const rec = stamp(raw, _new);
              onSave ? onSave(rec, _new, editing) : upsert(table, rec);
              setEditing(null);
              toast(`${name} ${_new ? 'added' : 'saved'}`, 'success', { sync: true });
            }} />
        </Modal>
      )}
    </div>
  );
}
