# SHM Billing — plan of action (end to end)

Client: **SRI SAI HOME NEEDS**, Madhurawada, Visakhapatnam (composition dealer → **Bill of Supply**).
Design: **Saffron — simple** (`designs/02-saffron-simple.html`). Clickable prototype: `prototype.html`.
Hosting: the client's **Hostinger web hosting** (PHP + MySQL). Date: 2026-10-07.

I follow this file step by step and tick each box when it's done and tested.

---

## STATUS (2026-10-07)

**Phases 1–8 are built and tested. Phase 9 (Hostinger) is ready to go: waiting for hPanel access.**

| Item | Where |
|---|---|
| The software | `app/` |
| Upload package for Hostinger | `deploy/shm-billing-upload.zip` |
| Step-by-step deploy guide | `deploy/DEPLOY-GUIDE.md` |
| Security + test report | `SECURITY-REPORT.md` (149/149 attacks blocked, 45/45 app checks, 26/26 server rules) |
| Local test server | `bash dev/start-server.sh` → http://127.0.0.1:8090 |

Notes:
- Receipt printer direct connection (USB / Bluetooth) is built and tested with a simulated printer; it must be tried on the shop's real printer (need the model name).
- Silent A4 printing uses the "SHM Billing" desktop icon (Settings → Download desktop icon).

## 1. What we build (and what we don't)

**In:** PIN login for **owner + staff** · Products saved for life (added by hand or barcode scanner, with photo) · New Bill (name, phone, date, GSTIN optional, products, total, Paid by Cash/UPI, Print) · Bills (search, view, reprint, cancel) · Reports (today, month, Cash vs UPI, top products, Excel) · Settings (shop details, bill number, terms, PIN, backup) · A4 bill + 3-inch receipt · works on PC and phone.

**Must fit the window:** compact sizes; the whole New Bill screen (with the Print Bill button) fits a normal laptop screen (tested at 1366×680 and 1536×790) and a phone, with no oversized look.

**Out (not needed now):** Vehicle No., card payment, advance/balance, GST tax lines (composition dealer), stock counting, multiple shops.

## 2. Stack

| Part | Choice |
|---|---|
| Screens | HTML + CSS + plain JavaScript (no build step), installable on phone/PC (PWA) |
| Server | PHP 8.2+ (no heavy framework: small, fast, easy to maintain) |
| Database | MySQL / MariaDB (comes with Hostinger) |
| Local testing | XAMPP on this laptop (PHP 8.2 + MariaDB, already installed) |
| Automatic tests | Playwright (clicks through the whole app on PC + phone screens) + PHP API tests |
| Printing | Browser print: A4 page and 80 mm thermal receipt |

## 3. Folder layout

```
SHM Billing Software/
  PLAN.md                 ← this file
  prototype.html          ← clickable look of every section
  designs/  bill-design/  ← approved look + bill format
  app/                    ← the real software (uploaded to Hostinger)
    index.html  app.js  style.css  manifest.json  sw.js
    img/                  ← icons
    uploads/products/     ← product photos (added by the shop)
    api/
      index.php           ← one entry point, routes every request
      db.php  auth.php  products.php  customers.php  bills.php
      reports.php  settings.php  backup.php
    config.sample.php     ← database login template (real config.php never shared)
    sql/schema.sql        ← creates all tables
  tests/                  ← automatic tests
  deploy/                 ← ready-to-upload zip + step-by-step deploy guide
```

## 4. Database (simple words)

| Table | Holds |
|---|---|
| `settings` | Shop name, address, phones, GSTIN, terms, next bill number, printer choice |
| `users` | Owner + staff: name, role, PIN (hashed), active |
| `products` | Name, details (size etc.), category, price, HSN, barcode, photo, active yes/no, created date |
| `customers` | Name, phone (unique), GSTIN, first/last visit |
| `bills` | Bill number, date, time, customer, total, paid by (Cash/UPI), status (ok/cancelled) |
| `bill_items` | Each line: product, name, details, HSN, qty, rate, amount (copied at billing time, so old bills never change if a price changes later) |
| `login_attempts` | Stops PIN guessing (5 wrong tries → wait 15 minutes) |

