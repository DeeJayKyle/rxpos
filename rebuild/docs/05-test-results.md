# Test results

Every run is recorded here: date, commit, command, environment, result. Kinds: **unit** (Node, no I/O),
**differential** (the rebuild's rules against the existing app's own modules, same inputs), later integration,
emulator and real-device runs, each named as such.

## 2 Dec 2026: Phase 3 start, domain core

Environment: Linux container, Node 22.23.5, TypeScript 5.6.3. No Windows, Android, printer or scanner.

| Command | Kind | Result |
|---|---|---|
| `npm run typecheck` (rebuild/) | strict TypeScript, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` | Clean |
| `npm test` (rebuild/) | 9 unit + 8 differential tests | **17 passed, 0 failed** |

What the differential tests compared (random but seeded, so reproducible):

| Rule | Against | Cases | Result |
|---|---|---|---|
| Permission keys and the 5 built-in roles | src/access.js | all 39 keys | Identical |
| Who may record each stock movement type | worker/policy.js MOVEMENT_RULES | all 14 types | Identical |
| Line total (price × qty − discount), UGX | src/money.js lineTotal | 20,000 | 19,977 identical; **23 differ by 1 UGX** (below) |
| VAT inclusive and exclusive (18, 16, 12.5, 5, 0 %) | src/money.js taxOf | 40,000 | Identical |
| Split-pack unit price | src/money.js unitPrice | 28,580 | Identical |
| FEFO batch allocation, incl. expired, empty and negative batches | src/fefo.js allocate | 5,000 shelves | Identical |
| Expiry traffic light | src/fefo.js expiryLevel | 801 days | Identical |

### Finding: the live app rounds some fractional-quantity lines 1 UGX low

On 23 of 20,000 random lines with a fractional quantity (e.g. 39.73 units at UGX 322,050 less a 1,325 discount) the
exact amount ends in exactly .50 shillings. The documented rule (src/money.js) is half away from zero, so it should
round up; the live app's binary floating point computes 12,795,046.4999… and rounds down. The rebuild's integer
arithmetic follows the rule. Effect: at most 1 UGX on some lines sold in part units; whole-unit sales are not
affected. Not changed in the live app (out of this rebuild's scope); listed for the owner.

Not yet tested: anything with storage, sync, screens or platforms (nothing of that is built).

## 2 Dec 2026: device database and the atomic sale

Environment as above; SQLite through Node's built-in `node:sqlite`. Unit and integration tests on that adapter only:
better-sqlite3 (Windows) and the Android plugin are not built yet.

| Command | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm test` | **28 passed, 0 failed** (17 earlier + 11 new in test/sale.test.ts) |

What the new tests prove:

| Check | Result |
|---|---|
| Migrations reach the current version, are idempotent, refuse a newer database | Pass |
| A sale stores sale, FEFO movements (earliest expiry first), receipt number R-MAI-03-000001 and 4 outbox ops under **one txn** | Pass |
| A failure injected at **each** of the sale's 8 writes in turn leaves no sale, no movement, no op and no used number | Pass (8 of 8) |
| The same sale id twice is recorded once | Pass |
| A committed sale and its outbox survive closing and reopening the database file | Pass |
| Refusals (no permission, discount without permission, empty basket, underpaid non-credit, wholesale without permission, no till number) store nothing | Pass |
| Expired batches skipped; selling one needs a reason and is audited | Pass |
| Selling more than the shelf holds keeps the sale, stock goes to −5 | Pass |
| Stock movements and the audit log cannot be updated or deleted (database triggers) | Pass |
| VAT exclusive 18 % on 3,500 → 630, total 4,130; inclusive → 534 inside 3,500 | Pass |
| **The live cloud's own write policy** (worker/policy.js `decide`, `movementSignOk`) accepts the rebuild's sale and movements from a cashier, accepts a re-send and refuses a changed total | Pass |

