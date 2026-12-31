# Tests on real devices

Tick each line with the newest build. All of it works on made-up data, except the lines marked **2**, which need two phones on the same test pharmacy. If a step fails, note the time, the phone's name and what you saw.

## A cheap phone (Android 7 to 10, 2 to 3 GB of memory)
| | What to do | What you should see |
|---|---|---|
| ☐ | Install it beside today's RxPOS; open; *Try with made-up data* | Both apps are there and today's is unchanged; the till opens within about 3 seconds from the second time on |
| ☐ | Sell a medicine | "Sale complete"; its stock goes down |
| ☐ | **Speed (your limits, not yet proved on a phone):** close the app fully, open it, and time it until the till can be used | Within 3 seconds |
| ☐ | **Speed:** type a medicine's name in the till; then charge a cash sale | Results as you type (0.1 s); "Sale complete" at once (0.3 s) |
| ☐ | **Speed:** scroll Medicines, Sales History and a delivery with many lines, fast | No stutter |
| ☐ | **Power loss:** fill a sale, press Charge and take the battery out or hold the power key at once; do the same while receiving a delivery | After starting again the sale or delivery is there whole, once, or not at all. The stock agrees |
| ☐ | Restart the phone, open the app | Your data opens without a question |
| ☐ | Phone settings: largest text and display size; then TalkBack | Nothing is cut off; the till's buttons are read out by name |
| ☐ | Till, the camera button: three boxes, one twice, one expired pack with a 2D code; the torch | A beep and one line for each; the expired one is refused in words |
| ☐ | Refuse the camera when Android asks | It says where to allow it |
| ☐ | **2** Sell in flight mode, swipe the app away, go online, wait 30 minutes | The sale arrives on the other device without opening the app |

## A phone with a fingerprint
| | What to do | What you should see |
|---|---|---|
| ☐ | My account, *Use fingerprint or face unlock*, your password, the sensor. Log out, type your email, use the finger | You are in. *Cancel* or a wrong finger never works |
| ☐ | Add another fingerprint in the phone's settings and try again | Refused; it asks for the password |

## A tablet
| | What to do | What you should see |
|---|---|---|
| ☐ | Sell held upright, sideways, and beside another app (split screen) | Nothing is cut off; the sale on the till stays when you turn it |
| ☐ | A keyboard: F2, F3, F9, type a name, arrows, Enter | The till follows, before anything is tapped |

## Scanner
| | What to do | What you should see |
|---|---|---|
| ☐ | A Bluetooth scanner with a phone, a USB one with a tablet: scan on the till with no box chosen | The medicine is added |
| ☐ | Scan while a dialog is open | Nothing happens and nothing is confirmed |

## Each printer and the drawer
Do these for each you have: Bluetooth, USB (Android asks once), network (its IP address), Bluetooth Low Energy, Sunmi (choose *InnerPrinter*), Nexgo (through a Bluetooth, USB or network printer until their kit arrives). 58 and 80 mm.

| | What to do | What you should see |
|---|---|---|
| ☐ | This device, Receipt printer: choose it, *Test print* | The ruler line fits the paper and it is cut |
| ☐ | *Print receipts automatically* on; sell for cash | One receipt with TEST on it, and the drawer opens |
| ☐ | *Print again* | A second copy; the drawer stays shut |
| ☐ | Sell with the printer off, then with its lid open, then out of paper | Each sale is saved once, the message says what is wrong, nothing prints twice by itself |
| ☐ | A barcode label, scanned back | The right medicine |
| ☐ | A second screen (till with a customer screen, or HDMI/USB-C not mirroring): ⋮, *Show the sale on the customer's screen*; pull the cable out and put it back | The sale in large text with TEST; the till carries on |

## Calls and chat (two phones, both marked 2)
| | What to do | What you should see |
|---|---|---|
| ☐ | Chat, *Set up calls on this phone*, *Set up* | Android asks for notifications, the microphone and nearby devices, then its page for full-screen notices |
| ☐ | On Wi-Fi: call, answer, talk a minute, mute, *Speaker*, hang up | You hear each other; one line in the chat with the length |
| ☐ | One phone **locked**, RxPOS open behind the lock: call it | It rings, vibrates and fills the screen with *Decline* and *Answer*; answered, only the call shows, not the pharmacy |
| ☐ | Another app on screen; then full-screen notices refused and the phone locked | A loud notification with both buttons |
| ☐ | In a call: screen off for 2 minutes, another app, the phone at your ear | You still hear each other; the screen goes dark at the ear |
| ☐ | A wired headset, then a Bluetooth one: connect and remove each | The sound moves there and comes back |
| ☐ | A normal phone call comes in | The RxPOS call waits ("On hold") and goes on |
| ☐ | **Mobile data** on both; then change from Wi-Fi to mobile data in a call | "Reconnecting…", then it goes on (needs the relay keys, OWNER_STEPS.md) |
| ☐ | Call today's RxPOS on a computer, each way | Both ring, both hear each other |
| ☐ | A colleague writes while you use another app; tap the notice | It says who wrote, not what; Chat opens |
| ☐ | A voice note, a photo from the camera, a PDF | Each arrives and opens |
| ☐ | *After the cloud change:* RxPOS swiped away and the phone locked: call it, hang up, call again and answer | It rings within seconds, stops when you hang up, and *Answer* opens the call |
| ☐ | *After the cloud change:* the same phone signed out of RxPOS | Nothing rings |
| ☐ | Send a short video in the chat from one phone; tap Play on the other (Build 17 on) | It plays in the chat, with sound; it is not downloaded before you tap Play |

Sleep settings of some phones (Tecno, Infinix, Xiaomi, Samsung) stop apps in the background. If ringing or sending is late there, allow RxPOS Test to run in the background and note the phone's name.
