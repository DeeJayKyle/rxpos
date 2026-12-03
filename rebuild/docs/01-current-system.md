# Phase 1: the existing RxPOS, as the code shows it

Inspected 2 Dec 2026 on `main` at `a2878bc` ("RxPOS 1.35.0: audit fixes", #124). Read-only: nothing was run against
the live cloud, no pharmacy data was read, no secret was opened. Where the docs and the code disagree, the code wins
and the disagreement is listed in section 9.

## 1. Platforms and what is active

| Part | Where | Status |
|---|---|---|
| App (browser, Windows, Android) | `src/` React 18.3 + Vite 5.4, plain JavaScript with JSDoc; 17 modules type-checked strictly (`tsconfig.strict.json`) | **Active product** (owner's rule, 25 Nov 2026) |
| Windows shell | `electron/` Electron 43 (`main.cjs`, `preload.cjs`, `printer.cjs`, `updater.cjs`), electron-builder 24, NSIS + portable | Active |
| Android shell | Capacitor 6.2 (`capacitor.config.json`, appId `io.github.rxpos`), the `android/` project is generated in CI | Active |
| Cloud | `worker/` Cloudflare Worker at `api.rxposug.com` (internal name `pharmapos`), Durable Object `TenantHub` for the live line | Active |
| Cloud database | Turso (libSQL, i.e. SQLite) "rxpos" in Ireland; D1 `pharmapos-db` kept empty as fallback (`DB_BACKEND`) | Active |
| Website | Cloudflare Pages project `rxpos` (`functions/`), rxposug.com, per-pharmacy addresses | Active |
| Self-hosted hub | `server/hub.mjs` runs the **same Worker code** on SQLite (`server/d1-sqlite.js`) | Active, optional |
| Airtel relay | `relay/` tiny Node relay on a static-IP VM | Active for Airtel Money |
| Flutter app | `archive/rxpos_flutter/` | **Retired, read-only**. Last builds still run against the same cloud and get no updates |

## 2. Storage and sync

- **Device:** IndexedDB `pharmapos` v2 (`src/idb.ts`, `src/storage.ts`): `kv`, `records` in 64 hashed buckets per
  table, `outbox`. Every bucket is sealed with AES-GCM-256 (`src/vault.js`, 26 Nov 2026); the key is wrapped by
  Windows DPAPI via Electron `safeStorage`, or is a non-extractable WebCrypto key elsewhere. Android backups off.
- **One commit = one IndexedDB transaction** (records, settings, tombstones, outbox entries). "Sale complete" shows
  only after the commit resolves (tested in v37).
- **Sync protocol 2** (`src/sync.js` ↔ `worker/index.js /api/sync`): durable outbox with `op` (uuid) and `txn`;
  ops of one txn never split; server op ledger `sync_ops(tenant, op)` written in the same batch as the records;
  server-sequence cursors; refused changes returned by key and kept on the device for review (`sync-rejected`);
  exponential backoff with jitter; clock clamped to server time + 5 min; protocol 1 still accepted.
- **Conflicts:** field-level merge for listed tables (`src/fieldmerge.js`, `FIELD_TABLES`), last writer otherwise;
  `movements`, `audit`, `controlled` append-only; stock is always the sum of movements.
- **Offline oversell:** allowed, stock goes negative, dashboard "oversold" alert sends someone to a count
  (`src/oversold.js`).
- **Read scoping:** roles receive only the table groups their screens need (`worker/policy.js READ_GROUPS`).
- **Web version:** online only, keeps nothing on the computer (`src/webpolicy.js`). Whether it may keep an encrypted
  copy wiped on sign-out is **an open question with the owner** and is not assumed here.
- **Live line:** WebSocket per pharmacy; pushes 0.4 s after a change, pulls every 5 s without the live line.

## 3. Accounts, roles and permissions

- Owner (owner console `#/owner`, owner key / password / Google), administrators (created by the owner), staff
  (created by the pharmacy admin). Salted PBKDF2 (≥100k rounds), first-sign-in password change, two-step (TOTP),
  sign-in throttling, per-device PIN unlock, offline sign-in verifier valid 30 days (`src/offline.js`).
- **39 permissions in 4 groups** (`src/access.js PERMISSIONS`). Built-in roles: Administrator, Manager, Pharmacist,
  Dispenser, Cashier, plus custom roles. Manager approval by PIN (`approve`).
- Server write policy (`worker/policy.js`): per-table permissions, movement-type permissions, a sale's identity and
  money views (a refund may only change status), counters only rise, temperature readings immutable, `fiscal`
  cloud-only, unknown tables refused.
- Owner's law enforced by the cloud: direct writes need `X-Owner-Approved: yes` (HTTP 428 otherwise,
  `worker/ownerlaw.js`).

## 4. Money, tax and numbering

- Amounts are JavaScript numbers in **whole currency units** (UGX, `decimals` setting, default 0), rounded once per
  step, half away from zero (`src/money.js`). Not integer minor units when `decimals > 0`.
- VAT per item category, inclusive or exclusive (`src/tax.js`), split tenders (`src/tenders.js`), credit limits
  (`src/credit.js`), insurance co-pay/cap per scheme (`src/insurance.js`), loyalty points and vouchers checked by
  the cloud (`src/loyalty.js`), per-till document counters that only rise (`src/docnumbers.js`), URA EFRIS queue
  (`src/efris.js`, `worker/efris.js`).
- Closed days (`src/dayclose.js`): no more changes after a close; reopening needs an admin and a reason.

## 5. Modules (45 pages, 31 shared components)

See the parity matrix (02-parity-matrix.md) for every one. Main navigation, from `src/App.jsx NAV`:
Dashboard · POS Retail/Wholesale · Shifts & cash-up · Proformas · Prescriptions & refills · Scan prescription ·
Drug information · Drug quiz · Inventory · Medicine list · Quick edit · Stock card · Formulations · Add stock ·
Purchase history · Returns to supplier · Stock count · Expiring/expired · Reorder & dead stock · Controlled drugs &
recalls · Kits · Shelves · Barcode labels · Import medicines · Weather & storage · All branches · Stock transfers ·
Customers · Suppliers · Insurers · Loyalty & vouchers · Chat (with voice calls) · Messages & SMS · Reminders ·
Notes & SOPs · Calendar · Expenses · Expense categories · Banks · Deposits & withdrawals · Loans · Debtors ·
Creditors · Cash book · Payroll & HR · Reports · Sales history · Sales lines · Weekly summary · Audit log ·
Drafts · Users & roles · Settings · This device · Help/Learn · Owner console.

## 6. Data model (synced tables)

53 tables (`worker/policy.js KNOWN_TABLES`, `src/store.jsx TABLES`): products, formulations, catalogHidden, batches,
movements, purchases, purchaseOrders, supplierReturns, stockCounts, countItems, transfers, sales, proformas,
payments, drafts, dayCloses, counters, fiscal, cashMoves, shifts, missedSales, anomalies, customers, suppliers,
insurers, prescriptions, vouchers, expenses, expenseCategories, banks, bankTx, loans, users, roles, branches,
employees, attendance, salaryAdvances, payrolls, reportSchedules, audit, controlled, messages, chatMarks, chatPins,
chatReads, events, notes, tempLogs, quizResults, license, prefs, settings.
Cloud-only tables include `sync_ops`, `pay_requests`, owner config, sessions and files
(`migrations/0002_multi_pharmacy.sql`, `0003_sync_ops.sql`, plus tables the Worker creates on first use).
The standard 9,710-medicine catalog is built into the app and not stored per pharmacy.

## 7. Integrations and external services

MTN MoMo and Airtel Money collections (cloud-side, callbacks verified by asking the network, 5-minute
reconciliation, `worker/payments.js`) · Africa's Talking SMS · Brevo email · Workers AI and optional Anthropic
(invoice/prescription reading, suggestions only, a person approves) · Cloudflare TURN and FCM for calls ·
Open-Meteo weather · URA EFRIS · Google Sheets via `=IMPORTDATA` of the daily stock CSV (`worker/dailystock.js`) ·
scheduled Excel report emails (`worker/reports.js`) · Capgo / own updater for live updates · ESC/POS printing
(`src/escpos.js`, `plugins/rxpos-printer`).
Secrets are listed by name in MAINTENANCE.md §1; none were read.

## 8. Tests, CI and operations

- 210 files in `tests/`: about 110 unit suites and 90 browser/API suites (v14–v98), run by `tests/run-all.mjs`
  against a throw-away local cloud, sharded in CI (`full-tests.yml`, reuses a pass by git tree).
  The last documented full runs: 1,267 passed / 7 environment failures (1.7.0); the 1 Dec audit made the "known 6"
  run with fakes.
- Workflows: build (Windows, Android, hub; release + deploy), full tests, nightly encrypted backup, weekly restore
  drill (throw-away cloud always; real latest off-site backup read-only when R2 is set), stock audit / repair,
  roles reset, cloud logs, invoice-reading evaluation, Android update check, window check.
- Benchmarks in docs/ARCHITECTURE.md §7 (Xeon 2.1 GHz × 4, headless Chromium; no real devices).

## 9. Where the brief's assumptions and the code differ

| Brief says or assumes | Code shows |
|---|---|
| React/Vite + Cloudflare + local-first sync (a lead) | Confirmed. Electron and Capacitor too. JavaScript, not TypeScript |
| SQLite on each device | IndexedDB, bucketed and AES-GCM sealed. SQLite was **evaluated and rejected in 1.6** (ARCHITECTURE.md §1). The cloud and hub do use SQLite (libSQL) |
| Exact decimal / integer minor units | Whole-unit numbers with explicit per-step rounding; exact for UGX at 0 decimals, not guaranteed above that |
| Training mode with a separate store and sync destination | Training sales are **never saved at all** (only a 20-line summary in `localStorage`); no store, no sync. Simpler and cannot leak, but differs from the brief |
| JBM cash accumulates within a month and resets monthly, like Pharmcare | Not in the repository. It lives in the owner's Daily/Weekly/Monthly workbooks, which this session cannot see |
| Flutter migration branch | Retired 25 Nov 2026, archived read-only. PRs #16 and #20 (Flutter) are still open and are obsolete |
| Offline concurrent sales must be reconciled visibly | Already done: both sales kept, negative stock, oversold alert, count |
| Mobile Money must not show success without confirmation | Already done: `confirmed` vs `manual`, receipt says which; payments with no sale shown to every till |
| Coordinator note: live app at 1.34.0 | `main` is at **1.35.0** (#124, audit fixes). Whether 1.35.0 is released was not checked against the live site |

## 10. Known gaps and risks found (existing app)

1. Refunds: partial returns exist (`src/returns.js`, v90 split returns); over-refund protection is by remaining
   quantity on the device and by the cloud's sale checks; a test of two devices refunding the same sale offline was
   not found.
2. Training mode keeps nothing, so it cannot leak, but is also not a test of the real save path.
3. Backup coverage: nightly backup covers the cloud; **device-only unsynced work is not in it** (only in the
   device's own 7 daily snapshots).
4. 17 Nov P2-8 still open: restoring one pharmacy changes the epoch for every pharmacy (all devices re-download).
5. Sync token in IndexedDB (sealed since 26 Nov), not OS secure storage on Android.
6. Real Windows/Android hardware, printers, scanners and drawers are not covered by automated tests.
7. 11 dependabot PRs open, some major (Capacitor 8, electron-builder 26, plugin-react 6 failed CI).
