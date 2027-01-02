# RxPOS release notes

## RxPOS 1.63.1 · a device that changed pharmacy has every record again

- **A Windows or Android device that had changed to another pharmacy and back showed too few sales and staff.** It was sent
  everything except what it had recorded itself before the change, so its dashboard and reports were short; the cloud, the
  website and other devices had it all. Changing pharmacy now downloads everything.
- **Devices already short repair themselves:** after the update each device downloads the pharmacy once more and merges it.
  Nothing is deleted, unsent changes go up first, and RxPOS can be used meanwhile.
- **Changing pharmacy while a sync is running** stops that sync, so nothing of one pharmacy is written into the other.
- **The menu** no longer lists the dashboard twice when it is pinned.
- **With a larger text size** (Ctrl +, or *This device → Text size*) the bottom of the menu, pages and pop-ups was pushed
  off the screen, and with a smaller one the menu stopped short. Every height now allows for the text size.
- **A role's permissions** use the width of the screen, and every tick box is the same size (some had shrunk to a dot).
- **Windows, with an installer from before 1.49.1:** *This device* says that the Windows title bar stays until the new
  installer is put over it.

## RxPOS 1.63.0 · a closed day stays closed, and answering a call keeps it

- **Calls to someone who had once signed in on the caller's phone** ended as soon as they were answered: the phone said
  *Call ended* and the other device stayed on *Connecting…*. The cloud tells a person's *other* devices to stop ringing, and
  counted that phone among them. It no longer does, and the apps take no notice of such a message about a call they are in.
- **A sale from a closed day or a locked month can't be refunded, or returned in part.** Before, the refund was kept and
  marked in *Sales to check*, and the closed day's sales went down. Now an administrator reopens the day (or unlocks the
  month) first, on the Shifts page, with a reason; the refund is made; the day is closed again.
- **Made offline, before the device knew the day was closed:** the cloud refuses it, and the device goes back to the sale as
  it was, with its stock and its audit line, and says why. New sales that arrive late are still always kept.
- **Apps older than 1.60** can't take a refused refund back, so what they send is still kept and marked until they update.
- **An administrator can find any earlier closed day** (*Find an earlier closed day*) and sees every month still locked.

- **Android, with RxPOS swiped away:** a call rings with the phone's own ringtone, a call nobody took leaves *Missed call*,
  and a staff message shows who wrote, never its text. Before, messages were never sent to a closed phone, and the releases
  could not ring one at all (they were built without the Firebase file, MAINTENANCE.md §1 `GOOGLE_SERVICES_JSON`). Phones
  need the new APK installed once.

## RxPOS 1.62.0 · quicker on a phone

For phones, in the Android app and on the website. Nothing changes in how sales, stock or money are recorded.

- **Reports start short.** A long report shows its first five rows with the main figure; *Show the full table* opens the rest.
  The PDF and the spreadsheet always have every row.
- **The till's filters are one line** that slides: what to show, then the categories. Press a chosen category again to see all.
- **The search box stays in view** while a list scrolls, on the pages that have one and at the till.
- **Swipe a row to open it.** Left opens it (View or Edit), right is its second choice where it has one. Customers and sales
  keep their own left swipe (Call and WhatsApp; Print and Refund), so there a right swipe opens the row. A swipe never
  saves, sells, refunds or deletes anything by itself.
- **Choose your own buttons at the bottom:** *More → Choose the buttons at the bottom*. The choice now follows the person to
  every phone they sign in on.

## RxPOS 1.61.0 · the phone screens

For the Android app and the website on a phone. Nothing changes in how sales, stock or money are recorded.

- **Questions ("Are you sure?") have a readable button again.** In the standard look the button that says yes was white on
  white, on every device; so was *Put the stock back* on the card about missing stock.
- **The top of the screen** shows the page's whole name, with the branch under it. Press it to work at another branch.
- **The menu at the bottom** is solid and stays at the bottom, also with large text.
- **Lists are cards on a phone:** purchases, stock card, cash book, shifts, staff, reorder, transfers and more no longer slide
  sideways, and their labels and figures don't cover each other. Reports stay as tables.
- **The till:** one medicine per row with its price beside it; on a small phone a line's total no longer covers its price box.
- **Pop-ups** are no longer see-through; *Selling units* fits the screen; the bell's list no longer runs off the edge.
- **On a tablet:** *Back* is not hidden by the search box, words in lists are not broken, *View* and *Edit* stay in view, and
  the handle that moves a dashboard card no longer covers the card's name.

## RxPOS 1.60.0 · the cloud keeps branches apart too

Released together with 1.58.0 and 1.59.0 below, which were not released on their own.

- **Every change says who made it.** A till sends what was done offline under whoever is signed in when the internet returns;
  the cloud now judges each change by the person who made it, not by who sent it.
- **A new sale is always kept.** If the person doesn't work at that branch it is marked *Another branch* among the sales to
  check, for a manager to look at.
- **A refund, edit, count, delivery or stock change** of a branch the person doesn't work at is refused by the cloud, all of
  it, and the device shows the record as it was and says why. People with no branches ticked under *Works at* work anywhere,
  and an administrator always does. Work done before a person's branches were changed is kept.
- **A closed day:** an edit made offline and refused by the cloud is now taken back on that device as well, with its stock
  lines. It used to stay on the device's screen and in its totals.
- **Devices not yet updated** are never refused for the branch; what they change elsewhere is marked instead.
- The Owner Console no longer has the link to the retired app.

## RxPOS 1.59.0 · the Owner Console keeps its own records

Nothing changes for pharmacies' staff. In the Owner Console:

- **Two-step sign-in** (Owner account): after the password, Google or GitHub, a 6-digit code from an app on your phone. Ten
  recovery codes each work once. The master key never asks for a code, so a lost phone can't lock you out.
- **Activity:** everything done in the console, with the time, the pharmacy and how you were signed in. A record changed by
  hand keeps how it was. Passwords and keys are never in it.
- **A copy before every erase, import or delete**, made by itself; the cloud refuses to erase or delete without one. *Copies*
  lists them and can put one back: what was added since stays. Kept 90 days, a deleted pharmacy's 30 days. Chat attachments
  are not in them.
- **Payments for RxPOS:** record what a pharmacy paid, move its plan on, and save or send the receipt. Sent twice, it counts
  once. A mistake is cancelled with a reason and stays in the list. The pharmacy sees its payments too, and the nightly
  backup now has them.
- **Cloud use:** about how many requests each pharmacy makes in a day, out of the 100,000 all share. One request in ten is
  counted, so the counting itself costs little.
- **The front page** keeps its counts for 12 hours and does not count every record on each visit. *Refresh* counts again.

## RxPOS 1.58.0 · each branch its own work, and more than one role

- **Which branch are you working at?** Someone who works at more than one branch is asked after signing in, before the shift;
  a device set to a branch that isn't theirs asks too. The branch at the top of the screen changes it later.
- **Each branch's records are changed only from that branch.** A sale, refund, count, delivery, shift or day of another branch
  can be looked at by those who may see all branches, and is refused with the way to change it. Merging medicines, a new unit
  of issue and shifts rebuilt from sales still cover the whole pharmacy.
- **Sales History, Reports and the weekly summary** open on the branch you work at. *All branches* needs "See all branches".
- **More than one role for a person** (Users & Roles → *Also works as*): they may do what either role allows. Administrator is
  never an extra role. **Works at** says which branches a person works at; none ticked means any.
- **Ready-made roles:** storekeeper, accountant, supervisor and wholesale seller, added by an administrator when wanted.
- **A changed role, name or look counts at once** on a device where that person is signed in.
- A stray quotation mark on each role's card is gone.

**Walked through page by page, on a computer and a phone** (all 57 pages on a local cloud with a made-up pharmacy)

- On phones at a pharmacy with two or more branches, the account button and the *Add* button ran off the right edge, because
  the branch name pushed the page wider than the screen. The name now gives way.
- The date choices and a page's "?" help stay on the screen; before, they could open partly outside it.
- F10 (Proforma) on an empty sale says what to do instead of doing nothing.

**The Owner Console** (walked through button by button on a local cloud)

- **Reset data could erase more than meant:** pressing Cancel at "Keep the medicine list?" meant "erase the medicines too".
  It is now one question: medicines stay unless ticked, Cancel stops everything, and the address must be typed.
- **Find a pharmacy** by name, address, note or phone; show only those to renew, quiet for 7 days, with sales to check, or
  suspended; sort by name, last activity, renewal or sales.
- The browser's **Back** returns to the list instead of leaving the console, and a reload stays on the pharmacy and its tab.
- Leaving a tab with unsaved features or details asks first. Before, they were lost without a word.
- Disabling a person asks first; disabling or deleting the only administrator says so. Deleted people and branches are in the
  pharmacy's audit log, and a deleted person's open screen is closed at once.
- *Delete* is only under *Reset / delete*, no longer beside *Open*. A new sync key says what stops working.
- Roles are shown by name, the pharmacy's own roles too. Every button has a name. On a phone nothing runs off the edge.
- The check of a new pharmacy's web address works again (its rule was written in a way newer browsers ignore).

## RxPOS 1.57.2 · calls that connect

- **Calls between colleagues** connect whenever both have internet. Each device keeps a live line to the cloud; when only one of
  the two had it (a phone just woken, a weak network), their messages passed each other by and the call stayed on "Ringing…" or
  "Connecting…". The cloud now hands a message to the other person's line, and both apps also look in the cloud until the call
  has its sound.
- **A call that fails to start tells the other side.** Before, the colleague could answer a call that was already over and wait
  25 seconds. The call settings are asked for up to three times, and a call goes on without them on ordinary Wi-Fi.
- **No ringing for a call that is over** when RxPOS is opened soon after, so the next call is not refused as "busy".
- **Signed in on two devices:** both ring, and answering or declining on one stops the other.
- **Chat** says "could not connect" for a call that was picked up and failed, not "no answer".
- **Copy report**, on a call that failed: the steps and times of that call, without names, numbers or addresses.
- **Charts:** the month chart's last tap area no longer runs past the edge of the dashboard when it shows six months.

## RxPOS 1.57.1 · a check of every page and button

- **Cash in and out of a drawer:** the cloud refuses an amount of 0 or less. A negative "cash out" sent by a tampered device
  raised what the drawer should hold.
- **Phones:** large figures on cards (Branches, Reports) wrap instead of being cut off; the numbers on the bottom buttons can be
  read; the block tools in Notes are big enough to tap; search boxes in Settings and Notes have one frame, not two.
- **Appearance:** choosing Light after Dark turns the screen light again; it stayed dark.
- **The till's medicine cards** are as tall as their own row needs; one long name used to stretch every card.
- **Cash Book:** an expense without a description no longer ends in a stray colon.
- **A page that is switched off** (Cashier Desk, Home Deliveries) tells an administrator where to switch it on.
- **Screen readers and keyboards:** Chat conversations, the audience of a message, the till's sale sheet and table headings are
  named properly.
- **Behind the scenes:** the pharmacy server in the Windows app and the hub download is now compiled small (minified) like the
  web app; the website's build tools are updated (0 known faults, from 8); GitHub jobs no longer keep their access pass on disk,
  and jobs that read pharmacies' data print no figures in a public log (tools/keep-private.mjs).

## RxPOS 1.57.0 · checks, locks and comparisons

- **Deliveries keep their stock:** when a device sends everything again (after a restore, or when first linked), a delivery
  now goes up as one action with its batches and stock lines. Before, they went table by table, so a browser closed
  part-way could leave a delivery in the cloud without its stock. A delivery also names its stock lines, and the cloud
  asks the device for any that did not arrive. The **No stock** mark in Purchase History stays as the last check.
- **Daily mini stock count** (Stock Count): about ten medicines, fast sellers and costly stock first; a medicine counted in
  the last 30 days waits its turn. Stock changes only when the count is posted. Settings sets how many, or 0 for none.
