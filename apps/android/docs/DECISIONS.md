# Decisions

Ordinary choices made without asking, newest first.

## Stage 1
- **Rounding follows today's `src/money.ts`:** halves go away from zero (-2.5 becomes -3), so a refund rounds like its sale.
  Split payments use JavaScript's own rounding there (-2.5 becomes -2), and so here.

## Stage 0 (30 Dec 2026)
- **The exception also covers AGENTS.md**, which repeats "one app: the React app".
- **Material from `material_ui`.** Flutter 3.50 deprecates its built-in Material library; the official package replaces it.
- **Every package version is exact.** Licences are MIT, BSD or Apache.
- **Flutter's own Android versions:** Gradle 9.5.0, Android Gradle plugin 9.3.1, Kotlin 2.4.20.
- **The live cloud is refused completely in the Stage 0 build**, in one place (`cloud_guard.dart`). Local network addresses work.
- **Made-up data** opens only on a phone with no real pharmacy, never syncs, and is wiped at sign-out. Its brand names
  are invented; the substances are ordinary ones. Its dates move so that it always ends yesterday.
- **No self-update**, and no permission to install apps.
- **Signing in and out switches at once** (no page animation), so an old screen never meets the new one.
- **Not copied:** the web and Windows parts of the archived app, and its test of the website's addresses.
- **The widget tests' screen is 18 higher** than the size a test names, the height of the TEST strip, so the app itself is
  tested at the size named. The made-up sale is tested at the real 360 x 740.
- **The repository is public:** build files and logs on GitHub can be seen by others. Your test pharmacies' addresses
  are hidden in logs, but they will be readable inside a build made with them.
- **The android-test environment is only named once it exists**; naming it earlier would create it.
- **Notifications package kept at 22.3.3** (30 Dec 2026). Version 23 and later need compileSdk 37; the prompt sets 36. Take 23 when compileSdk moves up.
- **The data on the phone** is encrypted by SQLite3 Multiple Ciphers (MIT licence; ChaCha20) with a random key kept by the
  Android Keystore. The key store's "erase on error" is on by default and is switched off here: it would lose the data.
- **When the data can't be opened**, a page says why. It offers Try again, a daily copy (only for a damaged or missing file)
  and, after a clear warning, setting the phone up again. Files that can't be read are renamed, never deleted.
- **Daily copies** are made a minute after opening and then as the day changes, on a connection of their own, and are
  checked before the oldest of the seven is removed.
