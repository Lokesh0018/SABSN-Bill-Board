# SABSN Billing: put it live on Hostinger (Node.js)

You need: a Hostinger plan with **Node.js apps** (Business / Cloud web hosting or a VPS), hPanel login,
a sub-domain (e.g. `billing.yourdomain.com`) and a MySQL database.

The app is ONE Node.js process for one shop (Sri Ayyappa Bala Sai Nursery): it serves the API (`/api/…`),
product photos and the web app. The shop pays for the app via **UPI** (Monthly / Quarterly / Yearly)
and the administrator verifies and approves payments in the `/admin` dashboard. **Without an approved active plan the app shows only the plan screen** (step 6 before opening it to the shop).

## 1. Sub-domain + SSL
hPanel → **Domains → Subdomains** → create `billing`; **Security → SSL** → install the free SSL (wait for *Active*).

## 2. Database
hPanel → **Databases → MySQL** → create a database + user with a long random password.
Tables are created by `npm run migrate` (step 5). It is safe to run again. An older multi-shop database
(tables `shops`, `s1_bills` …) is converted to the single-shop layout once, after a backup is written to `.dev/`.

## 3. Create the Node.js app
hPanel → **Websites → Add website → Node.js app**:
- **Source:** the GitHub repository (auto-deploy on push), or upload `shm-billing-node.zip` (`npm run pack` on the laptop).
- **Node version:** 20 or newer.
- **Install command:** `npm ci --omit=dev`
- **Build command:** `npm run build` when deploying from Git; leave empty for the zip (it already contains `client/dist`).
- **Start command / entry file:** `npm start` (= `node server/src/index.js`).

## 4. Settings (environment variables)
In the Node.js app's **Environment variables** add:

| Variable | Value |
|---|---|
| `SHM_DB_HOST` | `127.0.0.1` (the app runs on the same server as MySQL) |
| `SHM_DB_NAME`, `SHM_DB_USER`, `SHM_DB_PASS` | from step 2 |
| `SHM_HTTPS_ONLY` | `true` |
| `SHM_TRUST_PROXY_HEADER` | `X-Forwarded-For` (wrong-password limits then see the visitor's real IP) |
| `SHM_LOG_DIR`, `SHM_DATA_DIR` | folders OUTSIDE the website for the error log and private data |
| `SHM_PUBLIC_HOST` | `billing.yourdomain.com` (http:// is redirected only to this address) |

Never set `SHM_PLAN_TEST_PRICES` on the live server (it is ignored there anyway because `SHM_HTTPS_ONLY` is `true`).

(Instead of variables you can put a filled-in `shm-config.json` in the folder above the app, `chmod 600`.)

## 5. First start / every update
1. The app upgrades its database by itself on every start (the same safe steps as `npm run migrate`; set `SHM_AUTO_MIGRATE=false` to turn that off). Before a big update, a backup over SSH is still wise: `npm run backup:db` (a compressed .sql.gz copy in `shm-data/backups/` next to `shm-config.json`).
2. Restart the app. Open `https://billing.yourdomain.com/`:
   - new database → the **first-run screen** asks for the shop name, login email, mobile, password and address;
   - existing data → the login page: owner email + password.
3. Product photos: copy `server/uploads/products/` from the laptop if you had photos there (they are not in the zip).
   The 12 sabsn.com services with their pictures can also be added with `npm run add:services -- --photos`.

## 6. Payments & Admin Dashboard (`/admin`)
1. Open `https://billing.yourdomain.com/admin` (or run `npm run set-admin -- --email=... --password=...`) to create the Admin login.
2. In `/admin` → **UPI & Plans**, set your **UPI ID**, payee name, and package prices.
3. When the shop pays via UPI and submits their transaction reference (UTR), `/admin` receives a notification. After verifying the amount in your UPI/bank app, click **Verify & Approve** — the package time starts from the approval timestamp.
4. **Do not lock the shop out on deploy day:** you can grant a plan in `/admin` → **Access Control**, or via CLI:
   `npm run subscription -- --set=yearly --until=2027-12-31`.
5. Check: `npm run subscription` shows the plan status, UPI ID, and recent verification requests.

## 7. Forgotten password
Over SSH: `npm run set-login -- --password=NEW_PASSWORD` (and/or `--email=...`). Every device logs in again.

## 8. Safety checklist
- [ ] `https://billing.yourdomain.com/sql/schema.sql`, `/server/src/core.js`, `/package.json` → Forbidden / Not found
- [ ] `http://` jumps to `https://`
- [ ] No `shm-config.json` inside the website folder
- [ ] hPanel → Backups: daily backups on (and Settings → Backup in the app for your own copy)
- [ ] hPanel → Cron jobs: daily `cd <app folder> && npm run backup:db -- --keep=30`, and copy `shm-data/backups/` off the server now and then
- [ ] An uptime monitor on `https://billing.yourdomain.com/api/health` (answers `{"ok":true}`)
- [ ] `/admin` UPI ID is configured and admin password is strong
- [ ] `npm run subscription` → the shop has a plan (otherwise the owner sees only the plan screen)

## If something goes wrong
- "The server is not set up on this computer yet" → database settings missing (step 4).
- "Please open the app with https://" → SSL not active, or the proxy does not send `X-Forwarded-Proto`.
- Errors are written to `SHM_LOG_DIR/app-YYYY-MM.log`.
