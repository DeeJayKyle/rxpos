# Feature-parity and requirements matrix

Every feature of RxPOS 1.35.0 (`main` at `a2878bc`), what it runs on today, and what the rebuild owes it.

**Existing**: Verified = has its own automated suite in `tests/`; Implemented = code present, covered only
indirectly or by screenshots; Partial = present with a known gap. **Rebuild**: Not started · In progress · Built ·
Verified · Blocked · Deferred (with the reason). Nothing in the rebuild column is Built yet: Phase 1 and 2 are
documents only.

Offline column: A = works offline in the Windows/Android apps · C = needs the cloud · W = web version is online only
for everything.

## A. Selling

| # | Feature and workflow | Current code | Permission | Offline | Existing tests | Existing | Phase | Acceptance for the rebuild | Rebuild |
|---|---|---|---|---|---|---|---|---|---|
| A1 | Retail POS: search, scan, basket, F-keys, keyboard-only sale | pages/POS.jsx, keymap.js, search.js, FKeyBar | pos.sell | A | v17, v51, v52, v87, bench | Verified | 6 | Search < 50 ms and sale < 300 ms on the 51k-record set; every shortcut of keymap.js | Built: page + logic, browser-tested on demo data; acceptance check open |
| A2 | Wholesale POS (wholesale prices) | POS.jsx `/pos/wholesale` | pos.wholesale | A | v17 | Verified | 6 | Wholesale price used; cannot sell wholesale without the permission (client and server) | Built: page + logic, browser-tested on demo data; acceptance check open |
| A3 | Sale is stored atomically with lines, movements, payment, outbox | store.jsx, storage.js commit | pos.sell | A | v37 | Verified | 6 | Crash-injection test: never a sale without movements or the reverse | Built: page + logic, browser-tested on demo data; acceptance check open |
| A4 | Batch FEFO allocation, expired batch blocked unless confirmed | fefo.js, FefoPill | pos.sell | A | unit-fefo, unit-expiry | Verified | 6 | Same allocation on the expiry-cases.json fixtures | Built: page + logic, browser-tested on demo data; acceptance check open |
| A5 | Packs and units: sell by strip/box, stock in tablets | packs.js | pos.sell | A | v50, v68, unit-packs | Verified | 5 | Conversions exact; unit change recorded as a movement | Not started |
| A6 | Discounts within role limit, price override | POS.jsx, ManagerApproval | pos.discount, pos.price_edit | A | v64 | Verified | 6 | Over-limit discount refused by client and flagged by server | Not started |
| A7 | Split payments, cash/credit/bank/MoMo tenders | tenders.js | pos.sell | A | unit-money, v90 | Verified | 6 | Tenders sum to total exactly; booked to the right account | Not started |
| A8 | Mobile Money request, confirmed vs recorded by staff, recovery of payments with no sale | payments (worker), POS.jsx | pos.sell | C (record by ID offline) | v30, v89, unit-pay-callbacks | Verified | 6/7 | Never shown as confirmed without the network's answer | Not started |
| A9 | Credit sales and credit limits | credit.js | pos.sell | A | v60 | Verified | 6 | Limit enforced; debt shows in Debtors | Not started |
| A10 | Insurance sale: scheme co-pay, cap, insurer share owed | insurance.js, Insurers.jsx | pos.sell; customers/finance | A | v66, unit-insurance | Verified | 8 | insurance-cases.json identical; historic insured sales and balances unchanged | Not started |
| A11 | Loyalty points and vouchers, cloud-checked | loyalty.js, Loyalty.jsx | pos.sell; vouchers | A (vouchers use-once checked in cloud) | v97, unit-loyalty | Verified | 9 | Points and voucher reconcile; voucher used once across devices | Not started |
| A12 | VAT per item category, inclusive/exclusive | tax.js | settings.manage | A | v96, unit-vat | Verified | 6 | Same totals on fixtures; rounding once per tax | Not started |
| A13 | Receipts: print (ESC/POS, A4), reprint, WhatsApp, document numbers per till | escpos.js, pdf.js, docnumbers.js, PrinterCard | pos.sell | A | v47-receipt, v59, v62, unit-escpos, unit-docnumbers | Verified | 6 | Numbers never repeat; reprint marked as copy | Built: page + logic, browser-tested on demo data; acceptance check open |
| A14 | Sales on hold / drafts / sale slips (S-XXXXXX) | drafts.js, Drafts.jsx | pos.sell | A | v41 | Verified | 6 | Held sale never touches stock or books | Not started |
| A15 | Refunds and partial returns, linked to original | returns.js, RefundSheet, Sales.jsx | sales.refund | A | v90-split-returns, unit-split-returns, unit-refund-day | Verified | 6 | No over-refund, including two devices refunding offline (new test) | Built: page + logic, browser-tested on demo data; acceptance check open |
| A16 | Edit past sale (admin), delete sale (admin only) | Sales.jsx, policy.js | sales.edit | A | v55-write-policy, v56 | Verified | 6 | Server refuses without permission; audit before/after | Built: page + logic, browser-tested on demo data; acceptance check open |
| A17 | Proformas (quotations), converted at the till | Proformas.jsx | proformas | A | v17 | Implemented | 6 | Conversion changes only status and number | Not started |
| A18 | Shifts and cash-up, blind cash-up, cash in/out | Shifts.jsx, cashmoves.js, shiftstart.js | shifts, shifts.expected, shifts.all | A | unit-shifts-from-sales | Verified | 8 | Expected cash reconciles to sales, refunds and cash moves | Built: page + logic, browser-tested on demo data; acceptance check open |
| A19 | Close the day, reopen by admin with reason | dayclose.js | day.close | A | v63 | Verified | 8 | Closed day refuses changes on client and server | Not started |
| A20 | Training mode (nothing saved, no sync, no MoMo) | POS.jsx `training` | pos.sell | A | (screens only) | Partial | 9 | Brief asks for a separate store; current design saves nothing. Proof that no record, movement or op is written | Not started |
| A21 | Customer display (second screen) | CustomerDisplay.jsx | pos.sell | A | none found | Implemented | 9 | Shows basket and total, no other data | Not started |
| A22 | Missed sales ("customer asked, we had none") | missed.js | pos.sell | A | none found | Implemented | 5 | Feeds reorder | Not started |
| A23 | Sale checks / anomalies (cloud) | worker/anomalies.js | audit | C | v56, unit-anomalies | Verified | 7 | Same findings on fixtures | Not started |
| A24 | URA EFRIS fiscal receipts | efris.js, worker/efris.js | settings | C | unit-efris | Verified | 9 | Queue survives offline; fiscal table cloud-only | Not started |
| A25 | Clinical pills and rules at the till (suggestions, not decisions) | clinical.js, rxrules.js, ClinicalSafetyPill | pos.sell | A | unit-clinical, unit-rxrules | Verified | 9 | Sourced, configurable; never blocks a pharmacist's judgement silently | Not started |

