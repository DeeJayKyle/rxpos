import { count as countOf } from '../plural.ts';
import { soldBy } from '../deskon.ts';
import { DateRange } from '../forms.tsx';
import { totalByMethod } from '../tenders.ts';
import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import SalesLines from './SalesLines.tsx';
import { ChecksReport, CompareReport, SuppliersReport, PricesReport } from '../components/MoreReports.tsx';
import { AlertTriangle, Boxes, Crown, TrendingDown, PackageX, Banknote, Receipt, Percent, Undo2 } from 'lucide-react';
import { PageTip, ExportMenu, HeadDownload } from '../ui.tsx';
import { formatQty } from '../money.ts';
import { DataTable } from '../datatable.tsx';
import { useBrief } from '../brieflist.tsx';
import { staffPerformance } from '../staffperf.ts';
import { useStore, today, dayOf, localDate, downloadFile, toCSV, daysUntil, stockValue, batchValue, MAIN_BRANCH, customerBalance, supplierBalance } from '../store.tsx';
import { ledger, accountBalances, loanBalance } from '../finance.ts';
import { insurerBalance } from '../insurance.ts';
import { windowSums } from '../balances.ts';
import { balanceSheet, cashFlow } from '../statements.ts';
import { Stat, Tabs, BarChart, PdfButton } from '../ui.tsx';
import { useOlderHistory, olderNote } from '../history.ts';
import { reportSummary } from '../reportSummary.ts';
import { dailyTotals } from '../dailytotals.ts';
import { showDate } from '../showdate.ts';
import { unitScaleAt } from '../packs.ts';
import { sumBreakdowns, breakdownLabel } from '../tax.ts';
import { shrinkage, costLookup, reasonLabel, CORRECTION_TYPES, SHRINK_TARGET } from '../stockcontrol.ts';

const sumBy = (arr: any, key: any, val: any) => {
  const m: Record<string, any> = {};
  arr.forEach((x: any) => { const k = key(x); m[k] = (m[k] || 0) + val(x); });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
};

/** Share of each part as a ring (same order and colours as the share bars in the table beside it) */
function Donut({ parts, fmt }: any) {
  const all = parts.reduce((a: any, [, v]: any) => a + v, 0);
  if (!all) return null;
  const R = 15.9155; // circumference 100, so each share is its own dash length
  let at = 0;
  return (
    <div className="donut" role="img" aria-label={parts.map(([k, v]: any) => `${k} ${Math.round((v / all) * 100)}%`).join(', ')}>
      <svg viewBox="0 0 42 42">
        <circle className="donut-track" cx="21" cy="21" r={R} />
        {parts.map(([k, v]: any, i: any) => {
          const len = (v / all) * 100, off = 25 - at; at += len;
          return <circle key={k} className={'donut-seg c' + (i % 5)} cx="21" cy="21" r={R} strokeDasharray={`${Math.max(len - (parts.length > 1 ? 0.6 : 0), 0)} ${100 - len + (parts.length > 1 ? 0.6 : 0)}`} strokeDashoffset={off} />;
        })}
      </svg>
      <div className="donut-total"><small>Total</small><strong className="num">{fmt(all)}</strong></div>
    </div>
  );
}

const REPORT_GROUPS: any[] = [['sales', 'Sales', ['sales', 'lines', 'products', 'staff', 'checks', 'compare', 'consumption']], ['money', 'Money', ['purchases', 'suppliers', 'prices', 'expenses', 'profit', 'income', 'balance', 'cashflow']], ['stock', 'Stock', ['stock', 'losses']]];
const VIEW_NAMES: Record<string, any> = { sales: 'Sales Report', lines: 'Sales lines', products: 'Sales by Product', staff: 'By staff', consumption: 'Consumption (ABC)', purchases: 'Purchase Report', expenses: 'Expenses Report', profit: 'Profit & margins', stock: 'Stock Valuation', income: 'Income Statement', balance: 'Balance sheet', cashflow: 'Cash flow', losses: 'Stock losses', checks: 'Refunds & discounts', compare: 'Compare branches', suppliers: 'Suppliers', prices: 'Price changes' };