- **Background work never creates or upgrades the database.** It only joins one the app has already opened at this version.
- **A write waits up to 30 seconds** for another writer (it was 5: under heavy load one gave up). It waits off the screen's thread.
- **One missed request is not "Offline"** (as today's app): it is tried again after 2 seconds, and the banner comes with the second miss.
- **A phone whose clock runs ahead** would see every 15-minute pass as ended and renew before each request. It renews at most every 12
  minutes on its own, and otherwise when the cloud refuses a pass.
- **A refused sign-in stops sync and the live line** until the person signs in. Today's app keeps asking every 5 seconds.
- **"Under 3 GB of memory"** is measured as under 2.5, because Android reports less than what is sold: a 3 GB phone says about 2.8.
- **After a cloud restore** untouched built-in defaults are not sent again, and each delivery goes with its stock lines as one action.
- **The list guard** (`lib/core/network/cloud_guard.dart`, `test_list.dart`) stands last in the cloud client, so it judges exactly what would
  leave, pass included. The live line, pictures, voice notes and files opened in another app ask it too. It checks: the address is on
  the list, the cloud ID is the one kept with it, the records on the phone are that pharmacy's, and the pass is for it.
- **What is always allowed on the live cloud:** `/api/health`, `/api/google-client`, and ending a sign-in the app has just turned down.
- **Requests are counted by the phone's own day** and saved every 5 seconds. Above 6,000 the phone pulls once a minute and tries a broken
  live line every 5 minutes; sending is never slowed.
- **One simulated day** (`test/sync/one_day_test.dart`: 13 hours open, 195 sales, 2 hours hidden): 2,013 requests with the live connection.
  Without it 6,778, with the slow-down starting at 6,000.
- **Sending with the app closed** (`workmanager` 0.10.11, MIT, 23 Dec 2026): Android calls every 15 minutes at most, with a connection. With
  nothing waiting it makes no request. An open app is asked to send by itself, so two never work on the data at once. It never makes or
  upgrades the data, never finishes a first download and never tries an ended sign-in.
- **Fingerprint** (`androidx.biometric` 1.1.0, Apache-2.0; `local_auth` removed): the unlock key is sealed by a Keystore key that works once per
  passed check and stops for good when a fingerprint or face is added. Strong biometrics only, so many cheap phones' face unlock is not offered.
- **Offline sign-in** counts 30 days from the last sign-in with the internet, as root docs/SIGN-IN-AND-UNLOCK.md says. Today's code starts the
  30 days again at each offline sign-in; the document is stricter, so the document wins here.
- **Changing your password** asks for the current one first, as the same document says; today's page doesn't.
- **The look** lives in one file (`lib/core/theme/look.dart`). A theme chosen on This Device changes the colours and keeps the look's corners,
  spacing, font and layout. The font of direction 1 (Barlow Semi Condensed, SIL Open Font License) is in the app, so it works offline.
- **Till rows** show a letter for a medicine without a photo only where there is room; today's app shows it always. Kits keep their own cards.
- **The menu** follows src/hubs.ts and src/sidemenu.ts; the shared cases read today's page list straight from src/App.tsx, so a page added there
  fails the test here until it is dealt with. This app's own Sync page is a tab of This Device.
- **On a phone** the themes are in Control Centre, not in the top bar, so the page's name has room.
- **Holding a finger on a page** for its options is hidden from screen readers (it made the whole page one unnamed button); each option has
  its own button elsewhere.
- **Reorder levels** are offered once a week and changed only after someone approves them, as today. The archived app changed them by itself.
- **What's new** lists this test app's own changes by build ("Test 6"), not today's release notes.
- **Older sales on the dashboard and reports** are asked for in pages, kept in memory for ten minutes and never saved on the phone. Offline
  the page says which dates are missing.
- **Daily sales on a phone:** the number of sales is written on the line only where there is room; tapping a day shows it.
- **The till has one layout**, as today since 1.42.0; the archived app's Classic and Advanced layouts are gone. The command bar opens from the
  till's menu; Ctrl+K is always the app's search.
- **A phone held sideways** hides the till's heading and tour, and the whole sale scrolls.
- **The till's tour** opens only when asked for (from the tip, or the till's menu), as today since 1.56.0.
- **"Tick every line"** shows on a phone only from two lines up. The chosen card is outlined only after an arrow key is used.
- **A practice sale** needs no shift and saves nothing.
- **Part returns came with Stage 2**, not Stage 3: the rules were ready and today's refund sheet is one sheet for both.
- **A phone shows From and To** only after "Custom" is picked under Dates, on every page with dates, so the list keeps the height.
- **A sale opened from a list** can still be sent by WhatsApp or SMS ("Send"), which today's app offers only at the till.
- **Dates on screens, receipts and PDFs** follow the date format chosen on this device; spreadsheets keep 2026-12-30. Other pages follow in their own slices.
- **A medicine with a name already used** is asked about, not refused, as today.
- **A medicine form saves only its own fields**, so two people editing different things about one medicine both keep their change.
- **Ticking many medicines on a phone** is on the Details view; the Stock view on a phone has no ticks.
- **Dates are typed** in the format chosen on this device, in every form.
- **Add Stock's lines** are a table only when every column fits (a tablet held sideways); otherwise each line is a card, so nothing scrolls sideways. On a phone the line just added is open, because its batch and expiry are always needed; the others fold.
- **After receiving on a phone** the page goes back to the top, where "Received …" is written, and the keyboard stays away.
- **Medicines are read again when a delivery goes in**, so a change made meanwhile on another device is kept.
- **A column of the lines** is moved from its heading's menu (Move left, Move right).
- **A scanner with no box chosen** is heard on the till, Add Stock and a stock count, also on a phone or tablet (today's app needs the cursor in the search box there). A box being typed in keeps its keys.
- **An expired pack scanned with the camera** says so under the camera; today's app says "no medicine has the barcode" there.
- **A stock count reads 2D pack codes** too, by the product number, as the till and Add Stock do.
- **Loyalty & Vouchers** issues vouchers from a dialog, and lists each voucher as a card line, so it fits a phone.
- **Cancelling a voucher** first looks whether a till has used it meanwhile; a used one stays used.
- **The short-expiry offer's settings** are under Settings → Receipts & stock until the settings pages are finished in Stage 7.
- **The credit limit is asked about before the phone is asked to pay**, so a refused credit sale never follows a payment.
- **A payment taken but not saved** offers to save the sale again; closed without saving, it shows at the till within minutes, from the cloud.
- **A sale slip** can also be read with the camera at the till, because a phone has no scanner.
- **The made-up pharmacy** may use the cashier desk and home deliveries: switch them on in Settings.
- **A closed shift's report** opens after closing, but not when closing as part of signing out: the person is leaving, and it stays under Shifts.
- **Shifts are cards, not a table**, so the report and edit buttons fit a 360 dp phone; the figures are today's.
- **"More than the drawer should hold"** isn't said to someone on a blind count, because it would tell them the expected cash.
- **Network printers are reached from Dart**, Bluetooth and USB from Kotlin: a network printer needs nothing from Android, and this way tests print to a pretend one.
- **A printer that stops half-way** isn't followed by the print dialog, as today's app does, because the customer could get two receipts. The cashier is told and chooses. One that can't be reached at all opens the dialog, as today.
- **Every print has an end** (at most 30 seconds) and prints one at a time; the sale is saved before any of it.
- **Bluetooth Low Energy printers** are looked for from Android 12 on. Before that Android wants the location permission for it, so the printer is paired in Android's settings first.
- **Sunmi terminals** print through the paired device they show for their own printer (InnerPrinter), so no Sunmi library is needed. This isn't confirmed on a real terminal yet.
- **Nexgo terminals** have no printer library for public download on Nexgo's own site; it comes from Nexgo or a reseller. Until then they use a Bluetooth, USB or network printer, or the print dialog.
- **EFRIS**: the phone never talks to URA and never writes a fiscal record; it only asks the cloud, once a minute at most and only when a sale or refund waits.
- **The customer's second screen** is drawn by plain Android views, not a second copy of the app, so a small till with little memory keeps its speed. It replaces the archived app's page that showed the sale inside this app. The menu entry is there only while a second screen is connected.
- **Default VAT category** is saved at once for every device. In today's app it sits on the card whose Save keeps things on one device only.
- **The controlled-drugs register's details** are kept while a sale is open, so a cancelled payment doesn't mean typing them again. Another client, a cleared sale or a held one starts empty.
- **A call covers the whole app, menus and dialogs included.** Answered on a locked phone, it can't be made small, so nobody reaches the pharmacy past the lock.
- **Call permissions are asked beforehand**, once, on top of Chat: a locked phone can't ask. "Not now" is remembered; This Device has the same button.
- **During a call that partly came through the cloud, the cloud is asked every 0.6 s until it connects** (at most 25 s after answering). It adds requests only to those calls.
- **A notification never shows a message's words**, only who wrote; today's app shows them. Messages name patients, and a phone on the counter shows notifications while locked. Calendar titles are left out for the same reason. Inside the app the pop-up still shows the words.
- **Signing out stops calls and messages on that phone**: the cloud is told to forget it, and offline the phone itself stays silent.
- **Firebase is a part of its own** (`android/push`) that a build has only with the owner's file. Google's build plugin and the Flutter Firebase packages were left out: the app needs four values and one small service.
- Stock counts: a posted count can no longer be corrected in place (the archived app's own idea; today's posted counts are read-only). A mistake is put right with Count / adjust or another count.
- Every list has one Download button (PDF, CSV, Excel) instead of three.
- A delivery can't be deleted, as today; the archived app could. A mistake is corrected with Edit purchase or a return.
- Reorder has today's one way to work out a quantity; the archived app's six other methods were left out.
- A date that can't be read stops the save and says so, instead of being saved as empty.
- Receiving a transfer refuses more than was sent, or less than 0; today's app takes the number as typed and puts in no more than was sent.
- **Writing off expired stock** takes what the batch holds at that moment, not what the page showed, so two people doing the monthly check can't take a batch below zero.
- **Import**: a row with expired stock brings in the medicine and leaves the stock out, after asking, as today.
- **A client's statement:** today's app has no separate statement page; what a client bought, paid and owes shows in Customers, Debtors and Sales History, so the new app has the same.
- **An insurer always keeps one scheme.** Today's app refuses to save an insurer without one; here the last scheme can't be deleted and the insurer can be archived instead.
- **Report formulas** that sit inside today's pages (Reports, Weekly) are read from the page's own text when the shared cases are made, so a change there shows up as a failing case.
- **Cash flow for older dates** also fetches older payments and supplier returns from the cloud; today's app leaves them out.
- **The weekly WhatsApp message** has the stock value at cost only for someone who may see costs.
- **The made-up pharmacy** pays its deliveries from a made-up bank account with an opening balance, so its balance sheet and cash book make sense.
- **Appearance** offers today's themes plus this app's own look, called Standard, which a new phone starts on. Today's Style choice (RxPos Pro or Clinic) is left out: the look (docs/LOOK.md) takes its place.
- **Retired choices removed**, as in today's app: fonts to download, surface styles (Aurora, Glass and others), design systems and the Premium UI switch. A phone that used one opens on the nearest look there is now.
- **A look by the clock** never changes the look the person chose; it is worked out again each minute and ends when it is switched off. Today's app writes it over the chosen look.
- **Keep my look** with Standard is saved for today's app as Light or Dark, because it doesn't know this app's own look.
- **Desktop view, double-tap zoom, the top-bar menu and names under folded icons** are not on the Appearance page: the first two belong to the browser, the others to wide computer screens.
- **Extras (Control Centre, App Library) are off on a new device**, as in today's app; This device switches them on. Appearance is in the account menu, so phones reach it without them.
- **Your data as spreadsheets** keeps every column any row has. Today's download takes the columns of the first row only, so a field added later is missing from it.
- **Round typed prices and the brand colour** are saved for the whole pharmacy at once, never on one device only.
- **Slow connection, Automatic:** Android doesn't name 2G the way a browser does, so a mobile line Android rates at 250 kbps or less counts as slow, and so does data saving.
- **PDFs on a till roll** use `rollPage`: the TEST mark is drawn when the roll's length is known. A roll page made any other way is refused, so none can go out without the mark.
- **Calendar kinds:** a refill is an outlined bar, an event and an expiry are filled, so they can be told apart in a look with one colour and by colour-blind staff.
- **The calendar link and the weather on made-up data:** nothing is asked or sent; the page says so.
- **The number on a badge** grows with large text only to 120%, so it never covers the button beside it.
- **Search:** clients are found only by people who may open Customers. Today's app also lists them for others, but the page then refuses to open.
- **Table layouts belong to the person, not the phone:** on a shared phone each person sees their own. Today's app keeps one per device, so the last person's layout could be copied to the next one's record.
- **Column widths are shares of the table:** a table always fits the screen, so a width set on a PC looks a little different here.
- **A layout change is always counted as newer than the layout it changes,** even when the phone's clock is behind.
- **Home screen on a phone:** only the small widgets go two to a row; a chart or a list is always the full width, so it has no size button there.
- **Not part of this app:** entries about Windows, the website, the Owner Console or the build alone are listed at the end of FEATURES.md with their reason and are not counted. They could never be proved here.
- **The page Scan Prescription sends the whole photo, with its warning,** exactly as today's app does. Only the till's own scanner cuts the picture down first, also as today.
- **Resetting a password with Google opens the web page,** as today's Android app does.
- **Colours by meaning, as today:** buttons, pages, figures and payments are coloured by what they mean, and the dashboard's four cards are solid colours with "More info". These are today's standard, so they are the standard here too, whichever look you choose; the look's own quiet figures are under Appearance, Dashboard tiles, Calm. A button's colour is read from its words by the same rules as today's, checked on every button's words in today's code.
- **"Leave without saving?" also asks after a choice or a switch was changed** on the ordinary forms, not only after typing.
- **Deleting a formulation or an expense category** offers Undo for 6 seconds and only then deletes. If the app is closed in those seconds, nothing is deleted, as today.
- **Tables from a width of 760:** Proformas, Staff, Expiry, Transfers, Shifts, Reorder and the cash book are tables with movable columns on a tablet, and stay lists on a phone or at a large text size.
- **A PDF's own text** is read on Android 15 or newer. An older phone sends the picture of the page, as before. Prescriptions are never sent as text.
- **A page that breaks** shows its message in the page's place, so the menu and the till stay usable.
- **What a client or supplier owes** stands under the name on a phone, so the name keeps its room. Suppliers have a list and a gallery, and no board: there is nothing to group them by, as today.
- **A clock that runs ahead:** once a change is sent, the phone's own copy takes the capped time the cloud stored, so a later change made elsewhere wins on that phone too. Nothing sent is different. Today's app lacks this: such a device keeps its own old value.
- **The same sale refunded on two offline phones** puts the stock back twice, as in today's app; the money counts once and the cloud raises a finding for the owner. Not changed here: it needs the same rule in both apps.
- **A change the cloud refuses** (an old sale changed in a closed day, say) is listed for review and still shown on the phone that made it, as in today's app. The cloud and the other devices never take it.
- **A save the phone could not make** is always said in plain words, as in today's app, by the page or else by the app's message bar. The database's own error text is never shown or reported: it lists what was being saved.
- **Speed limits** are checked on GitHub's emulator in profile mode (compiled as people get it, with timing). The app is opened from nothing three times and the middle figure counts. "Till usable" runs from Android starting the app to medicines on the till.
- **Messages on a phone's till** appear above the sale bar, so Charge can always be tapped, and a finished sale closes its sheet, as today.
- **A new Android permission, or a part other apps can reach,** fails the build until it is added, with its reason, to the list in `tool/check-apk.mjs`.
- **Sizes:** the app is for phones and tablets only, so everything is sized for a finger (48), also on a tablet with a mouse. The denser mouse sizes of the archived app are gone.
- **Messages on a wide screen** appear in the middle at the bottom, 520 wide, so they never lie over the main button at the lower right.
- **PROVED** is written by `tool/prove-features.mjs` from the JSON log of a full run, only for an item that names its test. Nobody writes it by hand, except for the local-cloud tests, which run apart.
- **The final app ID:** I recommend a new app beside today's (SWITCHOVER.md), because an update in place could strand sales not yet sent. The owner said "Do everything please" on 1 January 2027, and I took that as going with my recommendations: a new app, and look 1. Both can be changed until the first release to pharmacies.
- **Speed is measured without a test tool attached:** Android's launcher opens the app, as a person would. A tool pauses the app at its start, which would have counted in the opening time.
- **Stock taken out with no sale behind it:** the cloud keeps the line (its sale may still be on the way) and puts it on the managers' "Sales to check" list. It is not refused. As today.
- **Videos in the chat play in place, as today,** with `video_player` 2.14.1 (the Flutter team's, BSD-3-Clause, updated 2 October 2026). A video is fetched only when someone taps Play; one the phone can't play within 30 seconds is offered to another app.
- **A stock count on a phone:** the figures and the four tabs scroll away with the list, and only the search box stays. At 360 x 640 there was almost no room left for the medicines.
- **The speed check's screen is 720x1600,** as on phones with 2 GB of memory; the emulated Pixel's own 1080x2400 belongs to dearer phones. The owner's limits (3 s, 100 ms, 300 ms) didn't change and are held against the whole time, painting included. The app's own part, without painting, is reported beside it.
- **The local day is worked out from an offset kept for a minute** for each day (`lib/core/rules/dates.dart`), not asked of the system for every record. Proved the same as the system's answer in four time zones, with clock changes (`test/rules/local_day_test.dart`).
- **Speed doesn't stop a build (the owner, 31 December 2026).** The emulator has no graphics chip and its times swing with GitHub's machine, so a limit missed there is a warning. The limits stay (3 s, 100 ms, 300 ms, smooth scrolling) and are checked on a real cheap phone (DEVICE_TESTS.md). A step that could not be measured, a crash or a copied database that can be read still stops it.
- **The till's own copy of the sale in progress is saved in the same step as the action that ends it** (`Edit.device`): charged, held, opened again, quoted, sent to the cashier, taken back. Before, the copy followed a quarter of a second later, so a power cut just then could show sold medicines on the till again, or lose a held sale being opened (`test/till/kept_sale_test.dart`).
- **A delivery's kept copy goes in the same step as the delivery** (received, or saved as a draft), on Add Stock. Before, a power cut just then, or leaving the page while it was saving, brought the received delivery back as an unfinished one, to be received twice (`test/stock/add_stock_screen_test.dart`).
- **Call messages travel twice:** over the live line, and kept in the cloud for the other phone to fetch. Each counts once. Either line may look open and be dead (a phone just woken, a changed network), so neither is trusted alone.
- **A call goes on without usable call settings:** the last good ones, else a public address finder. Before, a bad reply ended the call; on one Wi-Fi it would have connected.
- **Each waiting change keeps who made it** (`outbox.by`, database version 4; '' for work of the whole pharmacy) and goes with its action's id, so the cloud judges it by that person's branches, not by whoever is signed in when the internet returns. A new sale is never refused for its branch.
- **What the cloud refuses, it refuses as a whole action,** and the phone takes the cloud's copies back (`takeBack` in `closed_days.dart`), stock lines and audit line too.
- **The local cloud gates run in Uganda's time** (`TZ` in `tool/cloud-tests.mjs`): between 21:00 and 24:00 UTC a test closed yesterday in Uganda instead of today.
- **A sale of a closed day can't be refunded or returned in part** (the owner, 2 January 2027) until an administrator reopens the day. What was made offline before the phone knew is taken back whole. Until RxPOS 1.63.0 is live the cloud itself still keeps such a refund from today's app; this app already refuses its own.
- **A live line is closed when it is let go of, and only one is opened at a time.** Before, signing out left the old line open, and the cloud took the phone for the person who had signed in before.
- **A call message about the current call counts only from the person on it.**
- **Swipes only open.** Left is View or Edit, right the second choice; never anything that saves, sells, sends or removes. Customers, suppliers and sales keep their own left swipe, so there the right one opens. Kits and expiring batches have no View or Edit of a row, so no swipe.
- **The bottom buttons belong to the person, not the phone** (from Build 33). What was chosen on a phone before stays until the person chooses again or their record says otherwise.
- **A sync saves its place only while the phone still holds the pharmacy it began with**, at its last step too (`_keep` in `sync_engine.dart`, Build 34). Before, changing pharmacy in the second between the download and the till number could mark the next pharmacy as fully downloaded.
- **The cards of one row are as tall as the tallest**, and *More info* stays at their foot.
