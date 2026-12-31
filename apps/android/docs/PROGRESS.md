# Progress

**Now:** Stage 7, everyday tools, settings and appearance. **Next:** 7.4, search across the app and saved table layouts, then the home-screen dashboard, the feature switches and the shortcuts.

## Tools in a cloud session (30 Dec 2026)
Node 22.24.0, Java 21, Flutter 3.50.4 and the Android SDK (`tool/setup.sh`) work. No emulator or phone here. Maven Central
answers 429 through this session's proxy when Gradle asks for many files at once: run the build again, it keeps what it has.
No APK can be built here: `jitpack.io` (a library of the calls package) is refused, so builds run on GitHub only.
`dl.google.com` was allowed by the owner on 30 Dec 2026.

## Checks of the last slice
| Command | Result |
|---|---|
| `node apps/android/tool/check-paths.mjs` | passed |
| `npx eslint apps/android/tool --max-warnings 0` | passed |
| `flutter analyze` | no issues |
| `bash tool/test.sh 3`: `test/widgets`, in 3 parts | 43 + 42 + 35 passed, 8 skipped by the archived app itself (31 Dec 2026) |
| the same: all other tests | 1,133 passed, 1 skipped; 3 of them after a fix to their own pretend connection |
| `node apps/android/tool/make-cases.mjs`, `flutter test test/cases` | all 27,820 cases match |
| `node apps/android/tool/cloud-tests.mjs` | 13 passed against today's cloud code, on this machine |
| `node apps/android/tool/gate-stage2.mjs` | passed: 17 figures and 6 receipts the same in both apps, with a sale paid three ways and cash in and out |

## Slices
- [x] Stage 0: tools, copy, rename, guard (live cloud refused), TEST marks, made-up pharmacy, feature list, workflow
- [x] Stage 0 gate: Build 4 opened on GitHub's Android 16 emulator, opened the made-up pharmacy and made a sale. `RxPOS-Test-4.apk` SHA-256 `c5b4c0921706965085f87a872b69ab4c4678688286f44c6909c0f820e5ac9718`
- [x] Stage 1.1: shared cases (`tool/make-cases.mjs`) and the money rules: rounding, VAT, discounts, split payments, part returns, loyalty and vouchers: 2,898 cases match
- [x] Stage 1.2: stock and cash rules: FEFO, packs, selling units, unit change, kits, stock and every balance from its entries, insurance, drawer cash, mobile money cash-up, day close, month lock, numbers: 5,792 cases match. Not used by the screens yet: `allocateBooked` (till), `shiftCash` and `momo_cashup` (shifts), `startPack` and `unitChange` (till, medicines)
- [x] Stage 1.3: receipt bytes (6,084 cases in all), VAT per item and batch costs at the till, shifts counted by the drawer rules
- [x] Stage 1.4: all 55 record types (`lib/core/data/tables.dart`, checked against store.tsx), all 42 permissions with the upgrade of older roles, page rights as today, own receipts from today without "See all sales", home delivery rules: 7,373 cases match. Still by page, in stages 2 to 6: hiding costs (`seesCosts`), role editing by administrators only
- [x] Stage 1.5: the data on the phone is encrypted (`lib/core/database/vault.dart`, `vault_key.dart`, `vault_gate.dart`), seven daily copies, a page in place of an empty pharmacy when it can't be opened: `flutter test test/database`, 18 passed. The real Keystore: the emulator run, then NEEDS DEVICE. Still to show on This Device: the copies and `copy-problem` (slice 1.7)
- [x] Stage 1.6: 15-minute passes renewed with a key that works once (`lib/core/network/pass.dart`), compressed uploads, stock lines the cloud asks for, six chunks at once, brought-forward figures from the start, 12 months of history (6 under 3 GB), today's timings (`sync_controller.dart`), the live line kept through a renewal, never two pharmacies mixed: 7,980 cases, `test/sync` 77 passed, `node tool/cloud-tests.mjs` 12 passed.
- [x] Stage 1.7: the list guard (`cloud_guard.dart`, `test_list.dart`), pictures and files through it, today's requests and the copies on This device, the slow-down above 6,000, LIVE_TEST.md: `flutter test test/core` 23 passed; one simulated day 2,013 requests with the live connection
- [x] Stage 1.8: sending with the app closed (`lib/core/sync/background_send.dart`), at most every 15 minutes: `flutter test test/sync/background_send_test.dart` 6 passed. On a real phone: DEVICE_TESTS.md
- [x] Stage 1 gate: main merged (nothing new since the start), Build 5: GitHub run 52682420028, all four jobs passed
- [x] Stage 2.1: sign-in as today: no lock screen, idle sign-out with ten seconds of warning, "Remember me" for 7 days, passwords of 10 characters, hold / close / stay with an open shift, sign-ins in the audit log, a till that isn't told staff emails: `flutter test test/auth` passed, widget tests passed
- [x] Stage 2.2: fingerprint or face (`FingerprintKey.kt`, `device_unlock.dart`): `flutter test test/auth/device_unlock_test.dart` passed. The real check: DEVICE_TESTS.md
- [x] Stage 2.3: the look in one shared file (`lib/core/theme/look.dart`), three directions sent to the owner on one page; 1, Shelf label, in use until they answer (docs/LOOK.md): `flutter test test/look` passed
  - Left for each page's own slice: sizes and corners still written in the screens (81 colours, 147 text sizes, 127 corners on 30 Dec); the phone's top bar cuts the pharmacy's name; the old "What's new in 1.20.0" card
