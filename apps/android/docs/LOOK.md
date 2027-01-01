# The look: three directions

Question to the owner, asked 30 Dec 2026: "Which direction should I use, 1, 2 or 3?" The owner said "Do everything please" on 1 January 2027, and I took that as going with my recommendations: **look 1, Shelf label**, on every screen. It can still be changed in one file.

| | How a medicine is drawn | The day's figures | Good for | Less good for |
|---|---|---|---|---|
| **1. Shelf label** (picked) | a row, its price on a yellow shelf label | one ledger, sales large | long names, finding a price, many on a screen | the plainest of the three |
| **2. Blister strip** | a large rounded tile; ten pockets empty as stock runs down | four soft tiles | thumbs, a calm screen | fewer medicines on a screen |
| **3. Kitenge** | a solid block in the colour of what it treats | four solid blocks | spotting a group by colour | a long shift; staff must learn the colours |

- **To switch:** `appLook` in `lib/core/theme/look.dart` becomes `lookShelf`, `lookBlister` or `lookKitenge`. For 2 or 3 also move its font
  from `test/fonts` to `assets/fonts` and name it in `pubspec.yaml`.
- **The pictures again:** `RXPOS_SHOTS=<folder> flutter test test/look`: real screens, made-up data, phone and tablet, light and dark.
- The test checks that text and status colours read on their backgrounds (4.5 to 1) in every direction, and that a till row fits when narrow and
  with large text.