Not yet tested: a real crash of the process mid-transaction (simulated by failing writes), the Windows and Android
SQLite drivers, sync with the local cloud.

## 2 Dec 2026: offline sign-in, menu permissions and the app shell

| Command | Kind | Result |
|---|---|---|
| `npm run typecheck` | strict TypeScript incl. the React shell | Clean |
| `npm test` | unit, integration, differential | **39 passed, 0 failed** (28 earlier + 7 unlock + 4 menu) |
| `npm run test:browser` | headless Chromium (Playwright), built app | **14 of 14 checks passed** |

Offline sign-in and PIN (test/unlock.test.ts), same rules as src/offline.js, now in the device database:
nobody unlocks before an online sign-in on that device; 30-day window, renewed by each online sign-in; nothing is
queued for the cloud and no password or PIN is stored in plain text; **a person disabled in the synced staff list
cannot unlock by password or PIN**; two-step accounts need a device that passed two-step online; a PIN unlocks only
its own person and is removed after 5 wrong tries, leaving the password working.

Menu (test/nav.test.ts): all 54 pages of the live menu, **parsed from src/App.jsx**, are in the rebuild with the same
name, function key, permissions and feature switch; a cashier, the administrator, switched-off features and nobody
signed in each see the expected pages.

Browser (test/browser/shell.mjs, 1366×860 and 390×844 phone): cashier menu has POS but not Expenses or Settings; F2
opens the retail POS; an unbuilt page says "Not built yet"; a page outside the role is refused; the administrator sees
54 pages; offline status reads "Offline · 3 waiting"; training banner shows; axe WCAG 2 A/AA finds no violations on
the default light and dark themes; **colour contrast passes on all 33 light themes** (dark twins: only the default
one checked); phone has no sideways scrolling and the menu stays hidden until its button opens it; no console errors.
The first run failed contrast on 31 themes (menu text read from the wrong variable) and the phone-menu check; both
were fixed before this result.

## 2 Dec 2026: milestone 2, the app runs on a fictional pharmacy

What was run, in this environment (Node 22, Chromium via Playwright), on synthetic data only. No live cloud, pharmacy
or account was touched.

| Run | Result |
|---|---|
| `npm test` (unit, differential, sync against a throw-away copy of the cloud code, adapters, operations, app API) | **61 of 61 pass** |
| `npm run typecheck` (TypeScript strict) | clean |
| `npm run test:browser` (built app in Chromium, 50 checks) | **all pass** |

New since the last run:

- **Returns match the live rules line for line.** `test/ops.test.ts` makes a credit sale with a discount, returns it
  in three steps, and compares each credit note field by field with the live app's own `planReturn` and
  `returnRecord` (src/returns.js, imported read-only). The cloud's return check (`returnFindings`) finds nothing, the
  cloud's write policy accepts each one, and after the last step the sale nets to exactly zero and the stock is back.
- **Receiving, adjusting, counting, shifts, expenses** each write atomically under one txn, are accepted by the live
  write policy, and refuse a person without the permission while storing nothing.
- **Transactions nest** (savepoints): an inner failure undoes only the inner writes.
- **Demo pharmacy** (`src/app/demo.ts`): made through the real business operations; the same every time; never
  oversells; refuses to be made on a device that holds any other pharmacy.
- **Browser** (`test/browser/app.mjs`): the demo is made in the data worker (SQLite in WebAssembly on OPFS) in about
  1.3 s; a cashier's sale end to end with the keyboard (search, Enter, F9) gets a till receipt number; an
  out-of-stock medicine cannot be added; the sale is still there after a reload; a manager's delivery gets a GRN
  number; a return gets a CN number and its reason is in the audit log; axe finds no WCAG A/AA issue on 17 pages in
  a light theme and 4 in a dark one; on a phone the menu is hidden and nothing scrolls sideways; no console errors.

Bug found and fixed by these checks: the stock card query used `rowid` on a table without one; the page waited
forever instead of saying so. Query errors are now logged, so the browser check's "no console errors" catches them.

