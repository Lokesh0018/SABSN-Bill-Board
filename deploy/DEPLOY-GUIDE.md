# SABSN Billing: put it live on Hostinger (Node.js)

You need: a Hostinger plan with **Node.js apps** (Business / Cloud web hosting or a VPS), hPanel login,
a sub-domain (e.g. `billing.yourdomain.com`) and a MySQL database.

The app is ONE Node.js process for one shop (Sri Ayyappa Bala Sai Nursery): it serves the API (`/api/…`),
product photos and the web app. There are no licence keys, plans or payment gateways.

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
| `SHM_LOG_DIR`, `SHM_DATA_DIR` | folders OUTSIDE the website for the error log and the private supplier-bill photos |

(Instead of variables you can put a filled-in `shm-config.json` in the folder above the app, `chmod 600`.)

## 5. First start
1. Over SSH in the app folder: `npm run migrate`.
2. Restart the app. Open `https://billing.yourdomain.com/`:
   - new database → the **first-run screen** asks for the shop name, login email, mobile, password and address;
   - existing data → the login page: owner email + password.
3. Product photos: copy `server/uploads/products/` from the laptop if you had photos there (they are not in the zip).
   The 12 sabsn.com services with their pictures can also be added with `npm run add:services -- --photos`.

## 6. Forgotten password
Over SSH: `npm run set-login -- --password=NEW_PASSWORD` (and/or `--email=...`). Every device logs in again.

## 7. Safety checklist
- [ ] `https://billing.yourdomain.com/sql/schema.sql`, `/server/src/core.js`, `/package.json` → Forbidden / Not found
- [ ] `http://` jumps to `https://`
- [ ] No `shm-config.json` inside the website folder
- [ ] hPanel → Backups: daily backups on (and Settings → Backup in the app for your own copy)

## If something goes wrong
- "The server is not set up on this computer yet" → database settings missing (step 4).
- "Please open the app with https://" → SSL not active, or the proxy does not send `X-Forwarded-Proto`.
- Errors are written to `SHM_LOG_DIR/app-YYYY-MM.log`.