## B. Stock and purchasing

| # | Feature and workflow | Current code | Permission | Offline | Existing tests | Existing | Phase | Acceptance | Rebuild |
|---|---|---|---|---|---|---|---|---|---|
| B1 | Medicines: list, add, edit, generic/brand, formulation, strength, pack sizes, categories | Inventory.jsx, medname.js, medgroups.jsx | medicines.manage | A | unit-medname, unit-medmerge | Verified | 5 | All fields kept; ids preserved | Built: page + logic, browser-tested on demo data; acceptance check open |
| B2 | Built-in 9,710-medicine catalog, hidden entries | catalog, catalogHidden | medicines.manage | A | catalog-test | Verified | 5 | Same catalog ids; not stored per pharmacy | Not started |
| B3 | Prices: retail, wholesale, pack prices, markup rule (never lowers) | Inventory.jsx, Purchases.jsx | prices.edit, costs.edit | A | v86, unit-cost-check | Verified | 5 | Price change permissions on client and server | Not started |
| B4 | Batches, expiry, stock card per batch | Inventory.jsx, stock card | inventory.view | A | unit-stockindex | Verified | 5 | Stock = sum of movements per batch | Built: page + logic, browser-tested on demo data; acceptance check open |
| B5 | Add stock / receive delivery (cost or line total, new medicines on the spot) | Purchases.jsx | stock.receive | A | v49, v86 | Verified | 5 | Receive commits atomically; draft deleted in the same commit | Built: page + logic, browser-tested on demo data; acceptance check open |
| B6 | Scan invoice → delivery draft for review (AI suggests, person ticks every line) | invoiceScan.js, invoiceMatch.js, worker/invoiceread.js | stock.receive | C | v47-scan-drafts, unit-invoice-read, unit-invoice-match | Verified | 9 | Nothing reaches stock before the reviewer's tick | Not started |
| B7 | Edit past purchase | Purchases.jsx | purchases.edit | A | v55 | Verified | 5 | Movement "Purchase edit"; audit | Built: page + logic, browser-tested on demo data; acceptance check open |
| B8 | Purchase orders, request → manager approves, receive into Add Stock | poPlan.js, Reorder.jsx | stock.receive | A | v80, unit-poplan | Verified | 5 | Partial delivery stays open | Not started |
| B9 | Reorder suggestions and dead stock | reorder.js | stock.receive | A | (in v80) | Implemented | 5 | Same suggestions on fixtures | Not started |
| B10 | Returns to supplier (credit note or refund) | Returns.jsx | stock.receive, stock.adjust | A | unit-split-returns | Verified | 5 | Supplier balance changes | Not started |
| B11 | Stock count: full/shelf/formulation/expiring/random/scan, blind, multi-device, post by adjuster | StockCount.jsx, stockcount.js | stock.count, stock.adjust | A | unit-stock-audit, unit-stockaudit | Verified | 5 | Sales during the count not undone; posting needs stock.adjust | Built: page + logic, browser-tested on demo data; acceptance check open |
| B12 | Adjustments and write-offs with reasons, approval by PIN for losses | StockControls, ManagerApproval | stock.adjust, approve | A | v92 | Verified | 5 | Reason required; approver recorded | Built: page + logic, browser-tested on demo data; acceptance check open |
| B13 | Expiring / expired list, expiry calendar | ExpiryCalendar | inventory.view | A | unit-expiry | Verified | 5 | Same alerts | Built: page + logic, browser-tested on demo data; acceptance check open |
| B14 | Transfers between branches (in transit → received, shortages) | Branches / transfers | transfers | A | (v17) | Implemented | 5 | Interrupted transfer recoverable; both sides traceable | Not started |
| B15 | Oversold alert after offline selling | oversold.js | dashboard | A | v37 | Verified | 7 | Two devices, last unit: both sales kept, alert shown | Not started |
| B16 | Controlled drugs register and batch recalls | Controlled.jsx | prescriptions | A | v55 | Verified | 9 | Register built from sales/movements; append-only | Not started |
| B17 | Kits (bundles) | kits.js, Kits.jsx | medicines.manage | A | v82, unit-kits | Verified | 9 | Kit sale moves each component | Not started |
| B18 | Shelves and shelf map | Shelves.jsx, ShelfMap | medicines.manage | A | none found | Implemented | 9 | | Not started |
| B19 | Barcode labels, GS1 parsing, camera scanning | Labels.jsx, gs1.js, barcode.jsx, camscan.jsx | medicines.manage | A | v65, unit-gs1 | Verified | 9 | gs1-cases.json identical | Not started |
| B20 | Import medicines from Excel/CSV with column matching | Import.jsx | medicines.manage | A | unit-csv | Verified | 9 | Dry-run preview before save | Not started |
| B21 | Stock value (batch cost, expired excluded) | stockvalue.js | reports | A | unit-stockvalue | Verified | 8 | Same values | Not started |
| B22 | Stock audit / repair tools (owner-run, with approval) | tools/stock-audit.mjs, stock-repair.mjs | owner | C | unit-stockrepair | Verified | 10 | Read-only by default; writes need owner approval | Not started |

