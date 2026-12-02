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
