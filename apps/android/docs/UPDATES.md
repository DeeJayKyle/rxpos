# How updates would work

**What changes:** today's Android app fetches new pages (about 2 MB) and changes itself quietly. The new app can't. Its screens are compiled into the app, so each update is a whole new app that Android installs. Nothing below is built or switched on; test builds never update themselves.

| | **Google Play (recommended for pharmacies)** | An APK from your site |
|---|---|---|
| Who installs | Play, by itself, usually at night on Wi-Fi | The person: Android asks each time, and once to allow installs from that source |
| When it arrives | After Google's review, then over some days | At once, but only on phones where someone says yes |
| Slow start (5%, 20%, all) | Yes | No |
| Stopping a bad version | Stop the rollout, then send a fixed one | Send a fixed one |
| Costs and work | Google's one-time registration fee, a review and declarations | None to Google Play; developer verification still applies |

Use one way for one app ID. Google Play signs its copy with the app signing key: give Play the same key as your own APK, or a phone can't change from one to the other without removing the app.

## Rules for every update
1. The same app ID, the same key and a higher build number. Android refuses anything else.
2. An update keeps the phone's data, including work not yet sent. The database is changed step by step when the app opens; `test/database` opens each older version.
3. Android never installs an older version over a newer one. A bad update is repaired by a newer one, so test each on the test pharmacy first (LIVE_TEST.md).
4. Phones stay on different versions for weeks. The cloud must keep accepting older ones: change the cloud first, in a way the old app understands.
5. A sale is never interrupted. A Play update can close the app at night; a sale on the till is kept and opens again.

## If you choose the APK
The app would ask the cloud for the newest version, show *A new version is ready*, download it, check its SHA-256 and hand it to Android, which asks the person. That needs Android's permission to install apps, which Google Play does not normally allow, and a small addition to the cloud. I would ask you before building either.

## Developer verification
Google now requires apps on certified phones to come from a verified developer, **also outside Google Play**. It is in force in Brazil, Indonesia, Singapore and Thailand and is due in other countries from 2027. No firm date for Uganda was found on 31 December 2026. The steps are in OWNER_STEPS.md, section 5.