- [x] Stage 2.4a: the menu as today: short menu for each role, More pages, tabs at the top of a section, counts (red for expired stock), the page's name on a phone, every page opened at three phone sizes: `flutter test test/cases test/rules` and `test/widgets` passed (492 menu cases)
  - No page here yet: Cashier Desk, Home Deliveries, Loyalty & Vouchers, Appearance, Get help. They come with their own slices
  - For 2.7: on a phone the Medicine List's own heading is cut off at Add medicine
- [x] Stage 2.4b: the dashboard for each role: today's 20 cards with Choose cards, no sales or money without the right, a plain home without the Dashboard, stock warnings (sold below zero, no delivery recorded, reorder day), older sales fetched from the cloud when the period needs them, reorder levels offered and approved: `flutter test test/cases` (9,313 cases) and `test/dashboard` passed
  - Later: "Review and put right" for a batch sold below zero and the mini count page (rules ready, Stage 5), a branch's own reorder levels (Stage 5), the home screen of tiles (Stage 7), staff photos on the cards
- [x] Stage 2.5: retail and wholesale till as today: one layout, no sale outside a shift, starting unit and sold only by pack, branch prices and hours, substitutes and "Customer asked", major warnings with a reason, large cash, held sales of one's own, "/" commands, More/Fewer: `flutter test test/till` 13 passed, `flutter test test/cases` (10,264 cases, 951 new)
  - Stage 3: split payments, loyalty and vouchers, clearance, cashier desk, Mobile Money recovery, EFRIS, home deliveries, printed slips, printing by itself. Stage 7: settings fields for cash required, large cash, branch prices and hours
- [x] Stage 2.6: Sales History as today: refund a whole sale once, return part of it with a credit note, a manager's PIN over the limit, corrections refused when the sale changed meanwhile, own receipts from today without "See all sales", older sales from the cloud, filters behind one button, held sales of this branch. One description of the receipt (`receipt_lines.dart`) for the screen and the PDF: `flutter test test/features/returns_flow_test.dart test/sales_history` 14 passed
  - Stage 3: Mobile Money payments waiting for an answer, direct printing. Stage 7: board and gallery views
- [x] Stage 2.7a: Medicines as today: Stock, Details and Edit prices as three views of one page, each showing only what the person may see or change; batches, count and adjust with a reason and a manager's PIN, selling units, change of unit, the stock card with its running balance and older history from the cloud, one price-change record for each price changed: `flutter test test/inventory` 12 passed, `flutter test test/cases` (11,356 cases, 1,092 new)
  - Later: the medicine's insight panel (expiry timeline, margin, supplier prices: Stage 5; clearance offer: Stage 3), the Price changes report (Stage 6), a branch's own alert levels page (Stage 5)
