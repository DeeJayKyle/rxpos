# RxPOS maintenance handbook

> **The owner's law (2026-11-20):** no AI agent or script changes a pharmacy's data in the cloud without the owner's approval. See CLAUDE.md and AGENTS.md; the cloud enforces it (worker/ownerlaw.ts, `X-Owner-Approved`, `/ai-policy.txt`).

Everything needed to keep RxPOS running, change it and recover it, without depending on any one person or tool.
RxPOS itself needs nothing but the accounts below: apps, sync and the cloud keep working on their own.

## 1. What runs where

| Part | Where | Account |
|---|---|---|
| Code, history, app builds, nightly backups | GitHub `DeeJayKyle/rxpos` (**public** since 13 Oct 2026; make it private: GitHub → Settings → General → Danger Zone) | GitHub |
| Website + pharmacy addresses (`rxposug.com/<pharmacy>`) | Cloudflare Pages project **rxpos** (its free rxpos.pages.dev address redirects to rxposug.com; `functions/_middleware.js`) | Cloudflare |
| Cloud API, sync, live connection, AI | Cloudflare Worker at **api.rxposug.com** (internal name `pharmapos`, kept so no secret has to be re-entered; its free workers.dev address is switched off) | Cloudflare |
| Database | Turso database **rxpos** (Ireland). Old Cloudflare D1 `pharmapos-db` (empty) kept as a fallback | Turso / Cloudflare |
| Windows / Android / Hub downloads | GitHub Releases → `v1.0.0` | GitHub |

Keep every login in a password manager (e.g. Bitwarden, free and open source): GitHub, Cloudflare, Turso, Google
(sign-in settings), the domain, Africa's Talking, MTN / Airtel developer accounts.

### Secrets: what they are and where they live

