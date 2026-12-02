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
