# SHM Billing — how to test (laptop, live website, Android app)

## 1. On this laptop (before every upload)
1. Start the local server: `bash dev/start-server.sh`
2. Run everything: `python tests/run_all.py`
   - e2e 45 · buttons 56 · products 44 · print 53 · GST 79 · security 218 · Apache rules 26 (last run 2026-10-08: all passed)
   - It resets the demo data at the end.
3. Build the upload: `python deploy/build.py` → `deploy/shm-billing-upload.zip` (no config, no .git, no tests inside).

These suites write test bills into the database, so they run **only on the laptop**, never on the shop's live site.

## 2. On the live Hostinger website (after upload)
`python tests/live_check.py https://<shop-address>/`
- Checks https, security headers, that private files (config, database file, .git, logs) cannot be downloaded,
  that the API refuses strangers, and (if you type the owner PIN) that every screen loads.
- **Read-only**: it never creates or changes bills, so it is safe on real shop data.

## 3. Android app (`SHM-Billing.apk`)
Real phone: install the APK → scan the QR from the shop computer (Settings → Phone app & devices) → then check:

| # | Check | Expected |
|---|---|---|
| 1 | Connect by QR, PIN login | opens New Bill |
| 2 | Tap products, −/+ qty, Cash/UPI, Print Bill | Bill saved, number continues |
| 3 | WhatsApp on a bill | WhatsApp opens with Bill-N.pdf |
| 4 | A4 PDF / Print | PDF opens / Android print screen |
| 5 | Bluetooth printer (More → Receipt printer) | printer found, test receipt prints |
| 6 | Scan button on a real product barcode | item added to bill |
| 7 | Add product with Camera photo + barcode | saved with photo |
| 8 | Bills, Reports, Download Excel | totals match the computer |
| 9 | GST: Mark as filed, Business report, Send to CA | files shared |
| 10 | Purchases: add bill with photo | 📎 shows in the list |
| 11 | Fingerprint on → Lock now → touch sensor | unlocks |
| 12 | Leave app 2+ min | asks PIN / fingerprint again |
| 13 | Phone app & devices → Remove an old phone | that phone is logged out |
| 14 | Staff PIN login | only Bill / Bills / Lock |
| 15 | Turn internet off, save a bill, turn on, Try again | bill saved, nothing lost |
| 16 | Phone Back button | goes back screen by screen, then home |

### Emulator tools (debug build only, `tests/apk/`)
- Emulator: AVD `Pixel6_API34` (if it crashes with "WHPX exit code 4", start it with `-no-snapshot -gpu swiftshader_indirect`).
- Build: `android/` with Gradle 8.11.1 + Android Studio's Java; debug APK = `android/app/build/outputs/apk/debug/app-debug.apk`.
- `bash tests/apk/fwd.sh` → connects to the app's page; `python tests/apk/cdp.py "<js>"` runs JavaScript in it;
  `python tests/apk/tap.py "<css selector>" [text]` taps a button for real; `bash tests/apk/shot.sh name` saves a screenshot.
- The emulator reaches the laptop at `http://10.0.2.2:8090` (plain http is allowed only for this test address).

### Signing
Release APK is signed with the SHM Billing key (CN=SHM Billing, SHA-256 `a7f4159e…94c8`).
Key + passwords backup: `Documents/SHM-Billing-Signing-Key-Backup`. **Every future update must be signed with this same key**, or phones will refuse to update.