| Secret | Used for | Stored in |
|---|---|---|
| Owner key | Owner console master key, backups, admin scripts | `Documents/RxPOS-Data/RxPOS-OWNER-KEY.txt`, Worker secret `OWNER_KEY`, GitHub secret `OWNER_KEY` |
| `BACKUP_KEY` (added in the November 2026 audit) | The nightly backup only: it can download backups and record the heartbeat, nothing else in the owner console. Make one with 32+ random characters | Worker secret `BACKUP_KEY` and GitHub secret `BACKUP_KEY`. Until both are set, backups keep using `OWNER_KEY` |
| `GITHUB_BACKUP_TOKEN` (1.42) | Lets the cloud start the nightly backup on time at 22:40 UTC, instead of waiting hours for GitHub's queued schedule (worker/backupstart.ts). A GitHub fine-grained token for this repository only, with Actions: Read and write, nothing else | Worker secret `GITHUB_BACKUP_TOKEN` (`npx wrangler secret put GITHUB_BACKUP_TOKEN`). Without it the backup keeps running on GitHub's schedule |
| Backup passphrase | Opening the nightly backups | `Documents/RxPOS-Data/RxPOS-BACKUP-PASSPHRASE.txt`, GitHub secret `BACKUP_PASSPHRASE` |
| `TOKEN_SECRET` | Signing every sign-in pass (at least 32 random characters; required since 1.7). Changing it signs every device out once | Worker secret only (Cloudflare → pharmapos → Settings → Variables and Secrets). Check: `https://api.rxposug.com/api/health` shows `"signing": true` and `"tokenSecret": "dedicated"` (`"sync-key"` means TOKEN_SECRET is missing and the main pharmacy's sync key signs every pass: set TOKEN_SECRET) |
| `ANTHROPIC_API_KEY` (optional) | High-accuracy reading of invoices and prescriptions (printed, scanned and handwritten) by Claude (`worker/claude-reader.ts`). Without it the open models on Workers AI read as before. Set it with `npx wrangler secret put ANTHROPIC_API_KEY` (a key from console.anthropic.com; it is billed per page read). The owner console → pharmacy → Features → "High-accuracy reading (Claude)" switches it off for one pharmacy; pages read this way are sent to Anthropic | Worker secret only |
| `GEMINI_API_KEY` (optional; hub: `RXPOS_GEMINI_API_KEY`) | Gemini for "Scan Invoice", "Scan Rx", the `?` search and "Check interactions" (`worker/gemini.ts`, section 10c). Set it with `npx wrangler secret put GEMINI_API_KEY`. Without it the older readers are used. **Read Google's terms first** (section 10c) | Worker secret only: `security-check.yml` fails when its name is anywhere in the app |
| `BILLING_MTN_SUBSCRIPTION_KEY`, `BILLING_MTN_API_USER`, `BILLING_MTN_API_KEY`, `BILLING_MTN_ENV`, `BILLING_AIRTEL_CLIENT_ID`, `BILLING_AIRTEL_CLIENT_SECRET`, `BILLING_AIRTEL_ENV` | The RxPOS owner's **own** merchant accounts, which pharmacies pay for their plan (section 9d). Not a pharmacy's keys | Worker secrets |
| `TRIALS`, `TRIAL_PLAN_PRICE`, `TRIAL_PLAN_PERIOD` (optional settings, not secret) | `TRIALS=off` closes the website's free-trial form; the price (UGX) and `year`, `quarter` or `month` a trial renews at. Without a price a trial can't pay by itself | Worker variables |
| `FILES_QUOTA_MB`, `AI_PER_HOUR` (optional settings, not secret) | Shared-file storage per pharmacy (default 2048 MB) and AI calls per pharmacy per hour (default 400), both added in the November 2026 audit | Worker variables |
| `PBKDF2_ITER` (optional setting, not secret) | Password hashing rounds for new and upgraded passwords (default and minimum 100000). A correct sign-in re-hashes a weaker password to this. Raise it in steps (e.g. 200000, then 600000) and watch Cloudflare → pharmapos → Logs for "PBKDF2 at … rounds was refused" or CPU-limit errors: a refused value falls back to 100000 instead of locking anyone out, but costs CPU on each sign-in until lowered. On the free Workers plan, keep 100000 | Worker variable (Cloudflare → pharmapos → Settings → Variables and Secrets) |
| `TURSO_URL`, `TURSO_AUTH_TOKEN` | The Worker reaching the database | Worker secrets only (make a new token at app.turso.tech if needed) |
| `SYNC_KEY` | Legacy key of the first pharmacy | Worker secret |
| Android keystore (`ANDROID_KEYSTORE_B64`, password, alias) | Signing every Android build, **required for every Google Play update** | GitHub secrets. **Keep an offline copy**: losing it means the Play app can never be updated |
| `ESIGNER_USERNAME`, `ESIGNER_PASSWORD`, `ESIGNER_CREDENTIAL_ID`, `ESIGNER_TOTP_SECRET` | Signing the Windows app with an SSL.com OV certificate in their cloud (eSigner), on release runs: section 6b | GitHub → Settings → Environments → **production** secrets (not set yet) |
| `WINDOWS_CERT_B64`, `WINDOWS_CERT_PASSWORD` | Optional older way to sign the Windows app with a .pfx file (new certificates can no longer be exported as .pfx): section 6b | GitHub secrets (not set yet) |
| Owner password, Google client ID, GitHub OAuth app | Owner console sign-in | Owner console → Account (stored in the database) |
| `BREVO_API_KEY` | Password-reset emails from no-reply@rxposug.com (Brevo free plan, 300/day; account herbjay8@gmail.com) | Worker secret. Brevo disables keys unused for 90 days: a weekly Worker cron (Mondays) keeps it active. If emails stop, make a new key in Brevo → SMTP & API and replace the secret |
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` (calls) | The call relay (Cloudflare Realtime TURN, free allowance) that in-app calls need on mobile data (MTN, Airtel) and strict networks. Without it calls connect only on the same Wi-Fi or open networks. Cloudflare dashboard → Realtime → TURN Server → Create; `npx wrangler secret put TURN_KEY_ID` and `TURN_KEY_API_TOKEN`. Check: `https://api.rxposug.com/api/health` shows `"calls": {"relay": true, …}` | Worker secrets |
| `FCM_SERVICE_ACCOUNT` (calls) | Rings a colleague's Android phone when the RxPOS app is closed or asleep (Firebase Cloud Messaging, free; worker/callpush.ts). The whole service-account JSON from Firebase console → Project settings → Service accounts → Generate new private key; `npx wrangler secret put FCM_SERVICE_ACCOUNT` and paste it. Check: `/api/health` shows `"calls": {…, "push": true}` | Worker secret |
| `GOOGLE_SERVICES_JSON` (calls) | The Android build's Firebase file (Firebase console → Project settings → Your apps → Android app `io.github.rxpos` → google-services.json), pasted whole. Builds without it work but can't ring or show messages while the app is closed; phones need the new APK once | GitHub secret |
| MoMo / Airtel / Africa's Talking keys | Payments and SMS per pharmacy | Owner console → pharmacy → Payments & SMS |
| `PAY_CALLBACK_BASE` (optional setting, not secret) | Where MTN sends its payment callbacks, e.g. `https://api.rxposug.com`. Unset: no callback address is sent and the 5-minute reconciliation finds every payment instead (§9c) | Worker variable |

Never put a secret in the code, a commit, a chat or a screenshot.

## 2. The code

```
src/            the app (React + TypeScript): pages/, store.tsx (data + sync), pharmacyrules.ts, sync.ts, live.ts …
worker/         the cloud (Cloudflare Worker): index.js (API), live.js (live connection), owner-auth.js, backup.js
functions/      Cloudflare Pages: /api on rxposug.com → the Worker; _middleware.js sends rxpos.pages.dev to rxposug.com
website/        the public home page of rxposug.com (Astro + React + Tailwind; npm run build there → dist/site/, served at / by
                functions/_middleware.js; the app itself is at rxposug.com/?app). Holds no pharmacy data
electron/       the Windows app shell          server/  the self-hosted Hub
tests/          automated tests (npm test)     tools/   backup.mjs, restore.mjs, rxtera/ (copying from Rxtera)
.github/workflows/  build.yml (apps + releases), backup.yml (nightly backup), restore-drill.yml (weekly restore check)
```

React + TypeScript + Vite for the app (`src/`, strict TypeScript: `.ts` for rules, `.tsx` for screens), and strict
TypeScript for the cloud too (Cloudflare Workers, `worker/`, checked by `tsconfig.worker.json`; Cloudflare's own extras
are typed in `worker/cloudflare.d.ts`). The Windows shell is TypeScript as well (`electron/*.cts`, checked by
`tsconfig.electron.json`); `npm run build` strips its types into the `electron/*.cjs` files Electron loads
(`scripts/build-electron.mjs`), so run a build before `electron .` (`npm run electron` does it for you). Any JavaScript or TypeScript developer can work on it, as can
open-source AI coding tools (Aider, Cline, OpenCode) or Claude. The pharmacy's pure rules (prices, stock alerts,
balances, tax, tenders, FEFO, packs, invoice lines…) live in their own `.ts` modules with unit tests; the screens
only call them. Node 22 runs the `.ts` files directly in the tests (types only: no `enum`, no `namespace`, and
`import type` for types).