## C. People, clinical and communication

| # | Feature | Current code | Permission | Offline | Existing tests | Existing | Phase | Acceptance | Rebuild |
|---|---|---|---|---|---|---|---|---|---|
| C1 | Customers (allergies, insurance, credit limit) | People.jsx | customers | A | v60 | Verified | 9 | Sensitive fields encrypted at rest | Built: page + logic, browser-tested on demo data; acceptance check open |
| C2 | Suppliers and balances (creditors) | People.jsx, balances.js | suppliers | A | unit-balances | Verified | 9 | balance-cases.json identical | Built: page + logic, browser-tested on demo data; acceptance check open |
| C3 | Prescriptions and refill intervals | Prescriptions.jsx | prescriptions | A | v17 | Implemented | 9 | | Not started |
| C4 | Scan prescription (AI reads, person confirms) | Scan.jsx, AiVisionScanner | prescriptions | C | unit-ai-routes | Verified | 9 | AI is optional; never writes without approval | Not started |
| C5 | Drug information and drug quiz | DrugInfo.jsx, Quiz.jsx | any | A (cached) / C | unit-ai-routes | Implemented | 9 | | Not started |
| C6 | Reminders by WhatsApp/SMS (refills, debts) | Reminders.jsx | reminders | C for SMS | v30 | Verified | 9 | | Not started |
| C7 | Team chat with reactions, edits, files, voice notes; voice calls | Chat.jsx, calls.jsx, callpush.js | chat | C | v21, v24, unit-callpush | Verified | 9 | | Not started |
| C8 | Messages & SMS | Messages.jsx | chat | C | v30 | Verified | 9 | | Not started |
| C9 | Notes & SOPs | Notes.jsx | any | A | v74, unit-notes | Verified | 9 | | Not started |
| C10 | Calendar with ICS feed | Calendar.jsx | any | A | none found | Implemented | 9 | | Not started |
| C11 | Weather, storage advice, fridge/room temperature log | Storage.jsx, weather.js | any | A (log) / C (weather) | v15 + fakeweather | Verified | 9 | Readings immutable once saved | Not started |
| C12 | Idle-screen shop window, promote today | idleart.jsx, promote.js, engage.jsx | dashboard | A | v93, v94, unit-promote, unit-shop-window | Verified | 9 | | Not started |

