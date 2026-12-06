# SHM Billing v2.1 — TASK tracker (started 2026-11-07)

One APK + one server for every shop (SaaS). Admin (Telegram bot) only creates the shop + license key.
The owner sets up their own login; employees use the same key + same login. Everything follows the shop's own details.

## Step 1 — Owner setup (first time only, 1 screen)  [x] DONE 2026-11-07
- After the license key: one screen
  - Shop name: auto-filled from the bot (shown, not typed)
  - Mobile number (= login + printed on the bill)
  - Password (twice)
  - Address
  - GSTIN (optional): empty → bills say "BILL", GST section hidden; given → Bill of Supply (composition) by default, Regular GST = one switch in Settings
- "Start billing" → done. Nothing else asked.
- Owner can change profile any time in Settings: shop name, mobile, address, GSTIN, GST type, password.
  GSTIN / GST type changes apply at once everywhere (bill title, GST section, receipts, PDFs). Old bills never change.

## Step 2 — Login for owner + employees  [x] DONE 2026-11-07
- Every phone: license key once → mobile + password (mobile remembered on that phone). Fingerprint optional (APK).
- 6-digit PIN removed everywhere (login, bill cancel → password).
- Each bill saves which phone made it (shown in Bills).
- Device slots per plan: Standard 1 · Pro 2 · Advanced 5. Owner renames / removes phones; admin +1 device / log out all.
- Wrong password: 5 tries per phone → 15 min wait; other phones keep working.
- Forgot password → admin "Reset login" in the bot → owner makes a new password on next open; all phones logged out.

## Step 3 — Same app for every shop  [x] DONE 2026-11-07
- Every screen, bill, receipt, PDF, WhatsApp text uses the shop's own name, address, mobile, initials.
- Remove Sri Sai / furniture leftovers: ॐ on A4 bill (only if the top line says OM), mattress examples, HSN 9403 default,
  furniture help text, mattress test bill.

## Step 4 — Payment with one tap (Razorpay)  [x] DONE 2026-11-07
- My Plan → Pay ₹<plan>: Razorpay window inside the app (phone + website); amount, plan, shop name, mobile pre-filled.
- UPI apps open directly on the phone. After paying: new end date, receipt, banner gone — at once.
- Checked 3 ways (app check, Razorpay signature, webhook); never missed, never counted twice.
- Owner reminders: 5 days before, on the end date, during the 3 extra days.
- Admin: tick webhook event **order.paid** (besides payment_link.paid).
- ₹1 real test payment that only the admin can start from the bot.

## Step 5 — Telegram bot (simple words, few buttons)  [x] DONE 2026-11-07
- 4 buttons always at the bottom: ➕ New Shop · 🏪 Shops · 💰 Payments · ❓ Help
- New Shop: name (same-name check → "This shop already exists" [Open it] [Use another name]) → plan → key + forward message
- Shops: status marks ✅ paid · ⏰ ends soon · 🔴 not paid; type any part of a name to search
- Shop card (6): ✅ Mark Paid · 🔄 Change Plan · 🔑 Show Key · 📱 Devices · 🔓 Reset Login · ⏸ Pause / ▶️ Resume
- Payments: this month Paid / Due in 7 days / Not paid with amounts, Expected vs Collected %, tap shop → last 6 payments, 📄 Excel
- Auto messages: 💰 on every payment; 9 AM daily due / not-paid list

## Step 6 — Test, then go live  [~] all done except the ₹1 real payment with the admin
- Update all suites + new checks (login, 2 phones same second, setup, payment, bot)
- Emulator screenshots (owner + employee phone)
- Test site → ₹1 real payment with admin → APK 2.1 (installs over 2.0)

## Notes
- v2.0 (license keys, plans, per-shop tables, bot v1, Razorpay Payment Links) = PLAN-LICENSE-PRICING.md (DONE, live on test site).
- Razorpay LIVE keys are on the test site server config (real money). Webhook URL: https://billing.testing.shmtechnologies.com/api/rzp.php

