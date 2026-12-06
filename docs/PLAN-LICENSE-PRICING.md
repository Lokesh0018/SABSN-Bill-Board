# SHM Billing: License key + plans + monthly payment (PLAN, not built yet)

Written 2026-11-06. **BUILT the same day** (v2.0) — status below.

## STATUS (2026-11-06)
- DONE: license keys, one table set per shop (s1_, s2_ …), device limits, 3 plans + locked features, grace 3 days → read-only, paused shops,
  My Plan screen (plan cards, pay, receipts, FAQ), plan banner, Telegram admin bot @shm_billing_bot (only chat 688777422), Razorpay code (Payment Links + webhook + return page),
  APK 2.0 (`SHM-Billing-v2.0.apk`, same signing key as 1.1, opens the server directly, no address screen).
- Tests: 9 suites, 630 checks pass (new `tests/license_test.py` = 103). Emulator: key → PIN → My Plan checked.
- LIVE on the test site https://billing.testing.shmtechnologies.com — Sri Sai = shop #1, Advanced, valid till 06 Dec 2026, key in `.dev/live-keys.txt`.
  Backup before the move: `domains/testing.shmtechnologies.com/shm-backups/before-v2-20261106-1010.sql` (+ uploads .tgz, old config copy).
  Telegram webhook → `api/tg.php` (secret in `.dev/live-tg-secret.txt` and the server config).
- LEFT: Razorpay test keys → put `rzp_key_id`, `rzp_key_secret`, `rzp_webhook_secret` in the server config; in the Razorpay dashboard add webhook
  `https://billing.testing.shmtechnologies.com/api/rzp.php` with event `payment_link.paid`. Then test one ₹ payment in Test mode.
- Prices are charged as shown (₹499/699/999 total). GST on top not added (decide after GST registration).


## 1. What changes, in one picture

```
Admin (you) on Telegram              Shop owner's phone (APK)                 Hostinger server (one database)
-------------------------            ------------------------                 -------------------------------
/new → shop name → owner phone   →   bot sends key  SHM-7K2P-9QXM-4TDA
→ pick Standard / Pro / Advanced     owner installs APK → "Enter license key"  → key checked, shop found
→ key created                        → sets 6-digit PIN → normal app opens       → every bill/product saved
                                                                                  with that shop's ID only
End of month:                        "My Plan" → Pay ₹699 (Razorpay)          → Razorpay confirms payment
bot: "Sri Sai paid ₹699, valid       → receipt shown, valid till next month      → license +1 month
till 6 Dec"                                                                       → Telegram message to you
```

## 2. Plans (myBillBook-style cards, monthly pay only)

Proposed split of the features the app already has. You can move any line.

| | **Standard ₹499/mo** | **Pro ₹699/mo** (Most Popular) | **Advanced ₹999/mo** |
|---|---|---|---|
| New Bill, Bills, Products, Customers | ✓ | ✓ | ✓ |
| A4 bill + 3-inch receipt print, PDF, share | ✓ | ✓ | ✓ |
| Bills history + Excel download | ✓ | ✓ | ✓ |
| Basic reports (today, month, Cash/UPI) | ✓ | ✓ | ✓ |
| Phones/PCs that can log in | 1 | 2 | 5 |
| Barcode scan + Excel product import + bulk photos | – | ✓ | ✓ |
| Full reports (trends, top products, best day, customers) | – | ✓ | ✓ |
| GST section (CMP-08, GSTR-4, HSN, filing reminders) | – | ✓ | ✓ |
| GST on bills (Tax Invoice, CGST/SGST/IGST) | – | – | ✓ |
| Purchases + "Send to CA" pack + business report PDF | – | – | ✓ |
| Full backup download | – | – | ✓ |
| Priority support | – | – | ✓ |

If a Standard shop taps a Pro feature, it shows a small "Available in Pro, upgrade" card, not an error.

## 3. New "My Plan" section in the app (easy for any shop owner)

One new menu item, **My Plan**, between Reports and Settings. Top to bottom:

1. **Plan card**: "Pro plan · Active · valid till 6 Dec 2026", with a bar showing days left (green → orange → red).
2. **Big Pay button**: "Pay ₹699 for next month". Razorpay opens inside the app (UPI / card / net banking).
3. **How it works**: 3 steps with icons. Pay → instant confirmation → next month added. No calls needed.
4. **Compare plans**: 3 cards like myBillBook (crown icon, "Most Popular" badge on Pro, feature ticks). The current plan is marked "Your plan". Others say "Ask admin to switch" (the admin changes plans in the Telegram bot).
5. **Payment history**: date, amount, Razorpay ID, Download receipt (PDF).
6. **License details**: shop name, key (masked SHM-7K2P-••••-4TDA), devices used 1 of 2.
7. **FAQ**: 5 short questions. What happens if I don't pay? Is my data safe? Can I change plan? Can I use 2 phones? Who do I call?