## D. Finance and reports

| # | Feature | Current code | Permission | Offline | Existing tests | Existing | Phase | Acceptance | Rebuild |
|---|---|---|---|---|---|---|---|---|---|
| D1 | Expenses and categories | Finance.jsx | finance | A | v17 | Verified | 8 | | Built: page + logic, browser-tested on demo data; acceptance check open |
| D2 | Banks, deposits/withdrawals/transfers, live balances | Finance.jsx, finance.js | finance | A | unit-balances | Verified | 8 | Balances reconcile to transactions | Not started |
| D3 | Loans, debtors, creditors, cash book | Finance.jsx, statements.js | finance | A | unit-plans-statements | Verified | 8 | | Not started |
| D4 | Payroll, attendance, advances (books salaries as expenses) | Payroll.jsx, payroll.js | payroll | A | unit-payroll (payroll-cases.json) | Verified | 9 | Same payslips on fixtures | Not started |
| D5 | Reports: sales, by product, purchases, expenses, stock valuation, income statement, balance sheet, cash flow; PDF/CSV | Reports.jsx, reportSummary.js | reports | A | unit-report-summary, v41 | Verified | 8 | Reconcile to source transactions | Built: page + logic, browser-tested on demo data; acceptance check open |
| D6 | Sales lines report (per line, discount share, profit vs saved cost) | SalesLines.jsx | reports, reports.lines | A | v41 | Verified | 8 | | Not started |
| D7 | Sales and commission per staff | Reports.jsx | reports | A | v41 | Verified | 8 | | Not started |
| D8 | Weekly summary, 9 pm owner summary email | Weekly.jsx, worker/summary.js | reports | C (email) | unit-nightly | Verified | 8 | | Not started |
| D9 | Scheduled Excel report emails (daily/weekly/monthly) | ReportEmails.jsx, worker/reports.js | reports | C | v54 | Verified | 8 | Period boundaries in Uganda time | Not started |
| D10 | Daily stock sheet CSV for Google Sheets (`=IMPORTDATA`) | worker/dailystock.js | settings.manage | C | v46, unit-daily-stock | Verified | 8 | Opening + purchases − cost − other = closing every day; link and columns unchanged | Not started |
| D11 | RxPOS → Daily → Weekly → Monthly workbooks; JBM monthly cash reset | **Not in the repository** (owner's workbooks) | n/a | n/a | none | Unknown | 8 | Needs read access to the workbooks; synthetic test of the monthly reset | Blocked (no workbook access) |
| D12 | Dashboard: today vs yesterday, trends, top 10, bento, sales hidden for dispensers | Dashboard.jsx, BentoDashboard, dashboard.js | dashboard, dashboard.sales | A | v49-dashboard-sales-link, v77 | Verified | 4 | | Built: page + logic, browser-tested on demo data; acceptance check open |
| D13 | Spreadsheet export of every main list | sheet.js | per list | A | unit-csv | Verified | 8 | Permission-checked export | Not started |

## E. Administration, security and platform

| # | Feature | Current code | Permission | Offline | Existing tests | Existing | Phase | Acceptance | Rebuild |
|---|---|---|---|---|---|---|---|---|---|
| E1 | Sign-in, first password change, two-step, throttling | Auth.jsx, worker/passwords.js, twostep.js, throttle.js | any | C first time | v19, v26, v57, v58, unit-passwords | Verified | 4 | Same rules | In progress (online sign-in; two-step and first change not yet) |
| E2 | Offline sign-in (30 days), PIN unlock, Remember me (apps only) | offline.js, session.js | any | A | v28, unit-offline | Verified | 4 | Revoked user cannot unlock after the next online check | In progress |
| E3 | Idle sign-out | idlesignout.js | any | A | unit-idle-signout | Verified | 4 | | Not started |
| E4 | Users and roles, 39 permissions, custom roles, roles reset (owner yes) | Users.jsx, access.js | users.manage; admin | C | v23, v55-staff-ui, unit-roles-reset, unit-roles-review | Verified | 4 | Same permission keys and built-in roles | In progress |
| E5 | Branches, branch scope, owner overview | Branches.jsx, BranchStock | branches.view | A | v42 | Verified | 4 | Per-branch separation in every query | Not started |
| E6 | Server write policy and read groups | worker/policy.js | n/a | C | v55-write-policy, v29, unit-policy | Verified | 7 | Reused as-is (backend kept) | Not started |
| E7 | Audit log | Audit.jsx, auditText.js | audit | A | v29 | Verified | 4 | Append-only; actor, device, branch, reason | Built: page + logic, browser-tested on demo data; acceptance check open |
| E8 | Settings (pharmacy, payment methods, features) | Settings.jsx, pharmacy-settings.js | settings.manage | A | v43, v78, unit-pharmacy-settings | Verified | 4 | | Not started |
| E9 | Themes (32), colour level, layouts, text size, Dock bar, phone/desktop layouts | themes.js, vivid.js, LookExtras | per device | A | v33, v35, v85, v89, v98, contrast-test, shots-themes | Verified | 3 | Every theme kept and passes WCAG AA | In progress |
| E10 | Accessibility (axe, focus traps, keyboard) | focustrap.js | n/a | A | v67-a11y | Verified | 11 | axe clean on every page | Not started |
| E11 | This device: sync & storage, rejected changes, update, sounds, notifications | Device.jsx | any | A | v21, v76 | Verified | 7 | Pending and refused work visible | Built: page + logic, browser-tested on demo data; acceptance check open |
| E12 | On-device encryption (AES-GCM, DPAPI on Windows) | vault.js | n/a | A | v90-device-security | Verified | 3 | Keys in Windows DPAPI / Android Keystore | Not started |
| E13 | Device daily snapshots (7) and "Download my data" | backup in idb.js, crash.js | any | A | v76, v20 | Verified | 10 | Restore into an isolated profile tested | Not started |
| E14 | Live updates with roll-back (Windows and Android) | update.js, electron/updater.cjs | n/a | C | electron-update | Verified (CI) | 12 | New app id and channel; never the production channel without approval | Not started |
| E15 | Owner console: pharmacies, features, staff, records, plans, support | OwnerConsole.jsx, worker/owner-auth.js, plans.js | owner | C | v14-api, v88, unit-plans-statements | Verified | Deferred | Kept in the existing web app; the rebuild is a pharmacy client (ADR-0001) | Deferred |
| E16 | Website, front page, Learn pages, app downloads | landing.js, Learn.jsx, appDownloads.js | public | C | unit-landing, v81 | Verified | Deferred | Not part of the till rebuild | Deferred |
| E17 | Help, FAQ, tour, what's new | Help.jsx, helpfaq.js, Tour.jsx, whatsnew.js | any | A | unit-whatsnew | Verified | 9 | | Not started |
| E18 | AI omnibar, system doctor (suggest only) | AiOmnibar, AiSystemDoctor | any | C | unit-ai-routes | Verified | 9 | Optional; never needed for selling | Not started |
| E19 | Self-hosted hub (same cloud code on SQLite) | server/hub.mjs | n/a | LAN | hub-move | Verified | 7 | Rebuild client works against hub and cloud alike | Not started |
| E20 | Nightly cloud backup, weekly restore drill | backup.yml, restore-drill.yml, tools/ | owner | C | v31, v33-restore-drill, backup-test | Verified | 10 | Unchanged; rebuild adds device-level backup of unsynced work | Not started |
| E21 | Sync protocol 2, live line, full download, history window | sync.js, live.js, historywindow.js | n/a | A | v37, v38, v44, v71, v72, v73, unit-sync-* | Verified | 7 | Rebuild client passes the same protocol tests | In progress (protocol 2 push/pull in the app; live line and history window not yet) |
| E22 | Web version online only (encrypted browser copy: open question) | webpolicy.js | n/a | W | v36, v45 | Verified | 7 | Follows the owner's answer, not assumed | Blocked (owner's answer) |
| E23 | Copying a pharmacy from Rxtera (owner asks each time) | tools/rxtera | owner | C | none | Implemented | Deferred | Not a rebuild feature | Deferred |

## Coverage summary

- Rows: 95. Existing app: 83 Verified (one of them in CI only), 10 Implemented without their own suite, 1 Partial
  (A20 training mode), 1 Unknown (D11 workbooks, not in the repository).
- Rebuild: 90 Not started, 0 built. 2 Blocked (D11 workbook access, E22 the owner's answer on the web copy).
  3 Deferred by proposal (E15 owner console, E16 website, E23 Rxtera copy), pending the owner's decision on scope.
- "Verified" means a suite exists and passed in the last documented full run; this inspection did not re-run it.
