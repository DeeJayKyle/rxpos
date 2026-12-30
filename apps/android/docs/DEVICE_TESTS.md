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
| ☐ | 7 | A phone and a paired Bluetooth receipt printer | This device → Receipt printer → Bluetooth, choose it, *Test print* | The ruler line fits the paper, and the page is cut |
| ☐ | 7 | The same, with *Print receipts automatically* on | Sell for cash | One receipt with TEST on it, and the drawer opens |
| ☐ | 7 | The same | Switch the printer off and sell; then open its paper lid and sell | The sale is saved once each time, and the message says what is wrong |
| ☐ | 7 | A tablet and a USB printer (OTG cable) | The same three steps with *USB printer* | The same; Android asks once to allow the printer |
| ☐ | 7 | A network printer | The same with its IP address, 58 and 80 mm if you have both | The same |
| ☐ | 7 | A Bluetooth Low Energy printer | *Bluetooth Low Energy printer*, *Look again*, *Test print* | It appears within 5 seconds and prints |
| ☐ | 7 | A Sunmi terminal | *Bluetooth printer*, choose InnerPrinter, *Test print* | Its own printer prints |
| ☐ | 7 | A till with a customer screen, or a tablet with an HDMI or USB-C screen that isn't only mirroring | Till → ⋮ → *Show the sale on the customer's screen*, sell something, pull the cable out and put it back | The sale in large text with TEST on it, then *Thank you!*. Without the screen the menu entry is gone and selling goes on |
| ☐ | 10 | A phone | Chat → *Set up calls on this phone* → *Set up* | Android asks for notifications, the microphone and nearby devices, then shows its page for full-screen notices |
| ☐ | 10 | Two phones, both in RxPOS | Call, answer, talk for a minute, mute, *Speaker*, hang up | Both hear each other; one line in the private chat with the length |
| ☐ | 10 | The same, one phone locked with RxPOS open behind the lock | Call it | It rings and vibrates, fills the screen with *Decline* and *Answer*; answered, only the call shows, not the pharmacy |
| ☐ | 10 | The same, another app on screen | Call it | A notification with *Decline* and *Answer*; both work |
| ☐ | 10 | The same, full-screen notices refused | Call it locked | It rings loudly as a notification with the same two buttons |
| ☐ | 10 | Two phones in a call | Turn one screen off for 2 minutes; open another app; hold it to your ear | You still hear each other; the screen goes dark at the ear |
| ☐ | 10 | The same with a wired and a Bluetooth headset | Connect each during the call, then take it away | The sound goes to the headset and comes back |
| ☐ | 10 | The same, one phone gets a normal phone call | Answer it, then end it | The RxPOS call waits ("On hold") and goes on |
| ☐ | 10 | Two phones | In a call, change one from Wi-Fi to mobile data | "Reconnecting…", then the call goes on (needs the relay keys, OWNER_STEPS) |
| ☐ | 10 | A phone and today's RxPOS on a computer | Call each way | Both ring, both hear each other |
| ☐ | 10 | A phone, another app on screen | A colleague writes in Chat; tap the notification | It says who wrote, not what; Chat opens |
| ☐ | 10 | A phone | Chat: a voice note, a photo from the camera, a PDF | Each arrives on the other device and opens |
| ☐ | after the cloud change | A phone with RxPOS swiped away and locked | Call it, then hang up; call again and answer | It rings within a few seconds, stops when you hang up, and *Answer* opens the call |
| ☐ | after the cloud change | The same, signed out of RxPOS | Call that person | Nothing rings |
