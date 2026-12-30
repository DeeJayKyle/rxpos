# Cloud changes waiting for the owner

Nothing here is live. Each file is a patch for the cloud's code on `main`, which only the owner approves.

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
types clean. The full suite runs when it goes into `main`.

**To put it in**, on `main`: `git apply apps/android/docs/cloud/ring-closed-phones.patch`, run the full suite, then deploy
as usual. To take it out: `git apply -R` with the same file.
