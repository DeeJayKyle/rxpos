# Cloud changes

Each file is a patch for the cloud's code on `main`, which only the owner approves.

## `ring-closed-phones.patch`: calls and chat reach a phone whose app is closed

**Why.** Today the cloud sends a ready-made notification for a call. Android shows it by itself and never wakes the app,
so the new app can't open its ringing call screen. For chat the cloud sends nothing to a closed phone.

**What changes**, only for phones that register as `android-v2` (the new app):
- A call sends data only: the call's ID, the caller's name and staff ID, and the time. The app wakes and rings.
- Hanging up sends "the call ended", so the phone stops ringing.
- A staff message sends "a message from *name*" to the people in that conversation, never to the sender. The message's
  text, clients and medicines are never in it. The client log is left out.

Today's app gets exactly what it gets now. No table or stored record changes. No new key: it uses the Firebase key the
cloud already has. At most 20 pushes for one save.

**Checked** in a separate copy of `main` at `034f434`: `node tests/unit-callpush.mjs`, 12 passed (2 of them new), lint and
types clean. The full suite passed too
(GitHub run 53000472043, 31 Dec 2026).

**Where it is.** The owner approved adding it to the cloud's code on 31 Dec 2026: branch `claude/determined-ptolemy-hadb5u`,
`3714595`. Merged into `main` with the owner's yes the same day (`de25098`; the tests on `main` passed, run 53024123766). **Live since 1 January 2027**, with the owner's yes (run 53125825785). To take it out: `git apply -R` with the same file.

## `missed-call-closed-phone.patch`: "Missed call" on a closed phone with the new app

**Why.** When nobody takes a call, a closed phone with the new app shows *New message* from the caller. Today's app shows *Missed call*.

**What changes**, only for phones that register as `android-v2`: "the call ended" also says that nobody took it and who rang, and waits up to a
day for a phone that is off; the chat's line about a call no longer sends a message of its own. Today's app gets exactly what it gets now.
No table, stored record or key changes. The new app understands it from Build 33 on; older builds ignore it and show nothing for a missed call.

**Checked** in a separate copy of `main` at `ab963c4`: `node tests/unit-callpush.mjs`, 13 passed, lint and types clean. On branch
`claude/determined-ptolemy-hadb5u` as `6180155` with the owner's yes (2 January 2027); the full suite passed (run 53275169732). In `main` as
`816affa` and **live since 2 January 2027**, with the owner's yes (run 53278851031).
