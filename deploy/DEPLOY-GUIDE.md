# SHM Billing v2.3: put it live on Hostinger (step by step)

Time: about 45 minutes. You need: hPanel login, a sub-domain (e.g. `billing.yourdomain.com`), the Telegram bot token, the Razorpay keys, and `shm-billing-upload.zip` from this folder (`python deploy/build.py` makes it).

One website serves **every shop**. Each shop gets its own license key from the Telegram bot. All shops use the same phone app (APK).

## 1. Sub-domain + SSL
1. hPanel → **Domains → Subdomains** → create `billing`. Note its folder (e.g. `public_html/billing`).
2. hPanel → **Security → SSL** → install the free SSL. Wait until it shows *Active*.

## 2. PHP
hPanel → **Advanced → PHP Configuration** → **PHP 8.2 or newer**. Extensions `gd`, `zip`, `fileinfo`, `pdo_mysql`, `mbstring`, `curl`, `openssl`, `sodium` must be ticked (they are by default).

## 3. Database
1. hPanel → **Databases → MySQL Databases** → create a database and a user with a **long random password**. Write all three down.
2. **Take a backup first if the database already has data** (hPanel → Backups, or `mysqldump` over SSH).
3. Which file to run:
   - **New install (empty database):** phpMyAdmin → Import → `app/sql/central.sql`. Shop tables are made by the bot when you add a shop.
   - **Moving up from v1 (one shop, tables `bills`, `products`…):** over SSH, in the website folder:
     `php sql/migrate-v2.php --plan=advanced --till=YYYY-MM-DD --name="SHOP NAME" --phone=MOBILE`
     then `php sql/migrate-v21.php`
   - **Moving up from v2.0 / v2.1 / v2.2:** `php sql/migrate-v21.php` (safe to run again; it only adds what is missing).
4. `migrate-v21.php` prints a **reset code** for every old shop whose owner has no mobile login yet (and sends it to the bot). Give that code to the owner: the app asks for it once, then the owner sets mobile + password.

## 4. Upload the app
1. File Manager → the sub-domain folder → upload `shm-billing-upload.zip` → **Extract** → delete the zip.
   (Updating an existing site: extract over it, but **do not overwrite `uploads/`** — it holds the shops' product photos.)
2. Check that `index.html`, `api/`, `assets/`, `uploads/`, `.htaccess`, `.user.ini` are there.
3. Over SSH: `find . -type d -exec chmod 755 {} + ; find . -type f -exec chmod 644 {} +` (unzip sometimes leaves files private).

## 5. Secret config (outside the website)
1. Go **one level above `public_html`** (your home folder).
2. Upload `deploy/shm-config.sample.php`, rename it to **`shm-config.php`**, fill in **every `PUT-…` value** (a value that still says `PUT-` counts as empty):
   - database name, user, password (step 3)
   - `site_url` = `https://billing.yourdomain.com/`
   - `key_secret` = 32+ random characters. **Never change it later** (the bot's "Show Key" needs it).
   - `tg_token`, `tg_secret` (32+ random letters/numbers), `tg_admin_chats` (your Telegram user ID)
   - `rzp_key_id`, `rzp_key_secret`, `rzp_webhook_secret`
   - `seller_name`, `seller_address`, `seller_email`, `support_phone` (shown on payment receipts and the Terms page)
3. `chmod 600 shm-config.php`. Never put it inside `public_html`.

## 6. Telegram bot webhook
Open this in a browser once (put in your token, site and `tg_secret`):

`https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://billing.yourdomain.com/api/tg.php&secret_token=<TG_SECRET>&allowed_updates=["message","callback_query"]`

It must answer `"ok":true`. Then send `/start` to the bot → you see the 4 buttons (➕ New Shop · 🏪 Shops · 💰 Payments · ❓ Help).

## 7. Razorpay webhook
Razorpay Dashboard → **Account & Settings → Webhooks → Add new webhook**:
- URL: `https://billing.yourdomain.com/api/rzp.php`
- Secret: the same text as `rzp_webhook_secret`
- Events (tick all): `order.paid`, `payment.captured`, `payment_link.paid`, `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`
- For AutoPay: Dashboard → **Subscriptions** must be enabled on the account.

## 8. Check everything (2 minutes)
1. Bot → ❓ Help → **🩺 Health**. Every line must be ✅ (Razorpay keys, webhook secret, Telegram webhook, key lock, database).
2. Bot → ❓ Help → **🧪 ₹1 test payment** → pay ₹1 → a ✅ message arrives. That proves Razorpay + webhook.
3. On the laptop: `python tests/live_check.py https://billing.yourdomain.com/` (read-only checks; never run the other test suites on live).
4. Open `https://billing.yourdomain.com/api/legal.php` → Terms / Privacy / Refund / Contact show your business details. Give this link to Razorpay and the Play Store.

## 9. First shop
1. Bot → **➕ New Shop** → type the shop name → pick the plan → you get the license key + a ready message to forward to the owner.
2. Owner installs the APK → types the key → sets mobile + password + address (GSTIN optional) → starts billing.
3. Owner pays each month in **My Plan → Pay** (or turns on **AutoPay**). You see who paid in **💰 Payments**.

## 10. Safety checklist (tick all)
- [ ] `https://billing.yourdomain.com/sql/central.sql` → **Forbidden**
- [ ] `https://billing.yourdomain.com/api/lib/bootstrap.php` → **Forbidden**
- [ ] `http://` (without s) jumps to `https://`
- [ ] `shm-config.php` is outside `public_html` and has mode 600
- [ ] 🩺 Health is all ✅
- [ ] hPanel → **Backups**: daily backups are on
- [ ] Old bot token rotated in @BotFather if it was ever shared in a chat, and the new one is in the config

## 11. If something goes wrong
- "Server is not configured yet" → `shm-config.php` not found (step 5).
- "Please open the app with https://" → SSL not active yet (step 1.2).
- Bot does not answer → 🩺 Health cannot run either: check setWebhook again (step 6); `getWebhookInfo` shows the last error.
- Owner paid but the date did not move → open the shop in the bot: if the payment is not listed, check the Razorpay webhook (step 7). AutoPay payments are also picked up when the owner opens My Plan.
- Error details are written to `shm-logs/` next to `shm-config.php` (never shown to visitors).
