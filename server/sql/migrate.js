/**
 * SABSN Billing — database setup / upgrade (npm run migrate). Safe to run again.
 *   1. creates every table from server/sql/schema.sql that is missing;
 *   2. ONE TIME: converts an older multi-shop database (tables `shops`, `shop_devices`, `s1_bills`, `s1_products` …)
 *      to the single-shop layout: writes a full backup to .dev/ first, copies that shop's data across
 *      (owner login email from shops.owner_email; passwords stay the same), then drops the old tables.
 *   Options: --shop=ID  which old shop to keep (default: the only one / the one with an owner login)
 *            --dry-run  show what would be copied, change nothing
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import mysql from 'mysql2';
import { ROOT, SERVER_DIR, UPLOADS_DIR, cfg, closePool, date, newContext, q, withContext } from '../src/core.js';

const { values: opt } = parseArgs({ strict: false, options: { shop: { type: 'string' }, 'dry-run': { type: 'boolean' }, 'drop-old-data': { type: 'boolean' }, help: { type: 'boolean' } } });
if (opt.help && process.argv[1]?.endsWith('migrate.js')) { console.log('npm run migrate [-- --shop=ID] [-- --dry-run]'); process.exit(0); }
const DRY = !!opt['dry-run'];

const tablesOf = async () => new Set((await q('SHOW TABLES')).cols.map(String));
const colsOf = async t => (await q(`SHOW COLUMNS FROM \`${t}\``)).rows.map(r => r.Field);

/** Runs schema.sql (CREATE TABLE IF NOT EXISTS …). */
async function createSchema() {
  const text = fs.readFileSync(path.join(SERVER_DIR, 'sql', 'schema.sql'), 'utf8').replace(/--[^\n]*/g, '');
  const before = await tablesOf();
  for (const stmt of text.split(/;\s*\n/).map(x => x.trim()).filter(Boolean)) await q(stmt);
  const made = [...(await tablesOf())].filter(t => !before.has(t));
  console.log(made.length ? `tables made: ${made.join(', ')}` : 'all tables there');
}

/** Old table → new table, with renamed columns (old name → new name). */
const COPY = [
  ['users', 'users', { pin_hash: 'password_hash' }],
  ['customers', 'customers'],
  ['products', 'products'],
  ['settings', 'settings'],
  ['bills', 'bills'],
  ['bill_items', 'bill_items'],
  ['dues_payments', 'dues_payments'],
  ['audit_log', 'audit_log'],
  ['login_attempts', 'login_attempts'],
];