## 3. Setting up a PC to work on it

1. Install **Node.js 22+**, **Git** and **Chrome** (tests use it). Optional: GitHub CLI (`gh`).
2. `git clone https://github.com/DeeJayKyle/rxpos.git rxpos && cd rxpos && npm ci`
3. `npx wrangler login` (Cloudflare) once, to deploy.
4. On Windows set `git config core.autocrlf input` **before** cloning (or after: `git rm --cached -r . && git reset --hard`).

## 4. Making a change safely

1. Work on a branch: `git checkout -b my-change`.
2. Try it: `npm run dev` (web app on http://localhost:5173; it talks to the live cloud, so use a test pharmacy).
3. **Run the tests: `npm test`** (about 6 minutes). It starts a throw-away local cloud, runs every suite (200+ checks:
   sign-in, sync rules, sales, stock, PDFs, invoice scan, backups…) and stops it. `npm test -- v17` runs one suite.
   Everything must pass before going live. Add a check for every new feature (see `tests/v17.mjs` for examples).
   Also `npm run typecheck` (strict TypeScript) and `npx eslint src worker tests`; CI runs both.
4. Commit, push, merge into `main`.

## 5. Going live

**From GitHub (1.7):** Actions → *Build RxPOS* → Run workflow on `main`. Fill in *release* (e.g. `v1.7.1`) and leave
*deploy* on **with release**: after the apps are published, the same run deploys the cloud and then the website and
checks that both answer with the new build. *deploy = now* puts `main` live without making a release.

One-time setup (repository → Settings → Secrets and variables → Actions → New repository secret):

| Secret | Where to get it |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard → Workers & Pages → the Account ID shown on the right |
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → Create Token → *Edit Cloudflare Workers* template, then add **Cloudflare Pages: Edit** and **D1: Edit** (account resources: your account only). Copy it once; it is not shown again |

**From a PC** (the same thing by hand; build first, because the Worker serves the built files too):

```bash
npm run build
npx wrangler deploy                                              # the cloud (Worker), first
npx wrangler pages deploy dist --project-name rxpos --branch main   # the website
curl https://api.rxposug.com/api/health          # → "ok": true, "database": "turso"
```

The website change reaches browsers at once. Installed apps get it with the next release (section 6).
To undo a bad Worker deploy: Cloudflare dashboard → Workers → pharmapos (= api.rxposug.com) → Deployments → roll back
(or `npx wrangler rollback`). For the website: Pages → rxpos → Deployments → an earlier one → Rollback.

## 6. Releasing the apps (kept at version 1.0.0)

```bash
git push origin main
gh release delete v1.0.0 --cleanup-tag -y
git tag -f v1.0.0 && git push origin v1.0.0
```

GitHub Actions then builds and attaches `RxPOS-Setup.exe`, `RxPOS-Portable-1.0.0.exe`, `RxPOS-Android.apk`,
`RxPOS-GooglePlay.aab` and `RxPOS-Hub.zip` (about 10 minutes: GitHub → Actions). Install them on the pharmacy devices.
For a real new version instead, change `"version"` in `package.json` and tag `v1.8.0` (the next number after the last release).

**Where people download them.** Nobody should need the GitHub release page (it stops working for others once the repository is private). The deploy that goes with
a release also puts `RxPOS-Setup.exe` and `RxPOS-Android.apk` in the R2 bucket `rxpos-apps` and checks each by downloading it
again; the site's buttons use `https://api.rxposug.com/api/app/<file>` (`worker/appfiles.ts`, `src/appDownloads.ts`). A test
build (*prerelease*) or *deploy = now* leaves the published files alone. By hand: `npx wrangler r2 object put
rxpos-apps/RxPOS-Setup.exe --remote --file RxPOS-Setup.exe`.

**The installer number (`shell`).** A change to the Windows program itself (`electron/`) or the Android project reaches a
device only with a new installer or APK. For Windows there are two numbers: raise `SHELL` in `electron/updater.cts` and
`WINDOWS_SHELL` in `src/update.ts` by 1 with every such change, but raise `WINDOWS_SHELL_NEEDED` in
`scripts/release-files.mjs` only when the pages can't work on the older installer: **PCs with an older installer then stop
updating by themselves** and say a new installer is needed. For Android raise both `ANDROID_SHELL`s. `unit-escpos` checks
the numbers. Windows is **4** (2: receipt printers on a COM port; 4: no title bar; 3: full screen from the first moment and the
Minimise button) and the pages need **1**: every PC keeps updating by itself, and only a PC that wants those has to
install `RxPOS-Setup.exe` once.

## 6b. Signing the Windows app

Without a signature, Windows SmartScreen says "Windows protected your PC" and "Unknown publisher" when someone installs
RxPOS. The Build RxPOS workflow signs `RxPOS.exe`, the uninstaller, `RxPOS-Setup.exe` and the portable `.exe` once the
secrets below exist, checks every signature, and builds unsigned (as now) while they don't.

**Which option.** Since June 2023 every code-signing key must live on a hardware token or in a cloud HSM, so a plain
`.pfx` file is no longer sold. For a business in Uganda:

| Option | Cost | Works for RxPOS? |
|---|---|---|
| **SSL.com OV certificate + eSigner** (chosen) | $129 a year for the certificate (less per year for 2 to 5 years) + eSigner Tier 1 $20 a month for 20 signings ($180 a year paid yearly). A release uses about 4 signings, so 20 covers about 5 releases a month; the first 30 days are free | Yes: signs in the cloud from GitHub Actions, no USB token. Organisation validation from business registration documents |
| Azure Artifact Signing (formerly Trusted Signing) | $9.99 a month | **Not yet**: open only to organisations in the USA, Canada, the EU, the UK and Australia (and individuals in the USA and Canada) |
| Other OV certificates on a USB token (e.g. Certum, Sectigo resellers) | Often cheaper per year | The key stays on a token plugged into one PC, so GitHub Actions can't sign; every release would be signed by hand |
| EV certificate | Several times the OV price, eSigner EV from $100 a month | Not needed: since 2024 EV no longer skips SmartScreen's reputation check |

Note: an OV signature shows your registered company name instead of "Unknown publisher" straight away, but
SmartScreen may still warn for the first downloads of a new certificate until it builds reputation (usually days to
a few weeks of installs). Keep signing with the same certificate so the reputation carries over.

**Getting it (SSL.com).**
1. Have ready: the company's registration certificate (URSB), its registered address and a phone number listed in a
   public directory or on the registration (SSL.com calls it to confirm), and an ID for the person ordering.
2. On ssl.com buy **OV Code Signing** (Software Integrity → Code Signing → OV). At checkout choose **eSigner cloud
   signing** (not a YubiKey).
3. Complete the validation SSL.com emails you (upload the documents, answer the call). It takes a few working days.
4. When the order is issued, in the SSL.com account open the order → **eSigner** → set a PIN and choose **OTP App**.
   It shows a QR code and the **secret code** under it: save that secret code (it is `ESIGNER_TOTP_SECRET`) and also
   scan the QR code with an authenticator app as a backup.
5. Subscribe to an **eSigner** plan (Tier 1 is enough).
6. Find the **credential ID**: in the order's details ("Signing credentials"), a long id like `8b072e22-7685-...`.

**Adding the secrets.** GitHub → the rxpos repository → Settings → Environments → **production** → Add environment
secret (the Windows build gets secrets only from this environment on `main`):

| Secret | Value |
|---|---|
| `ESIGNER_USERNAME` | the SSL.com account username |
| `ESIGNER_PASSWORD` | the SSL.com account password |
| `ESIGNER_CREDENTIAL_ID` | the credential ID from step 6 |
| `ESIGNER_TOTP_SECRET` | the secret code from step 4 |

Then release as usual (Actions → Build RxPOS → Run workflow with a *release* tag, section 5). Only release runs sign,
so the paid signings aren't used on every push; a release pushed as a bare `v*` tag gets no secrets and stays unsigned.
The log line "Signing with SSL.com eSigner" and the step **Every installer is signed** confirm it. That run also prints
`CodeSignTool-v1.3.0-windows.zip SHA-256: …`: put that value in Settings → Secrets and variables → Actions →
**Variables** → `CODESIGNTOOL_SHA256` so later runs refuse a changed download.

If signing fails (wrong password, no signings left, SSL.com down) the Windows build fails and nothing is released:
fix it, or remove the four secrets to release unsigned. The certificate must be renewed every year (or the term
bought); signed installers stay valid after it expires because each signature is time-stamped.

## 7. Backups and restoring

**Every night at about 01:40 (Uganda)** GitHub Actions (`backup.yml`) downloads the whole cloud (every pharmacy, record, staff
account and chat attachment), encrypts it with the backup passphrase and keeps it for **30 days**:
GitHub → Actions → *Nightly cloud backup* → a run → **Artifacts** → download the `.rxbak` file (inside a zip).
Run one now: Actions → Nightly cloud backup → *Run workflow*. Keep a monthly copy somewhere else too (USB / Drive).

On a PC (with the passphrase from `RxPOS-BACKUP-PASSPHRASE.txt`):

```bash
# what's inside
BACKUP_PASSPHRASE=… node tools/restore.mjs rxpos-backup-2026-10-15.rxbak
# put ONE pharmacy back (e.g. after it was deleted by mistake)
BACKUP_PASSPHRASE=… RXPOS_API=https://api.rxposug.com OWNER_KEY=… node tools/restore.mjs rxpos-backup-2026-10-15.rxbak --restore --tenant mcb-pharma
# put EVERYTHING back (e.g. into a new, empty database)
BACKUP_PASSPHRASE=… RXPOS_API=https://api.rxposug.com OWNER_KEY=… node tools/restore.mjs rxpos-backup-2026-10-15.rxbak --restore
# a manual backup now
OWNER_KEY=… BACKUP_PASSPHRASE=… npm run backup -- backups
```

(On Windows PowerShell set the values first: `$env:BACKUP_PASSPHRASE="…"; $env:OWNER_KEY="…"`.)
Restoring writes rows back exactly as they were; devices pick them up on their next sync.

**Copies the owner console makes (1.59, `worker/ownerbackup.ts`).** Before a pharmacy's data is erased, imported into or deleted
there, its records are copied to R2 (`owner-backups/`), kept 90 days (30 for a deleted pharmacy). Owner console → Copies →
*Put back*. Chat attachments are not in them: for those use the nightly backup.

Each device also keeps its own full copy of its pharmacy, plus daily snapshots: Settings → Backup.

**Off-site copy (recommended).** The 30-day Actions artifact is lost if the GitHub repo or account is lost, so the
nightly job also copies each (already-encrypted) `.rxbak` to a Cloudflare R2 bucket when it is set up. To turn it on:

1. Cloudflare dashboard → R2 → create a bucket (e.g. `rxpos-backups`); turn on **versioning**, and **Object Lock** if
   you want backups that can't be deleted or overwritten for N days.
2. R2 → Manage API tokens → create a token that can **read & write that one bucket**. Note the Access Key ID and Secret.
3. GitHub → repo → Settings → Secrets → Actions, add four repository secrets:
   `R2_ACCOUNT_ID` (your Cloudflare account id), `R2_BUCKET` (the bucket name), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.

Until all four are set, the nightly job just keeps the 30-day artifact and prints a notice — nothing breaks. Once set,
backups land at `s3://<bucket>/rxpos/`.

_Setup checklist (tick as you go):_

- [ ] Cloudflare → R2 → **Create bucket** `rxpos-backups`, versioning on (Object Lock optional).
- [ ] Copy the **Account ID** from the R2 overview page → GitHub secret `R2_ACCOUNT_ID`.
- [ ] R2 → **Manage R2 API Tokens → Create API token**, *Object Read & Write*, scoped to that one bucket.
- [ ] Copy its **Access Key ID** → GitHub secret `R2_ACCESS_KEY_ID`, and **Secret Access Key** (shown once) → `R2_SECRET_ACCESS_KEY`.
- [ ] GitHub secret `R2_BUCKET` = `rxpos-backups`.
- [ ] GitHub secret `ALERT_EMAIL` = your email, so the monitor/watchdog alerts actually send (needs `BREVO_API_KEY` + `BREVO_SENDER_EMAIL` too).
- [ ] Verify: Actions → *Nightly cloud backup* → **Run workflow**, then *Weekly restore drill* → **Run workflow**; the drill's **offsite** job should pass.

(GitHub secrets live at repo → Settings → Secrets and variables → Actions → *New repository secret*. Never paste secret
values into chat or commits — set them straight into GitHub.)

**Weekly restore drill (`restore-drill.yml`, Mondays).** A backup you can't restore isn't a backup, so every Monday
GitHub Actions proves it two ways: (a) it seeds a throwaway local cloud, backs it up, deletes the data and restores it,
checking it comes back exactly — this always runs and never touches production; and (b) when R2 is configured, it
downloads the **real latest** off-site backup, decrypts it with the passphrase and checks it isn't empty (it only reads
it — it never restores into production). If either fails, the workflow goes red. Run it now from Actions → *Weekly
restore drill* → **Run workflow**. You can also check any backup file by hand:

