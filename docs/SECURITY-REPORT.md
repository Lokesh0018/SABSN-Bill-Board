# SABSN Billing — security & test report

Date: 2026-10-07. Tested on this laptop with the same kind of server Hostinger uses (Apache-style web server + PHP 8.2 + MySQL/MariaDB).

## Result

| Test | Result |
|---|---|
| Attack tests (people trying to break in, incl. GST + independent review fixes) | **187 of 187 blocked** |
| Random junk fuzzing (500 crazy requests) | **0 crashes** |
| Website protection rules (on a real Apache server) | **26 of 26** |
| Full app test (owner + staff, laptop + small laptop + phone) | **45 of 45** |
| Every remaining button clicked one by one (+ Reports analytics add up) | **56 of 56** |
| Products end to end: add, errors, search, edit every field + photo, old bills keep old price, Excel update, hide / show again, staff blocked | **44 of 44** |
| GST Returns end to end (official CMP-08 + GSTR-4 tables, numbers vs database, business report PDF, CA pack, filing, staff blocked) | **79 of 79** |
| Printing: A4 PDF, receipt through print window, receipt printer data decoded (3-inch + 2-inch) | **53 of 53** |

All suites were run several times, on two different servers. Every problem found was fixed and re-tested (list at the bottom).

## What an attacker cannot do

| Attack | What stops it |
|---|---|
| Open any page or data without logging in | Every action checks the login first (blocked → "Please log in") |
| Guess the PIN | 5 wrong PINs → that device is locked for 15 minutes. Many devices guessing together → all new devices blocked for an hour. The shop computer keeps working during an attack |
| Trick the owner's browser into doing something (CSRF) | Every change needs a secret token + same-site cookie + website check |
| Staff using owner powers | The server checks the role on every action. Staff can't cancel bills, change prices, see reports or settings, download customer lists, or add staff |
| Break into the database (SQL injection) | All database queries use safe placeholders; tested with classic attack texts. Nothing leaked, no table changed |
| Hide code in a product or customer name (XSS) | Everything shown on screen is turned into plain text, and the browser is told to block any outside or hidden script |
| Upload a virus as a "photo" | Only real JPG/PNG/WEBP accepted, max 5 MB. Every photo is **re-drawn by the server**, so hidden code is destroyed. Photos get random names. Nothing in the photo folder can ever run |
| Steal secret files (database password, code, backups) | The password file lives **outside the website**. Code, database file, logs and hidden files are blocked by the server rules |
| Change prices on a bill from the browser | The server always takes the price from its own product list |
| Make two bills with the same number | Numbers are handed out one at a time by the database (tested: 15 bills at the same moment → 15 different numbers in a row) |
| Delete or edit an old bill | Bills can never be edited. Cancelling needs the owner PIN + a reason, and the cancelled bill stays in history |
| Re-use an old bill number | The "next bill number" can never go back to a used number |
| Steal a login (session) | Cookies can't be read by scripts, are only sent to this site, change on every login, expire after 12 hours idle, and are useless after "Lock" |
| Dangerous Excel files | Server-file reading tricks blocked; Excel downloads are protected against formula tricks |
| Crash the app with broken or huge requests | Clean "invalid" messages, never technical details |

## Also built in
- **Audit log**: every login, failed login, bill, cancel, price change and staff change is recorded with time and address.
- **HTTPS only** on the live server (plain http is refused/redirected) + strict browser security rules.
- **Limited database account**: the app's database user can only read and write data. It can't delete tables or change the structure.
- **Backups**: Hostinger daily backups + one-click backup download in Settings.

## Problems found during testing (all fixed)
1. A PIN sent as a list instead of text crashed the login (no break-in possible) → now refused cleanly; the same fix was applied to every input.
2. A search like "1; DROP TABLE…" matched bills by the digit 1 (no harm) → search now treats it as plain text.
3. One API answer allowed caching → now always "never store".
4. Settings could fail to save after making bills (old bill number in the form) → Settings now loads fresh every time.
5. **The website rules file would have stopped the live site from reaching its server code** (caught by the real-Apache test) → fixed before going live.
6. On phones the bill preview was squeezed → now the A4 page scales properly.
7. A receipt printed through the normal print window was set to A4 size, so a 3-inch printer would have shrunk it → the page is now 80 mm wide and exactly as long as the receipt.
8. On 2-inch (58 mm) receipt paper, the GSTIN line and long price lines ran past the edge → long lines now move to the next line.
9. On long A4 bills (many products) the total box split across two pages → total, words, terms and signatures now always stay together.

## Independent security review (2026-10-08): all fixed and re-tested
| Finding | Fix |
|---|---|
| Staff could test which PINs exist through "Change PIN" and so find the owner PIN (high) | Only the owner can change their PIN; staff PINs are set by the owner. Owner PIN must be 6 digits |
| Staff could list every old bill with customer phones and sales totals | Staff now see only the last 7 days, without money totals or customer history |
| Many login attempts sent at the same moment could slip past the 5-try limit | Logins are checked one at a time (tested: 12 at once → only 5 tried) |
| Wrong owner PIN inside an open session (cancel bill / change PIN) had no limit | 5 wrong PINs in 15 minutes log the session out |
| The sample setup key from the guide would have been accepted | Sample key refused, live key must be 24+ characters, setup guesses are rate limited |
| PHP version visible in headers · forgotten upload .zip downloadable · odd Excel cell crashed import | Hidden · blocked · ignored safely |
| Bills/purchases could change after a GST quarter was filed | A filed quarter is frozen until "Undo filed" |
| Sessions could stay open for ever | Logins end after 7 days at most, and the screen locks after 30 minutes without use; owner has a Lock button |

## What still depends on the shop
- **Test print on the shop's real A4 and receipt printers** (this laptop has no printer; everything up to the printer cable is tested).
- Use a **6-digit owner PIN** and don't share it with staff.
- Keep Windows and Chrome updated on the shop computer; lock the app when leaving the counter.
- Download a backup every week (Settings → Download backup).

## How to re-run the tests (for the developer)
```
bash dev/start-server.sh                      # local database + app at http://127.0.0.1:8090
python tests/e2e_test.py                      # full app test
python tests/buttons_test.py                  # every remaining button
python tests/products_crud_test.py            # products create / read / update / hide
python tests/gst_test.py                      # GST returns
python tests/print_test.py                    # printing (PDFs + receipt pictures in shots/print/)
python tests/reset_demo.py                    # ALWAYS after tests: wipes attack-test data, loads clean demo data
python tests/security_test.py                 # attack tests + fuzzing
python tests/apache_rules_test.py             # needs the test Apache on :8091 (dev/apache-test.conf)
```