Not yet tested: search speed on the 51k-record set (A1), crash injection during a sale (A3), two devices returning
the same sale offline (A15), training mode, backup and restore, the Windows and Android builds.

## 2 Dec 2026: training mode, backups, migration rehearsal, encryption at rest, more pages

| Run | Result |
|---|---|
| `npm test` | **69 of 69 pass** |
| `npm run typecheck` | clean |
| `npm run test:browser` (60 checks) | **all pass** |

- **Training mode** opens a separate practice database (its own file), wiped when training stops. Browser check: a
  sale made in training is not in the pharmacy's sales afterwards (same count before and after).
- **Backups**: the whole pharmacy in the live app's own backup format, sealed with a passphrase (AES-GCM-256,
  PBKDF2-SHA-256 310,000 rounds). Nothing readable in the file; a wrong passphrase is refused. Restore goes only onto
  an empty device, in one transaction, and checks itself; an incomplete file stores nothing.
- **Migration rehearsal** (synthetic): a live-format backup of 50,306 records (2,000 medicines, 22,000 sales,
  24,000 movements, insurance claims, prescriptions) restored in 0.8 s; every table kept, including ones the new app
  does not show yet; stock per batch equal to the live sum of movements to the micro-unit; insured sales keep their
  insurance; two bad rows named in the report, not hidden.
- **Encryption at rest**: see ADR-0002. Reading is cached per key by sealed text, so pages stay fast (demo made and
  opened in 1.8 s in Chromium).
- **More pages**: Medicine List with add and edit, Quick Edit, Reorder & Dead Stock, Debtors and Creditors with
  payments (more than is owed is refused), Settings. Browser-checked with axe.

Not yet tested: Windows and Android builds and their key guards, a test cloud wired into the app, search speed on
the 51k set in the browser, crash injection during a sale, two devices returning one sale offline.

## 2 Dec 2026: first CI run with Windows and Android test builds

GitHub Actions, workflow `Rebuild (preview)` (.github/workflows/rebuild.yml), run 46935618334, on the rebuild branch:

| Job | Result |
|---|---|
| test: typecheck, 69 unit/differential/sync tests, browser checks in Chromium | pass |
| windows: Electron portable .exe, unsigned, app id io.github.rxpos.next | pass (artifact 94 MB) |
| android: Capacitor debug .apk, app id io.github.rxpos.next | pass (artifact 4.9 MB) |

The builds are test artifacts only: kept 14 days, never published, released or signed, and with their own app id so
they cannot install over the live RxPOS. Not yet done: running the .exe and .apk on a real Windows PC and Android
phone (I have neither here); the Android Keystore key guard (Android uses the WebView's non-extractable key for now).

## 2 Dec 2026: the app connected to a test cloud

The app can now connect a device to a pharmacy on a test cloud and sync (src/app/cloud.ts, the data worker, the
sign-in screens). The preview refuses any address other than http://localhost or http://127.0.0.1: in the code, in
the page's Content-Security-Policy and in the tests. It has never been pointed at the live cloud.

| Check | Result |
|---|---|
| typecheck | pass |
| `npm test`: 91 tests (5 new in test/cloud.test.ts against the live cloud code on throw-away files) | pass |
| browser checks in Chromium, including the new test-cloud run: connect, live address refused, a new client reaches the cloud by itself, status "Synced", sign out, reload, wrong password refused by the cloud, sign in again, data kept, back to the demo | pass |

New tests cover: only local test clouds; connect (till number, staff downloaded, the pass kept sealed); online then
offline sign-in, a wrong password online is final (no offline fallback), unknown and 31-day-old sign-ins refused
offline; a device belongs to one pharmacy; an expired pass asks to sign in again and keeps the outbox.

Known limit: sync uses the pass of the last person who signed in with the internet. Someone who signs in offline
syncs under that pass until they sign in online; the cloud still checks every change against that pass's role.