Reminders: the home screen shows a banner 5 days before the end date, and the phone gets a notification (the APK already has a reminder worker for GST).

## 4. What happens when the plan ends (recommended)

- **Days 1–3 after the end date**: works normally, with a red "Pay now" banner.
- **After that**: **read-only**. Old bills can still be seen, printed and downloaded, but no new bills until payment. Data is **never deleted**.
- **Blocked by admin** (bot /block): app shows "Contact SHM Technologies" and nothing else.
- **Fresh install, or no key**: only the "Enter license key" screen. Nothing else opens.

## 5. Telegram admin bot (@shm_billing_bot)

Runs on the same Hostinger server (PHP webhook), so no extra server. It **only answers your chat ID** and ignores everyone else.

- `/new`: shop name → owner phone → pick plan (3 buttons) → start date / first month paid? → key sent
- `/shops`: list with plan, valid till, paid / due
- `/shop <name>`: details + buttons: Change plan · Add 1 month (cash paid) · Block · Unblock · New key · Reset devices
- `/due`: shops ending in the next 7 days
- Automatic messages: "Sri Sai Home Needs paid ₹699 · valid till 6 Dec", "3 shops expire tomorrow", daily 9 AM summary

## 6. Razorpay

- The money goes to **your Razorpay account**. The amount is always the shop's assigned plan price, and the **server decides it, not the phone**, so nobody can change the amount.
- Flow: server creates an order → Razorpay checkout in the APK → server checks Razorpay's signature → Razorpay webhook confirms again → license +1 month → receipt + Telegram message.
- First build and test in **Razorpay Test mode** (fake money). Switch to Live keys only after you OK it.
- Needed from you: Key ID + Key Secret (test first), and later the live keys + webhook secret.
- Later option: UPI Autopay (Razorpay Subscriptions), so it charges itself every month. Not in the first version.

## 7. Keeping each shop's data separate (the important part)

- One Hostinger database. New tables: `shops`, `licenses`, `payments`, `plan_features`.
- **Every existing table** (products, customers, bills, bill_items, purchases, gst_filings, settings, users, devices, audit_log) gets a `shop_id`. Every query in the server code is changed to filter by the logged-in shop. Bill numbers start at 1 **per shop**, and barcodes / phone numbers are unique **per shop**.
- Uploaded photos go into a separate folder per shop.
- New security tests: shop A tries to read, change or print shop B's bills, products, photos and reports → all must fail. This runs along with the 8 existing test suites (527 checks).
- Sri Sai Home Needs' current data becomes **shop #1**, after a full backup.
- The bot token, Razorpay secret and database password stay in the private config file outside the website folder. They are never put in the APK or the zip.

## 8. APK changes (v2.0)

- The "type your shop address" screen is replaced by **"Enter license key"**. The server address is built into the app.
- The key is checked online. The phone is registered as a device (counted against the plan limit).
- After that, the same PIN + fingerprint login as today.
- Razorpay checkout runs inside the app, and the receipt PDF uses the existing PDF/share code.

## 9. Build order

0. Put the project in git (right now the laptop is the only copy) and back up the live test database.
1. Database: shops, licenses, payments + shop_id everywhere + move Sri Sai to shop #1.
2. Server: license check, plan limits, read-only lock, device limit.
3. Telegram bot (webhook on Hostinger, your chat ID only).
4. My Plan screen + pricing cards + FAQ + upgrade cards (web + APK, same look as the app).
5. Razorpay in Test mode: pay, verify, webhook, receipt, Telegram message.
6. APK v2.0: license key screen, built-in server address, Razorpay.
7. Tests: all old suites + new cross-shop isolation + license + payment tests, plus an emulator run with 2 shops.
8. Deploy to the test site (billing.testing.shmtechnologies.com) → you test → then live.

## 10. Needed from you

1. **Send /start to @shm_billing_bot again.** No message was waiting when I checked, so I don't have your chat ID yet.
2. OK the plan feature split in section 2, or tell me what to move.
3. OK the "3 days grace, then read-only" rule in section 4.
4. Do the prices include GST (₹499 total), or is GST added on top?
5. Razorpay **test** keys when we reach step 5.
