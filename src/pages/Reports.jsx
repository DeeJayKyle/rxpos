import { DateRange } from '../forms.jsx';
import { totalByMethod } from '../tenders.ts';
import { useState, useRef, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import SalesLines from './SalesLines.jsx';
import { AlertTriangle, Boxes, Crown, TrendingDown, PackageX, Banknote, Receipt, Percent, Undo2 } from 'lucide-react';
import { PageTip } from '../ui.jsx';
import { formatQty } from '../money.ts';
import { DataTable } from '../datatable.jsx';
import { useStore, today, dayOf, localDate, downloadFile, toCSV, daysUntil, stockValue, batchValue, MAIN_BRANCH, customerBalance, supplierBalance } from '../store.jsx';
import { ledger, accountBalances, loanBalance } from '../finance.ts';
import { insurerBalance } from '../insurance.ts';
import { windowSums } from '../balances.ts';
import { balanceSheet, cashFlow } from '../statements.ts';
import { Stat, Tabs, BarChart, PdfButton } from '../ui.jsx';
import { useOlderHistory, olderNote } from '../history.ts';
import { reportSummary } from '../reportSummary.ts';
import { showDate } from '../showdate.ts';
import { unitScaleAt } from '../packs.ts';
import { sumBreakdowns, breakdownLabel } from '../tax.ts';
import { shrinkage, costLookup, reasonLabel, CORRECTION_TYPES, SHRINK_TARGET } from '../stockcontrol.ts';

const sumBy = (arr, key, val) => {
  const m = {};
  arr.forEach((x) => { const k = key(x); m[k] = (m[k] || 0) + val(x); });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
};

/** Share of each part as a ring (same order and colours as the share bars in the table beside it) */
function Donut({ parts, fmt }) {
  const all = parts.reduce((a, [, v]) => a + v, 0);
  if (!all) return null;
  const R = 15.9155; // circumference 100, so each share is its own dash length
  let at = 0;
  return (
    <div className="donut" role="img" aria-label={parts.map(([k, v]) => `${k} ${Math.round((v / all) * 100)}%`).join(', ')}>
      <svg viewBox="0 0 42 42">
        <circle className="donut-track" cx="21" cy="21" r={R} />
        {parts.map(([k, v], i) => {
          const len = (v / all) * 100, off = 25 - at; at += len;
          return <circle key={k} className={'donut-seg c' + (i % 5)} cx="21" cy="21" r={R} strokeDasharray={`${Math.max(len - (parts.length > 1 ? 0.6 : 0), 0)} ${100 - len + (parts.length > 1 ? 0.6 : 0)}`} strokeDashoffset={off} />;
        })}
      </svg>
      <div className="donut-total"><small>Total</small><strong className="num">{fmt(all)}</strong></div>
    </div>
  );
}

const REPORT_GROUPS = [['sales', 'Sales', ['sales', 'lines', 'products', 'consumption']], ['money', 'Money', ['purchases', 'expenses', 'profit', 'income', 'balance', 'cashflow']], ['stock', 'Stock', ['stock', 'losses']]];
const VIEW_NAMES = { sales: 'Sales Report', lines: 'Sales lines', products: 'Sales by Product', consumption: 'Consumption (ABC)', purchases: 'Purchase Report', expenses: 'Expenses Report', profit: 'Profit & margins', stock: 'Stock Valuation', income: 'Income Statement', balance: 'Balance sheet', cashflow: 'Cash flow', losses: 'Stock losses' };

export default function Reports() {
  const { db: localDb, syncCfg, products, fmt, batchesOf, can } = useStore();
  const location = useLocation();
  const full = can('reports'); // otherwise 'reports.lines' only (e.g. cashiers): just the Sales lines tab, no profit
  const [tab, setTab] = useState(full ? location.state?.tab || 'sales' : 'lines');
  const pageRef = useRef(null);
  const TAB_NAMES = { profit: 'Profit & Margins', sales: 'Sales Report', lines: 'Sales lines', products: 'Sales by Product', consumption: 'Consumption (ABC)', purchases: 'Purchase Report', expenses: 'Expenses Report', stock: 'Stock Valuation', income: 'Income Statement', balance: 'Balance sheet', cashflow: 'Cash flow', losses: 'Stock losses' };
  const [from, setFrom] = useState(location.state?.from || today().slice(0, 8) + '01');
  const [to, setTo] = useState(location.state?.to || today());
  // stage 4 of the faster sync: dates before this device's window come from the cloud (src/history.ts)
  const older = useOlderHistory(localDb, syncCfg, from, ['sales', 'purchases', 'expenses', 'movements']);
  const db = older.db;
  const [branch, setBranch] = useState('all');
  const inBranch = (x) => branch === 'all' || (x.branchId || MAIN_BRANCH) === branch;
  const inRange = (x) => dayOf(x.date) >= from && dayOf(x.date) <= to && inBranch(x);

  const sales = db.sales.filter((s) => s.status !== 'refunded' && inRange(s));
  const refunds = db.sales.filter((s) => s.status === 'refunded' && inRange(s));
  // Nov 2026: returns of part of a sale (src/returns.ts) are in `sales` with negative figures, so every sum is net of them
  const receipts = sales.filter((s) => !s.returnOf).length;
  const rets = sales.filter((s) => s.returnOf);
  const payParts = sales.flatMap((s) => totalByMethod(s).map(([m, v]) => ({ m, v }))); // a split sale under each method
  const purchases = db.purchases.filter(inRange);
  const expenses = db.expenses.filter(inRange);
  const revenue = sales.reduce((a, s) => a + s.total - s.tax, 0);
  const tax = sales.reduce((a, s) => a + s.tax, 0);
  // VAT by category (src/tax.ts): the taxable value and VAT of each category, for the VAT return (and EFRIS later)
  const vatRows = sumBreakdowns(sales.map((s) => [s]));
  const vatTable = (
    <div style={{ overflowX: 'auto' }}><table className="vat-table" data-testid="vat-breakdown">
      <thead><tr><th>VAT category</th><th className="num">Sales before VAT</th><th className="num">VAT</th></tr></thead>
      <tbody>
        {vatRows.map((r) => <tr key={r.category ?? 'older'}><td>{breakdownLabel(r)}</td><td className="num">{fmt(r.net)}</td><td className="num">{fmt(r.tax)}</td></tr>)}
        {!vatRows.length && <tr><td colSpan={3} className="empty">No sales in this period</td></tr>}
      </tbody>
    </table></div>
  );
  const cogs = sales.reduce((a, s) => a + s.items.reduce((b, i) => b + (i.cost || 0) * i.qty, 0), 0);
  const expTotal = expenses.reduce((a, e) => a + e.amount, 0);
  const productsById = new Map(products.map((p) => [p.id, p]));
  const writeOffs = db.movements.filter((m) => inRange(m) && m.type === 'Expired write-off')
    .reduce((a, m) => { const p = productsById.get(m.productId); return a + -m.qty * unitScaleAt(p, m.date) * (p?.cost || 0); }, 0);

  const days = [];
  for (let d = new Date(from); d <= new Date(to) && days.length < 366; d = new Date(d.getTime() + 864e5)) {
    const key = localDate(d);
    days.push({ label: key, values: [sales.filter((s) => dayOf(s.date) === key).reduce((a, s) => a + s.total, 0)] });
  }

  const byProduct = {};
  // quantities from before a medicine's unit of issue changed are counted in its unit of today (src/packs.ts)
  const unitNow = (i, s) => i.qty * (i.kit ? 1 : unitScaleAt(productsById.get(i.id), s.date));
  sales.forEach((s) => s.items.forEach((i) => {
    byProduct[i.name] ??= { product: i.name, qty: 0, revenue: 0, cost: 0 };
    byProduct[i.name].qty += unitNow(i, s); byProduct[i.name].revenue += i.qty * i.price; byProduct[i.name].cost += i.qty * (i.cost || 0);
  }));
  const productRows = Object.values(byProduct).sort((a, b) => b.revenue - a.revenue).map((r) => ({ ...r, profit: r.revenue - r.cost }));

  const Range = (
    <div className="row gap">
      {db.branches.length > 1 && (
        <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch">
          <option value="all">All branches</option>
          {db.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      )}
      <DateRange from={from} to={to} allowAll={false} onChange={(r) => { setFrom(r.from); setTo(r.to); }} />
    </div>
  );

  // what the figures cover, said in words on the page and on the PDF (the report itself is unchanged)
  const multi = db.branches.length > 1;
  const branchWords = !multi ? '' : branch === 'all' ? 'All branches' : db.branches.find((b) => b.id === branch)?.name || 'Main branch';
  const scopeWords = [branchWords, ['stock', 'balance'].includes(tab) ? `As at ${showDate(new Date())} (this device's branch stock)` : `${from} to ${to}`].filter(Boolean).join(' · ');
  // expenses are kept for the whole pharmacy (no branch): a branch's report counts them under the main branch only
  const expenseNote = multi && branch !== 'all' && ['expenses', 'income'].includes(tab)
    ? (branch === MAIN_BRANCH ? 'Expenses are recorded for the whole pharmacy, not per branch; all of them are counted under the main branch.' : 'Expenses are recorded for the whole pharmacy, not per branch, so none are counted for this branch. Choose All branches or the main branch to see them.')
    : '';
  const DEFS = { sales: 'Sales include tax and exclude refunded receipts.', lines: 'Every medicine sold; refunded receipts left out.', products: 'Revenue is quantity × price per line, before receipt discounts.', profit: 'Gross profit = sales less tax, less the cost recorded on each line.', purchases: 'Deliveries received in the period, at invoice cost.', expenses: 'Expenses recorded in Finance in the period.', income: 'Sales less tax, cost of goods, expenses and expired write-offs.', balance: 'What the pharmacy owns and owes today, for the whole pharmacy; stock is this device\'s branch, at cost.', cashflow: 'Money that came in and went out of the cash drawer and banks, for the whole pharmacy; moves between your own accounts are left out.', consumption: 'Medicines ranked by sales value (A = top 80%).', stock: 'Each batch at its cost; expired batches shown apart.', losses: 'Counts, adjustments, inventory edits and expired write-offs, at cost; shrinkage is the net loss as a share of the cost of sales.' };


  return (
    <div className="page" ref={pageRef}>
      {olderNote(older) && <p className="muted small" role="status">{olderNote(older)}</p>}
      <div className="page-head"><h1>Reports</h1><div className="row gap wrap">{!['stock', 'balance'].includes(tab) && Range}{tab !== 'lines' && <PdfButton target={pageRef} title={TAB_NAMES[tab]} subtitle={scopeWords} />}</div></div>
      {full && <PageTip id="reports" title="Reading your figures">Pick the dates at the top right. Profit &amp; margins shows what each medicine earns and lists prices below your target margin; every table exports to PDF or CSV.</PageTip>}
      {/* nine reports in three groups (the owner's choice, 2026-11-15): Sales, Money and Stock, each with its views */}
      {/* 1.16.0 (the owner's clean-up): the groups and their reports on one row; no shortcut cards (the menu has them) */}
      <div className="report-nav">
      {full && (
        <div className="seg report-groups" role="radiogroup" aria-label="Reports">
          {REPORT_GROUPS.map(([k, label, views]) => <button key={k} type="button" role="radio" aria-checked={views.includes(tab)} className={views.includes(tab) ? 'on' : ''} onClick={() => !views.includes(tab) && setTab(views[0])}>{label}</button>)}
        </div>
      )}
      {(() => {
        const views = !full ? ['lines'] : REPORT_GROUPS.find(([, , v]) => v.includes(tab))[2];
        return views.length > 1 || !full ? <Tabs value={tab} onChange={setTab} tabs={views.map((v) => [v, VIEW_NAMES[v]])} /> : null;
      })()}
      </div>

      {/* F9: one plain line from the report's own figures */}
      {(() => {
        const span = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
        const pf = localDate(new Date(Date.parse(from) - span * 864e5)), pt = localDate(new Date(Date.parse(from) - 864e5));
        const prevSales = db.sales.filter((x) => x.status !== 'refunded' && inBranch(x) && dayOf(x.date) >= pf && dayOf(x.date) <= pt);
        const top = (pairs) => pairs[0]?.[0];
        const salesTotal = revenue + tax, gp = revenue - cogs;
        const prevGp = prevSales.reduce((a, x) => a + x.total - x.tax - x.items.reduce((b, i) => b + (i.cost || 0) * i.qty, 0), 0);
        const inStock = tab === 'stock' ? products.filter((p) => p.stock > 0) : [];
        const sv = tab === 'stock' ? stockValue(inStock, batchesOf) : { value: 0, expired: 0 };
        const line = reportSummary(tab, {
          sales: salesTotal, prevSales: prevSales.reduce((a, x) => a + x.total, 0), receipts, topProduct: productRows[0]?.product,
          topProductShare: productRows[0] && revenue ? Math.round((productRows[0].revenue / revenue) * 100) : null,
          lines: sales.reduce((a, x) => a + x.items.length, 0),
          purchases: purchases.reduce((a, x) => a + (x.total || 0), 0), topSupplier: top(sumBy(purchases, (x) => x.supplierName, (x) => x.total)),
          expenses: expTotal, topCategory: top(sumBy(expenses, (e) => db.expenseCategories.find((c) => c.id === e.categoryId)?.name || 'Other', (e) => e.amount)),
          profit: gp, margin: revenue ? Math.round((gp / revenue) * 100) : null, prevProfit: prevSales.length ? prevGp : null,
          stockValue: sv.value, expiredValue: sv.expired,
        }, fmt);
        return line ? <p className="report-summary" data-testid="report-summary">{line}</p> : null;
      })()}
      <p className="report-scope small" role="note" data-testid="report-scope">
        <strong>{TAB_NAMES[tab]}</strong> · {scopeWords}{DEFS[tab] ? ` · ${DEFS[tab]}` : ''}
        {expenseNote && <span className="text-warn block"><span aria-hidden="true">⚠ </span>{expenseNote}</span>}
      </p>

      {tab === 'sales' && (
        <>
          <div className="stats kpis">
            <Stat label="Sales" value={fmt(revenue + tax)} sub={`${receipts} receipts`} tone="teal" icon={Banknote} />
            <Stat label="Average sale" value={fmt(receipts ? (revenue + tax) / receipts : 0)} tone="blue" icon={Receipt} />
            <Stat label="Discounts given" value={fmt(sales.reduce((a, s) => a + (s.discount || 0), 0))} tone="violet" icon={Percent} />
            <Stat label="Refunds" value={fmt(refunds.reduce((a, s) => a + s.total, 0) - rets.reduce((a, s) => a + s.total, 0))} sub={`${refunds.length + rets.length} receipts`} tone="red" icon={Undo2} />
          </div>
          <div className="card"><h3>Daily sales</h3><BarChart key={from + to + branch} fmt={fmt} data={days} series={[{ name: 'Sales' }]} /></div>
          <div className="grid2">
            <div className="card"><h3>By payment method</h3>
              <Donut parts={sumBy(payParts, (x) => x.m, (x) => x.v)} fmt={fmt} />
              <table className="share-table"><tbody>
              {(() => { const all = sales.reduce((a, s) => a + s.total, 0); return sumBy(payParts, (x) => x.m, (x) => x.v).map(([k, v], i) => (
                <tr key={k}><td>{k}</td>
                  <td className="share"><span className="share-bar" aria-hidden="true"><i className={'c' + (i % 5)} style={{ width: `${all ? (v / all) * 100 : 0}%` }} /></span><span className="share-pct">{all ? Math.round((v / all) * 100) : 0}%</span></td>
                  <td className="num">{fmt(v)}</td></tr>
              )); })()}
            </tbody></table></div>
            <div className="card"><h3>By staff</h3>{(() => {
              // 27 Nov 2026 (from the SmarterPOS review): sales, number of sales and, when set in Settings, commission per person
              const pct = Number(db.settings.commissionPct) || 0;
              const count = new Map(); for (const x of sales) count.set(x.cashier, (count.get(x.cashier) || 0) + 1);
              const rows = sumBy(sales, (x) => x.cashier, (x) => x.total);
              return (<><table className="by-staff"><thead><tr><th>Staff</th><th className="num">Sales</th><th className="num">Amount</th>{pct > 0 && <th className="num">Commission {pct}%</th>}</tr></thead><tbody>
                {rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{count.get(k) || 0}</td><td className="num">{fmt(v)}</td>{pct > 0 && <td className="num">{fmt(Math.round(v * pct) / 100)}</td>}</tr>)}
              </tbody></table>
              <button type="button" className="btn sm ghost mt-2" onClick={() => downloadFile('sales-by-staff.csv', toCSV(rows.map(([k, v]) => ({ staff: k, sales: count.get(k) || 0, amount: v, ...(pct > 0 ? { commission: Math.round(v * pct) / 100 } : {}) }))), 'text/csv')}>Export CSV</button></>);
            })()}
            <h3 className="mt-4">Retail vs wholesale</h3><table><tbody>
              {sumBy(sales, (s) => s.type || 'retail', (s) => s.total).map(([k, v]) => <tr key={k}><td className="cap">{k}</td><td className="num">{fmt(v)}</td></tr>)}
            </tbody></table></div>
          </div>
          <div className="card"><h3>VAT by category</h3>{vatTable}</div>
        </>
      )}

      {tab === 'products' && (
        <div className="card table-wrap">
          <div className="row between pad"><h3>Sales by product</h3><button className="btn sm ghost" onClick={() => downloadFile('sales-by-product.csv', toCSV(productRows), 'text/csv')}>Export CSV</button></div>
          <table>
            <thead><tr><th>Product</th><th className="num">Qty</th><th className="num">Revenue</th><th className="num">Cost</th><th className="num">Profit</th></tr></thead>
            <tbody>
              {productRows.map((r) => <tr key={r.product}><td>{r.product}</td><td className="num">{formatQty(r.qty)}</td><td className="num">{fmt(r.revenue)}</td><td className="num">{fmt(r.cost)}</td><td className="num">{fmt(r.profit)}</td></tr>)}
              {!productRows.length && <tr><td colSpan={5} className="empty">No sales in this period</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'lines' && <SalesLines from={from} to={to} branch={branch} money={full} initial={{ medicine: location.state?.medicine }} db={db} />}

      {tab === 'consumption' && <ConsumptionReport sales={sales} from={from} to={to} />}

      {tab === 'purchases' && (
        <>
          <div className="stats">
            <Stat label="Purchases" value={fmt(purchases.reduce((a, p) => a + p.total, 0))} sub={`${purchases.length} deliveries`} />
            <Stat label="Paid" value={fmt(purchases.reduce((a, p) => a + (p.paid ?? p.total), 0))} />
            <Stat label="On credit" value={fmt(purchases.reduce((a, p) => a + p.total - (p.paid ?? p.total), 0))} />
          </div>
          <div className="card"><h3>By supplier</h3><table><tbody>
            {sumBy(purchases, (p) => p.supplierName, (p) => p.total).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{fmt(v)}</td></tr>)}
            {!purchases.length && <tr><td className="empty">No purchases in this period</td></tr>}
          </tbody></table></div>
        </>
      )}

      {tab === 'expenses' && (
        <div className="card">
          <h3>Expenses by category – total {fmt(expTotal)}</h3>
          <table><tbody>
            {sumBy(expenses, (e) => db.expenseCategories.find((c) => c.id === e.categoryId)?.name || 'Other', (e) => e.amount).map(([k, v]) => (
              <tr key={k}><td>{k}</td><td className="num">{fmt(v)}</td><td className="num muted">{Math.round((v / expTotal) * 100)}%</td></tr>
            ))}
            {!expenses.length && <tr><td className="empty">No expenses in this period</td></tr>}
          </tbody></table>
        </div>
      )}

      {tab === 'stock' && (() => {
        // the same rule as Inventory and the dashboard (store.jsx → batchValue): physical stock × the medicine's current cost,
        // and only the batches that have expired count as expired.
        const inStock = products.filter((p) => p.stock > 0);
        const sv = stockValue(inStock, batchesOf);
        const sellable = (p) => batchesOf(p.id).reduce((a, b) => a + (b.qty > 0 && !(b.expiry && daysUntil(b.expiry) < 0) ? b.qty : 0), 0);
        const retail = inStock.reduce((a, p) => a + sellable(p) * (p.price || 0), 0);
        return (
          <>
            <div className="stats">
              <Stat label="Stock at cost" value={fmt(sv.value)} sub={`${inStock.length} items · each batch at its cost · expired not included`} />
              <Stat label="Stock at retail" value={fmt(retail)} sub="unexpired stock at today's prices" />
              <Stat label="Potential profit" value={fmt(retail - sv.value)} sub="retail less cost, unexpired stock" />
              <Stat label="Expired stock (cost)" value={fmt(sv.expired)} sub="expired batches still in stock" tone="red" />
            </div>
            <div className="card"><h3>By formulation <small className="muted">(at cost, expired not included)</small></h3><table><tbody>
              {sumBy(inStock, (p) => p.form || '—', (p) => batchValue(p, batchesOf).value).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{fmt(v)}</td></tr>)}
            </tbody></table></div>
          </>
        );
      })()}

      {tab === 'balance' && <BalanceSheet />}
      {tab === 'cashflow' && <CashFlow from={from} to={to} />}
      {tab === 'losses' && <LossReport db={db} from={from} to={to} branch={branch} fmt={fmt} />}
      {tab === 'profit' && <ProfitReport sales={sales} />}
      {tab === 'income' && (
        <div className="card statement">
          <h3>Income statement · {from} to {to}</h3>
          <table><tbody>
            <tr><td>Sales (excluding tax)</td><td className="num">{fmt(revenue)}</td></tr>
            <tr><td>Less: cost of goods sold</td><td className="num">({fmt(cogs)})</td></tr>
            <tr className="sub"><td>Gross profit</td><td className="num">{fmt(revenue - cogs)}</td></tr>
            {sumBy(expenses, (e) => db.expenseCategories.find((c) => c.id === e.categoryId)?.name || 'Other', (e) => e.amount).map(([k, v]) => (
              <tr key={k}><td className="indent">{k}</td><td className="num">({fmt(v)})</td></tr>
            ))}
            {writeOffs > 0 && <tr><td className="indent">Expired stock written off</td><td className="num">({fmt(writeOffs)})</td></tr>}
            <tr className="sub"><td>Total operating expenses</td><td className="num">({fmt(expTotal + writeOffs)})</td></tr>
            <tr className="grand"><td>Net profit</td><td className="num">{fmt(revenue - cogs - expTotal - writeOffs)}</td></tr>
            <tr><td className="muted">Tax collected (not income)</td><td className="num muted">{fmt(tax)}</td></tr>
          </tbody></table>
          <h3 style={{ marginTop: 16 }}>VAT by category</h3>{vatTable}
        </div>
      )}
    </div>
  );
}

/** Balance sheet as at today (src/statements.ts): cash and banks, stock at cost, who owes us, whom we owe */
function BalanceSheet() {
  const { db, products, batchesOf, fmt } = useStore();
  const bs = useMemo(() => {
    const sums = windowSums(db);
    const named = (list, amount) => list.map((x) => ({ name: x.name || x.lender || 'Unnamed', amount: amount(x) }));
    return balanceSheet({
      banks: db.banks, balances: accountBalances(db), stock: stockValue(products.filter((p) => p.stock > 0), batchesOf),
      debtors: named(db.customers, (c) => customerBalance(db, c.id)), insurers: named(db.insurers || [], (i) => insurerBalance(db.sales, db.payments, i.id, sums)),
      creditors: named(db.suppliers, (x) => supplierBalance(db, x.id)), loans: named(db.loans, (l) => loanBalance(db, l).balance),
    });
  }, [db, products, batchesOf]);
  const group = (g) => [
    <tr key={g.key} className="sub"><td>{g.label}</td><td className="num">{fmt(g.total)}</td></tr>,
    ...g.rows.slice(0, 12).map((r, i) => <tr key={g.key + i}><td className="indent">{r.name}</td><td className="num muted">{fmt(r.amount)}</td></tr>),
    ...(g.rows.length > 12 ? [<tr key={g.key + '-more'}><td className="indent muted">…and {g.rows.length - 12} more</td><td /></tr>] : []),
  ];
  return (
    <div className="card statement">
      <h3>Balance sheet · as at {showDate(new Date())}</h3>
      <table><tbody>
        <tr><td><strong>What the pharmacy owns</strong></td><td /></tr>
        {bs.assets.flatMap(group)}
        <tr className="grand"><td>Total assets</td><td className="num">{fmt(bs.totalAssets)}</td></tr>
        <tr><td><strong>What the pharmacy owes</strong></td><td /></tr>
        {bs.liabilities.flatMap(group)}
        <tr className="grand"><td>Total liabilities</td><td className="num">{fmt(bs.totalLiabilities)}</td></tr>
        <tr className="grand"><td>Owner&apos;s equity (assets less liabilities)</td><td className="num">{fmt(bs.equity)}</td></tr>
        {bs.expiredStock > 0 && <tr><td className="muted">Expired stock still on the shelves, not counted above</td><td className="num muted">{fmt(bs.expiredStock)}</td></tr>}
      </tbody></table>
      <p className="muted small">Worked out from your records: banks and the cash drawer (Finance), stock at cost, debtors, insurers, creditors and loans. Tax collected that is still to be paid to URA is not shown.</p>
    </div>
  );
}

/** Cash flow statement for the chosen dates (src/statements.ts) */
function CashFlow({ from, to }) {
  const { db, fmt } = useStore();
  const cf = useMemo(() => {
    const now = Object.values(accountBalances(db)).reduce((a, v) => a + (Number(v) || 0), 0);
    return cashFlow(ledger(db), { from, to, closingNow: now });
  }, [db, from, to]);
  const lines = (rows) => rows.map((r) => <tr key={r.label}><td className="indent">{r.label}</td><td className="num">{r.amount < 0 ? `(${fmt(-r.amount)})` : fmt(r.amount)}</td></tr>);
  const money = (v) => (v < 0 ? `(${fmt(-v)})` : fmt(v));
  return (
    <div className="card statement">
      <h3>Cash flow statement · {from} to {to}</h3>
      <table><tbody>
        <tr><td>Cash and bank at the start</td><td className="num">{money(cf.opening)}</td></tr>
        <tr><td><strong>Running the pharmacy</strong></td><td /></tr>
        {lines(cf.operating)}
        <tr className="sub"><td>Net cash from running the pharmacy</td><td className="num">{money(cf.operatingTotal)}</td></tr>
        <tr><td><strong>Borrowing and repaying</strong></td><td /></tr>
        {lines(cf.financing)}
        <tr className="sub"><td>Net cash from loans</td><td className="num">{money(cf.financingTotal)}</td></tr>
        <tr className="sub"><td>Change in cash and bank</td><td className="num">{money(cf.net)}</td></tr>
        <tr className="grand"><td>Cash and bank at the end</td><td className="num">{money(cf.closing)}</td></tr>
      </tbody></table>
      <p className="muted small">Figures in brackets went out. Deposits, withdrawals and transfers between your own accounts are left out, because the money stays in the pharmacy.</p>
    </div>
  );
}

/** Profit per medicine and per category over the period, and a check of today's prices against the target margin */
function ProfitReport({ sales }) {
  const { db, products, fmt } = useStore();
  const [by, setBy] = useState('product');
  const target = Number(db.settings.minMargin ?? 20);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const rows = useMemo(() => {
    const m = new Map();
    for (const s of sales) for (const i of s.items) {
      const p = byId.get(i.id);
      const key = by === 'product' ? i.id || i.name : i.kit ? 'Kits' : (p?.category || p?.form || 'Other'); // a kit's profit is from its medicines' costs
      const r = m.get(key) || { key, name: by === 'product' ? i.name : key, qty: 0, revenue: 0, cost: 0 };
      // the line's share of a sale discount comes off its revenue
      const share = s.subtotal > 0 ? (i.qty * i.price) / s.subtotal : 0;
      r.qty += i.kit ? i.qty : i.qty * unitScaleAt(p, s.date); r.revenue += i.qty * i.price - (s.discount || 0) * share; r.cost += i.qty * (i.cost || 0);
      m.set(key, r);
    }
    return [...m.values()].map((r) => ({ ...r, profit: r.revenue - r.cost, margin: r.revenue > 0 ? ((r.revenue - r.cost) / r.revenue) * 100 : 0 })).sort((a, b) => b.profit - a.profit);
  }, [sales, byId, by]);
  const tot = rows.reduce((a, r) => ({ revenue: a.revenue + r.revenue, cost: a.cost + r.cost }), { revenue: 0, cost: 0 });
  // today's prices: in-stock medicines selling below cost or below the target margin
  const check = useMemo(() => products.filter((p) => p.stock > 0 && p.price > 0 && p.cost > 0)
    .map((p) => ({ p, margin: ((p.price - p.cost) / p.price) * 100 })).filter((r) => r.margin < target).sort((a, b) => a.margin - b.margin), [products, target]);
  const low = (m) => (m < 0 ? 'text-danger' : m < target ? 'text-warn' : '');
  return (
    <>
      <div className="stats">
        <Stat label="Gross profit" value={fmt(tot.revenue - tot.cost)} sub={`on ${fmt(tot.revenue)} sales`} />
        <Stat label="Gross margin" value={(tot.revenue ? Math.round(((tot.revenue - tot.cost) / tot.revenue) * 100) : 0) + '%'} sub={`target ${target}% (Settings)`} />
        <Stat label="Priced below cost" value={check.filter((r) => r.margin < 0).length} sub="in stock now" tone={check.some((r) => r.margin < 0) ? 'red' : ''} />
        <Stat label={`Below ${target}% margin`} value={check.filter((r) => r.margin >= 0).length} sub="in stock now" tone="amber" />
      </div>
      {check.length > 0 && (
        <div className="card table-wrap">
          <h3><AlertTriangle size={17} /> Price check: {check.length} medicine{check.length === 1 ? '' : 's'} below the {target}% margin</h3>
          <DataTable id="report-price-check" wrapClass="dt-inner" rows={check} rowKey={(r) => r.p.id} sort={['margin', 1]} csv="price-check" columns={[
            { id: 'name', label: 'Medicine', sortBy: (r) => r.p.name, render: (r) => <strong>{r.p.name}</strong> },
            { id: 'cost', label: 'Cost', num: true, sortBy: (r) => r.p.cost, render: (r) => fmt(r.p.cost) },
            { id: 'price', label: 'Retail', num: true, sortBy: (r) => r.p.price, render: (r) => fmt(r.p.price) },
            { id: 'margin', label: 'Margin', num: true, sortBy: (r) => r.margin, tdClass: (r) => low(r.margin), render: (r) => <strong>{r.margin < 0 ? 'below cost' : Math.round(r.margin) + '%'}</strong> },
            { id: 'target', label: `Price for ${target}%`, num: true, sortBy: (r) => Math.ceil(r.p.cost / (1 - target / 100)), render: (r) => fmt(Math.ceil(r.p.cost / (1 - target / 100))) },
            { id: 'stock', label: 'In stock', num: true, sortBy: (r) => r.p.stock, render: (r) => r.p.stock },
          ]} />
          <p className="muted small">Change prices in Quick Edit. The margin here is profit as a share of the selling price.</p>
        </div>
      )}
      <div className="card table-wrap">
        <div className="row between gap"><h3>Profit by {by === 'product' ? 'medicine' : 'category'}</h3>
          <div className="row gap"><Tabs tabs={[['product', 'Medicine'], ['category', 'Category']]} value={by} onChange={setBy} />
            <button className="btn sm ghost" onClick={() => downloadFile(`profit-by-${by}.csv`, toCSV(rows.map((r) => ({ [by]: r.name, qty: r.qty, revenue: Math.round(r.revenue), cost: Math.round(r.cost), profit: Math.round(r.profit), marginPct: r.margin.toFixed(1) }))), 'text/csv')}>Export CSV</button></div></div>
        <DataTable id={'report-profit-' + by} wrapClass="dt-inner" rows={rows} rowKey={(r) => r.key} sort={['profit', -1]} csv={false}
          empty="No sales in this period. Choose other dates, or sell at the POS and they show here." columns={[
            { id: 'name', label: by === 'product' ? 'Medicine' : 'Category', key: 'name' },
            { id: 'qty', label: 'Qty', num: true, sortBy: (r) => r.qty, render: (r) => formatQty(r.qty) },
            { id: 'revenue', label: 'Sales', num: true, sortBy: (r) => r.revenue, render: (r) => fmt(r.revenue) },
            { id: 'cost', label: 'Cost', num: true, sortBy: (r) => r.cost, render: (r) => fmt(r.cost) },
            { id: 'profit', label: 'Profit', num: true, sortBy: (r) => r.profit, tdClass: (r) => (r.profit < 0 ? 'text-danger' : ''), render: (r) => fmt(r.profit) },
            { id: 'margin', label: 'Margin', num: true, sortBy: (r) => r.margin, tdClass: (r) => low(r.margin), render: (r) => Math.round(r.margin) + '%' },
          ]} />
      </div>
    </>
  );
}

/** Consumption & ABC analysis: how much of each medicine was used in the period, ranked A/B/C by value, so the few
 *  items that tie up most of the money (class A) get the closest watch. Also flags fast movers about to run out and
 *  stock that didn't move at all. */
function ConsumptionReport({ sales, from, to }) {
  const { products, fmt } = useStore();
  const [showIdle, setShowIdle] = useState(false);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const periodDays = Math.max(1, Math.round((new Date(to) - new Date(from)) / 864e5) + 1);

  const { rows, totalValue, idle } = useMemo(() => {
    const m = new Map();
    // a kit's medicines are consumed one by one (src/kits.ts): they count here; the kit's takings stay on the medicines' rows as 0
    for (const s of sales) for (const i of s.items.flatMap((x) => (x.kit ? (x.kit.components || []).map((c) => ({ id: c.id, name: c.name, qty: c.qty, price: 0, cost: c.cost })) : [x]))) {
      const p = byId.get(i.id);
      const key = i.id || i.name;
      const r = m.get(key) || { id: i.id, name: i.name, form: p?.form || '', qty: 0, revenue: 0, cost: p?.cost || i.cost || 0, stock: p?.stock ?? null };
      r.qty += i.qty * unitScaleAt(p, s.date); r.revenue += i.qty * i.price; // in today's unit, valued at today's cost
      if (p?.cost) r.cost = p.cost;
      m.set(key, r);
    }
    const list = [...m.values()].map((r) => ({ ...r, value: r.qty * r.cost, perDay: r.qty / periodDays }))
      .map((r) => ({ ...r, daysLeft: r.perDay > 0 && r.stock != null ? r.stock / r.perDay : null }))
      .sort((a, b) => b.value - a.value);
    const total = list.reduce((a, r) => a + r.value, 0) || 1;
    let cum = 0;
    // An item belongs to A/B by where it starts, so the single biggest item is always A even if it alone passes 80%.
    for (const r of list) { const before = (cum / total) * 100; cum += r.value; r.cumPct = (cum / total) * 100; r.cls = before < 80 ? 'A' : before < 95 ? 'B' : 'C'; }
    // medicines in stock that sold nothing this period
    const sold = new Set(list.map((r) => r.id));
    const idleRows = products.filter((p) => p.stock > 0 && !sold.has(p.id)).map((p) => ({ id: p.id, name: p.name, form: p.form || '', stock: p.stock, value: p.stock * (p.cost || 0) })).sort((a, b) => b.value - a.value);
    return { rows: list, totalValue: list.reduce((a, r) => a + r.value, 0), idle: idleRows };
  }, [sales, byId, products, periodDays]);

  const classCount = (c) => rows.filter((r) => r.cls === c).length;
  const classValue = (c) => rows.reduce((a, r) => (r.cls === c ? a + r.value : a), 0);
  const soonOut = rows.filter((r) => r.daysLeft != null && r.daysLeft < 14).sort((a, b) => a.daysLeft - b.daysLeft);
  const exportRows = rows.map((r) => ({ class: r.cls, medicine: r.name, form: r.form, usedInPeriod: r.qty, perDay: r.perDay.toFixed(2), costValue: Math.round(r.value), revenue: Math.round(r.revenue), shareOfValuePct: (r.value / (totalValue || 1) * 100).toFixed(1), inStock: r.stock ?? '', daysOfStockLeft: r.daysLeft == null ? '' : Math.round(r.daysLeft) }));

  return (
    <>
      <div className="stats">
        <Stat label="Consumption (at cost)" value={fmt(totalValue)} sub={`${rows.reduce((a, r) => a + r.qty, 0).toLocaleString()} units · ${periodDays} days`} icon={Boxes} />
        <Stat label="Class A" value={classCount('A')} sub={`${fmt(classValue('A'))} · the vital few`} tone="violet" icon={Crown} />
        <Stat label="Running out (<14 days)" value={soonOut.length} sub="at this rate" tone={soonOut.length ? 'amber' : ''} icon={TrendingDown} />
        <Stat label="Not sold (in stock)" value={idle.length} sub={`${fmt(idle.reduce((a, r) => a + r.value, 0))} tied up`} tone={idle.length ? 'red' : ''} icon={PackageX} />
      </div>

      {soonOut.length > 0 && (
        <div className="card table-wrap">
          <h3><TrendingDown size={17} /> Fast movers about to run out</h3>
          <table>
            <thead><tr><th>Medicine</th><th className="num">Used/day</th><th className="num">In stock</th><th className="num">Days left</th></tr></thead>
            <tbody>{soonOut.slice(0, 20).map((r) => (
              <tr key={r.id}><td><strong>{r.name}</strong>{r.cls === 'A' && <span className="abc a">A</span>}</td><td className="num">{r.perDay.toFixed(1)}</td><td className="num">{r.stock}</td>
                <td className="num"><strong className={r.daysLeft < 7 ? 'text-danger' : 'text-warn'}>{Math.round(r.daysLeft)}</strong></td></tr>
            ))}</tbody>
          </table>
          <p className="muted small">Based on how fast each item sold in this period. Reorder the class A items first.</p>
        </div>
      )}

      <div className="card table-wrap">
        <div className="row between pad gap wrap">
          <h3>Consumption by medicine (A/B/C by value)</h3>
          <button className="btn sm ghost" onClick={() => downloadFile(`consumption-abc-${from}-to-${to}.csv`, toCSV(exportRows), 'text/csv')}>Export CSV</button>
        </div>
        <DataTable id="report-consumption" wrapClass="dt-inner" rows={rows} rowKey={(r) => r.id || r.name} sort={['value', -1]} csv={false} empty="Nothing was sold in this period" columns={[
          { id: 'cls', label: 'Class', key: 'cls', render: (r) => <span className={'abc ' + r.cls.toLowerCase()}>{r.cls}</span> },
          { id: 'name', label: 'Medicine', key: 'name', render: (r) => <><strong>{r.name}</strong>{r.form ? <><br /><small className="muted">{r.form}</small></> : null}</> },
          { id: 'qty', label: 'Used', num: true, sortBy: (r) => r.qty, render: (r) => formatQty(r.qty) },
          { id: 'perDay', label: 'Per day', num: true, sortBy: (r) => r.perDay, render: (r) => r.perDay.toFixed(1) },
          { id: 'value', label: 'Value (cost)', num: true, sortBy: (r) => r.value, render: (r) => fmt(r.value) },
          { id: 'share', label: 'Share', num: true, sortBy: (r) => r.value, className: 'muted', render: (r) => (r.value / (totalValue || 1) * 100).toFixed(1) + '%' },
          { id: 'stock', label: 'In stock', num: true, sortBy: (r) => r.stock, render: (r) => r.stock ?? '—' },
          { id: 'daysLeft', label: 'Days left', num: true, sortBy: (r) => r.daysLeft, render: (r) => (r.daysLeft == null ? '—' : <span className={r.daysLeft < 14 ? 'text-warn' : ''}>{Math.round(r.daysLeft)}</span>) },
        ]} />
        <p className="muted small">Class <b>A</b> is the top 80% of consumption value — few items, most of the money, so watch them closely. <b>B</b> is the next 15%, <b>C</b> the last 5%. Value is units used × cost.</p>
      </div>

      {idle.length > 0 && (
        <div className="card table-wrap">
          <div className="row between pad gap"><h3><PackageX size={17} /> In stock but not sold this period ({idle.length})</h3>
            <button className="btn sm ghost" onClick={() => setShowIdle((v) => !v)}>{showIdle ? 'Hide' : 'Show'}</button></div>
          {showIdle && (
            <DataTable id="report-idle" wrapClass="dt-inner" rows={idle} sort={['value', -1]} csv="not-sold" columns={[
              { id: 'name', label: 'Medicine', key: 'name', render: (r) => <>{r.name}{r.form ? <> · <small className="muted">{r.form}</small></> : null}</> },
              { id: 'stock', label: 'In stock', num: true, key: 'stock' },
              { id: 'value', label: 'Tied up (cost)', num: true, sortBy: (r) => r.value, render: (r) => fmt(r.value) },
            ]} />
          )}
        </div>
      )}
    </>
  );
}

/** Stock review (27 Nov 2026): stock changed by hand in the period, with shrinkage by reason and person, and every line */
function LossReport({ db, from, to, branch, fmt }) {
  const costOf = useMemo(() => costLookup(db.products, db.batches), [db.products, db.batches]);
  const toEnd = localDate(new Date(Date.parse(to) + 864e5));
  const range = { from: new Date(from + 'T00:00:00').toISOString(), to: new Date(toEnd + 'T00:00:00').toISOString() };
  const br = branch === 'all' ? null : branch;
  const sh = useMemo(() => shrinkage(db.movements, { ...range, costOf, branchId: br }), [db.movements, range.from, range.to, costOf, br]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => new Map(db.products.map((p) => [p.id, p.name])), [db.products]);
  const rows = useMemo(() => db.movements.filter((m) => CORRECTION_TYPES.has(m.type) && m.date >= range.from && m.date < range.to && (!br || (m.branchId || MAIN_BRANCH) === br))
    .map((m) => ({ ...m, medicine: names.get(m.productId) || m.productId, value: Number(m.qty) * costOf(m), why: m.type === 'Expired write-off' ? 'Expired' : m.type === 'Stock count' ? 'Count correction' : m.reason ? reasonLabel(m.reason) : 'No reason given' })), [db.movements, range.from, range.to, br, names, costOf]);  
  const list = (o) => Object.entries(o).sort((a, b) => a[1] - b[1]);
  return (
    <>
      <div className="stats">
        <Stat label="Taken off by hand" value={fmt(sh.lost)} sub="counts, adjustments, edits, write-offs" tone="red" />
        <Stat label="Found" value={fmt(sh.found)} sub="counted more than the system had" />
        <Stat label="Cost of sales" value={fmt(sh.sold)} sub="stock sold, at cost" />
        <Stat label="Shrinkage" value={sh.pct == null ? '—' : sh.pct + '%'} sub={`net loss ÷ cost of sales · aim for ${SHRINK_TARGET}% or less`} tone={sh.pct != null && sh.pct > SHRINK_TARGET ? 'red' : undefined} />
      </div>
      <div className="grid-2">
        <div className="card"><h3>By reason</h3><table><tbody>{list(sh.byReason).map(([k, v]) => <tr key={k}><td>{reasonLabel(k === 'none' ? '' : k)}</td><td className="num">{fmt(v)}</td></tr>)}{!Object.keys(sh.byReason).length && <tr><td className="muted">No stock changed by hand in this period.</td></tr>}</tbody></table></div>
        <div className="card"><h3>By person</h3><table><tbody>{list(sh.byPerson).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{fmt(v)}</td></tr>)}</tbody></table></div>
      </div>
      <DataTable id="report-losses" rows={rows} sort={['value', 1]} csv="stock-losses" empty="No stock changed by hand in this period" columns={[
        { id: 'date', label: 'Date', sortBy: (m) => m.date, csv: (m) => m.date, render: (m) => showDate(m.date) },
        { id: 'type', label: 'Type', key: 'type' },
        { id: 'medicine', label: 'Medicine', key: 'medicine' },
        { id: 'qty', label: 'Qty', num: true, sortBy: (m) => Number(m.qty), render: (m) => formatQty(m.qty) },
        { id: 'value', label: 'Value', num: true, sortBy: (m) => m.value, csv: (m) => Math.round(m.value), render: (m) => <span className={m.value < 0 ? 'text-danger' : ''}>{fmt(m.value)}</span> },
        { id: 'why', label: 'Why', sortBy: (m) => m.why, csv: (m) => [m.why, m.note].filter(Boolean).join(': '), render: (m) => <>{m.why}{m.note && m.note !== m.why ? <><br /><small className="muted">{m.note}</small></> : null}</> },
        { id: 'user', label: 'By', key: 'user' },
        { id: 'approvedBy', label: 'Approved by', sortBy: (m) => m.approvedBy || '', render: (m) => m.approvedBy || '' },
      ]} />
    </>
  );
}
