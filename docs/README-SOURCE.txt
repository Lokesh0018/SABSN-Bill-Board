SHM Billing (SHM Bill : Sri Sai Home Needs) - full source code
=================================================================

app/            Website + API that runs on Hostinger (PHP 8 + MySQL), the shop app screens (HTML/JS/CSS)
  api/          index.php = all routes; lib/ = login, bills, products, GST, plans/licence, Razorpay, Telegram bot
  assets/       app.js (screens), plan.js (My Plan / payments), printer.js (receipt printer), style.css
  sql/          central.sql + shop-tables.sql (new database), migrate-*.php (upgrades, run once on the server)
android/        Android app (Kotlin WebView shell): printer, scanner, UPI apps, back key. Version 1.0.0 (code 9)
tests/          Automatic tests (python tests/run_all.py, needs the local server from dev/start-server.sh)
deploy/         build.py makes the upload zip; DEPLOY-GUIDE.md; shm-config.sample.php = config template
dev/            Local test server (PHP on 127.0.0.1:8090 + MySQL on port 3317)
store/          Google Play images (icon, feature graphic, screenshots)
TASK.md         Full history of every change, step by step
PLAN*.md        Plans, licence + pricing design
SECURITY-REPORT.md

NOT in this zip on purpose (keep them safe, never share):
- shm-config.php (live database password, Telegram bot token, Razorpay keys) - on the server only
- android/shm-billing-release.jks + android/keystore.properties (app signing key) - backup in Documents\SHM-Billing-Signing-Key-Backup
- local database, logs, build output, old APK/AAB files