```bash
BACKUP_PASSPHRASE=… node tools/restore.mjs rxpos-backup-2026-10-15.rxbak --verify
```

## 8. Keys: changing them

* **Owner key:** make a new long random value; `npx wrangler secret put OWNER_KEY`; update the key file and the GitHub
  secret (`gh secret set OWNER_KEY < file`). Staff are not affected.
* **Database token:** new token at app.turso.tech → `deploy/setup-turso.ps1` (or `npx wrangler secret put TURSO_AUTH_TOKEN`).
* **Backup passphrase:** `gh secret set BACKUP_PASSPHRASE`; keep the old one to open older backups.
* **A pharmacy's sync key:** owner console → pharmacy → Rotate key. Staff sign-ins keep working.
* **The owner's two-step sign-in (1.59):** Owner account → Two-step sign-in. Phone and recovery codes lost: sign in with the
  master key and switch it off there.
* **Removing a staff member:** owner console or the pharmacy's Users page; they are signed out everywhere at once.

## 9. Domain

When `rxposug.com` (or another domain) is bought in the same Cloudflare account: Pages → rxpos → Custom domains → add
`rxposug.com` and `www.rxposug.com`; Worker → Settings → Domains → add `api.rxposug.com`. Then set `PUBLIC_URL` in
`wrangler.jsonc` and `DEFAULT_CLOUD` in `src/cloud.ts` to the new address, add it to the Google sign-in origins and the
GitHub OAuth callback, deploy and release (devices set up on an old address move to the new one by themselves on their next start: src/store.tsx).
Renewal is yearly: turn on auto-renew in Cloudflare → Domain Registration.