- [x] Stage 2.7b: Add Stock as today: a table on a tablet and a card a line on a phone, the supplier's last pack and markup, a pack's price caught before it goes in as one tablet's, cost rises said, the latest cost on a batch, scanned lines matched with names learned before and each checked, scanned drafts carried on: `flutter test test/stock` 15 passed; 2,301 new shared cases (`cases/delivery.json`)
  - Reading a real invoice needs the cloud's AI: the owner's own check. Purchase History, corrections and supplier prices: Stage 5. A delivery of 100 lines draws every line: look at the speed in Stage 8
- [x] Stage 2.8: scanning: the camera with a frame, torch, beep, and a clear answer for each code; a Bluetooth or USB scanner works on a phone or tablet with no box chosen, and never presses a dialog's button (`lib/core/scan`): `flutter test test/scan` passed. A real camera and scanner: DEVICE_TESTS.md
  - Found on the way: Scan & count added one tablet for each box scanned; it adds the box, as today since 26 Nov
  - Stage 5, before anyone relies on a stock count here: posting still uses the archived app's rule (today's `countDiff`, `packSlip`, recounts over the limit and a manager's approval are not ported)
- [x] Stage 2 gate: Build 6, GitHub run 52727192196, all four jobs passed; `RxPOS-Test-6.apk` SHA-256 `4f626770624925d348cbfafe17db62635575294c6d0f15295af828fafc9f1ca9`. `tool/gate-stage2.mjs` passed: a sale, a credit sale, a refund, a part return and a delivery made offline, the app stopped and opened, then sent; today's React app in headless Chrome shows the same stock, prices, stock value, cash and debts.
  - Found by the gate: the cash account and cash book left out part returns, split payments and cash paid in or out of the till; today's rules are ported now (192 shared cases)

- [x] Stage 3.1: split payments, loyalty points, vouchers and short-expiry offers at the till, the page Loyalty & Vouchers, the offer's settings: `flutter test test/till test/loyalty test/cases` passed (14,084 shared cases)
  - The next sale starts on the first payment method again, as today; a held sale comes back with its method, parts and amount tendered
- [x] Stage 3.2: cashier desk (tokens, stock kept for them, locked at the cashier, sent back, handed over, report), home deliveries, Mobile Money (asked again with "Verify payment now", received with no sale recorded once from its basket, waiting for an answer in Sales History), slips for held sales: `flutter test test/cashier_desk test/deliveries test/features/momo_recovery_test.dart` 12 passed, `flutter test test/cases` (16,019 cases)
  - Left: insurance boxes behind "Insured client?" as today
- [x] Stage 3.3: shifts and cash: float typed or counted, blind cash-up, Mobile Money totals, cash in and out, safe, notes for the next shift, reports (view, print, PDF), corrections with a reason, day close, month lock: `flutter test test/shifts` 5 passed, shared cases 19,230 the same
- [x] Stage 3.4: receipts straight to a paired Bluetooth, Bluetooth Low Energy, USB or network printer, the drawer, printing by itself, test page: `flutter test test/printing` 8 passed; `PrinterLink.kt` compiles here against Android 36, and the whole app on GitHub at the stage's build
  - Real printers: DEVICE_TESTS.md. Nexgo's built-in printer needs Nexgo's own file: OWNER_STEPS.md
- [x] Stage 3.5: EFRIS (the queue that asks the cloud for each sale's fiscal receipt and each refund's credit note, the automatic print waiting at most 15 seconds for it, the switch and test in Settings), VAT per item (the default category in Settings, VAT by category in Reports), the customer's second screen, insurance boxes only for an insured client: `flutter test test/efris test/reports test/printing/second_screen_test.dart` 7 passed
  - Cloud change prepared, not applied: `docs/cloud/ring-closed-phones.patch` (Stage 4)
  - Found on the way: the Reports page counted a split sale under one method; it now counts under each, as today
