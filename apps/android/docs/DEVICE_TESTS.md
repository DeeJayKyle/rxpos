# Tests on real devices

Filled in as features are built; the full page comes in Stage 9.

| | Build | Device | What to do | What you should see |
|---|---|---|---|---|
| ☐ | 2 | A cheap phone | Install, open, tap *Try with made-up data*, sell a medicine | "Sale complete"; its stock goes down |
| ☐ | 2 | A tablet | The same, held both ways | Nothing is cut off |
| ☐ | 2 | A phone with today's RxPOS | Install RxPOS Test beside it | Both apps are there; today's app is unchanged |
| ☐ | 5 | A phone | Restart the phone, open the app | The data opens without a question (its key is in the phone's Keystore) |
| ☐ | 5 | A cheap phone | LIVE_TEST step 6b: a sale made offline, the app swiped away, then online for 30 minutes | It arrives on the other device without opening the app |
| ☐ | 6 | A phone with a fingerprint | My account → *Use fingerprint or face unlock*, type your password, touch the sensor. Log out, type your email, use the fingerprint | It signs you in. *Cancel* or a wrong finger never does |
| ☐ | 6 | The same phone | Add another fingerprint in the phone's settings, then try to sign in with it | Refused: it says the fingerprints changed and asks for the password |
| ☐ | 6 | A cheap phone | Till, the camera button: scan three boxes, one twice, one expired pack with a 2D code, and turn the torch on | Each box is added once with a beep; the expired one is refused in words |
| ☐ | 6 | The same phone | Refuse the camera when Android asks | It says where to allow it |
| ☐ | 6 | A Bluetooth scanner with a phone, a USB one with a tablet | On the till, tap an empty place, then scan. Scan again while a dialog is open | The medicine is added; with the dialog open nothing happens and nothing is confirmed |
