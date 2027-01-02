// Run every RxPOS test suite against a throw-away local cloud:   npm test
// Starts `wrangler dev` on port 8790 with an empty database (tests/.state), runs each suite with a clean cloud,
// prints a summary and stops the local cloud. Needs Chrome or Edge (see tests/chrome.mjs) and `npm ci` done once.
// Run one suite only:  npm test -- v17
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const BASE = 'http://localhost:8790';
const OWNER = 'local-owner-key-0123456789abcdef';
const SUITES = [
  ['secret helper (unit)', 'unit-secret.mjs', []],
  ['the nightly backup started on time by the cloud (unit)', 'unit-backup-start.mjs', []],
  ['reports and the daily sheet read by date through an index (unit)', 'unit-date-index.mjs', []],
  ['a short menu for each role (unit)', 'unit-short-menu.mjs', []],
  ['a change copies only the tables it uses (unit)', 'unit-draft.mjs', []],
  ['Android Back, the Android project, small phones (unit)', 'unit-android-back.mjs', []],
  ['plans, statements, the evening SMS and Get help (unit)', 'unit-plans-statements.mjs', []],
  ['daily stock figures (unit)', 'unit-daily-stock.mjs', []],
  ['delivery stock that never went in (unit)', 'unit-delivery-stock.mjs', []],
  ['refunds counted on the refund day in cloud reports (unit)', 'unit-refund-day.mjs', []],
  ['role-based landing and bottom bar (unit)', 'unit-landing.mjs', []],
  ['roles review: new switches, saved roles, approvers, cost and price changes (unit)', 'unit-roles-review.mjs', []],
  ['roles list and reset to the defaults (unit)', 'unit-roles-reset.mjs', []],
  ['branch rules: alert levels and opening hours per branch (unit)', 'unit-branch-rules.mjs', []],
  ['connect early: the cloud address remembered, opened at start (unit)', 'unit-connectearly.mjs', []],
  ['smaller Android app: code shrinking keeps every plugin (unit)', 'unit-android-shrink.mjs', []],
  ['fast reports: the daily sales chart in one pass (unit)', 'unit-dailytotals.mjs', []],
  ['a borrowed sign-in confirms before a personal cloud call (unit)', 'unit-person-guard.mjs', []],
  ['invoice reading cross-check (unit)', 'unit-invoice-read.mjs', []],
  ['invoice lines matched to medicines, photo clean-up (unit)', 'unit-invoice-match.mjs', []],
  ['the review before a delivery is received (unit)', 'unit-delivery-checks.mjs', []],
  ['a delivery received as single units at a box price, corrected (unit)', 'unit-delivery-repack.mjs', []],
  ['owner fixes: delivery date, expired write-off, repricing (unit)', 'unit-owner-fixes.mjs', []],
  ['past sales into shifts (unit)', 'unit-shifts-from-sales.mjs', []],
  ['shift reports, and closed shifts locked for dispensers (unit)', 'unit-shift-reports.mjs', []],
  ['consistent medicine names (unit)', 'unit-medname.mjs', []],
  ['the same item under different names, merged on approval (unit)', 'unit-medmerge.mjs', []],
  ['menu counts and notifications highlight only while new (unit)', 'unit-seen.mjs', []],
  ['the owner\'s law: no cloud data change without approval (unit)', 'unit-owner-law.mjs', []],
  ['URA EFRIS fiscal receipts and credit notes, against a pretend URA (unit)', 'unit-efris.mjs', []],
  ['AI copilot and vision routes, mocked Workers AI (unit)', 'unit-ai-routes.mjs', []],
  ['date formats (unit)', 'unit-dateformat.mjs', []],
  ['packs (unit)', 'unit-packs.mjs', []],
  ['pharmacy rules moved out of the screens: prices, alerts, invoice lines (unit)', 'unit-pharmacyrules.mjs', []],
  ['hover tips on every control (unit)', 'unit-hovertips.mjs', []],
  ['cost prices and staff emails kept off cashiers\' devices (unit)', 'unit-costs.mjs', []],
  ['cost check: why each cost price changed (unit)', 'unit-cost-check.mjs', []],
  ['stock audit: counts, packs, receiving, returns (unit)', 'unit-stock-audit.mjs', []],
  ['stock controls: reasons, approval, loss alerts, shrinkage, reminders (unit)', 'unit-stock-control.mjs', []],
  ['purchase order plan (unit)', 'unit-poplan.mjs', []],
  ['app downloads on the web sign-in (unit)', 'unit-appdownloads.mjs', []],
  ['oversold batches, missed sales, website contact form (unit)', 'unit-shop-window.mjs', []],
  ['loyalty points and vouchers (unit)', 'unit-loyalty.mjs', []],
  ['GS1 pack codes (unit)', 'unit-gs1.mjs', []],
  ['insurance co-pay and balances (unit)', 'unit-insurance.mjs', []],
  ['split payments, returns of part of a sale, drawer cash (unit)', 'unit-split-returns.mjs', []],
  ['expiry dates in any format (unit)', 'unit-expiry.mjs', []],
  ['payroll: PAYE, NSSF, a month\'s pay (unit)', 'unit-payroll.mjs', []],
  ['safe file urls (unit)', 'unit-safeurl.mjs', []],
  ['in-app calls ring a closed app by push; relay and push status (unit)', 'unit-callpush.mjs', []],
  ['refill rules (unit)', 'unit-rxrules.mjs', []],
  ['crash scrub (unit)', 'unit-scrub.mjs', []],
  ['idle promote (unit)', 'unit-promote.mjs', []],
  ['offline sign-in (unit)', 'unit-offline.mjs', []],
  ['money math (unit)', 'unit-money.mjs', []],
  ['VAT per item: categories, line VAT, receipts, reports (unit)', 'unit-vat.mjs', []],
  ['delivery check by scan (unit)', 'unit-deliverycheck.mjs', []],
  ['CSV export never a formula (unit)', 'unit-csv.mjs', []],
  ['server write policy (unit)', 'unit-policy.mjs', []],
  ['2026-12 audit: recall, running balances, dead stock, payments, odd dates and amounts, damaged records (unit)', 'unit-audit-2026-12.mjs', []],
  ['evening emails one pharmacy at a time, with retries (unit)', 'unit-nightly.mjs', []],
  ['sync rules: device clock, closed days (unit)', 'unit-syncrules.mjs', []],
  ['2026-11 audit fixes, against the real cloud code (unit)', 'unit-audit-2026-11.mjs', []],
  ['2026-11-17 audit fixes, against the real cloud code (unit)', 'unit-audit-2026-11-17.mjs', []],
  ['Mobile Money kept in the cloud: callbacks, reconciliation, one payment one sale (unit)', 'unit-pay-callbacks.mjs', []],
  ['renewable sign-ins in the cloud: short pass, one-use key, revoked (unit)', 'unit-sessions.mjs', []],
  ['renewable sign-ins in the app: renewed once, kept offline (unit)', 'unit-session-client.mjs', []],
  ['idle sign-out: off unless set, never over a sale or dialog (unit)', 'unit-idle-signout.mjs', []],
  ['RxPos Pro: medicine insights and look helpers (unit)', 'unit-proinsight.mjs', []],
  ['sale checks (unit)', 'unit-anomalies.mjs', []],
  ['password hashing (unit)', 'unit-passwords.mjs', []],
  ['sign-in slowdown (unit)', 'unit-throttle.mjs', []],
  ['document numbers (unit)', 'unit-docnumbers.mjs', []],
  ['stock balances (unit)', 'unit-stockindex.mjs', []],
  ['field-by-field merge (unit)', 'unit-fieldmerge.mjs', []],
  ['medicine search (unit)', 'unit-search.mjs', []],
  ['drug labels (unit)', 'unit-druglabel.mjs', []],
  ['fefo allocate (unit)', 'unit-fefo.mjs', []],
  ['kits: can make, cost, price, swaps (unit)', 'unit-kits.mjs', []],
  ['clinical safety check and expiry traffic light (unit)', 'unit-clinical.mjs', []],
  ['date helpers (unit)', 'unit-dates.mjs', []],
  ['notes and SOP pages (unit)', 'unit-notes.mjs', []],
  ['record ids (unit)', 'unit-ids.mjs', []],
  ['watchdog alerts (unit)', 'unit-watchdog.mjs', []],
  ['uptime watch: sync probe, alert retry (unit)', 'unit-uptime-sync.mjs', []],
  ['inventory value (unit)', 'unit-stockvalue.mjs', []],
  ['stock audit (unit)', 'unit-stockaudit.mjs', []],
  ['stock repair (unit)', 'unit-stockrepair.mjs', []],
  ['brought forward kept incrementally (unit)', 'unit-window-incremental.mjs', []],
  ['backup verify (unit)', 'unit-verify.mjs', []],
  ['storage change detection (unit)', 'unit-diff.mjs', []],
  ['cloud restore resend (unit)', 'unit-sync-restore.mjs', []],
  ['first download resume (unit)', 'unit-sync-resume.mjs', []],
  ['full download in phases (unit)', 'unit-sync-phases.mjs', []],
  ['balances as dated entries, brought forward (unit)', 'unit-balances.mjs', []],
  ['the history window keep rule, shared with the Flutter app (unit)', 'unit-historywindow.mjs', []],
  ['theme choice (unit)', 'unit-theme.mjs', []],
  ['what\'s new, the same in both apps (unit)', 'unit-whatsnew.mjs', []],
  ['morning checklist, expiry by month, price alerts, staff (unit)', 'unit-morning.mjs', []],
  ['report summary sentences (unit)', 'unit-report-summary.mjs', []],
  ['receipts straight to the thermal printer, cash drawer kick (unit)', 'unit-escpos.mjs', []],
  ['Gemini in the cloud: routes, daily limits, shared cache (unit)', 'unit-ai-gemini.mjs', []],
  ['AI on the device: fallback, waiting scans, what is kept where (unit)', 'unit-ai-client.mjs', []],
  ['free trials and plan renewals (unit)', 'unit-billing-trial.mjs', []],
  ['the till\'s search index and long tables (unit)', 'unit-search-index.mjs', []],
  ['blind cash-up with mobile money (unit)', 'unit-cashup.mjs', []],
  ['batch split, short-expiry offer, batch reassigned (unit)', 'unit-batches.mjs', []],
  ['side menu rules: Office, what numbers count, role menus, Money tabs, bottom buttons (unit)', 'unit-side-menu.mjs', []],
  ['boxes that open under a button stay on the screen', 'unit-keep-on-screen.mjs', []],
  ['a change belongs to who made it: branches and closed days in the cloud (unit)', 'unit-branch-check.mjs', []],
  ['the Windows and Android files of a release (unit)', 'unit-appfiles.mjs', []],
  ['every button has its colour (unit)', 'unit-button-colours.mjs', []],
  ['cashier desk rules (unit)', 'unit-cashier-desk.mjs', []],
  ['the cloud\'s database layer (unit)', 'unit-database.mjs', []],
  ['a pharmacy\'s own settings (unit)', 'unit-pharmacy-settings.mjs', []],
  ['the website\'s addresses (unit)', 'unit-site-routes.mjs', []],
  ['pharmacy figures stay out of public logs (unit)', 'unit-keep-private.mjs', []],
  ['deliveries with their stock, price history, mini count, supplier scores, month lock and email (unit)', 'unit-1-57.mjs', []],
  ['clients merged, home deliveries, desk report, branch requests, low-stock texts (unit)', 'unit-1-56.mjs', []],
  ['no server secret in the app (unit)', 'unit-secret-scan.mjs', []],
  ['theme contrast', 'contrast-test.mjs', []],
  ['owner sign-in', 'owner-auth-test.mjs', []],
  ['cloud rules', 'v14-api.mjs', []],
  ['shared catalog', 'catalog-test.mjs', []],
  ['app walkthrough', 'v14-ui.mjs', ['.output/v14']],
  ['batch 15 features', 'v15.mjs', ['.output/v15']],
  ['batch 16 features', 'v16.mjs', ['.output/v16']],
  ['stale sign-ins', 'stale-token.mjs', []],
  ['batch 17 features', 'v17.mjs', ['.output/v17']],
  ['backup & restore', 'backup-test.mjs', []],
  ['owner on main page', 'owner-main-login.mjs', ['.output/owner-main']],
  ['stock in & stock take', 'v18.mjs', ['.output/v18']],
  ['two-step sign-in', 'v19-twostep.mjs', ['.output/v19']],
  ['screen tour', 'ui-tour.mjs', ['.output/tour']],
  ['screens fit phones, large text and long names', 'ui-fit.mjs', ['.output/fit-ui']],
  ['window size and fit: older tills, small laptops, half a screen, big monitors, phones sideways', 'screen-fit.mjs', ['.output/screen-fit']],
  ['the till on a phone with large text', 'pos-phone.mjs', ['.output/pos-phone']],
  ['a Mobile Money payment received after the till closed is recorded once', 'v89-momo-recover.mjs', ['.output/momo-recover']],
  ['crash reports', 'v20-crash.mjs', ['.output/v20']],
  ['device & chat', 'v21-device-chat.mjs', ['.output/v21']],
  ['idle screen fit', 'idle-fit.mjs', ['.output/fit']],
  ['username & ABC report', 'v22-username-abc.mjs', ['.output/v22']],
  ['server permissions', 'v23-perms.mjs', []],
  ['server write policy', 'v55-write-policy.mjs', []],
  ['staff screens match the policy', 'v55-staff-ui.mjs', []],
  ['sale checks for the owner', 'v56-sale-checks.mjs', []],
  ['passwords: rounds, upgrade on sign-in', 'v57-passwords.mjs', []],
  ['sign-in slowdown per account', 'v58-throttle.mjs', []],
  ['document numbers: tills, receipts, branch code', 'v59-doc-numbers.mjs', []],
  ['branch rules: own prices (off by default), alert levels and opening hours per branch', 'v100-branch-rules.mjs', []],
  ['credit limits: reason at the till, flagged for the owner', 'v60-credit-limit.mjs', []],
  ['field-by-field merge in the cloud', 'v61-field-merge.mjs', []],
  ['field-by-field merge in the app (offline edit)', 'v61-field-merge-app.mjs', []],
  ['cloud counters: concurrent pushes, cached record count', 'v62-counters.mjs', []],
  ['hub: moved from hub.json onto the cloud\'s code', 'hub-move.mjs', []],
  ['close the day', 'v63-day-close.mjs', []],
  ['discount limit per role, blind cash-up', 'v64-discount-blind.mjs', []],
  ['GS1 pack codes: till batch, expired pack, Add Stock', 'v65-gs1.mjs', []],
  ['insurance: co-pay at the till, insurer owes, payment', 'v66-insurance.mjs', []],
  ['accessibility (axe): sign-in and main pages, light and dark', 'v67-a11y.mjs', []],
  ['received by the box, sold by the unit', 'v68-packs.mjs', []],
  ['keyboard, mouse, selection and navigation', 'v69-controls.mjs', []],
  ['from the Flutter app: report emails, shelves, payroll, till panels', 'v70-from-flutter.mjs', []],
  ['file uploads', 'v24-files.mjs', []],
  ['security headers', 'v25-headers.mjs', []],
  ['rate limits', 'v26-ratelimit.mjs', []],
  ['sync hides secrets', 'v27-secrets.mjs', []],
  ['offline sign-in & PIN', 'v28-pin.mjs', ['.output/v28']],
  ['surface styles', 'v32-surface.mjs', ['.output/v32']],
  ['appearance & dashboard', 'v33-appearance.mjs', ['.output/v33']],
  ['pharmacy workspace', 'v34-workspace.mjs', ['.output/v34']],
  ['layout on every screen', 'v35-layout.mjs', ['.output/v35']],
  ['web is online only', 'v36-web-online.mjs', ['.output/v36']],
  ['sales & sync reliability', 'v37-reliability.mjs', ['.output/v37']],
  ['device pharmacy settings', 'v43-pharmacy-settings.mjs', []],
  ['sync protocol 2', 'v38-sync-protocol.mjs', []],
  ['storage upgrade 1.5 → 1.6', 'v39-migration.mjs', ['.output/v39']],
  ['reports, colour & drafts', 'v41-reports-drafts.mjs', ['.output/v41']],
  ['which pharmacy at sign-in', 'v42-which-pharmacy.mjs', ['.output/v42']],
  ['full download repairs a device', 'v44-full-pull.mjs', []],
  ['web shows the pharmacy\'s details', 'v45-web-settings.mjs', []],
  ['daily stock sheet link', 'v46-daily-stock.mjs', []],
  ['a delivery without its stock is flagged', 'v101-delivery-no-stock.mjs', [BASE, OWNER]],
  ['scan invoices into drafts', 'v47-scan-drafts.mjs', ['.output/v47']],
  ['add stock & edit purchase tools', 'v49-addstock-tools.mjs', ['.output/v49']],
  ['packs: receive boxes, sell tablets or boxes', 'v50-packs.mjs', ['.output/v50']],
  ['wide till: client panel, quick actions, ledger', 'v51-pos-wide.mjs', ['.output/v51']],
  ['one till, Comfortable or Compact, and the command bar', 'v52-pos-layouts.mjs', ['.output/v52']],
  ['Midnight Pro theme', 'v53-midnight-pro.mjs', ['.output/v53']],
  ['append-only tables', 'v29-immutable.mjs', []],
  ['pay & sms gated', 'v30-paysms.mjs', []],
  ['restore epoch', 'v31-restore.mjs', []],
  ['bigger tap targets and larger text on a phone', 'v100-touch-text.mjs', ['.output/v100']],
  ['restore drill', 'v33-restore-drill.mjs', []],
  ['receipt from settings', 'v47-receipt.mjs', ['.output/v47']],
  ['VAT per item: till, receipt, cloud record and reports', 'v96-vat.mjs', ['.output/v96']],
  ['sign-in finds the pharmacy at scale', 'v48-login-scale.mjs', []],
  ['dashboard sales card opens sales lines', 'v49-dashboard-sales-link.mjs', ['.output/v49']],
  ['scheduled email reports', 'v54-scheduled-reports.mjs', []],
  ['faster sync: core first, history after', 'v71-sync-phases.mjs', []],
  ['faster sync: ready-made chunks', 'v72-snapshot.mjs', []],
  ['faster sync: recent history, brought forward', 'v73-window.mjs', []],
  ['notes and SOP pages: blocks, "/" menu, pages inside pages, sync', 'v74-notes.mjs', []],
  ['database views (table, board, gallery) and slash commands', 'v75-views.mjs', []],
  ['the daily on-device copy is made by a worker', 'v76-daily-copy.mjs', []],
  ['the clean dashboard, widgets and the reference themes', 'v77-clean-dashboard.mjs', ['.output/v77']],
  ['settings and this device: groups, search, quick switches, danger zone', 'v78-settings.mjs', ['.output/v78']],
  ['clean pages: report groups, filter chips, side views', 'v79-clean-pages.mjs', ['.output/v79']],
  ['purchase orders: review, quantities, mark as sent', 'v80-po-flow.mjs', ['.output/v80']],
  ['web sign-in: browser or app, download links', 'v81-app-downloads.mjs', ['.output/v81']],
  ['front page, oversold batches, missed sales, sync status', 'v93-shop-window.mjs', []],
  ['sales slips, branch requests, commission, your data, website pages', 'v94-shop-window-2.mjs', []],
  ['loyalty points and vouchers at the till', 'v97-loyalty.mjs', []],
  ['the floating Dock on computers (magnify, roles, till autohide)', 'v98-dock.mjs', ['.output/v98']],
  ['shift reports after closing; only admins and pharmacists edit a closed shift', 'v99-shift-reports.mjs', []],
  ['plans and renewals, Get help, the evening SMS, balance sheet and cash flow', 'v95-plans-help.mjs', []],
  ['kits: build, sell, swap, label, refund', 'v82-kits.mjs', ['.output/v82']],
  ['tables and lists (UI batch 3, C)', 'v83-tables.mjs', ['.output/v83']],
  ['forms and dialogs (UI batch 3, D)', 'v84-forms.mjs', ['.output/v84']],
  ['look and readability (UI batch 3, E)', 'v85-look.mjs', ['.output/v85-look']],
  ['the RxPOS look as the default, the simple menu, themes the owner turns on', 'v101-default-look.mjs', ['.output/v101']],
  ['look polish: Today and Yesterday, stock badges, calm tiles, menu names, top bar, charts, switches', 'v102-look-polish.mjs', []],
  ['speed: font trim, connect early, slow-connection mode, the speed report', 'v103-speed.mjs', []],
  ['compressed uploads: big sync pushes gzip-compressed, plain still read, oversized refused', 'v104-compressed-uploads.mjs', []],
  ['AI at the till, batch split, clearance, renewals (Dec 2026)', 'v105-ai-till.mjs', [BASE, OWNER]],
  ['cashier desk: token, reserved stock, only the cashier is paid, PAID and hand over, sent back, manager PIN, cloud checks', 'v106-cashier-desk.mjs', [BASE, OWNER]],
  ['Windows top bar and exit screen: window buttons fit at every width; closing asks, backs up what is unsent, and never traps anyone offline', 'v107-window-exit.mjs', [BASE, OWNER]],
  ['a delivery without its stock: flagged, put back once with a yes, never twice', 'v109-delivery-put-back.mjs', [BASE, OWNER]],
  ['the tidied side menu: numbers explained, role menus, Money tabs, shift line, More page, tablets, small laptops', 'v111-side-menu.mjs', [BASE, OWNER]],
  ['tidier pages: one row of tools, one Download, empty lists, folded sections, one dashboard period, dates', 'v112-tidy-pages.mjs', [BASE, OWNER]],
  ['1.57 in the app: price history, mini count, safe, shift notes, month lock, new reports, move before expiry', 'v113-checks-and-locks.mjs', [BASE, OWNER]],
  ['calls: every state of the live line, bad settings, two devices, a call that is over', 'v114-calls.mjs', []],
  ['more than one role for a person; each branch\'s work kept to the people working there', 'v115-roles-branches.mjs', []],
  ['the Owner Console: finding, Back, unsaved changes, erasing, a phone', 'v116-owner-console.mjs', []],
  ['the Owner Console: two-step sign-in, its log, copies before an erase, payments, cloud use', 'v117-owner-records.mjs', []],
  ['the phone by touch: swipes, search that stays, one filter line, short reports, chosen buttons', 'v120-phone-touch.mjs', []],
  ['a device that changes pharmacy and back has every record again', 'v121-pharmacy-switch.mjs', []],
  ['a larger or smaller text size keeps the whole page on the screen', 'v122-text-size.mjs', []],
  ['the phone screens: top bar, menu, cards, a sale, pop-ups, large text, a tablet', 'v119-phone-ui.mjs', []],
  ['an offline edit the cloud refuses is taken back on the device', 'v118-refused-offline.mjs', []],
  ['1.56 in the app: clients merged and separated, branch requests, all branches, desk report, home deliveries', 'v110-clients-branches.mjs', [BASE, OWNER]],
  ['2026-12 audit in the app: older records on recall, stock card, totals and cash book; quantity box; overpayment; no-access page', 'v108-audit-fixes.mjs', ['.output/v108']],
  ['pages (UI batch 3, F)', 'v85-pages.mjs', ['.output/v85']],
  ['buying stock (UI batch 3, G)', 'v86-buying.mjs', ['.output/v86']],
  ['on-device data sealed, sign-in renewed, remembered sign-in reopens', 'v90-device-security.mjs', []],
  ['1.18.0 behaviours: Control Centre, sheets, Dynamic Island, home screen, App Library, tiling, no lock screen', 'v87-behaviours.mjs', ['.output/v87']],
  ['the owner\'s rules: shift questions, past sales into shifts, the till in stock A–Z, tidy names', 'v88-owner-rules.mjs', ['.output/v88']],
  ['dashboard cards resized and moved, options on every page, the theme panel folds', 'v89-layout.mjs', ['.output/v89']],
  ['split payments at the till, returning part of a sale, cash paid out of the drawer', 'v90-split-returns.mjs', []],
  ['shared table and tabs: every row, sort, move, resize, hide, layout on every device', 'v91-shared-table.mjs', ['.output/v91']],
  ['stock controls: reason, manager approval, loss flagged, shrinkage, losses report, device versions', 'v92-stock-controls.mjs', []],
  // every page on a PC and a phone, for design review: only on request (`npm test -- shots-all`)
  ...(process.argv[2] === 'shots-all' ? [['every page, PC and phone screenshots', 'shots-all.mjs', ['.output/all']]] : []),
  // every theme on the dashboard and Sales History, for the owner's review: only on request (`npm test -- shots-themes`)
  ...(process.argv[2] === 'shots-themes' ? [['every theme, two pages', 'shots-themes.mjs', ['.output/themes']]] : []),
  // performance timings: only on request (npm run bench), never part of npm test
  ...(process.argv[2] === 'bench' ? [['benchmarks', 'bench.mjs', ['.output/bench']]] : []),
  // speed on a slow phone CPU with a big pharmacy (timings vary between machines: on request, `npm test -- perf-speed`)
  ...(/^(bench|perf-speed)$/.test(process.argv[2] || '') ? [['speed with a big pharmacy on a slow phone CPU', 'perf-speed.mjs', ['.output/perf']]] : []),
  // the Windows app's self-update needs a screen: Windows itself, or xvfb-run on Linux
  ...(process.platform === 'win32' || fs.existsSync('/usr/bin/xvfb-run') ? [['windows self-update', 'electron-update.mjs', []]] : []),
];
const only = process.argv[2];
// RXPOS_TEST_HUB=1: the same suites against the self-hosted hub (server/hub.mjs, the cloud's code on Node's SQLite)
// instead of the local Cloudflare cloud. Only suites that don't need Cloudflare itself (the live connection, R2,
// the cloud's own database file) run there.
const HUB = process.env.RXPOS_TEST_HUB === '1';
const HUB_SUITES = new Set(['v104-compressed-uploads.mjs', 'unit-policy.mjs', 'v14-api.mjs', 'v23-perms.mjs', 'v26-ratelimit.mjs', 'v27-secrets.mjs', 'v29-immutable.mjs', 'v38-sync-protocol.mjs',
  'v55-write-policy.mjs', 'v55-staff-ui.mjs', 'v56-sale-checks.mjs', 'v92-stock-controls.mjs', 'v57-passwords.mjs', 'v58-throttle.mjs', 'v59-doc-numbers.mjs', 'v60-credit-limit.mjs',
  'v61-field-merge.mjs', 'v61-field-merge-app.mjs', 'v37-reliability.mjs', 'hub-move.mjs', 'v63-day-close.mjs', 'v64-discount-blind.mjs', 'v65-gs1.mjs', 'v66-insurance.mjs', 'v71-sync-phases.mjs', 'v72-snapshot.mjs', 'v73-window.mjs']);
