# Today's business rules, unchanged

These files are exact copies of the live app's pure rule modules (`src/*.js`): searching, packs, kits, GS1 barcodes,
expiry order, clinical safety, insurance, loyalty and vouchers, credit limits, discount limits, held sales, split
payments, VAT, returns, balances and document numbers. They have no screen or storage code.

The owner's instruction (2 Dec 2026): every feature and page must behave as it does in today's app. Using the same
rule code is the shortest safe way to guarantee that. `test/rules.test.ts` fails if any file here differs from
the live file by a single byte, so the two can never drift apart. To change a rule, change it in the live app first.