Rules: saved bills are **never edited** (only cancelled, with the reason kept). Bill numbers **start at 1 and keep going forever** (1, 2, 3 …), never repeat, never reset.

## 5. Each section: how it works

| Section | What the owner does | What the software does |
|---|---|---|
| **Login** | Types their own 4-digit PIN | Owner gets everything. Staff get New Bill + Bills (reprint) only: no cancelling, no price changes, no reports, no settings |
| **New Bill** | Taps product photos (or searches/scans) → − / + quantity → types name + phone → Cash or UPI → **Print Bill** | Typing a phone number fills the name for old customers. Shows the total + amount in words. Saves the bill, gives the next number, opens the print page |
| **Bills (history)** | Searches by bill no., name or phone; filters Today / This month / Last month / All / Pick dates | Shows count + total + Cash vs UPI for the filter; typing a phone shows that customer's full history and total bought; opens any bill → **Reprint**, **Download PDF**, **Cancel** (PIN + reason); **Download Excel** of the filtered bills |
| **Products** | **Add product** (name, details, category, price, HSN, photo) or **Scan to add** (barcode fills itself) | Saved for life; edit price any time (old bills keep their old price); hide products no longer sold |
| **Reports** | Picks Today / This month / Custom dates | Total sales, number of bills, **Cash vs UPI**, top products, sales by day; **Download Excel** |
| **Settings** | Edits shop details, terms, next bill number, PIN; prints a test bill; downloads a backup | Bill and receipt use these details automatically |
| **Print** | Chooses A4 or 3-inch receipt (default set in Settings) | Professional Bill of Supply with "Composition taxable person, not eligible to collect tax on supplies" |

## 6. Steps (I tick each one)

### Phase 0: Approval ✅ (done 2026-10-07)
- [x] 5 designs → Saffron chosen → simplified
- [x] Bill format (A4 + receipt) designed
- [x] Clickable prototype of all sections (`prototype.html`), compact fit-to-window, bill history + downloads
- [x] You approve the prototype + answer the open questions (section 9)

### Phase 1: Foundation
- [x] `app/` folder, git, `sql/schema.sql`, `config.sample.php`
- [x] Database created in local MariaDB (XAMPP)
- [x] `api/index.php` router + JSON responses + error handling
- [x] PIN login for owner + staff (roles), session cookie (secure), wrong-PIN lock
- **Check:** wrong PIN refused, 5 wrong tries locked, staff can't open owner-only parts

### Phase 2: Products
- [x] List with photos, categories, search
- [x] Add / edit / hide product. **Easy edit:** tap the product row → short form (photo, name, price, category, details; HSN + barcode under "More details") → Save. Price box gets focus first
- [x] Photo upload (resized, jpg/png/webp only, max 5 MB)
- [x] Barcode: scan fills the barcode field; scanning a known barcode on New Bill adds it
- [x] **Excel import:** download template (Name, Details, Category, Price, HSN, Barcode, Photo name) → fill → upload → all products appear in Products; bad rows listed with the reason
- [x] **Upload photos in bulk:** select many photos → each matched to its product by "Photo name"; products without a photo show a name tile; a photo can be added later from the phone camera
- **Check:** add 20 products, edit a price, hide one, scan one

### Phase 3: New Bill
- [x] Product tiles + category chips + search/scan box
- [x] **Tap a product photo = select it; tap again = remove it** (tapping never changes quantity)
- [x] Bill panel: quantity only with − / + in the Bill of Supply, remove at 0, total, amount in words
- [x] Customer: phone lookup fills name; new customers saved automatically
- [x] Cash / UPI → **Print Bill** → saved with the next bill number (safe even if two devices print at the same moment)
- [x] Phone: a "View bill · ₹total" bar at the bottom opens the bill as a full screen
- **Check:** 10 bills in a row, numbers 225–234, totals correct, no double save on a double-click

