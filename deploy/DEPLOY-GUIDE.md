# SHM Billing 3 (Node.js): put it live on Hostinger

You need: a Hostinger plan with **Node.js apps** (Business / Cloud web hosting or a VPS), hPanel login, a sub-domain
(e.g. `billing.yourdomain.com`), the database, the Telegram bot token and the Razorpay keys.

The app is ONE Node.js process: it serves the API (`/api/…`), the Razorpay + Telegram webhooks (same URLs as before:
`/api/rzp.php`, `/api/tg.php`), the legal page (`/api/legal.php`), product photos and the web app.

## 1. Sub-domain + SSL
hPanel → **Domains → Subdomains** → create `billing`; **Security → SSL** → install the free SSL (wait for *Active*).

## 2. Database
1. hPanel → **Databases → MySQL** → database + user with a long random password (or keep the existing database).
2. **Take a backup first if it already has data.**
3. Tables are created / upgraded by `npm run migrate` (step 5). It is safe to run again: it only adds what is missing.
   It also sets the owner's login email (default `uppadakumaraswamy@gmail.com`; `npm run migrate -- --shop=ID --email=…`).
   The owner's password stays the same.

## 3. Create the Node.js app
hPanel → **Websites → Add website → Node.js app** (or *Node.js* in the website's menu):
- **Source:** connect the GitHub repository (auto-deploy on every push), or upload `shm-billing-node.zip` (`npm run pack` on the laptop).
- **Node version:** 20 or newer.
- **Install command:** `npm ci --omit=dev`
- **Build command:** `npm run build` when deploying from Git (builds the web app); leave empty for the zip (it already contains `client/dist`).
- **Start command / entry file:** `npm start` (= `node server/src/index.js`).

## 4. Secret settings (environment variables)
In the Node.js app's **Environment variables** add (same names as `deploy/shm-config.sample.json`, upper case, `SHM_` in front):

| Variable | Value |
|---|---|
| `SHM_DB_HOST` | `127.0.0.1` (the app runs on the same server as MySQL) |
| `SHM_DB_NAME`, `SHM_DB_USER`, `SHM_DB_PASS` | from step 2 |
| `SHM_SITE_URL` | `https://billing.yourdomain.com/` |
| `SHM_HTTPS_ONLY` | `true` |
| `SHM_KEY_SECRET` | the SAME secret as the old `key_secret` (or 32+ random characters on a new install). Never change it later. |
| `SHM_TRUST_PROXY_HEADER` | `X-Forwarded-For` (so wrong-password limits see the real visitor IP) |
| `SHM_TG_TOKEN`, `SHM_TG_SECRET`, `SHM_TG_ADMIN_CHATS` | bot token, webhook secret, e.g. `[688777422]` |
| `SHM_RZP_KEY_ID`, `SHM_RZP_KEY_SECRET`, `SHM_RZP_WEBHOOK_SECRET` | Razorpay |
| `SHM_SELLER_NAME`, `SHM_SELLER_ADDRESS`, `SHM_SELLER_EMAIL`, `SHM_SELLER_GSTIN`, `SHM_SUPPORT_PHONE` | your business (receipts, legal page) |
| `SHM_LOG_DIR`, `SHM_DATA_DIR` | folders OUTSIDE the website for the error log and private purchase-bill photos |

(Instead of variables you can put a filled-in `shm-config.json` in the folder above the app, `chmod 600`.)

## 5. First start
1. Over SSH in the app folder: `npm run migrate` → read what it changed.
2. Restart the app in hPanel. Open `https://billing.yourdomain.com/` → the nursery login page appears.
3. Log in with the owner email + the old password → Dashboard.
4. Product photos: copy the old `uploads/products/` folder into `server/uploads/products/` (they are not in the zip).

## 6. Webhooks (only when the domain changed)
- Telegram: `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://billing.yourdomain.com/api/tg.php&secret_token=<TG_SECRET>&allowed_updates=["message","callback_query"]`
- Razorpay: Dashboard → Webhooks → URL `https://billing.yourdomain.com/api/rzp.php`, secret = `SHM_RZP_WEBHOOK_SECRET`,
  events: `order.paid`, `payment.captured`, `payment_link.paid`, `subscription.*`.

## 7. Daily check
The daily check (plan reminders, AutoPay) runs by itself after requests. For a fixed time add a cron job in hPanel:
`cd /path/to/app && npm run cron` once a day.

## 8. Safety checklist
- [ ] `https://billing.yourdomain.com/sql/central.sql`, `/server/src/core.js`, `/package.json` → Forbidden / Not found
- [ ] `http://` jumps to `https://`
- [ ] No `shm-config.json` inside the website folder (or it is outside public access)
- [ ] Bot → ❓ Help → 🩺 Health is all ✅
- [ ] hPanel → Backups: daily backups on

## If something goes wrong
- "Server is not configured yet" → environment variables / `shm-config.json` missing (step 4).
- "Please open the app with https://" → SSL not active, or the proxy does not send `X-Forwarded-Proto`.
- Errors are written to `SHM_LOG_DIR/app-YYYY-MM.log`.