- **Price changes** (Reports, Money, and each medicine's panel): who changed a price or cost, when, where, from what to
  what. It starts with this version; earlier changes are in the Audit Log.
- **Refunds & discounts** (Reports, Sales): refunds, returns, discounts and items taken off a saved sale, under the person
  who did it, with each one listed.
- **Compare branches** (Reports, Sales, with two or more branches): sales, profit, margin, expenses and stock losses.
- **Suppliers** (Reports, Money): days from sending an order to receiving it, what came short, and how prices moved.
- **Move stock before it expires** (Stock Transfers): medicine that will expire here but sells at another branch, with a
  transfer ready to check and send.
- **Reorder levels are only suggested.** They used to change by themselves every week; now the Reorder page lists them and
  someone ticks what to apply.
- **Round typed prices** (Settings): prices people type can follow the rounding already used for worked-out prices, to the
  nearest step and never below cost. Off until switched on.
- **Shifts:** a note for the next shift, shown once to whoever opens it; **Move cash to the safe**, which leaves the drawer
  and stays in Cash at hand; a reminder when the drawer holds more than the limit in Settings; and counting notes and
  coins for the opening float too.
- **Lock a finished month** (Shifts): its sales, expenses, payments, stock and deliveries can't be changed or deleted from
  any device until an administrator unlocks it. Something recorded late on an offline till is kept and shown to managers.
- **Monthly report by email** (Settings, Alerts; off until switched on): on the 1st at 7 am, last month's sales, profit,
  expenses, debts and stock value, to the addresses of the daily summary.

## RxPOS 1.56.0 · clients, branches and deliveries

- **A tidier side menu:** small headings that are always open. **Buying** holds Add Stock, Purchase History, Returns,
  Reorder and Suppliers; **Money** holds expenses, cash, banks, debts and loans. Sales History is under Sell, Branches
  shows only with two or more, and Settings, This Device and Get help stay at the foot. Every page keeps its address,
  its keys and its place in search. A pharmacy that chose folding headings keeps them.
  - Money and Reports sit under **Office**; Money's pages come in three sets of tabs, and Expense Categories is a button
    on Expenses. A number says what it counts, and is red only when stock has expired.
  - An administrator chooses what each role sees first (Settings, Menu), with a preview. It never gives access to a page.
  - A line above Settings says whether your shift is open. Small laptops fit the menu without scrolling, and tablets
    start with the icon menu.
  - Phones: **More** has a box to find a page and ends with Settings and help; the bottom buttons show what needs attention.
- **Tidier pages:**
  - Lists keep their tools in one row beside the title, with one **Download** button for PDF and spreadsheet. An empty list
    shows one line and its button. Table, Board and Gallery are inside the Columns button.
  - Each row keeps its main button; the rest (Selling units, Password, Disable and others) are under the three dots.
  - Every date follows the style chosen in Appearance. Spreadsheets keep 2026-12-29 so they sort.
  - The dashboard starts with its main cards, and the period buttons set every card. The others are under **Choose cards**;
    a dashboard someone arranged keeps its cards. Staff who don't see sales figures start with the stock cards.
  - This Device, Appearance, Branches, Reorder, the calendar link and the voucher form fold until they are needed.
    Settings has three headings, and **Restore default settings** is at the end of Data & backup.
  - The till's tour opens only from its help button. Branches counts as low only medicines the branch has stocked.
- **The same client saved twice:** Customers shows **Saved twice?** to managers. Both records are shown side by side, and
  nothing is merged without a yes. Sales, debt, points, prescriptions and vouchers then show under the client kept; no
  sale or payment is rewritten, and **Separate** undoes it. The cloud refuses a merge by anyone who can't approve.
- **Text me when a medicine runs low** (Settings, Alerts): one SMS when a chosen medicine reaches its alert level at a
  branch, between 7 am and 9 pm, and not again until it is restocked. It needs the pharmacy's SMS account.
- **Cashier desk report:** waiting times, tokens not paid in time, medicine paid for and not collected, and each cashier.
- **Ask another branch for stock** (Stock Transfers): the other branch sends it or declines with a reason. No stock moves
  until it is sent.
- **All branches on one screen** (All Branches): sales, cash, stock and who is working, today, yesterday or 7 days. It can
  be one of the phone's bottom buttons.
- **Home deliveries** (off until switched on in Settings): address, rider, fee, and what is still to be paid. A cash fee
  goes into the drawer as a pay-in, and a debt is recorded as the client's payment, each once.

## RxPOS 1.55.0 · deliveries saved without their stock

- **Deliveries without their stock:** Purchase History marks them **No stock**, the dashboard lists them under Sales and
  stock to check, and the evening summary names them. **Put the stock back** shows every medicine first and adds nothing
  without a yes. The device syncs first, and the same stock put back on two devices counts once. A medicine whose stock
  was raised by hand since the delivery is pointed out. **Stock is right already** clears the flag and adds nothing.
- **Phone sale screen:** the safety badges and Clear all (now a bin) share one row, so the medicines start higher up.
- **Dates in messages:** the evening summary, morning order list, weekly WhatsApp summary and scheduled report emails
  write 29/12/2026. Report file names and the rows inside spreadsheets keep 2026-12-29, which sorts correctly.

## RxPOS 1.54.0 · an easier till, and dates written one way

- **Simpler till:** it starts with what every sale needs: the medicines, the payment method, Hold and Charge. **More**,
  beside Charge, shows Proforma, Split pay and each line's label and drug information. The device remembers it. F10 still
  makes a proforma.
- **On a phone:** Charge and the quantity buttons are bigger, the medicines start higher up, and each price shows in
  full. Beside an "Rx only" or controlled drug badge the price box used to shrink until 2500 looked like "2".
- **Dates:** Expiry, Shifts, Reports, returns, payments, salary advances, insurers, PDFs and printed receipts follow the
  chosen date format (29/12/2026) like the other pages. CSV downloads keep 2026-12-29, which spreadsheets sort correctly.

## RxPOS 1.53.1 · downloads that work for everyone

- The Windows and Android download buttons on the sign-in page and on Devices and downloads now get the apps from our own
  cloud. They pointed at a private page, so new pharmacies saw "not found".
- On a phone, a quick sideways swipe no longer makes the browser jump back a page.
- A download that stops when the internet drops can go on from where it was.

## RxPOS 1.53.0 · colour with a meaning

- **Buttons by what they do:** green adds, saves and confirms; blue takes money; yellow edits and changes; red removes;
  teal views and prints; violet sends messages; indigo is for files (scan, import, export). Cancel and Close stay plain.
- **Pages by section:** selling blue, stock teal, expiry and checks red, money green, people violet, reports indigo,
  staff amber, settings slate: on the menu icon, the open tab, the title band and the lists.
- **Figures by value:** solid cards on every page as on the dashboard; a figure below zero is red, and a warning figure
  at zero is green. Each payment method at the till has its own colour.
- Appearance → Look → Pages and buttons switches back to the theme's colours only. High contrast is unchanged.
- Reports: a sale saved without a tax amount no longer makes the sales total show 0.

## RxPOS 1.52.1 · the dashboard cards

- The four solid colour cards are the standard again: today's sales (blue), expenses (green), soon expiring (red) and
  staff accounts (yellow), each with "More info". Calm is still a choice under Appearance → Dashboard tiles.
- Under them: medicines, stock value, gross profit and receipts; total monthly sales; sales vs expenses for the year;
  the daily sales trend; the top 10 medicines. A dashboard someone has arranged keeps its own cards.

## RxPOS 1.52.0 · plainer words, plainer look

**Wording**
- Buttons and messages say what they do in everyday words: Scan one invoice, Suggest names, Check interactions, Device
  check-up. Page descriptions are one short line.
- Automatic readings and checks still say that they can be wrong and that a pharmacist must check them.
- The greeting shared with clients is plain, and each pharmacy can write its own opening and sign-off in Settings.

**Look**
- The dashboard uses one main colour and has no percentage rings; each figure says where it leads ("See sales"). The
  colour tiles are still there under Appearance → Dashboard tiles, and a device that chose them keeps them.
- The sign-in page is simpler, and decorative icons are gone.

**Privacy**
- Get help has a Privacy section: what is sent to outside AI services, by which feature, and how to have it turned off.

## RxPOS 1.51.0 · the rest of the December 2026 audit

**Cost prices and staff emails stay in the cloud for those who don't need them**
- Devices used only by people who sell (cashiers, dispensers) no longer download what medicines cost, and nobody but those
  who manage users downloads colleagues' emails. The cloud works out each sale's cost, so profit reports stay the same.
- Such a till asks the cloud for a short-expiry offer price, so that button needs the internet there.
- Costs already saved on a device are not shown; a device can keep the old view for up to 30 days after someone who
  sees costs last used it. A manager approves by name, without their email.

**Fewer places to look**
- **Medicines** is one page with three views: Stock, Details and Edit prices (before: Inventory, Medicine List, Quick
  Edit). Old links, pins and shortcuts still open; the search goes along; unsaved prices are asked about.
- **Appearance** has every setting for how RxPOS looks: colours, style, text size, menus, dates, amounts.

**Easier to read**
- Faint words made darker, small targets larger, and the last dates in computer format shown in the pharmacy's format.

**Under the hood**
- Build tools updated: no known security warnings left. The largest code files are split up, with no change in behaviour.

## RxPOS 1.50.0 · the December 2026 audit

**Patients, money and stock**
- **Batch recall** finds every sale of a batch, also from before the months a device keeps, and lists the people to call.
  Without internet it says that the list is not complete.
- **Stock card, controlled drugs register and cash book** start from the balance brought forward. On the web they started
  at zero, so the running balance was wrong (it could go below zero).
- **Dashboard periods, Weekly, customer and supplier totals, dead stock** include older sales, or say what is missing.
- **Quantity box**: a click selects the number, so typing 25 makes 25 (it made 125). An empty box can't be charged.
- **Payments**: the cloud refuses amounts of 0 or less; customer, supplier and loan payments each need their own
  permission; a payment above the debt is asked about; Debtors shows what is owed and credit held apart.
- RxPOS asks before it saves a future or very old date, a far larger amount than usual, or a name or phone already used.

**New**
- Settings: ask before a cash sale of a chosen amount or more (5,000,000 to start with; 0 = never), and cash received required.
- Cash book: tick lines against the bank statement, and *For the accountant* (debits and credits).
- Customers: *Offers and news by message*. Messages leaves out clients who have not agreed, unless they are included.
- Branches: stock on its way. Prescriptions: overdue refills stand out, prescriber's registration number.

**Changed defaults**
- The shared calendar shows patients' initials only, unless the pharmacy had chosen (Calendar → Sync with your calendar).
- New passwords have at least 10 characters (existing ones keep working).
- The Dock on computers and two dashboard cards (busy hours, who is in) are off until switched on, on
  devices where nobody arranged them.
- A page that breaks no longer takes the menu with it, and only an administrator can download a device's records from it.

## RxPOS 1.49.1 · December 2026 (one top bar on Windows)

- **Windows: no title bar.** Minimise, Restore and Close are part of RxPOS's own top bar, in its colour, in full screen and
  in a window alike; drag the top bar to move the window. Restore (or F11) makes it a window until the next start.
- **Windows: "Exit – are you sure?"** Closing RxPOS asks first, then backs up: what the PC still holds goes to the cloud with a
  progress bar, and RxPOS closes. Without internet it says how many records are saved on the PC and closes. It warns when
  a sale is still open. Closing no longer hides RxPOS in the tray by itself; the exit screen offers that instead.
- Full screen at the start no longer clashes with a window that was maximised last time, which could leave the taskbar and
  title bar showing.
- **Live connection:** it opens with a short-lived ticket again. The cloud refused the apps' request for one, so the sign-in
  pass went in the connection's address instead. Installed apps are fixed as soon as the cloud is updated.
- **A PC needs RxPOS-Setup.exe 1.49.1 installed once for this**: the title bar belongs to the installed program. Until
  then it keeps updating by itself and works as before.

## RxPOS 1.49.0 · December 2026 (cashier desk, full screen on Windows)

- **Windows: RxPOS always opens in full screen**, over the taskbar. Minimise and Close are at the top right; minimised,
  the taskbar shows, and opening RxPOS again brings full screen back. F11 leaves full screen for now; This device → Full
  screen switches it off on that PC. A PC with an older install opens in full screen too, but its Minimise button leaves
  full screen (the taskbar and the title bar show) until RxPOS-Setup.exe is installed once.
- **Cashier desk (a separate feature, off for every pharmacy).** The RxPOS owner ticks "Cashier desk" under a pharmacy's
  Features; the pharmacy then switches it on per branch in Settings → Quick switches. From then on:
  - A dispenser's till says **Send to cashier** (F9). The customer gets a token such as A12, on screen or on a printed slip.
    The stock is kept for them for 2 hours and leaves only when they pay.
  - The cashier opens the token from the till or the new Cashier Desk page (type A12 or scan the slip) and takes the
    payment. The medicines and prices are locked; the cashier can send it back with a reason.
  - The dispenser hears a sound, sees the token PAID and taps to hand over. The audit log keeps who sent it, who took the
    money and who handed over. The money is in the cashier's shift; staff reports credit the dispenser.
  - "Accept payments" is a new switch in Users & Roles: cashiers, managers and administrators have it, dispensers and
    pharmacists do not. A pharmacy's own roles that sell keep it until it is unticked. With the cashier away, a manager's
    PIN or password lets one payment be taken at the dispenser's till, in the dispenser's shift.
  - The cloud keeps every sale but tells the owner (dashboard, sale checks) about a payment taken without permission, a
    token paid twice, or a sale that isn't what the dispenser sent. Two tills need the internet to see each other's tokens.

## RxPOS 1.48.0 · December 2026 (AI scans, batch split, clearance offers, verified payments, trials and renewals)

- **Every app updates by itself**: web, Android and Windows. Only a PC with a receipt printer on a serial (COM) port needs
  RxPOS-Setup.exe installed once by hand (older installs can't print to one). Data and sign-ins stay. (On 24 December
  the update was held back from Windows PCs with an older install; that is lifted.)
- At the till: a line that needs more than one batch shows how many to take from each, soonest expiry first; the receipt
  keeps one line. Short-expiry offers (off until switched on, Settings → Receipts & stock): a discount is suggested on
  stock that expires soon and given only when someone taps it, never below cost.
- "Verify payment now" on a waiting MTN or Airtel payment, at the till and in Sales History.
- Closing a shift counts cash, MTN and Airtel before the expected totals are shown; the differences go into the audit log
  and the owner's reports.
- A batch sold below zero by two tills: both receipts side by side, and "Reassign batch" puts the stock right with two
  adjustments. No sale is changed.
- AI (needs Gemini switched on in the cloud; without it the earlier readers are used): Scan Invoice and Scan Rx show how
  sure each line is, a prescription is cropped to the medicines before it is sent, "Check interactions" on a sale, and a
  question in Ctrl+K with "?" or Shift+Enter. With no internet or no allowance left, a scan waits. A person checks everything.
- The till's search runs beside the page, and tables of over 100 rows draw only the rows on the screen.
- A pharmacy can renew its plan with MTN MoMo or Airtel Money (Settings → Online & Mobile Money), once the RxPOS owner has
  added their merchant keys. The website has a 14-day free trial form.
- A check on every change that no server secret is in the app.

## RxPOS 1.47.0 · December 2026 (three-colour themes; colour tiles back; compressed uploads; a smaller Android app)

- Themes: every theme is now three colours, as in the RxPOS colour collection: a main colour (side menu, the first
  dashboard tile, buttons), a second colour (the active menu pill, chart bars, the second tile) and an accent (the best
  day's bar, the third tile). The theme menu shows each theme's three colours. Dark versions keep the same three.
- Dashboard: the solid colour tiles are the default again (the owner's choice). This device → Look → Dashboard tiles →
  Calm gives the white tiles with a colour edge.
- Compressed uploads: big changes (over 16 KB) go to the cloud or the hub packed (much smaller), once the
  cloud says it takes them; an older cloud or hub gets them as before. The cloud refuses a packed upload that would open
  to more than 64 MB.
- Smaller Android app: release builds leave out code the app never uses (no names are changed, every plugin is kept
  whole); the build checks every plugin is still inside the app before it is signed. Needs a check on a real Android
  device after the update.
- Fast reports: the Daily sales chart is worked out in one pass over the period's sales (a year's report no longer scans
  the year once per day), and the report's figures are worked out once per date range, branch and records.
- Not built, with reasons: an offline copy of the web version (the web version keeps nothing on the computer, the
  owner's rule since 1.5.1, and holds no records to sell from offline); the hub found by itself on the shop network (an
  address announced on the shop Wi-Fi could be any device posing as the hub and collecting passwords); a faster
  sign-in (the time is the deliberate password check and lockout checks; the connection is already opened early since
  1.46); more work in a background thread (the heaviest job, the daily undo copy, already runs in one; reports gained
  more from the one-pass change than from copying every record to a second thread). Language choice is not in this
  release.

## RxPOS 1.46.0 · December 2026 (branch rules; a calmer look; windows that fit; undo; a faster start)

- Branches: each branch can have its own opening hours (shown on its card as Open now or Closed now, a note on the till
  when it is closed, the closing reminder at its time) and its own stock alert levels (low stock, reorder and the
  dashboard there use them). Own prices per branch are **off by default**: an owner turns on "Own prices at each
  branch" on the Branches page, then sets a medicine's retail price for a branch. Wholesale prices and packs with their
  own price stay the same everywhere; the cloud treats a branch price as a selling price change and checks sales
  against it; turning it off keeps the prices typed in.
- Windows app: a window saved on a screen that is gone opens on the main screen; This device → Full screen (or F11) for
  the till; right-click any page → Open in a new window; Ctrl + / Ctrl − / Ctrl 0 change the text size setting.
- Escape closes open menus and panels as well as pop-ups. Enter moves to the next field in pop-ups. The side menu can be
  dragged wider or narrower; folded to icons, it shows small names under them.
- A pop-up form with changes asks "Leave without saving?". Deleting a single formulation or expense category shows
  "Deleted - Undo" instead of a question; anything with effects (medicines, money, people) still asks.
- Look: calm dashboard tiles by default (Bold keeps the solid tiles); Today, Yesterday and Tomorrow in lists (the full
  date in the tooltip, printouts keep the date); stock badges with a shape and the word LOW or OUT; softer till lines;
  the top bar's search in the middle; Reports' chart dates as on the dashboard; a light or dark side menu on any theme;
  A4 report PDFs carry the logo and the branch. Each has a This device choice to go back.
- Speed: the app's typeface carries only the character sets it uses (about 85 KB less); the Windows and Android apps
  open the cloud connection while starting; a Slow connection mode (automatic on 2G or data saving) loads pages only
  when opened and shows medicine photos as letters; This device → Speed shows how quickly the app and its pages open.
- Language choice is not in this release.

## RxPOS 1.45.0 · December 2026 (no sale outside a shift; a morning checklist; staff and weekly reports; update repair)

- Shifts: a sale is never made outside a shift. Pressing Charge without an open shift asks to start one (with the cash
  float), and the till shows a "Start shift" notice. A shift is never closed by itself: signing out asks to close it
  and count the cash, to hold it and continue at the next sign-in, or to stay signed in. When a pharmacy turns the
  Shifts feature off, sales are not blocked.
- Morning checklist on the dashboard: medicines you keep that are out of stock, fridge and room temperatures not
  logged today, and yesterday not closed.
- Medicines → Expiry: the next 12 months at cost, month by month; a month opens the expiry calendar there.
- Add Stock: when a supplier's cost goes up 5% or more since the last delivery, the line shows the rise and the review
  before receiving asks whether to raise the retail price.
- Reports → By staff: sales, discounts, refunds and edits per person, flagging rates twice the pharmacy's own.
- Weekly summary: a WhatsApp button sends the week's figures as a message.
- This device → Updates: the version that really runs and its build date, whether it is the installed or a downloaded
  copy, and a Repair updates button. The owner console lists tills running an old version.
- Settings search finds more settings, in any word order. A High contrast switch under This device.
- One header pattern: a stock count's downloads (count sheet and CSV) sit under the Export menu, like every list.

## RxPOS 1.44.2 · December 2026 (Windows: the installed version runs; a cleaner sign-in; bigger pay buttons; quicker motion)

- Windows: after installing a newer RxPOS over an older downloaded update, the app said "You have the latest
  version" but still showed the older screens, because a fallback copy of an earlier update was looked at before the
  installed files. A download that is not newer than the installed version is now never used, and such old
  downloads are removed when the app starts.
- Sign-in: the RxPos Pro style no longer draws a dark band and shadow over the form; the pharmacy's name shows once;
  the page fits a 1366 × 768 laptop screen; the Windows and Android download buttons sit side by side.
- Sign-in in the Windows and Android apps: one centred box, without the slogan panel. On the web the brand panel shows
  the pharmacy's own logo when it has one. Going offline shows a notice before Sign in is pressed, and after three wrong
  passwords the error offers "Reset your password". On a phone the browser-or-app explanations fold behind a link.
- The till: the ways to pay are full-width buttons 42 px tall (they were 36 px chips) and Charge is 56 px tall.
- Motion: toasts, pop-ups, sheets and menus open in about 0.2 s (up to 0.45 s before); the dashboard's entrance is shorter.
- Clearer empty lists (transfers, vouchers, insured sales, labels) and the same download icon for every spreadsheet.

## RxPOS 1.44.0 · December 2026 (the best of RxPos Pro, rebuilt in RxPOS, and a page-by-page walk-through)

**The walk-through** (docs/WALKTHROUGH-1.44.md): every page checked on a PC and a phone, fixed and made more compact.

- **Fewer menu entries, related pages as tabs:** Add Stock (Purchase History, Returns), Expiry & Checks (Stock Count,
  Controlled Drugs, Weather & Storage), Shelves & Labels, Customers (Insurers, Loyalty), Cash & Banks, Debts & Loans,
  Payroll under Expenses, Kits and Import under Medicines, Audit Log under Reports, Users under Settings. Every page
  keeps its address, Ctrl K finds it, and each person still sees only what their role allows.
- **Quieter headers:** Columns, CSV, PDF and Export are icon buttons with a tooltip on every list; a page's "?" sits
  beside its title; Debtors and Creditors show their total under the title.
- **More on a phone:** record cards three fields a line, 44 px buttons and tighter rows in the Pro style, tab rows
  that wrap stay neat, the till tour waits low on the screen, the page name gets the top bar.
- **Fixes:** Chat's message box no longer under the Dock on a PC; Add Stock's start card on a phone; Payroll's
  header on a phone; row buttons on touchscreen PCs no longer squeeze the columns.
- **Tidier pages:** Shifts shows today, yesterday and closed days, older open days behind one line; the weather card
  is one line when offline; an empty second table is one line; Add Stock shows its two scan buttons once;
  POS – Wholesale is the till's Retail / Wholesale switch (F3), not a second menu entry.
- **For developers:** the menu's shared entries in src/hubs.ts, shared sizes as design tokens, and every page
  photographed on each pull request (Page screenshots workflow).


RxPos Pro is retired; what the owner chose from it (34 rounds of yes/no) is rebuilt here. Nothing about stock, money or
the cloud changed: every addition reads the records RxPOS already keeps, and anything that saves needs a person.

- **The RxPos Pro look** (This device → Look → Style; Clinic is one tap away): five Pro looks (RxPos Pro, Cobalt
  Horizon, Botanical Atelier, Violet Current, Bordeaux Studio), Pro's deep navy Dark, accents, crisp or soft corners,
  shapes beside colours, a look for each time of day, dark at set hours, a look of the day, a look that follows a
  person to any till and a look for each role. Navy menu with a gold edge, four colour figure cards, underlined tabs
  with a gliding line, frosted pop-ups, menus and top bar, soft status pills, lifting cards, a toast time line, thin
  scrollbars, a sync ring on the avatar, and Pro's navy on A4 papers, receipts (three styles), the calendar, chat and
  the customer screen.
- **Till**: name a held sale, Caps Lock warning, stock and form dots, pack prices, a rolling total, lines that fold
  away, a low-stock note after a sale, near-expiry offers shown beside the medicine.
- **Phone and tablet**: a floating Add button, a big phone total and navy cart bar, a landscape phone till with the
  sale beside the medicines, a navy status bar and splash.
- **Stock**: open a medicine in Inventory for its expiry timeline, margin watch, supplier price trend and a near-expiry
  price idea that a manager approves (the price itself is never changed).
- **Dashboard**: Needs a look (alert centre), sales by staff with the gold leader bar and the day's target, who is in
  today, Mobile Money to match against the statement (off by default), the pharmacy's logo.
- **People and the day**: staff photos, a ten-second warning before an idle sign-out, the sign-in clock, staff colours,
  yesterday's takings at sign-in, a closing-time reminder, a purchase order's timeline.
- **Windows app**: the customer screen opens full screen on a second monitor (it was blocked in the app), a jump list
  (New sale, Add stock, Inventory, Reports), a window that snaps to half a screen, the zoom remembered, a sale and
  waiting records shown on the taskbar and the tray, and an optional Pro title bar with window glass.

## RxPOS 1.43.0 · December 2026 (the RxPOS look as standard, a simple menu, more themes as owner options)

- **The RxPOS look**: Light takes the colours of the website's dashboard picture: a flat deep teal menu with outlined
  rows and a teal pill for the open page, teal on a pale mint page, white cards, figure names in small capitals and one
  solid deep-teal figure card. A new device starts on it; Dark and High contrast are unchanged.
- **A simple menu**: one plain list of pages, without group headings or key chips (the keys still work). Settings →
  Menu lets an administrator hide pages from the menu on every device and turn the group headings back on. Hiding
  only tidies the menu: roles still decide who opens a page, and search (Ctrl K) and links still open a hidden one.
- **More themes, chosen by the owner**: the 30 themes retired in 1.42 are back as extras. A pharmacy has Light, Dark
  and High contrast until the owner ticks more in the owner console (Look & logo). Lists saved before 1.43 keep to the
  three; the cloud stores `themesV: 2` with lists saved from now on.

## RxPOS 1.42.0 · December 2026 (Android 16, one till and one look, a short menu per role, a daily sheet to trust, faster)

- **Android 16 (Google Play)**: the Android app is built with Capacitor 8 for Android 16 (API 36), which Google Play has
  required for updates since 31 Aug 2026. It needs Android 7.0 or newer (Capacitor 8; it was 6.0). Phones install the
  new app once, from Google Play or rxposug.com; an older Android app shows "needs the new installer" instead of taking
  an update it can't run. The Android project is now kept in `android/` instead of being recreated and patched in every
  build. The Windows app and the website are unaffected.
- **Restores stay with one pharmacy**: restoring a pharmacy from a backup makes only that pharmacy's devices download
  everything again; other pharmacies carry on as they were (1 Dec 2026 audit).
- **The nightly backup on time**: the cloud starts the backup at 01:40 Uganda time (GitHub had queued it by 3 to 19
  hours). Needs the cloud secret `GITHUB_BACKUP_TOKEN` (MAINTENANCE.md); without it the backup runs as before. The
  30-day GitHub copy is now kept only on a night the off-site R2 copy fails.
- **Faster cloud from Uganda**: Smart Placement runs the cloud next to its database.
- **One till**: the Standard till on every device, fitting itself to the screen, with Comfortable or Compact (the
  till's menu, or This device). Classic and Advanced UI are retired; the command bar stays on its button.
- **One look**: Clinic, in Light, Dark and High contrast. The other looks, colour themes, gradients and colour levels
  are retired; a device that used one moves to the nearest of the three. 48 KB less style to download.
- **Easier on touch screens**: buttons, tabs, links and table rows at least 44 px tall on phones and tablets; − and +
  beside the till's quantity; the quantity box takes digits only and the mouse wheel no longer changes a number.
  Text at least 14 px (13 px for help lines).
- **A short menu for each role**: the menu shows the pages the role uses every day (cashier, dispenser, pharmacist,
  manager, administrator); *All pages* at its foot shows the rest, remembered on the device. Custom roles keep the full
  menu. Ctrl K still finds every page.
- **Daily stock sheet**: new columns Cash, Mobile Money, Card & bank, Insurance and On credit. The cloud keeps the
  built sheet until the pharmacy changes, so most refreshes cost nothing. Settings → Data & backup → *Copy the refresh
  script* adds a 15-minute refresh, an RxPOS → Refresh now menu and a Last updated cell to the Google Sheet.
- **Faster**: reports and the daily sheet read by date through an index; a sync's checks read the database at once
  instead of one after another; a sale copies and saves only the tables it changes (it used to copy all of them), so
  screens built from other tables don't redo their work; the website asks for its first download as soon as it starts;
  the website's own pages load only when shown (first download 192 KB instead of 208 KB, compressed), and every build
  now fails if the first download grows past its limit (scripts/size-budget.mjs).
- **Code split by job**: the cloud's sync is in `worker/syncpush.ts`; the till's payment window, receipt and command
  bar are in `src/pages/pos/`.

## RxPOS 1.41.0 · December 2026 (shift reports after closing)

- **A shift report as each shift closes**: closing a shift opens its report (Z) for whoever closed it, and every closed
  shift keeps its report under Shifts → Report, to view, print or download as a PDF any day. Someone who may not see
  the expected cash gets the report without the shift's money, the expected cash or the difference.
- **Closed shifts are locked**: a new switch, *Edit closed shifts* (on for administrators, managers and pharmacists),
  is needed to correct a closed shift's cash count or note. Each correction needs a reason and keeps what was there
  before, on the report and in the audit log. Dispensers and cashiers can't change a closed shift; the cloud refuses it.

## RxPOS 1.40.0 · December 2026 (a batch takes its latest bought cost)

- **The same batch received again at another price**: when a delivery adds to a batch already on the shelf (same
  number and expiry) at a different cost, the batch takes the latest bought cost (before, it kept the older cost, so sales
  from it were costed at the old price).
- **Owner tools (cloud, owner-approved only)**: the stock audit shows each day's sales beside the stock
  reconciliation and waits out a busy cloud; a new owner-fixes tool re-dates a delivery received on a later day than
  its draft, writes off expired stock, and reprices medicines that cost more than they sell for. Each is a dry run
  until the owner approves the exact list.

## RxPOS 1.39.0 · December 2026 (stock received by the box, sales costed by batch)

- **A box's price is never one tablet's cost**: a scanned invoice line priced for a box, for a medicine with no Box
  yet, now comes in as boxes (the size read from the name, e.g. "30s" or "10x10", or the nearest usual size) and is
  marked to check the pack size. Add Stock refuses a line whose cost a unit is above its retail price and at least
  twice its last cost, and says to set *Received as* to the box (or raise the price first if the cost really rose).
- **Each sale is costed from the batch it was sold from**: every batch keeps its own delivery's cost, so a new
  delivery at a new price no longer reprices older stock sold after it.
- **Correcting a delivery corrects the medicine's cost**: editing the cost on a medicine's latest delivery now sets
  the medicine's cost too (before, only the batch changed), with an entry in the audit log.

## RxPOS 1.38.0 · December 2026 (the Clinic look)

- **A new look, the same app**: a dark, flat menu with small group names and a teal pill for the open page, a plain
  white top bar, white cards with thin borders, big teal page titles, quiet table headings and one solid teal card
  for today's sales. Every page, tab, menu, shortcut and feature is where it was; it works in light and dark themes
  and on phones.
- **Your choice stays yours**: Clinic is the look on every device that has not picked one. The previous look (Flat)
  and the other styles are still in *This Device & Updates → Look*.

## RxPOS 1.37.0 · December 2026 (a new website home, sign-in and owner console)

- **A new home page at rxposug.com**, built for speed on ordinary phones (Astro, `website/`): midnight navy, RxPOS teal
  and a soft aqua glow; the RxPOS dashboard and till drawn with sample data, with a live offline badge and expiry alert;
  short clips from the real app for sales, stock and reports, and an expiry preview you can try; offline stated
  plainly (Windows and Android work offline, the web version is online only); the price, WhatsApp, calls and
  "Book a free demo". No testimonials until real pharmacies agree to be quoted.
- **The app on the web moves to rxposug.com/?app** (its pages after the # as before). "Sign in" on the website goes
  there; a reload or an old #/ link goes straight back to the app, and pharmacies' own addresses
  (`rxposug.com/<pharmacy>`) and the Windows app's updates are unchanged.
- **The sign-in page and the owner console** have the website's look, in fixed colours an app theme can't change, and
  the sign-in form comes first on a phone. How signing in works is unchanged.

## RxPOS 1.36.0 · December 2026 (TypeScript inside, nothing changes on screen)

- **The same app, now built with TypeScript**: the screens, the pharmacy rules, the cloud and the Windows app's shell
  were converted file by file. Each file still runs exactly the code it ran before (checked line by line), so sales,
  stock, money, sync and printing work as in 1.35.0. The gain is for future updates: the computer now checks every
  change against the shape of the data before it ships, catching mistakes that used to need a test or a pharmacist.
- **Pharmacy rules in one place**: prices from cost and markup, low-stock and expiry alerts, client and supplier
  balances and Add Stock's invoice lines now live in their own tested modules instead of inside the screens.
- Releases are unchanged: Windows and Android update themselves, the web version updates on the next visit.

## RxPOS 1.35.0 · December 2026 (audit fixes: safer records, evening emails that always arrive)

- **Receipt numbers can never go back**: a till's document counters only go up in the cloud, whoever sends them, so no
  receipt or invoice number repeats (EFRIS).
- **The temperature log holds for an inspection**: a reading is never changed once saved, and deleting one needs
  "Edit inventory" (the Delete button shows only to those who have it). The old controlled-drug register table can no
  longer be written from a device; the register itself (from sales and stock movements) is unchanged.
- **Evening summaries and Excel reports always arrive**: each pharmacy is sent on its own, and one that was missed (a
  refused email, a run cut short) is sent again until 22:55 Uganda time, never twice.
- **AI**: an unreadable answer when making a drug quiz or reading a prescription now says "try again" instead of failing,
  and the AI search bar only ever opens a page of RxPOS.
- **Security updates** of the app's libraries (React Router 7, zod), and Android builds that no longer fail when
  Maven Central is busy.

## RxPOS 1.34.0 · December 2026 (Live web version, faster sync, floating Dock)

- **The web version opens live from the cloud.** It says "Opening … live from the cloud" (not "Setting up on this
  device"), the till is ready as soon as medicines and stock are in, and the rest arrives quietly with no "Downloading
  older records" banner. The status shows **Live** while it is connected to the cloud.
- **Stock, debts and cash are right on the first screen**: the brought-forward figures are fetched side by side with
  the records instead of after the whole history (web, Windows and Android).
- **No more false "Offline"**: one dropped or slow request is tried again in 2 seconds without changing the status;
  Offline shows only when the internet is really off, or the cloud stayed out of reach twice while the live line was
  down. On the web, the "No internet" screen waits 4 seconds, so a Wi-Fi switch doesn't cover the screen.
- **Faster first downloads**: six ready-made chunks are downloaded side by side (was three), which helps most on slow,
  far mobile links.
- **Computers: the bottom bar is now a floating macOS-style Dock** that magnifies under the mouse; turn it off in
  This device → Extras.

## RxPOS 1.33.0 · November 2026 (Dashboard for dispensers without sales)

- **Dispensers see the Dashboard again, without sales or money**: stock health, low stock, expiry, sell-first batches
  and stock alerts. Sales, receipts, takings, profit, expenses, stock value and the sales charts stay hidden.
- **New switch "Sales and money on the Dashboard"**, set by the administrator for any role. Managers and pharmacists
  have it; dispensers and cashiers don't. Every role that saw the Dashboard before keeps its figures.

## RxPOS 1.32.0 · November 2026 (roles and permissions tidied)

- **Every permission is a switch any role can have, and only the administrator turns switches on or off.** Built-in
  roles can be renamed. Managers still add and edit staff, but no longer change roles.
- **New switches**: See the Dashboard, See the cash expected in the drawer, See all sales, Change selling prices,
  Change cost prices, and Approve with my PIN (big refunds, stock losses, order requests: it was fixed to managers).
- **Costs and prices**: Quick Edit, the medicine form, Inventory edit, selling units and Import change a cost only with
  "Change cost prices" and a selling price only with "Change selling prices". The cloud refuses either without the
  switch, unless the change comes with a delivery or a change of the unit of issue.
- **Dispensers and cashiers** land on the till and no longer see the Dashboard, the day's takings, other people's
  receipts (only their own from today, to reprint one) or the cash the drawer should hold: the cash-up is blind.
- **Pharmacists** count stock and a manager posts the count; they no longer change costs, write off stock, or edit
  past sales and purchases. Refunds and selling prices stay.
- A role a pharmacy saved before this keeps its ticks; the new switches start as the new defaults (built-in roles) or as
  before (the pharmacy's own roles). The administrator sees "Reset to default" with a note on a built-in role saved
  earlier.

## RxPOS 1.31.0 · November 2026 (VAT per item, EFRIS receipts, Mobile Money never lost, calls, loyalty, no lock screen)

- **VAT per item**: each medicine is standard, zero-rated or exempt (a pharmacy default for unclassified ones, standard
  so no total changes until you classify). Receipts, Reports and the emailed summary show VAT by category.
- **Mobile Money never lost**: every MTN / Airtel request is kept in the cloud with the basket, and settled by the
  till, the network's callback or a 5-minute check. A payment that came in with no sale shows on every till, and a
  person records the sale from the saved basket or marks it handled.
- **Calls**: a call rings closed Android apps by push; a failed call says why and offers WhatsApp or a phone call.
- **Loyalty points and vouchers**: registered clients earn points on what they pay and spend them at the till; vouchers
  with a code, value and expiry, used once. The owner sets the rates or turns it off.
- **No lock screen** (the owner's choice): the till no longer locks itself, Ctrl+Shift+L and Control Centre's Lock
  the till are gone, and "Remember me" opens straight in. The quick PIN still signs in.
- **Idle sign-out** (Settings → Alerts & storage → Idle sign-out, Off until set, 15 minutes to 4 hours): a shared till
  signs itself out when nobody uses it, never during a sale or while a dialog is open.
- **URA EFRIS fiscal receipts** (off until switched on; docs/EFRIS.md): the cloud fiscalises each sale with URA and the
  receipt (printed, PDF, WhatsApp/SMS) carries the fiscal document number, verification code and QR code. A sale made
  offline is fiscalised when its till is back online. A refund becomes a credit note application; its number appears
  on the receipt once URA approves it. Keys are added in the Owner console; Settings → Receipts & stock tests and switches it on.

## RxPOS 1.29.0 · November 2026 (website redesign, Get help, the evening SMS, balance sheet and cash flow, plans and renewals)

- **Get help** (menu → Settings → Get help): WhatsApp, call or email RxPOS support, let support see the screen with
  AnyDesk, and search the common questions.
- **The 9 pm summary by SMS** too: add up to 3 phones in Settings → Alerts (two SMS at most, through your SMS account).
- **Balance sheet and cash flow statement** in Reports → Money, worked out from your own records, with PDF.
- **PDF of the Cash Book.**
- **Website redesign**: a new home page with real screens, the starting price (from UGX 500,000 a year) and WhatsApp
  +256 777 224809; a downloads page; how-to videos; and the blog with three new guides.
- **Plans and renewals** (owner console): each pharmacy's plan and paid-until date, reminders by email and SMS before
  and after it, a notice for administrators. Nothing is ever locked or stopped.

## RxPOS 1.28.0 · November 2026 (theme families back, 33 themes)

- **Themes grouped by colour again** in the theme menu (the palette in the top bar): Blues, Greens & Teals, Purples,
  Warm, Neutral & Lime, Dark and Multi-colour, as in 1.17.
- **16 themes back**: Electric Blue, Sky Blue, Ocean Cyan, Steel Blue, Midnight Navy & Sky, Emerald Mint, Sage, Mist
  Gray Teal & Lilac, Pharmacy Purple, Alabaster Indigo & Coral, Pharmacy Amber, Ubuntu Yaru, Lime on Charcoal,
  Charcoal on Lime, Terminal and Neon Indigo. Anyone who had one of them chosen gets it back.

## RxPOS 1.27.0 · November 2026 (sale slips, branch requests, missed sales, oversold alert, commission, your data, website)

- **Sale slips.** Hold a sale and print its slip with a code (S-XXXXXX); at any till, type the code to open it and
  charge it. The held sale is removed once it is paid.
- **A pharmacist's order is a request.** It goes to a manager, who approves it into an ordinary draft order. The
  dashboard tells managers what is waiting.
- **"Customer asked, we had none."** Note it from the till; Reorder counts it as demand and lists what customers ask
  for that you don't stock.
- **Sold below zero.** When two devices sell the last packs of a batch offline, the dashboard lists the batch, who
  sold it, and links to Stock Count.
- **Sync status always in sight**: a quiet "Synced 14:05" in the top bar.
- **Commission and staff sales** in Reports; set the percentage in Settings → Receipts.
- **Your data, as spreadsheets** in Settings → Data & backup, and an optional **7 am low-stock email**.
- **rxposug.com** has a front page with a contact form, a features page, a help guide, articles and a page on moving
  to RxPOS. Each pharmacy's own address still opens its sign-in.

## RxPOS 1.26.0 · November 2026 (hover tips on every control; no empty row buttons)

- **Every control explains itself.** Rest the mouse on a button, tab, link, list or field and a tip says what it does:
  Edit opens the record to change it, Columns chooses the columns shown, Low stock shows the medicines at or below
  their reorder level, a table heading says how to sort, move and resize it, and each menu group names the pages it
  holds. Controls that already had a tip keep theirs. Nothing changes on touch screens.
- **No more empty buttons in table rows.** On a computer, a row's action buttons shrink to their icons; a button with
  only words (View on Purchase History, Edit on Users and others) showed as an empty pill. Those now keep their words.

## RxPOS 1.25.0 · November 2026 (stock controls: losses flagged, reasons, manager approval, shrinkage; cost changes logged)

- **Stock taken off by hand is watched.** An adjustment, inventory edit or expired write-off needs a reason from a list
  (damaged, expired, lost or stolen, count correction, entry mistake, sample, found, other). Above the limit (UGX 50,000
  a line by default), someone who isn't a manager needs a manager's PIN or password, and the approver is kept on the
  change. The owner sees each loss over the limit, and each day whose losses pass UGX 200,000, under **Sales and stock
  to check**. Set the limits in **Settings → Stock controls**.
- **Stock Count asks for a recount** of its big lines before the count is posted, and a count that takes off more than
  the limit needs a manager's approval.
- **Stock controls on the dashboard**: shrinkage this month (aim for 2% of the cost of sales or less), by reason and by
  person, deliveries against the cost of sales for the last 8 weeks, and reminders when no delivery has been recorded
  for a week, when the weekly order is due and when expired stock is still on the shelf. **Sell these first** lists the
  batches that expire soonest, with their shelf.
- **New report: Reports → Stock → Stock losses**, every change made by hand with its reason, who made it and who
  approved it.
- **Expired stock is caught on the way in**: Add Stock warns about an expiry date already passed, and an import asks
  before adding expired stock. **Write off all expired** does the monthly clean-up in one step.
- **Every cost price change is in the audit log**: Add Stock, Quick Edit and the inventory editor record the cost
  before and after, and the weekly stock audit says when and why each cost changed.
- **For the owner**: a weekly stock-audit email every Monday, the Owner Console shows which app version each device
  runs, and the daily summary lists the day's stock losses.

## RxPOS 1.24.0 · November 2026 (every table works like Add Stock; layouts follow you; stock kept right)

- **Every table works the way Add Stock's lines do.** Drag a heading to move its column (or use its ← → arrows), drag
  its right edge to make it wider or narrower (double-click the edge: as wide as its content), click it to sort, and
  choose the columns shown from the **Columns** button. Each table keeps its layout, and **Standard columns** puts it
  back. Sales, Purchases, Inventory, Quick Edit, Stock Card, Expiring, Reports, Reorder, Returns, Kits, Transfers,
  Quotations, Insurers, Finance, the Controlled register, Shifts, Payroll, Users, Reminders, Storage and Stock Count
  all work the same, with CSV (and PDF where there was one) of the rows as shown.
- **No more hidden rows.** Lists show the first 100 rows and more as you scroll, always saying "Showing 100 of 2,340".
  **Quick Edit shows every medicine** (filter: In stock or All medicines), and Stock Card lists every medicine.
- **Tabs move and hide**: drag a tab, or right-click it for Move left, Move right, Hide, Show hidden tabs and Standard
  order (Ctrl + Shift + ← → moves the tab in focus).
- **Your layout follows you**: the columns, sorting and tabs you set are kept with your sign-in and show on every
  device you use. Only you receive your layout.
- **Stock stays right** (stock audit): a count no longer takes off a sale twice, Scan & count adds a box per scan,
  counts typed in boxes are caught, a transfer is received once, a delivery edit can't be applied twice, part-returned
  sales can't also be refunded in full, and expired write-offs stop at what the batch holds.
- **Administrators can turn the till's idle lock off** (Settings), for a till that should stay open.

## RxPOS 1.23.0 · November 2026 (split payments, part returns, receipt printer and cash drawer, safer sign-ins, 17 themes)

- **Receipts print straight to the thermal receipt printer** (ESC/POS, USB, network or Bluetooth) and the **cash
  drawer opens** on a cash sale. Set it up at **This device → Receipt printer**, then press **Test print** to check the
  printer and the drawer before the first sale. A device with no printer set up prints as before.
- **Signing the Windows app is coming.** The release build is ready to sign it with SSL.com eSigner, so Windows will
  show RxPOS as the publisher, once the certificate is bought and its secrets are added. 1.23.0's installer is not
  signed yet.
- **Sign-ins renew themselves every 15 minutes** instead of lasting 30 days; a sign-out, a new password or "Sign out
  everywhere" ends them in the cloud at once (docs/SIGN-IN-AND-UNLOCK.md).
- **The till locks after 5 idle minutes** and opens with the quick PIN; "Remember me" is 7 days and reopens locked.
- **Patients' data is encrypted on Windows and Android devices** (each device its own key; Windows keeps it with
  DPAPI). Existing data is encrypted in place at the first start, nothing lost, offline sync unchanged.
- **17 themes in four groups**: the theme menu lists themes by how alike they look: **Light** (Light, Pharmacy Blue,
  Pharmacy Green, Royal Purple, Sandstone & Terracotta), **Dark** (Dark, Midnight Blue, Pharmacy Night, Twilight
  Violet, Graphite Amber), **High contrast** (High contrast, Monochrome & Scarlet, Graphite & Lime) and **Colourful**
  (Brand colour, Cool & Crisp, Royal Iris & Butter, Vibrant Neon). Look-alikes stay retired and open as the closest
  theme in their group. The owner still chooses which themes each pharmacy may use.
- **Split pay** at the till: one sale paid part in cash, part by card, Mobile Money or bank, part on credit. Each part
  is booked to its own account; only cash gives change. Receipts, Sales History, Shifts, Close the day, Finance and
  the report emails show each part. (Mobile Money in a split sale is recorded by hand; the phone request is for a
  sale paid wholly by Mobile Money.)
- **Return part of a sale** (Sales History → Refund or return): choose how many of each line come back, in whole
  packs and kits. A credit note (CN-…) records it; stock goes back to the batch it came from; the insurer's share,
  then any debt on the sale, comes off first and the rest is paid back the way the sale was paid. The sale itself is
  not changed, so a closed day stays closed. Returning the rest later brings the sale to exactly zero. The cloud
  checks each return against its sale. A whole sale is still refunded as before.
- **Cash in the drawer** counts everything: cash sales (and cash parts), refunds and returns, debts paid in cash,
  expenses and payments made from Cash at hand, and new **Pay cash in / Pay cash out** at Shifts. A sale made and
  refunded in the same shift is no longer taken off twice. Close the day shows the day's cash in and out.

## RxPOS 1.22.0 · November 2026 (selling units; a tidier app)

- **Selling units**: each medicine can be sold by the tablet, pair, half strip, strip or box (Medicine List → Selling
  units), each with its own retail and wholesale price and the unit the till starts on. A medicine marked "not sold
  loose" never sells single tablets at the till.
- **Change unit of issue** (needs Adjust stock and Medicines): e.g. 1 box = 100 tablets multiplies every batch in
  every branch, divides prices and costs, keeps the old unit as a pack at its old price and records the change.
  Reports, refunds and the daily stock report count earlier sales in the new unit. Audited.
- **Six menu headings**: Sell, Stock, People, Money, Reports and Settings. Pages that overlapped share one menu entry
  and open with tabs at the top: **Medicines** (Inventory, Medicine List, Quick Edit, Stock Card, Formulations),
  **Messages** (Chat, Messages & SMS, Reminders), **Expenses** (with Expense Categories), **Banks** (with Deposits &
  Withdrawals), **Reports** (with Sales History and Weekly Summary), and Prescriptions, Drug Information, Notes &
  Calendar and Branches. Every page keeps its address, F-keys and Ctrl+K entry. Each role sees only what it can use;
  This device is in the account menu for staff who can't change settings.
- **Extras off by default**: Control Centre, the App Library and the home screen are switched on in This device →
  Extras; the idle shop window in Settings → Alerts & storage (minutes; it never covers the till).
- **A quieter till**: search, the sale, the total and pay. Scan Rx moved to Sell → Prescriptions → Scan Prescription
  (open to anyone who sells); weather alerts wait until you leave the till.
- **Four themes**: Light, Dark, High contrast and Brand colour (the pharmacy's colour, set in Settings → Receipts &
  stock). A retired theme opens as Light or Dark. Colour level, gradient and surface style moved to This device → Look.
- **One style** for buttons, spacing and tables (styles/system.css).
- **Updates arrive whole**: a file missing from the website is now a plain "not found" that Cloudflare never keeps,
  and each deploy clears Cloudflare's old copies, so a Windows till is never handed a wrong update file (1.21.0's
  deploy check caught one Cloudflare location keeping 9 of its files wrong).

## RxPOS 1.21.0 · November 2026 (one app: React; sharper reading of invoices and prescriptions)

- **One app.** RxPOS is the React app from now on. The Flutter app is retired (kept read-only in `archive/`): the
  cloud sends every pharmacy to the React app, a browser still on the Flutter web app moves to it at sign-in, and the
  owner console's "New RxPOS app on the web" switch is gone. Installed Flutter apps keep working but get no updates:
  install the RxPOS app from the sign-in page instead.
- **Downloads** on the web sign-in page are the RxPOS Windows installer (now always `RxPOS-Setup.exe`) and Android
  app from the newest release.
- **High-accuracy reading** of invoices and prescriptions, printed, scanned or handwritten: when the cloud has an
  Anthropic key, Claude reads each page first and the open models check it or take over (owner console → Features →
  "High-accuracy reading (Claude)" switches it off per pharmacy). Nothing is saved until a person checks it.
- **Digital PDFs**: each page's own text goes with its picture, so names, numbers and batch codes are copied exactly.

## React (classic) app 1.20.0 · Flutter app (next build) · November 2026 (fewer mistakes in Add Stock)

- **The review before receiving** (both apps): Receive stock first sums the delivery up (supplier, invoice, date,
  lines, units, total, new medicines, price changes) and lists what is worth a second look: a date more than 3 days
  ago (often read off a scanned invoice), the same supplier's invoice number already received, an invoice total that
  doesn't match the lines, a unit cost twice or half the last one, a quantity 5 times the most received before, stock
  expiring within 6 months, a retail price below cost. Nothing is refused by it: "Receive anyway" or "Go back and fix".
- **Invoice total** box on the delivery (filled in from a scan), compared with the lines as you type; a date that is
  not today says so ("Read from the invoice: check it" after a scan), with **Use today**.
- **The website** (rxposug.com and each pharmacy's address) opens the classic (React) app again, the owner's choice;
  the Flutter web app stays at rxposug.com/app/ so work left unsent in it can still go up.

## React (classic) app 1.19.1 · November 2026

- The owner's law is readable at `/ai-policy.txt` (and `/.well-known/ai-policy.txt`) on rxposug.com and
  api.rxposug.com: a file now, as both sites serve files before the Worker. The approval guard (428) was unchanged.

## React (classic) app 1.19.0 · Flutter app (next build) · November 2026 (the owner's rules)

**The owner's law:** no AI agent or script changes a pharmacy's data in the cloud without the owner's approval
(CLAUDE.md, AGENTS.md). The cloud refuses direct record writes, restores and database moves without
`X-Owner-Approved: yes` (HTTP 428) and publishes the law at `/ai-policy.txt`. In the apps, AI only suggests.

- **Scanning invoices**: photos are evened out and sharpened before reading; pages read side by side; handwriting
  conventions ("/=", ditto marks) in the instructions. Lines are matched allowing misread letters, abbreviations
  (PCM, Amox), generic names, barcodes and names learned from earlier deliveries; a different strength is never chosen
  by itself, only offered ("Is it …?"). A month-only expiry is the 30th (28th in February). A batch or expiry not read
  well is taken from the medicine's last delivery, marked to check.
- **Add Stock**: start with the scan; the invoice details fold to one line; lines to check come first and are each
  ticked "Checked" before Receive; on a phone each line is a card; the supplier's last markup and each medicine's pack
  are offered again; the next box to fill is outlined; the search drops down from its own line (fixed in glass themes).
- **Medicines**: Tidy names (house style and AI suggestions, approved one by one); the same item under different names
  merged on approval (stock moved by "Merge" stock moves, the old name kept as an alias, nothing rewritten).
- **Shifts**: "Start your shift?" on signing in, "End your shift?" on signing out (count the cash, then sign out);
  past sales outside any shift become rebuilt shifts (no float, no cash count) once the owner approves the list.
- **The till** opens on In stock, A–Z; no Recent filter; a typed search still finds everything.
- **Dashboard**: cards moved by dragging their grip, resized by their right edge, and a card menu; no trend line or
  change line on the figure cards; Edit widgets in This device (Flutter).
- **Everywhere**: a right-click or long press opens the page's options; menu counts and the bell highlight only what
  is new; the theme panel's sections fold; no "Online" card; the pharmacy's name bigger; the phone till's payment
  details start folded; the "All pages" sheet removed (Flutter).

## React (classic) app 1.18.0 · Flutter app (next build) · November 2026 (behaviour)

The owner's choices (20 Nov 2026), the iPhone and Linux way, each switched on per device:
- **Control Centre** (the sliders button in the top bar): dark mode, the gradient, Sheets & gestures, Dynamic Island,
  Home screen, Tiling, the compact menu, Sync now, the App Library, Lock the till, and auto-lock (Never, 2, 5 or 15
  idle minutes).
- **Till lock screen**: the time, the date and what is waiting (messages, expiring and low stock) over a screen that
  hides the page. It opens with the person's quick PIN or password: checked on the device, else by the cloud's own
  sign-in (with its limit on wrong tries), which is closed again at once. Ctrl+Shift+L locks; a reload or restart keeps
  it locked; page keys and the scanner do nothing behind it; someone else can sign out instead.
- **Home screen**: the dashboard's widgets in three sizes, plus a clock and small figures (today's sales, low stock,
  expiring), and a dock of the main pages. Press and hold (or Edit home screen) to remove, resize, move and add
  widgets; kept on the device.
- **App Library**: every page this person may open as app icons in folders by menu group, Suggestions first, and a
  search that lists pages A to Z.
- **Dynamic Island**: messages in a black pill at the top centre that grows to show them.
- **Sheets & gestures**: pop-ups rise from the bottom with a grab handle; drag down to close.
- **Tiling** (wide screens): a second page (lists and look-ups, never the till) tiled beside the one in use.
- **Flutter apps**: Control Centre, the till lock screen (also after a restart), the App Library, Dynamic Island
  messages, sheets you drag to close, and the 1.17.0 gradient buttons and six presets for the menu and page bands
  (white words on them, AA). The home screen and tiling are in the classic (React) app for now.

## React (classic) app 1.17.0 · Flutter app (next build) · November 2026 (looks)

The owner's choices (20 Nov 2026):
- **Gradients** (theme menu → Gradient, on each device):
  - A page background of the theme's own colours: Off, Soft or Bold. Cards stay solid, so words read.
  - Gradient accents on the main buttons, the open menu item, card headings and toggles.
  - Six presets for the menu and the banner: Sunrise, Ocean, Forest, Berry, Dusk and Neon. Their words are made
    readable on both ends of each gradient.
- **A dark twin for every theme**: Dark and System keep the pharmacy's colours (Pharmacy Green stays green at night)
  instead of switching to Navy Teal. The twins are not in the list; Light and Dark move between them.
- **Styles** (theme menu → Style), each in the theme's colours, light or dark, with matching icon weights:
  - **Linux**: GNOME (Adwaita: rounded cards, centred title, pill buttons), KDE Plasma (Breeze: crisp, compact, blue
    focus), elementary OS (airy, gentle shadows) and Ubuntu (a dock of coloured icons, rounded window cards).
  - **Apple**: iOS (big titles, frosted bars, grouped lists, segmented controls, springy) and Liquid Glass (iOS 26:
    clear glass and capsule bars).
- **Themes**: Terminal (green on black, fixed-width type, a blinking caret) and Ubuntu Yaru (orange on aubergine).
- **Fewer, clearer themes**: look-alikes merged, 31 themes in seven sets: Blues, Greens & Teals, Purples, Warm,
  Neutral & Lime, Dark (every dark theme) and Multi-colour. A device or an owner's list using a merged theme opens the
  one it joined:
  - Cobalt & Warm Amber → Pharmacy Blue; Porcelain & Signal Blue → Electric Blue; Deep Ocean & Cyan → Vibrant Neon.
  - Lavender and Midnight Indigo → Royal Purple; Obsidian, Purple & Mint → Twilight Slate & Soft Violet.
  - Sage & Forest Emerald → Emerald Mint; Mint & Warm Coral → Mint Teal; Forest Green → Pharmacy Green.
  - Amber Gold → Pharmacy Amber; Charcoal & Gold → Graphite Amber; Dark Forest → Pharmacy Night.
- **Flutter apps**: the dark twins, the six styles and the gradient background. The gradient accents and presets
  follow with 1.18.0.

## React (classic) app 1.16.0 · Flutter app (next build) · November 2026 (the clean-up)

The owner's clean-up list (19 Nov 2026): fewer things competing on each page.
- **Menu and top bar**:
  - One menu group open at a time, and pages used now and then (Kits, Formulations, Shelves, Scan Prescription, Drug
    Quiz) sit under **More**.
  - No page counts on the group titles (alert counts stay), a short "Online · RxPOS 1.16.0" chip, and no Premium UI
    switch (Navy Teal is in the theme menu).
  - Pin this page and Keyboard & mouse are in the account menu.
  - Where a page has its own search, the top bar's search shrinks to its icon.
- **Notices**: "Needs attention", the weekly summary and the reminders show on the dashboard only, and never on a
  phone; the bell keeps them. Messages and calls still show everywhere.
- **Tips**: a small "?" on the page opens its tip; nothing opens on its own (the till's tour still runs once).
- **Dashboard**:
  - One period picker for the whole page, which the daily chart follows.
  - The bento row keeps the week at a glance and the next step, with no copies of the chart or the latest sales.
  - A shorter banner with the date in it.
  - The setup checklist folds to one line once half is done.
  - The figure cards' labels fit on one line.
- **Lists**:
  - One date button everywhere: Today, Yesterday, 7 days, This month, Last month or your own dates.
  - CSV and PDF are under **Export**, and Sales History's filters are behind a **Filters** button.
  - A click on a row opens it. At rest only the ⋯ shows; the actions appear as icons when you point at the row.
  - Columns empty on every row are left out (Medicine List: Strength, Category, Wholesale).
  - Inventory tags only what needs a look, and the Walk-in Customer is not in Customers.
  - Money columns carry the currency in their heading.
- **Till**: the layout, the customer display, Training and the keys are in one ⚙ menu.
- **Reports**: the groups and their reports sit on one row, with no shortcut cards.
- **This device**: Log out is a normal button, and the app version and the AI doctor are at the end.
- **Forms**: help sits under each field, the buttons stay in view, and dialogs use two columns on a PC.
- **Everywhere**:
  - One spacing scale, three heading sizes and three kinds of button.
  - Light themes sit on a near-white page, and tables have quieter tints.
  - Numbers roll up once per session, and pages no longer rise in.
  - The theme menu shows six recommended themes, with every theme under "All themes".
  - Icon-only buttons are labelled.

## React (classic) app 1.15.0 · Flutter app (next build) · November 2026 (themes)

- **41 themes in six sets** (both apps). Every set has new palettes: Blues (Porcelain & Signal Blue, Midnight Navy &
  Sky, Cobalt & Warm Amber, Deep Ocean & Cyan), Greens (Mist Gray, Teal & Lilac, Sage & Forest Emerald, Graphite & Lime
  Spark, Mint & Warm Coral), Purples (Obsidian, Purple & Mint, Alabaster, Indigo & Coral, Royal Iris & Butter Yellow,
  Twilight Slate & Soft Violet), and Warm & Neutral, renamed from Warm & Lime (Sandstone & Terracotta, Pure Monochrome &
  Scarlet, Charcoal & Gold). The dark ones stay in their own set. A palette's second colour is the second chart line.
- **The glossy Pharmacy themes**: Pharmacy Blue, Green, Purple, Amber and Night. They have a gradient menu with an
  online chip, a welcome banner, and the four figure cards each in its own colour.
- **A Multi-colour set**: Cool & Crisp, Vibrant Neon and Neon Indigo (a neon indigo dashboard). Charts and tables use
  five colours.
- Every colour is checked for readability (WCAG AA) in both apps. Warnings keep their meaning: OK is green, low stock
  amber, expired red.

## Flutter app (next build) · November 2026 (speed)

- **A faster till after each sale**: a sale changes stock, not medicines, so the app keeps its medicine list (the
  pharmacy's medicines with the 9,710-medicine catalogue, sorted) and its lookups, and only the stock figures update.
  The list is built again only when a medicine, batch, client or supplier changes.

## React (classic) app 1.14.1 · Flutter app (next build) · November 2026

- **Whole amounts on the dashboard** (the owner's choice): the figure cards show UGX 152,000 rather than UGX 152K.
  Short amounts are a setting: This device → Amounts → Short (UGX 152K). Both apps; receipts, reports and lists always
  show the whole amount.

## React (classic) app 1.14.0 · Flutter app (next build) · November 2026 (look and clarity review)

Nothing to do on the tills: they update by themselves. Every change is in both apps unless it says otherwise.

- **Dates** (classic app): every date is shown and typed in the format chosen in This device → Date format (DD/MM/YYYY
  by default). A computer set to US English no longer shows 2 November as 11/2/2026, the date boxes no longer show
  mm/dd/yyyy, and Expenses, Deposits, Debtors and Prescriptions show their dates instead of a raw time stamp.
- **Nothing cut off**: the till's title, medicine names (three lines on a tile) and "No items yet" on phones; the menu's
  headings and page names (shortcut keys show when you point at an item); the line under each figure card (two lines);
  the Audit Log's filter chips.
- **Readable colours**: on the light-coloured themes (Sky Blue, Ocean Cyan, Emerald Mint, Amber Gold, Lime on
  Charcoal) links, totals and names on the Flutter app's screens use the theme's readable shade, not the pale button
  colour.
- **Status colours**: OK is green, warnings amber, and danger (expired, out of stock, errors) red in every theme, each
  readable on its own pill. The rest of each theme keeps its two colours.
- **Themes**: four dark themes (RxPOS Navy Teal plus Midnight Blue, Dark Forest and Graphite Amber) in a Dark set;
  Steel Blue moved to Blues and Sage to Greens; "Charcoal Lime" and "Lime Charcoal" are now "Lime on Charcoal" and
  "Charcoal on Lime". Both apps' themes come from one list (tools/flutter-palettes.mjs).
- **Nothing in the way**: the raised Sell button no longer covers the end of a page on phones; one place to choose the
  client on the Flutter till (with New client on it); no keyboard hints such as (F8) on phones.
- **Shorter menu**: the 17 medicine pages are in two groups, Stock and Medicines.
- **Empty pages**: a clear picture and words, and the next step as a button (Open the till, Add client, Receive stock).

## React (classic) app 1.13.0 · Flutter app (next build) · November 2026 (UI batch 3: 61 improvements, both apps)

Nothing to do on the tills: they update by themselves. Every change is in both apps.

- **The till**
  - Undo instead of "Are you sure?" when removing a line, clearing the sale or a held sale (money and stock that are
    already saved still ask first).
  - Phones: the total and Charge always in view; the sale opens as a pull-up sheet.
  - Bigger − / + on each line; Enter in a quantity goes back to the search; a short pulse and a light tap on add.
  - Medicine photos on the tiles (camera or file in the medicine form), the first letter when there is none.
  - A customer display for a second screen; training mode that saves nothing; a short tour on the first visit.
  - Refunds over a set amount need a manager's PIN or password; the approver is kept with the refund.
- **The dashboard**
  - Daily bars with their amounts and an average line; tighter figure cards with short amounts (UGX 1.2M);
    the best day and busiest hour; a busy-hours chart; a setup checklist for a new pharmacy; "What's new" after an update.
- **Tables and lists**
  - Sticky headings and totals, columns to choose, a bar for ticked rows, editing price and reorder level in the table
    (audited), arrow keys, "load more", details beside the list on wide screens, stock bars, swipe actions and pull to
    refresh on phones, and empty lists that say what goes there.
- **Forms**
  - Checks as you leave a field, "Draft saved" times, (?) help on tricky fields, instant saves with a cloud tick, amounts
    with commas, phone numbers that format, the first field ready, phone-sized pop-ups, clear "this will delete…" dialogs.
- **Look**
  - One text scale, text-size presets, patterned chart lines, 44 px touch targets, one date control with presets,
    the pharmacy's own logo everywhere (Settings → Pharmacy), a branded sign-in with a PIN pad and recent staff,
    an opening screen and a friendly error page.
- **Pages**
  - Expiry calendar, shelf map, Ctrl+K suggestions, a clear offline banner, "Edited by" on records, the audit log in
    sentences, chat typing and read ticks, the phone's bottom bar chosen on the device, a summary line on each report.
- **Buying stock**
  - The supplier's invoice beside the Add Stock form; checking an order by scanning each pack (missing and extra said
    before receiving); each supplier's last price on an order line; stock in the other branches.

## React (classic) app 1.12.0 · Flutter app (next build) · November 2026 (a cleaner, calmer look; safer till)

Nothing to do on the tills: they update by themselves. Every change is in both apps.

- **Cleaner**
  - The dashboard greeting no longer repeats the search box and the bell: they are in the top bar.
  - Ordinary sales carry no "Paid" or "completed" pill (Sales History, Latest sales); only Owing and Refunded stand out.
  - A page tip shows once: the next visit it is gone, even without "Got it".
  - Equal medicine tiles at the till: names on up to two lines, the stock pill beside the expiry pill.
- **Polish**
  - Three corner sizes everywhere (8 chips and pills, 12 buttons and fields, 18 cards) and one spacing scale.
  - Dark themes: cards a clearer step above the page, under a hairline.
  - **Compact tables** on This device: 36 px rows, more lines on the screen.
  - Payment methods on one line, the F-key bar fits, menu labels on one line, full-strength sales bars, one strong
    button per area at the till (Charge), rises and falls as ▲ + / ▼ −.
- **Safety**
  - One real red, only for what blocks a sale: "Expired · blocked" and "Out of stock". Everything else keeps the
    theme's two colours.
  - A bigger total at the till; the total and the change grow while cash is typed, and short of the total it says
    what is still due.
  - A clear "Sale complete · Receipt R…" banner with Print and New sale at the top.
  - A clear keyboard focus ring in the theme's colour.
- **More**
  - Small 7-day trend lines in the dashboard's figure cards.
  - The theme menu previews a theme while the pointer is on it.
  - Pages show their shape while they load instead of a spinner.

## React (classic) app 1.11.0 · Flutter app (next build) · November 2026 (15 two-colour themes, the new menu, the account drop-down)

Nothing to do on the tills: they update by themselves.

- **15 two-colour themes in five sets** (both apps), from the owner's references and review. Every page of a theme
  keeps to its two colours: colour 1 is strong (the menu's pill, buttons, the open tab, headings), colour 2 is the soft
  tint of the page, cards and table headings. Warnings, table stripes, charts, payment chips, the till's actions and
  the logo are all shades of the same two colours, and always carry their words and icons ("Out of stock", "Expired",
  "Balance due"), so nothing relies on colour alone. Every theme is checked for readability (WCAG AA) on its pages,
  rows, headings, pills and menu.
  - **Blues:** Electric Blue, Sky Blue, Ocean Cyan
  - **Greens:** Forest Green, Emerald Mint, Mint Teal (the light theme new devices start on)
  - **Purples:** Royal Purple, Lavender, Midnight Indigo
  - **Warm & Lime:** Amber Gold, Charcoal Lime, Lime Charcoal
  - **Dark & Calm:** RxPOS Navy Teal (the dark theme, and Premium UI), Steel Blue, Sage

  A device or a pharmacy on an older theme moves to the closest new one by itself.
- **Only these 15 themes.** The accent presets (both apps) and the Flutter design systems are gone, so nothing can put
  other colours on a page; a device that used one keeps its theme, or moves to Mint Teal.
- **The menu, as Charcoal Lime:** a deep menu in the theme's own colour, its pages as light soft-glass buttons and the
  open page a solid bright pill.
- **Your account is top right**, beside the theme button: a drop-down with Change my password, quick PIN, two-step
  sign-in, Sync now and Log out. It used to be at the foot of the menu.
- **The logo follows the theme**, in the menu, on the sign-in page and on the browser tab.
- **Lighter table stripes** on every theme; the column headings keep their colour.
- **No sync button while all is well.** The sync pill shows only when the device is offline or something needs you
  (changes the cloud refused, sign in again). F5 and the account menu's Sync now still sync.
- **No pin on the Dashboard** (it is always at the top of the menu).
## React (classic) app 1.10.6 · Flutter app 2.1 (next build) · November 2026 (tablets, scanners, Device errors)

- **Tablets (Flutter):** on a tablet held upright (600–900 dp wide) the app now shows a slim menu down the side, in place
  of the phone's bottom bar; phones and computers look as before.
- **Barcode scanners on the Flutter till (computers):** a scan is caught even when the search box doesn't have the
  cursor (after a click on a button, say), and goes to the sale as if typed in the search box. Typing in other boxes is
  never taken over.
- **Device errors (owner console):** "devices" now counts the different devices that reported an error, not the number
  of reports (audit P2-10).

## React (classic) app 1.10.5 · Flutter app 2.1 (next build) · November 2026 (refund sheet, landing pages, F-keys, top 10 themes, new sign-in)

Nothing to do on the tills: they update by themselves.

- **A proper refund sheet** (both apps). Before a refund, one sheet shows each line and the batch its stock goes back
  to (a kit: each of its medicines), the money going back and how ("Give UGX 3,000 back from the cash drawer",
  "Send it back by Mobile Money: RxPOS does not send the money"), any unpaid balance cancelled or insurer share no
  longer billed, and a warning when the sale is in a closed day. A reason is required (Customer returned it, Wrong
  medicine or strength, Wrong price or quantity, Side effect or reaction, Sold twice by mistake, Other). It is kept
  on the sale, shown on its receipt in Sales History, and written in the audit log.
- **Each role lands on its own page.** After signing in, pharmacists, dispensers and cashiers (and any custom role
  that sells but doesn't see reports) open on the till; administrators and managers on the dashboard. A page
  opened from a link still opens that page.
- **The phone's bottom bar only offers pages the role may open.** A cashier used to see "Stock", which sent them
  back home. Now they get Home, Clients, Sell and Sales; the manager's bar is unchanged.
- **Function keys under the till** (computers). A thin bar shows what F2–F10 do there (Retail or Wholesale, Add
  stock, Sales, Inventory, Search, Charge, Proforma, all keys). Each key can be clicked and follows this device's own
  key map. × hides it on this device; the shortcuts sheet (?) shows it again.
- **Flutter till:** medicine tiles are a little taller, so a long price row no longer overflows.
- **The top 10 themes** (both apps). 36 themes are now 10, chosen for working speed, clear colour coding on every
  page, readability and smooth transitions, each with three colours at most (a neutral base, the menu colour and one
  brand colour). They are grouped in the theme menu: **Light** (RxPOS Daylight Clinical, Cobalt Blue, Royal Violet,
  Sunrise), **Dashboard looks** from the owner's references (Charcoal & Sky for the dashboard and Finance, Lime Studio
  for Calendar, Drug Quiz and the weekly summary, Aqua Navy for Reports and Sales History, Forest Green for Purchases,
  Expenses and Banks) and **Dark** (RxPOS OLED Black, Midnight Pro). A device or a pharmacy on a retired theme moves
  to the closest kept one by itself.
- **Security (audit P2-7):** a device keeps the cloud sign-in of the last person who signed in with their password.
  Someone who then unlocks it with a quick PIN, fingerprint or offline password keeps selling and syncing as before,
  but is asked for their own password before acting as themselves in the cloud (two-step sign-in, signing out other
  devices, calendar and daily-stock links, sending reports). The device then holds their own sign-in.
- **A new sign-in page** (both apps): one rounded frame, a pale brand panel in the theme's colour with soft shapes and
  a short headline, and a clean "Welcome back" form with a large Sign in button.

## React (classic) app 1.10.4 · Flutter app 2.1 (next build) · Cloud · November 2026 (audit, second pass)

Fixes from the second audit pass of 17 November (docs/AUDIT-2026-11-17-PASS2.md). Nothing to do on the tills.

- **Owner alerts:** a device error reported within 30 minutes of the last error email is now in the next email
  (before, it was never emailed); the first "RxPOS problem" email is tried again when it fails to send (before, the
  owner heard nothing for the whole outage).
- **Privacy of error reports:** the cloud removes emails, phone numbers and long numbers from error reports itself,
  whatever device sent them; the Flutter app no longer sends the screen's search or record id.
- **Restore:** the restore tool asks which cloud to write to (`RXPOS_API`) and never assumes the live one.

## React (classic) app 1.10.3 · Cloud · November 2026 (refunds on the day they happen)

Nothing to do on the tills. **Past figures in the cloud reports change** (read this before comparing with old emails).

- **Refunds count on the day they happen.** The evening summary email, the scheduled Excel reports and the daily
  stock sheet used to leave a refunded sale out of its own day. Now the sale stays on the day it was made and the
  refund takes its money, profit and medicines off the day it was refunded, the way Finance and Shifts already
  count it. A sale on Monday refunded on Wednesday: Monday's sales go **up** by that sale, Wednesday's go **down** by
  it, and a day with more refunds than sales can show a negative figure. Totals over a whole week or month are the
  same unless the sale and its refund fall in different periods.
- **What the reports show:** "Sales made", "Refunds made" and "Sales after refunds"; takings by payment and by
  branch after refunds; a new **Refunds** sheet (refund date, receipt, sale date, who refunded it); "Sales by medicine"
  net of refunds; a "refunded on" column in the Sales sheet.
- **Old refunds** recorded before the app kept the refund date stay on their sale's day.

## React (classic) app 1.10.2 · Flutter app 2.1 (next build) · Cloud · November 2026 (security and safety release)

Fixes from the 17 November 2026 audit. Tills update by themselves. **Hub users sign in once more** after the update
(the Hub now signs sign-ins with its own random secret).

- **Safer sales:** a serious allergy or interaction warning now needs "Sell anyway" and a reason, kept in the audit
  log; walk-in customers show "Allergies unknown"; the prescription check no longer confirms on a stray Enter.
- **Nothing lost or counted twice:** Receive stock, Charge (Flutter), refunds, sale edits and stock-count posts can't
  run twice or overwrite a newer copy; a failed save says so; a Mobile Money payment whose sale didn't save offers
  "Retry saving this sale"; a sync problem never stops the Flutter app syncing for good.
- **Stock and money:** stock can't be taken out with no sale behind it; a sale's takings can't be moved to another
  account by a seller; reopening a closed day needs an administrator.
- **Sign-in:** reset codes, sign-in locks and the owner lock hold even against many tries at once; signing someone
  out, disabling them or resetting their password also ends their live connection (calls, instant updates).
- **Privacy:** private chats reach only the two people in them; cashiers no longer receive bank and supplier balances;
  a deleted pharmacy's figures are removed everywhere.
- **Limits:** SMS counts every phone and message part; files being sent count towards a pharmacy's storage.
- **Reports:** times on the sales sheet in East Africa time; the daily stock sheet no longer fails on an undated record;
  out-of-stock medicines appear as low stock; one pharmacy's bad record no longer stops everyone's daily email.
- **Exports:** CSV files can no longer carry spreadsheet formulas.
- **Accessibility:** dialogs keep the keyboard inside them; the sale total is read out; larger cart inputs; warning
  colours readable in the Flutter app.

## Flutter app 2.1 (next build) · November 2026

The Flutter app now does everything the classic app does. Nothing changes in the classic app.

- **Kits in the Flutter app.** The Kits screen (Medicine inventory → Kits): build and edit kits, ready-made kits, kit
  sales by period, labels, switch off, delete. At the till: kit tiles in their own colour with a KIT badge, what they
  hold and how many can be made; the warning before adding and the tick before charging; swap a medicine for one sale;
  scanning a kit's label adds it. A kit sale is saved exactly as the classic till saves it, so either app can refund or
  correct it. Receipts list a kit's contents; the dashboard warns when kits run low; reorder levels count the medicines
  kits used.
- **Sign-ins:** Sign out everywhere else (account card), and an administrator can sign a staff member out on every
  device (Users).
- **Calendar link:** refills with initials only, and Replace link (the old one stops working), in the link's ⋮ menu.

## React (classic) app 1.10.1 · Flutter app 2.1 (next build) · November 2026

Every page in colour, the way Add Stock is. Nothing to do on the tills: they update by themselves.

- **Every list and table** (classic app): each row has its own colour, a stripe down its left edge and a light tint
  across it; each column heading has its own colour band; grid lines separate rows and columns. On phones, where a list
  turns into cards, the whole card takes the colour. Receipts, labels and printed pages stay plain. Every colour theme,
  dark ones included, stays readable (checked in all 36 themes).
- **The till:** each line of the sale has its own colour; kit lines keep their kit colour.
- **Flutter app:** Add Stock in colour (each line its own colour with a numbered badge, a colour band per column, grid
  lines, tinted supplier and invoice panels, highlighted total), and the same row colours on its lists: inventory,
  medicines, sales history, the till's sale lines, purchases, stock count, customers and suppliers, proformas,
  prescriptions, returns, shelves, finance, payroll and the audit log.

## React (classic) app 1.10.0 · Flutter app 2.1 (next build) · November 2026

A colourful Add Stock and **kits**: medicines sold together as one item. Nothing to do on the tills: they update by
themselves. Deploy the cloud first (its sale checks understand kits), then the apps.

- **Add Stock in colour.** Every line has its own colour (a stripe, a numbered badge and a light tint across the row)
  that stays with it when other lines are removed; every column heading has its own colour band that moves with the
  column; grid lines between rows and columns; tinted supplier and invoice panels and a highlighted total. Edit
  purchase and the phone cards look the same. Readable in all 36 themes, dark ones included.
- **Kits** (Medicine Inventory → Kits): build a kit from medicines in stock, e.g. an HIV Test Kit = test strip +
  lancets + alcohol swabs + water for injection, plus service lines such as a testing fee. A kit has no stock of its
  own: the till shows how many can be made, and each sale takes every medicine from its own batches (earliest expiry
  first). Its cost is what its medicines cost now; its price is their retail prices added up, unless you set a price.
  Earliest expiry, Rx and controlled flags come from its medicines.
- **Kits at the till** look different from other stock: their colour, icon, a KIT badge, what they hold, "Can make N"
  and their warning. A warning can be one the cashier must tick before charging (written to the audit log).
- **Swap at the till:** when a medicine in a kit runs short, swap it for a similar one for that sale only; the receipt
  and the audit log say so.
- **Ready-made kits:** HIV test, malaria RDT, pregnancy test, injection set, wound dressing and mama kit, matched to
  your own medicines by name.
- **Kit labels** with a barcode from the Kits page; scanning one at the till adds the kit.
- **Kits running low:** the dashboard and the menu say when a kit can be made 3 times or fewer, and which medicine
  holds it back.
- Receipts and invoices list a kit's contents. A refund puts each medicine back in the batches it came from. Kit
  sales and their profit are on the Kits page; reorder levels and consumption count the medicines kits use. Kits stay
  out of Inventory, Add Stock, stock counts, reorder and stock value.
- The till: the Enter of a barcode scanner no longer confirms a dialog the scan opens; "Only 3 in stock in stock"
  now reads "Only 3 in stock".
- **Flutter app:** kits are kept out of its lists, a kit sale is refunded correctly, and kit sales are corrected in the
  React app. Building and selling kits and the colourful Add Stock come to the Flutter app later (PARITY.md).

## React (classic) app 1.9.3 · Flutter app 2.1 (next build) · November 2026

Security release from the November 2026 audit (docs/AUDIT-2026-11-16.md). Nothing to do on the tills: they update by
themselves. What staff and owners will notice:

- **Each role receives only what its screens use.** A cashier's device no longer downloads expenses, bank transactions,
  loans, deliveries or the audit log. A shared till keeps what its manager needs offline, and devices that existed
  before keep the old view for 30 days.
- **Safer sales:** moving a sale to another day or cashier needs *Edit sales*; stock taken or returned must match its
  sale; a proforma must be the real, matching quotation; prices cut at the till count towards the role's discount
  limit. Anything unusual is shown to the owner under sale checks, never refused at the counter.
- **No silent losses:** a change older than the cloud's copy (a device clock that is behind) is listed on This
  device, the cloud's copy is put on the device, and the classic app warns when the clock is wrong.
- **Sign-ins:** a new or reset password signs the person out on their other devices; new **Sign out everywhere else**
  (account card) and **Sign out on every device** (Users & roles). The web version's sign-out ends that sign-in.
- **Two-step sign-in:** **recovery codes** for a lost phone (both apps), and only an administrator, or your RxPOS
  provider, can switch off an administrator's two-step sign-in.
- **Files in chat** can no longer be replaced by someone else, and are checked when they arrive.
- **Calendar:** the link is for staff who handle prescriptions or reminders, can be replaced by an administrator, and
  can show refills with initials only.
- **Hub:** optional HTTPS; plain http only on the pharmacy's own network. The apps won't send a password over plain
  http to the internet.
- Updated PDF reader (invoice scanning), page navigation library and the Windows app's Electron.

## React (classic) app 1.9.2 · Flutter app 2.1 (next build) · November 2026

Browser or app, a clearer sign-in, your account on This device, quick reports and status pills.

- **Web sign-in: Browser or app?** Both web versions explain when to stay in the browser (nothing to install, online
  only, nothing kept on the computer) and when to install the app (keeps selling offline, scanners and printers, PIN or
  fingerprint sign-in, updates itself), with **Download for Windows** and **Download for Android** buttons that always
  fetch the newest released apps. The visitor's own device comes first; iPhone and Mac are told there is no app yet.
- **Sign-in:** an icon inside the email and password boxes and a larger Sign in button.
- **This device: your account.** Your name, email and role at the top, with Change password, Quick PIN, Fingerprint /
  Windows Hello (where the device has it) and Two-step sign-in, and a red **Log out** row. Each still asks for your
  current password where it changes how you sign in.
- **Reports: quick report cards.** Today's sales, Expiring stock, Purchases this month and Expenses this month, one tap
  each (the dates and the report are set for you; the date boxes still change them).
- **Status pills:** purchase orders show Draft / Sent / Received as a pill with a mark and the word, not colour alone.
- **Phone till at large text (Flutter):** the payment options fold behind one row so the sale's lines keep their room;
  the total and Charge always stay in view.

## React (classic) app 1.9.1 · Flutter app 2.1 (next build) · November 2026

Safer ordering, complete inventory figures, clearer screens and quicker, secure sign-in.

- **Purchase orders (both apps):** a review before any order is saved, one group per supplier actually chosen
  (cheapest, last or picked by hand), with estimated totals, lines without a known price flagged and a note to
  confirm prices. Order quantities can be typed (whole numbers of 1 or more) and rounded up to whole packs.
  **Print and WhatsApp no longer mark an order Sent**: a separate **Mark as sent** asks first and is audited.
- **Inventory (Windows / Android):** every match is counted, totalled and exported (the list used to stop at 300);
  rows load 300 at a time with "Showing X of Y" and Show more. Expiring / Expired look at every batch, so a medicine
  with an expired batch and one expiring soon is in both. The batch list marks the batch that sells next (never an
  expired one) and says EXPIRED in words.
- **Reports and dashboard:** a scope line on every report (branch, dates, what it counts) that also goes on the PDF;
  the dashboard says the branch, period and what sales and gross profit count. Expenses have no branch: the
  expense card and the Expenses / Income reports now say so plainly (the figures themselves are unchanged).
- **Till:** a finished sale says whether it is only saved on this device or saved and synced (other devices see it
  once it syncs). Cart lines say Rx only, CD · register or expired stock (with the recorded reason) in words.
- **Add Stock (web):** the help, markup field and empty price box say what really happens: the unit cost is the line
  total ÷ quantity, and the retail price stays as it is unless you type one or tap "Use".
- **Sign-in:** optional **fingerprint / face unlock on Android and Windows Hello on Windows** through the system's own
  check (RxPOS never sees biometric data; a random unlock key lives in the system's secure storage). One person per
  device; set up only after a password sign-in and the password again. Setting or removing a PIN, turning unlock on
  or off and changing your password now ask for your current password, and are audited. PINs and unlock of disabled
  or removed staff are deleted at the next sign-in on the device. Details: docs/SIGN-IN-AND-UNLOCK.md.

## React (classic) app 1.9.0 · Flutter app 2.1 (next build) · November 2026

A clean, compact look across the whole app, from the owner's dashboard and settings references.

- **Dashboard:** period chips (Today, 1M, 6M, 12M, YTD) with each figure's ↑ / ↓ against the period before; one sales
  chart (Daily or Monthly) with a tooltip and Export (figures as CSV, or a picture); **Stock health**, a gauge with
  what drives it (expiring, expired, out of stock, low) and the biggest problem in one sentence; the top medicines of
  the period and the latest sales with Paid / Owing pills. Everything else is a widget you can switch back on:
  **Edit widgets** shows, hides and orders the cards on each device.
- **Settings and This device:** settings in labelled groups, each with an icon and a line on what it is for; a search
  that takes you to any setting; quick switches that save at once; rarely changed reordering options under
  Advanced; and a red **Danger zone** whose actions show a warning screen and then ask once more.
- **Sidebar:** no Recent list; every group folds (Pinned too) and shows how many pages it holds; a + beside Sales,
  People, Medicine Inventory and Finance for the most common "new …".
- **Fewer tabs:** Reports' nine tabs are three groups (Sales, Money, Stock); Inventory and Expiry filter with chips
  beside the search; held sales, drafts and supplier prices open from a button with "‹ back".
- **Compact everywhere:** one type and spacing scale, smaller controls and tables, quieter top bar, small "Tip" chips
  instead of banners, smaller empty states; one action per table row with the rest on hover; on phones every list
  is one card per row and toolbars fit one line.
- **Motion:** cards rise in one after another, numbers count up, chart lines draw in, the gauge fills, tooltips pop,
  menu groups slide open. Off when the device asks for reduced motion.
- **Five new themes** from the references: Royal Violet, Cobalt Blue, Soft Grey, Sage Garden and Ember Forge.

## React (classic) app 1.8.8 · Flutter app 2.1 (next build) · November 2026

- **Correcting a delivery works like Add stock:** in Purchase history, Edit purchase no longer lets you type the
  unit cost. Type the line total from the invoice and the unit cost is worked out as line total ÷ quantity. Change
  the quantity afterwards and the typed total stays, with the unit cost following it. A line with no typed total
  stays at cost × quantity.

## React (classic) app 1.8.7 · November 2026

- **No pause for the daily backup copy:** the Windows and Android apps keep a copy of the pharmacy each day to undo
  mistakes. It is now made in the background, straight from what is saved on the device, so the till never stops
  for it, however big the pharmacy. The newest seven copies are kept, as before. The web version keeps nothing on
  the computer, so nothing changes there.

## React (classic) app 1.8.6 · Flutter app 2.1 (next build) · November 2026

- **Shop window (idle screen) with AI:** once a day the AI picks the medicines worth showing from those the screen
  may already show customers (never prescription-only or controlled), writes a short headline and a plain line for
  each, and adds a few seasonal health tips, marked as written with AI. No cure claims, prices or doses. Each card
  gets an illustration of its health topic: never a product, packaging or brand. The pictures are kept on the
  device, so each topic is fetched once.
- **3D carousel:** on wide screens the cards before and after lean back on either side of the one in front.
- Offline, without the cloud or with AI switched off, the screen shows its own picks, the WHO tips and the drawn
  pictures, as before.

## React (classic) app 1.8.5 · Flutter app 2.1 (next build) · November 2026

- **Dashboard:** today's figures (sales, gross profit, expenses and transactions, each against yesterday) are back at
  the top, with the new bento row (period sales, daily bars, latest receipts, the next step) just below them.

## React (classic) app 1.8.4 · Flutter app 2.1 (next build) · November 2026

A faster app, new navigation and a dashboard from the owner's design references, and Notion-like pages. Data,
figures, permissions, offline work and backups are unchanged; a theme already chosen on a device is kept.

- **Faster:** sync runs in the background and waits for a quiet moment, so typing, tapping and moving between
  pages stay quick while it works. The till, Inventory and Add Stock open several times faster, and large lists
  draw in steps. The Flutter app re-reads only the records that changed.
- **Navigation:** on phones the bottom bar floats as a pill and More opens every page as a sheet, each with a line
  on what it is for and the pharmacy's next step on top (expiring stock, low stock, the cash-up). On wide screens
  This device → Navigation offers the sidebar (with that next-step card) or a top bar of pills with dropdowns.
- **Gold Night:** a new dark theme in black, ivory and gold.
- **Dashboard:** a new top row with Today / 7 days / 30 days, the sales against the period before, daily bars (tap
  a day for its sales), the latest receipts marked Paid, Owing or Refunded, and the next step.
- **Notes & SOPs** (under People): pages for procedures, checklists, handovers and meeting notes, on every device.
  Type "/" for headings, to-dos, lists, toggles, callouts and more; drag blocks to reorder; put pages inside pages;
  star and search them; start from templates (opening checklist, cold chain SOP, shift handover, dispensing SOP,
  staff meeting). A device on an older version sees notes once it updates.
- **Views:** Medicines, Customers, Suppliers and Sales History (web) and the Medicine List (Flutter) can be shown as
  a table, a board (by stock status, customer type or paid / owing) or a gallery of cards, kept on each device.
  Rows and cards have a ⋯ menu with their actions.
- **"/" commands:** in Ctrl+K "/" lists only commands (now with a new note page); in the till's search box "/"
  runs the till's commands, such as /pay, /hold, /disc 10 and /void 2.

## React (classic) app 1.8.3 · Flutter app 2.1 (next build) · November 2026

AI help, a live clinical safety check and a new look for both apps. Data, figures, permissions, offline work, sync
and backups are unchanged; AI needs the internet and the cloud (a self-hosted hub says it isn't set up), and the owner
can switch it off per pharmacy as before.

- **The till on a phone:** the open sale sits below the top bar, Charge is always in reach (pinned at the top and
  again at the bottom), the held sales are never cut off, and slimmer lines show more medicines.
- **Ctrl+K, now with AI:** the same instant search, offline. Online, it can also do it at the till ("add 2 strips
  of paracetamol"), answer stock questions (what expires soon, dead stock, a reorder draft) from the pharmacy's own
  figures, or diagnose a device problem.
- **Scan Invoice with AI** (Add Stock) and **Scan Rx** (the till): a photo, image or PDF is read, matched to your
  medicines and shown for checking first. A prescription fills the controlled-drugs register's patient and
  prescriber. The existing Scan invoice (several pages, drafts) is unchanged.
- **Clinical safety check** on every sale: the customer's recorded allergies, the same medicine twice and
  well-known serious interactions. A small "Safety" badge when clear, a pill to open when something needs a look.
  It never blocks a sale.
- **Expiry at a glance:** green (over 6 months), amber (3–6 months, days shown inside the warning period), red
  (expired: not sold). Rx and CD · NDA pills. Tablet / Strip / Box beside each line on the till.
- **AI System Doctor** (This device; Device errors in the owner console): explains sync, storage and error problems
  in plain English, with repairs that ask first and never lose unsent changes.
- **New themes:** RxPOS OLED Black (true black, saves battery on OLED phones) and RxPOS Daylight Clinical, the
  starting themes for new devices. A theme already chosen on a device is kept. Bento cards, even-width figures,
  48 px touch targets on touch screens.

## React (classic) app 1.8.2 · Flutter app 2.1 (next build) · November 2026

A mobile update for both apps with an iOS-like feel. Data, figures, permissions, settings, actions, offline work,
sync and backups are unchanged, and every theme keeps its colours and fonts.

- **Navigation on every page:** a Back button (to the page you came from, or Home) and the bottom tab bar
  (Home · Stock · Sell · Sales · More) on phones and tablets. On Android the phone's own Back button steps back
  through the pages and leaves the app only from Home (Flutter).
- **Gestures:** swipe from the left edge of the screen to go back; the page follows your finger. It never starts
  in text boxes, dialogs or sideways-scrolling tables.
- **Gliding motion:** pages slide in like iOS, Back slides the other way, the bottom tabs cross-fade and dialogs
  rise from the bottom. All motion is off when the phone asks for reduced motion.
- **iOS-like look:** frosted top and bottom bars, rounded cards, large page titles on phones, iOS-style segmented
  tabs and switches, 44 px touch targets.
- **Add Stock (both apps):** the unit cost is worked out from the line total (line total ÷ quantity, per pack when
  received by the pack) and can't be typed; you type the line total. The retail price is never set or changed by
  the app: a medicine already in the list keeps its price until you type a new one, and a new medicine needs a
  typed price before it can be received. Cost + markup is only offered ("Use UGX …"), applied when tapped.
- **Fits every screen:** every page was checked at 360 and 390 / 400 px wide (and with larger text); forms open as
  full-height sheets on phones with Save always visible, and the field you type in stays above the keyboard.

## React (classic) app 1.8.1 · Flutter app 2.1 (next build) · November 2026

A screen-layout update for both apps: compact, readable and responsive on phones and desktops. Data, figures,
permissions, settings, actions, offline work, sync and backups are unchanged. No cloud deploy is needed for it.

- **Dashboard:** a slim greeting with **New sale** beside it (on phones too); the pharmacy's full name instead of
  being cut off; today's figures two to a row on phones while the amounts still fit; stock alerts (low stock, soon
  expiring, expired, open drafts) as one easy-to-scan list on phones, the urgent ones first.
- **Phones:** the classic app's top bar no longer runs off the screen; on the till, *Charge* is always fully visible
  and the Sell button no longer covers the docked sale; inventory and expiry tables become one labelled card per
  medicine; long medicine names wrap instead of being cut.
- **Large text and narrow screens:** pages fit at 150 % zoom on a phone (classic) and with large system text
  (Flutter); headings with their search and buttons scroll away so lists keep the screen; export buttons wrap.
- **Desktop:** the same efficient layout; charts share the width evenly; tables keep figures on one line.
- **Accessibility:** a visible focus ring for keyboard users, larger touch targets, named switches.
- New checks: `tests/ui-fit.mjs` (phones, tablet, laptop, desktop, 150 % zoom, long names) and a Flutter widget
  test at phone size with 1.6× text.

## React (classic) app 1.8.0 · Flutter app 2.1.0 · cloud and Hub · November 2026

Everything in this release came from the review (`docs/REVIEW.md`) and the step-by-step plan (`docs/WORKPLAN.md`),
each step approved by the owner. The log in the workplan lists every commit and the tests run for it.

### Before you roll out

- **Deploy the cloud first** (the *Deploy cloud* workflow), then publish the apps. The apps work with the old cloud,
  but sign-in slowdown, field-by-field merging, day closing, insurance and the sale checks need the new one.
- **Hub (self-hosted) pharmacies need the new Windows installer.** The Hub now runs the cloud's own code on Node's
  SQLite (Node 22.13 or newer). On first start it moves `hub.json` into `hub.db` once and keeps the old file as a
  backup. Every device signs in to the Hub again once.
- Nothing needs to be done to existing data. Old documents keep their numbers; new ones use the till numbering below.

### Safety and correctness

- **The cloud checks every change against the person's role** (who may sell, refund, edit a past sale, change prices,
  receive stock, write off…). Screens that offered actions a role didn't have were fixed in both apps.
- **Sale checks:** the cloud re-checks every sale (totals, discounts without permission, prices below the medicine's,
  over a credit limit, over a role's discount limit, an insurance split that doesn't add up) and lists findings under
  *Sales to check* on the dashboard. Sales are never refused.
- **Passwords:** constant-time checks and stronger hashing, upgraded at the next sign-in; repeated wrong passwords slow
  down an account (it is never locked).
- **Document numbers per till and branch** for receipts, proformas, deliveries, purchase orders, transfers, stock
  counts and returns: no two devices can make the same number, even offline.
- **Credit limits** ask for a reason (recorded and flagged) instead of selling silently over the limit.
- **Close the day** per branch: a closed day's sales, expenses and stock can't be changed; anything recorded for it
  later is kept and shown to the owner; reopening needs an administrator and a reason.
- **Field-by-field merge:** two devices changing different details of the same medicine, client, supplier or batch
  no longer overwrite each other.
- **Faster large pharmacies:** stock totals are kept up to date instead of recounted (the till charges about 30%
  faster on a large pharmacy); the cloud no longer counts every record on every sync.

### New in both apps

- **Insurance:** insurers and schemes (co-pay %, fixed co-pay, cover limit). At the till the client pays the co-pay
  and the insurer owes the rest; the insurer's share is not the client's debt and not cash in the drawer. An
  *Insurers* page shows what each owes and records its payments.
- **GS1 pack barcodes:** scanning the 2D code on a box fills the medicine, batch and expiry at Add Stock; at the till
  it sells from that pack's batch and refuses an expired pack.
- **Discount limit per role** and **blind cash-up** (the drawer is counted before the expected cash is shown).
- **Add Stock:** an invoice no longer changes a medicine's retail price (cost + markup is offered with *Use*); the
  expiry is read whatever its format (06/2028, JUN 2028, 30/06/2028…); any line, a new medicine too, can be received
  by a pack size typed on the line and is sold by the tablet or capsule.
- **Keyboard, mouse and navigation:** shortcuts on every page (F2–F7, G then a letter, Ctrl+K with commands, ? for
  help, Alt+←/→ back and forward), changeable per device; lists move with the arrow keys, open with Enter or a
  double-click, have a right-click menu and tick boxes with Shift+click ranges and actions for all ticked rows;
  pinned and recent pages in the menu; where you are shown in the top bar.
- **Accessibility:** both apps checked automatically (axe in the browser, Flutter's own guidelines) in light and dark;
  everything found was fixed, including Add Stock being unreadable in the dark theme.

### New in the React (classic) app, from the Flutter app

- Scheduled report emails (Excel, daily / weekly / monthly) under Settings → Alerts.
- A Shelves page, and Inventory and Stock Count grouped by class, therapeutic area, form or shelf.
- Payroll & HR: staff, attendance and leave, salary advances, monthly payroll with Uganda PAYE and NSSF, paid as
  Salaries expenses.
- The till's panels sized by dragging (Classic and Standard layouts), remembered per device.

### Not in this release (waiting for the owner)

- URA EFRIS e-invoicing (needs URA sandbox credentials).
- Insurance pre-authorisation, claim batches and member checks; scheduled draft purchase orders, expiry markdowns and
  branch rebalancing; loyalty points, promotions and a customer display; split tender, translations and a single till
  layout; clinical interaction checks (needs a licensed interaction database).

### Tests

Full JS suite against the Cloudflare cloud, the same suites against the Hub, the Flutter suite (unit, widget and the
parity checks against the React rules), and lint. Six checks fail in this test environment only, as before every
release: five need outside services (Workers AI, the weather service) and one needs the Windows Electron binary;
they run in CI.