## 9b. Email

* **Receiving:** Cloudflare Email Routing forwards info@rxposug.com to herbjay8@gmail.com (dashboard → rxposug.com → Email → Email Routing).
* **Sending (password codes):** Brevo, domain rxposug.com authenticated (DNS: brevo-code TXT, brevo1/brevo2._domainkey CNAMEs, _dmarc TXT; keep them). Sender "RxPOS" <no-reply@rxposug.com> (vars `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` in wrangler.jsonc). Delivery log: Brevo → Transactional → Logs.

## 9c. Mobile Money: callbacks and reconciliation (worker/payments.ts)

Every payment request is kept in the cloud (`pay_requests`) before MTN or Airtel is asked, with the till's basket.
It is settled three ways: the till's own polling, the network's callback, and a check every 5 minutes (the Worker's
`*/5` cron) of every request still pending. A callback is never believed on its own word: it only makes the cloud ask
the network for that request's status. A payment received with no sale shows on every till of the pharmacy
("received, not recorded"): a person records the sale from the saved basket or marks it handled with a note. One
payment can be linked to only one sale. A request with no answer after 2 days is closed as expired.

Setup, once per merchant account:

- **MTN MoMo**: the API user's callback host must be `api.rxposug.com` (the sandbox user made by
  `deploy/setup-mobile-money.ps1` already is; for live, set "Callback host" to `api.rxposug.com` when the API user is
  created in the MTN MoMo partner portal, or ask MTN to change it). Then set the Worker variable
  `PAY_CALLBACK_BASE = https://api.rxposug.com`. Until it is set, payments are still found by the 5-minute check.