export default function Reports() {
  const { db: localDb, syncCfg, products, fmt, batchesOf, can, branchId } = useStore();
  const location = useLocation();
  const full = can('reports'); // otherwise 'reports.lines' only (e.g. cashiers): just the Sales lines tab, no profit
  const [tab, setTab] = useState(full ? location.state?.tab || 'sales' : 'lines');
  const pageRef = useRef<any>(null);
  const TAB_NAMES: Record<string, any> = { profit: 'Profit & Margins', sales: 'Sales Report', lines: 'Sales lines', products: 'Sales by Product', consumption: 'Consumption (ABC)', purchases: 'Purchase Report', expenses: 'Expenses Report', stock: 'Stock Valuation', income: 'Income Statement', balance: 'Balance sheet', cashflow: 'Cash flow', losses: 'Stock losses', checks: 'Refunds & discounts', compare: 'Compare branches', suppliers: 'Suppliers', prices: 'Price changes' };
  const [from, setFrom] = useState(location.state?.from || today().slice(0, 8) + '01');
  const [to, setTo] = useState(location.state?.to || today());
  // stage 4 of the faster sync: dates before this device's window come from the cloud (src/history.ts)
  const older = useOlderHistory(localDb, syncCfg, from, ['sales', 'purchases', 'expenses', 'movements']);
  const db = older.db;
  const [branch, setBranch] = useState(branchId);
  useEffect(() => { setBranch(branchId); }, [branchId]); // another branch chosen at the top of the screen
  const inBranch = useCallback((x: any) => branch === 'all' || (x.branchId || MAIN_BRANCH) === branch, [branch]);
  const inRange = (x: any) => dayOf(x.date) >= from && dayOf(x.date) <= to && inBranch(x);

  // 1.47 fast reports: the figures are worked out once for these dates, branch and records, not on every screen update
  const { sales, refunds, receipts, rets, payParts, purchases, expenses, revenue, tax, vatRows, cogs, expTotal, writeOffs, days, productRows } = useMemo(() => {
    const sales = db.sales.filter((s: any) => s.status !== 'refunded' && inRange(s));
    const refunds = db.sales.filter((s: any) => s.status === 'refunded' && inRange(s));
    // Nov 2026: returns of part of a sale (src/returns.ts) are in `sales` with negative figures, so every sum is net of them
    const receipts = sales.filter((s: any) => !s.returnOf).length;
    const rets = sales.filter((s: any) => s.returnOf);
    const payParts = sales.flatMap((s: any) => totalByMethod(s).map(([m, v]) => ({ m, v }))); // a split sale under each method
    const purchases = db.purchases.filter(inRange);
    const expenses = db.expenses.filter(inRange);
    const revenue = sales.reduce((a: any, s: any) => a + s.total - (s.tax || 0), 0);
    const tax = sales.reduce((a: any, s: any) => a + (s.tax || 0), 0);
    // VAT by category (src/tax.ts): the taxable value and VAT of each category, for the VAT return (and EFRIS later)
    const vatRows = sumBreakdowns(sales.map((s: any) => [s]));
    const cogs = sales.reduce((a: any, s: any) => a + s.items.reduce((b: any, i: any) => b + (i.cost || 0) * i.qty, 0), 0);
    const expTotal = expenses.reduce((a: any, e: any) => a + e.amount, 0);
    const productsById = new Map<any, any>(products.map((p: any) => [p.id, p]));
    const writeOffs = db.movements.filter((m: any) => inRange(m) && m.type === 'Expired write-off')
      .reduce((a: any, m: any) => { const p = productsById.get(m.productId); return a + -m.qty * unitScaleAt(p, m.date) * (p?.cost || 0); }, 0);

    const days = dailyTotals(sales, from, to);

    const byProduct: Record<string, any> = {};
    // quantities from before a medicine's unit of issue changed are counted in its unit of today (src/packs.ts)
    const unitNow = (i: any, s: any) => i.qty * (i.kit ? 1 : unitScaleAt(productsById.get(i.id), s.date));
    sales.forEach((s: any) => s.items.forEach((i: any) => {
      byProduct[i.name] ??= { product: i.name, qty: 0, revenue: 0, cost: 0 };
      byProduct[i.name].qty += unitNow(i, s); byProduct[i.name].revenue += i.qty * i.price; byProduct[i.name].cost += i.qty * (i.cost || 0);
    }));
    const productRows = Object.values(byProduct).sort((a, b) => b.revenue - a.revenue).map((r) => ({ ...r, profit: r.revenue - r.cost }));
    return { sales, refunds, receipts, rets, payParts, purchases, expenses, revenue, tax, vatRows, cogs, expTotal, writeOffs, days, productRows };
  }, [db, products, from, to, branch]); // eslint-disable-line react-hooks/exhaustive-deps
  const vatTable = (
    <div style={{ overflowX: 'auto' }}><table className="vat-table" data-testid="vat-breakdown">
      <thead><tr><th>VAT category</th><th className="num">Sales before VAT</th><th className="num">VAT</th></tr></thead>
      <tbody>
        {vatRows.map((r) => <tr key={r.category ?? 'older'}><td>{breakdownLabel(r)}</td><td className="num">{fmt(r.net)}</td><td className="num">{fmt(r.tax)}</td></tr>)}
        {!vatRows.length && <tr><td colSpan={3} className="empty">No sales in this period</td></tr>}
      </tbody>
    </table></div>
  );

  const Range = (
    <div className="row gap">
      {db.branches.length > 1 && can('branches.view') && (
        <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch">
          <option value="all">All branches</option>
          {db.branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      )}
      <DateRange from={from} to={to} allowAll={false} onChange={(r: any) => { setFrom(r.from); setTo(r.to); }} />
    </div>
  );

  // what the figures cover, said in words on the page and on the PDF (the report itself is unchanged)
  const multi = db.branches.length > 1;
  const branchWords = !multi ? '' : branch === 'all' ? 'All branches' : db.branches.find((b: any) => b.id === branch)?.name || 'Main branch';
  const scopeWords = [branchWords, ['stock', 'balance'].includes(tab) ? `As at ${showDate(new Date())} (this device's branch stock)` : `${showDate(from)} to ${showDate(to)}`].filter(Boolean).join(' · ');
  // expenses are kept for the whole pharmacy (no branch): a branch's report counts them under the main branch only
  const expenseNote = multi && branch !== 'all' && ['expenses', 'income'].includes(tab)
    ? (branch === MAIN_BRANCH ? 'Expenses are recorded for the whole pharmacy, not per branch; all of them are counted under the main branch.' : 'Expenses are recorded for the whole pharmacy, not per branch, so none are counted for this branch. Choose All branches or the main branch to see them.')
    : '';
  const DEFS: Record<string, any> = { checks: 'Refunds and returns, discounts and items taken off a saved sale, under the person who did it.', compare: 'Sales less tax; expenses with no branch count under the main branch; losses are counts, adjustments and write-offs at cost.', suppliers: 'Days run from marking an order as sent to receiving it; short is what was ordered and did not come; prices compare the first and last delivery of each medicine in these dates.', prices: 'Every selling price and cost changed since version 1.57; earlier changes are in the Audit Log.', sales: 'Sales include tax and exclude refunded receipts.', lines: 'Every medicine sold; refunded receipts left out.', products: 'Revenue is quantity × price per line, before receipt discounts.', profit: 'Gross profit = sales less tax, less the cost recorded on each line.', purchases: 'Deliveries received in the period, at invoice cost.', expenses: 'Expenses recorded in Finance in the period.', income: 'Sales less tax, cost of goods, expenses and expired write-offs.', balance: 'What the pharmacy owns and owes today, for the whole pharmacy; stock is this device\'s branch, at cost.', cashflow: 'Money that came in and went out of the cash drawer and banks, for the whole pharmacy; moves between your own accounts are left out.', consumption: 'Medicines ranked by sales value (A = top 80%).', stock: 'Each batch at its cost; expired batches shown apart.', losses: 'Counts, adjustments, inventory edits and expired write-offs, at cost; shrinkage is the net loss as a share of the cost of sales.' };


  const brief = useBrief(tab === 'products', productRows, 'Product', 'Revenue', (r) => r.product, (r) => fmt(r.revenue));

  return (
    <div className="page" ref={pageRef}>
      {olderNote(older) && <p className="muted small" role="status">{olderNote(older)}</p>}
      <div className="page-head"><h1>Reports</h1><div className="row gap wrap">{!['stock', 'balance'].includes(tab) && Range}{tab !== 'lines' && <ExportMenu><PdfButton target={pageRef} title={TAB_NAMES[tab]} subtitle={scopeWords} /></ExportMenu>}</div></div>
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
        const shown = views.filter((v: any) => v !== 'compare' || db.branches.length > 1);
        return views.length > 1 || !full ? <Tabs value={tab} onChange={setTab} tabs={shown.map((v: any) => [v, VIEW_NAMES[v]])} /> : null;
      })()}
      </div>

      {/* F9: one plain line from the report's own figures */}
      {(() => {
        const span = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
        const pf = localDate(new Date(Date.parse(from) - span * 864e5)), pt = localDate(new Date(Date.parse(from) - 864e5));
        const prevSales = db.sales.filter((x: any) => x.status !== 'refunded' && inBranch(x) && dayOf(x.date) >= pf && dayOf(x.date) <= pt);
        const top = (pairs: any) => pairs[0]?.[0];
        const salesTotal = revenue + tax, gp = revenue - cogs;
        const prevGp = prevSales.reduce((a: any, x: any) => a + x.total - x.tax - x.items.reduce((b: any, i: any) => b + (i.cost || 0) * i.qty, 0), 0);
        const inStock = tab === 'stock' ? products.filter((p: any) => p.stock > 0) : [];
        const sv = tab === 'stock' ? stockValue(inStock, batchesOf) : { value: 0, expired: 0 };
        const line = reportSummary(tab, {
          sales: salesTotal, prevSales: prevSales.reduce((a: any, x: any) => a + x.total, 0), receipts, topProduct: productRows[0]?.product,
          topProductShare: productRows[0] && revenue ? Math.round((productRows[0].revenue / revenue) * 100) : null,
          lines: sales.reduce((a: any, x: any) => a + x.items.length, 0),
          purchases: purchases.reduce((a: any, x: any) => a + (x.total || 0), 0), topSupplier: top(sumBy(purchases, (x: any) => x.supplierName, (x: any) => x.total)),
          expenses: expTotal, topCategory: top(sumBy(expenses, (e: any) => db.expenseCategories.find((c: any) => c.id === e.categoryId)?.name || 'Other', (e: any) => e.amount)),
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
            <Stat label="Sales" value={fmt(revenue + tax)} sub={countOf(receipts, 'receipt')} tone="teal" icon={Banknote} />
            <Stat label="Average sale" value={fmt(receipts ? (revenue + tax) / receipts : 0)} tone="blue" icon={Receipt} />
            <Stat label="Discounts given" value={fmt(sales.reduce((a: any, s: any) => a + (s.discount || 0), 0))} tone="violet" icon={Percent} />
            <Stat label="Refunds" value={fmt(refunds.reduce((a: any, s: any) => a + s.total, 0) - rets.reduce((a: any, s: any) => a + s.total, 0))} sub={countOf(refunds.length + rets.length, 'receipt')} tone="red" icon={Undo2} />
          </div>
          <div className="card"><h3>Daily sales</h3><BarChart key={from + to + branch} fmt={fmt} data={days} series={[{ name: 'Sales' }]} /></div>
          <div className="grid2">
            <div className="card"><h3>By payment method</h3>
              <Donut parts={sumBy(payParts, (x: any) => x.m, (x: any) => x.v)} fmt={fmt} />
              <table className="share-table"><tbody>
              {(() => { const all = sales.reduce((a: any, s: any) => a + s.total, 0); return sumBy(payParts, (x: any) => x.m, (x: any) => x.v).map(([k, v], i) => (
                <tr key={k}><td>{k}</td>
                  <td className="share"><span className="share-bar" aria-hidden="true"><i className={'c' + (i % 5)} style={{ width: `${all ? (v / all) * 100 : 0}%` }} /></span><span className="share-pct">{all ? Math.round((v / all) * 100) : 0}%</span></td>
                  <td className="num">{fmt(v)}</td></tr>
              )); })()}
            </tbody></table></div>
            <div className="card"><h3>By staff</h3>{(() => {
              // 27 Nov 2026 (from the SmarterPOS review): sales, number of sales and, when set in Settings, commission per person
              const pct = Number(db.settings.commissionPct) || 0;
              const count = new Map<any, any>(); for (const x of sales) count.set(soldBy(x), (count.get(soldBy(x)) || 0) + 1);
              const rows = sumBy(sales, (x: any) => soldBy(x), (x: any) => x.total);
              return (<><table className="by-staff"><thead><tr><th>Staff</th><th className="num">Sales</th><th className="num">Amount</th>{pct > 0 && <th className="num">Commission {pct}%</th>}</tr></thead><tbody>
                {rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{count.get(k) || 0}</td><td className="num">{fmt(v)}</td>{pct > 0 && <td className="num">{fmt(Math.round(v * pct) / 100)}</td>}</tr>)}
              </tbody></table>
              <HeadDownload><button data-act="file" type="button" className="btn sm ghost mt-2" onClick={() => downloadFile('sales-by-staff.csv', toCSV(rows.map(([k, v]) => ({ staff: k, sales: count.get(k) || 0, amount: v, ...(pct > 0 ? { commission: Math.round(v * pct) / 100 } : {}) }))), 'text/csv')}>Export CSV</button></HeadDownload></>);
            })()}
            <h3 className="mt-4">Retail vs wholesale</h3><table><tbody>
              {sumBy(sales, (s: any) => s.type || 'retail', (s: any) => s.total).map(([k, v]) => <tr key={k}><td className="cap">{k}</td><td className="num">{fmt(v)}</td></tr>)}
            </tbody></table></div>
          </div>
          <div className="card"><h3>VAT by category</h3>{vatTable}</div>
        </>
      )}

      {tab === 'products' && (
        <div className="card table-wrap">
          <div className="row between pad"><h3>Sales by product</h3><HeadDownload><button data-act="file" className="btn sm ghost" onClick={() => downloadFile('sales-by-product.csv', toCSV(productRows), 'text/csv')}>Export CSV</button></HeadDownload></div>
          {brief.bar}
          <table className={brief.full ? undefined : 'brief-off'}>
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
      {tab === 'staff' && <StaffReport sales={[...sales, ...refunds]} fmt={fmt} from={from} to={to} />}

      {tab === 'checks' && <ChecksReport db={db} fmt={fmt} from={from} to={to} here={inBranch} />}
      {tab === 'compare' && <CompareReport db={db} fmt={fmt} from={from} to={to} />}
      {tab === 'suppliers' && <SuppliersReport purchases={purchases} orders={db.purchaseOrders} fmt={fmt} from={from} to={to} />}
      {tab === 'prices' && <PricesReport fmt={fmt} from={from} to={to} here={inBranch} />}

      {tab === 'purchases' && (
        <>
          <div className="stats">
            <Stat label="Purchases" value={fmt(purchases.reduce((a: any, p: any) => a + p.total, 0))} sub={countOf(purchases.length, 'delivery', 'deliveries')} />
            <Stat label="Paid" value={fmt(purchases.reduce((a: any, p: any) => a + (p.paid ?? p.total), 0))} />
            <Stat label="On credit" value={fmt(purchases.reduce((a: any, p: any) => a + p.total - (p.paid ?? p.total), 0))} />
          </div>
          <div className="card"><h3>By supplier</h3><table><tbody>
            {sumBy(purchases, (p: any) => p.supplierName, (p: any) => p.total).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{fmt(v)}</td></tr>)}
            {!purchases.length && <tr><td className="empty">No purchases in this period</td></tr>}
          </tbody></table></div>
        </>
      )}

      {tab === 'expenses' && (
        <div className="card">
          <h3>Expenses by category – total {fmt(expTotal)}</h3>
          <table><tbody>
            {sumBy(expenses, (e: any) => db.expenseCategories.find((c: any) => c.id === e.categoryId)?.name || 'Other', (e: any) => e.amount).map(([k, v]) => (
              <tr key={k}><td>{k}</td><td className="num">{fmt(v)}</td><td className="num muted">{Math.round((v / expTotal) * 100)}%</td></tr>
            ))}
            {!expenses.length && <tr><td className="empty">No expenses in this period</td></tr>}
          </tbody></table>
        </div>
      )}

      {tab === 'stock' && (() => {
        // the same rule as Inventory and the dashboard (store.jsx → batchValue): physical stock × the medicine's current cost,
        // and only the batches that have expired count as expired.
        const inStock = products.filter((p: any) => p.stock > 0);
        const sv = stockValue(inStock, batchesOf);
        const sellable = (p: any) => batchesOf(p.id).reduce((a: any, b: any) => a + (b.qty > 0 && !(b.expiry && daysUntil(b.expiry) < 0) ? b.qty : 0), 0);
        const retail = inStock.reduce((a: any, p: any) => a + sellable(p) * (p.price || 0), 0);
        return (
          <>
            <div className="stats">
              <Stat label="Stock at cost" value={fmt(sv.value)} sub={`${countOf(inStock.length, 'item')} · each batch at its cost · expired not included`} />
              <Stat label="Stock at retail" value={fmt(retail)} sub="unexpired stock at today's prices" />
              <Stat label="Potential profit" value={fmt(retail - sv.value)} sub="retail less cost, unexpired stock" />
              <Stat label="Expired stock (cost)" value={fmt(sv.expired)} sub="expired batches still in stock" tone="red" />
            </div>
            <div className="card"><h3>By formulation <small className="muted">(at cost, expired not included)</small></h3><table><tbody>
              {sumBy(inStock, (p: any) => p.form || '—', (p: any) => batchValue(p, batchesOf).value).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{fmt(v)}</td></tr>)}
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
          <h3>Income statement · {showDate(from)} to {showDate(to)}</h3>
          <table><tbody>
            <tr><td>Sales (excluding tax)</td><td className="num">{fmt(revenue)}</td></tr>
            <tr><td>Less: cost of goods sold</td><td className="num">({fmt(cogs)})</td></tr>
            <tr className="sub"><td>Gross profit</td><td className="num">{fmt(revenue - cogs)}</td></tr>
            {sumBy(expenses, (e: any) => db.expenseCategories.find((c: any) => c.id === e.categoryId)?.name || 'Other', (e: any) => e.amount).map(([k, v]) => (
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
    const named = (list: any, amount: any) => list.map((x: any) => ({ name: x.name || x.lender || 'Unnamed', amount: amount(x) }));
    return balanceSheet({
      banks: db.banks, balances: accountBalances(db), stock: stockValue(products.filter((p: any) => p.stock > 0), batchesOf),
      debtors: named(db.customers, (c: any) => customerBalance(db, c.id)), insurers: named(db.insurers || [], (i: any) => insurerBalance(db.sales, db.payments, i.id, sums)),
      creditors: named(db.suppliers, (x: any) => supplierBalance(db, x.id)), loans: named(db.loans, (l: any) => loanBalance(db, l).balance),
    });
  }, [db, products, batchesOf]);
  const group = (g: any) => [
    <tr key={g.key} className="sub"><td>{g.label}</td><td className="num">{fmt(g.total)}</td></tr>,
    ...g.rows.slice(0, 12).map((r: any, i: any) => <tr key={g.key + i}><td className="indent">{r.name}</td><td className="num muted">{fmt(r.amount)}</td></tr>),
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
function CashFlow({ from, to }: any) {
  const { db, fmt } = useStore();
  const cf = useMemo(() => {
    const now = Object.values(accountBalances(db)).reduce((a, v) => a + (Number(v) || 0), 0);
    return cashFlow(ledger(db), { from, to, closingNow: now });
  }, [db, from, to]);
  const lines = (rows: any) => rows.map((r: any) => <tr key={r.label}><td className="indent">{r.label}</td><td className="num">{r.amount < 0 ? `(${fmt(-r.amount)})` : fmt(r.amount)}</td></tr>);
  const money = (v: any) => (v < 0 ? `(${fmt(-v)})` : fmt(v));
  return (
    <div className="card statement">
      <h3>Cash flow statement · {showDate(from)} to {showDate(to)}</h3>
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
function ProfitReport({ sales }: any) {
  const { db, products, fmt } = useStore();
  const [by, setBy] = useState('product');
  const target = Number(db.settings.minMargin ?? 20);
  const byId = useMemo(() => new Map<any, any>(products.map((p: any) => [p.id, p])), [products]);
  const rows = useMemo(() => {
    const m = new Map<any, any>();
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
  const check = useMemo(() => products.filter((p: any) => p.stock > 0 && p.price > 0 && p.cost > 0)
    .map((p: any) => ({ p, margin: ((p.price - p.cost) / p.price) * 100 })).filter((r: any) => r.margin < target).sort((a: any, b: any) => a.margin - b.margin), [products, target]);
  const low = (m: any) => (m < 0 ? 'text-danger' : m < target ? 'text-warn' : '');
  return (
    <>
      <div className="stats">
        <Stat label="Gross profit" value={fmt(tot.revenue - tot.cost)} sub={`on ${fmt(tot.revenue)} sales`} />
        <Stat label="Gross margin" value={(tot.revenue ? Math.round(((tot.revenue - tot.cost) / tot.revenue) * 100) : 0) + '%'} sub={`target ${target}% (Settings)`} />
        <Stat label="Priced below cost" value={check.filter((r: any) => r.margin < 0).length} sub="in stock now" tone={check.some((r: any) => r.margin < 0) ? 'red' : ''} />
        <Stat label={`Below ${target}% margin`} value={check.filter((r: any) => r.margin >= 0).length} sub="in stock now" tone="amber" />
      </div>
      {check.length > 0 && (
        <div className="card table-wrap">
          <h3><AlertTriangle size={17} /> Price check: {check.length} medicine{check.length === 1 ? '' : 's'} below the {target}% margin</h3>
          <DataTable id="report-price-check" wrapClass="dt-inner" rows={check} rowKey={(r: any) => r.p.id} sort={['margin', 1]} csv="price-check" columns={[
            { id: 'name', label: 'Medicine', sortBy: (r: any) => r.p.name, render: (r: any) => <strong>{r.p.name}</strong> },
            { id: 'cost', label: 'Cost', num: true, sortBy: (r: any) => r.p.cost, render: (r: any) => fmt(r.p.cost) },
            { id: 'price', label: 'Retail', num: true, sortBy: (r: any) => r.p.price, render: (r: any) => fmt(r.p.price) },
            { id: 'margin', label: 'Margin', num: true, sortBy: (r: any) => r.margin, tdClass: (r: any) => low(r.margin), render: (r: any) => <strong>{r.margin < 0 ? 'below cost' : Math.round(r.margin) + '%'}</strong> },
            { id: 'target', label: `Price for ${target}%`, num: true, sortBy: (r: any) => Math.ceil(r.p.cost / (1 - target / 100)), render: (r: any) => fmt(Math.ceil(r.p.cost / (1 - target / 100))) },
            { id: 'stock', label: 'In stock', num: true, sortBy: (r: any) => r.p.stock, render: (r: any) => r.p.stock },
          ]} />
          <p className="muted small">Change prices in Quick Edit. The margin here is profit as a share of the selling price.</p>
        </div>
      )}
      <div className="card table-wrap">
        <div className="row between gap"><h3>Profit by {by === 'product' ? 'medicine' : 'category'}</h3>
          <div className="row gap"><Tabs tabs={[['product', 'Medicine'], ['category', 'Category']]} value={by} onChange={setBy} />
            <HeadDownload><button data-act="file" className="btn sm ghost" onClick={() => downloadFile(`profit-by-${by}.csv`, toCSV(rows.map((r) => ({ [by]: r.name, qty: r.qty, revenue: Math.round(r.revenue), cost: Math.round(r.cost), profit: Math.round(r.profit), marginPct: r.margin.toFixed(1) }))), 'text/csv')}>Export CSV</button></HeadDownload></div></div>
        <DataTable id={'report-profit-' + by} wrapClass="dt-inner" rows={rows} rowKey={(r: any) => r.key} sort={['profit', -1]} csv={false}
          empty="No sales in this period. Choose other dates, or sell at the POS and they show here." columns={[
            { id: 'name', label: by === 'product' ? 'Medicine' : 'Category', key: 'name' },
            { id: 'qty', label: 'Qty', num: true, sortBy: (r: any) => r.qty, render: (r: any) => formatQty(r.qty) },
            { id: 'revenue', label: 'Sales', num: true, sortBy: (r: any) => r.revenue, render: (r: any) => fmt(r.revenue) },
            { id: 'cost', label: 'Cost', num: true, sortBy: (r: any) => r.cost, render: (r: any) => fmt(r.cost) },
            { id: 'profit', label: 'Profit', num: true, sortBy: (r: any) => r.profit, tdClass: (r: any) => (r.profit < 0 ? 'text-danger' : ''), render: (r: any) => fmt(r.profit) },
            { id: 'margin', label: 'Margin', num: true, sortBy: (r: any) => r.margin, tdClass: (r: any) => low(r.margin), render: (r: any) => Math.round(r.margin) + '%' },
          ]} />
      </div>
    </>
  );
}

/** Consumption & ABC analysis: how much of each medicine was used in the period, ranked A/B/C by value, so the few
 *  items that tie up most of the money (class A) get the closest watch. Also flags fast movers about to run out and
 *  stock that didn't move at all. */
function ConsumptionReport({ sales, from, to }: any) {
  const { products, fmt } = useStore();
  const [showIdle, setShowIdle] = useState(false);
  const byId = useMemo(() => new Map<any, any>(products.map((p: any) => [p.id, p])), [products]);
  // @ts-expect-error: a Date minus a Date is the milliseconds between them (plain JS)
  const periodDays = Math.max(1, Math.round((new Date(to) - new Date(from)) / 864e5) + 1);

  const { rows, totalValue, idle } = useMemo(() => {
    const m = new Map<any, any>();
    // a kit's medicines are consumed one by one (src/kits.ts): they count here; the kit's takings stay on the medicines' rows as 0
    for (const s of sales) for (const i of s.items.flatMap((x: any) => (x.kit ? (x.kit.components || []).map((c: any) => ({ id: c.id, name: c.name, qty: c.qty, price: 0, cost: c.cost })) : [x]))) {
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
    const sold = new Set<any>(list.map((r) => r.id));
    const idleRows = products.filter((p: any) => p.stock > 0 && !sold.has(p.id)).map((p: any) => ({ id: p.id, name: p.name, form: p.form || '', stock: p.stock, value: p.stock * (p.cost || 0) })).sort((a: any, b: any) => b.value - a.value);
    return { rows: list, totalValue: list.reduce((a, r) => a + r.value, 0), idle: idleRows };
  }, [sales, byId, products, periodDays]);

  const classCount = (c: any) => rows.filter((r) => r.cls === c).length;
  const classValue = (c: any) => rows.reduce((a, r) => (r.cls === c ? a + r.value : a), 0);
  const soonOut = rows.filter((r) => r.daysLeft != null && r.daysLeft < 14).sort((a, b) => a.daysLeft - b.daysLeft);
  const exportRows = rows.map((r) => ({ class: r.cls, medicine: r.name, form: r.form, usedInPeriod: r.qty, perDay: r.perDay.toFixed(2), costValue: Math.round(r.value), revenue: Math.round(r.revenue), shareOfValuePct: (r.value / (totalValue || 1) * 100).toFixed(1), inStock: r.stock ?? '', daysOfStockLeft: r.daysLeft == null ? '' : Math.round(r.daysLeft) }));

  return (
    <>
      <div className="stats">
        <Stat label="Consumption (at cost)" value={fmt(totalValue)} sub={`${rows.reduce((a, r) => a + r.qty, 0).toLocaleString()} units · ${periodDays} days`} icon={Boxes} />
        <Stat label="Class A" value={classCount('A')} sub={`${fmt(classValue('A'))} · the vital few`} tone="violet" icon={Crown} />
        <Stat label="Running out (<14 days)" value={soonOut.length} sub="at this rate" tone={soonOut.length ? 'amber' : ''} icon={TrendingDown} />
        <Stat label="Not sold (in stock)" value={idle.length} sub={`${fmt(idle.reduce((a: any, r: any) => a + r.value, 0))} tied up`} tone={idle.length ? 'red' : ''} icon={PackageX} />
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
          <HeadDownload><button data-act="file" className="btn sm ghost" onClick={() => downloadFile(`consumption-abc-${from}-to-${to}.csv`, toCSV(exportRows), 'text/csv')}>Export CSV</button></HeadDownload>
        </div>
        <DataTable id="report-consumption" wrapClass="dt-inner" rows={rows} rowKey={(r: any) => r.id || r.name} sort={['value', -1]} csv={false} empty="Nothing was sold in this period" columns={[
          { id: 'cls', label: 'Class', key: 'cls', render: (r: any) => <span className={'abc ' + r.cls.toLowerCase()}>{r.cls}</span> },
          { id: 'name', label: 'Medicine', key: 'name', render: (r: any) => <><strong>{r.name}</strong>{r.form ? <><br /><small className="muted">{r.form}</small></> : null}</> },
          { id: 'qty', label: 'Used', num: true, sortBy: (r: any) => r.qty, render: (r: any) => formatQty(r.qty) },
          { id: 'perDay', label: 'Per day', num: true, sortBy: (r: any) => r.perDay, render: (r: any) => r.perDay.toFixed(1) },
          { id: 'value', label: 'Value (cost)', num: true, sortBy: (r: any) => r.value, render: (r: any) => fmt(r.value) },
          { id: 'share', label: 'Share', num: true, sortBy: (r: any) => r.value, className: 'muted', render: (r: any) => (r.value / (totalValue || 1) * 100).toFixed(1) + '%' },
          { id: 'stock', label: 'In stock', num: true, sortBy: (r: any) => r.stock, render: (r: any) => r.stock ?? '—' },
          { id: 'daysLeft', label: 'Days left', num: true, sortBy: (r: any) => r.daysLeft, render: (r: any) => (r.daysLeft == null ? '—' : <span className={r.daysLeft < 14 ? 'text-warn' : ''}>{Math.round(r.daysLeft)}</span>) },
        ]} />
        <p className="muted small">Class <b>A</b> is the top 80% of consumption value — few items, most of the money, so watch them closely. <b>B</b> is the next 15%, <b>C</b> the last 5%. Value is units used × cost.</p>
      </div>

      {idle.length > 0 && (
        <div className="card table-wrap">
          <div className="row between pad gap"><h3><PackageX size={17} /> In stock but not sold this period ({idle.length})</h3>
            <button data-act="view" className="btn sm ghost" onClick={() => setShowIdle((v) => !v)}>{showIdle ? 'Hide' : 'Show'}</button></div>
          {showIdle && (
            <DataTable id="report-idle" wrapClass="dt-inner" rows={idle} sort={['value', -1]} csv="not-sold" columns={[
              { id: 'name', label: 'Medicine', key: 'name', render: (r: any) => <>{r.name}{r.form ? <> · <small className="muted">{r.form}</small></> : null}</> },
              { id: 'stock', label: 'In stock', num: true, key: 'stock' },
              { id: 'value', label: 'Tied up (cost)', num: true, sortBy: (r: any) => r.value, render: (r: any) => fmt(r.value) },
            ]} />
          )}
        </div>
      )}
    </>
  );
}

/** Stock review (27 Nov 2026): stock changed by hand in the period, with shrinkage by reason and person, and every line */
function LossReport({ db, from, to, branch, fmt }: any) {
  const costOf = useMemo(() => costLookup(db.products, db.batches), [db.products, db.batches]);
  const toEnd = localDate(new Date(Date.parse(to) + 864e5));
  const range = { from: new Date(from + 'T00:00:00').toISOString(), to: new Date(toEnd + 'T00:00:00').toISOString() };
  const br = branch === 'all' ? null : branch;
  const sh = useMemo(() => shrinkage(db.movements, { ...range, costOf, branchId: br }), [db.movements, range.from, range.to, costOf, br]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => new Map<any, any>(db.products.map((p: any) => [p.id, p.name])), [db.products]);
  const rows = useMemo(() => db.movements.filter((m: any) => CORRECTION_TYPES.has(m.type) && m.date >= range.from && m.date < range.to && (!br || (m.branchId || MAIN_BRANCH) === br))
    .map((m: any) => ({ ...m, medicine: names.get(m.productId) || m.productId, value: Number(m.qty) * costOf(m), why: m.type === 'Expired write-off' ? 'Expired' : m.type === 'Stock count' ? 'Count correction' : m.reason ? reasonLabel(m.reason) : 'No reason given' })), [db.movements, range.from, range.to, br, names, costOf]);  
  const list = (o: any) => Object.entries(o).sort((a: any, b: any) => a[1] - b[1]);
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
        { id: 'date', label: 'Date', sortBy: (m: any) => m.date, csv: (m: any) => m.date, render: (m: any) => showDate(m.date) },
        { id: 'type', label: 'Type', key: 'type' },
        { id: 'medicine', label: 'Medicine', key: 'medicine' },
        { id: 'qty', label: 'Qty', num: true, sortBy: (m: any) => Number(m.qty), render: (m: any) => formatQty(m.qty) },
        { id: 'value', label: 'Value', num: true, sortBy: (m: any) => m.value, csv: (m: any) => Math.round(m.value), render: (m: any) => <span className={m.value < 0 ? 'text-danger' : ''}>{fmt(m.value)}</span> },
        { id: 'why', label: 'Why', sortBy: (m: any) => m.why, csv: (m: any) => [m.why, m.note].filter(Boolean).join(': '), render: (m: any) => <>{m.why}{m.note && m.note !== m.why ? <><br /><small className="muted">{m.note}</small></> : null}</> },
        { id: 'user', label: 'By', key: 'user' },
        { id: 'approvedBy', label: 'Approved by', sortBy: (m: any) => m.approvedBy || '', render: (m: any) => m.approvedBy || '' },
      ]} />
    </>
  );
}

/** Reports → Sales → By staff (16 Dec 2026): sales, discounts, refunds and changed sales per person; unusual ones flagged */
function StaffReport({ sales, fmt, from, to }: any) {
  const rows = useMemo(() => staffPerformance(sales), [sales]);
  const flagged = rows.filter((r) => r.flags.length).length;
  return (
    <>
      <p className="muted small">Each person's sales from {showDate(from)} to {showDate(to)}. A figure well above the pharmacy's own rate is marked for a look; a manager may have asked for it. Refunded sales count where they were sold.</p>
      {flagged > 0 && <div className="notice warn-notice" role="status">{flagged} {flagged === 1 ? 'person has' : 'people have'} a figure worth a look.</div>}
      <DataTable id="report-staff" rows={rows} rowKey={(r: any) => r.name} sort={['total', -1]} empty="No sales in these dates." pdf={{ title: 'Sales by staff', subtitle: `${showDate(from)} → ${showDate(to)}` }} columns={[
        { id: 'name', label: 'Staff', className: 'row-title', render: (r: any) => <strong>{r.name}</strong> },
        { id: 'n', label: 'Sales', num: true, sortBy: (r: any) => r.n, render: (r: any) => r.n },
        { id: 'total', label: 'Sold', num: true, sortBy: (r: any) => r.total, render: (r: any) => fmt(r.total) },
        { id: 'discount', label: 'Discounts', num: true, sortBy: (r: any) => r.discount, render: (r: any) => <>{fmt(r.discount)} <small className="muted">{Math.round(r.discountRate * 100)}%</small></> },
        { id: 'refunds', label: 'Refunds', num: true, sortBy: (r: any) => r.refunds, render: (r: any) => (r.refunds ? `${r.refunds} · ${fmt(r.refundValue)}` : '—') },
        { id: 'edited', label: 'Changed after', num: true, sortBy: (r: any) => r.edited, render: (r: any) => r.edited || '—' },
        { id: 'flags', label: 'Worth a look', csv: (r: any) => r.flags.join('; '), render: (r: any) => (r.flags.length ? <span className="text-warn small">{r.flags.join(' · ')}</span> : <span className="muted small">—</span>) },
      ]} />
    </>
  );
}