async function convertOldLayout() {
  const tables = await tablesOf();
  if (!tables.has('shops')) return console.log('layout: single shop (nothing to convert)');
  const shops = (await q('SELECT * FROM shops ORDER BY id')).rows;
  const hasOwner = async id => tables.has(`s${id}_users`) && !!(await q(`SELECT 1 FROM \`s${id}_users\` WHERE role = 'owner' AND active = 1 LIMIT 1`)).col;
  let keep = opt.shop ? Number(opt.shop) : null;
  if (!keep) {
    const withOwner = []; for (const s of shops) if (await hasOwner(s.id)) withOwner.push(s);
    keep = (withOwner.length === 1 ? withOwner[0] : shops.length === 1 ? shops[0] : null)?.id ?? null;
  }
  const shop = shops.find(s => Number(s.id) === Number(keep));
  if (!shop) {
    console.log('More than one old shop: run again with --shop=ID'); for (const s of shops) console.log(`  #${s.id} ${s.name} ${s.owner_email || ''}`);
    process.exitCode = 1; return;
  }
  const p = `s${shop.id}_`;
  console.log(`converting old shop #${shop.id} "${shop.name}" (tables ${p}…) to the single-shop layout${DRY ? ' — DRY RUN' : ''}`);
  const oldTables = [...tables].filter(t => /^s\d+_/.test(t) || ['shops', 'shop_devices', 'payments', 'license_attempts', 'bot_state', 'admin_log'].includes(t));

  // 1. backup of every old table
  const backup = [`-- SABSN Billing: backup before the single-shop restructure ${date('c')}\n-- Restore: mysql ${cfg().db_name} < this file\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n`];
  for (const t of oldTables) {
    const create = (await q(`SHOW CREATE TABLE \`${t}\``)).row['Create Table'];
    backup.push(`\nDROP TABLE IF EXISTS \`${t}\`;\n${create};\n`);
    for (const r of (await q(`SELECT * FROM \`${t}\``)).rows)
      backup.push(`INSERT INTO \`${t}\` (\`${Object.keys(r).join('`,`')}\`) VALUES (${Object.values(r).map(v => (v === null ? 'NULL' : mysql.escape(String(v)))).join(',')});\n`);
  }
  backup.push('SET FOREIGN_KEY_CHECKS=1;\n');
  const dir = path.join(ROOT, '.dev');
  const file = path.join(dir, `backup-before-restructure-${date('Ymd-His')}.sql`);
  if (!DRY) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, backup.join('')); console.log(`backup: ${path.relative(ROOT, file)} (${Math.round(fs.statSync(file).size / 1024)} KB, ${oldTables.length} tables)`); }

  // 2. copy (same column names; renamed ones mapped). Foreign keys are checked again at the end.
  await q('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const [from, to, rename = {}] of COPY) {
      const src = p + from;
      if (!tables.has(src)) continue;
      const srcCols = await colsOf(src), dstCols = new Set(await colsOf(to));
      const pairs = srcCols.map(c => [c, rename[c] ?? c]).filter(([, d]) => dstCols.has(d));
      const n = Number((await q(`SELECT COUNT(*) FROM \`${src}\``)).col);
      console.log(`  ${src} → ${to}: ${n} rows (${pairs.length} columns)`);
      if (DRY) continue;
      await q(`DELETE FROM \`${to}\``);
      if (to === 'products' && srcCols.includes('category') && dstCols.has('category_id')) {   // old text category → categories table
        await q(`INSERT IGNORE INTO categories (name) SELECT DISTINCT IF(category = '', 'Other', category) FROM \`${src}\``);
        pairs.push(["(SELECT c.id FROM categories c WHERE c.name = IF(category = '', 'Other', category))", 'category_id']);
      }
      if (n) await q(`INSERT INTO \`${to}\` (${pairs.map(([, d]) => `\`${d}\``).join(',')}) SELECT ${pairs.map(([s]) => (s.startsWith('(') ? s : `\`${s}\``)).join(',')} FROM \`${src}\``);
    }
    // the owner's login email lived on the shop row
    if (!DRY && shop.owner_email) await q("UPDATE users SET email = ? WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1", [String(shop.owner_email).toLowerCase()]);
    // devices of that shop (their cookies and "stay logged in" keep working)
    if (tables.has('shop_devices')) {
      const devCols = (await colsOf('shop_devices')).filter(c => c !== 'shop_id');
      const n = Number((await q('SELECT COUNT(*) FROM shop_devices WHERE shop_id = ?', [shop.id])).col);
      console.log(`  shop_devices → devices: ${n} rows`);
      if (!DRY) {
        await q('DELETE FROM devices');
        if (n) await q(`INSERT INTO devices (${devCols.map(c => `\`${c}\``).join(',')}) SELECT ${devCols.map(c => `\`${c}\``).join(',')} FROM shop_devices WHERE shop_id = ?`, [shop.id]);
      }
    }
    if (!DRY) await q("DELETE FROM kv WHERE k NOT LIKE 'dues\\_seen\\_%'");   // plan prices / payment requests of the old multi-shop system
  } finally {
    await q('SET FOREIGN_KEY_CHECKS = 1');
  }
  if (DRY) return console.log('dry run: nothing changed');

  // 3. photo folders of that shop → s1 (the single shop is always 1)
  if (Number(shop.id) !== 1) {
    for (const base of [path.join(UPLOADS_DIR, 'products'), path.join(cfg().data_dir, 'bill-photos')]) {
      const from = path.join(base, `s${shop.id}`), to = path.join(base, 's1');
      if (fs.existsSync(from) && !fs.existsSync(to)) { fs.renameSync(from, to); console.log(`  moved ${path.relative(ROOT, from)} → s1`); }
    }
  }
  // 4. check the copied data really fits the new foreign keys, then drop the old tables
  const orphan = [
    ['bill_items without bill', 'SELECT COUNT(*) FROM bill_items i LEFT JOIN bills b ON b.id = i.bill_id WHERE b.id IS NULL'],
    ['bills without customer', 'SELECT COUNT(*) FROM bills b LEFT JOIN customers c ON c.id = b.customer_id WHERE b.customer_id IS NOT NULL AND c.id IS NULL'],
    ['dues payments without customer', 'SELECT COUNT(*) FROM dues_payments d LEFT JOIN customers c ON c.id = d.customer_id WHERE c.id IS NULL'],
  ];
  for (const [what, sql] of orphan) { const n = Number((await q(sql)).col); if (n) throw new Error(`${n} ${what}: old tables kept, nothing dropped (see the backup)`); }
  await q('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of oldTables) await q(`DROP TABLE IF EXISTS \`${t}\``);
  await q('SET FOREIGN_KEY_CHECKS = 1');
  console.log(`dropped ${oldTables.length} old tables: ${oldTables.join(', ')}`);
}

