# Live test, by hand

For build 5 and later. Two devices on the **same test pharmacy**: today's RxPOS on one (**A**), RxPOS Test on the other (**B**).
☑ = the owner reported it right with Build 28 on the live cloud (January 2027). ✗ = it failed with Build 28 and is put right in Build 29: please try it again.
Only the test pharmacies in `TEST_PHARMACIES` can be opened; without that list, B offers made-up data only.

| | What to do | What both should show |
|---|---|---|
| ☐ | Sign in on both. B asks you to pick the test pharmacy | B: *Synced*, and a TEST strip at the top |
| ☑ | **1.** Compare the two | The same number of medicines, clients and sales, and the same stock of three medicines |
| ☑ | **2.** Make a sale on A, then one on B | Each arrives on the other within a few seconds |
| ☑ | **3.** Receive a delivery on A, then one on B | The stock goes up by the same amount on both |
| ☐ | **3b.** With two branches: A sends stock to B's branch, B receives it (Build 11 on) | It leaves A when sent and is added at B once; both show the transfer as Received |
| ☐ | **3c.** B asks A's branch for stock; A sends it or declines (Build 11 on) | Both show the same answer; no stock moves before it is sent |
| ☐ | **3d.** Count one medicine on B and post the count (Build 11 on) | The new stock on both, once |
| ☐ | **3e.** On B, write off one expired batch, or import a medicine from a CSV file (Build 11 on) | The same stock on both |
| ☐ | **4a.** Change a medicine's shelf on A and its reorder level on B | Both changes stay, on both |
| ☐ | **4b.** Change the same price on A, then on B | B's price, the later one, on both |
| ☐ | **5.** Refund a whole sale on B | Refunded on A too; the stock is back |
| ☐ | **5b.** On B, return part of another sale (Build 6 on) | A credit note (CN-…) on both; only that part is back in stock; the sale itself unchanged |
| ☐ | **5c.** On B, one sale paid part cash, part credit (Build 8 on) | On both: the same split, and the client owes the credit part |
| ✗ | **5d.** Switch the cashier desk on (A, Settings). On B, a seller sends a sale to the cashier; on A, open its token and take the money (Build 8 on) | One sale, stock down once on both. The desk needs two switches: *Cashier desk* for the pharmacy (Owner Console, Features), then *Cashier desk* for the branch (Settings) |
| ☐ | **5e.** On B, a sale for home delivery; on A, mark it delivered (Build 8 on) | The same state on both |
| ☐ | **5f.** On B, take cash out of the till, then close the shift (Build 8 on) | The same expected cash, counted cash and difference on both |
| ☑ | **6.** B in flight mode: three sales and a price change, close the app, open it, go online | Each arrives on A **once** |
| ☐ | **6b.** B in flight mode: make a sale, swipe the app away, go online, wait 30 minutes without opening it | The sale is on A. Android decides when: some phones delay it longer |
| ☐ | **7.** Both in flight mode: both sell the last pack of one medicine, then both go online | Both sales stay, and both show the same stock below zero |
| ☐ | **8a.** Sign out on B and in again | Everything is still there |
| ☐ | **8b.** Disable the test staff account on A, then sign in with it on B | Refused |
| ☐ | **8c.** On B, sign out and in with *Remember me*, then with your fingerprint (Build 6 on) | You are in; a wrong finger never works |
| ☐ | **8d.** Send a chat message from A, then one from B, and a reply with a reaction (Build 10 on) | The same conversation on both; the unread count clears when read |
| ☐ | **8e.** On both, open Reports: Income statement, Balance sheet and Cash flow for this month, then Weekly summary (Build 12 on) | The same figures to the shilling |
| ☐ | **8f.** On B, record an expense, a bank deposit and a client's payment (Build 12 on) | The same cash book, bank balance and debt on both |
| ☐ | **8g.** On B, Settings, Alerts: preview today's summary and last month's report; don't send (Build 12 on) | The same text as on A |
| ☑ | **8h.** Call B from A and answer; call A from B and decline; call and don't answer (Build 10 on). Then the same with one phone's app closed, and hang up and call back at once (Build 29 on). **First:** on the phone that calls, sign in once as the person you will call, sign out, and sign in as yourself (Build 32 on) | Both ring; you hear each other; a second call is never "busy"; the private chat shows the length, *declined* and *missed* on both |
| ☐ | **8ha.** On B, allow notifications, swipe RxPOS away and lock the phone. Call B from A, then send it a chat message (Build 28 on) | B rings with Answer and Decline (or a loud notification with the same buttons); the message notice says only who it is from |
| ☐ | **8i.** Write a page in Notes & SOPs on A, change a line of it on B (Build 13 on) | The same page on both |
| ✗ | **8j.** On B, Appearance: choose RxPos Pro and switch *Keep my look* on; sign in as the same person on A (Build 13 on) | A opens in RxPos Pro too. At once on a device where they are already signed in |
| ☐ | **8k.** On A, Settings, Menu: hide a page and choose what a cashier sees first (Build 13 on) | The page leaves the menu on both; a cashier on B sees the same first pages |
| ☐ | **8l.** On B, open a sale's receipt as a PDF and share it (Build 13 on) | The whole receipt with TEST behind it; nothing cut off |
| ☐ | **8m.** On B, add a weekly event in Calendar, and record a fridge reading in Weather & Storage (Build 13 on) | Both arrive on A with the same day, time, temperature and name |
| ☐ | **8n.** On both, open Calendar, Sync with your calendar (Build 13 on) | The same link on both; someone without prescriptions, reminders or settings sees no link |
| ☐ | **8o.** On B (a tablet), open Sales History, Columns, hide Phone and move Total up (Build 13 on). Wait 10 seconds, then open Sales History on A with the same sign-in | The same columns in the same order on both; another person's sign-in is not changed |
| ☐ | **8p.** On B, search a receipt number with the magnifier, first as an administrator, then as a cashier without "See all sales" (Build 13 on) | The administrator finds it; the cashier does not |
| ☐ | **8q.** On B, sign in as a cashier and try to open Reports from a link or a pinned page (Build 13 on) | "Your role can’t open this page", with a button to the dashboard; the same on A |
| ☐ | **8r.** On B, Scan Rx beside the till's search: photograph a made-up prescription and drag the box round the medicines only (Build 13 on) | Only the part in the box is read; each line says how sure it is, and nothing is added until you confirm |
| ☐ | **8s.** On A, sell from a scanned made-up prescription, then open that sale on B (Build 13 on) | It opens on B with the same directions |
| ☐ | **8t.** On B, sell one sale to an insured client and one with a gift voucher (Build 16 on) | On both: what the insurer owes, the client's part, and what is left on the voucher |
| ☐ | **8u.** On B, save a proforma, note a medicine a customer asked for and did not get, and add a prescription (Build 16 on) | All three on A; the proforma can be sold there |
| ☐ | **8v.** On B, order from a supplier, return one item to them, and change a price from the *Price changes* list (Build 16 on) | The order, the credit note, the new price and the stock are the same on both |
| ☐ | **8w.** On A, start a batch recall; on B, mark one client as reached (Build 16 on) | The same list with the same mark on both |
| ☐ | **8x.** On B, record a loan payment and match a line of the bank statement; on A, open Finance (Build 16 on) | The same loan balance and the same matched line |
| ☐ | **8y.** On B, mark attendance, give an advance and prepare the payroll (Build 16 on) | The same pay for each person on both |
| ☐ | **8z.** On A, make a role without *See costs* and give it to the test cashier; sign in as them on B (Build 16 on) | No cost or profit anywhere on B |
| ☐ | **8za.** On A, add a report schedule with your own email (don't send); on B, finish a drug quiz (Build 16 on) | The schedule shows on B, the score on A |
| ☑ | **8zb.** Close the day on A; then on B, in flight mode, change a sale of that day that A already had, and go online. Do it three times: *edit* a quantity, *refund* it, *return part* of it (Build 32 on) | B says the day is closed and keeps the refused change for review; B's totals, stock and edit history go back to what A has, and the closed day's sales on A don't change. After an administrator reopens the day on the Shifts page, the refund goes through on both |
| ✗ | **8zc.** On B, correct the expiry date of a batch (Medicines, the medicine, its batch) | The new date on both |
| ✗ | **8zd.** On A, give the person signed in on B another role | B's menu follows within seconds, without signing out |
| ☐ | **8ze.** Use one email and password at both test pharmacies. On B choose the first one and sign in; sign out, choose the other and sign in | Each time only that pharmacy's records. A test build asks which pharmacy *before* the password (its list of test pharmacies); the final app, which has no list, asks after it |
| ✗ | **8zf.** With two branches: sign in on B as someone who works at both | B asks which branch, then about the shift. Sales History and Reports open on that branch |
| ✗ | **8zg.** On B, working at one branch, open a sale of the other (*See all branches* is needed) | It can be read, not changed; B says to switch branch first |
| ☐ | **8zh.** On B, Users & Roles: add the ready-made *Storekeeper* role, then give a cashier *Also works as* Storekeeper (Build 29 on, and RxPOS 1.60.0 in the cloud) | They see the pages of both roles |
| ☐ | **8zi.** If a call fails, press *Copy report* on its message and send it to the developer (Build 29 on) | It holds times and steps of the call, no names or messages |
| ☐ | **8zj.** On B in flight mode, someone who works at the first branch makes a sale and signs out. Someone who works only at the other branch signs in, and B goes online (Build 30 on, and RxPOS 1.60.0 in the cloud) | The sale arrives on A once, at the first branch, and isn't marked *Another branch* |
| ☐ | **8zk.** On A, take a branch away from a person under *Works at*; then, on a device where they were offline since before that, go online (RxPOS 1.60.0 in the cloud) | What they did before the change is kept |
| ☐ | **8zl.** On B, *More → Choose the buttons at the bottom*: pick Expiry and Sales. Then sign in as the same person on A, on a phone (Build 33 on) | The same buttons at the bottom of A |
| ☐ | **8zm.** On B, swipe a purchase left, then right; swipe a sale right (Build 33 on) | It opens; then its *Edit*; the sale opens. Nothing is saved or refunded by a swipe |
| ☐ | **8zn.** Swipe RxPOS away on B, lock the phone, call it from A and let it ring until A stops (Build 33 on) | B rings, then shows *Missed call* with the caller's name |
| ☐ | **8zo.** On B, make a sale and let it sync. Sign out, sign in to your second test pharmacy, sign out, and sign in to the first again. Do the same on A (RxPOS 1.63.1 on) | Each time only that pharmacy's records. Back at the first, both show every sale, the one just made too, and the same number of staff (Build 34 on) |
| ☑ | **9.** At the end of the day compare sales, cash, stock value and debts | The same, to the shilling |
| ☐ | Note *Requests to the cloud today* on B (This device) | About 2,000 to 3,000 for a full day |

From Build 6, start a shift on B before selling: like today, it sells nothing outside a shift.

Calls ring on B also when RxPOS was swiped away, from Build 28 on. They don't after *Force stop* in Android's settings, until RxPOS is opened again.
EFRIS receipts are not in this list: the test pharmacies have no EFRIS keys.
If a step fails, write down the time and the receipt number.