- **Airtel Money**: in the Airtel Africa developer portal → the app → Callback URL, enter
  `https://api.rxposug.com/api/pay/callback/airtel` (each pharmacy's own Airtel app, the same address). Callback
  authentication (hash) can stay off: the cloud asks Airtel itself before trusting a callback.
- Nothing else: the table is created by itself on the first request after a deploy.

## 9d. Free trials and plan renewals (worker/trial.ts, worker/billing.ts)

* **Free trial** (website → "Start 14-day free trial"): the pharmacy gets a 6-digit code by email (Brevo), chooses a
  password, and a new empty pharmacy opens with its first branch and administrator. One trial per email and phone;
  hourly limits. It never touches another pharmacy. The end of a trial only reminds; nothing locks.
* **Renewal** (app → Settings → Online & Mobile Money → Plan and renewals; needs *Manage settings*): the phone is asked to pay the
  plan's price. When MTN or Airtel itself confirms, the invoice (`subscription_invoices`) and the paid-until date
  change together, once, and the owner gets an email. The 5-minute job finishes what a closed app left.
* To switch renewals on: the `BILLING_*` secrets above, a price for each plan (owner console → pharmacy → Plan), and
  for Airtel the Callback URL `https://api.rxposug.com/api/billing/callback/airtel` in that merchant app. MTN's address
  is sent with each request when `PAY_CALLBACK_BASE` is set. If RxPOS's Airtel app is the same app as a pharmacy's, the
  portal takes one address only: leave it, the 5-minute job settles the renewals.

## 10. Limits and health

* Free plans: Cloudflare Workers 100,000 requests/day (a device on the live connection uses about 3,000/day; one with
  the app open but no live connection checks every 5 s, up to ~17,000/day), Turso about 10 million writes/month,
  Workers AI a daily free allowance. For several busy branches move to Workers Paid (US$5/month).
* Health: `https://api.rxposug.com/api/health`. Live logs: `npx wrangler tail`.
  Usage: Cloudflare dashboard → Workers → pharmapos → Metrics; Turso → app.turso.tech → Usage.
  Each pharmacy's share of a day: owner console → Cloud use (`worker/ownerlog.ts`; one request in ten is counted).
* **Uptime monitor** (`worker/uptime.ts`, Worker cron every 5 minutes): checks the database and rxposug.com /
  www.rxposug.com and emails the owner email (owner console → Account) when something breaks, hourly while it stays
  broken, and when it works again. Test email: `POST /api/owner/uptime-test` with the owner key. State is the
  `uptime` row in `owner_config`. It runs on Cloudflare, so it cannot report a full Cloudflare outage
  (watch https://www.cloudflarestatus.com, or add an outside monitor such as Uptime Kuma on another server).

## 10b. How fast sync works (src/sync.ts, src/live.ts, worker/live.ts)

* A change is pushed 0.4 s after it is made (never later than 1.5 s after the first of a burst), straight to
  `api.rxposug.com` (the website only forwards /api, so the apps skip it). The Worker writes it and tells the
  pharmacy's other devices over their live WebSocket (`TenantHub` Durable Object); they pull at once.
* The live line is pinged every 20 s; no answer within 15 s → it is replaced. Coming back to the app, the window
  getting focus or the internet returning reconnects and pulls straight away. Without a live line the app checks
  every 5 s while open, every 60 s in the background.
* Refresh by hand (`src/refresh.tsx`): **Android** pull down from the top of a page; **Windows** F5 / Ctrl+R or
  File → Refresh (sync in place), Ctrl+Shift+R reloads the app; **web** the browser's own refresh. The clock pill in
  the top bar also syncs when clicked.

## 10c. Gemini (worker/gemini.ts, src/ai/)

* **Terms, before switching it on:** the copies of Google's Gemini API terms we could read (archived and preview) don't
  allow use in clinical practice or for medical advice, and let people at Google read what is sent on the unpaid tier.
  Check the current terms, use a paid project for real pharmacies, and decide whether "Check interactions" may be on.
* The key stays in the cloud (or the hub). Every request needs a sign-in; the day's limits are 40 page scans and 150
  questions per pharmacy (`ai_usage_daily`, Uganda's day).
* Models: `GEMINI_SCAN_MODEL`, `GEMINI_OMNIBAR_MODEL`, `GEMINI_DRUG_MODEL` change them without a release: if Google retires
  one, its requests fail and the apps fall back until the variable names another.
* Medicine answers are shared by all pharmacies in `ai_drug_cache` (names only, no patient). `GEMINI_GROUNDING=1` adds
  Google Search with sources; Google's terms don't allow keeping those answers, so they are then never cached.
* Fallbacks: another reader in the cloud, else the scan waits on the device (`src/ai/scans.ts`: 12 scans, 7 days; sealed in the
  apps, memory only on the web) and is read when the internet or the allowance is back. The `?` search falls back to the
  search on the device. A person checks everything read before it goes into stock or a sale.
* A prescription is cropped to the medicines on the device first (`src/ai/CropBox.tsx`); the cloud refuses one that isn't
  marked as cropped, and drops any patient name the AI returns.

## 11. Known quirks

* The owner console's *Export* is too heavy for very large pharmacies (Worker CPU limit, error 1102): use the backup instead.
* If `Documents/rxpos` disappears, clone it again from GitHub (nothing is lost: everything is pushed).
* `package.json` must be saved without a BOM (don't edit it in Windows PowerShell; use an editor or Node).
* Switching the database back to D1: set `"DB_BACKEND": ""` in `wrangler.jsonc` and deploy (D1 holds older data only).
* *Every update file arrives exactly as listed* fails with files that come back as `text/html` (the check prints
  what came back): a Cloudflare location kept the app's page in place of those files. Since 1.21.0's fix a missing
  file is a 404 nothing keeps (`functions/_middleware.js`), so this should not recur; to clear one that was kept,
  Cloudflare → rxposug.com → Caching → Configuration → *Custom Purge* those addresses (or *Purge Everything*: safe,
  the files are only fetched again), then run *Cloud logs* or *Build RxPOS* with deploy *now*.

## 12. Copying a pharmacy from Rxtera

See `tools/rxtera/README.md`. JBM PHARMACY (`rxposug.com/jbm`, pharmacy id `mcb-pharma`) is refreshed **only when
the owner asks** (no schedule): `node tools/rxtera/sync.mjs mcb-pharma <data-folder> --new-only --match-stock` adds
new sales, purchases and expenses and keeps stock equal to Rxtera's non-expired stock; nothing older is edited or
deleted and Rxtera's logo is never copied.
