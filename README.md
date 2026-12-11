# SABSN Billing · Sri Ayyappa Bala Sai Nursery (SABSN)

Billing app for the nursery: owner login with email + password → dashboard → bills printed on the nursery letterhead
(Bill / Bill of Supply / Tax Invoice), 3-inch receipts, products (plants, pots, supplies), pay-later customers, reports,
the shop's GST numbers. One shop, everything on, no licence keys or plans. Runs on **Node.js** + MySQL.

## Folder layout

```
package.json            Root: Node.js server dependencies + every command (npm run dev / build / start / test …)
server/                 Node.js API (no framework): src/index.js = web server + routes, src/core.js = DB, session, login, validation
  src/modules/          auth (login, first-run setup, account), devices, settings (+ dashboard, reports, backup),
                        products, bills (+ customers, pay later, Excel export), gstnumbers (the shop's GST numbers), xlsx
  sql/schema.sql        the database (one set of tables); sql/migrate.js creates / upgrades it (npm run migrate)
  scripts/              setup (first time on a computer), seed-demo, set-login (reset email/password), add-services
  uploads/products/     product photos (kept on the server)
client/                 Web app: React 19 + TypeScript + Vite + Tailwind CSS v4
  src/features/         auth (login / first run), dashboard, billing, bills, products, dues, reports, gst, settings, print, more
  public/letterhead.jpg the A4 letterhead every A4 bill is printed on
deploy/                 build.mjs → shm-billing-node.zip, shm-config.sample.json, DEPLOY-GUIDE.md
tests/                  api.test.mjs — end-to-end API checks (node --test)
docs/                   plans, task history, security report, approved bill designs + brand logo
```

## Run locally

Needs Node.js 20.11+ and a MySQL / MariaDB database.

```bash
npm install                          # server packages (+ concurrently)
npm --prefix client install          # web app packages
npm run setup                        # asks for the MySQL login, writes shm-config.json, creates the tables,
                                     # offers the demo nursery data (prints the login email + password)
npm run dev                          # API on http://127.0.0.1:8090 + web app on http://127.0.0.1:5173, together
```

`npm run dev` runs both at once (`[api]` restarts when server code changes, `[web]` is Vite with hot reload and
proxies `/api` + `/uploads` to the API). Open http://127.0.0.1:5173.

## Test

```bash
npm start            # or npm run dev, in another terminal
npm test             # node --test tests/ (makes and cancels one bill on the LOCAL server — never run it on live)
```

## Build + deploy

```bash
npm run build        # builds the web app into client/dist (the server serves it)
npm start            # production: one Node process serves the API + the web app
npm run pack         # deploy/shm-billing-node.zip for Hostinger (see deploy/DEPLOY-GUIDE.md)
```