### Phase 4: Printing
- [x] A4 Bill of Supply (matches `bill-design/`, term 3 removed)
- [x] 80 mm receipt
- [x] Settings → Printers: "Print Bill prints" A4 only / Receipt only / Both
- [x] **A4 printer:** the PC's main printer + an "SHM Billing" desktop icon that opens the app with silent printing (Print Bill prints at once, no pop-up)
- [x] **Receipt printer:** Settings → "Scan & connect" (USB or Bluetooth, ESC/POS) → remembered → receipts print directly. Works on PC + Android; iPhone uses the normal print window
- **Check:** print on the shop's real A4 printer and receipt printer (need the model names)

### Phase 5: Bills
- [x] Full history list + search + Today / This month / Last month / All / Pick dates
- [x] Totals line (bills, total, Cash, UPI) for the chosen filter; customer history by phone
- [x] Open bill → reprint A4 / receipt, **Download PDF**
- [x] **Download Excel** of the filtered bills (all bills, any date range)
- [x] Cancel with PIN + reason (bill stays, marked CANCELLED)
- **Check:** find a bill by phone, reprint it, cancel one; reports leave out the cancelled bill

### Phase 6: Reports
- [x] Today / This month / Custom dates
- [x] Total sales, bill count, Cash vs UPI, top products, sales by day
- [x] Excel download (bills + items)
- **Check:** report totals match the bills exactly

### Phase 7: Settings + backup
- [x] Shop details, terms, next bill number, printers, owner PIN, **add/remove staff (name + PIN)**
- [x] Download a full backup (Excel + database file); restore guide
- **Check:** change the shop phone → shows on the next bill; backup opens correctly

### Phase 8: Finish + full testing
- [x] Works on PC (Chrome/Edge) and phone (Android Chrome, iPhone Safari); install-as-app
- [x] Automatic end-to-end tests: every section, PC + phone screen sizes
- [x] Security checks: SQL injection, wrong PIN, file upload, cannot open pages without login
- [x] Speed: 1 lakh products / 50,000 bills test data, still fast
- **Check:** all tests green; screenshots of every screen sent to you

### Phase 9: Deploy to Hostinger
- [ ] hPanel → create the sub-domain (e.g. `billing.<domain>`) + free SSL
- [ ] hPanel → create the MySQL database + user
- [ ] Upload the `deploy/` zip in File Manager → extract into the sub-domain folder
- [ ] phpMyAdmin → import `schema.sql`; put database details into `config.php`
- [ ] Set PHP 8.2+ in hPanel; protect `config.php` and `api/` internals
- [ ] Owner sets the PIN + shop details; first real bill = 225
- [ ] Turn on Hostinger backups + a weekly backup download reminder
- **Check:** live test on the shop's PC + phone + printer, then hand over

### Phase 10: Handover
- [ ] 1-page guide in simple words (English + Telugu): make a bill, add a product, reprint, report, backup
- [ ] 15-minute walkthrough with the owner
- [ ] 2 weeks of watching for problems and fixing them

## 7. What I need from you

| When | What |
|---|---|
| Now | Approve the prototype; answers to section 9 |
| Phase 2 | (Optional) the filled Excel template + product photos |
| Phase 4 | Model names of the A4 printer and the 3-inch receipt printer; optional barcode scanner |
| Phase 9 | Hostinger plan name, domain/sub-domain to use, hPanel access (or the database name, user and password) |

## 8. Time

About **5–7 working sessions** for Phases 1–8, plus 1 session to deploy. You get screenshots after each phase.

## 9. Decisions (answered 2026-10-07)

| Question | Answer |
|---|---|
| Term 3 ("Form C/G") | **Removed** |
| Bill numbers | **Start at 1, keep going forever** |
| Printer | **Both** A4 and 3-inch receipt |
| Who uses it | **Owner + staff** (separate PINs; staff limited) |
| Products | **One by one + Excel template upload**, photos uploaded in bulk and matched by photo name |