/** Customer phones with a country code ("+971501234567") need 16 characters (were 10). */
async function widenPhones() {
  const width = async (t, c) => Number((await q(`SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [t, c])).col || 0);
  const todo = [
    ['customers', 'phone', 'VARCHAR(16) NULL'],
    ['bills', 'customer_phone', "VARCHAR(16) NOT NULL DEFAULT ''"],
  ];
  for (const [t, c, def] of todo) {
    if ((await width(t, c)) >= 16) continue;
    if (DRY) { console.log(`would widen ${t}.${c} to 16`); continue; }
    await q(`ALTER TABLE \`${t}\` MODIFY \`${c}\` ${def}`);
    console.log(`widened ${t}.${c} to 16 (phones with a country code)`);
  }
}

/** Printers were removed from Settings: the "Print Bill prints A4 / receipt / both" setting is gone. */
async function dropPrintMode() {
  const has = Number((await q(`SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'settings' AND COLUMN_NAME = 'print_mode'`)).col);
  if (!has) return;
  if (DRY) return console.log('would drop settings.print_mode');
  await q('ALTER TABLE `settings` DROP COLUMN `print_mode`');
  console.log('dropped settings.print_mode (printer setting removed)');
}

/** GST numbers per bill: bills.seller_gstin, and the Settings GSTIN as the first saved GST number. */
async function gstNumbers() {
  const has = (await q(`SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bills' AND COLUMN_NAME = 'seller_gstin'`)).col;
  if (!Number(has)) {
    if (DRY) console.log('would add bills.seller_gstin');
    else { await q("ALTER TABLE `bills` ADD COLUMN `seller_gstin` VARCHAR(15) NULL AFTER `customer_gstin`"); console.log('added bills.seller_gstin (GST number picked on each bill)'); }
  }
  const hasRate = (await q(`SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'gst_numbers' AND COLUMN_NAME = 'rate'`)).col;
  if (!Number(hasRate)) {
    if (DRY) console.log('would add gst_numbers.rate');
    else { await q("ALTER TABLE `gst_numbers` ADD COLUMN `rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00 AFTER `name`"); console.log('added gst_numbers.rate (GST % per GST number, 0 for existing ones)'); }
  }
  const n = Number((await q('SELECT COUNT(*) FROM gst_numbers')).col);
  const set = (await q('SELECT gstin, shop_name FROM settings WHERE id = 1')).row;
  if (!n && set?.gstin) {
    if (DRY) console.log(`would save ${set.gstin} as the first GST number`);
    else { await q('INSERT IGNORE INTO gst_numbers (gstin, name) VALUES (?, ?)', [set.gstin, set.shop_name || '']); console.log(`GST numbers: added ${set.gstin} from Settings`); }
  }
}

/** Indexes added for speed (safe to run again: only missing ones are created). */
async function perfIndexes() {
  const want = [['bills', 'idx_sl_no', '(`sl_no`)'], ['bills', 'idx_seller_gstin', '(`seller_gstin`)']];
  for (const [t, name, cols] of want) {
    const has = Number((await q(`SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`, [t, name])).col);
    if (has) continue;
    if (DRY) { console.log(`would add index ${t}.${name}`); continue; }
    await q(`ALTER TABLE \`${t}\` ADD INDEX \`${name}\` ${cols}`);
    console.log(`added index ${t}.${name}`);
  }
}

const hasCol = async (t, c) => Number((await q('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [t, c])).col) > 0;

/** Product categories in their own table: products.category (text) → products.category_id → categories. */
async function normalizeCategories() {
  if (!(await hasCol('products', 'category'))) return;
  const names = (await q("SELECT DISTINCT IF(category = '', 'Other', category) n FROM products")).cols;
  if (DRY) return console.log(`would move ${names.length} product categories into the categories table`);
  await q("INSERT IGNORE INTO categories (name) SELECT DISTINCT IF(category = '', 'Other', category) FROM products");
  if (!(await hasCol('products', 'category_id'))) await q('ALTER TABLE `products` ADD COLUMN `category_id` INT UNSIGNED NULL AFTER `details`');
  await q("UPDATE products p JOIN categories c ON c.name = IF(p.category = '', 'Other', p.category) SET p.category_id = c.id");
  const missing = Number((await q('SELECT COUNT(*) FROM products WHERE category_id IS NULL')).col);
  if (missing) throw new Error(`${missing} products did not get a category: nothing dropped, check the data`);
  await q(`ALTER TABLE \`products\`
             MODIFY \`category_id\` INT UNSIGNED NOT NULL,
             DROP INDEX \`idx_active_cat_name\`,
             DROP COLUMN \`category\`,
             ADD INDEX \`idx_active_cat_name\` (\`active\`, \`category_id\`, \`name\`),
             ADD CONSTRAINT \`fk_product_category\` FOREIGN KEY (\`category_id\`) REFERENCES \`categories\` (\`id\`)`);
  console.log(`categories: ${names.length} moved into their own table (products.category → category_id)`);
}

/** Leftovers of removed features: purchases + GST filings tables, and the old shop-wide GST settings. */
async function dropOldGst() {
  for (const t of ['purchases', 'gst_filings']) {
    if (!(await tablesOf()).has(t)) continue;
    const n = Number((await q(`SELECT COUNT(*) FROM \`${t}\``)).col);
    if (n && !opt['drop-old-data']) { console.log(`kept table ${t}: it has ${n} rows (back up, then run again with --drop-old-data to remove it)`); continue; }
    if (DRY) { console.log(`would drop table ${t} (${n} rows)`); continue; }
    await q(`DROP TABLE \`${t}\``);
    console.log(`dropped table ${t} (${n} rows; feature removed)`);
  }
  const cols = [];
  for (const c of ['comp_rate', 'bill_gst_on', 'bill_gst_rate']) if (await hasCol('settings', c)) cols.push(c);
  if (!cols.length) return;
  if (DRY) return console.log(`would drop settings.${cols.join(', settings.')}`);
  await q('ALTER TABLE `settings` ' + cols.map(c => `DROP COLUMN \`${c}\``).join(', '));
  console.log(`dropped settings.${cols.join(', settings.')} (GST % now comes from each GST number)`);
}

/** Running Pay later balance per customer (customers.due_paise) + a leaner bills index. */
async function duesColumn() {
  if (!(await hasCol('customers', 'due_paise'))) {
    if (DRY) console.log('would add customers.due_paise (+ index) and fill it from the bills');
    else {
      await q('ALTER TABLE `customers` ADD COLUMN `due_paise` BIGINT NOT NULL DEFAULT 0 AFTER `last_bill_at`, ADD INDEX `idx_due` (`due_paise`)');
      console.log('added customers.due_paise (running Pay later balance)');
    }
  }
  if (!DRY) {   // (re)fill from the bills: safe to run any time, also repairs a balance that drifted
    await q(`UPDATE customers c SET c.due_paise = ROUND(100 * (
               COALESCE((SELECT SUM(b.total - b.advance) FROM bills b WHERE b.customer_id = c.id AND b.paid_by = 'Later' AND b.status = 'ok'), 0)
             - COALESCE((SELECT SUM(p.amount) FROM dues_payments p WHERE p.customer_id = c.id), 0)))`);
  }
  const cols = (await q(`SELECT GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) FROM information_schema.STATISTICS
                          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bills' AND INDEX_NAME = 'idx_status_date'`)).col;
  if (cols && cols !== 'status,bill_date') {
    if (DRY) console.log('would slim bills.idx_status_date to (status, bill_date)');
    else { await q('ALTER TABLE `bills` DROP INDEX `idx_status_date`, ADD INDEX `idx_status_date` (`status`, `bill_date`)'); console.log('bills.idx_status_date slimmed to (status, bill_date)'); }
  }
}

/** Subscription & Admin UPI approval upgrade (safe to run repeatedly). */
async function subscriptionColumns() {
  // 1. users.role: allow 'admin'
  const roleType = (await q("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'")).col;
  if (roleType && !String(roleType).includes("'admin'")) {
    if (DRY) console.log("would add 'admin' to users.role");
    else { await q("ALTER TABLE `users` MODIFY `role` ENUM('owner','staff','admin') NOT NULL"); console.log("users.role: + 'admin'"); }
  }

  // 1b. users.billing_allowed & per-user plan window controlled by admin
  if (!(await hasCol('users', 'billing_allowed'))) {
    if (DRY) console.log('would add users.billing_allowed');
    else { await q('ALTER TABLE `users` ADD COLUMN `billing_allowed` TINYINT(1) NOT NULL DEFAULT 1 AFTER `active`'); console.log('added users.billing_allowed'); }
  }
  if (!(await hasCol('users', 'plan_expires_at'))) {
    if (DRY) console.log('would add users.plan, users.plan_started_at, users.plan_expires_at');
    else {
      await q("ALTER TABLE `users` ADD COLUMN `plan` ENUM('monthly','quarterly','yearly') NULL AFTER `billing_allowed`, ADD COLUMN `plan_started_at` DATETIME NULL AFTER `plan`, ADD COLUMN `plan_expires_at` DATETIME NULL AFTER `plan_started_at`");
      console.log('added users.plan, users.plan_started_at, users.plan_expires_at');
    }
  }

  // 2. kv.v: widen to TEXT for admin plans / settings JSON
  const kvType = (await q("SELECT DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kv' AND COLUMN_NAME = 'v'")).col;
  if (kvType && String(kvType).toLowerCase() !== 'text') {
    if (DRY) console.log('would widen kv.v to TEXT');
    else { await q('ALTER TABLE `kv` MODIFY `v` TEXT NOT NULL'); console.log('kv.v widened to TEXT'); }
  }

  // 3. settings: plan, plan_until, plan_started_at, plan_expires_at
  if (!(await hasCol('settings', 'plan_until'))) {
    if (DRY) console.log('would add settings.plan, settings.plan_until');
    else { await q("ALTER TABLE `settings` ADD COLUMN `plan` ENUM('monthly','quarterly','yearly') NULL AFTER `bill_gst_mode`, ADD COLUMN `plan_until` DATE NULL AFTER `plan`"); console.log('added settings.plan, settings.plan_until'); }
  }
  if (!(await hasCol('settings', 'plan_started_at'))) {
    if (DRY) console.log('would add settings.plan_started_at, settings.plan_expires_at');
    else {
      await q("ALTER TABLE `settings` ADD COLUMN `plan_started_at` DATETIME NULL AFTER `plan_until`, ADD COLUMN `plan_expires_at` DATETIME NULL AFTER `plan_started_at`");
      await q("UPDATE `settings` SET `plan_expires_at` = CONCAT(`plan_until`, ' 23:59:59') WHERE `plan_until` IS NOT NULL AND `plan_expires_at` IS NULL");
      console.log('added settings.plan_started_at, settings.plan_expires_at');
    }
  }

  // 4. plan_payments: convert legacy Razorpay columns to UPI + Admin verification layout
  if (await hasCol('plan_payments', 'order_id') && !(await hasCol('plan_payments', 'utr'))) {
    const n = Number((await q('SELECT COUNT(*) FROM plan_payments')).col);
    if (DRY) console.log(`would upgrade plan_payments to UPI verification layout (${n} rows)`);
    else if (n === 0) {
      await q('DROP TABLE plan_payments');
      await q(`CREATE TABLE IF NOT EXISTS plan_payments (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  plan        ENUM('monthly','quarterly','yearly') NOT NULL,
  plan_label  VARCHAR(60)  NOT NULL DEFAULT '',
  months      TINYINT UNSIGNED NOT NULL DEFAULT 1,
  amount      DECIMAL(10,2) NOT NULL,
  upi_id      VARCHAR(120) NOT NULL DEFAULT '',
  utr         VARCHAR(60)  NULL,
  payer_name  VARCHAR(80)  NOT NULL DEFAULT '',
  user_note   VARCHAR(255) NOT NULL DEFAULT '',
  status      ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  period_from DATETIME     NULL,
  period_to   DATETIME     NULL,
  admin_note  VARCHAR(255) NOT NULL DEFAULT '',
  created_by  INT UNSIGNED NULL,
  reviewed_by INT UNSIGNED NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME     NULL,
  KEY idx_status (status, created_at),
  KEY idx_utr (utr)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      console.log('plan_payments rebuilt for UPI + Admin verification');
    } else {
      await q(`ALTER TABLE \`plan_payments\`
        ADD COLUMN \`plan_label\` VARCHAR(60) NOT NULL DEFAULT '' AFTER \`plan\`,
        ADD COLUMN \`months\` TINYINT UNSIGNED NOT NULL DEFAULT 1 AFTER \`plan_label\`,
        ADD COLUMN \`upi_id\` VARCHAR(120) NOT NULL DEFAULT '' AFTER \`amount\`,
        ADD COLUMN \`utr\` VARCHAR(60) NULL AFTER \`upi_id\`,
        ADD COLUMN \`payer_name\` VARCHAR(80) NOT NULL DEFAULT '' AFTER \`utr\`,
        ADD COLUMN \`user_note\` VARCHAR(255) NOT NULL DEFAULT '' AFTER \`payer_name\`,
        ADD COLUMN \`period_from\` DATETIME NULL AFTER \`status\`,
        ADD COLUMN \`admin_note\` VARCHAR(255) NOT NULL DEFAULT '' AFTER \`period_to\`,
        ADD COLUMN \`reviewed_by\` INT UNSIGNED NULL AFTER \`created_by\`,
        ADD COLUMN \`reviewed_at\` DATETIME NULL AFTER \`created_at\`,
        MODIFY \`status\` ENUM('created','paid','refunded','pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
        MODIFY \`period_to\` DATETIME NULL`);
      await q("UPDATE `plan_payments` SET `utr` = COALESCE(`payment_id`, `order_id`), `admin_note` = `note`, `reviewed_at` = `paid_at`, `status` = CASE `status` WHEN 'paid' THEN 'approved' WHEN 'refunded' THEN 'rejected' ELSE 'cancelled' END");
      await q("ALTER TABLE `plan_payments` MODIFY `status` ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending'");
      console.log('plan_payments upgraded to UPI + Admin verification');
    }
  }

  // 5. Remove unused Razorpay KV keys & empty plan_autopay table
  if (!DRY) {
    await q("DELETE FROM `kv` WHERE `k` LIKE 'rzp\\_%'");
    if ((await tablesOf()).has('plan_autopay')) {
      const apCount = Number((await q('SELECT COUNT(*) FROM plan_autopay')).col);
      if (apCount === 0) { await q('DROP TABLE plan_autopay'); console.log('dropped unused plan_autopay'); }
    }
  }

  // 6. admin_notifications.reset_id for password-reset notifications
  if (!(await hasCol('admin_notifications', 'reset_id'))) {
    if (DRY) console.log('would add admin_notifications.reset_id');
    else {
      await q('ALTER TABLE `admin_notifications` ADD COLUMN `reset_id` INT UNSIGNED NULL AFTER `payment_id`, ADD INDEX `idx_reset` (`reset_id`)');
      console.log('added admin_notifications.reset_id');
    }
  }
}

/** Composite & query-driven indexes across users, bills, plan_payments, notifications & reset requests + log pruning. */
async function schemaOptimizations() {
  const indexes = [
    ['users', 'idx_billing_plan', '(`role`, `active`, `billing_allowed`, `plan_expires_at`)'],
    ['bills', 'idx_created_by', '(`created_by`)'],
    ['bills', 'idx_cancelled_by', '(`cancelled_by`)'],
    ['plan_payments', 'idx_status_reviewed', '(`status`, `reviewed_at`)'],
    ['plan_payments', 'idx_created_at', '(`created_at`)'],
    ['plan_payments', 'idx_plan_status', '(`plan`, `status`)'],
    ['plan_payments', 'idx_created_by', '(`created_by`)'],
    ['admin_notifications', 'idx_type_created', '(`type`, `created_at`)'],
    ['password_reset_requests', 'idx_ip_created', '(`ip`, `created_at`)'],
    ['password_reset_requests', 'idx_user_status', '(`user_id`, `status`)'],
  ];
  for (const [t, name, cols] of indexes) {
    const has = Number((await q(
      'SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
      [t, name],
    )).col);
    if (has) continue;
    if (DRY) { console.log(`would add index ${t}.${name}`); continue; }
    await q(`ALTER TABLE \`${t}\` ADD INDEX \`${name}\` ${cols}`);
    console.log(`added index ${t}.${name}`);
  }
  if (!DRY) {
    const s = await q('DELETE FROM sessions WHERE expires < UNIX_TIMESTAMP()');
    const a = await q('DELETE FROM login_attempts WHERE at < NOW() - INTERVAL 30 DAY');
    if (s.affected || a.affected) console.log(`pruned stale rows: ${s.affected} expired sessions, ${a.affected} old login_attempts`);
  }
}

const hasIndex = async (t, name) => Number((await q('SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?', [t, name])).col) > 0;
const colInfo = async (t, c) => (await q('SELECT DATA_TYPE t, NUMERIC_PRECISION p, NUMERIC_SCALE s FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [t, c])).row;
/** One ALTER, printed (or only told in a dry run). */
async function alter(sql, what) {
  if (DRY) return console.log(`would ${what}`);
  await q(sql);
  console.log(what);
}

/**
 * v4: decimal quantities + units, product price / HSN on bill lines, customer GSTIN + IGST, bill versions and revision
 * history, separate admin login limits, leaner indexes. Safe to run again.
 */
async function v4Upgrade() {
  // decimal quantities (2.5 kg) and a unit per product / bill line
  const qty = await colInfo('bill_items', 'qty');
  if (qty && String(qty.t).toLowerCase() !== 'decimal') await alter("ALTER TABLE `bill_items` MODIFY `qty` DECIMAL(10,3) NOT NULL", 'bill_items.qty: whole numbers → DECIMAL(10,3) (kg, litres …)');
  if (!(await hasCol('bill_items', 'unit'))) await alter("ALTER TABLE `bill_items` ADD COLUMN `unit` VARCHAR(12) NOT NULL DEFAULT '' AFTER `qty`", 'added bill_items.unit');
  if (!(await hasCol('products', 'unit'))) await alter("ALTER TABLE `products` ADD COLUMN `unit` VARCHAR(12) NOT NULL DEFAULT '' AFTER `hsn`", 'added products.unit');
  // GST % up to 100 fits (was DECIMAL(4,2): 100 % made saving a bill fail)
  const rate = await colInfo('bills', 'gst_rate');
  if (rate && Number(rate.p) < 5) await alter('ALTER TABLE `bills` MODIFY `gst_rate` DECIMAL(5,2) NOT NULL DEFAULT 0', 'bills.gst_rate widened to DECIMAL(5,2)');
  // edit safety: a version per bill (+ when it was last changed)
  if (!(await hasCol('bills', 'version'))) await alter("ALTER TABLE `bills` ADD COLUMN `version` INT UNSIGNED NOT NULL DEFAULT 0 AFTER `client_ref`, ADD COLUMN `updated_at` DATETIME NULL AFTER `created_at`", 'added bills.version, bills.updated_at');
  // admin logins counted apart from shop logins
  if (!(await hasCol('login_attempts', 'kind'))) await alter("ALTER TABLE `login_attempts` ADD COLUMN `kind` ENUM('shop','admin') NOT NULL DEFAULT 'shop' AFTER `id`", 'added login_attempts.kind (admin logins limited separately)');
  // indexes: add the new ones first (the customer foreign key needs one at all times), then drop what they replace
  const add = [
    ['login_attempts', 'idx_kind_success_at', '(`kind`, `success`, `at`)'],
    ['bills', 'idx_cust_dues', '(`customer_id`, `paid_by`, `status`)'],
    ['bills', 'idx_status_cust_date', '(`status`, `customer_id`, `bill_date`)'],
    ['audit_log', 'idx_user_at', '(`user_id`, `at`)'],
  ];
  for (const [t, name, cols] of add) if (!(await hasIndex(t, name))) await alter(`ALTER TABLE \`${t}\` ADD INDEX \`${name}\` ${cols}`, `added index ${t}.${name}`);
  const drop = [
    ['login_attempts', 'idx_success_at'],   // → idx_kind_success_at
    ['bills', 'idx_dues'],                  // → idx_cust_dues (per-customer lookups)
    ['bills', 'idx_customer'],              // a prefix of idx_cust_dues
    ['users', 'idx_role_active'],           // a prefix of idx_billing_plan
  ];
  for (const [t, name] of drop) if (await hasIndex(t, name)) await alter(`ALTER TABLE \`${t}\` DROP INDEX \`${name}\``, `dropped index ${t}.${name} (covered by a newer one)`);
}

/**
 * Every step above, in order. Safe to run again (each step checks first). Used by `npm run migrate` and by the server
 * itself on every start, so a deploy brings the database up to date on its own.
 */
export async function runMigrations() {
    console.log(`Database: ${cfg().db_name}`);
    await createSchema();
    await convertOldLayout();
    await widenPhones();
    await gstNumbers();
    await dropPrintMode();
    await perfIndexes();
    await normalizeCategories();
    await dropOldGst();
    await duesColumn();
    await subscriptionColumns();
    await schemaOptimizations();
    await v4Upgrade();
    const owner = (await q("SELECT email FROM users WHERE role = 'owner' AND active = 1 LIMIT 1")).row;
    console.log(owner ? `owner login: ${owner.email || '(no email yet: npm run set-login -- --email=...)'}` : 'no owner login yet: open the app to set it up (or npm run seed:demo)');
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.dirname, 'migrate.js');
// No top-level await: the host loads the server with require(), which refuses
// any module graph that awaits at the top level.
if (isCli) {
  (async () => {
    try {
      await withContext(newContext(), runMigrations);
    } catch (e) { console.error('✗ ' + (e?.message || e)); process.exitCode = 1; }
    await closePool();
    console.log(process.exitCode ? 'Stopped.' : 'Done.');
  })();
}
