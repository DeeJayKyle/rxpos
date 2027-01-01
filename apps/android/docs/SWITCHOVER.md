# Moving a phone from today's app to the new one

Nothing here has been done to a real phone. It starts only when you say so.

## Which app ID? A new app
The owner said "Do everything please" on 1 January 2027, and I took that as going with my recommendations: choice 1. It can be changed until the first release.

| | **1. A new app beside today's (recommended)** | 2. An update of `io.github.rxpos`, signed with the same key |
|---|---|---|
| On the phone | Two icons for 14 days | The new app replaces today's at once |
| Sales not yet sent | Safe in today's app, which can still send them | **Stranded**: the new app can't read today's app's storage, and today's app is gone |
| Going back | Open today's app again | Android refuses an older app over a newer one. Removing it first deletes its data |
| Comparing | Both side by side on one phone | Only against another device |
| Signing key | Its own key: today's is not touched | Needs the live key in the new build |
| Google Play | A new listing | Today's listing, if there is one |
| Cost of choosing it | Someone removes the old icon, and staff must stop using it | Every phone must be checked for unsent work before the update arrives |

Choice 2 can lose sales on a phone that was offline when the update came. Choice 1 can't, so I recommend it, with an ID such as
`com.rxpos.app` (not used anywhere yet). `com.rxpos.v2test` stays the test app and is never given to pharmacies.
The ID can't be changed after the first release, so it needs your yes.

## Before the first phone
1. Every step of LIVE_TEST.md and DEVICE_TESTS.md is ticked with the build that will be released.
2. The release key is made and has an offline copy (OWNER_STEPS.md). A lost key means no more updates.
3. If phones must ring while the app is closed: the cloud change is live, and the final app ID is in Firebase.
4. Start with one phone in one pharmacy for a week, then that pharmacy, then the others.

## Each phone
1. **Send everything.** In today's app, online: open This Device. Nothing may be waiting to send. If something is, tap *Sync now* and wait. Refused changes are looked at by a manager first.
2. **Close the shift** in today's app, so no till is open on two apps.
3. **Write down** from today's app: the number of medicines, clients and sales; the stock of five medicines; stock value; what clients owe; today's sales and cash.
4. **Install the new app** and sign in with the same email and password. It downloads the pharmacy again from the cloud, so use Wi-Fi. Today's app keeps its own copy.
5. **Compare** with step 3, to the shilling. History is kept for 12 months (6 on small phones); older records stay in the cloud and are counted in the balances. If a figure differs, stop, keep using today's app and note which figure.
6. **Set up what belongs to the phone**: printer, scanner, fingerprint, calls (*Chat, Set up calls on this phone*), *Remember me*. The phone gets a new till number, so its receipts start a new series.
7. **Sell only in the new app.** Sign out of today's app, but don't remove it.

## For 14 days
Keep today's app installed and signed out. Selling in both by mistake loses nothing (both send to the same cloud), but a shift is then split over two tills. After 14 days, open today's app once more, check that nothing waits to be sent, then remove it.

## Going back
1. In the new app, online: This device must show nothing waiting to send. Close the shift.
2. Open today's app and sign in. It fetches what the new app sent.
3. Compare the figures of step 3 again. Tell me what made you go back.

If the phone is lost or broken before its work was sent, that work is lost, in either app. That is the same as today.
