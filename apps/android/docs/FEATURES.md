# What the new app must do

Made by `node apps/android/tool/make-features.mjs` from today's code; don't edit it. States are in `features-state.json`.

**1005 items:** TODO 594 · BUILT 373 · PROVED 27 · NEEDS DEVICE 10 · OWNER STEP 0 · CLOUD CHANGE 1

## The owner's areas (section 8)

| Id | What the user sees | The rule | Who | Offline | Source | Today's test | State |
|---|---|---|---|---|---|---|---|
| `till/retail-till` | Till: Retail till |  | pos.sell | yes | src/pages/POS.tsx | bench.mjs, catalog-test.mjs | BUILT: see page:/pos |
| `till/wholesale-till` | Till: Wholesale till |  | pos.wholesale | yes | src/pages/POS.tsx | v50-packs.mjs | BUILT: see page:/pos/wholesale |
| `till/search` | Till: Search | Medicine search for the POS: every word typed must appear somewhere in the medicine's brand, generic name, form, category, strength or barcode. Matching ignores case, accents, punctuation and… | pos.sell | yes | src/search.ts | unit-medmerge.mjs, unit-search-index.mjs | BUILT: a barcode that matches nothing is never guessed: flutter test test/till: 13 passed (30 Dec 2026) |
| `till/favourites-and-quick-picks` | Till: Favourites and quick picks |  | pos.sell | yes | src/pages/POS.tsx | bench.mjs, catalog-test.mjs | BUILT: test/widgets/app_flow_test.dart (POS parity: favourites) |
| `till/camera-scanning` | Till: Camera scanning | Barcode scanning with the device camera (phones, tablets, laptop webcams): no USB scanner needed. Uses the browser's own BarcodeDetector where it exists (Chrome on Android) and otherwise the… | pos.sell | yes | src/camscan.tsx | bench.mjs, catalog-test.mjs | NEEDS DEVICE: works in tests with a stand-in camera (test/scan); a real camera: DEVICE_TESTS.md |
| `till/external-scanners` | Till: External scanners |  | pos.sell | yes | src/pages/POS.tsx | bench.mjs, catalog-test.mjs | NEEDS DEVICE: a scan with no box chosen, never over a dialog (test/scan); a real Bluetooth or USB scanner: DEVICE_TESTS.md |
| `till/gs1-codes` | Till: GS1 codes | GS1 codes on medicine packs (workplan step 21): the 2D DataMatrix on a box carries the product number (GTIN, AI 01), the expiry (AI 17, YYMMDD), the batch (AI 10) and often a serial number (AI… | pos.sell | yes | src/gs1.ts | unit-gs1.mjs, v65-gs1.mjs | BUILT: the batch on the pack is sold, an expired pack refused; test/scan and test/widgets/app_flow_test.dart |
| `till/held-sales-printed-slips-with-codes` | Till: Held sales, printed slips with codes | Drafts (1.7): held sales and unfinished deliveries, kept as synced records in the `drafts` table so they belong to a person and a branch rather than to one computer: they follow the person to… | pos.sell | yes | src/drafts.ts | unit-shop-window.mjs, bench.mjs | BUILT: one's own, named, none lost; a slip's code opens it at any till of the branch: flutter test test/features/momo_recovery_test.dart: 6 passed (30 Dec 2026) |
| `till/kits` | Till: Kits | Kits (1.10.0): a kit is a RECIPE sold from its components' stock, not stock of its own. It is a `products` record with a `kit` field and no movements: kit: { items: [{ productId, qty } \| {… | inventory.view | yes | src/kits.ts | contrast-test.mjs, unit-kits.mjs | BUILT: test/features/kit_sale_test.dart; cases/stock.json, cases/counter.json; a kit rung, ticked and charged in test/widgets/app_flow_test.dart |
| `till/packs-and-selling-units` | Till: Packs and selling units | Packs (strip, box, bottle…): stock is always counted in the medicine's smallest unit; a pack is a number of them. Settings → Receipts & stock decides what a line starts as (each line can still be… | pos.sell | yes | src/packs.ts | unit-packs.mjs, bench.mjs | BUILT: starting unit, sold only by pack: flutter test test/till: 13 passed (30 Dec 2026) |
| `till/batch-choice-and-split-first-expiry-first-out` | Till: Batch choice and split (first expiry first out) | First-expiry-first-out stock allocation (pure, unit-tested — review Phase 1.6/1.8). | pos.sell | yes | src/fefo.ts | unit-clinical.mjs, unit-fefo.mjs | BUILT: test/till/payments_test.dart and the shared FEFO cases |
| `till/expired-stock-override-with-a-reason` | Till: Expired-stock override with a reason | First-expiry-first-out stock allocation (pure, unit-tested — review Phase 1.6/1.8). | pos.sell | yes | src/fefo.ts | unit-clinical.mjs, unit-fefo.mjs | BUILT: asked when a pack would need expired stock; reason of 3 letters or more |
| `till/clearance-offers` | Till: Clearance offers | Short-expiry clearance (23 Dec 2026, Settings → Stock controls, off until switched on): when what a sale line takes expires within the chosen days, the till suggests the chosen discount. It only… | pos.sell | yes | src/clearance.ts | unit-batches.mjs, bench.mjs | BUILT: test/till/payments_test.dart |
| `till/discounts-and-limits` | Till: Discounts and limits | Money math for RxPOS (review Phase 1.5). Amounts are whole currency units. Ugandan shillings have no minor unit in day-to-day use, so the pharmacy's `decimals` setting (default 0) sets the… | pos.sell | yes | src/money.ts | unit-money.mjs, bench.mjs | BUILT: test/till/checks_test.dart (the role's limit); cases/money.json, cases/access.json |
| `till/allergy-and-interaction-warnings` | Till: Allergy and interaction warnings | Live clinical safety check of a sale (the pill above the cart): the customer's recorded allergies, the same medicine or class twice, and a short list of well-established, clinically important… | pos.sell | yes | src/clinical.ts | unit-clinical.mjs, bench.mjs | PROVED: a major warning needs a reason, kept in the audit log: flutter test test/till: 13 passed (30 Dec 2026) |
| `till/prescriptions-at-the-till` | Till: Prescriptions at the till | Pure rules for prescription refills and refill reminders (security review 0.8). refillsAllowed is the number of refills a prescription permits; an unset/0 value means NONE (not unlimited). | prescriptions | yes | src/rxrules.ts | unit-rxrules.mjs, unit-short-menu.mjs | BUILT: test/till/checks_test.dart; the refills page comes in Stage 6 |
| `till/controlled-drugs-at-the-till` | Till: Controlled drugs at the till | Drug classes for sorting, grouping and shelving (step 26, copied from the Flutter app's core/rules/drug_class.dart, the same rules: tool/parity checks both give the same class): the… | pos.sell | yes | src/drugclass.ts | bench.mjs, catalog-test.mjs | BUILT: test/till/checks_test.dart: today's required fields, asked once, never kept for the next customer |
| `till/credit-limits` | Till: Credit limits | Credit limits (review 2.2, workplan step 8). Same rule as rxpos_flutter/lib/features/sales_pos/domain/cart.dart overLimit: a credit sale may not take a client over their limit without a reason.… | pos.sell | yes | src/credit.ts | unit-anomalies.mjs, bench.mjs | BUILT: test/till/checks_test.dart; cases/counter.json overLimit, 300 cases |
| `till/insurers-and-co-pay` | Till: Insurers and co-pay | Insurance (workplan step 22). An insurer (e.g. an HMO) has schemes; each scheme says what the patient pays at the till (the co-pay: a percentage of the sale, a fixed amount, whichever is more) and… | customers or finance | yes | src/insurance.ts | unit-balances.mjs, unit-insurance.mjs | BUILT: test/widgets/app_flow_test.dart (step 22); cases/cash.json copayOf, cases/counter.json; the Insurers page comes in Stage 6 |
| `till/loyalty-points` | Till: Loyalty points | Loyalty points and vouchers (29 Nov 2026, from the ugapos.com / poscream.com review; the owner's pick). Points: a registered client (never the walk-in) earns points on what they pay, `spend`… | vouchers or settings.manage | yes | src/loyalty.ts | unit-loyalty.mjs, v97-loyalty.mjs | BUILT: test/till/payments_test.dart, test/loyalty |
| `till/vouchers` | Till: Vouchers | Loyalty points and vouchers (29 Nov 2026, from the ugapos.com / poscream.com review; the owner's pick). Points: a registered client (never the walk-in) earns points on what they pay, `spend`… | vouchers or settings.manage | yes | src/loyalty.ts | unit-loyalty.mjs, v97-loyalty.mjs | BUILT: test/till/payments_test.dart, test/loyalty |
| `till/split-payments` | Till: Split payments | How a sale was paid (Nov 2026 audit item 5: split tender). Used by the React app and the cloud (worker/). A sale paid one way keeps `payment` (the method's name) and `paid` (what was taken now;… | pos.sell | yes | src/tenders.ts | unit-efris.mjs, unit-split-returns.mjs | BUILT: test/till/payments_test.dart |
| `till/mobile-money-requests-and-payments-with-no-sale` | Till: Mobile Money requests, and payments with no sale | Calls to the RxPOS cloud (Cloudflare Worker) for things that need the internet: staff sign-in, Mobile Money payment requests and SMS. Sync itself lives in sync.js. | pos.sell | no | src/cloud.ts | unit-person-guard.mjs, bench.mjs | BUILT: against a pretend cloud, no real network: flutter test test/features/momo_recovery_test.dart: 6 passed (30 Dec 2026) |
| `till/proformas` | Till: Proformas |  | proformas | yes | src/pages/Proformas.tsx | v112-tidy-pages.mjs | BUILT: asks first; More or F10 |
| `till/refunds-and-part-returns` | Till: Refunds and part returns | Returning part of a sale (Nov 2026 audit item 6: partial refunds). Used by the React app and the cloud (worker/). A whole sale is still refunded as before (its status becomes "refunded"). A return… | sales.view or pos.sell or pos.wholesale | yes | src/returns.ts | unit-efris.mjs, unit-loyalty.mjs | PROVED: flutter test test/features/returns_flow_test.dart test/sales_history: 14 passed (30 Dec 2026) |
| `till/edited-sales` | Till: Edited sales |  | sales.view or pos.sell or pos.wholesale | yes | src/pages/Sales.tsx | bench.mjs, perf-speed.mjs | PROVED: flutter test test/features/sales_history_test.dart test/features/returns_flow_test.dart: 17 passed (30 Dec 2026) |
| `till/cashier-desk` | Till: Cashier desk | Cashier desk (25 Dec 2026, the owner's request): the dispenser rings up the medicines and sends the sale to the cashier with a token number; only someone who may "Accept payments" takes the money;… | pos.sell or pos.wholesale or pos.pay | yes | src/cashierdesk.ts | unit-cashier-desk.mjs, v106-cashier-desk.mjs | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `till/home-deliveries` | Till: Home deliveries | Home deliveries (1.56): a sale taken to the customer. Off until the pharmacy switches it on (Settings → Quick switches). homeDeliveries: { id, date, branchId, saleId, saleNumber, customerId,… | pos.sell or pos.wholesale or pos.pay | yes | src/homedelivery.ts | unit-1-56.mjs, v110-clients-branches.mjs | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `till/missed-sales` | Till: Missed sales | "Asked for, we had none" (27 Nov 2026, from the SmarterPOS review). Reorder only sees what sold; a customer turned away because a medicine was out of stock (or never stocked) leaves no trace. The… | pos.sell | yes | src/missed.ts | unit-shop-window.mjs, bench.mjs | BUILT: noted at the till: flutter test test/till: 13 passed (30 Dec 2026); the figures on Reorder come in Stage 5 |
| `till/keyboard-shortcuts-on-tablets` | Till: Keyboard shortcuts on tablets | The keyboard map (the owner's request, 2026-11-10: "map keyboard shortcuts"). Every shortcut of the app is an action with a default key; a person can change any of them for this device (This… | everyone | yes | src/keymap.ts | unit-short-menu.mjs, v103-speed.mjs | BUILT: F2, F3, F9, F10, Alt keys, arrows and "/" |
| `cash-and-tax/shifts` | Cash and tax: Shifts | Starting a shift and finding one's open shift: the Shifts page and the questions on signing in and out (App.jsx). | shifts | yes | src/shiftstart.ts | v88-owner-rules.mjs, unit-short-menu.mjs | BUILT: test/shifts/shifts_screen_test.dart |
| `cash-and-tax/no-sale-outside-a-shift` | Cash and tax: No sale outside a shift | Starting a shift and finding one's open shift: the Shifts page and the questions on signing in and out (App.jsx). | shifts | yes | src/shiftstart.ts | v88-owner-rules.mjs, unit-short-menu.mjs | BUILT: test/till/till_test.dart; the shift questions: test/widgets/app_flow_test.dart |
| `cash-and-tax/blind-cash-up` | Cash and tax: Blind cash-up | Mobile money at cash-up (23 Dec 2026): when a shift closes, the cashier types the MTN MoMo and Airtel Money totals from the till's phones, the same way the cash is counted: before seeing what the… | shifts | yes | src/cashup.ts | unit-cashup.mjs, unit-short-menu.mjs | BUILT: test/shifts/shifts_screen_test.dart |
| `cash-and-tax/cash-in-and-out` | Cash and tax: Cash in and out | Cash in the till drawer (Nov 2026 audit item 7). What a drawer should hold at cash-up was the float plus cash sales less cash refunds; cash that came in or went out for anything else made an… | shifts | yes | src/cashmoves.ts | unit-1-57.mjs, unit-split-returns.mjs | BUILT: test/shifts/shifts_screen_test.dart |
| `cash-and-tax/move-cash-to-the-safe` | Cash and tax: Move cash to the safe | Cash in the till drawer (Nov 2026 audit item 7). What a drawer should hold at cash-up was the float plus cash sales less cash refunds; cash that came in or went out for anything else made an… | shifts | yes | src/cashmoves.ts | unit-1-57.mjs, unit-split-returns.mjs | BUILT: test/shifts/shifts_screen_test.dart |
| `cash-and-tax/shift-notes` | Cash and tax: Shift notes | Notes between shifts (1.57): a line left on a shift for whoever comes next ("call the supplier about insulin"). It is kept on the shift itself (`handover`, `handoverAt`), and shown to the next… | shifts | yes | src/shiftnotes.ts | unit-1-57.mjs, unit-short-menu.mjs | BUILT: test/shifts/shifts_screen_test.dart |
| `cash-and-tax/shift-and-day-reports` | Cash and tax: Shift and day reports | Shift reports (11 Dec 2026, the owner: "after closing the shift, allow for auto generation of shift report that the user can view, download, print and access anytime. But the dispenser can't edit… | shifts | yes | src/shiftreport.ts | unit-cashup.mjs, unit-shift-reports.mjs | BUILT: test/shifts/shifts_screen_test.dart |
| `cash-and-tax/day-close` | Cash and tax: Day close | Closing a day (workplan step 18). An admin or manager closes a day for a branch; after that its money and stock records can't be changed or deleted from any device (the cloud refuses it). Owner's… | shifts | yes | src/dayclose.ts | unit-1-57.mjs, unit-split-returns.mjs | BUILT: test/shifts/shifts_screen_test.dart |
| `cash-and-tax/month-lock` | Cash and tax: Month lock | Closing a day (workplan step 18). An admin or manager closes a day for a branch; after that its money and stock records can't be changed or deleted from any device (the cloud refuses it). Owner's… | shifts | yes | src/dayclose.ts | unit-1-57.mjs, unit-split-returns.mjs | BUILT: test/shifts/shifts_screen_test.dart |
| `cash-and-tax/vat-per-item` | Cash and tax: VAT per item | VAT per item (Uganda, Nov 2026 audit): one rate on the whole sale over-charged VAT on medicines, most of which are exempt, while sundries (cosmetics, supplements, devices…) carry the standard… | pos.sell | yes | src/tax.ts | unit-efris.mjs, unit-loyalty.mjs | BUILT: cases tax and receipt; test/reports/vat_screens_test.dart |
| `cash-and-tax/efris-receipts-and-credit-notes-written-by-the-cloud-only` | Cash and tax: EFRIS receipts and credit notes (written by the cloud only) | URA EFRIS (Electronic Fiscal Receipting and Invoicing System): what a sale or a refund is in EFRIS's own words. Pure functions shared by the app (the receipt, the queue that fiscalises sales) and… | sales.view or pos.sell or pos.wholesale | no | src/efris.ts | unit-efris.mjs, unit-loyalty.mjs | BUILT: test/efris; cases/efris.json, receipt.json; the cloud is a pretend one, real URA keys are the owner's |
| `stock/built-in-medicine-catalogue` | Stock: Built-in medicine catalogue |  | inventory.view | yes | src/store.tsx | unit-balances.mjs, unit-csv.mjs | BUILT: test/data/record_store_test.dart, test/inventory/medicines_store_test.dart |
| `stock/import-from-csv-and-excel` | Stock: Import from CSV and Excel | Columns RxPOS understands, with the header names people commonly use for them | medicines.manage | yes | src/pages/Import.tsx | - | BUILT: test/features/stock_pages_test.dart, test/features/import_test.dart |
| `stock/formulations` | Stock: Formulations |  | medicines.manage | yes | src/pages/Inventory.tsx | screen-fit.mjs, v69-controls.mjs | BUILT: the page, as today |
| `stock/add-stock` | Stock: Add Stock |  | stock.receive | yes | src/pages/Purchases.tsx | unit-pharmacyrules.mjs, perf-speed.mjs | BUILT: every rule of the page as today; cases/delivery.json (2,301 cases) and test/stock |
| `stock/invoice-scanning` | Stock: Invoice scanning | Scanning a supplier invoice into Add Stock: photo or PDF → pages as images → two AI models read each page independently in the cloud and are cross-checked (worker/invoiceread.ts) → lines matched… | stock.receive | no | src/invoiceScan.ts | perf-speed.mjs, ui-tour.mjs | BUILT: lines matched, learned names, pack guess, suggestions, each line checked, drafts carried on; reading a real invoice needs the cloud's AI: LIVE_TEST.md |
| `stock/delivery-checks` | Stock: Delivery checks | What Add Stock shows before a delivery is received (the owner's request, 2026-11-22): a summary of the delivery and the things worth a second look, so mistakes are caught before stock and money… | stock.receive | yes | src/deliverychecks.ts | review.mjs, unit-delivery-checks.mjs | BUILT: cases/delivery.json (2,301 cases) and test/stock |
| `stock/delivery-check-by-scan` | Stock: Delivery check by scan | G2 (1.13): check a delivery by scanning each pack. Pure, so it is unit-tested (tests/unit-deliverycheck.mjs) and the Flutter app does the same (lib/features/stock/domain/delivery_check.dart).… | stock.receive | yes | src/deliverycheck.ts | unit-deliverycheck.mjs, perf-speed.mjs | BUILT: counts, extra packs and what is still to scan; cases/delivery.json (2,301 cases) and test/stock |
| `stock/purchase-history-and-corrections` | Stock: Purchase history and corrections | Add Stock's invoice-line rules, moved out of pages/Purchases.tsx: what a new medicine is sold by, a line's unit cost, cost of one selling unit and line total, and how an edit to quantity, cost,… | stock.receive | yes | src/purchaselines.ts | unit-pharmacyrules.mjs, v109-delivery-put-back.mjs | BUILT: test/purchases/purchase_history_test.dart, shared cases (putback) |
| `stock/deliveries-without-their-stock-lines` | Stock: Deliveries without their stock lines | A delivery whose stock never went in (Pharmcare, 11 Dec 2026): GRN-MAI-05-000008 and -000009 reached the cloud as delivery records, but none of their Purchase stock lines, batches, costs or "Stock… | stock.receive | part | src/deliverystock.ts | unit-1-57.mjs, unit-delivery-stock.mjs | BUILT: shared cases (deliveriesMissing), slice 5.3 |
| `stock/prices-and-rounding` | Stock: Prices and rounding | Money math for RxPOS (review Phase 1.5). Amounts are whole currency units. Ugandan shillings have no minor unit in day-to-day use, so the pharmacy's `decimals` setting (default 0) sets the… | medicines.manage or prices.edit or costs.edit | yes | src/money.ts | unit-money.mjs, v113-checks-and-locks.mjs | BUILT: medicine form, stock editor and Edit prices; Add Stock follows in 2.7b, the settings fields in Stage 7 |
| `stock/price-changes` | Stock: Price changes | Price change history (1.57): one `priceChanges` record per price that changes on a medicine: who, when, from what to what, and on which page. Every change of a saved medicine is seen in one place… | reports or reports.lines | yes | src/pricelog.ts | unit-1-57.mjs, bench.mjs | BUILT: test/inventory/medicines_store_test.dart, test/suppliers/suppliers_test.dart |
| `stock/stock-counts` | Stock: Stock counts | Stock controls (stock review of 27 Nov 2026). Sales were taking stock out exactly right; what lost stock was the corrections: counts, adjustments, inventory edits and write-offs (about 7% of the… | stock.count or stock.adjust | yes | src/stockcontrol.ts | unit-batches.mjs, unit-roles-review.mjs | BUILT: as today: live differences, recount, approval, mini count, blind files; cases/counts.json (599 cases) and test/inventory/stock_count_page_test.dart |
| `stock/mini-counts` | Stock: Mini counts | The daily mini stock count (1.57): about ten medicines a day, chosen by the app, counted by a person. Fast sellers and costly stock come first, and a medicine counted lately waits its turn, so… | stock.count or stock.adjust | yes | src/minicount.ts | unit-1-57.mjs, ui-tour.mjs | BUILT: as today: live differences, recount, approval, mini count, blind files; cases/counts.json (599 cases) and test/inventory/stock_count_page_test.dart |
| `stock/counts-on-several-devices` | Stock: Counts on several devices | Stock controls (stock review of 27 Nov 2026). Sales were taking stock out exactly right; what lost stock was the corrections: counts, adjustments, inventory edits and write-offs (about 7% of the… | stock.count or stock.adjust | part | src/stockcontrol.ts | unit-batches.mjs, unit-roles-review.mjs | BUILT: as today: live differences, recount, approval, mini count, blind files; cases/counts.json (599 cases) and test/inventory/stock_count_page_test.dart |
| `stock/reasons-and-manager-approval` | Stock: Reasons and manager approval | Stock controls (stock review of 27 Nov 2026). Sales were taking stock out exactly right; what lost stock was the corrections: counts, adjustments, inventory edits and write-offs (about 7% of the… | stock.count or stock.adjust | yes | src/stockcontrol.ts | unit-batches.mjs, unit-roles-review.mjs | BUILT: as today: live differences, recount, approval, mini count, blind files; cases/counts.json (599 cases) and test/inventory/stock_count_page_test.dart |
| `stock/expiry` | Stock: Expiry | Expiring and expired stock (split out, 2026-12; code unchanged) | inventory.view | yes | src/pages/Expiry.tsx | perf-speed.mjs, ui-fit.mjs | BUILT: test/features/expiry_page_test.dart, shared cases (insight) |
| `stock/recalls` | Stock: Recalls | Batch recall (2026-12 audit, fault 1): who bought from a batch. Pure, so it can be tested. | inventory.view | yes | src/recall.ts | unit-audit-2026-12.mjs, v108-audit-fixes.mjs | BUILT: test/branches/conflicts_recall_test.dart, shared cases (buying) |
| `stock/stock-card` | Stock: Stock card | Stock Card: every movement of one medicine, with its running balance (split out, 2026-12; code unchanged) | inventory.view | yes | src/pages/StockCard.tsx | unit-scrub.mjs, v108-audit-fixes.mjs | BUILT: as the page |
| `stock/shelves` | Stock: Shelves | Shelves (step 26, copied from the Flutter app's features/inventory/presentation/shelves_screen.dart): which medicines sit on which shelf, so they are quick to find when dispensing (the shelf shows… | inventory.view | yes | src/pages/Shelves.tsx | v70-from-flutter.mjs, v85-pages.mjs | BUILT: test/features/stock_pages_test.dart |
| `stock/labels` | Stock: Labels |  | medicines.manage | yes | src/pages/Labels.tsx | - | BUILT: test/features/stock_pages_test.dart |
| `stock/kits-in-stock` | Stock: Kits in stock | Kits (1.10.0): a kit is a RECIPE sold from its components' stock, not stock of its own. It is a `products` record with a `kit` field and no movements: kit: { items: [{ productId, qty } \| {… | inventory.view | yes | src/kits.ts | contrast-test.mjs, unit-kits.mjs | BUILT: test/features/stock_pages_test.dart |
| `stock/oversold-batches` | Stock: Oversold batches | Sold more than was there (27 Nov 2026, from the SmarterPOS review): two devices that sell offline can each sell the last packs of the same batch. Each device saw stock, so each sale went through;… | inventory.view | yes | src/oversold.ts | unit-shop-window.mjs, bench.mjs | BUILT: test/branches/conflicts_recall_test.dart, shared cases (buying) |
| `stock/unit-of-issue` | Stock: Unit of issue | Packs (strip, box, bottle…): stock is always counted in the medicine's smallest unit; a pack is a number of them. Settings → Receipts & stock decides what a line starts as (each line can still be… | inventory.view | yes | src/packs.ts | unit-packs.mjs, catalog-test.mjs | BUILT: selling units and changing the unit, rules proved by shared cases: `flutter test test/inventory` |
| `buying/suppliers` | Buying: Suppliers |  | suppliers | yes | src/pages/People.tsx | v112-tidy-pages.mjs, v69-controls.mjs | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `buying/supplier-scores-and-price-comparison` | Buying: Supplier scores and price comparison | Supplier scorecard (1.57, Reports → Money → Suppliers): for each supplier, how long an order takes to arrive, what came short against the order, and how its prices moved. Worked out from orders… | suppliers | yes | src/supplierscore.ts | unit-1-57.mjs, v112-tidy-pages.mjs | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `buying/reorder` | Buying: Reorder | Automatic reorder levels from real consumption: reorder level = average daily sales over the period × (supplier lead time + safety days) Only medicines that sold in the period are changed. Offered… | stock.receive | yes | src/reorder.ts | v112-tidy-pages.mjs, v16.mjs | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `buying/dead-stock` | Buying: Dead stock | Dead stock (Reorder → Dead stock): in stock, and neither sold nor delivered for `days` days. 2026-12 audit: a medicine with no sale at all used to count as dead even when it came yesterday; it now… | stock.receive | yes | src/deadstock.ts | unit-audit-2026-12.mjs, v112-tidy-pages.mjs | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `buying/order-requests-and-approval` | Buying: Order requests and approval |  | stock.receive | yes | src/pages/Reorder.tsx | v112-tidy-pages.mjs, v16.mjs | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `buying/purchase-orders` | Buying: Purchase orders | Planning purchase orders from reorder suggestions (Reorder page). Pure helpers, so the page and the tests agree. Nothing here changes stock, prices or orders; the page shows the plan and asks… | stock.receive | yes | src/poPlan.ts | unit-poplan.mjs, v112-tidy-pages.mjs | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `buying/returns-and-credit-notes` | Buying: Returns and credit notes |  | stock.receive or stock.adjust | yes | src/pages/Returns.tsx | v112-tidy-pages.mjs, v18.mjs | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `branches/transfers` | Branches: Transfers |  | transfers | yes | src/pages/Branches.tsx | v110-clients-branches.mjs, v113-checks-and-locks.mjs | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `branches/stock-requests` | Branches: Stock requests | A branch asking another for stock (1.56). A request is a transfer that has not left yet: the same `transfers` record, status Requested → In transit (approved and sent, now with its batches) →… | transfers | yes | src/branchrequests.ts | unit-1-56.mjs, v110-clients-branches.mjs | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `branches/move-stock-before-it-expires` | Branches: Move stock before it expires | Stock that will expire on this branch's shelf but would sell at another (1.57, Stock Transfers). A suggestion only: a person opens the transfer, changes it and sends it. Pure. | transfers | yes | src/branchexpiry.ts | unit-1-57.mjs, v110-clients-branches.mjs | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `branches/own-hours-prices-and-alert-levels` | Branches: Own hours, prices and alert levels |  | branches.view | yes | src/branchrules.ts | unit-branch-rules.mjs, unit-roles-review.mjs | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `branches/comparison` | Branches: Comparison | Branches side by side for a period (1.57, Reports → Sales → Compare branches): sales, profit, expenses and stock losses. Pure. | reports or reports.lines | yes | src/branchcompare.ts | unit-1-57.mjs, bench.mjs | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `branches/all-branches-on-one-screen` | Branches: All branches on one screen |  | branches.view | yes | src/pages/Branches.tsx | v100-branch-rules.mjs, v110-clients-branches.mjs | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `people-and-clinical/customers` | People and clinical: Customers |  | customers | yes | src/pages/People.tsx | perf-speed.mjs, unit-landing.mjs | BUILT: test/features/people_clinical_test.dart, cases/custmerge.json |
| `people-and-clinical/merging-customers` | People and clinical: Merging customers | One person saved twice (1.56): their records are joined by a link, never by rewriting history. The record that goes away keeps `mergedInto: <the kept one's id>`; every screen then reads its sales,… | customers | yes | src/custmerge.ts | unit-1-56.mjs, perf-speed.mjs | BUILT: test/features/people_clinical_test.dart, cases/custmerge.json |
| `people-and-clinical/statements` | People and clinical: Statements |  | customers | yes | src/pages/People.tsx | perf-speed.mjs, unit-landing.mjs | BUILT: DECISIONS.md: Customers, Debtors and Sales History, as today |
| `people-and-clinical/prescriptions-and-refills` | People and clinical: Prescriptions and refills | Pure rules for prescription refills and refill reminders (security review 0.8). refillsAllowed is the number of refills a prescription permits; an unset/0 value means NONE (not unlimited). | prescriptions | yes | src/rxrules.ts | unit-rxrules.mjs, unit-short-menu.mjs | BUILT: test/features/people_clinical_test.dart, cases/custmerge.json |
| `people-and-clinical/scanning-prescriptions` | People and clinical: Scanning prescriptions |  | prescriptions or pos.sell | no | src/pages/Scan.tsx | unit-short-menu.mjs, v15.mjs | BUILT: staff_messages_test.dart |
| `people-and-clinical/controlled-drugs-register` | People and clinical: Controlled drugs register |  | inventory.view | yes | src/pages/Controlled.tsx | v108-audit-fixes.mjs, v18.mjs | BUILT: test/branches/conflicts_recall_test.dart, shared cases (buying) |
| `people-and-clinical/drug-information` | People and clinical: Drug information | Drug label lookup (openFDA, public domain) for the Drug Information page and the POS panel. Fast: one request that searches generic, substance and brand names at once (instead of up to three in a… | everyone | part | src/druglabel.ts | unit-druglabel.mjs, v34-workspace.mjs | BUILT: payroll_page_test.dart |
| `people-and-clinical/quiz` | People and clinical: Quiz |  | everyone | part | src/pages/Quiz.tsx | v15.mjs | BUILT: payroll_page_test.dart |
| `people-and-clinical/reminders` | People and clinical: Reminders |  | reminders | yes | src/pages/Reminders.tsx | - | BUILT: staff_messages_test.dart |
| `people-and-clinical/messages-and-sms` | People and clinical: Messages and SMS |  | reminders | no | src/pages/Messages.tsx | v15.mjs | BUILT: staff_messages_test.dart |
| `people-and-clinical/staff` | People and clinical: Staff |  | users.manage | part | src/pages/Users.tsx | owner-main-login.mjs, v106-cashier-desk.mjs | BUILT: staff_messages_test.dart |
| `people-and-clinical/roles` | People and clinical: Roles | Roles, permissions and feature switches. A user's role (e.g. "dispenser") maps to a list of permission keys. Admin always has everything. Roles review (30 Nov 2026, the owner's choices): every… | users.manage | yes | src/access.ts | unit-anomalies.mjs, unit-cashier-desk.mjs | BUILT: staff_messages_test.dart |
| `people-and-clinical/payroll-attendance-and-advances` | People and clinical: Payroll, attendance and advances | Payroll & HR rules (step 26, copied from the Flutter app's features/payroll/domain/payroll.dart; both are checked against tests/payroll-cases.json): Uganda PAYE and NSSF, a person's pay for a… | payroll | yes | src/payroll.ts | unit-payroll.mjs, unit-short-menu.mjs | BUILT: payroll_page_test.dart; payroll_cases_test.dart |
| `money-and-reports/expenses` | Money and reports: Expenses |  | finance | yes | src/pages/Finance.tsx | unit-side-menu.mjs, v103-speed.mjs | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `money-and-reports/banks-deposits-and-withdrawals` | Money and reports: Banks, deposits and withdrawals |  | finance | yes | src/pages/Finance.tsx | - | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `money-and-reports/loans` | Money and reports: Loans |  | finance | yes | src/pages/Finance.tsx | unit-short-menu.mjs, v111-side-menu.mjs | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `money-and-reports/debtors` | Money and reports: Debtors |  | finance | yes | src/pages/Finance.tsx | v108-audit-fixes.mjs, v66-insurance.mjs | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `money-and-reports/creditors` | Money and reports: Creditors |  | finance | yes | src/pages/Finance.tsx | - | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `money-and-reports/cash-book-and-statement-matching` | Money and reports: Cash book and statement matching | Money ledger derived from the records: every inflow/outflow with the account it hit. Accounts are the `banks` table; "cash-drawer" (Cash at hand) is the default. | finance | yes | src/finance.ts | unit-balances.mjs, unit-split-returns.mjs | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `money-and-reports/every-report-in-today-s-app` | Money and reports: Every report in today's app |  | reports or reports.lines | yes | src/pages/Reports.tsx | bench.mjs, perf-speed.mjs | PROVED: flutter test test/cases test/features/reports_page_test.dart: all 17 reports, 342 cases match |
| `money-and-reports/income-statement-balance-sheet-cash-flow` | Money and reports: Income statement, balance sheet, cash flow | Money ledger derived from the records: every inflow/outflow with the account it hit. Accounts are the `banks` table; "cash-drawer" (Cash at hand) is the default. | reports or reports.lines | yes | src/finance.ts | unit-balances.mjs, unit-split-returns.mjs | PROVED: node tool/gate-stage2.mjs: today's app and this one show the same figures |
| `money-and-reports/exports-to-pdf-and-csv` | Money and reports: Exports to PDF and CSV | PDF downloads: receipts and reports. jsPDF + jspdf-autotable (MIT), loaded only when someone asks for a PDF. Web / Windows: the file downloads. Android: it is saved and the share sheet opens… | reports or reports.lines | yes | src/pdf.ts | bench.mjs, perf-speed.mjs | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `money-and-reports/weekly-summary` | Money and reports: Weekly summary |  | reports | yes | src/pages/Weekly.tsx | v15.mjs | PROVED: node tool/gate-stage2.mjs: today's app and this one show the same figures |
| `money-and-reports/scheduled-and-monthly-emails` | Money and reports: Scheduled and monthly emails | Scheduled report emails (Settings → Alerts & storage), copied from the Flutter app (step 26; its features/settings/presentation/report_schedules.dart, the same records): each schedule emails an… | settings.manage | no | src/pages/ReportEmails.tsx | idle-fit.mjs, ui-tour.mjs | BUILT: app_flow_test.dart (group 4); the cloud builds and sends them |
| `money-and-reports/google-sheet-link` | Money and reports: Google Sheet link |  | settings.manage | no | src/pages/Settings.tsx | idle-fit.mjs, ui-tour.mjs | BUILT: weekly_audit_test.dart (the refresh script); LIVE_TEST.md |
| `money-and-reports/audit-log` | Money and reports: Audit log | The audit log in plain sentences (UI batch 3, F6), and what was last changed on a record (F5). The Flutter app has the same rules in rxpos_flutter/lib/core/rules/audit_text.dart. | audit | yes | src/auditText.ts | v80-po-flow.mjs, v83-tables.mjs | BUILT: cases/reports.json (342 cases match), weekly_audit_test.dart |
| `everyday/dashboard-for-each-role` | Everyday: Dashboard for each role | The Dashboard's figures (pure, so they can be unit-tested): the period chips, each tile's change against the period before, and the stock health score with what drives it. The owner's choice… | everyone | yes | src/dashboard.ts | - | PROVED: `flutter test test/cases test/dashboard`: passed |
| `everyday/chat` | Everyday: Chat | What the rest of the app needs from Chat (the menu's unread badge, a message in one line): kept apart so the Chat page itself loads only when it is opened (2026-12 audit: it was part of every… | chat | part | src/chatlib.ts | unit-landing.mjs, v15.mjs | NEEDS DEVICE: test/chat (5), test/widgets/app_flow_test.dart: passed; voice notes, files and the camera: DEVICE_TESTS build 10 |
| `everyday/calls` | Everyday: Calls | In-app voice calls between staff (WebRTC, audio goes directly between the two devices; the RxPOS cloud only passes the short call set-up messages). Calls to clients use the phone's own dialler… | chat | no | src/calls.tsx | unit-landing.mjs, v15.mjs | NEEDS DEVICE: test/calls, tool/cloud-tests.mjs test/cloud/calls_gate_test.dart: passed; ringing, headsets and the sound itself: DEVICE_TESTS build 10 |
| `everyday/notes-and-sops` | Everyday: Notes and SOPs | Notes & SOP pages (2026-11-14, the owner's "add Notion UI features"): pages made of blocks (headings, text, to-dos, bullets, toggles, callouts, quotes, dividers), nested under each other, with an… | everyone | yes | src/notes.ts | unit-audit-2026-12.mjs, unit-notes.mjs | TODO |
| `everyday/calendar-and-its-feed` | Everyday: Calendar and its feed |  | everyone | part | src/pages/Calendar.tsx | v14-ui.mjs, v35-layout.mjs | TODO |
| `everyday/weather-and-temperature-logs` | Everyday: Weather and temperature logs |  | inventory.view | part | src/pages/Storage.tsx | v14-ui.mjs, v15.mjs | TODO |
| `everyday/idle-screen` | Everyday: Idle screen | Hand-drawn style illustrations for the idle screen: one for each kind of medicine, and one for each health-tip topic. Plain inline SVG (no image files), drawn in white and soft tints so they sit… | everyone | yes | src/idleart.tsx | - | TODO |
| `everyday/quiet-hours` | Everyday: Quiet hours | Pop-up cards with a sound, used for stock/weather alerts, new messages, daily greetings, weekly reports and calls. popup({ id, tone, title, body, icon, to, actions, sound, sticky, render }) — same… | everyone | yes | src/notify.tsx | unit-short-menu.mjs, v103-speed.mjs | PROVED: flutter test test/features/engage_test.dart: passed |
| `everyday/notifications` | Everyday: Notifications | Pop-up cards with a sound, used for stock/weather alerts, new messages, daily greetings, weekly reports and calls. popup({ id, tone, title, body, icon, to, actions, sound, sticky, render }) — same… | everyone | part | src/notify.tsx | unit-short-menu.mjs, v103-speed.mjs | NEEDS DEVICE: test/chat, test/features/engage_test.dart, test/widgets/app_flow_test.dart: passed; the notices themselves: DEVICE_TESTS build 10 |
| `everyday/get-help` | Everyday: Get help | Get help (29 Nov 2026, from the UgaPOS / POSCream review): the questions counter staff ask most, answered in RxPOS's own words, and a search over them. Pure (no React), so the tests check every… | everyone | part | src/helpfaq.ts | unit-plans-statements.mjs, unit-short-menu.mjs | TODO |
| `everyday/search-across-the-app` | Everyday: Search across the app | The search index behind the till (23 Dec 2026): two- and three-letter pieces of every medicine's search text → the medicines holding them, so a search looks at a handful of medicines instead of… | everyone | yes | src/searchindex.ts | unit-search-index.mjs | TODO |
| `everyday/saved-table-layouts` | Everyday: Saved table layouts | Each person's table and tab layouts on every device they sign in on (the owner's choice, 2026-11-26). A device keeps its layout in localStorage (src/device.ts: columns, sorts, tabs); this copies… | everyone | part | src/layoutsync.tsx | - | TODO |
| `everyday/themes-and-looks` | Everyday: Themes and looks | Colour themes. Each theme is a light or dark base plus its own palette, applied as CSS variables. Since 17 Nov 2026 (the owner's references and review), 15 two-colour themes in five sets: colour 1… | everyone | yes | src/themes.ts | contrast-test.mjs, shots-themes.mjs | TODO |
| `everyday/text-size` | Everyday: Text size | Settings that belong to this device only (not shared with the pharmacy): screen layout, text size, double-tap zoom, screen rotation, sounds, badges and keeping the Windows app in the tray. Stored… | everyone | yes | src/device.ts | ui-tour.mjs, v102-look-polish.mjs | TODO |
| `everyday/high-contrast` | Everyday: High contrast | Colour themes. Each theme is a light or dark base plus its own palette, applied as CSS variables. Since 17 Nov 2026 (the owner's references and review), 15 two-colour themes in five sets: colour 1… | everyone | yes | src/themes.ts | contrast-test.mjs, shots-themes.mjs | TODO |
| `everyday/this-device` | Everyday: This Device | "This device": what each person can set for the phone, tablet or PC in front of them. Nothing here is shared. | everyone | yes | src/pages/Device.tsx | unit-short-menu.mjs, v103-speed.mjs | TODO |
| `everyday/history-kept` | Everyday: History kept | Which records a device keeping recent history holds (faster sync, stage 4: docs/SYNC-HISTORY-WINDOW.md). The same rule decides what the cloud sends with a window and what a device drops when its… | everyone | part | src/historywindow.ts | unit-1-56.mjs, unit-1-57.mjs | TODO |
| `everyday/download-everything-again` | Everyday: Download everything again | Offline-first sync with the RxPOS cloud. Each device keeps its full database locally and works without a network. Changes are pushed almost at once after they are made (store.jsx). Other devices… | everyone | no | src/sync.ts | unit-android-back.mjs, unit-sync-phases.mjs | TODO |
| `everyday/crash-reports` | Everyday: Crash reports | Crash reports from devices, kept private: errors on any device go to the pharmacy's own RxPOS cloud (no outside service) and the RxPOS owner sees them in the owner console, so problems are fixed… | everyone | part | src/crash.ts | unit-scrub.mjs, v20-crash.mjs | TODO |
| `everyday/your-data-as-spreadsheets` | Everyday: Your data as spreadsheets |  | settings.manage | yes | src/pages/Settings.tsx | idle-fit.mjs, ui-tour.mjs | TODO |
| `everyday/install-beside-the-live-app-test-mark` | Everyday: Install beside the live app, TEST mark |  | everyone | yes | new | - | PROVED: GitHub run 52676913156, emulator: installed as com.rxpos.v2test |
| `everyday/try-with-made-up-data` | Everyday: Try with made-up data |  | everyone | yes | new | - | PROVED: GitHub run 52676913156, emulator: opened it and made a sale |
| `everyday/test-pharmacy-list-guard-and-request-counter` | Everyday: Test pharmacy list guard and request counter |  | everyone | no | new | - | PROVED: `flutter test test/core`: 23 passed; `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `everyday/sign-in-password-pharmacy-two-step-code-first-password` | Everyday: Sign-in: password, pharmacy, two-step code, first password |  | everyone | part | src/pages/Auth.tsx | - | PROVED: `flutter test test/auth`: passed; widget tests of sign-in, codes and first password: passed (30 Dec 2026) |
| `everyday/quick-pin-offline-sign-in-remember-me-idle-sign-out` | Everyday: Quick PIN, offline sign-in, remember me, idle sign-out | Device-bound offline sign-in (RxPOS security 0.2). Password hashes are no longer synced to devices, so a lost device — or a copy of its stored data — no longer exposes every staff member's… | everyone | yes | src/offline.ts | unit-offline.mjs | PROVED: `flutter test test/auth` and the widget tests "idle sign-out" and "account menu": passed (30 Dec 2026) |
| `everyday/fingerprint-or-face` | Everyday: Fingerprint or face | Device-bound offline sign-in (RxPOS security 0.2). Password hashes are no longer synced to devices, so a lost device — or a copy of its stored data — no longer exposes every staff member's… | everyone | yes | src/offline.ts | unit-offline.mjs | NEEDS DEVICE: `flutter test test/auth/device_unlock_test.dart`: passed |
| `everyday/encrypted-database-and-daily-copies` | Everyday: Encrypted database and daily copies | @ts-check RxPOS storage (1.6): the one place the app reads and writes the pharmacy on this device. Screens never touch IndexedDB; they change the store (store.jsx), and the store hands each change… | everyone | yes | src/storage.ts | unit-diff.mjs, unit-draft.mjs | NEEDS DEVICE: `flutter test test/database`: 18 passed; the key in a real phone's Keystore is left |
| `everyday/sync` | Everyday: Sync | Offline-first sync with the RxPOS cloud. Each device keeps its full database locally and works without a network. Changes are pushed almost at once after they are made (store.jsx). Other devices… | everyone | part | src/sync.ts | unit-android-back.mjs, unit-sync-phases.mjs | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026); `flutter test test/sync/one_day_test.dart`: 2 passed |
| `everyday/sign-in-passes-and-renewal` | Everyday: Sign-in passes and renewal | Renewable sign-ins (2026-11-26 sign-in audit). The cloud gives this device a short pass (15 minutes) and a renewal key (worker/index.ts renewSignIn). Before a call, a pass about to run out is… | everyone | no | src/session.ts | unit-session-client.mjs, unit-sessions.mjs | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `everyday/live-connection` | Everyday: Live connection | One live WebSocket per device to the pharmacy's cloud hub (see worker/live.ts). Brings instant "something changed, pull now" notices and call set-up messages. If it drops, RxPOS falls back to… | everyone | no | src/live.ts | - | BUILT: tested with a stand-in line only |

## Menu pages

The rule: the feature switch and shortcut. "In the copied app": a page of version 1.21 is there; it still has to be brought up to today.

| Id | What the user sees | The rule | Who | Offline | Source | Today's test | In the copied app | State |
|---|---|---|---|---|---|---|---|---|
| `page:/` | Dashboard | - | everyone | yes | src/pages/Dashboard.tsx | - | yes | BUILT: `flutter test test/dashboard` |
| `page:/pos` | POS – Retail | key F2 | pos.sell | yes | src/pages/POS.tsx | bench.mjs, catalog-test.mjs | yes | BUILT: one layout for phone, sideways and tablet; Stage 3 adds split payments, clearance, loyalty, cashier desk |
| `page:/pos/wholesale` | POS – Wholesale | feature "wholesale", key F3 | pos.wholesale | yes | src/pages/POS.tsx | v50-packs.mjs | yes | BUILT: the same till at wholesale prices |
| `page:/cashier` | Cashier Desk | feature "cashierDesk" | pos.sell or pos.wholesale or pos.pay | yes | src/pages/CashierDesk.tsx | v106-cashier-desk.mjs, v110-clients-branches.mjs | yes | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `page:/deliveries` | Home Deliveries | feature "homeDeliveries" | pos.sell or pos.wholesale or pos.pay | yes | src/pages/Deliveries.tsx | v110-clients-branches.mjs | yes | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `page:/sales` | Sales History | key F6 | sales.view or pos.sell or pos.wholesale | yes | src/pages/Sales.tsx | bench.mjs, perf-speed.mjs | yes | BUILT: board and gallery views come in Stage 7, "waiting for an answer" and direct printing in Stage 3 |
| `page:/shifts` | Shifts & Cash-up | feature "shifts" | shifts | yes | src/pages/Shifts.tsx | unit-short-menu.mjs, v113-checks-and-locks.mjs | yes | BUILT: test/shifts/shifts_screen_test.dart |
| `page:/proformas` | Proformas | feature "proformas" | proformas | yes | src/pages/Proformas.tsx | v112-tidy-pages.mjs | yes | BUILT: test/till/checks_test.dart, on a phone and a tablet |
| `page:/prescriptions` | Prescriptions & Refills | feature "prescriptions" | prescriptions | yes | src/pages/Prescriptions.tsx | unit-short-menu.mjs, v35-layout.mjs | yes | BUILT: test/features/people_clinical_test.dart, cases/custmerge.json |
| `page:/scan` | Scan Prescription | feature "ai" | prescriptions or pos.sell | yes | src/pages/Scan.tsx | unit-short-menu.mjs, v15.mjs | yes | BUILT: staff_messages_test.dart |
| `page:/drug-info` | Drug Information | feature "drugInfo" | everyone | yes | src/pages/DrugInfo.tsx | v34-workspace.mjs, v35-layout.mjs | yes | BUILT: payroll_page_test.dart |
| `page:/quiz` | Drug Quiz | feature "drugInfo" | everyone | yes | src/pages/Quiz.tsx | v15.mjs | yes | BUILT: payroll_page_test.dart |
| `page:/inventory` | Medicines | key F7 | inventory.view | yes | src/pages/Inventory.tsx | bench.mjs, electron-update.mjs | yes | BUILT: the Stock view, with batches, count, edit and selling units: `flutter test test/inventory` |
| `page:/medicines` | Medicine List | - | inventory.view | yes | src/pages/Inventory.tsx | catalog-test.mjs, screen-fit.mjs | yes | BUILT: the Details view and the medicine form: `flutter test test/inventory` |
| `page:/quick-edit` | Quick Edit | - | medicines.manage or prices.edit or costs.edit | yes | src/pages/Inventory.tsx | v113-checks-and-locks.mjs, v16.mjs | yes | BUILT: Edit prices: `flutter test test/inventory` |
| `page:/stock-card` | Stock Card | - | inventory.view | yes | src/pages/Inventory.tsx | unit-scrub.mjs, v108-audit-fixes.mjs | yes | BUILT: every movement with its balance, older ones from the cloud: `flutter test test/inventory` |
| `page:/formulations` | Formulations | - | medicines.manage | yes | src/pages/Inventory.tsx | screen-fit.mjs, v69-controls.mjs | yes | BUILT: as today |
| `page:/add-stock` | Add Stock | key F4 | stock.receive | yes | src/pages/Purchases.tsx | perf-speed.mjs, ui-tour.mjs | yes | BUILT: phone: a card a line; tablet: a table that fits; test/stock/add_stock_screen_test.dart |
| `page:/purchases` | Purchase History | - | stock.receive | yes | src/pages/Purchases.tsx | v109-delivery-put-back.mjs, v112-tidy-pages.mjs | yes | BUILT: test/purchases/purchase_history_test.dart, shared cases (putback) |
| `page:/returns` | Returns to Supplier | - | stock.receive or stock.adjust | yes | src/pages/Returns.tsx | v112-tidy-pages.mjs, v18.mjs | yes | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `page:/stock-count` | Stock Count | - | stock.count or stock.adjust | yes | src/pages/StockCount.tsx | ui-tour.mjs, v113-checks-and-locks.mjs | yes | BUILT: as today: live differences, recount, approval, mini count, blind files; cases/counts.json (599 cases) and test/inventory/stock_count_page_test.dart |
| `page:/expiry` | Expiring / Expired | - | inventory.view | yes | src/pages/Inventory.tsx | perf-speed.mjs, ui-fit.mjs | yes | BUILT: test/features/expiry_page_test.dart, shared cases (insight) |
| `page:/reorder` | Reorder & Dead Stock | feature "reorder" | stock.receive | yes | src/pages/Reorder.tsx | v112-tidy-pages.mjs, v16.mjs | yes | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `page:/suppliers` | Suppliers | - | suppliers | yes | src/pages/People.tsx | v112-tidy-pages.mjs, v69-controls.mjs | yes | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `page:/controlled` | Controlled Drugs & Recalls | - | inventory.view | yes | src/pages/Controlled.tsx | v108-audit-fixes.mjs, v18.mjs | yes | BUILT: test/branches/conflicts_recall_test.dart, shared cases (buying) |
| `page:/kits` | Kits | - | inventory.view | yes | src/pages/Kits.tsx | unit-short-menu.mjs, v82-kits.mjs | yes | BUILT: test/features/stock_pages_test.dart |
| `page:/shelves` | Shelves | - | inventory.view | yes | src/pages/Shelves.tsx | v70-from-flutter.mjs, v85-pages.mjs | yes | BUILT: test/features/stock_pages_test.dart |
| `page:/labels` | Barcode Labels | feature "labels" | medicines.manage | yes | src/pages/Labels.tsx | - | yes | BUILT: test/features/stock_pages_test.dart |
| `page:/import` | Import Medicines | feature "import" | medicines.manage | yes | src/pages/Import.tsx | - | yes | BUILT: test/features/stock_pages_test.dart |
| `page:/storage` | Weather & Storage | feature "weather" | inventory.view | yes | src/pages/Storage.tsx | v14-ui.mjs, v15.mjs | yes | TODO |
| `page:/branches` | All Branches | feature "branches" | branches.view | yes | src/pages/Branches.tsx | v100-branch-rules.mjs, v110-clients-branches.mjs | yes | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `page:/transfers` | Stock Transfers | feature "branches" | transfers | yes | src/pages/Branches.tsx | v110-clients-branches.mjs, v113-checks-and-locks.mjs | yes | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `page:/customers` | Customers | - | customers | yes | src/pages/People.tsx | perf-speed.mjs, unit-landing.mjs | yes | BUILT: test/features/people_clinical_test.dart, cases/custmerge.json |
| `page:/insurers` | Insurers | - | customers or finance | yes | src/pages/Insurers.tsx | v66-insurance.mjs | yes | BUILT: test/features/people_clinical_test.dart, cases/custmerge.json |
| `page:/loyalty` | Loyalty & Vouchers | - | vouchers or settings.manage | yes | src/pages/Loyalty.tsx | v97-loyalty.mjs | yes | BUILT: test/loyalty |
| `page:/chat` | Chat | feature "chat" | chat | yes | src/pages/Chat.tsx | unit-landing.mjs, v15.mjs | yes | NEEDS DEVICE: test/chat (5), test/widgets/app_flow_test.dart: passed; voice notes, files and the camera: DEVICE_TESTS build 10 |
| `page:/messages` | Messages & SMS | feature "reminders" | reminders | yes | src/pages/Messages.tsx | v15.mjs | yes | PROVED: flutter test test/chat/messages_page_test.dart: 2 passed (only clients who agreed get offers); sending: test/widgets/app_flow_test.dart |
| `page:/reminders` | Reminders | feature "reminders" | reminders | yes | src/pages/Reminders.tsx | - | yes | BUILT: staff_messages_test.dart |
| `page:/notes` | Notes & SOPs | feature "notes" | everyone | yes | src/pages/Notes.tsx | v108-audit-fixes.mjs, v74-notes.mjs | yes | TODO |
| `page:/calendar` | Calendar | feature "calendar" | everyone | yes | src/pages/Calendar.tsx | v14-ui.mjs, v35-layout.mjs | yes | TODO |
| `page:/expenses` | Expenses | feature "finance" | finance | yes | src/pages/Finance.tsx | unit-side-menu.mjs, v103-speed.mjs | yes | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `page:/expense-categories` | Expense Categories | feature "finance" | finance | yes | src/pages/Finance.tsx | - | yes | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `page:/banks` | Banks | feature "finance" | finance | yes | src/pages/Finance.tsx | - | yes | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `page:/bank-tx` | Deposits & Withdrawals | feature "finance" | finance | yes | src/pages/Finance.tsx | - | yes | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `page:/loans` | Loans | feature "finance" | finance | yes | src/pages/Finance.tsx | unit-short-menu.mjs, v111-side-menu.mjs | yes | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `page:/debtors` | Debtors | feature "finance" | finance | yes | src/pages/Finance.tsx | v108-audit-fixes.mjs, v66-insurance.mjs | yes | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `page:/creditors` | Creditors | feature "finance" | finance | yes | src/pages/Finance.tsx | - | yes | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `page:/cash-book` | Cash Book | feature "finance" | finance | yes | src/pages/Finance.tsx | v108-audit-fixes.mjs, v112-tidy-pages.mjs | yes | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `page:/payroll` | Payroll & HR | feature "finance" | payroll | yes | src/pages/Payroll.tsx | unit-short-menu.mjs, unit-site-routes.mjs | yes | BUILT: payroll_page_test.dart |
| `page:/reports` | Reports | feature "reports" | reports or reports.lines | yes | src/pages/Reports.tsx | bench.mjs, perf-speed.mjs | yes | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `page:/weekly` | Weekly Summary | feature "reports" | reports | yes | src/pages/Weekly.tsx | v15.mjs | yes | BUILT: cases/reports.json (342 cases match), weekly_audit_test.dart |
| `page:/audit` | Audit Log | - | audit | yes | src/pages/Audit.tsx | v80-po-flow.mjs, v83-tables.mjs | yes | BUILT: cases/reports.json (342 cases match), weekly_audit_test.dart |
| `page:/settings` | Settings | - | settings.manage | yes | src/pages/Settings.tsx | idle-fit.mjs, ui-tour.mjs | yes | TODO |
| `page:/users` | Users & Roles | - | users.manage | yes | src/pages/Users.tsx | owner-main-login.mjs, v106-cashier-desk.mjs | yes | BUILT: staff_messages_test.dart |
| `page:/device` | This Device & Updates | - | everyone | yes | src/pages/Device.tsx | unit-short-menu.mjs, v103-speed.mjs | yes | TODO |
| `page:/appearance` | Appearance | - | everyone | yes | src/pages/Appearance.tsx | ui-tour.mjs, v102-look-polish.mjs | no | TODO |
| `page:/help` | Get help | - | everyone | yes | src/pages/Help.tsx | unit-short-menu.mjs, unit-side-menu.mjs | no | TODO |

## Record types (55)

| Id | Record type | Source | In the copied app | State |
|---|---|---|---|---|
| `table:products` | products | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:formulations` | formulations | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:customers` | customers | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:suppliers` | suppliers | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:sales` | sales | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:proformas` | proformas | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:purchases` | purchases | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:movements` | movements | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:prescriptions` | prescriptions | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:expenses` | expenses | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:expenseCategories` | expenseCategories | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:banks` | banks | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:bankTx` | bankTx | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:loans` | loans | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:payments` | payments | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:users` | users | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:batches` | batches | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:branches` | branches | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:transfers` | transfers | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:audit` | audit | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:purchaseOrders` | purchaseOrders | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:roles` | roles | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:messages` | messages | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:shifts` | shifts | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:license` | license | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:events` | events | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:tempLogs` | tempLogs | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:catalogHidden` | catalogHidden | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:quizResults` | quizResults | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:stockCounts` | stockCounts | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:countItems` | countItems | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:supplierReturns` | supplierReturns | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:chatMarks` | chatMarks | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:chatPins` | chatPins | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:chatReads` | chatReads | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:drafts` | drafts | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:anomalies` | anomalies | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:dayCloses` | dayCloses | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:counters` | counters | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:insurers` | insurers | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:employees` | employees | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:attendance` | attendance | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:salaryAdvances` | salaryAdvances | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:payrolls` | payrolls | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:reportSchedules` | reportSchedules | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:notes` | notes | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:bankMatches` | bankMatches | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:recalls` | recalls | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:cashMoves` | cashMoves | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:missedSales` | missedSales | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:vouchers` | vouchers | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:homeDeliveries` | homeDeliveries | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:priceChanges` | priceChanges | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:prefs` | prefs | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `table:fiscal` | fiscal | src/store.tsx | no | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |

## Permissions (42)

| Id | Permission | What it allows | Source | In the copied app | State |
|---|---|---|---|---|---|
| `perm:pos.sell` | pos.sell | Sell at the POS (retail) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:pos.wholesale` | pos.wholesale | Sell wholesale | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:pos.pay` | pos.pay | Accept payments (counts only where the Cashier desk is on: without it, sales go to the cashier) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:pos.discount` | pos.discount | Give discounts | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:pos.price_edit` | pos.price_edit | Change prices at the POS | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:sales.view` | sales.view | See all sales (without it: only your own receipts from today) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:sales.refund` | sales.refund | Refund sales | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:sales.edit` | sales.edit | Edit past sales (items, quantities, prices, payment) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:proformas` | proformas | Proformas | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:shifts` | shifts | Open/close own shift (cash-up) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:shifts.expected` | shifts.expected | See the cash expected in the drawer (without it: the cash-up is always blind) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:shifts.all` | shifts.all | See and close everyone's shifts | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:shifts.edit` | shifts.edit | Edit closed shifts (cash count and note; without it a closed shift and its report are locked) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:prescriptions` | prescriptions | Record & dispense prescriptions | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:customers` | customers | Customers (view & add) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:suppliers` | suppliers | Suppliers | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:reminders` | reminders | Send reminders (WhatsApp / SMS) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:vouchers` | vouchers | Loyalty vouchers (issue & cancel) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:chat` | chat | Team chat & client messages | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:inventory.view` | inventory.view | See stock, expiry and stock cards | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:medicines.manage` | medicines.manage | Add and edit medicines (names, details, shelves, labels, kits, import) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:prices.edit` | prices.edit | Change selling prices (retail, wholesale, pack prices) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:costs.edit` | costs.edit | Change cost prices outside a delivery | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:stock.receive` | stock.receive | Receive stock, purchase orders, reorder | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:purchases.edit` | purchases.edit | Edit past purchases (quantities, costs, batches) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:inventory.edit` | inventory.edit | Edit inventory (batches, expiry, quantities, prices) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:stock.count` | stock.count | Count stock (enter counts; cannot post them) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:stock.adjust` | stock.adjust | Post stock counts, adjust and write off stock | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:transfers` | transfers | Stock transfers between branches | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:dashboard` | dashboard | See the Dashboard (stock, expiry and reminders on Home) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:dashboard.sales` | dashboard.sales | Sales and money on the Dashboard (sales, receipts, profit, expenses, stock value) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:approve` | approve | Approve with my PIN (big refunds, stock losses, order requests) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:finance` | finance | Finance (expenses, banks, loans, cash book) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:payroll` | payroll | Payroll & staff (salaries, attendance, advances) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:reports` | reports | Reports (and profit and purchases on the Dashboard) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:reports.lines` | reports.lines | Sales lines report only (what was sold and by whom, no profit) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:branches.view` | branches.view | See all branches | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:audit` | audit | Audit log | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:day.close` | day.close | Close the day (no more changes to its sales, expenses and stock) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:users.manage` | users.manage | Manage staff accounts (roles are edited by an administrator only) | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:settings.manage` | settings.manage | Settings & payment methods | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |
| `perm:data.reset` | data.reset | Restore default settings | src/access.ts | yes | BUILT: stored, synced and checked against today's list; each page uses it in its own slice |

## Feature switches (22)

| Id | Switch | What it covers | Note | Source | State |
|---|---|---|---|---|---|
| `feature:catalog` | catalog | Standard medicine catalog (9,710 items) | Built into the app | src/access.ts | TODO |
| `feature:branches` | branches | Multiple branches & transfers | Off = single-branch pharmacy | src/access.ts | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `feature:wholesale` | wholesale | Wholesale POS & prices | - | src/access.ts | TODO |
| `feature:proformas` | proformas | Proformas / quotations | - | src/access.ts | TODO |
| `feature:prescriptions` | prescriptions | Prescriptions & refills | - | src/access.ts | TODO |
| `feature:finance` | finance | Finance (expenses, banks, loans, debtors) | - | src/access.ts | TODO |
| `feature:reports` | reports | Reports | - | src/access.ts | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `feature:reminders` | reminders | WhatsApp / SMS reminders | - | src/access.ts | TODO |
| `feature:chat` | chat | Team chat & client messages | - | src/access.ts | TODO |
| `feature:labels` | labels | Barcode labels | - | src/access.ts | BUILT: test/features/stock_pages_test.dart |
| `feature:import` | import | Import medicines | - | src/access.ts | BUILT: test/features/stock_pages_test.dart |
| `feature:reorder` | reorder | Reorder & dead stock | - | src/access.ts | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `feature:momo` | momo | Mobile Money payments | - | src/access.ts | BUILT: against a pretend cloud, no real network: flutter test test/features/momo_recovery_test.dart: 6 passed (30 Dec 2026) |
| `feature:drugInfo` | drugInfo | Drug information & references | - | src/access.ts | TODO |
| `feature:shifts` | shifts | Shifts & close-of-day cash-up | - | src/access.ts | BUILT: test/shifts/shifts_screen_test.dart |
| `feature:promos` | promos | Idle-screen promotions & WhatsApp sharing | Shown only when the app is idle | src/access.ts | TODO |
| `feature:hourly` | hourly | Hourly time reminders | - | src/access.ts | TODO |
| `feature:calendar` | calendar | Calendar & calendar sync | Google / Outlook / phone | src/access.ts | TODO |
| `feature:weather` | weather | Weather & storage temperature log | - | src/access.ts | TODO |
| `feature:ai` | ai | Scanning, name suggestions and the full quiz | Read by AI (Cloudflare Workers AI) | src/access.ts | TODO |
| `feature:cashierDesk` | cashierDesk | Cashier desk (the dispenser sends sales to a cashier) | Off unless ticked; the pharmacy then switches it on per branch in Settings | src/access.ts | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `feature:aiPremium` | aiPremium | High-accuracy reading of invoices & prescriptions (Claude) | Printed, scanned or handwritten pages; used only when the cloud has an Anthropic key, and pages are then sent to Anthropic | src/access.ts | TODO |

## Pharmacy settings (59)

Who: Settings & payment methods (`settings.manage`).

| Id | Setting | First used in | State |
|---|---|---|---|
| `setting:address` | address | src/engage.tsx | TODO |
| `setting:adminWhatsApp` | adminWhatsApp | src/pages/Auth.tsx | TODO |
| `setting:autoPrint` | autoPrint | src/pages/POS.tsx | BUILT: test/printing |
| `setting:autoReorder` | autoReorder | src/pages/Settings.tsx | TODO |
| `setting:autoReorderAt` | autoReorderAt | src/reorder.ts | TODO |
| `setting:blindCashUp` | blindCashUp | src/pages/Settings.tsx | BUILT: test/shifts, cases/shifts.json |
| `setting:branchHours` | branchHours | src/branchrules.ts | BUILT: notice on the till (shared cases, area till: flutter test test/cases passed); its settings field comes in Stage 7 |
| `setting:branchPrices` | branchPrices | src/branchrules.ts | BUILT: charged at the till (shared cases, area till: flutter test test/cases passed); its settings field comes in Stage 7 |
| `setting:brandColor` | brandColor | src/App.tsx | TODO |
| `setting:cashConfirmAbove` | cashConfirmAbove | src/entrychecks.ts | BUILT: asked at Charge (flutter test test/till: 13 passed (30 Dec 2026)); its settings field comes in Stage 7 |
| `setting:cashRequired` | cashRequired | src/pages/POS.tsx | BUILT: asked at Charge (flutter test test/till: 13 passed (30 Dec 2026)); its settings field comes in Stage 7 |
| `setting:cashierDesk` | cashierDesk | src/cashierdesk.ts | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `setting:clearance` | clearance | src/clearance.ts | BUILT: test/loyalty: Settings, Receipts |
| `setting:clientCapture` | clientCapture | src/pages/POS.tsx | BUILT: test/features/sale_test.dart |
| `setting:closingTime` | closingTime | src/branchrules.ts | TODO |
| `setting:commissionPct` | commissionPct | src/pages/Reports.tsx | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `setting:css` | css | src/main.tsx | TODO |
| `setting:currency` | currency | src/components/CrudPage.tsx | TODO |
| `setting:dailyGreetings` | dailyGreetings | src/engage.tsx | TODO |
| `setting:deadDays` | deadDays | src/engage.tsx | TODO |
| `setting:decimals` | decimals | src/components/StockEditors.tsx | TODO |
| `setting:defaultTaxCategory` | defaultTaxCategory | src/tax.ts | BUILT: test/reports/vat_screens_test.dart |
| `setting:efrisFrom` | efrisFrom | src/pages/Settings.tsx | BUILT: test/efris, cases/efris.json |
| `setting:efrisOn` | efrisOn | src/efris.ts | BUILT: test/efris, cases/efris.json |
| `setting:expiryWarnDays` | expiryWarnDays | src/App.tsx | TODO |
| `setting:greetingBye` | greetingBye | src/engage.tsx | TODO |
| `setting:greetingHello` | greetingHello | src/engage.tsx | TODO |
| `setting:hiddenMenu` | hiddenMenu | src/App.tsx | TODO |
| `setting:homeDeliveries` | homeDeliveries | src/App.tsx | BUILT: test/deliveries |
| `setting:hourlyChime` | hourlyChime | src/engage.tsx | TODO |
| `setting:idleMinutes` | idleMinutes | src/engage.tsx | TODO |
| `setting:idleSignOut` | idleSignOut | src/idlesignout.ts | TODO |
| `setting:js` | js | src/types.ts | TODO |
| `setting:logo` | logo | src/logo.tsx | TODO |
| `setting:lookByRole` | lookByRole | src/components/ProLookCard.tsx | TODO |
| `setting:lowSms` | lowSms | src/components/LowStockSms.tsx | TODO |
| `setting:loyalty` | loyalty | src/loyalty.ts | BUILT: test/loyalty |
| `setting:manage` | manage | src/App.tsx | TODO |
| `setting:menuGroups` | menuGroups | src/App.tsx | TODO |
| `setting:minMargin` | minMargin | src/pages/Reports.tsx | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `setting:name` | name | src/App.tsx | TODO |
| `setting:nonCashBankId` | nonCashBankId | src/pages/POS.tsx | TODO |
| `setting:orderDay` | orderDay | src/stockcontrol.ts | TODO |
| `setting:paperWidth` | paperWidth | src/components/PrinterCard.tsx | BUILT: test/printing |
| `setting:paymentMethods` | paymentMethods | src/cashup.ts | BUILT: test/till/payments_test.dart |
| `setting:phone` | phone | src/components/PlanCard.tsx | TODO |
| `setting:priceRound` | priceRound | src/pricelog.ts | BUILT: cases/medicines.json |
| `setting:quietFrom` | quietFrom | src/engage.tsx | TODO |
| `setting:quietTo` | quietTo | src/engage.tsx | TODO |
| `setting:refundApproveAbove` | refundApproveAbove | src/pages/Sales.tsx | BUILT: asked for in the refund sheet; its settings field is there from the archived app |
| `setting:roleMenus` | roleMenus | src/sidemenu.ts | TODO |
| `setting:roundTyped` | roundTyped | src/pricelog.ts | TODO |
| `setting:salesTarget` | salesTarget | src/components/ProDashCards.tsx | TODO |
| `setting:summaryPhones` | summaryPhones | src/components/LowStockSms.tsx | TODO |
| `setting:taxRate` | taxRate | src/pages/POS.tsx | BUILT: cases/tax.json |
| `setting:ts` | ts | src/components/OwnerTenant.tsx | TODO |
| `setting:updatedAt` | updatedAt | src/storage.ts | TODO |
| `setting:weatherMode` | weatherMode | src/weather.ts | TODO |
| `setting:weatherPlace` | weatherPlace | src/weather.ts | TODO |

## Keyboard shortcuts (33)

| Id | Action | Group | Default key | Source | State |
|---|---|---|---|---|---|
| `key:go:/pos` | Till (retail) | Pages | F2 | src/keymap.ts | BUILT: F2 |
| `key:go:/pos/wholesale` | Till (wholesale) | Pages | F3 | src/keymap.ts | BUILT: F3 |
| `key:go:/add-stock` | Add Stock | Pages | F4 | src/keymap.ts | BUILT: F4; test/widgets/app_flow_test.dart |
| `key:go:/sales` | Sales History | Pages | F6 | src/keymap.ts | BUILT: F6 |
| `key:go:/inventory` | Inventory | Pages | F7 | src/keymap.ts | TODO |
| `key:go:/` | Dashboard | Pages | G D | src/keymap.ts | TODO |
| `key:go:/customers` | Customers | Pages | G C | src/keymap.ts | TODO |
| `key:go:/suppliers` | Suppliers | Pages | G U | src/keymap.ts | TODO |
| `key:go:/insurers` | Insurers | Pages | G N | src/keymap.ts | TODO |
| `key:go:/medicines` | Medicine List | Pages | G M | src/keymap.ts | TODO |
| `key:go:/purchases` | Purchase History | Pages | G P | src/keymap.ts | TODO |
| `key:go:/expiry` | Expiring / Expired | Pages | G X | src/keymap.ts | TODO |
| `key:go:/shifts` | Shifts & Cash-up | Pages | G H | src/keymap.ts | TODO |
| `key:go:/expenses` | Expenses | Pages | G E | src/keymap.ts | TODO |
| `key:go:/reports` | Reports | Pages | G R | src/keymap.ts | BUILT: app_flow_test.dart |
| `key:go:/settings` | Settings | Pages | G T | src/keymap.ts | TODO |
| `key:palette` | Search and commands | Anywhere | Ctrl+K | src/keymap.ts | TODO |
| `key:help` | Keyboard and mouse help | Anywhere | ? | src/keymap.ts | TODO |
| `key:back` | Back | Anywhere | Alt+ArrowLeft | src/keymap.ts | TODO |
| `key:forward` | Forward | Anywhere | Alt+ArrowRight | src/keymap.ts | TODO |
| `key:pin` | Pin or unpin this page in the menu | Anywhere | G G | src/keymap.ts | TODO |
| `key:list:down` | Next row | Lists | ArrowDown | src/keymap.ts | TODO |
| `key:list:up` | Previous row | Lists | ArrowUp | src/keymap.ts | TODO |
| `key:list:first` | First row | Lists | Home | src/keymap.ts | TODO |
| `key:list:last` | Last row | Lists | End | src/keymap.ts | TODO |
| `key:list:open` | Open the row | Lists | Enter | src/keymap.ts | TODO |
| `key:list:edit` | Edit the row | Lists | E | src/keymap.ts | TODO |
| `key:list:delete` | Delete the row (or the ticked rows) | Lists | Delete | src/keymap.ts | TODO |
| `key:list:new` | Add a new one | Lists | N | src/keymap.ts | TODO |
| `key:list:search` | Search the list | Lists | / | src/keymap.ts | TODO |
| `key:list:tick` | Tick / untick the row | Lists |  | src/keymap.ts | TODO |
| `key:list:all` | Tick all rows shown | Lists | Ctrl+A | src/keymap.ts | TODO |
| `key:list:clear` | Untick all, clear the search | Lists | Escape | src/keymap.ts | TODO |

## Themes (33)

| Id | Theme | Source | State |
|---|---|---|---|
| `theme:brand` | Brand colour | src/themes.ts | TODO |
| `theme:mint-teal` | Light | src/themes.ts | TODO |
| `theme:navy-teal` | Dark | src/themes.ts | TODO |
| `theme:high-contrast` | High contrast | src/themes.ts | TODO |
| `theme:pharmacy-blue` | Pharmacy Blue | src/themes.ts | TODO |
| `theme:pharmacy-green` | Pharmacy Green | src/themes.ts | TODO |
| `theme:royal-purple` | Royal Purple | src/themes.ts | TODO |
| `theme:sandstone-terracotta` | Sandstone & Terracotta | src/themes.ts | TODO |
| `theme:midnight-blue` | Midnight Blue | src/themes.ts | TODO |
| `theme:pharmacy-night` | Pharmacy Night | src/themes.ts | TODO |
| `theme:twilight-violet` | Twilight Violet | src/themes.ts | TODO |
| `theme:graphite-amber` | Graphite Amber | src/themes.ts | TODO |
| `theme:mono-scarlet` | Monochrome & Scarlet | src/themes.ts | TODO |
| `theme:graphite-lime` | Graphite & Lime | src/themes.ts | TODO |
| `theme:cool-crisp` | Cool & Crisp | src/themes.ts | TODO |
| `theme:royal-iris-butter` | Royal Iris & Butter | src/themes.ts | TODO |
| `theme:vibrant-neon` | Vibrant Neon | src/themes.ts | TODO |
| `theme:electric-blue` | Electric Blue | src/themes.ts | TODO |
| `theme:sky-blue` | Sky Blue | src/themes.ts | TODO |
| `theme:ocean-cyan` | Ocean Cyan | src/themes.ts | TODO |
| `theme:steel-blue` | Steel Blue | src/themes.ts | TODO |
| `theme:navy-sky` | Midnight Navy & Sky | src/themes.ts | TODO |
| `theme:emerald-mint` | Emerald Mint | src/themes.ts | TODO |
| `theme:sage` | Sage | src/themes.ts | TODO |
| `theme:mist-teal-lilac` | Mist Gray, Teal & Lilac | src/themes.ts | TODO |
| `theme:pharmacy-purple` | Pharmacy Purple | src/themes.ts | TODO |
| `theme:alabaster-indigo-coral` | Alabaster, Indigo & Coral | src/themes.ts | TODO |
| `theme:pharmacy-amber` | Pharmacy Amber | src/themes.ts | TODO |
| `theme:ubuntu-yaru` | Ubuntu Yaru | src/themes.ts | TODO |
| `theme:night-lime` | Lime on Charcoal | src/themes.ts | TODO |
| `theme:charcoal-lime` | Charcoal on Lime | src/themes.ts | TODO |
| `theme:terminal` | Terminal | src/themes.ts | TODO |
| `theme:neon-indigo` | Neon Indigo | src/themes.ts | TODO |

## Cloud routes (68)

The owner's own routes stay on the web.

| Id | Route | Source | For this app | State |
|---|---|---|---|---|
| `api:/api/ai/` | /api/ai/ | worker/index.ts | yes | TODO |
| `api:/api/ai/copilot` | /api/ai/copilot | worker/ai-routes.ts | yes | TODO |
| `api:/api/ai/idle-cards` | /api/ai/idle-cards | worker/ai-routes.ts | yes | TODO |
| `api:/api/ai/idle-image` | /api/ai/idle-image | worker/ai-routes.ts | yes | TODO |
| `api:/api/ai/invoice` | /api/ai/invoice | worker/ai-models.ts | yes | TODO |
| `api:/api/ai/names` | /api/ai/names | worker/ai-models.ts | yes | TODO |
| `api:/api/ai/omnibar` | /api/ai/omnibar | worker/gemini.ts | yes | TODO |
| `api:/api/ai/prescription` | /api/ai/prescription | worker/ai-models.ts | yes | TODO |
| `api:/api/ai/quiz` | /api/ai/quiz | worker/ai-models.ts | yes | BUILT: app_flow_test.dart |
| `api:/api/ai/scan` | /api/ai/scan | worker/gemini.ts | yes | TODO |
| `api:/api/ai/vision` | /api/ai/vision | worker/ai-routes.ts | yes | TODO |
| `api:/api/app/` | /api/app/ | worker/index.ts | yes | TODO |
| `api:/api/balances` | /api/balances | worker/index.ts | yes | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `api:/api/billing` | /api/billing | worker/billing.ts | web only | TODO |
| `api:/api/billing/` | /api/billing/ | worker/index.ts | web only | TODO |
| `api:/api/billing/renew` | /api/billing/renew | worker/billing.ts | web only | TODO |
| `api:/api/billing/status` | /api/billing/status | worker/billing.ts | web only | TODO |
| `api:/api/calendar-link` | /api/calendar-link | worker/index.ts | yes | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `api:/api/config` | /api/config | worker/index.ts | yes | TODO |
| `api:/api/contact` | /api/contact | worker/index.ts | web only | TODO |
| `api:/api/daily-stock-link` | /api/daily-stock-link | worker/index.ts | yes | TODO |
| `api:/api/efris/` | /api/efris/ | worker/index.ts | yes | TODO |
| `api:/api/efris/credit` | /api/efris/credit | worker/efris.ts | yes | TODO |
| `api:/api/efris/refund` | /api/efris/refund | worker/efris.ts | yes | TODO |
| `api:/api/efris/sale` | /api/efris/sale | worker/efris.ts | yes | TODO |
| `api:/api/efris/status` | /api/efris/status | worker/efris.ts | yes | TODO |
| `api:/api/efris/test` | /api/efris/test | worker/efris.ts | yes | TODO |
| `api:/api/errors` | /api/errors | worker/index.ts | yes | TODO |
| `api:/api/files` | /api/files | worker/index.ts | yes | TODO |
| `api:/api/files/` | /api/files/ | worker/index.ts | yes | TODO |
| `api:/api/geo` | /api/geo | worker/index.ts | yes | TODO |
| `api:/api/google-client` | /api/google-client | worker/index.ts | web only | TODO |
| `api:/api/health` | /api/health | worker/index.ts | web only | TODO |
| `api:/api/health-alerts` | /api/health-alerts | worker/index.ts | web only | TODO |
| `api:/api/history` | /api/history | worker/index.ts | yes | TODO |
| `api:/api/live` | /api/live | worker/index.ts | yes | BUILT: tested with a stand-in cloud only |
| `api:/api/live-ticket` | /api/live-ticket | worker/index.ts | yes | BUILT: tested with a stand-in cloud only |
| `api:/api/login` | /api/login | worker/index.ts | yes | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `api:/api/logout` | /api/logout | worker/index.ts | yes | TODO |
| `api:/api/offer-price` | /api/offer-price | worker/index.ts | web only | TODO |
| `api:/api/owner-auth/` | /api/owner-auth/ | worker/index.ts | web only | TODO |
| `api:/api/owner/` | /api/owner/ | worker/index.ts | web only | TODO |
| `api:/api/password/forgot` | /api/password/forgot | worker/index.ts | yes | TODO |
| `api:/api/password/google` | /api/password/google | worker/index.ts | yes | TODO |
| `api:/api/password/reset` | /api/password/reset | worker/index.ts | yes | TODO |
| `api:/api/pay/link` | /api/pay/link | worker/index.ts | yes | TODO |
| `api:/api/pay/open` | /api/pay/open | worker/index.ts | yes | TODO |
| `api:/api/pay/request` | /api/pay/request | worker/index.ts | yes | TODO |
| `api:/api/pay/status` | /api/pay/status | worker/index.ts | yes | TODO |
| `api:/api/payments/pending` | /api/payments/pending | worker/index.ts | yes | TODO |
| `api:/api/payments/verify-status` | /api/payments/verify-status | worker/index.ts | yes | TODO |
| `api:/api/reports/send` | /api/reports/send | worker/index.ts | yes | BUILT: app_flow_test.dart (group 4) |
| `api:/api/rtc` | /api/rtc | worker/index.ts | yes | TODO |
| `api:/api/rtc/config` | /api/rtc/config | worker/index.ts | yes | TODO |
| `api:/api/rtc/push` | /api/rtc/push | worker/index.ts | yes | TODO |
| `api:/api/sessions/end` | /api/sessions/end | worker/index.ts | yes | TODO |
| `api:/api/sessions/others` | /api/sessions/others | worker/index.ts | yes | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `api:/api/sms` | /api/sms | worker/index.ts | yes | TODO |
| `api:/api/snapshot` | /api/snapshot | worker/index.ts | yes | BUILT: tested with a stand-in cloud only |
| `api:/api/snapshot/chunk` | /api/snapshot/chunk | worker/index.ts | yes | BUILT: tested with a stand-in cloud only |
| `api:/api/summary` | /api/summary | worker/index.ts | yes | TODO |
| `api:/api/support` | /api/support | worker/index.ts | yes | TODO |
| `api:/api/sync` | /api/sync | worker/index.ts | yes | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `api:/api/till` | /api/till | worker/index.ts | yes | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `api:/api/token/refresh` | /api/token/refresh | worker/index.ts | yes | PROVED: `node tool/cloud-tests.mjs`: 13 passed (30 Dec 2026) |
| `api:/api/trial/` | /api/trial/ | worker/index.ts | web only | TODO |
| `api:/api/trial/start` | /api/trial/start | worker/trial.ts | web only | TODO |
| `api:/api/version` | /api/version | worker/index.ts | yes | TODO |

## Release notes

Every entry of root docs/RELEASE-NOTES.md, newest first. An entry about Windows, the website, the cloud itself or the Owner Console needs nothing here; it is marked when its area is done.

| Id | Version | What changed | State |
|---|---|---|---|
| `note:1.57.1-1` | 1.57.1 | Cash in and out of a drawer: the cloud refuses an amount of 0 or less. A negative "cash out" sent by a tampered device raised what the drawer should hold. | TODO |
| `note:1.57.1-2` | 1.57.1 | Phones: large figures on cards (Branches, Reports) wrap instead of being cut off; the numbers on the bottom buttons can be read; the block tools in Notes are big enough to tap; search boxes in Settings and Notes have one frame, not two. | TODO |
| `note:1.57.1-3` | 1.57.1 | Appearance: choosing Light after Dark turns the screen light again; it stayed dark. | TODO |
| `note:1.57.1-4` | 1.57.1 | The till's medicine cards are as tall as their own row needs; one long name used to stretch every card. | TODO |
| `note:1.57.1-5` | 1.57.1 | Cash Book: an expense without a description no longer ends in a stray colon. | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `note:1.57.1-6` | 1.57.1 | A page that is switched off (Cashier Desk, Home Deliveries) tells an administrator where to switch it on. | TODO |
| `note:1.57.1-7` | 1.57.1 | Screen readers and keyboards: Chat conversations, the audience of a message, the till's sale sheet and table headings are named properly. | TODO |
| `note:1.57.1-8` | 1.57.1 | Behind the scenes: the pharmacy server in the Windows app and the hub download is now compiled small (minified) like the web app; the website's build tools are updated (0 known faults, from 8); GitHub jobs no longer keep their access pass on disk, and jobs… | TODO |
| `note:1.57.0-1` | 1.57.0 | Deliveries keep their stock: when a device sends everything again (after a restore, or when first linked), a delivery now goes up as one action with its batches and stock lines. Before, they went table by table, so a browser closed part-way could leave a… | TODO |
| `note:1.57.0-2` | 1.57.0 | Daily mini stock count (Stock Count): about ten medicines, fast sellers and costly stock first; a medicine counted in the last 30 days waits its turn. Stock changes only when the count is posted. Settings sets how many, or 0 for none. | BUILT: as today: live differences, recount, approval, mini count, blind files; cases/counts.json (599 cases) and test/inventory/stock_count_page_test.dart |
| `note:1.57.0-3` | 1.57.0 | Price changes (Reports, Money, and each medicine's panel): who changed a price or cost, when, where, from what to what. It starts with this version; earlier changes are in the Audit Log. | BUILT: test/suppliers/suppliers_test.dart, test/features/expiry_page_test.dart, shared cases (insight) |
| `note:1.57.0-4` | 1.57.0 | Refunds & discounts (Reports, Sales): refunds, returns, discounts and items taken off a saved sale, under the person who did it, with each one listed. | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `note:1.57.0-5` | 1.57.0 | Compare branches (Reports, Sales, with two or more branches): sales, profit, margin, expenses and stock losses. | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `note:1.57.0-6` | 1.57.0 | Suppliers (Reports, Money): days from sending an order to receiving it, what came short, and how prices moved. | BUILT: test/suppliers/suppliers_test.dart, shared cases (buying, checks) |
| `note:1.57.0-7` | 1.57.0 | Move stock before it expires (Stock Transfers): medicine that will expire here but sells at another branch, with a transfer ready to check and send. | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `note:1.57.0-8` | 1.57.0 | Reorder levels are only suggested. They used to change by themselves every week; now the Reorder page lists them and someone ticks what to apply. | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `note:1.57.0-9` | 1.57.0 | Round typed prices (Settings): prices people type can follow the rounding already used for worked-out prices, to the nearest step and never below cost. Off until switched on. | TODO |
| `note:1.57.0-10` | 1.57.0 | Shifts: a note for the next shift, shown once to whoever opens it; Move cash to the safe, which leaves the drawer and stays in Cash at hand; a reminder when the drawer holds more than the limit in Settings; and counting notes and coins for the opening… | BUILT: test/shifts/shifts_screen_test.dart |
| `note:1.57.0-11` | 1.57.0 | Lock a finished month (Shifts): its sales, expenses, payments, stock and deliveries can't be changed or deleted from any device until an administrator unlocks it. Something recorded late on an offline till is kept and shown to managers. | BUILT: test/shifts/shifts_screen_test.dart |
| `note:1.57.0-12` | 1.57.0 | Monthly report by email (Settings, Alerts; off until switched on): on the 1st at 7 am, last month's sales, profit, expenses, debts and stock value, to the addresses of the daily summary. | BUILT: app_flow_test.dart (last month's preview) |
| `note:1.56.0-1` | 1.56.0 | A tidier side menu: small headings that are always open. Buying holds Add Stock, Purchase History, Returns, Reorder and Suppliers; Money holds expenses, cash, banks, debts and loans. Sales History is under Sell, Branches shows only with two or more, and… | BUILT: flutter test test/cases (menu cases) and the menu tests in test/widgets/app_flow_test.dart passed |
| `note:1.56.0-2` | 1.56.0 | Money and Reports sit under Office; Money's pages come in three sets of tabs, and Expense Categories is a button on Expenses. A number says what it counts, and is red only when stock has expired. | TODO |
| `note:1.56.0-3` | 1.56.0 | An administrator chooses what each role sees first (Settings, Menu), with a preview. It never gives access to a page. | TODO |
| `note:1.56.0-4` | 1.56.0 | A line above Settings says whether your shift is open. Small laptops fit the menu without scrolling, and tablets start with the icon menu. | BUILT: flutter test test/cases (menu cases) and the menu tests in test/widgets/app_flow_test.dart passed |
| `note:1.56.0-5` | 1.56.0 | Phones: More has a box to find a page and ends with Settings and help; the bottom buttons show what needs attention. | TODO |
| `note:1.56.0-6` | 1.56.0 | Tidier pages: | TODO |
| `note:1.56.0-7` | 1.56.0 | Lists keep their tools in one row beside the title, with one Download button for PDF and spreadsheet. An empty list shows one line and its button. Table, Board and Gallery are inside the Columns button. | TODO |
| `note:1.56.0-8` | 1.56.0 | Each row keeps its main button; the rest (Selling units, Password, Disable and others) are under the three dots. | TODO |
| `note:1.56.0-9` | 1.56.0 | Every date follows the style chosen in Appearance. Spreadsheets keep 2026-12-29 so they sort. | TODO |
| `note:1.56.0-10` | 1.56.0 | The dashboard starts with its main cards, and the period buttons set every card. The others are under Choose cards; a dashboard someone arranged keeps its cards. Staff who don't see sales figures start with the stock cards. | BUILT: cards, periods and Choose cards; staff photos later |
| `note:1.56.0-11` | 1.56.0 | This Device, Appearance, Branches, Reorder, the calendar link and the voucher form fold until they are needed. Settings has three headings, and Restore default settings is at the end of Data & backup. | TODO |
| `note:1.56.0-12` | 1.56.0 | The till's tour opens only from its help button. Branches counts as low only medicines the branch has stocked. | TODO |
| `note:1.56.0-13` | 1.56.0 | The same client saved twice: Customers shows Saved twice? to managers. Both records are shown side by side, and nothing is merged without a yes. Sales, debt, points, prescriptions and vouchers then show under the client kept; no sale or payment is… | BUILT: test/features/people_clinical_test.dart, cases/custmerge.json |
| `note:1.56.0-14` | 1.56.0 | Text me when a medicine runs low (Settings, Alerts): one SMS when a chosen medicine reaches its alert level at a branch, between 7 am and 9 pm, and not again until it is restocked. It needs the pharmacy's SMS account. | TODO |
| `note:1.56.0-15` | 1.56.0 | Cashier desk report: waiting times, tokens not paid in time, medicine paid for and not collected, and each cashier. | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `note:1.56.0-16` | 1.56.0 | Ask another branch for stock (Stock Transfers): the other branch sends it or declines with a reason. No stock moves until it is sent. | BUILT: test/branches/branches_test.dart, shared cases (buying) |
| `note:1.56.0-17` | 1.56.0 | All branches on one screen (All Branches): sales, cash, stock and who is working, today, yesterday or 7 days. It can be one of the phone's bottom buttons. | TODO |
| `note:1.56.0-18` | 1.56.0 | Home deliveries (off until switched on in Settings): address, rider, fee, and what is still to be paid. A cash fee goes into the drawer as a pay-in, and a debt is recorded as the client's payment, each once. | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `note:1.55.0-1` | 1.55.0 | Deliveries without their stock: Purchase History marks them No stock, the dashboard lists them under Sales and stock to check, and the evening summary names them. Put the stock back shows every medicine first and adds nothing without a yes. The device… | BUILT: shared cases (deliveriesMissing), slice 5.3 |
| `note:1.55.0-2` | 1.55.0 | Phone sale screen: the safety badges and Clear all (now a bin) share one row, so the medicines start higher up. | TODO |
| `note:1.55.0-3` | 1.55.0 | Dates in messages: the evening summary, morning order list, weekly WhatsApp summary and scheduled report emails write 29/12/2026. Report file names and the rows inside spreadsheets keep 2026-12-29, which sorts correctly. | TODO |
| `note:1.54.0-1` | 1.54.0 | Simpler till: it starts with what every sale needs: the medicines, the payment method, Hold and Charge. More, beside Charge, shows Proforma, Split pay and each line's label and drug information. The device remembers it. F10 still makes a proforma. | BUILT: More, beside Charge, remembered on the device; Split pay joins it in Stage 3 |
| `note:1.54.0-2` | 1.54.0 | On a phone: Charge and the quantity buttons are bigger, the medicines start higher up, and each price shows in full. Beside an "Rx only" or controlled drug badge the price box used to shrink until 2500 looked like "2". | TODO |
| `note:1.54.0-3` | 1.54.0 | Dates: Expiry, Shifts, Reports, returns, payments, salary advances, insurers, PDFs and printed receipts follow the chosen date format (29/12/2026) like the other pages. CSV downloads keep 2026-12-29, which spreadsheets sort correctly. | TODO |
| `note:1.53.1-1` | 1.53.1 | The Windows and Android download buttons on the sign-in page and on Devices and downloads now get the apps from our own cloud. They pointed at a private page, so new pharmacies saw "not found". | TODO |
| `note:1.53.1-2` | 1.53.1 | On a phone, a quick sideways swipe no longer makes the browser jump back a page. | TODO |
| `note:1.53.1-3` | 1.53.1 | A download that stops when the internet drops can go on from where it was. | TODO |
| `note:1.53.0-1` | 1.53.0 | Buttons by what they do: green adds, saves and confirms; blue takes money; yellow edits and changes; red removes; teal views and prints; violet sends messages; indigo is for files (scan, import, export). Cancel and Close stay plain. | TODO |
| `note:1.53.0-2` | 1.53.0 | Pages by section: selling blue, stock teal, expiry and checks red, money green, people violet, reports indigo, staff amber, settings slate: on the menu icon, the open tab, the title band and the lists. | TODO |
| `note:1.53.0-3` | 1.53.0 | Figures by value: solid cards on every page as on the dashboard; a figure below zero is red, and a warning figure at zero is green. Each payment method at the till has its own colour. | TODO |
| `note:1.53.0-4` | 1.53.0 | Appearance → Look → Pages and buttons switches back to the theme's colours only. High contrast is unchanged. | TODO |
| `note:1.53.0-5` | 1.53.0 | Reports: a sale saved without a tax amount no longer makes the sales total show 0. | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:1.52.1-1` | 1.52.1 | The four solid colour cards are the standard again: today's sales (blue), expenses (green), soon expiring (red) and staff accounts (yellow), each with "More info". Calm is still a choice under Appearance → Dashboard tiles. | TODO |
| `note:1.52.1-2` | 1.52.1 | Under them: medicines, stock value, gross profit and receipts; total monthly sales; sales vs expenses for the year; the daily sales trend; the top 10 medicines. A dashboard someone has arranged keeps its own cards. | BUILT: `flutter test test/dashboard` |
| `note:1.52.0-1` | 1.52.0 | Buttons and messages say what they do in everyday words: Scan one invoice, Suggest names, Check interactions, Device check-up. Page descriptions are one short line. | TODO |
| `note:1.52.0-2` | 1.52.0 | Automatic readings and checks still say that they can be wrong and that a pharmacist must check them. | TODO |
| `note:1.52.0-3` | 1.52.0 | The greeting shared with clients is plain, and each pharmacy can write its own opening and sign-off in Settings. | TODO |
| `note:1.52.0-4` | 1.52.0 | The dashboard uses one main colour and has no percentage rings; each figure says where it leads ("See sales"). The colour tiles are still there under Appearance → Dashboard tiles, and a device that chose them keeps them. | TODO |
| `note:1.52.0-5` | 1.52.0 | The sign-in page is simpler, and decorative icons are gone. | TODO |
| `note:1.52.0-6` | 1.52.0 | Get help has a Privacy section: what is sent to outside AI services, by which feature, and how to have it turned off. | TODO |
| `note:1.51.0-1` | 1.51.0 | Devices used only by people who sell (cashiers, dispensers) no longer download what medicines cost, and nobody but those who manage users downloads colleagues' emails. The cloud works out each sale's cost, so profit reports stay the same. | TODO |
| `note:1.51.0-2` | 1.51.0 | Such a till asks the cloud for a short-expiry offer price, so that button needs the internet there. | BUILT: giveOffer in sale_controller.dart asks /api/offer-price |
| `note:1.51.0-3` | 1.51.0 | Costs already saved on a device are not shown; a device can keep the old view for up to 30 days after someone who sees costs last used it. A manager approves by name, without their email. | TODO |
| `note:1.51.0-4` | 1.51.0 | Medicines is one page with three views: Stock, Details and Edit prices (before: Inventory, Medicine List, Quick Edit). Old links, pins and shortcuts still open; the search goes along; unsaved prices are asked about. | TODO |
| `note:1.51.0-5` | 1.51.0 | Appearance has every setting for how RxPOS looks: colours, style, text size, menus, dates, amounts. | TODO |
| `note:1.51.0-6` | 1.51.0 | Faint words made darker, small targets larger, and the last dates in computer format shown in the pharmacy's format. | TODO |
| `note:1.51.0-7` | 1.51.0 | Build tools updated: no known security warnings left. The largest code files are split up, with no change in behaviour. | TODO |
| `note:1.50.0-1` | 1.50.0 | Batch recall finds every sale of a batch, also from before the months a device keeps, and lists the people to call. Without internet it says that the list is not complete. | BUILT: test/branches/conflicts_recall_test.dart, shared cases (buying) |
| `note:1.50.0-2` | 1.50.0 | Stock card, controlled drugs register and cash book start from the balance brought forward. On the web they started at zero, so the running balance was wrong (it could go below zero). | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:1.50.0-3` | 1.50.0 | Dashboard periods, Weekly, customer and supplier totals, dead stock include older sales, or say what is missing. | TODO |
| `note:1.50.0-4` | 1.50.0 | Quantity box: a click selects the number, so typing 25 makes 25 (it made 125). An empty box can't be charged. | PROVED: an empty quantity is asked for: flutter test test/till: 13 passed (30 Dec 2026) |
| `note:1.50.0-5` | 1.50.0 | Payments: the cloud refuses amounts of 0 or less; customer, supplier and loan payments each need their own permission; a payment above the debt is asked about; Debtors shows what is owed and credit held apart. | TODO |
| `note:1.50.0-6` | 1.50.0 | RxPOS asks before it saves a future or very old date, a far larger amount than usual, or a name or phone already used. | TODO |
| `note:1.50.0-7` | 1.50.0 | Settings: ask before a cash sale of a chosen amount or more (5,000,000 to start with; 0 = never), and cash received required. | TODO |
| `note:1.50.0-8` | 1.50.0 | Cash book: tick lines against the bank statement, and *For the accountant* (debits and credits). | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `note:1.50.0-9` | 1.50.0 | Customers: *Offers and news by message*. Messages leaves out clients who have not agreed, unless they are included. | BUILT: staff_messages_test.dart |
| `note:1.50.0-10` | 1.50.0 | Branches: stock on its way. Prescriptions: overdue refills stand out, prescriber's registration number. | BUILT: test/features/people_clinical_test.dart, cases/custmerge.json |
| `note:1.50.0-11` | 1.50.0 | The shared calendar shows patients' initials only, unless the pharmacy had chosen (Calendar → Sync with your calendar). | TODO |
| `note:1.50.0-12` | 1.50.0 | New passwords have at least 10 characters (existing ones keep working). | TODO |
| `note:1.50.0-13` | 1.50.0 | The Dock on computers and two dashboard cards (busy hours, who is in) are off until switched on, on devices where nobody arranged them. | TODO |
| `note:1.50.0-14` | 1.50.0 | A page that breaks no longer takes the menu with it, and only an administrator can download a device's records from it. | TODO |
| `note:1.49.1-1` | 1.49.1 | Windows: no title bar. Minimise, Restore and Close are part of RxPOS's own top bar, in its colour, in full screen and in a window alike; drag the top bar to move the window. Restore (or F11) makes it a window until the next start. | TODO |
| `note:1.49.1-2` | 1.49.1 | Windows: "Exit – are you sure?" Closing RxPOS asks first, then backs up: what the PC still holds goes to the cloud with a progress bar, and RxPOS closes. Without internet it says how many records are saved on the PC and closes. It warns when a sale is… | TODO |
| `note:1.49.1-3` | 1.49.1 | Full screen at the start no longer clashes with a window that was maximised last time, which could leave the taskbar and title bar showing. | TODO |
| `note:1.49.1-4` | 1.49.1 | Live connection: it opens with a short-lived ticket again. The cloud refused the apps' request for one, so the sign-in pass went in the connection's address instead. Installed apps are fixed as soon as the cloud is updated. | TODO |
| `note:1.49.1-5` | 1.49.1 | A PC needs RxPOS-Setup.exe 1.49.1 installed once for this: the title bar belongs to the installed program. Until then it keeps updating by itself and works as before. | TODO |
| `note:1.49.0-1` | 1.49.0 | Windows: RxPOS always opens in full screen, over the taskbar. Minimise and Close are at the top right; minimised, the taskbar shows, and opening RxPOS again brings full screen back. F11 leaves full screen for now; This device → Full screen switches it off… | TODO |
| `note:1.49.0-2` | 1.49.0 | Cashier desk (a separate feature, off for every pharmacy). The RxPOS owner ticks "Cashier desk" under a pharmacy's Features; the pharmacy then switches it on per branch in Settings → Quick switches. From then on: | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `note:1.49.0-3` | 1.49.0 | A dispenser's till says Send to cashier (F9). The customer gets a token such as A12, on screen or on a printed slip. The stock is kept for them for 2 hours and leaves only when they pay. | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `note:1.49.0-4` | 1.49.0 | The cashier opens the token from the till or the new Cashier Desk page (type A12 or scan the slip) and takes the payment. The medicines and prices are locked; the cashier can send it back with a reason. | BUILT: flutter test test/cashier_desk test/deliveries: 6 passed; cases/desk.json (30 Dec 2026) |
| `note:1.49.0-5` | 1.49.0 | The dispenser hears a sound, sees the token PAID and taps to hand over. The audit log keeps who sent it, who took the money and who handed over. The money is in the cashier's shift; staff reports credit the dispenser. | TODO |
| `note:1.49.0-6` | 1.49.0 | "Accept payments" is a new switch in Users & Roles: cashiers, managers and administrators have it, dispensers and pharmacists do not. A pharmacy's own roles that sell keep it until it is unticked. With the cashier away, a manager's PIN or password lets one… | TODO |
| `note:1.49.0-7` | 1.49.0 | The cloud keeps every sale but tells the owner (dashboard, sale checks) about a payment taken without permission, a token paid twice, or a sale that isn't what the dispenser sent. Two tills need the internet to see each other's tokens. | TODO |
| `note:1.48.0-1` | 1.48.0 | Every app updates by itself: web, Android and Windows. Only a PC with a receipt printer on a serial (COM) port needs RxPOS-Setup.exe installed once by hand (older installs can't print to one). Data and sign-ins stay. (On 24 December the update was held… | TODO |
| `note:1.48.0-2` | 1.48.0 | At the till: a line that needs more than one batch shows how many to take from each, soonest expiry first; the receipt keeps one line. Short-expiry offers (off until switched on, Settings → Receipts & stock): a discount is suggested on stock that expires… | TODO |
| `note:1.48.0-3` | 1.48.0 | "Verify payment now" on a waiting MTN or Airtel payment, at the till and in Sales History. | TODO |
| `note:1.48.0-4` | 1.48.0 | Closing a shift counts cash, MTN and Airtel before the expected totals are shown; the differences go into the audit log and the owner's reports. | TODO |
| `note:1.48.0-5` | 1.48.0 | A batch sold below zero by two tills: both receipts side by side, and "Reassign batch" puts the stock right with two adjustments. No sale is changed. | TODO |
| `note:1.48.0-6` | 1.48.0 | AI (needs Gemini switched on in the cloud; without it the earlier readers are used): Scan Invoice and Scan Rx show how sure each line is, a prescription is cropped to the medicines before it is sent, "Check interactions" on a sale, and a question in Ctrl+K… | TODO |
| `note:1.48.0-7` | 1.48.0 | The till's search runs beside the page, and tables of over 100 rows draw only the rows on the screen. | TODO |
| `note:1.48.0-8` | 1.48.0 | A pharmacy can renew its plan with MTN MoMo or Airtel Money (Settings → Online & Mobile Money), once the RxPOS owner has added their merchant keys. The website has a 14-day free trial form. | TODO |
| `note:1.48.0-9` | 1.48.0 | A check on every change that no server secret is in the app. | TODO |
| `note:1.47.0-1` | 1.47.0 | Themes: every theme is now three colours, as in the RxPOS colour collection: a main colour (side menu, the first dashboard tile, buttons), a second colour (the active menu pill, chart bars, the second tile) and an accent (the best day's bar, the third… | TODO |
| `note:1.47.0-2` | 1.47.0 | Dashboard: the solid colour tiles are the default again (the owner's choice). This device → Look → Dashboard tiles → Calm gives the white tiles with a colour edge. | TODO |
| `note:1.47.0-3` | 1.47.0 | Compressed uploads: big changes (over 16 KB) go to the cloud or the hub packed (much smaller), once the cloud says it takes them; an older cloud or hub gets them as before. The cloud refuses a packed upload that would open to more than 64 MB. | TODO |
| `note:1.47.0-4` | 1.47.0 | Smaller Android app: release builds leave out code the app never uses (no names are changed, every plugin is kept whole); the build checks every plugin is still inside the app before it is signed. Needs a check on a real Android device after the update. | TODO |
| `note:1.47.0-5` | 1.47.0 | Fast reports: the Daily sales chart is worked out in one pass over the period's sales (a year's report no longer scans the year once per day), and the report's figures are worked out once per date range, branch and records. | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:1.47.0-6` | 1.47.0 | Not built, with reasons: an offline copy of the web version (the web version keeps nothing on the computer, the owner's rule since 1.5.1, and holds no records to sell from offline); the hub found by itself on the shop network (an address announced on the… | TODO |
| `note:1.46.0-1` | 1.46.0 | Branches: each branch can have its own opening hours (shown on its card as Open now or Closed now, a note on the till when it is closed, the closing reminder at its time) and its own stock alert levels (low stock, reorder and the dashboard there use them).… | TODO |
| `note:1.46.0-2` | 1.46.0 | Windows app: a window saved on a screen that is gone opens on the main screen; This device → Full screen (or F11) for the till; right-click any page → Open in a new window; Ctrl + / Ctrl − / Ctrl 0 change the text size setting. | TODO |
| `note:1.46.0-3` | 1.46.0 | Escape closes open menus and panels as well as pop-ups. Enter moves to the next field in pop-ups. The side menu can be dragged wider or narrower; folded to icons, it shows small names under them. | TODO |
| `note:1.46.0-4` | 1.46.0 | A pop-up form with changes asks "Leave without saving?". Deleting a single formulation or expense category shows "Deleted - Undo" instead of a question; anything with effects (medicines, money, people) still asks. | TODO |
| `note:1.46.0-5` | 1.46.0 | Look: calm dashboard tiles by default (Bold keeps the solid tiles); Today, Yesterday and Tomorrow in lists (the full date in the tooltip, printouts keep the date); stock badges with a shape and the word LOW or OUT; softer till lines; the top bar's search… | TODO |
| `note:1.46.0-6` | 1.46.0 | Speed: the app's typeface carries only the character sets it uses (about 85 KB less); the Windows and Android apps open the cloud connection while starting; a Slow connection mode (automatic on 2G or data saving) loads pages only when opened and shows… | TODO |
| `note:1.46.0-7` | 1.46.0 | Language choice is not in this release. | TODO |
| `note:1.45.0-1` | 1.45.0 | Shifts: a sale is never made outside a shift. Pressing Charge without an open shift asks to start one (with the cash float), and the till shows a "Start shift" notice. A shift is never closed by itself: signing out asks to close it and count the cash, to… | BUILT: test/till/till_test.dart; the shift questions: test/widgets/app_flow_test.dart |
| `note:1.45.0-2` | 1.45.0 | Morning checklist on the dashboard: medicines you keep that are out of stock, fridge and room temperatures not logged today, and yesterday not closed. | TODO |
| `note:1.45.0-3` | 1.45.0 | Medicines → Expiry: the next 12 months at cost, month by month; a month opens the expiry calendar there. | BUILT: test/features/expiry_page_test.dart |
| `note:1.45.0-4` | 1.45.0 | Add Stock: when a supplier's cost goes up 5% or more since the last delivery, the line shows the rise and the review before receiving asks whether to raise the retail price. | BUILT: on the line and in the review |
| `note:1.45.0-5` | 1.45.0 | Reports → By staff: sales, discounts, refunds and edits per person, flagging rates twice the pharmacy's own. | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:1.45.0-6` | 1.45.0 | Weekly summary: a WhatsApp button sends the week's figures as a message. | BUILT: cases/reports.json (342 cases match), weekly_audit_test.dart |
| `note:1.45.0-7` | 1.45.0 | This device → Updates: the version that really runs and its build date, whether it is the installed or a downloaded copy, and a Repair updates button. The owner console lists tills running an old version. | TODO |
| `note:1.45.0-8` | 1.45.0 | Settings search finds more settings, in any word order. A High contrast switch under This device. | TODO |
| `note:1.45.0-9` | 1.45.0 | One header pattern: a stock count's downloads (count sheet and CSV) sit under the Export menu, like every list. | BUILT: as today: live differences, recount, approval, mini count, blind files; cases/counts.json (599 cases) and test/inventory/stock_count_page_test.dart |
| `note:1.44.2-1` | 1.44.2 | Windows: after installing a newer RxPOS over an older downloaded update, the app said "You have the latest version" but still showed the older screens, because a fallback copy of an earlier update was looked at before the installed files. A download that… | TODO |
| `note:1.44.2-2` | 1.44.2 | Sign-in: the RxPos Pro style no longer draws a dark band and shadow over the form; the pharmacy's name shows once; the page fits a 1366 × 768 laptop screen; the Windows and Android download buttons sit side by side. | TODO |
| `note:1.44.2-3` | 1.44.2 | Sign-in in the Windows and Android apps: one centred box, without the slogan panel. On the web the brand panel shows the pharmacy's own logo when it has one. Going offline shows a notice before Sign in is pressed, and after three wrong passwords the error… | TODO |
| `note:1.44.2-4` | 1.44.2 | The till: the ways to pay are full-width buttons 42 px tall (they were 36 px chips) and Charge is 56 px tall. | TODO |
| `note:1.44.2-5` | 1.44.2 | Motion: toasts, pop-ups, sheets and menus open in about 0.2 s (up to 0.45 s before); the dashboard's entrance is shorter. | TODO |
| `note:1.44.2-6` | 1.44.2 | Clearer empty lists (transfers, vouchers, insured sales, labels) and the same download icon for every spreadsheet. | TODO |
| `note:1.44.0-1` | 1.44.0 | Fewer menu entries, related pages as tabs: Add Stock (Purchase History, Returns), Expiry & Checks (Stock Count, Controlled Drugs, Weather & Storage), Shelves & Labels, Customers (Insurers, Loyalty), Cash & Banks, Debts & Loans, Payroll under Expenses, Kits… | TODO |
| `note:1.44.0-2` | 1.44.0 | Quieter headers: Columns, CSV, PDF and Export are icon buttons with a tooltip on every list; a page's "?" sits beside its title; Debtors and Creditors show their total under the title. | TODO |
| `note:1.44.0-3` | 1.44.0 | More on a phone: record cards three fields a line, 44 px buttons and tighter rows in the Pro style, tab rows that wrap stay neat, the till tour waits low on the screen, the page name gets the top bar. | TODO |
| `note:1.44.0-4` | 1.44.0 | Fixes: Chat's message box no longer under the Dock on a PC; Add Stock's start card on a phone; Payroll's header on a phone; row buttons on touchscreen PCs no longer squeeze the columns. | TODO |
| `note:1.44.0-5` | 1.44.0 | Tidier pages: Shifts shows today, yesterday and closed days, older open days behind one line; the weather card is one line when offline; an empty second table is one line; Add Stock shows its two scan buttons once; POS – Wholesale is the till's Retail /… | TODO |
| `note:1.44.0-6` | 1.44.0 | For developers: the menu's shared entries in src/hubs.ts, shared sizes as design tokens, and every page photographed on each pull request (Page screenshots workflow). | TODO |
| `note:1.44.0-7` | 1.44.0 | The RxPos Pro look (This device → Look → Style; Clinic is one tap away): five Pro looks (RxPos Pro, Cobalt Horizon, Botanical Atelier, Violet Current, Bordeaux Studio), Pro's deep navy Dark, accents, crisp or soft corners, shapes beside colours, a look for… | TODO |
| `note:1.44.0-8` | 1.44.0 | Till: name a held sale, Caps Lock warning, stock and form dots, pack prices, a rolling total, lines that fold away, a low-stock note after a sale, near-expiry offers shown beside the medicine. | TODO |
| `note:1.44.0-9` | 1.44.0 | Phone and tablet: a floating Add button, a big phone total and navy cart bar, a landscape phone till with the sale beside the medicines, a navy status bar and splash. | TODO |
| `note:1.44.0-10` | 1.44.0 | Stock: open a medicine in Inventory for its expiry timeline, margin watch, supplier price trend and a near-expiry price idea that a manager approves (the price itself is never changed). | BUILT: test/features/expiry_page_test.dart |
| `note:1.44.0-11` | 1.44.0 | Dashboard: Needs a look (alert centre), sales by staff with the gold leader bar and the day's target, who is in today, Mobile Money to match against the statement (off by default), the pharmacy's logo. | BUILT: `flutter test test/dashboard` |
| `note:1.44.0-12` | 1.44.0 | People and the day: staff photos, a ten-second warning before an idle sign-out, the sign-in clock, staff colours, yesterday's takings at sign-in, a closing-time reminder, a purchase order's timeline. | TODO |
| `note:1.44.0-13` | 1.44.0 | Windows app: the customer screen opens full screen on a second monitor (it was blocked in the app), a jump list (New sale, Add stock, Inventory, Reports), a window that snaps to half a screen, the zoom remembered, a sale and waiting records shown on the… | TODO |
| `note:1.43.0-1` | 1.43.0 | The RxPOS look: Light takes the colours of the website's dashboard picture: a flat deep teal menu with outlined rows and a teal pill for the open page, teal on a pale mint page, white cards, figure names in small capitals and one solid deep-teal figure… | TODO |
| `note:1.43.0-2` | 1.43.0 | A simple menu: one plain list of pages, without group headings or key chips (the keys still work). Settings → Menu lets an administrator hide pages from the menu on every device and turn the group headings back on. Hiding only tidies the menu: roles still… | TODO |
| `note:1.43.0-3` | 1.43.0 | More themes, chosen by the owner: the 30 themes retired in 1.42 are back as extras. A pharmacy has Light, Dark and High contrast until the owner ticks more in the owner console (Look & logo). Lists saved before 1.43 keep to the three; the cloud stores… | TODO |
| `note:1.42.0-1` | 1.42.0 | Android 16 (Google Play): the Android app is built with Capacitor 8 for Android 16 (API 36), which Google Play has required for updates since 31 Aug 2026. It needs Android 7.0 or newer (Capacitor 8; it was 6.0). Phones install the new app once, from Google… | TODO |
| `note:1.42.0-2` | 1.42.0 | Restores stay with one pharmacy: restoring a pharmacy from a backup makes only that pharmacy's devices download everything again; other pharmacies carry on as they were (1 Dec 2026 audit). | TODO |
| `note:1.42.0-3` | 1.42.0 | The nightly backup on time: the cloud starts the backup at 01:40 Uganda time (GitHub had queued it by 3 to 19 hours). Needs the cloud secret `GITHUB_BACKUP_TOKEN` (MAINTENANCE.md); without it the backup runs as before. The 30-day GitHub copy is now kept… | TODO |
| `note:1.42.0-4` | 1.42.0 | Faster cloud from Uganda: Smart Placement runs the cloud next to its database. | TODO |
| `note:1.42.0-5` | 1.42.0 | One till: the Standard till on every device, fitting itself to the screen, with Comfortable or Compact (the till's menu, or This device). Classic and Advanced UI are retired; the command bar stays on its button. | BUILT: one till, Comfortable or Compact, command bar from its menu |
| `note:1.42.0-6` | 1.42.0 | One look: Clinic, in Light, Dark and High contrast. The other looks, colour themes, gradients and colour levels are retired; a device that used one moves to the nearest of the three. 48 KB less style to download. | TODO |
| `note:1.42.0-7` | 1.42.0 | Easier on touch screens: buttons, tabs, links and table rows at least 44 px tall on phones and tablets; − and + beside the till's quantity; the quantity box takes digits only and the mouse wheel no longer changes a number. Text at least 14 px (13 px for… | TODO |
| `note:1.42.0-8` | 1.42.0 | A short menu for each role: the menu shows the pages the role uses every day (cashier, dispenser, pharmacist, manager, administrator); *All pages* at its foot shows the rest, remembered on the device. Custom roles keep the full menu. Ctrl K still finds… | BUILT: flutter test test/cases (menu cases) and the menu tests in test/widgets/app_flow_test.dart passed |
| `note:1.42.0-9` | 1.42.0 | Daily stock sheet: new columns Cash, Mobile Money, Card & bank, Insurance and On credit. The cloud keeps the built sheet until the pharmacy changes, so most refreshes cost nothing. Settings → Data & backup → *Copy the refresh script* adds a 15-minute… | BUILT: cases/reports.json (342 cases match), weekly_audit_test.dart |
| `note:1.42.0-10` | 1.42.0 | Faster: reports and the daily sheet read by date through an index; a sync's checks read the database at once instead of one after another; a sale copies and saves only the tables it changes (it used to copy all of them), so screens built from other tables… | TODO |
| `note:1.42.0-11` | 1.42.0 | Code split by job: the cloud's sync is in `worker/syncpush.ts`; the till's payment window, receipt and command bar are in `src/pages/pos/`. | TODO |
| `note:1.41.0-1` | 1.41.0 | A shift report as each shift closes: closing a shift opens its report (Z) for whoever closed it, and every closed shift keeps its report under Shifts → Report, to view, print or download as a PDF any day. Someone who may not see the expected cash gets the… | BUILT: test/shifts/shifts_screen_test.dart |
| `note:1.41.0-2` | 1.41.0 | Closed shifts are locked: a new switch, *Edit closed shifts* (on for administrators, managers and pharmacists), is needed to correct a closed shift's cash count or note. Each correction needs a reason and keeps what was there before, on the report and in… | BUILT: test/shifts/shifts_screen_test.dart |
| `note:1.40.0-1` | 1.40.0 | The same batch received again at another price: when a delivery adds to a batch already on the shelf (same number and expiry) at a different cost, the batch takes the latest bought cost (before, it kept the older cost, so sales from it were costed at the… | TODO |
| `note:1.40.0-2` | 1.40.0 | Owner tools (cloud, owner-approved only): the stock audit shows each day's sales beside the stock reconciliation and waits out a busy cloud; a new owner-fixes tool re-dates a delivery received on a later day than its draft, writes off expired stock, and… | TODO |
| `note:1.39.0-1` | 1.39.0 | A box's price is never one tablet's cost: a scanned invoice line priced for a box, for a medicine with no Box yet, now comes in as boxes (the size read from the name, e.g. "30s" or "10x10", or the nearest usual size) and is marked to check the pack size.… | TODO |
| `note:1.39.0-2` | 1.39.0 | Each sale is costed from the batch it was sold from: every batch keeps its own delivery's cost, so a new delivery at a new price no longer reprices older stock sold after it. | TODO |
| `note:1.39.0-3` | 1.39.0 | Correcting a delivery corrects the medicine's cost: editing the cost on a medicine's latest delivery now sets the medicine's cost too (before, only the batch changed), with an entry in the audit log. | TODO |
| `note:1.38.0-1` | 1.38.0 | A new look, the same app: a dark, flat menu with small group names and a teal pill for the open page, a plain white top bar, white cards with thin borders, big teal page titles, quiet table headings and one solid teal card for today's sales. Every page,… | TODO |
| `note:1.38.0-2` | 1.38.0 | Your choice stays yours: Clinic is the look on every device that has not picked one. The previous look (Flat) and the other styles are still in *This Device & Updates → Look*. | TODO |
| `note:1.37.0-1` | 1.37.0 | A new home page at rxposug.com, built for speed on ordinary phones (Astro, `website/`): midnight navy, RxPOS teal and a soft aqua glow; the RxPOS dashboard and till drawn with sample data, with a live offline badge and expiry alert; short clips from the… | TODO |
| `note:1.37.0-2` | 1.37.0 | The app on the web moves to rxposug.com/?app (its pages after the # as before). "Sign in" on the website goes there; a reload or an old #/ link goes straight back to the app, and pharmacies' own addresses (`rxposug.com/<pharmacy>`) and the Windows app's… | TODO |
| `note:1.37.0-3` | 1.37.0 | The sign-in page and the owner console have the website's look, in fixed colours an app theme can't change, and the sign-in form comes first on a phone. How signing in works is unchanged. | TODO |
| `note:1.36.0-1` | 1.36.0 | The same app, now built with TypeScript: the screens, the pharmacy rules, the cloud and the Windows app's shell were converted file by file. Each file still runs exactly the code it ran before (checked line by line), so sales, stock, money, sync and… | TODO |
| `note:1.36.0-2` | 1.36.0 | Pharmacy rules in one place: prices from cost and markup, low-stock and expiry alerts, client and supplier balances and Add Stock's invoice lines now live in their own tested modules instead of inside the screens. | TODO |
| `note:1.36.0-3` | 1.36.0 | Releases are unchanged: Windows and Android update themselves, the web version updates on the next visit. | TODO |
| `note:1.35.0-1` | 1.35.0 | Receipt numbers can never go back: a till's document counters only go up in the cloud, whoever sends them, so no receipt or invoice number repeats (EFRIS). | TODO |
| `note:1.35.0-2` | 1.35.0 | The temperature log holds for an inspection: a reading is never changed once saved, and deleting one needs "Edit inventory" (the Delete button shows only to those who have it). The old controlled-drug register table can no longer be written from a device;… | TODO |
| `note:1.35.0-3` | 1.35.0 | Evening summaries and Excel reports always arrive: each pharmacy is sent on its own, and one that was missed (a refused email, a run cut short) is sent again until 22:55 Uganda time, never twice. | TODO |
| `note:1.35.0-4` | 1.35.0 | AI: an unreadable answer when making a drug quiz or reading a prescription now says "try again" instead of failing, and the AI search bar only ever opens a page of RxPOS. | TODO |
| `note:1.35.0-5` | 1.35.0 | Security updates of the app's libraries (React Router 7, zod), and Android builds that no longer fail when Maven Central is busy. | TODO |
| `note:1.34.0-1` | 1.34.0 | The web version opens live from the cloud. It says "Opening … live from the cloud" (not "Setting up on this device"), the till is ready as soon as medicines and stock are in, and the rest arrives quietly with no "Downloading older records" banner. The… | TODO |
| `note:1.34.0-2` | 1.34.0 | Stock, debts and cash are right on the first screen: the brought-forward figures are fetched side by side with the records instead of after the whole history (web, Windows and Android). | TODO |
| `note:1.34.0-3` | 1.34.0 | No more false "Offline": one dropped or slow request is tried again in 2 seconds without changing the status; Offline shows only when the internet is really off, or the cloud stayed out of reach twice while the live line was down. On the web, the "No… | TODO |
| `note:1.34.0-4` | 1.34.0 | Faster first downloads: six ready-made chunks are downloaded side by side (was three), which helps most on slow, far mobile links. | TODO |
| `note:1.34.0-5` | 1.34.0 | Computers: the bottom bar is now a floating macOS-style Dock that magnifies under the mouse; turn it off in This device → Extras. | TODO |
| `note:1.33.0-1` | 1.33.0 | Dispensers see the Dashboard again, without sales or money: stock health, low stock, expiry, sell-first batches and stock alerts. Sales, receipts, takings, profit, expenses, stock value and the sales charts stay hidden. | BUILT: `flutter test test/dashboard` |
| `note:1.33.0-2` | 1.33.0 | New switch "Sales and money on the Dashboard", set by the administrator for any role. Managers and pharmacists have it; dispensers and cashiers don't. Every role that saw the Dashboard before keeps its figures. | BUILT: `flutter test test/dashboard` |
| `note:1.32.0-1` | 1.32.0 | Every permission is a switch any role can have, and only the administrator turns switches on or off. Built-in roles can be renamed. Managers still add and edit staff, but no longer change roles. | TODO |
| `note:1.32.0-2` | 1.32.0 | New switches: See the Dashboard, See the cash expected in the drawer, See all sales, Change selling prices, Change cost prices, and Approve with my PIN (big refunds, stock losses, order requests: it was fixed to managers). | TODO |
| `note:1.32.0-3` | 1.32.0 | Costs and prices: Quick Edit, the medicine form, Inventory edit, selling units and Import change a cost only with "Change cost prices" and a selling price only with "Change selling prices". The cloud refuses either without the switch, unless the change… | TODO |
| `note:1.32.0-4` | 1.32.0 | Dispensers and cashiers land on the till and no longer see the Dashboard, the day's takings, other people's receipts (only their own from today, to reprint one) or the cash the drawer should hold: the cash-up is blind. | BUILT: own receipts from today without a total; landing pages and drawer cash are checked with their own pages |
| `note:1.32.0-5` | 1.32.0 | Pharmacists count stock and a manager posts the count; they no longer change costs, write off stock, or edit past sales and purchases. Refunds and selling prices stay. | TODO |
| `note:1.32.0-6` | 1.32.0 | A role a pharmacy saved before this keeps its ticks; the new switches start as the new defaults (built-in roles) or as before (the pharmacy's own roles). The administrator sees "Reset to default" with a note on a built-in role saved earlier. | TODO |
| `note:1.31.0-1` | 1.31.0 | VAT per item: each medicine is standard, zero-rated or exempt (a pharmacy default for unclassified ones, standard so no total changes until you classify). Receipts, Reports and the emailed summary show VAT by category. | BUILT: cases tax and receipt; test/reports/vat_screens_test.dart |
| `note:1.31.0-2` | 1.31.0 | Mobile Money never lost: every MTN / Airtel request is kept in the cloud with the basket, and settled by the till, the network's callback or a 5-minute check. A payment that came in with no sale shows on every till, and a person records the sale from the… | BUILT: against a pretend cloud, no real network: flutter test test/features/momo_recovery_test.dart: 6 passed (30 Dec 2026) |
| `note:1.31.0-3` | 1.31.0 | Calls: a call rings closed Android apps by push; a failed call says why and offers WhatsApp or a phone call. | CLOUD CHANGE: docs/cloud/ring-closed-phones.patch; the app's side (android/push, PushReceiver) and signing out: test/calls passed; needs the owner's Firebase file |
| `note:1.31.0-4` | 1.31.0 | Loyalty points and vouchers: registered clients earn points on what they pay and spend them at the till; vouchers with a code, value and expiry, used once. The owner sets the rates or turns it off. | BUILT: test/till/payments_test.dart, test/loyalty |
| `note:1.31.0-5` | 1.31.0 | No lock screen (the owner's choice): the till no longer locks itself, Ctrl+Shift+L and Control Centre's Lock the till are gone, and "Remember me" opens straight in. The quick PIN still signs in. | TODO |
| `note:1.31.0-6` | 1.31.0 | Idle sign-out (Settings → Alerts & storage → Idle sign-out, Off until set, 15 minutes to 4 hours): a shared till signs itself out when nobody uses it, never during a sale or while a dialog is open. | TODO |
| `note:1.31.0-7` | 1.31.0 | URA EFRIS fiscal receipts (off until switched on; docs/EFRIS.md): the cloud fiscalises each sale with URA and the receipt (printed, PDF, WhatsApp/SMS) carries the fiscal document number, verification code and QR code. A sale made offline is fiscalised when… | BUILT: test/efris; cases/efris.json, receipt.json; the cloud is a pretend one, real URA keys are the owner's |
| `note:1.29.0-1` | 1.29.0 | Get help (menu → Settings → Get help): WhatsApp, call or email RxPOS support, let support see the screen with AnyDesk, and search the common questions. | TODO |
| `note:1.29.0-2` | 1.29.0 | The 9 pm summary by SMS too: add up to 3 phones in Settings → Alerts (two SMS at most, through your SMS account). | TODO |
| `note:1.29.0-3` | 1.29.0 | Balance sheet and cash flow statement in Reports → Money, worked out from your own records, with PDF. | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:1.29.0-4` | 1.29.0 | PDF of the Cash Book. | BUILT: money_pages_test.dart; cases/cash.json, entrychecks.json |
| `note:1.29.0-5` | 1.29.0 | Website redesign: a new home page with real screens, the starting price (from UGX 500,000 a year) and WhatsApp +256 777 224809; a downloads page; how-to videos; and the blog with three new guides. | TODO |
| `note:1.29.0-6` | 1.29.0 | Plans and renewals (owner console): each pharmacy's plan and paid-until date, reminders by email and SMS before and after it, a notice for administrators. Nothing is ever locked or stopped. | TODO |
| `note:1.28.0-1` | 1.28.0 | Themes grouped by colour again in the theme menu (the palette in the top bar): Blues, Greens & Teals, Purples, Warm, Neutral & Lime, Dark and Multi-colour, as in 1.17. | TODO |
| `note:1.28.0-2` | 1.28.0 | 16 themes back: Electric Blue, Sky Blue, Ocean Cyan, Steel Blue, Midnight Navy & Sky, Emerald Mint, Sage, Mist Gray Teal & Lilac, Pharmacy Purple, Alabaster Indigo & Coral, Pharmacy Amber, Ubuntu Yaru, Lime on Charcoal, Charcoal on Lime, Terminal and Neon… | TODO |
| `note:1.27.0-1` | 1.27.0 | Sale slips. Hold a sale and print its slip with a code (S-XXXXXX); at any till, type the code to open it and charge it. The held sale is removed once it is paid. | BUILT: flutter test test/features/momo_recovery_test.dart: 6 passed (30 Dec 2026) |
| `note:1.27.0-2` | 1.27.0 | A pharmacist's order is a request. It goes to a manager, who approves it into an ordinary draft order. The dashboard tells managers what is waiting. | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `note:1.27.0-3` | 1.27.0 | "Customer asked, we had none." Note it from the till; Reorder counts it as demand and lists what customers ask for that you don't stock. | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `note:1.27.0-4` | 1.27.0 | Sold below zero. When two devices sell the last packs of a batch offline, the dashboard lists the batch, who sold it, and links to Stock Count. | BUILT: listed with who sold it; putting it right comes in Stage 5 |
| `note:1.27.0-5` | 1.27.0 | Sync status always in sight: a quiet "Synced 14:05" in the top bar. | TODO |
| `note:1.27.0-6` | 1.27.0 | Commission and staff sales in Reports; set the percentage in Settings → Receipts. | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:1.27.0-7` | 1.27.0 | Your data, as spreadsheets in Settings → Data & backup, and an optional 7 am low-stock email. | TODO |
| `note:1.27.0-8` | 1.27.0 | rxposug.com has a front page with a contact form, a features page, a help guide, articles and a page on moving to RxPOS. Each pharmacy's own address still opens its sign-in. | TODO |
| `note:1.26.0-1` | 1.26.0 | Every control explains itself. Rest the mouse on a button, tab, link, list or field and a tip says what it does: Edit opens the record to change it, Columns chooses the columns shown, Low stock shows the medicines at or below their reorder level, a table… | TODO |
| `note:1.26.0-2` | 1.26.0 | No more empty buttons in table rows. On a computer, a row's action buttons shrink to their icons; a button with only words (View on Purchase History, Edit on Users and others) showed as an empty pill. Those now keep their words. | TODO |
| `note:1.25.0-1` | 1.25.0 | Stock taken off by hand is watched. An adjustment, inventory edit or expired write-off needs a reason from a list (damaged, expired, lost or stolen, count correction, entry mistake, sample, found, other). Above the limit (UGX 50,000 a line by default),… | TODO |
| `note:1.25.0-2` | 1.25.0 | Stock Count asks for a recount of its big lines before the count is posted, and a count that takes off more than the limit needs a manager's approval. | BUILT: as today: live differences, recount, approval, mini count, blind files; cases/counts.json (599 cases) and test/inventory/stock_count_page_test.dart |
| `note:1.25.0-3` | 1.25.0 | Stock controls on the dashboard: shrinkage this month (aim for 2% of the cost of sales or less), by reason and by person, deliveries against the cost of sales for the last 8 weeks, and reminders when no delivery has been recorded for a week, when the… | BUILT: card and figures; shrinkage goals in Settings with Stage 5 |
| `note:1.25.0-4` | 1.25.0 | New report: Reports → Stock → Stock losses, every change made by hand with its reason, who made it and who approved it. | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:1.25.0-5` | 1.25.0 | Expired stock is caught on the way in: Add Stock warns about an expiry date already passed, and an import asks before adding expired stock. Write off all expired does the monthly clean-up in one step. | BUILT: test/features/stock_pages_test.dart, test/features/expiry_page_test.dart |
| `note:1.25.0-6` | 1.25.0 | Every cost price change is in the audit log: Add Stock, Quick Edit and the inventory editor record the cost before and after, and the weekly stock audit says when and why each cost changed. | BUILT: on receiving, and on every price page (2.7a) |
| `note:1.25.0-7` | 1.25.0 | For the owner: a weekly stock-audit email every Monday, the Owner Console shows which app version each device runs, and the daily summary lists the day's stock losses. | TODO |
| `note:1.24.0-1` | 1.24.0 | Every table works the way Add Stock's lines do. Drag a heading to move its column (or use its ← → arrows), drag its right edge to make it wider or narrower (double-click the edge: as wide as its content), click it to sort, and choose the columns shown from… | TODO |
| `note:1.24.0-2` | 1.24.0 | No more hidden rows. Lists show the first 100 rows and more as you scroll, always saying "Showing 100 of 2,340". Quick Edit shows every medicine (filter: In stock or All medicines), and Stock Card lists every medicine. | TODO |
| `note:1.24.0-3` | 1.24.0 | Tabs move and hide: drag a tab, or right-click it for Move left, Move right, Hide, Show hidden tabs and Standard order (Ctrl + Shift + ← → moves the tab in focus). | TODO |
| `note:1.24.0-4` | 1.24.0 | Your layout follows you: the columns, sorting and tabs you set are kept with your sign-in and show on every device you use. Only you receive your layout. | TODO |
| `note:1.24.0-5` | 1.24.0 | Stock stays right (stock audit): a count no longer takes off a sale twice, Scan & count adds a box per scan, counts typed in boxes are caught, a transfer is received once, a delivery edit can't be applied twice, part-returned sales can't also be refunded… | TODO |
| `note:1.24.0-6` | 1.24.0 | Administrators can turn the till's idle lock off (Settings), for a till that should stay open. | TODO |
| `note:1.23.0-1` | 1.23.0 | Receipts print straight to the thermal receipt printer (ESC/POS, USB, network or Bluetooth) and the cash drawer opens on a cash sale. Set it up at This device → Receipt printer, then press Test print to check the printer and the drawer before the first… | NEEDS DEVICE: test/printing with a pretend printer; bytes the same as today's (cases/receipt.json); a real printer: DEVICE_TESTS.md |
| `note:1.23.0-2` | 1.23.0 | Signing the Windows app is coming. The release build is ready to sign it with SSL.com eSigner, so Windows will show RxPOS as the publisher, once the certificate is bought and its secrets are added. 1.23.0's installer is not signed yet. | TODO |
| `note:1.23.0-3` | 1.23.0 | Sign-ins renew themselves every 15 minutes instead of lasting 30 days; a sign-out, a new password or "Sign out everywhere" ends them in the cloud at once (docs/SIGN-IN-AND-UNLOCK.md). | TODO |
| `note:1.23.0-4` | 1.23.0 | The till locks after 5 idle minutes and opens with the quick PIN; "Remember me" is 7 days and reopens locked. | TODO |
| `note:1.23.0-5` | 1.23.0 | Patients' data is encrypted on Windows and Android devices (each device its own key; Windows keeps it with DPAPI). Existing data is encrypted in place at the first start, nothing lost, offline sync unchanged. | TODO |
| `note:1.23.0-6` | 1.23.0 | 17 themes in four groups: the theme menu lists themes by how alike they look: Light (Light, Pharmacy Blue, Pharmacy Green, Royal Purple, Sandstone & Terracotta), Dark (Dark, Midnight Blue, Pharmacy Night, Twilight Violet, Graphite Amber), High contrast… | TODO |
| `note:1.23.0-7` | 1.23.0 | Split pay at the till: one sale paid part in cash, part by card, Mobile Money or bank, part on credit. Each part is booked to its own account; only cash gives change. Receipts, Sales History, Shifts, Close the day, Finance and the report emails show each… | BUILT: test/till/payments_test.dart |
| `note:1.23.0-8` | 1.23.0 | Return part of a sale (Sales History → Refund or return): choose how many of each line come back, in whole packs and kits. A credit note (CN-…) records it; stock goes back to the batch it came from; the insurer's share, then any debt on the sale, comes off… | PROVED: flutter test test/features/returns_flow_test.dart test/sales_history: 14 passed (30 Dec 2026) |
| `note:1.23.0-9` | 1.23.0 | Cash in the drawer counts everything: cash sales (and cash parts), refunds and returns, debts paid in cash, expenses and payments made from Cash at hand, and new Pay cash in / Pay cash out at Shifts. A sale made and refunded in the same shift is no longer… | BUILT: test/shifts/shifts_screen_test.dart |
| `note:1.22.0-1` | 1.22.0 | Selling units: each medicine can be sold by the tablet, pair, half strip, strip or box (Medicine List → Selling units), each with its own retail and wholesale price and the unit the till starts on. A medicine marked "not sold loose" never sells single… | TODO |
| `note:1.22.0-2` | 1.22.0 | Change unit of issue (needs Adjust stock and Medicines): e.g. 1 box = 100 tablets multiplies every batch in every branch, divides prices and costs, keeps the old unit as a pack at its old price and records the change. Reports, refunds and the daily stock… | BUILT: change unit of issue: `flutter test test/inventory` |
| `note:1.22.0-3` | 1.22.0 | Six menu headings: Sell, Stock, People, Money, Reports and Settings. Pages that overlapped share one menu entry and open with tabs at the top: Medicines (Inventory, Medicine List, Quick Edit, Stock Card, Formulations), Messages (Chat, Messages & SMS,… | BUILT: flutter test test/cases (menu cases) and the menu tests in test/widgets/app_flow_test.dart passed |
| `note:1.22.0-4` | 1.22.0 | Extras off by default: Control Centre, the App Library and the home screen are switched on in This device → Extras; the idle shop window in Settings → Alerts & storage (minutes; it never covers the till). | TODO |
| `note:1.22.0-5` | 1.22.0 | A quieter till: search, the sale, the total and pay. Scan Rx moved to Sell → Prescriptions → Scan Prescription (open to anyone who sells); weather alerts wait until you leave the till. | TODO |
| `note:1.22.0-6` | 1.22.0 | Four themes: Light, Dark, High contrast and Brand colour (the pharmacy's colour, set in Settings → Receipts & stock). A retired theme opens as Light or Dark. Colour level, gradient and surface style moved to This device → Look. | TODO |
| `note:1.22.0-7` | 1.22.0 | One style for buttons, spacing and tables (styles/system.css). | TODO |
| `note:1.22.0-8` | 1.22.0 | Updates arrive whole: a file missing from the website is now a plain "not found" that Cloudflare never keeps, and each deploy clears Cloudflare's old copies, so a Windows till is never handed a wrong update file (1.21.0's deploy check caught one Cloudflare… | TODO |
| `note:1.21.0-1` | 1.21.0 | One app. RxPOS is the React app from now on. The Flutter app is retired (kept read-only in `archive/`): the cloud sends every pharmacy to the React app, a browser still on the Flutter web app moves to it at sign-in, and the owner console's "New RxPOS app… | TODO |
| `note:1.21.0-2` | 1.21.0 | Downloads on the web sign-in page are the RxPOS Windows installer (now always `RxPOS-Setup.exe`) and Android app from the newest release. | TODO |
| `note:1.21.0-3` | 1.21.0 | High-accuracy reading of invoices and prescriptions, printed, scanned or handwritten: when the cloud has an Anthropic key, Claude reads each page first and the open models check it or take over (owner console → Features → "High-accuracy reading (Claude)"… | TODO |
| `note:1.21.0-4` | 1.21.0 | Digital PDFs: each page's own text goes with its picture, so names, numbers and batch codes are copied exactly. | TODO |
| `note:react-classic-app-1.20.0-1` | react-classic-app-1.20.0 | The review before receiving (both apps): Receive stock first sums the delivery up (supplier, invoice, date, lines, units, total, new medicines, price changes) and lists what is worth a second look: a date more than 3 days ago (often read off a scanned… | BUILT: cases/delivery.json (2,301 cases) and test/stock |
| `note:react-classic-app-1.20.0-2` | react-classic-app-1.20.0 | Invoice total box on the delivery (filled in from a scan), compared with the lines as you type; a date that is not today says so ("Read from the invoice: check it" after a scan), with Use today. | TODO |
| `note:react-classic-app-1.20.0-3` | react-classic-app-1.20.0 | The website (rxposug.com and each pharmacy's address) opens the classic (React) app again, the owner's choice; the Flutter web app stays at rxposug.com/app/ so work left unsent in it can still go up. | TODO |
| `note:react-classic-app-1.19.1-1` | react-classic-app-1.19.1 | The owner's law is readable at `/ai-policy.txt` (and `/.well-known/ai-policy.txt`) on rxposug.com and api.rxposug.com: a file now, as both sites serve files before the Worker. The approval guard (428) was unchanged. | TODO |
| `note:react-classic-app-1.19.0-1` | react-classic-app-1.19.0 | Scanning invoices: photos are evened out and sharpened before reading; pages read side by side; handwriting conventions ("/=", ditto marks) in the instructions. Lines are matched allowing misread letters, abbreviations (PCM, Amox), generic names, barcodes… | TODO |
| `note:react-classic-app-1.19.0-2` | react-classic-app-1.19.0 | Add Stock: start with the scan; the invoice details fold to one line; lines to check come first and are each ticked "Checked" before Receive; on a phone each line is a card; the supplier's last markup and each medicine's pack are offered again; the next… | BUILT: test/stock/add_stock_screen_test.dart |
| `note:react-classic-app-1.19.0-3` | react-classic-app-1.19.0 | Medicines: Tidy names (house style and AI suggestions, approved one by one); the same item under different names merged on approval (stock moved by "Merge" stock moves, the old name kept as an alias, nothing rewritten). | TODO |
| `note:react-classic-app-1.19.0-4` | react-classic-app-1.19.0 | Shifts: "Start your shift?" on signing in, "End your shift?" on signing out (count the cash, then sign out); past sales outside any shift become rebuilt shifts (no float, no cash count) once the owner approves the list. | BUILT: test/shifts/shifts_screen_test.dart |
| `note:react-classic-app-1.19.0-5` | react-classic-app-1.19.0 | The till opens on In stock, A–Z; no Recent filter; a typed search still finds everything. | TODO |
| `note:react-classic-app-1.19.0-6` | react-classic-app-1.19.0 | Dashboard: cards moved by dragging their grip, resized by their right edge, and a card menu; no trend line or change line on the figure cards; Edit widgets in This device (Flutter). | TODO |
| `note:react-classic-app-1.19.0-7` | react-classic-app-1.19.0 | Everywhere: a right-click or long press opens the page's options; menu counts and the bell highlight only what is new; the theme panel's sections fold; no "Online" card; the pharmacy's name bigger; the phone till's payment details start folded; the "All… | TODO |
| `note:react-classic-app-1.18.0-1` | react-classic-app-1.18.0 | Control Centre (the sliders button in the top bar): dark mode, the gradient, Sheets & gestures, Dynamic Island, Home screen, Tiling, the compact menu, Sync now, the App Library, Lock the till, and auto-lock (Never, 2, 5 or 15 idle minutes). | TODO |
| `note:react-classic-app-1.18.0-2` | react-classic-app-1.18.0 | Till lock screen: the time, the date and what is waiting (messages, expiring and low stock) over a screen that hides the page. It opens with the person's quick PIN or password: checked on the device, else by the cloud's own sign-in (with its limit on wrong… | TODO |
| `note:react-classic-app-1.18.0-3` | react-classic-app-1.18.0 | Home screen: the dashboard's widgets in three sizes, plus a clock and small figures (today's sales, low stock, expiring), and a dock of the main pages. Press and hold (or Edit home screen) to remove, resize, move and add widgets; kept on the device. | TODO |
| `note:react-classic-app-1.18.0-4` | react-classic-app-1.18.0 | App Library: every page this person may open as app icons in folders by menu group, Suggestions first, and a search that lists pages A to Z. | TODO |
| `note:react-classic-app-1.18.0-5` | react-classic-app-1.18.0 | Dynamic Island: messages in a black pill at the top centre that grows to show them. | TODO |
| `note:react-classic-app-1.18.0-6` | react-classic-app-1.18.0 | Sheets & gestures: pop-ups rise from the bottom with a grab handle; drag down to close. | TODO |
| `note:react-classic-app-1.18.0-7` | react-classic-app-1.18.0 | Tiling (wide screens): a second page (lists and look-ups, never the till) tiled beside the one in use. | TODO |
| `note:react-classic-app-1.18.0-8` | react-classic-app-1.18.0 | Flutter apps: Control Centre, the till lock screen (also after a restart), the App Library, Dynamic Island messages, sheets you drag to close, and the 1.17.0 gradient buttons and six presets for the menu and page bands (white words on them, AA). The home… | TODO |
| `note:react-classic-app-1.17.0-1` | react-classic-app-1.17.0 | Gradients (theme menu → Gradient, on each device): | TODO |
| `note:react-classic-app-1.17.0-2` | react-classic-app-1.17.0 | A page background of the theme's own colours: Off, Soft or Bold. Cards stay solid, so words read. | TODO |
| `note:react-classic-app-1.17.0-3` | react-classic-app-1.17.0 | Gradient accents on the main buttons, the open menu item, card headings and toggles. | TODO |
| `note:react-classic-app-1.17.0-4` | react-classic-app-1.17.0 | Six presets for the menu and the banner: Sunrise, Ocean, Forest, Berry, Dusk and Neon. Their words are made readable on both ends of each gradient. | TODO |
| `note:react-classic-app-1.17.0-5` | react-classic-app-1.17.0 | A dark twin for every theme: Dark and System keep the pharmacy's colours (Pharmacy Green stays green at night) instead of switching to Navy Teal. The twins are not in the list; Light and Dark move between them. | TODO |
| `note:react-classic-app-1.17.0-6` | react-classic-app-1.17.0 | Styles (theme menu → Style), each in the theme's colours, light or dark, with matching icon weights: | TODO |
| `note:react-classic-app-1.17.0-7` | react-classic-app-1.17.0 | Linux: GNOME (Adwaita: rounded cards, centred title, pill buttons), KDE Plasma (Breeze: crisp, compact, blue focus), elementary OS (airy, gentle shadows) and Ubuntu (a dock of coloured icons, rounded window cards). | TODO |
| `note:react-classic-app-1.17.0-8` | react-classic-app-1.17.0 | Apple: iOS (big titles, frosted bars, grouped lists, segmented controls, springy) and Liquid Glass (iOS 26: clear glass and capsule bars). | TODO |
| `note:react-classic-app-1.17.0-9` | react-classic-app-1.17.0 | Themes: Terminal (green on black, fixed-width type, a blinking caret) and Ubuntu Yaru (orange on aubergine). | TODO |
| `note:react-classic-app-1.17.0-10` | react-classic-app-1.17.0 | Fewer, clearer themes: look-alikes merged, 31 themes in seven sets: Blues, Greens & Teals, Purples, Warm, Neutral & Lime, Dark (every dark theme) and Multi-colour. A device or an owner's list using a merged theme opens the one it joined: | TODO |
| `note:react-classic-app-1.17.0-11` | react-classic-app-1.17.0 | Cobalt & Warm Amber → Pharmacy Blue; Porcelain & Signal Blue → Electric Blue; Deep Ocean & Cyan → Vibrant Neon. | TODO |
| `note:react-classic-app-1.17.0-12` | react-classic-app-1.17.0 | Lavender and Midnight Indigo → Royal Purple; Obsidian, Purple & Mint → Twilight Slate & Soft Violet. | TODO |
| `note:react-classic-app-1.17.0-13` | react-classic-app-1.17.0 | Sage & Forest Emerald → Emerald Mint; Mint & Warm Coral → Mint Teal; Forest Green → Pharmacy Green. | TODO |
| `note:react-classic-app-1.17.0-14` | react-classic-app-1.17.0 | Amber Gold → Pharmacy Amber; Charcoal & Gold → Graphite Amber; Dark Forest → Pharmacy Night. | TODO |
| `note:react-classic-app-1.17.0-15` | react-classic-app-1.17.0 | Flutter apps: the dark twins, the six styles and the gradient background. The gradient accents and presets follow with 1.18.0. | TODO |
| `note:react-classic-app-1.16.0-1` | react-classic-app-1.16.0 | Menu and top bar: | TODO |
| `note:react-classic-app-1.16.0-2` | react-classic-app-1.16.0 | One menu group open at a time, and pages used now and then (Kits, Formulations, Shelves, Scan Prescription, Drug Quiz) sit under More. | TODO |
| `note:react-classic-app-1.16.0-3` | react-classic-app-1.16.0 | No page counts on the group titles (alert counts stay), a short "Online · RxPOS 1.16.0" chip, and no Premium UI switch (Navy Teal is in the theme menu). | TODO |
| `note:react-classic-app-1.16.0-4` | react-classic-app-1.16.0 | Pin this page and Keyboard & mouse are in the account menu. | TODO |
| `note:react-classic-app-1.16.0-5` | react-classic-app-1.16.0 | Where a page has its own search, the top bar's search shrinks to its icon. | TODO |
| `note:react-classic-app-1.16.0-6` | react-classic-app-1.16.0 | Notices: "Needs attention", the weekly summary and the reminders show on the dashboard only, and never on a phone; the bell keeps them. Messages and calls still show everywhere. | TODO |
| `note:react-classic-app-1.16.0-7` | react-classic-app-1.16.0 | Tips: a small "?" on the page opens its tip; nothing opens on its own (the till's tour still runs once). | TODO |
| `note:react-classic-app-1.16.0-8` | react-classic-app-1.16.0 | Dashboard: | TODO |
| `note:react-classic-app-1.16.0-9` | react-classic-app-1.16.0 | One period picker for the whole page, which the daily chart follows. | TODO |
| `note:react-classic-app-1.16.0-10` | react-classic-app-1.16.0 | The bento row keeps the week at a glance and the next step, with no copies of the chart or the latest sales. | TODO |
| `note:react-classic-app-1.16.0-11` | react-classic-app-1.16.0 | A shorter banner with the date in it. | TODO |
| `note:react-classic-app-1.16.0-12` | react-classic-app-1.16.0 | The setup checklist folds to one line once half is done. | TODO |
| `note:react-classic-app-1.16.0-13` | react-classic-app-1.16.0 | The figure cards' labels fit on one line. | TODO |
| `note:react-classic-app-1.16.0-14` | react-classic-app-1.16.0 | Lists: | TODO |
| `note:react-classic-app-1.16.0-15` | react-classic-app-1.16.0 | One date button everywhere: Today, Yesterday, 7 days, This month, Last month or your own dates. | TODO |
| `note:react-classic-app-1.16.0-16` | react-classic-app-1.16.0 | CSV and PDF are under Export, and Sales History's filters are behind a Filters button. | BUILT: Filters button with a count; exports are three buttons |
| `note:react-classic-app-1.16.0-17` | react-classic-app-1.16.0 | A click on a row opens it. At rest only the ⋯ shows; the actions appear as icons when you point at the row. | TODO |
| `note:react-classic-app-1.16.0-18` | react-classic-app-1.16.0 | Columns empty on every row are left out (Medicine List: Strength, Category, Wholesale). | TODO |
| `note:react-classic-app-1.16.0-19` | react-classic-app-1.16.0 | Inventory tags only what needs a look, and the Walk-in Customer is not in Customers. | TODO |
| `note:react-classic-app-1.16.0-20` | react-classic-app-1.16.0 | Money columns carry the currency in their heading. | TODO |
| `note:react-classic-app-1.16.0-21` | react-classic-app-1.16.0 | Till: the layout, the customer display, Training and the keys are in one ⚙ menu. | BUILT: test/printing/second_screen_test.dart |
| `note:react-classic-app-1.16.0-22` | react-classic-app-1.16.0 | Reports: the groups and their reports sit on one row, with no shortcut cards. | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:react-classic-app-1.16.0-23` | react-classic-app-1.16.0 | This device: Log out is a normal button, and the app version and the AI doctor are at the end. | TODO |
| `note:react-classic-app-1.16.0-24` | react-classic-app-1.16.0 | Forms: help sits under each field, the buttons stay in view, and dialogs use two columns on a PC. | TODO |
| `note:react-classic-app-1.16.0-25` | react-classic-app-1.16.0 | Everywhere: | TODO |
| `note:react-classic-app-1.16.0-26` | react-classic-app-1.16.0 | One spacing scale, three heading sizes and three kinds of button. | TODO |
| `note:react-classic-app-1.16.0-27` | react-classic-app-1.16.0 | Light themes sit on a near-white page, and tables have quieter tints. | TODO |
| `note:react-classic-app-1.16.0-28` | react-classic-app-1.16.0 | Numbers roll up once per session, and pages no longer rise in. | TODO |
| `note:react-classic-app-1.16.0-29` | react-classic-app-1.16.0 | The theme menu shows six recommended themes, with every theme under "All themes". | TODO |
| `note:react-classic-app-1.16.0-30` | react-classic-app-1.16.0 | Icon-only buttons are labelled. | TODO |
| `note:react-classic-app-1.15.0-1` | react-classic-app-1.15.0 | 41 themes in six sets (both apps). Every set has new palettes: Blues (Porcelain & Signal Blue, Midnight Navy & Sky, Cobalt & Warm Amber, Deep Ocean & Cyan), Greens (Mist Gray, Teal & Lilac, Sage & Forest Emerald, Graphite & Lime Spark, Mint & Warm Coral),… | TODO |
| `note:react-classic-app-1.15.0-2` | react-classic-app-1.15.0 | The glossy Pharmacy themes: Pharmacy Blue, Green, Purple, Amber and Night. They have a gradient menu with an online chip, a welcome banner, and the four figure cards each in its own colour. | TODO |
| `note:react-classic-app-1.15.0-3` | react-classic-app-1.15.0 | A Multi-colour set: Cool & Crisp, Vibrant Neon and Neon Indigo (a neon indigo dashboard). Charts and tables use five colours. | TODO |
| `note:react-classic-app-1.15.0-4` | react-classic-app-1.15.0 | Every colour is checked for readability (WCAG AA) in both apps. Warnings keep their meaning: OK is green, low stock amber, expired red. | TODO |
| `note:flutter-app-next-build-1` | flutter-app-next-build | A faster till after each sale: a sale changes stock, not medicines, so the app keeps its medicine list (the pharmacy's medicines with the 9,710-medicine catalogue, sorted) and its lookups, and only the stock figures update. The list is built again only… | TODO |
| `note:react-classic-app-1.14.1-1` | react-classic-app-1.14.1 | Whole amounts on the dashboard (the owner's choice): the figure cards show UGX 152,000 rather than UGX 152K. Short amounts are a setting: This device → Amounts → Short (UGX 152K). Both apps; receipts, reports and lists always show the whole amount. | TODO |
| `note:react-classic-app-1.14.0-1` | react-classic-app-1.14.0 | Dates (classic app): every date is shown and typed in the format chosen in This device → Date format (DD/MM/YYYY by default). A computer set to US English no longer shows 2 November as 11/2/2026, the date boxes no longer show mm/dd/yyyy, and Expenses,… | TODO |
| `note:react-classic-app-1.14.0-2` | react-classic-app-1.14.0 | Nothing cut off: the till's title, medicine names (three lines on a tile) and "No items yet" on phones; the menu's headings and page names (shortcut keys show when you point at an item); the line under each figure card (two lines); the Audit Log's filter… | TODO |
| `note:react-classic-app-1.14.0-3` | react-classic-app-1.14.0 | Readable colours: on the light-coloured themes (Sky Blue, Ocean Cyan, Emerald Mint, Amber Gold, Lime on Charcoal) links, totals and names on the Flutter app's screens use the theme's readable shade, not the pale button colour. | TODO |
| `note:react-classic-app-1.14.0-4` | react-classic-app-1.14.0 | Status colours: OK is green, warnings amber, and danger (expired, out of stock, errors) red in every theme, each readable on its own pill. The rest of each theme keeps its two colours. | TODO |
| `note:react-classic-app-1.14.0-5` | react-classic-app-1.14.0 | Themes: four dark themes (RxPOS Navy Teal plus Midnight Blue, Dark Forest and Graphite Amber) in a Dark set; Steel Blue moved to Blues and Sage to Greens; "Charcoal Lime" and "Lime Charcoal" are now "Lime on Charcoal" and "Charcoal on Lime". Both apps'… | TODO |
| `note:react-classic-app-1.14.0-6` | react-classic-app-1.14.0 | Nothing in the way: the raised Sell button no longer covers the end of a page on phones; one place to choose the client on the Flutter till (with New client on it); no keyboard hints such as (F8) on phones. | TODO |
| `note:react-classic-app-1.14.0-7` | react-classic-app-1.14.0 | Shorter menu: the 17 medicine pages are in two groups, Stock and Medicines. | TODO |
| `note:react-classic-app-1.14.0-8` | react-classic-app-1.14.0 | Empty pages: a clear picture and words, and the next step as a button (Open the till, Add client, Receive stock). | TODO |
| `note:react-classic-app-1.13.0-1` | react-classic-app-1.13.0 | The till | TODO |
| `note:react-classic-app-1.13.0-2` | react-classic-app-1.13.0 | Undo instead of "Are you sure?" when removing a line, clearing the sale or a held sale (money and stock that are already saved still ask first). | TODO |
| `note:react-classic-app-1.13.0-3` | react-classic-app-1.13.0 | Phones: the total and Charge always in view; the sale opens as a pull-up sheet. | TODO |
| `note:react-classic-app-1.13.0-4` | react-classic-app-1.13.0 | Bigger − / + on each line; Enter in a quantity goes back to the search; a short pulse and a light tap on add. | TODO |
| `note:react-classic-app-1.13.0-5` | react-classic-app-1.13.0 | Medicine photos on the tiles (camera or file in the medicine form), the first letter when there is none. | TODO |
| `note:react-classic-app-1.13.0-6` | react-classic-app-1.13.0 | A customer display for a second screen; training mode that saves nothing; a short tour on the first visit. | NEEDS DEVICE: test/printing/second_screen_test.dart; SecondScreen.kt compiles; a real second screen: DEVICE_TESTS.md |
| `note:react-classic-app-1.13.0-7` | react-classic-app-1.13.0 | Refunds over a set amount need a manager's PIN or password; the approver is kept with the refund. | PROVED: flutter test test/features/returns_flow_test.dart test/sales_history: 14 passed (30 Dec 2026) |
| `note:react-classic-app-1.13.0-8` | react-classic-app-1.13.0 | The dashboard | TODO |
| `note:react-classic-app-1.13.0-9` | react-classic-app-1.13.0 | Daily bars with their amounts and an average line; tighter figure cards with short amounts (UGX 1.2M); the best day and busiest hour; a busy-hours chart; a setup checklist for a new pharmacy; "What's new" after an update. | TODO |
| `note:react-classic-app-1.13.0-10` | react-classic-app-1.13.0 | Tables and lists | TODO |
| `note:react-classic-app-1.13.0-11` | react-classic-app-1.13.0 | Sticky headings and totals, columns to choose, a bar for ticked rows, editing price and reorder level in the table (audited), arrow keys, "load more", details beside the list on wide screens, stock bars, swipe actions and pull to refresh on phones, and… | TODO |
| `note:react-classic-app-1.13.0-12` | react-classic-app-1.13.0 | Forms | TODO |
| `note:react-classic-app-1.13.0-13` | react-classic-app-1.13.0 | Checks as you leave a field, "Draft saved" times, (?) help on tricky fields, instant saves with a cloud tick, amounts with commas, phone numbers that format, the first field ready, phone-sized pop-ups, clear "this will delete…" dialogs. | TODO |
| `note:react-classic-app-1.13.0-14` | react-classic-app-1.13.0 | Look | TODO |
| `note:react-classic-app-1.13.0-15` | react-classic-app-1.13.0 | One text scale, text-size presets, patterned chart lines, 44 px touch targets, one date control with presets, the pharmacy's own logo everywhere (Settings → Pharmacy), a branded sign-in with a PIN pad and recent staff, an opening screen and a friendly… | TODO |
| `note:react-classic-app-1.13.0-16` | react-classic-app-1.13.0 | Pages | TODO |
| `note:react-classic-app-1.13.0-17` | react-classic-app-1.13.0 | Expiry calendar, shelf map, Ctrl+K suggestions, a clear offline banner, "Edited by" on records, the audit log in sentences, chat typing and read ticks, the phone's bottom bar chosen on the device, a summary line on each report. | TODO |
| `note:react-classic-app-1.13.0-18` | react-classic-app-1.13.0 | Buying stock | TODO |
| `note:react-classic-app-1.13.0-19` | react-classic-app-1.13.0 | The supplier's invoice beside the Add Stock form; checking an order by scanning each pack (missing and extra said before receiving); each supplier's last price on an order line; stock in the other branches. | TODO |
| `note:react-classic-app-1.12.0-1` | react-classic-app-1.12.0 | Cleaner | TODO |
| `note:react-classic-app-1.12.0-2` | react-classic-app-1.12.0 | The dashboard greeting no longer repeats the search box and the bell: they are in the top bar. | TODO |
| `note:react-classic-app-1.12.0-3` | react-classic-app-1.12.0 | Ordinary sales carry no "Paid" or "completed" pill (Sales History, Latest sales); only Owing and Refunded stand out. | BUILT: an ordinary sale has plain text |
| `note:react-classic-app-1.12.0-4` | react-classic-app-1.12.0 | A page tip shows once: the next visit it is gone, even without "Got it". | TODO |
| `note:react-classic-app-1.12.0-5` | react-classic-app-1.12.0 | Equal medicine tiles at the till: names on up to two lines, the stock pill beside the expiry pill. | TODO |
| `note:react-classic-app-1.12.0-6` | react-classic-app-1.12.0 | Polish | TODO |
| `note:react-classic-app-1.12.0-7` | react-classic-app-1.12.0 | Three corner sizes everywhere (8 chips and pills, 12 buttons and fields, 18 cards) and one spacing scale. | TODO |
| `note:react-classic-app-1.12.0-8` | react-classic-app-1.12.0 | Dark themes: cards a clearer step above the page, under a hairline. | TODO |
| `note:react-classic-app-1.12.0-9` | react-classic-app-1.12.0 | Compact tables on This device: 36 px rows, more lines on the screen. | TODO |
| `note:react-classic-app-1.12.0-10` | react-classic-app-1.12.0 | Payment methods on one line, the F-key bar fits, menu labels on one line, full-strength sales bars, one strong button per area at the till (Charge), rises and falls as ▲ + / ▼ −. | TODO |
| `note:react-classic-app-1.12.0-11` | react-classic-app-1.12.0 | Safety | TODO |
| `note:react-classic-app-1.12.0-12` | react-classic-app-1.12.0 | One real red, only for what blocks a sale: "Expired · blocked" and "Out of stock". Everything else keeps the theme's two colours. | TODO |
| `note:react-classic-app-1.12.0-13` | react-classic-app-1.12.0 | A bigger total at the till; the total and the change grow while cash is typed, and short of the total it says what is still due. | TODO |
| `note:react-classic-app-1.12.0-14` | react-classic-app-1.12.0 | A clear "Sale complete · Receipt R…" banner with Print and New sale at the top. | BUILT: the banner at the top of the receipt after a sale |
| `note:react-classic-app-1.12.0-15` | react-classic-app-1.12.0 | A clear keyboard focus ring in the theme's colour. | TODO |
| `note:react-classic-app-1.12.0-16` | react-classic-app-1.12.0 | More | TODO |
| `note:react-classic-app-1.12.0-17` | react-classic-app-1.12.0 | Small 7-day trend lines in the dashboard's figure cards. | TODO |
| `note:react-classic-app-1.12.0-18` | react-classic-app-1.12.0 | The theme menu previews a theme while the pointer is on it. | TODO |
| `note:react-classic-app-1.12.0-19` | react-classic-app-1.12.0 | Pages show their shape while they load instead of a spinner. | TODO |
| `note:react-classic-app-1.11.0-1` | react-classic-app-1.11.0 | 15 two-colour themes in five sets (both apps), from the owner's references and review. Every page of a theme keeps to its two colours: colour 1 is strong (the menu's pill, buttons, the open tab, headings), colour 2 is the soft tint of the page, cards and… | TODO |
| `note:react-classic-app-1.11.0-2` | react-classic-app-1.11.0 | Blues: Electric Blue, Sky Blue, Ocean Cyan | TODO |
| `note:react-classic-app-1.11.0-3` | react-classic-app-1.11.0 | Greens: Forest Green, Emerald Mint, Mint Teal (the light theme new devices start on) | TODO |
| `note:react-classic-app-1.11.0-4` | react-classic-app-1.11.0 | Purples: Royal Purple, Lavender, Midnight Indigo | TODO |
| `note:react-classic-app-1.11.0-5` | react-classic-app-1.11.0 | Warm & Lime: Amber Gold, Charcoal Lime, Lime Charcoal | TODO |
| `note:react-classic-app-1.11.0-6` | react-classic-app-1.11.0 | Dark & Calm: RxPOS Navy Teal (the dark theme, and Premium UI), Steel Blue, Sage | TODO |
| `note:react-classic-app-1.11.0-7` | react-classic-app-1.11.0 | Only these 15 themes. The accent presets (both apps) and the Flutter design systems are gone, so nothing can put other colours on a page; a device that used one keeps its theme, or moves to Mint Teal. | TODO |
| `note:react-classic-app-1.11.0-8` | react-classic-app-1.11.0 | The menu, as Charcoal Lime: a deep menu in the theme's own colour, its pages as light soft-glass buttons and the open page a solid bright pill. | TODO |
| `note:react-classic-app-1.11.0-9` | react-classic-app-1.11.0 | Your account is top right, beside the theme button: a drop-down with Change my password, quick PIN, two-step sign-in, Sync now and Log out. It used to be at the foot of the menu. | TODO |
| `note:react-classic-app-1.11.0-10` | react-classic-app-1.11.0 | The logo follows the theme, in the menu, on the sign-in page and on the browser tab. | TODO |
| `note:react-classic-app-1.11.0-11` | react-classic-app-1.11.0 | Lighter table stripes on every theme; the column headings keep their colour. | TODO |
| `note:react-classic-app-1.11.0-12` | react-classic-app-1.11.0 | No sync button while all is well. The sync pill shows only when the device is offline or something needs you (changes the cloud refused, sign in again). F5 and the account menu's Sync now still sync. | TODO |
| `note:react-classic-app-1.11.0-13` | react-classic-app-1.11.0 | No pin on the Dashboard (it is always at the top of the menu). | TODO |
| `note:react-classic-app-1.10.6-1` | react-classic-app-1.10.6 | Tablets (Flutter): on a tablet held upright (600–900 dp wide) the app now shows a slim menu down the side, in place of the phone's bottom bar; phones and computers look as before. | TODO |
| `note:react-classic-app-1.10.6-2` | react-classic-app-1.10.6 | Barcode scanners on the Flutter till (computers): a scan is caught even when the search box doesn't have the cursor (after a click on a button, say), and goes to the sale as if typed in the search box. Typing in other boxes is never taken over. | BUILT: test/scan |
| `note:react-classic-app-1.10.6-3` | react-classic-app-1.10.6 | Device errors (owner console): "devices" now counts the different devices that reported an error, not the number of reports (audit P2-10). | TODO |
| `note:react-classic-app-1.10.5-1` | react-classic-app-1.10.5 | A proper refund sheet (both apps). Before a refund, one sheet shows each line and the batch its stock goes back to (a kit: each of its medicines), the money going back and how ("Give UGX 3,000 back from the cash drawer", "Send it back by Mobile Money:… | PROVED: flutter test test/features/returns_flow_test.dart test/sales_history: 14 passed (30 Dec 2026) |
| `note:react-classic-app-1.10.5-2` | react-classic-app-1.10.5 | Each role lands on its own page. After signing in, pharmacists, dispensers and cashiers (and any custom role that sells but doesn't see reports) open on the till; administrators and managers on the dashboard. A page opened from a link still opens that page. | TODO |
| `note:react-classic-app-1.10.5-3` | react-classic-app-1.10.5 | The phone's bottom bar only offers pages the role may open. A cashier used to see "Stock", which sent them back home. Now they get Home, Clients, Sell and Sales; the manager's bar is unchanged. | BUILT: flutter test test/cases (menu cases) and the menu tests in test/widgets/app_flow_test.dart passed |
| `note:react-classic-app-1.10.5-4` | react-classic-app-1.10.5 | Function keys under the till (computers). A thin bar shows what F2–F10 do there (Retail or Wholesale, Add stock, Sales, Inventory, Search, Charge, Proforma, all keys). Each key can be clicked and follows this device's own key map. × hides it on this… | TODO |
| `note:react-classic-app-1.10.5-5` | react-classic-app-1.10.5 | Flutter till: medicine tiles are a little taller, so a long price row no longer overflows. | TODO |
| `note:react-classic-app-1.10.5-6` | react-classic-app-1.10.5 | The top 10 themes (both apps). 36 themes are now 10, chosen for working speed, clear colour coding on every page, readability and smooth transitions, each with three colours at most (a neutral base, the menu colour and one brand colour). They are grouped… | TODO |
| `note:react-classic-app-1.10.5-7` | react-classic-app-1.10.5 | Security (audit P2-7): a device keeps the cloud sign-in of the last person who signed in with their password. Someone who then unlocks it with a quick PIN, fingerprint or offline password keeps selling and syncing as before, but is asked for their own… | TODO |
| `note:react-classic-app-1.10.5-8` | react-classic-app-1.10.5 | A new sign-in page (both apps): one rounded frame, a pale brand panel in the theme's colour with soft shapes and a short headline, and a clean "Welcome back" form with a large Sign in button. | TODO |
| `note:react-classic-app-1.10.4-1` | react-classic-app-1.10.4 | Owner alerts: a device error reported within 30 minutes of the last error email is now in the next email (before, it was never emailed); the first "RxPOS problem" email is tried again when it fails to send (before, the owner heard nothing for the whole… | TODO |
| `note:react-classic-app-1.10.4-2` | react-classic-app-1.10.4 | Privacy of error reports: the cloud removes emails, phone numbers and long numbers from error reports itself, whatever device sent them; the Flutter app no longer sends the screen's search or record id. | TODO |
| `note:react-classic-app-1.10.4-3` | react-classic-app-1.10.4 | Restore: the restore tool asks which cloud to write to (`RXPOS_API`) and never assumes the live one. | TODO |
| `note:react-classic-app-1.10.3-1` | react-classic-app-1.10.3 | Refunds count on the day they happen. The evening summary email, the scheduled Excel reports and the daily stock sheet used to leave a refunded sale out of its own day. Now the sale stays on the day it was made and the refund takes its money, profit and… | TODO |
| `note:react-classic-app-1.10.3-2` | react-classic-app-1.10.3 | What the reports show: "Sales made", "Refunds made" and "Sales after refunds"; takings by payment and by branch after refunds; a new Refunds sheet (refund date, receipt, sale date, who refunded it); "Sales by medicine" net of refunds; a "refunded on"… | TODO |
| `note:react-classic-app-1.10.3-3` | react-classic-app-1.10.3 | Old refunds recorded before the app kept the refund date stay on their sale's day. | TODO |
| `note:react-classic-app-1.10.2-1` | react-classic-app-1.10.2 | Safer sales: a serious allergy or interaction warning now needs "Sell anyway" and a reason, kept in the audit log; walk-in customers show "Allergies unknown"; the prescription check no longer confirms on a stray Enter. | TODO |
| `note:react-classic-app-1.10.2-2` | react-classic-app-1.10.2 | Nothing lost or counted twice: Receive stock, Charge (Flutter), refunds, sale edits and stock-count posts can't run twice or overwrite a newer copy; a failed save says so; a Mobile Money payment whose sale didn't save offers "Retry saving this sale"; a… | TODO |
| `note:react-classic-app-1.10.2-3` | react-classic-app-1.10.2 | Stock and money: stock can't be taken out with no sale behind it; a sale's takings can't be moved to another account by a seller; reopening a closed day needs an administrator. | TODO |
| `note:react-classic-app-1.10.2-4` | react-classic-app-1.10.2 | Sign-in: reset codes, sign-in locks and the owner lock hold even against many tries at once; signing someone out, disabling them or resetting their password also ends their live connection (calls, instant updates). | TODO |
| `note:react-classic-app-1.10.2-5` | react-classic-app-1.10.2 | Privacy: private chats reach only the two people in them; cashiers no longer receive bank and supplier balances; a deleted pharmacy's figures are removed everywhere. | TODO |
| `note:react-classic-app-1.10.2-6` | react-classic-app-1.10.2 | Limits: SMS counts every phone and message part; files being sent count towards a pharmacy's storage. | TODO |
| `note:react-classic-app-1.10.2-7` | react-classic-app-1.10.2 | Reports: times on the sales sheet in East Africa time; the daily stock sheet no longer fails on an undated record; out-of-stock medicines appear as low stock; one pharmacy's bad record no longer stops everyone's daily email. | TODO |
| `note:react-classic-app-1.10.2-8` | react-classic-app-1.10.2 | Exports: CSV files can no longer carry spreadsheet formulas. | TODO |
| `note:react-classic-app-1.10.2-9` | react-classic-app-1.10.2 | Accessibility: dialogs keep the keyboard inside them; the sale total is read out; larger cart inputs; warning colours readable in the Flutter app. | TODO |
| `note:flutter-app-2.1-next-build-1` | flutter-app-2.1-next-build | Kits in the Flutter app. The Kits screen (Medicine inventory → Kits): build and edit kits, ready-made kits, kit sales by period, labels, switch off, delete. At the till: kit tiles in their own colour with a KIT badge, what they hold and how many can be… | TODO |
| `note:flutter-app-2.1-next-build-2` | flutter-app-2.1-next-build | Sign-ins: Sign out everywhere else (account card), and an administrator can sign a staff member out on every device (Users). | TODO |
| `note:flutter-app-2.1-next-build-3` | flutter-app-2.1-next-build | Calendar link: refills with initials only, and Replace link (the old one stops working), in the link's ⋮ menu. | TODO |
| `note:react-classic-app-1.10.1-1` | react-classic-app-1.10.1 | Every list and table (classic app): each row has its own colour, a stripe down its left edge and a light tint across it; each column heading has its own colour band; grid lines separate rows and columns. On phones, where a list turns into cards, the whole… | TODO |
| `note:react-classic-app-1.10.1-2` | react-classic-app-1.10.1 | The till: each line of the sale has its own colour; kit lines keep their kit colour. | TODO |
| `note:react-classic-app-1.10.1-3` | react-classic-app-1.10.1 | Flutter app: Add Stock in colour (each line its own colour with a numbered badge, a colour band per column, grid lines, tinted supplier and invoice panels, highlighted total), and the same row colours on its lists: inventory, medicines, sales history, the… | TODO |
| `note:react-classic-app-1.10.0-1` | react-classic-app-1.10.0 | Add Stock in colour. Every line has its own colour (a stripe, a numbered badge and a light tint across the row) that stays with it when other lines are removed; every column heading has its own colour band that moves with the column; grid lines between… | BUILT: colours follow the chosen look |
| `note:react-classic-app-1.10.0-2` | react-classic-app-1.10.0 | Kits (Medicine Inventory → Kits): build a kit from medicines in stock, e.g. an HIV Test Kit = test strip + lancets + alcohol swabs + water for injection, plus service lines such as a testing fee. A kit has no stock of its own: the till shows how many can… | BUILT: test/features/stock_pages_test.dart |
| `note:react-classic-app-1.10.0-3` | react-classic-app-1.10.0 | Kits at the till look different from other stock: their colour, icon, a KIT badge, what they hold, "Can make N" and their warning. A warning can be one the cashier must tick before charging (written to the audit log). | TODO |
| `note:react-classic-app-1.10.0-4` | react-classic-app-1.10.0 | Swap at the till: when a medicine in a kit runs short, swap it for a similar one for that sale only; the receipt and the audit log say so. | TODO |
| `note:react-classic-app-1.10.0-5` | react-classic-app-1.10.0 | Ready-made kits: HIV test, malaria RDT, pregnancy test, injection set, wound dressing and mama kit, matched to your own medicines by name. | BUILT: test/features/stock_pages_test.dart |
| `note:react-classic-app-1.10.0-6` | react-classic-app-1.10.0 | Kit labels with a barcode from the Kits page; scanning one at the till adds the kit. | BUILT: test/features/stock_pages_test.dart |
| `note:react-classic-app-1.10.0-7` | react-classic-app-1.10.0 | Kits running low: the dashboard and the menu say when a kit can be made 3 times or fewer, and which medicine holds it back. | TODO |
| `note:react-classic-app-1.10.0-8` | react-classic-app-1.10.0 | Receipts and invoices list a kit's contents. A refund puts each medicine back in the batches it came from. Kit sales and their profit are on the Kits page; reorder levels and consumption count the medicines kits use. Kits stay out of Inventory, Add Stock,… | TODO |
| `note:react-classic-app-1.10.0-9` | react-classic-app-1.10.0 | The till: the Enter of a barcode scanner no longer confirms a dialog the scan opens; "Only 3 in stock in stock" now reads "Only 3 in stock". | BUILT: the Enter of a scan never presses a dialog: test/scan |
| `note:react-classic-app-1.10.0-10` | react-classic-app-1.10.0 | Flutter app: kits are kept out of its lists, a kit sale is refunded correctly, and kit sales are corrected in the React app. Building and selling kits and the colourful Add Stock come to the Flutter app later (PARITY.md). | TODO |
| `note:react-classic-app-1.9.3-1` | react-classic-app-1.9.3 | Each role receives only what its screens use. A cashier's device no longer downloads expenses, bank transactions, loans, deliveries or the audit log. A shared till keeps what its manager needs offline, and devices that existed before keep the old view for… | TODO |
| `note:react-classic-app-1.9.3-2` | react-classic-app-1.9.3 | Safer sales: moving a sale to another day or cashier needs *Edit sales*; stock taken or returned must match its sale; a proforma must be the real, matching quotation; prices cut at the till count towards the role's discount limit. Anything unusual is shown… | TODO |
| `note:react-classic-app-1.9.3-3` | react-classic-app-1.9.3 | No silent losses: a change older than the cloud's copy (a device clock that is behind) is listed on This device, the cloud's copy is put on the device, and the classic app warns when the clock is wrong. | TODO |
| `note:react-classic-app-1.9.3-4` | react-classic-app-1.9.3 | Sign-ins: a new or reset password signs the person out on their other devices; new Sign out everywhere else (account card) and Sign out on every device (Users & roles). The web version's sign-out ends that sign-in. | TODO |
| `note:react-classic-app-1.9.3-5` | react-classic-app-1.9.3 | Two-step sign-in: recovery codes for a lost phone (both apps), and only an administrator, or your RxPOS provider, can switch off an administrator's two-step sign-in. | TODO |
| `note:react-classic-app-1.9.3-6` | react-classic-app-1.9.3 | Files in chat can no longer be replaced by someone else, and are checked when they arrive. | TODO |
| `note:react-classic-app-1.9.3-7` | react-classic-app-1.9.3 | Calendar: the link is for staff who handle prescriptions or reminders, can be replaced by an administrator, and can show refills with initials only. | TODO |
| `note:react-classic-app-1.9.3-8` | react-classic-app-1.9.3 | Hub: optional HTTPS; plain http only on the pharmacy's own network. The apps won't send a password over plain http to the internet. | TODO |
| `note:react-classic-app-1.9.3-9` | react-classic-app-1.9.3 | Updated PDF reader (invoice scanning), page navigation library and the Windows app's Electron. | TODO |
| `note:react-classic-app-1.9.2-1` | react-classic-app-1.9.2 | Web sign-in: Browser or app? Both web versions explain when to stay in the browser (nothing to install, online only, nothing kept on the computer) and when to install the app (keeps selling offline, scanners and printers, PIN or fingerprint sign-in,… | TODO |
| `note:react-classic-app-1.9.2-2` | react-classic-app-1.9.2 | Sign-in: an icon inside the email and password boxes and a larger Sign in button. | TODO |
| `note:react-classic-app-1.9.2-3` | react-classic-app-1.9.2 | This device: your account. Your name, email and role at the top, with Change password, Quick PIN, Fingerprint / Windows Hello (where the device has it) and Two-step sign-in, and a red Log out row. Each still asks for your current password where it changes… | TODO |
| `note:react-classic-app-1.9.2-4` | react-classic-app-1.9.2 | Reports: quick report cards. Today's sales, Expiring stock, Purchases this month and Expenses this month, one tap each (the dates and the report are set for you; the date boxes still change them). | TODO |
| `note:react-classic-app-1.9.2-5` | react-classic-app-1.9.2 | Status pills: purchase orders show Draft / Sent / Received as a pill with a mark and the word, not colour alone. | BUILT: test/purchases/reorder_page_test.dart, test/features/reorder_test.dart, shared cases (buying) |
| `note:react-classic-app-1.9.2-6` | react-classic-app-1.9.2 | Phone till at large text (Flutter): the payment options fold behind one row so the sale's lines keep their room; the total and Charge always stay in view. | TODO |
| `note:react-classic-app-1.9.1-1` | react-classic-app-1.9.1 | Purchase orders (both apps): a review before any order is saved, one group per supplier actually chosen (cheapest, last or picked by hand), with estimated totals, lines without a known price flagged and a note to confirm prices. Order quantities can be… | TODO |
| `note:react-classic-app-1.9.1-2` | react-classic-app-1.9.1 | Inventory (Windows / Android): every match is counted, totalled and exported (the list used to stop at 300); rows load 300 at a time with "Showing X of Y" and Show more. Expiring / Expired look at every batch, so a medicine with an expired batch and one… | TODO |
| `note:react-classic-app-1.9.1-3` | react-classic-app-1.9.1 | Reports and dashboard: a scope line on every report (branch, dates, what it counts) that also goes on the PDF; the dashboard says the branch, period and what sales and gross profit count. Expenses have no branch: the expense card and the Expenses / Income… | BUILT: cases/reports.json (342 cases match), reports_page_test.dart |
| `note:react-classic-app-1.9.1-4` | react-classic-app-1.9.1 | Till: a finished sale says whether it is only saved on this device or saved and synced (other devices see it once it syncs). Cart lines say Rx only, CD · register or expired stock (with the recorded reason) in words. | TODO |
| `note:react-classic-app-1.9.1-5` | react-classic-app-1.9.1 | Add Stock (web): the help, markup field and empty price box say what really happens: the unit cost is the line total ÷ quantity, and the retail price stays as it is unless you type one or tap "Use". | TODO |
| `note:react-classic-app-1.9.1-6` | react-classic-app-1.9.1 | Sign-in: optional fingerprint / face unlock on Android and Windows Hello on Windows through the system's own check (RxPOS never sees biometric data; a random unlock key lives in the system's secure storage). One person per device; set up only after a… | TODO |
| `note:react-classic-app-1.9.0-1` | react-classic-app-1.9.0 | Dashboard: period chips (Today, 1M, 6M, 12M, YTD) with each figure's ↑ / ↓ against the period before; one sales chart (Daily or Monthly) with a tooltip and Export (figures as CSV, or a picture); Stock health, a gauge with what drives it (expiring, expired,… | TODO |
| `note:react-classic-app-1.9.0-2` | react-classic-app-1.9.0 | Settings and This device: settings in labelled groups, each with an icon and a line on what it is for; a search that takes you to any setting; quick switches that save at once; rarely changed reordering options under Advanced; and a red Danger zone whose… | TODO |
| `note:react-classic-app-1.9.0-3` | react-classic-app-1.9.0 | Sidebar: no Recent list; every group folds (Pinned too) and shows how many pages it holds; a + beside Sales, People, Medicine Inventory and Finance for the most common "new …". | TODO |
| `note:react-classic-app-1.9.0-4` | react-classic-app-1.9.0 | Fewer tabs: Reports' nine tabs are three groups (Sales, Money, Stock); Inventory and Expiry filter with chips beside the search; held sales, drafts and supplier prices open from a button with "‹ back". | TODO |
| `note:react-classic-app-1.9.0-5` | react-classic-app-1.9.0 | Compact everywhere: one type and spacing scale, smaller controls and tables, quieter top bar, small "Tip" chips instead of banners, smaller empty states; one action per table row with the rest on hover; on phones every list is one card per row and toolbars… | TODO |
| `note:react-classic-app-1.9.0-6` | react-classic-app-1.9.0 | Motion: cards rise in one after another, numbers count up, chart lines draw in, the gauge fills, tooltips pop, menu groups slide open. Off when the device asks for reduced motion. | TODO |
| `note:react-classic-app-1.9.0-7` | react-classic-app-1.9.0 | Five new themes from the references: Royal Violet, Cobalt Blue, Soft Grey, Sage Garden and Ember Forge. | TODO |
| `note:react-classic-app-1.8.8-1` | react-classic-app-1.8.8 | Correcting a delivery works like Add stock: in Purchase history, Edit purchase no longer lets you type the unit cost. Type the line total from the invoice and the unit cost is worked out as line total ÷ quantity. Change the quantity afterwards and the… | BUILT: test/purchases/purchase_history_test.dart, shared cases (putback) |
| `note:react-classic-app-1.8.7-1` | react-classic-app-1.8.7 | No pause for the daily backup copy: the Windows and Android apps keep a copy of the pharmacy each day to undo mistakes. It is now made in the background, straight from what is saved on the device, so the till never stops for it, however big the pharmacy.… | TODO |
| `note:react-classic-app-1.8.6-1` | react-classic-app-1.8.6 | Shop window (idle screen) with AI: once a day the AI picks the medicines worth showing from those the screen may already show customers (never prescription-only or controlled), writes a short headline and a plain line for each, and adds a few seasonal… | TODO |
| `note:react-classic-app-1.8.6-2` | react-classic-app-1.8.6 | 3D carousel: on wide screens the cards before and after lean back on either side of the one in front. | TODO |
| `note:react-classic-app-1.8.6-3` | react-classic-app-1.8.6 | Offline, without the cloud or with AI switched off, the screen shows its own picks, the WHO tips and the drawn pictures, as before. | TODO |
| `note:react-classic-app-1.8.5-1` | react-classic-app-1.8.5 | Dashboard: today's figures (sales, gross profit, expenses and transactions, each against yesterday) are back at the top, with the new bento row (period sales, daily bars, latest receipts, the next step) just below them. | TODO |
| `note:react-classic-app-1.8.4-1` | react-classic-app-1.8.4 | Faster: sync runs in the background and waits for a quiet moment, so typing, tapping and moving between pages stay quick while it works. The till, Inventory and Add Stock open several times faster, and large lists draw in steps. The Flutter app re-reads… | TODO |
| `note:react-classic-app-1.8.4-2` | react-classic-app-1.8.4 | Navigation: on phones the bottom bar floats as a pill and More opens every page as a sheet, each with a line on what it is for and the pharmacy's next step on top (expiring stock, low stock, the cash-up). On wide screens This device → Navigation offers the… | TODO |
| `note:react-classic-app-1.8.4-3` | react-classic-app-1.8.4 | Gold Night: a new dark theme in black, ivory and gold. | TODO |
| `note:react-classic-app-1.8.4-4` | react-classic-app-1.8.4 | Dashboard: a new top row with Today / 7 days / 30 days, the sales against the period before, daily bars (tap a day for its sales), the latest receipts marked Paid, Owing or Refunded, and the next step. | TODO |
| `note:react-classic-app-1.8.4-5` | react-classic-app-1.8.4 | Notes & SOPs (under People): pages for procedures, checklists, handovers and meeting notes, on every device. Type "/" for headings, to-dos, lists, toggles, callouts and more; drag blocks to reorder; put pages inside pages; star and search them; start from… | TODO |
| `note:react-classic-app-1.8.4-6` | react-classic-app-1.8.4 | Views: Medicines, Customers, Suppliers and Sales History (web) and the Medicine List (Flutter) can be shown as a table, a board (by stock status, customer type or paid / owing) or a gallery of cards, kept on each device. Rows and cards have a ⋯ menu with… | TODO |
| `note:react-classic-app-1.8.4-7` | react-classic-app-1.8.4 | "/" commands: in Ctrl+K "/" lists only commands (now with a new note page); in the till's search box "/" runs the till's commands, such as /pay, /hold, /disc 10 and /void 2. | TODO |
| `note:react-classic-app-1.8.3-1` | react-classic-app-1.8.3 | The till on a phone: the open sale sits below the top bar, Charge is always in reach (pinned at the top and again at the bottom), the held sales are never cut off, and slimmer lines show more medicines. | TODO |
| `note:react-classic-app-1.8.3-2` | react-classic-app-1.8.3 | Ctrl+K, now with AI: the same instant search, offline. Online, it can also do it at the till ("add 2 strips of paracetamol"), answer stock questions (what expires soon, dead stock, a reorder draft) from the pharmacy's own figures, or diagnose a device problem. | TODO |
| `note:react-classic-app-1.8.3-3` | react-classic-app-1.8.3 | Scan Invoice with AI (Add Stock) and Scan Rx (the till): a photo, image or PDF is read, matched to your medicines and shown for checking first. A prescription fills the controlled-drugs register's patient and prescriber. The existing Scan invoice (several… | TODO |
| `note:react-classic-app-1.8.3-4` | react-classic-app-1.8.3 | Clinical safety check on every sale: the customer's recorded allergies, the same medicine twice and well-known serious interactions. A small "Safety" badge when clear, a pill to open when something needs a look. It never blocks a sale. | TODO |
| `note:react-classic-app-1.8.3-5` | react-classic-app-1.8.3 | Expiry at a glance: green (over 6 months), amber (3–6 months, days shown inside the warning period), red (expired: not sold). Rx and CD · NDA pills. Tablet / Strip / Box beside each line on the till. | TODO |
| `note:react-classic-app-1.8.3-6` | react-classic-app-1.8.3 | AI System Doctor (This device; Device errors in the owner console): explains sync, storage and error problems in plain English, with repairs that ask first and never lose unsent changes. | TODO |
| `note:react-classic-app-1.8.3-7` | react-classic-app-1.8.3 | New themes: RxPOS OLED Black (true black, saves battery on OLED phones) and RxPOS Daylight Clinical, the starting themes for new devices. A theme already chosen on a device is kept. Bento cards, even-width figures, 48 px touch targets on touch screens. | TODO |
| `note:react-classic-app-1.8.2-1` | react-classic-app-1.8.2 | Navigation on every page: a Back button (to the page you came from, or Home) and the bottom tab bar (Home · Stock · Sell · Sales · More) on phones and tablets. On Android the phone's own Back button steps back through the pages and leaves the app only from… | TODO |
| `note:react-classic-app-1.8.2-2` | react-classic-app-1.8.2 | Gestures: swipe from the left edge of the screen to go back; the page follows your finger. It never starts in text boxes, dialogs or sideways-scrolling tables. | TODO |
| `note:react-classic-app-1.8.2-3` | react-classic-app-1.8.2 | Gliding motion: pages slide in like iOS, Back slides the other way, the bottom tabs cross-fade and dialogs rise from the bottom. All motion is off when the phone asks for reduced motion. | TODO |
| `note:react-classic-app-1.8.2-4` | react-classic-app-1.8.2 | iOS-like look: frosted top and bottom bars, rounded cards, large page titles on phones, iOS-style segmented tabs and switches, 44 px touch targets. | TODO |
| `note:react-classic-app-1.8.2-5` | react-classic-app-1.8.2 | Add Stock (both apps): the unit cost is worked out from the line total (line total ÷ quantity, per pack when received by the pack) and can't be typed; you type the line total. The retail price is never set or changed by the app: a medicine already in the… | BUILT: cases/delivery.json (2,301 cases) and test/stock |
| `note:react-classic-app-1.8.2-6` | react-classic-app-1.8.2 | Fits every screen: every page was checked at 360 and 390 / 400 px wide (and with larger text); forms open as full-height sheets on phones with Save always visible, and the field you type in stays above the keyboard. | TODO |
| `note:react-classic-app-1.8.1-1` | react-classic-app-1.8.1 | Dashboard: a slim greeting with New sale beside it (on phones too); the pharmacy's full name instead of being cut off; today's figures two to a row on phones while the amounts still fit; stock alerts (low stock, soon expiring, expired, open drafts) as one… | TODO |
| `note:react-classic-app-1.8.1-2` | react-classic-app-1.8.1 | Phones: the classic app's top bar no longer runs off the screen; on the till, *Charge* is always fully visible and the Sell button no longer covers the docked sale; inventory and expiry tables become one labelled card per medicine; long medicine names wrap… | TODO |
| `note:react-classic-app-1.8.1-3` | react-classic-app-1.8.1 | Large text and narrow screens: pages fit at 150 % zoom on a phone (classic) and with large system text (Flutter); headings with their search and buttons scroll away so lists keep the screen; export buttons wrap. | TODO |
| `note:react-classic-app-1.8.1-4` | react-classic-app-1.8.1 | Desktop: the same efficient layout; charts share the width evenly; tables keep figures on one line. | TODO |
| `note:react-classic-app-1.8.1-5` | react-classic-app-1.8.1 | Accessibility: a visible focus ring for keyboard users, larger touch targets, named switches. | TODO |
| `note:react-classic-app-1.8.1-6` | react-classic-app-1.8.1 | New checks: `tests/ui-fit.mjs` (phones, tablet, laptop, desktop, 150 % zoom, long names) and a Flutter widget test at phone size with 1.6× text. | TODO |
| `note:react-classic-app-1.8.0-1` | react-classic-app-1.8.0 | Deploy the cloud first (the *Deploy cloud* workflow), then publish the apps. The apps work with the old cloud, but sign-in slowdown, field-by-field merging, day closing, insurance and the sale checks need the new one. | TODO |
| `note:react-classic-app-1.8.0-2` | react-classic-app-1.8.0 | Hub (self-hosted) pharmacies need the new Windows installer. The Hub now runs the cloud's own code on Node's SQLite (Node 22.13 or newer). On first start it moves `hub.json` into `hub.db` once and keeps the old file as a backup. Every device signs in to… | TODO |
| `note:react-classic-app-1.8.0-3` | react-classic-app-1.8.0 | Nothing needs to be done to existing data. Old documents keep their numbers; new ones use the till numbering below. | TODO |
| `note:react-classic-app-1.8.0-4` | react-classic-app-1.8.0 | The cloud checks every change against the person's role (who may sell, refund, edit a past sale, change prices, receive stock, write off…). Screens that offered actions a role didn't have were fixed in both apps. | TODO |
| `note:react-classic-app-1.8.0-5` | react-classic-app-1.8.0 | Sale checks: the cloud re-checks every sale (totals, discounts without permission, prices below the medicine's, over a credit limit, over a role's discount limit, an insurance split that doesn't add up) and lists findings under *Sales to check* on the… | TODO |
| `note:react-classic-app-1.8.0-6` | react-classic-app-1.8.0 | Passwords: constant-time checks and stronger hashing, upgraded at the next sign-in; repeated wrong passwords slow down an account (it is never locked). | TODO |
| `note:react-classic-app-1.8.0-7` | react-classic-app-1.8.0 | Document numbers per till and branch for receipts, proformas, deliveries, purchase orders, transfers, stock counts and returns: no two devices can make the same number, even offline. | TODO |
| `note:react-classic-app-1.8.0-8` | react-classic-app-1.8.0 | Credit limits ask for a reason (recorded and flagged) instead of selling silently over the limit. | TODO |
| `note:react-classic-app-1.8.0-9` | react-classic-app-1.8.0 | Close the day per branch: a closed day's sales, expenses and stock can't be changed; anything recorded for it later is kept and shown to the owner; reopening needs an administrator and a reason. | TODO |
| `note:react-classic-app-1.8.0-10` | react-classic-app-1.8.0 | Field-by-field merge: two devices changing different details of the same medicine, client, supplier or batch no longer overwrite each other. | TODO |
| `note:react-classic-app-1.8.0-11` | react-classic-app-1.8.0 | Faster large pharmacies: stock totals are kept up to date instead of recounted (the till charges about 30% faster on a large pharmacy); the cloud no longer counts every record on every sync. | TODO |
| `note:react-classic-app-1.8.0-12` | react-classic-app-1.8.0 | Insurance: insurers and schemes (co-pay %, fixed co-pay, cover limit). At the till the client pays the co-pay and the insurer owes the rest; the insurer's share is not the client's debt and not cash in the drawer. An *Insurers* page shows what each owes… | TODO |
| `note:react-classic-app-1.8.0-13` | react-classic-app-1.8.0 | GS1 pack barcodes: scanning the 2D code on a box fills the medicine, batch and expiry at Add Stock; at the till it sells from that pack's batch and refuses an expired pack. | BUILT: test/scan and test/widgets/app_flow_test.dart |
| `note:react-classic-app-1.8.0-14` | react-classic-app-1.8.0 | Discount limit per role and blind cash-up (the drawer is counted before the expected cash is shown). | TODO |
| `note:react-classic-app-1.8.0-15` | react-classic-app-1.8.0 | Add Stock: an invoice no longer changes a medicine's retail price (cost + markup is offered with *Use*); the expiry is read whatever its format (06/2028, JUN 2028, 30/06/2028…); any line, a new medicine too, can be received by a pack size typed on the line… | BUILT: cases/delivery.json (2,301 cases) and test/stock |
| `note:react-classic-app-1.8.0-16` | react-classic-app-1.8.0 | Keyboard, mouse and navigation: shortcuts on every page (F2–F7, G then a letter, Ctrl+K with commands, ? for help, Alt+←/→ back and forward), changeable per device; lists move with the arrow keys, open with Enter or a double-click, have a right-click menu… | TODO |
| `note:react-classic-app-1.8.0-17` | react-classic-app-1.8.0 | Accessibility: both apps checked automatically (axe in the browser, Flutter's own guidelines) in light and dark; everything found was fixed, including Add Stock being unreadable in the dark theme. | TODO |
| `note:react-classic-app-1.8.0-18` | react-classic-app-1.8.0 | Scheduled report emails (Excel, daily / weekly / monthly) under Settings → Alerts. | BUILT: app_flow_test.dart (group 4) |
| `note:react-classic-app-1.8.0-19` | react-classic-app-1.8.0 | A Shelves page, and Inventory and Stock Count grouped by class, therapeutic area, form or shelf. | BUILT: Shelves, Medicines and Stock Count grouped the same way |
| `note:react-classic-app-1.8.0-20` | react-classic-app-1.8.0 | Payroll & HR: staff, attendance and leave, salary advances, monthly payroll with Uganda PAYE and NSSF, paid as Salaries expenses. | BUILT: payroll_page_test.dart |
| `note:react-classic-app-1.8.0-21` | react-classic-app-1.8.0 | The till's panels sized by dragging (Classic and Standard layouts), remembered per device. | TODO |
| `note:react-classic-app-1.8.0-22` | react-classic-app-1.8.0 | URA EFRIS e-invoicing (needs URA sandbox credentials). | TODO |
| `note:react-classic-app-1.8.0-23` | react-classic-app-1.8.0 | Insurance pre-authorisation, claim batches and member checks; scheduled draft purchase orders, expiry markdowns and branch rebalancing; loyalty points, promotions and a customer display; split tender, translations and a single till layout; clinical… | TODO |