// RXPOS_CI=1 (full-tests.yml): checks that need a service a CI machine can't reach are reported as skipped, not
// failed, so the deploy gate isn't blocked by the outside world. Listed by exact check name: anything else that fails
// still fails. Local runs (no RXPOS_CI) count them as failures as before.
const CI = process.env.RXPOS_CI === '1';
// 1 Dec 2026 audit: the weather checks now use a stand-in for Open-Meteo (tests/fakeweather.mjs) and the AI checks
// test the 503 of a cloud without Workers AI (the answers themselves: unit-ai-routes.mjs, mocked), so no check needs
// an outside service any more. A new one that does goes here, with the service it needs.
const NEEDS_OUTSIDE = new Map([]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const state = path.join(here, '.state');
fs.rmSync(state, { recursive: true, force: true });
// run the tools with node directly: no shell, so folders with spaces in their names work
const bin = (p) => path.join(root, 'node_modules', p);
console.log(HUB ? 'Building the app and starting a local hub (server/hub.mjs)…' : 'Building the app and starting a local cloud…');
// RXPOS_NO_MINIFY=1: readable function names in CPU profiles (tests/perf-speed.mjs RXPOS_PERF_PROFILE)
// RXPOS_ENGINE=1: the same app built with the rebuild's storage engine underneath (rebuild/engine: SQLite instead of
// IndexedDB; every screen, rule and the sync unchanged), so every suite checks it too. Needs `npm ci` in rebuild/.
const engineArgs = process.env.RXPOS_ENGINE ? ['--config', 'rebuild/engine/vite.config.mjs', '--outDir', path.join(root, 'dist'), '--emptyOutDir'] : [];
const build = spawn(process.execPath, [bin('vite/bin/vite.js'), 'build', ...engineArgs, ...(process.env.RXPOS_NO_MINIFY ? ['--minify', 'false'] : [])], { cwd: root });
let buildOut = '';
build.stdout.on('data', (d) => { buildOut += d; });
build.stderr.on('data', (d) => { buildOut += d; });
const buildCode = await new Promise((r) => build.on('exit', r));
if (buildCode !== 0) { console.error('The app build failed (exit ' + buildCode + '):\n' + buildOut); process.exit(1); }
// Workers AI only runs on Cloudflare, so without a Cloudflare sign-in the local cloud starts from a copy of the config
// without it (everything else runs locally; only AI reading / quizzes are unavailable)
const cfgArgs = [];
if (!process.env.CLOUDFLARE_API_TOKEN) {
  const cfg = fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8').replace(/^\s*"ai":.*$/m, '');
  fs.writeFileSync(path.join(root, 'wrangler.test.jsonc'), cfg);
  cfgArgs.push('-c', 'wrangler.test.jsonc');
}
const cloud = HUB
  ? spawn(process.execPath, ['--no-warnings', path.join(root, 'server', 'hub.mjs'), '--port', '8790', '--data', state, '--web', path.join(root, 'dist')], { cwd: root, stdio: 'ignore',
    env: { ...process.env, RXPOS_TEST_CLOUD: '1', RXPOS_SYNC_KEY: 'local-test-sync-key-0123456789abcdef', RXPOS_OWNER_KEY: OWNER, PUBLIC_URL: BASE, PBKDF2_ITER: '150000', RXPOS_TRUST_PROXY: '1' } })
  : spawn(process.execPath, [bin('wrangler/bin/wrangler.js'), 'dev', ...cfgArgs, '--port', '8790', '--persist-to', state, '--var', 'DB_BACKEND:', '--var', 'SYNC_KEY:local-test-sync-key-0123456789abcdef',
  '--var', `OWNER_KEY:${OWNER}`, '--var', `PUBLIC_URL:${BASE}`,
  // a throw-away local cloud: its made-up pharmacies are written by the tests without the owner's approval header
  // (worker/ownerlaw.ts); a real cloud never sets TEST_CLOUD
  '--var', 'TEST_CLOUD:1',
  // faster sync stage 3: small ready-made chunks so the tests cut a small pharmacy into several (the benchmark: the real size)
  '--var', `SNAPSHOT_CHUNK:${process.argv[2] === 'bench' ? 20000 : 40}`,
  // step 5: a raised password-rounds setting, so every suite signs in through the re-hash path
  '--var', 'PBKDF2_ITER:150000'], { cwd: root, stdio: 'ignore' });
const stop = () => { try { process.platform === 'win32' ? spawn('taskkill', ['/pid', String(cloud.pid), '/T', '/F'], { stdio: 'ignore' }) : cloud.kill('SIGTERM'); } catch { /* already gone */ } };
process.on('exit', stop);
let up = false;
for (let i = 0; i < 90 && !up; i++) { up = await fetch(BASE + '/api/health').then((r) => r.ok).catch(() => false); if (!up) await wait(1000); }
if (!up) { console.error('The local cloud did not start'); stop(); process.exit(1); }

const owner = (p, body) => fetch(BASE + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + OWNER }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const clearAll = async () => { for (const t of (await owner('/tenants')).tenants || []) await owner('/tenants/' + t.id + '/delete', { confirm: t.slug }); };

// RXPOS_SHARD=k/n (full-tests.yml): run only every n-th of the chosen suites, starting at the k-th (0-based), so n
// machines run the whole set side by side. Each machine has its own local cloud; together they run every suite once.
const [shardK, shardN] = (process.env.RXPOS_SHARD || '0/1').split('/').map(Number);
if (!(shardN >= 1 && shardK >= 0 && shardK < shardN)) { console.error('RXPOS_SHARD must be k/n with 0 ≤ k < n'); process.exit(1); }
// Groups are made even by time (tests/suite-times.json: seconds per suite from a full run; 10 s when unknown): the
// longest suites are dealt first, each to the group with the least time so far. Every machine works out the same split.
const picked = SUITES.filter(([, file]) => (!only || only.split(',').some((o) => file.includes(o))) // several, comma-separated: npm test -- owner-auth,v14-ui
  && (!HUB || HUB_SUITES.has(file)));
let chosen = picked;
if (shardN > 1) {
  let times = {};
  try { times = JSON.parse(fs.readFileSync(path.join(here, 'suite-times.json'), 'utf8')); } catch { /* none: equal weights */ }
  const cost = (file) => times[file] ?? 10;
  const load = Array(shardN).fill(0), mine = new Set();
  for (const [i, s] of picked.map((x, k) => [k, x]).sort((a, b) => cost(b[1][1]) - cost(a[1][1]) || a[0] - b[0])) {
    const g = load.indexOf(Math.min(...load));
    load[g] += cost(s[1]);
    if (g === shardK) mine.add(i);
  }
  chosen = picked.filter((_, i) => mine.has(i)); // in their usual order
  console.log(`Group ${shardK + 1} of ${shardN}: ${chosen.length} suites, about ${Math.round(load[shardK] / 60)} min`);
}

const results = [];
let totalSkipped = 0;
for (const [label, file, extra] of chosen) {
  await clearAll();
  const outDir = extra[0] ? path.join(here, extra[0]) : null;
  const args = [path.join(here, file), BASE, OWNER, ...(outDir ? [outDir] : [])];
  const t0 = Date.now();
  const out = await new Promise((resolve) => {
    let buf = '';
    const p = spawn(process.execPath, args, { cwd: here });
    p.stdout.on('data', (d) => { buf += d; });
    p.stderr.on('data', (d) => { buf += d; });
    p.on('exit', (code) => resolve({ code, buf }));
  });
  if (process.env.RXPOS_VERBOSE === '1') console.log(out.buf); // RXPOS_VERBOSE=1: every suite's own output
  const m = out.buf.match(/(\d+) passed, (\d+) failed/);
  const passed = m ? +m[1] : 0;
  let failed = m ? +m[2] : 1;
  const skipped = [];
  if (CI && m) for (const line of out.buf.split('\n')) {
    const name = line.startsWith('FAIL  ') && [...NEEDS_OUTSIDE.keys()].find((k) => line.slice(6).startsWith(k));
    if (name) { skipped.push(`${name} (needs ${NEEDS_OUTSIDE.get(name)})`); failed--; }
  }
  if (skipped.length && !failed) out.code = 0; // the only failures were the listed outside-service checks
  totalSkipped += skipped.length;
  results.push({ label, passed, failed: out.code && !failed ? 1 : failed });
  console.log(`${failed || out.code ? '✗' : '✓'} ${label.padEnd(20)} ${passed} passed, ${failed} failed  (${Math.round((Date.now() - t0) / 1000)} s)`);
  // a suite that stopped before its own summary: the end of what it printed, so the reason is in the CI log
  if (!m) console.log(out.buf.trim().split('\n').slice(process.env.RXPOS_ENGINE ? -80 : -15).map((l) => '    | ' + l.slice(0, 220)).join('\n'));
  for (const line of out.buf.split('\n').filter((l) => /^(FAIL|Error|\s+at |[A-Za-z]*Error:)/.test(l) && !skipped.some((x) => l.slice(6).startsWith(x.replace(/ \(needs .*\)$/, '')))).slice(0, 12)) console.log('    ' + line.slice(0, 220));
  for (const x of skipped) console.log('    SKIP  ' + x);
}
const total = results.reduce((a, r) => ({ p: a.p + r.passed, f: a.f + r.failed }), { p: 0, f: 0 });
console.log(`\n${total.p} passed, ${total.f} failed${totalSkipped ? `, ${totalSkipped} skipped (need outside services)` : ''}`);
stop();
process.exit(total.f ? 1 : 0);