## Status 2026-11-07
- Tests: 9 suites pass (license_test 108, security 197, e2e 43, buttons 58, products 44, print 53, GST 79, GST bills 33, Apache 26).
- Emulator (debug APK): key → one setup screen → home → My Plan (Pay ₹699) → lock → login with remembered mobile. Screens in tests/apk/shots/v21-*.
- Test site billing.testing.shmtechnologies.com = v2.1 (backup shm-backups/before-v21-20261107-0605.sql). Live checks 46/46.
  Real Razorpay window opened there with ₹499 pre-filled (shots/v21/razorpay-window.png); temp shop removed. No money taken.
- Sri Sai (shop #1) will ask for mobile + password on the next open (old PIN gone).
- APK 2.1 = SHM-Billing-v2.1.apk (project + Desktop), installs over 2.0/1.1.
- WAITING (admin): tick webhook event order.paid in Razorpay; do the ₹1 test from the bot (❓ Help → 🧪 ₹1 test payment).

## Step 7 — AutoPay + GST on bills in Pro  [x] DONE 2026-11-07
- GST on bills (Tax Invoice) moved from Advanced to Pro.
- AutoPay = Razorpay Subscriptions: My Plan → Turn on AutoPay → approve once (UPI AutoPay / card) → plan price taken every month from the day the paid month ends.
  Razorpay first takes ~₹5 to check the mandate (shown in the card). Webhook subscription.* → month added, failed → alert + "pay now" banner,
  admin plan change → old AutoPay stopped, owner asked to approve the new amount. Bot shows 🔁 AutoPay per shop + count in Payments + Excel column.
- Razorpay plan "SHM Billing Standard ₹499" exists (kv rzp_plan_standard_499); Pro / Advanced plans are made on first use.
- Tests: 10 suites, 697 checks (license_test 126, fresh_shop_test 38 incl. GSTIN + GST % changes on the very next bill, old bills unchanged).
- Live: real AutoPay window opened on the test site (₹5 mandate check), test subscription cancelled, temp shop removed.
- WAITING (admin): tick webhook events subscription.authenticated, subscription.activated, subscription.charged, subscription.pending,
  subscription.halted, subscription.cancelled, order.paid; real ₹1 test + one real AutoPay approval on a phone.

## Step 8 — Security testing + fixes  [x] DONE 2026-11-09
- Independent code review (no Critical/High) + new attack suite tests/attack_v2_test.py (65 checks) + read-only probes of the live site (nothing leaks, TLS 1.3).
- Fixed: login reset now needs a one-time 6-digit code that only the admin gets in Telegram (ex-staff can't take over);
  an old cheaper payment window can't pay for a dearer plan (admin alerted); AutoPay only forgotten after Razorpay confirms the stop,
  late charges from a stopped AutoPay still credited; pay/verify needs Razorpay "captured"; bot checks the admin PERSON too; "Mark Paid"
  works once per tap; key guessing limited per IPv6 /64; plan requests max 1 per 10 min; backups have no password hashes;
  payment page never uses the visitor's Host header; webhook ignores odd data; Settings "next bill number" change crash (old v1 bug).
- Android 2.2: phone features blocked while the Razorpay window is open; browser fallback links https only.
- Live: deployed + key_secret in server config; 46/46 live checks. Tests: 11 suites, 765 checks.
- NOTE: Sri Sai (test site) needs a reset code: bot → Shops → Sri Sai → 🔓 Reset Login.

## Step 9 — Fix everything from the correctness review → bulletproof v2.3 (started 2026-11-09)
Smart idea behind each fix in brackets.
- [x] 9.1 AutoPay never depends on one webhook [the server also asks Razorpay "which invoices are paid?" — on My Plan open, on app open when the plan is near/over its end, and every morning; same "never twice" rule]
- [x] 9.2 AutoPay can't double-charge or drift [charge on the LAST paid day early morning; each shop keeps a fixed "billing day"; with AutoPay on: no Pay button, no "pay" banner, no pay reminders — instead "AutoPay pays on 7 Dec"; one-tap Pay refused while AutoPay is on and the plan is still active]
- [x] 9.3 New-server guide + config sample for v2.1 + bot "🩺 Health" [bot checks every setting, Telegram webhook, Razorpay keys, last webhook time, key secret, site address]
- [x] 9.4 No logout in the middle of a payment [auto-lock waits while a payment is open; phone keeps its own lock time]
- [x] 9.5 GST follows the shop type [composition: CMP-08/GSTR-4, no tax invoices (server-side); regular: tax invoices, sales split + HSN + purchases, no composition returns/limit/reminders; state from the GSTIN]
- [x] 9.6 Receipts say "AutoPay" (not "Free month") + SHM Technologies seller name / address / GSTIN on receipts (from config)
- [x] 9.7 Upgrade card always names the right plan [plan list loaded at app start; fallback fixed]
- [x] 9.8 Telegram lists never too long [top items + "…and N more" + Excel; long-unpaid shops (60+ days) moved to their own line; message cut safely at 4000]
- [x] 9.9 Devices never strand the owner [web gets its own install id; full plan → "replace the oldest device" with mobile + password; plan downgrade keeps the most-used phones]
- [x] 9.10 Telegram never slows or blocks the app [messages sent after the answer goes back; plan requests also listed in the bot home]
- [x] 9.11 Upgrade script order fixed; old v1 owners get a reset code automatically (sent to the admin)
- [x] 9.12 Small: edited cart after a failed save makes a new bill; payment window failure frees printer/scan; daily reminder reads before it writes; server timer (cron) if Hostinger allows; backup streams rows; FAQ "PIN" text; month-end / leap-year date tests
- [x] 9.13 Terms, Privacy, Refund, Contact pages (linked from the key screen + My Plan) — business details to be filled by admin
- [x] 9.14 Full tests + emulator + deploy test site + signed APK 2.3 on Desktop

**Step 9 progress (2026-11-09):** 9.1–9.13 done locally. Extra fixes found while testing: phone "last used" now updates while the phone is really used (at most once an hour), so a smaller plan keeps the right phones; a menu tap made right after login is no longer bounced back to New Bill; long 3-inch receipts get 6 mm spare paper so the last line never spills onto a second strip; any config value still saying `PUT-` counts as empty. New: `api/legal.php` (Terms / Privacy / Refund / Contact, details from the config), `api/cron-daily.php` (server timer, CLI only), bot ❓ Help → 🩺 Health. Tests: 11 suites, 779 checks + Apache 31, all passing.

**9.14 done (2026-11-09):** test site backed up (shm-backups/before-v23-20261109-0515.sql + files-before-v23.tgz), deployed, migrate-v21 run on live (billing day added), live_check 55/55, bot 🩺 Health all ✅ on live. APK 2.3 (versionCode 6, same signing key a7f4159e…) = SHM-Billing-v2.3.apk in project + Desktop; emulator (Android 15): key screen → Terms page → Back returns to the app (native fix), key + mobile/password login, My Plan, legal links. Screenshots in shots/v23/.
**Still needs the admin:** business details for the Terms/Contact page + receipts (seller_address, seller_email, support_phone, seller_gstin in the server config); real ₹1 payment + real AutoPay approval on a phone; rotate the bot token; delete Downloads/rzp-key.csv.
**2026-11-09:** admin said no morning Telegram reminder → removed (daily check now only asks Razorpay about AutoPay shops; no cron needed).

**Server cleaned 2026-11-09** (backup shm-backups/before-clean-20261109-0537.sql + uploads-before-clean.tgz + shm-config-before-clean.php): Sri Sai kept (plan, settings, owner login) but test bills, customers, demo products + photos, logs and all phones removed; next bill no = 1. Test shop "Billing_shop" (#2) removed. Contact details from shmtechnologies.com in the server config (seller_* + support_phone). **₹1 real-money test:** shop #6 "SHM Test Shop" (Standard, ends today), config `test_price => [6 => 1]` → Pay and AutoPay both ₹1. After the test: remove the test_price line and the test shop.

**💲 Prices from the bot (2026-11-09, LIVE test site):** ❓ Help → 💲 Prices → tap a plan → type the new price → ✅ Yes. Saved as kv price_<plan>; app, Pay, AutoPay, Terms page and bot use it at once (no new APK). AutoPay shops on that plan are stopped and asked to approve the new amount once. History under "Last changes". The config `test_price` line was removed from the live server (the bot now controls prices). Tests 797 checks.

**Final clean 2026-11-09** (backup shm-backups/before-final-clean-20261109-0851.sql): ₹1 test passed (Razorpay pay_Ty0njfSXTJCF4e captured, receipt SHM-R-00008, bot showed it); test shop #6 removed, its unapproved AutoPay cancelled at Razorpay; Standard back to ₹499. Server now has only Sri Sai (no bills/products/devices/payments). live_check 54/54, Health all ✅. Client APK = SHM-Billing-v2.4.apk (versionCode 7). Not tested with real money: AutoPay (₹1 AutoPay test skipped by admin).

## Step 10 — Owner picks the plan + 18% GST + billing changes (agreed 2026-11-11, BUILT + LIVE 2026-11-11)

### 10.1 Owner chooses their own plan (admin does not)
- [x] Bot ➕ New Shop = shop name only → license key (no plan step, no free first month)
- [x] Owner: key → mobile + password + address → **"Pick your plan" screen** (Standard / Pro / Advanced)
- [x] App is **locked until the first payment** (only the Pick-your-plan screen works)
- [x] The month starts **on the day they pay** (e.g. account made 1 Nov, paid 8 Nov → plan 8 Nov–7 Dec, next payment 8 Dec); days before the first payment are not counted
- [x] Bot shop card / Payments show "waiting for first payment" shops

### 10.2 18% GST on plan prices
- [x] Plan cards keep showing ₹499 / ₹699 / ₹999 with a small "+ 18% GST"
- [x] Tapping a plan shows: price + GST 18% = total, **exact paise** (₹499 + ₹89.82 = ₹588.82 · ₹699 + ₹125.82 = ₹824.82 · ₹999 + ₹179.82 = ₹1,178.82)
- [x] Pay and AutoPay charge the total (incl. GST)
- [x] Receipt = tax invoice: SHM Technologies GSTIN, taxable value, CGST 9% + SGST 9% (same state, AP 37) or IGST 18% (other state)
- [x] `seller_gstin` = 37AGAFS3120R1ZN in the server config (SHM Technologies)
- [x] Bot 💲 Prices: the admin still sets the base price; GST is added on top
- [x] Tests + deploy + check on phone

### 10.3 Owner types the price on every bill
- [x] Add product = photo, name, category (HSN optional) — **no price**
- [x] Bill: every item has an **empty price box**; the owner types the price each time (no number filled in)
- [x] Server saves the typed price on that bill (old bills unchanged; reports/GST already use the bill's own prices)

### 10.4 "Pay later" customers (credit, paid at month end)
- [x] Bill payment: **[Cash] [UPI] [Pay later]**
- [x] Customer name box suggests old customers while typing ("har" → Hari Prasad · 98480 12345), small scroll box with 4–5 rows, tap = name + mobile filled
- [x] New **Pay later** screen (More): who owes how much (biggest first) + total; tap a customer → unpaid bills; **Received money** (full or part, Cash/UPI); **WhatsApp reminder** with the amount
- [x] Reports: Cash/UPI stay true; Pay later shown as "Due" until paid

### 10.5 No bill without details
- [x] Customer **name + mobile** and a **price for every item** are required before saving / printing — for Cash, UPI and Pay later (checked on the phone AND on the server)

### 10.6 Clear file names
- [x] Bill PDF: bill no + customer name + date, e.g. `Bill-12-Hari-Prasad-11-Nov-2026.pdf`
- [x] GST / CA files: shop name + return + period, e.g. `SRI-SAI-HOME-NEEDS-CMP-08-Q3-2026-27.pdf`, `SRI-SAI-HOME-NEEDS-CA-Pack-Nov-2026.xlsx`

### Order: 10.5 → 10.3 → 10.4 → 10.6 → 10.1 → 10.2 · backup + all tests before each deploy · no new APK needed

**Step 10 done (2026-11-11, LIVE):** migrate-v22 on live (first_paid, payments.gst_paise, bills.paid_by 'Later', dues_payments). Backup before: shm-backups/before-v22-20261111-0542.sql + files-before-v22.tgz + shm-config-before-v22.php. Tests: 12 suites (new dues_test 27) all passing — security 210, license 168. Local test DB now on port 3317 (3307 = SHM FRS MySQL). No new APK needed (all server-side). Not checked with real money yet: a ₹588.82 payment and a GST AutoPay.

## Step 11 — Unlimited phones + red numbers on the menu  [x] DONE + LIVE 2026-11-11
- [x] No phone limit on any plan (Standard / Pro / Advanced). Removed: plan phone counts, "replace oldest phone" on the key screen, bot "Allow 1 more phone", phones logged out on a smaller plan
- [x] Owner sees how many phones are logged in (More → Phone app & devices shows the count; My Plan "Phones logged in N · see / remove") and removes any one (logged out at once). Bot shop card: "📲 Phones: N"
- [x] Small red numbers (new route `GET badges`): **Pay later** = customers who owe · **GST** = returns to file now (composition, this FY) · **My Plan** = 1 when a payment is waiting (≤ 7 days left without AutoPay, payment due, AutoPay failed) · phone **More** = Pay later + My Plan. Refresh on login, screen change (max every 20 s), 1 s after any save, every 3 min
- [x] Tests: license_test [7] rewritten (170), dues_test +15 (42), all 13 suites pass. Live backup: shm-backups/before-badges-20261111-0902.sql + files-before-badges-*.tgz. live_check 56/56 (its device removed after). No new APK needed
- Note: one key can now be used on any number of phones. If a key leaks, the owner removes the strange phones; the admin makes a new key in the bot (🔁 Make a new key)

## Step 12 — Simpler My Plan, Pay later number, fast products, cleaner Settings  [x] DONE + LIVE 2026-11-11
- [x] Sri Sai back to "new" (first_paid 0): it was made before "owner picks the plan", so it showed Standard. Next open = Pick your plan + pay
- [x] My Plan: only "₹499 + GST · a month" + **Pay now** (Razorpay window shows the total with 18% GST). Removed: Questions, How monthly payment works, License card, "You pay ₹X", amounts on Pay buttons / banner / AutoPay card. Kept: Compare plans (+ GST), Payment history + receipts, Terms/Refund links (Razorpay needs them)
- [x] Pay later red number = only customers with a NEW Pay later bill since the owner last opened Pay later (kv dues_seen_<shop>, same on every phone)
- [x] Product save fast: photo made ~800 px on the phone before upload (9.7 MB camera photo → saved in ~1 s on live; before it was refused over 5 MB), no reload of all products after save
- [x] Delete product (2 taps: "Tap again to delete"); old bills keep the name/price (bill_items.product_id set NULL). Hide still there
- [x] "Shop details & bill" (Settings): no Lock card; on phones no Phone app & devices / Backup (they are in More). Computer keeps them (no More screen there)
- [x] Tests: 13/13 suites (dues 46, products 45). Live phone-size end-to-end on a temporary live shop (deleted after). Emulator not usable today (Android System UI kept freezing). Backup: shm-backups/before-v24-20261111-0955.sql + files tgz. No new APK needed

## Step 13 — Owner feedback fixes  [x] DONE + LIVE 2026-11-11
- [x] Turn on AutoPay / Pay now said "Something went wrong": the button passed the tap event as the plan → server error (pay.php:222). Fixed both buttons + server ignores a non-text plan
- [x] Bill items: ✕ remove button on every item; − / + / ✕ no longer lose the tap when the keyboard is open (mousedown preventDefault)
- [x] Bills list on phone: card fits (amount inside), phone name short ("RMX3771")
- [x] GST on bills: "The price you type on the bill… Has no GST (added on top) / Already has GST (customer pays the same price)"
- [x] Sri Sai: Advanced, active till 2026-12-10 for owner testing (no payment) — set back to "Pick your plan" when testing is done
- [x] New tests/phone_ui_test.py (13) in run_all → 14/14 suites
- [x] 2026-11-12 fix: AutoPay ON + owner pays once for ANOTHER plan → the old plan's AutoPay is now stopped (before: it kept charging the old amount and moved the shop back). App asks to turn AutoPay on again; plan sheet warns. license_test 171. LIVE. Also live: Advanced price ₹1 (test) + Sri Sai end date set to 12 Nov for the ₹1.18 AutoPay test — set Advanced back to ₹999 in the bot after testing
- [x] 2026-11-12: Sri Sai set back to NEW (no plan, first_paid=0, Pick your plan screen). Unfinished AutoPay sub_Tz8SgZGGlCAG9T (0 paid) cancelled at Razorpay. Bills/products/phones kept. Backup: shm-backups/before-srisai-new-20261112-0443.sql
- [x] 2026-11-12: Advanced test price ₹1 → ₹10 (₹11.80; ₹1 failed AutoPay: Razorpay ₹5 check > ₹1.18 mandate). Sri Sai pending AutoPay stopped. New test shop **Jai Shop** id 8, key BBEA-UK9H-28UL (new, picks plan). Set Advanced back to ₹999 after testing
- [x] 2026-11-12: Jai Shop AutoPay test PASSED (₹11.80 pay_Tz96uiqUvGVdEU, sub_Tz96dwQoVXSYK9 active, Advanced till 11 Dec, next charge 12 Dec). Refunded in full: rfnd_Tz99pGuHNEixi2. AutoPay still ON (next ₹11.80 on 12 Dec) unless stopped
- [x] 2026-11-12: tests done → Jai AutoPay cancelled at Razorpay, Sri Sai ₹1.18 refunded (rfnd_Tz9HGi2LnUNn1E), Advanced back to ₹999 (₹1,178.82). Both shops: Advanced till 11 Dec, no AutoPay
- [x] 2026-11-12 HANDOVER CLEAN: Jai Shop deleted (its unapproved AutoPay sub_Tz9J6ahDarJsQj cancelled, 0 paid). Sri Sai wiped (bills, products, customers, logins, phones, test payments) → NEW, owner creates login + picks plan. NEW KEY DVXQ-FEJA-U9HW (old 4V9W key dead). Backups: shm-backups/before-handover-20261112-0533.sql + uploads-before-handover-*.tgz. Only shop left: #1 Sri Sai

## Demo Shop for showing clients  [x] LIVE 2026-11-16
- Shop #9 "Demo Shop" · Advanced · paid till 2027-11-16 (no payment record) · key SKP8-6KZX-QKRT · login 9999912345 / Demo@1234
- 14 furniture products with photos, 16 bills over the last 30 days (Cash / UPI / 3 Pay later, Anil Varma part-paid ₹20,000), sample GSTIN 37ABCDE1234F1Z5 (composition). Made by .dev/mk_demo_live.php + .dev/fill_demo_live.py. Backup before: shm-backups/before-demo-shop-20261116-0544.sql

## Step 14 — Custom Bill  [x] DONE + LIVE 2026-11-17
- [x] "📝 Custom Bill" button on New Bill (all plans). Form: customer name (old customers suggested) + phone, date (today, editable back to 1 year, not future, not a filed GST period), product rows (typed name + price; − 1 + shows once a name is typed; ✕; "+ Another product"), Total, Advance (required, > 0, ≤ total) Cash/UPI, Balance due, Generate Bill
- [x] Saved as a normal bill (same number series, GST setting, PDF/print/WhatsApp) with bills.kind='custom', advance, advance_by; paid_by='Later' so the balance (total − advance) is in Pay later; cancel removes it
- [x] Bills totals/reports: advance counts as Cash/UPI, only the balance as Pay later. Bill/receipt/thermal print show Advance paid + BALANCE DUE. List pill "Custom"
- [x] migrate-v23.php (adds 3 empty columns to every shop's bills; old bills unchanged). Live: Sri Sai plan/payment/data checked identical before/after. Backup shm-backups/before-custom-bill-20261117-0518.sql + files tgz
- [x] tests/custom_bill_test.py (37) in run_all → 15 suites. Live check on a temporary shop (#10, deleted). Screenshots: shots/custom-bill/. No new APK
- Receipt: "HSN -" no longer printed when a product has no HSN

## Step 15 — Sl. No. + advance optional + Sri Sai bill-book details  [x] DONE + LIVE 2026-11-19
- [x] "🔢 Sl. No. (optional)" box right below Customer name on New Bill and Custom Bill (shop's own bill-book number, up to 20 letters/numbers/-/). Saved in bills.sl_no (migrate-v24.php, empty for old bills)
- [x] A4 bill: Sl. No. in RED + our automatic number now labelled "Bill No."; receipt preview: Sl. No. red; thermal printer: Sl. No. big + bold (black-only printers); Bills list shows "Sl …" in red; search + Excel include Sl. No.
- [x] Custom Bill: Advance optional (empty/0 → whole total goes to Pay later; "Advance paid" row hidden, paid-by says Pay later)
- [x] Live Sri Sai: address "D.No.6-107/1C, Chandrampalem Junction, Madhurawada, Visakhapatnam - 530 048.", Cell 8341651860 + 9701497974 (from the bill book photo); 2 bills removed, next bill No. 1. Plan Standard paid till 15 Dec, login, 4 phones, customer kept
- [x] Tests: custom_bill_test 48, all 15 suites pass; live_check 46/46. Backup shm-backups/before-slno-20261119-1009.sql + files-before-slno-*.tgz. No new APK
- [x] 2026-11-19 (2nd change, LIVE): Sl. No. is THE bill number — typed by hand on every New Bill + Custom Bill (REQUIRED, no auto-fill). Our internal bill_no hidden from owners/customers: A4, receipt, thermal, PDF/file name, WhatsApp text, bill titles, cancel, Bills list, Pay later, reports "biggest bill", GST B2B + CA pack Sales register + Bills Excel all show Sl. No. (old bills without one show their old number). Settings "Next bill number" hidden. Duplicate Sl. No. allowed. Tests: helpers type Sl. No. = next internal number; all 15 suites pass (custom_bill 50). Backup before-slno2-20261119-1125.sql

## Step 16 — Play Store bundle v2.6  [x] BUILT 2026-11-22
- [x] targetSdk/compileSdk 35 → 36 (Play requirement), versionCode 9, versionName 1.0.0 (was 2.6, changed for Play). Signed with the same release key (SHA-256 A7:F4:15:9E…). Files: SHM-Billing-1.0.0.aab + -mapping.txt (+ Desktop copies), SHM-Billing-1.0.0.apk (upload to Play for crash reports). Smoke test on Android 15 emulator: installs, opens the license screen, no crash. No code changes besides the version/target
- [x] Play review shop on live: #11 "Play Review Shop", Advanced paid till 2027-11-22, key AG3Z-4C2D-WGAJ, login 9000012345 / PlayReview@2026, 3 sample products. Only for Google reviewers; delete after approval if wanted
- [x] 2026-11-23 Play Store assets: Desktop/SHM Billing Play Store Assets (icon-512, feature-graphic-1024x500, screenshot-1..8 1080x1920, store-listing-text.txt). Made from LOCAL demo shop #301 'Sri Lakshmi Furniture' (key FL3G-UEXZ-WC3N, 9876543210 / Demo@12345); scripts .dev/play_demo_shop.py, play_raw_shots.py, play_assets.py
- [x] 2026-11-23: phone app name → "SHM Bill : Sri Sai Home Needs" (strings.xml app_name); AAB rebuilt same version 1.0.0 / code 9, copied to Desktop + Desktop/SHM Billing Play Store Assets (with new mapping.txt)