- [x] Stage 3.6: every check the till makes before a sale read against today's checkout: the controlled-drugs register asks for today's required fields, once per sale; a scanned patient never stays for the next customer; discount and credit limits, allergies, prescriptions, kits, insurers; the Proformas page prints as the till's receipt: `flutter test test/till/checks_test.dart` 5 passed; 1,460 new shared cases (`cases/counter.json`)

- [x] Stage 3 gate: Build 8, GitHub run 52787133348, all four jobs passed; `RxPOS-Test-8.apk` SHA-256 `92405d681ba997142fb469c4e59abd9b70ca4607a27e259c56dd5e8aecb84450`. There is no Build 7: a generated file was out of date
- [x] Stage 4.1: calls to today's protocol: the call fills the screen or shrinks to a bar over the till, rings through Android with Answer and Decline when RxPOS is behind another app or the phone is locked, keeps its microphone with the screen off, phone, speaker, headset or Bluetooth, waits during a normal phone call, says why it failed: `flutter test test/calls` 10 passed; `node apps/android/tool/cloud-tests.mjs test/cloud/calls_gate_test.dart` passed: two devices on the local cloud ring, answer, decline, miss, lose the network, come back and hang up, with the right line in both chats
  - Found by the gate, and put right here (today's app still has them): an answer or a hang-up sent through the cloud was never read by a device whose live line was up; after a lost network the new route went into the dead line
  - A closed app rings only after the cloud change (`docs/cloud/`). Real phones: DEVICE_TESTS.md

- [x] Stage 4.2: chat and notices as today: one conversation fills a phone, 60 messages drawn and older ones while reading back, a tap on a notice opens Chat, quiet hours, the pharmacy's own greeting words, no weather pop-ups over the till: `flutter test test/chat` 5 passed
  - Found by comparing: offers went to clients who never agreed; now only to those who agreed, as today, and the client form asks it. The idle screen came on after 3 minutes unless changed; today it is off unless chosen
- [x] Stage 4.3: a closed phone can ring: the module `android/push` is in the app only with the owner's `google-services.json`; it registers after sign-in and goes silent at sign-out: `flutter test test/calls` 11 passed; the module compiled here on its own (Gradle); GitHub's emulator build has it with a made-up file. Waits for the cloud change and the Firebase file

- [x] Stage 5.1: Stock Count as today: differences worked out on live stock, a big line recounted, a manager's approval, posted once, today's mini count, packs noticed, blind files, costs hidden; Settings, Stock controls; one Download menu on every list: 21,809 shared cases match, `flutter test test/inventory test/features/group2_test.dart` passed
- [x] Stage 4 gate: Build 10, GitHub run 52793636756, all four jobs passed; `RxPOS-Test-10.apk` SHA-256 `9592bee2b6898b071b4b5895e18da70c55a581b66caa3fb17f17651dde64a4a5`. There is no Build 9: a generated file was out of date
- [x] Stage 5.2: Purchase History as today: closed days, a delivery changed on another device, the corrected cost, "No stock" deliveries put back once: `flutter test test/purchases` passed
- [x] Stage 5.3: Reorder & dead stock as today: what customers asked for, order requests a manager approves, the order's steps, dead stock from the last delivery: `flutter test test/purchases test/features/reorder_test.dart` passed
- [x] Stage 5.4: all branches on one screen, own hours, prices and alert levels, transfers received once, stock requests, stock to move before it expires, batches sold below zero put right, controlled register and recalls with the people to call: `flutter test test/branches` 6 passed, 23,456 shared cases match
- [x] Stage 5.5: returns to suppliers (the form stays open until it can be saved), suppliers with all they delivered, and four reports (refunds and discounts by person, branches compared, suppliers, price changes): `flutter test test/suppliers` 4 passed, 23,777 shared cases match
- [x] Stage 5.6: expiry by month, list and calendar, the monthly write-off with a manager's approval, never more than a batch still holds; each medicine's panel with its margin, supplier prices, price changes and a near-expiry price a person approves: `flutter test test/features/expiry_page_test.dart` 3 passed, 24,257 shared cases match
- [x] Stage 5.7: import (expired stock is asked about and left out; costs and prices of medicines already here change only with the right), shelves in natural order with nothing cut off, labels, kits (costs only with the right, older sales from the cloud), the first price change on a built-in medicine noted: `flutter test test/features/stock_pages_test.dart` 7 passed
- [x] **Stage 5 gate:** Build 11, GitHub run 52810806603, all four jobs passed; `RxPOS-Test-11.apk` SHA-256 `3efd2b56d01b062555972bc336ade10604e376ba284ce9bd93658758f99e1d92`. `flutter test` 1,006 others and 121 page tests passed, `node tool/cloud-tests.mjs` 13 passed, 24,257 shared cases match; main had nothing new to merge (30 December 2026)
- [x] **6.1** Customers and merging (`src/custmerge.ts`, 1,050 cases), insurers, prescriptions and refills: `flutter test` all passed, 25,307 shared cases match
- [x] **6.2** Reminders, client messages, prescription scanning, staff and roles: `test/features/staff_messages_test.dart`
- [x] **6.3** Payroll, attendance and advances, drug quiz, drug information: `test/features/payroll_page_test.dart`
- [x] **6.4** Expenses, categories, banks, transactions, loans, debtors, creditors, cash book with the bank statement check and the accountant's sheet, one payment form everywhere: `test/features/money_pages_test.dart`, 25,493 shared cases match
- [x] **6.5** All 17 reports, weekly summary (older weeks, WhatsApp), audit log (every entry, older ones from the cloud), daily, monthly and scheduled report emails, Google Sheet refresh script: 25,835 shared cases match; `node tool/gate-stage2.mjs`: income statement, cash flow and weekly summary the same as today's app to the shilling
  - Found by running past midnight: three tests read the real clock and passed only on 30 December; now pinned
- [x] **Stage 6 gate:** Build 12, GitHub run 52889733036, all four jobs passed; `RxPOS-Test-12.apk` SHA-256 `76e396780a8c651db737cc15b4f2828021b854513d2399ce4942f50cec6076e5`. `node tool/gate-stage2.mjs`: the two apps agree to the shilling; `node tool/cloud-tests.mjs` 13 passed; main had nothing new to merge (31 December 2026)
- [x] **7.1** Get help, notes and SOPs, crash reports, and the Appearance page: today's 38 themes and their dark twins worked out by the same rules (642 shared cases), high contrast, text size, dates, corners, accents, shapes beside colours, looks by the clock, a look that follows a person or a role, photos of staff, sales target, closing-time reminder and yesterday's sales: `test/features/appearance_page_test.dart`, `help_notes_page_test.dart`; 26,937 shared cases match
- [x] **7.2** Settings and This device: today's three groups and a search for every setting; the side menu for everyone and for each role with a preview; the low-stock text; brand colour, typed prices, receipt styles; your data as spreadsheets; history kept, speed and slow connection, extras (off at first), a warning for a wrong clock, and resets behind a warning. Fixed: PDFs on a till roll (receipt, held slip, shift report) were made wrongly since the TEST mark was added, because a roll has no fixed length: they stopped with an error in tests, and Builds up to 12 may show them badly. Receipts and shift reports are now tested at 58 and 80 mm (receipt_style_test.dart).
- [x] **7.3** Calendar (the month on a phone, a folded sync card, the link only for those the cloud gives it to), Weather & Storage (the whole log as a sortable table with a spreadsheet, Delete only with "Edit inventory"), the idle screen (never over the till). Calendar, weather, health tip and idle-screen rules are now shared cases (27,820 in all). They found two faults, both fixed: a refill for a client without a name, and an expiry warning of 0 days.

## Merges of main
- 30 Dec 2026: 1.57.1 (cash in/out of 0 or less refused; Light after Dark; card heights at the till; names for screen readers)
- End of Stage 3, 30 Dec 2026: main is unchanged since, nothing to merge
- End of Stage 4, 30 Dec 2026: main is unchanged since, nothing to merge
- End of Stage 6, 31 Dec 2026: main is unchanged since, nothing to merge
