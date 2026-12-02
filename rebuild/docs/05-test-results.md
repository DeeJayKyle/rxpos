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
