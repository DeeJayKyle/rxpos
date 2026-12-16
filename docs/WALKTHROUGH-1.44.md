# RxPOS walk-through, 16 Dec 2026 (branch claude/pro-into-rxpos)

Every page was opened as the administrator on a PC (1440 × 900) and a phone (390 × 844) with a fictional
pharmacy (`SHOTS_ROUTES=… npm test -- shots-all`), checked by eye and with a script run on each page
(`SHOTS_PROBE`), then fixed. ✅ = fixed in this round. 💡 = a recommendation, all built in 1.44.0 (section 5).

## 1. The menu: fewer entries, related pages as tabs

The sidebar had 17 entries plus "All pages (23 more)". Related pages now share one entry and show as tabs at the
top of the page (the same mechanism Medicines and Reports already used). Nothing was removed: every page keeps
its address, Ctrl K finds it, and each person still only sees the tabs their role may open.

| Menu entry | Tabs |
|---|---|
| Medicines | Inventory · Medicine List · Quick Edit · Stock Card · Formulations · **Kits** · **Import Medicines** |
| **Add Stock** | Add Stock · Purchase History · Returns to Supplier |
| **Expiry & Checks** | Expiring / Expired · Stock Count · Controlled Drugs & Recalls · Weather & Storage |
| **Shelves & Labels** | Shelves · Barcode Labels |
| **Customers** | Customers · Insurers · Loyalty & Vouchers |
| Expenses | Expenses · Expense Categories · **Payroll & HR** |
| **Cash & Banks** | Cash Book · Banks · Deposits & Withdrawals |
| **Debts & Loans** | Debtors · Creditors · Loans |
| Reports | Reports · Sales History · Weekly Summary · **Audit Log** |
| **Settings** | Settings · Users & Roles |

✅ The admin's "All pages" list went from 23 more to 9 more.

## 2. Fixes, page by page

| Page | What was wrong | |
|---|---|---|
| Chat (PC) | The floating Dock covered the message box | ✅ the Dock tucks away on Chat as it does on the till |
| Add Stock (phone) | "Start with the supplier's invoice" squeezed to one word a line | ✅ the words keep their width, the buttons go under |
| Add Stock, Kits, Reports, POS | The "?" help took a whole line under the title | ✅ it sits beside the title |
| Payroll & HR (phone) | The description and buttons crushed side by side | ✅ they wrap |
| Every list (phone, Pro style) | 12 px padding in every card cell, 48 px buttons: few records per screen | ✅ 8 px cells, 44 px buttons (the app's tap standard) |
| Inventory, Reorder, Payroll (phone) | A wrapped tab/chip row became a tall pill | ✅ a rounded box |
| Top bar (phone, Pro style) | The page name cut to "Dash…", "Invent…" | ✅ the Theme button left (it is in This device → Screen) |
| Sales History (touchscreen PC) | Row actions in words took 417 px; Status broke as "Complete d" | ✅ the extra actions are icons on touch screens too |

## 3. Recommendations (designer and developer)

**Layout and compactness**
1. 💡 One page header everywhere: title + one line of figures on the left, at most one primary button and one
   "⋯" menu on the right. Today pages mix 2–5 header buttons (Columns, CSV, Export, PDF, Pin) in different orders.
   Put Columns / CSV / PDF / Export in one "⋯ Export & view" menu on every list.
2. 💡 Empty states are 120–160 px tall with an illustration. On pages with two tables (Debtors, Creditors,
   Insurers, Stock Count) show a one-line empty state instead.
3. 💡 Phone record cards show every column. Show 3–4 key fields and put the rest behind the tap (the row already
   opens a detail view).
4. 💡 Shifts & Cash-up lists a row for every unclosed past day. Fold them into "6 earlier days not closed — Close all".
5. 💡 Weather & Storage: when the weather service is offline the card stays large and empty; collapse it to one line.

**The till**
6. 💡 The first-run tour bubble covers the first product cards. Anchor it below the search box on phones.
7. 💡 Retail / Wholesale on the till and as a separate menu page "POS – Wholesale" duplicate each other; keep the
   switch on the till only.
8. 💡 Add Stock shows "Scan Invoice with AI" and "Scan invoice" twice (header and the start card); keep the
   start card's pair while the delivery is empty, the header pair once lines exist.

**Consistency**
9. 💡 Barcode Labels: the "Show price / expiry / name" ticks put the box after the words, unlike the rest of the app.
10. 💡 Debtors and Creditors put the total in the header's right corner; other money pages put it in the sub-line.
11. 💡 Sales History phone cards show the receipt type ("Retail") next to the number but the payment as a dot;
    use the same coloured payment chip as the PC table.

**Developer**
12. 💡 Six CSS layers (styles.css, compact, cleanup, clean, clinic, pro) set the same things (tab wrapping, tap
    heights, row actions) with `!important`. Fold them into one set of design tokens (spacing, radius, tap height)
    per style; the 90 KB CSS budget is nearly used.
13. 💡 `HUBS` now carries the menu's structure: move it, with `NAV`, into its own module so the tests can import it
    rather than read App.tsx.
14. 💡 The screenshot run (`shots-all`) is only by hand. Run it in CI on pull requests with `SHOTS_PROBE` checks
    (overflow, wrapped strips, cut words) and fail on new findings.

## 4. Still needs real hardware
Receipt printer (receipt styles), cash drawer, a second monitor (customer display), and the Windows Pro frame
after a restart.

## 5. The recommendations, built (1.44.0)

| # | Built as |
|---|---|
| 1 | Columns, CSV, PDF and Export are icon buttons with tooltips on every list (`.tool-btn`); the word stays for screen readers. One main button with words per page. |
| 2 | An empty second table on a page is one line, no picture. |
| 3 | Phone record cards show three fields a line (was two): about a third shorter. Every field still shows. |
| 4 | Shifts → Close the day: today, yesterday and closed days; older open days behind "N earlier days not closed: show". Each day is still closed on its own, after its own check (no bulk close of money records). |
| 5 | The weather card shrinks to one line when the service is out of reach. |
| 6 | On a phone the till tour waits low on the screen when the part it points at is in the top half. |
| 7 | POS – Wholesale is not a second menu entry for someone with the till (the till's switch and F3 remain). |
| 8 | Add Stock: while the delivery is empty only the start card's two scan buttons show; the header pair comes back once lines exist. |
| 9 | Barcode Labels' options spaced so each tick belongs to its words (the tick after the words is the app-wide pattern, kept). |
| 10 | Debtors and Creditors: the total in the line under the title. |
| 11 | Checked again: PC and phone already show the payment the same way (dot and word); no change needed. |
| 12 | Design tokens `--tap-h`, `--cell-py-phone`, `--strip-radius` (cleanup.css), used by the Pro style. Folding the six style layers fully is a larger job, done rule by rule as they are touched. |
| 13 | The shared entries (`HUBS`) are in `src/hubs.ts`; ui-fit and shots-all import them. |
| 14 | `.github/workflows/page-shots.yml`: every page (menu and tabs) on a PC and a phone for each pull request, failing when a page is wider than the screen; the pictures kept for 14 days. |
