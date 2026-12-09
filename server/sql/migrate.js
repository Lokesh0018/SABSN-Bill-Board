/**
 * SHM Billing — ONE upgrade script for any existing v2+ database (command line, safe to run again).
 * Replaces migrate-v21.php … migrate-v25.php. Every change is made only when it is missing.
 *
 *   npm run migrate                                           (the SABSN shop gets the letterhead login email)
 *   npm run migrate -- --shop=1 --email=name@gmail.com       (choose the shop and the login email)
 *
 * What it does:
 *   central  — central.sql tables (CREATE TABLE IF NOT EXISTS) + the Node `sessions` table
 *              v2.1: shops.bill_day / reset_code / key_enc / AutoPay columns · payments 'autopay' + rzp_order_id
 *              v2.2: shops.first_paid · shop_devices "stay logged in" token · payments.gst_paise
 *              v2.8: shops.owner_email (+ unique key)
 *              any other column of central.sql that an old database still lacks
 *   each shop — missing tables from shop-tables.sql (e.g. dues_payments, v2.2)
 *              v2.1: users.phone + login_ver · bills.device_name · settings.gst_scheme 'none' (no GSTIN)
 *                    owner without a mobile → one-time reset code (owner sets mobile + password once)
 *              2026-10-09: GST on bills (settings.bill_gst_* · bills.gst_mode … round_off · bill_items.taxable/tax)
 *              v2.2: bills.paid_by 'Later' (Pay later)
 *              v2.6: bills.kind / advance / advance_by (Custom Bill) · v2.7: bills.sl_no
 *              any other column of shop-tables.sql that an old shop still lacks
 *   login    — v2.8: the owner's login email (never takes an email another shop already uses)
 *
 * NOT here: the one-time v1 → v2 move (migrate-v2.php: single-shop tables renamed to s1_…). A v1 database must be moved first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { cfg, q, newContext, withContext, closePool, shopPrefix, randomInt, sha256, h, date, logError, EMAIL_RE } from '../src/core.js';

const DEFAULT_EMAIL = 'uppadakumaraswamy@gmail.com';   // from the Sri Ayyappa Bala Sai Nursery letterhead
const DIR = import.meta.dirname;
const SESSIONS_SQL = `CREATE TABLE IF NOT EXISTS sessions (id CHAR(64) NOT NULL PRIMARY KEY, data MEDIUMTEXT NOT NULL, expires INT UNSIGNED NOT NULL, KEY idx_expires (expires)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
const DEFAULT_TERMS = 'Goods once sold will not be taken back or exchanged.\nOur responsibility ceases once the goods leave our premises.';

let opt;
try {
  opt = parseArgs({ options: { shop: { type: 'string' }, email: { type: 'string' }, help: { type: 'boolean', short: 'h' } }, strict: true }).values;
} catch (e) { console.error(e.message); process.exit(1); }
if (opt.help) {
  console.log('Usage: node server/sql/migrate.js [--shop=ID] [--email=name@gmail.com]');
  process.exit(0);
}

/* ---------------- small helpers ---------------- */
/** A .sql file → statements: `-- comments` removed, split on ";" at the end of a line. */
function sqlStatements(text) {
  return text.replace(/--(?=\s|$).*$/gm, '').split(/;\s*$/m).map(s => s.trim()).filter(Boolean);
}
/** CREATE TABLE statements of a .sql file → { table: { stmt, cols: [[name, definition], …] } } (file order kept). */
function tableDefs(text) {
  const out = {};
  for (const stmt of sqlStatements(text)) {
    const m = stmt.match(/^CREATE TABLE IF NOT EXISTS `?(\w+)`?\s*\(([\s\S]*)\)\s*ENGINE/i);
    if (!m) continue;
    const cols = [];
    for (const line of m[2].split('\n')) {
      const c = line.trim().replace(/,$/, '').match(/^([a-z_][a-z0-9_]*)\s+(.+)$/);
      if (c && !/^(KEY|UNIQUE|CONSTRAINT|PRIMARY|INDEX|FOREIGN|CHECK)$/i.test(c[1])) cols.push([c[1], c[2]]);
    }
    out[m[1]] = { stmt, cols };
  }
  return out;
}
const like = s => s.replace(/[\\%_]/g, m => '\\' + m);
const hasTable = async t => (await q('SHOW TABLES LIKE ?', [like(t)])).rows.length > 0;
/** Column name → type (e.g. "enum('Cash','UPI')"). */
async function columns(t) {
  const m = new Map();
  for (const r of (await q(`SHOW COLUMNS FROM \`${t}\``)).rows) m.set(r.Field, String(r.Type));
  return m;
}
const count = async t => Number((await q(`SELECT COUNT(*) FROM \`${t}\``)).col);

/** Adds every column of the .sql definition the table still lacks (after the column before it in the file). */
async function addMissingColumns(t, def, done) {
  let cols = await columns(t), prev = null;
  for (const [name, d] of def.cols) {
    if (!cols.has(name) && !/AUTO_INCREMENT|PRIMARY KEY/i.test(d)) {
      await q(`ALTER TABLE \`${t}\` ADD \`${name}\` ${d}${prev && cols.has(prev) ? ` AFTER \`${prev}\`` : ''}`);
      done.push(`${name} added`);
      cols = await columns(t);
    }
    prev = name;
  }
}

/** Admin Telegram message (same as the PHP tg_admins): tg_dry writes it to the log, no token = nothing sent. */
async function tgAdmins(html) {
  const c = cfg();
  const chats = (Array.isArray(c.tg_admin_chats) ? c.tg_admin_chats : String(c.tg_admin_chats ?? '').split(','))
    .map(x => Number(String(x).trim())).filter(Boolean);
  if (c.tg_dry) {
    try { fs.mkdirSync(c.log_dir, { recursive: true }); fs.appendFileSync(path.join(c.log_dir, 'telegram-dry.log'), `${date('c')} sendMessage ${JSON.stringify({ chats, text: html })}\n`); } catch { /* local only */ }
    return;
  }
  if (!c.tg_token || !chats.length) return;
  for (const chat_id of chats) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${c.tg_token}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ chat_id, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
      });
      if (!r.ok) logError(`telegram sendMessage failed: ${(await r.text()).slice(0, 300)}`);
    } catch (e) { logError(`telegram sendMessage failed: ${e.message}`); }
  }
}

/* ---------------- 1. central tables ---------------- */
async function central() {
  const text = fs.readFileSync(path.join(DIR, 'central.sql'), 'utf8');
  const defs = tableDefs(text);
  const missing = [];
  for (const t of new Set([...Object.keys(defs), 'sessions'])) if (!(await hasTable(t))) missing.push(t);
  for (const stmt of sqlStatements(text)) await q(stmt);
  await q(SESSIONS_SQL);   // also in central.sql; kept here so an older central.sql copy still gets it
  console.log(missing.length ? `central: tables made: ${missing.join(', ')}` : 'central: all tables there');

  // v2.1
  let sc = await columns('shops');
  if (!sc.has('bill_day')) { await q('ALTER TABLE shops ADD bill_day TINYINT UNSIGNED NULL AFTER extra_devices'); await q('UPDATE shops SET bill_day = DAY(valid_till)'); console.log('shops: billing day added'); }
  if (!sc.has('reset_code')) { await q('ALTER TABLE shops ADD reset_code CHAR(64) NULL AFTER pin_reset'); console.log('shops: reset code column added'); }
  if (!sc.has('key_enc')) { await q('ALTER TABLE shops ADD key_enc VARCHAR(255) NULL AFTER key_hint'); console.log('shops: key box added'); }
  if (!sc.has('sub_id')) { await q("ALTER TABLE shops ADD sub_id VARCHAR(40) NULL AFTER key_enc, ADD sub_status VARCHAR(20) NOT NULL DEFAULT '' AFTER sub_id, ADD sub_plan VARCHAR(20) NOT NULL DEFAULT '' AFTER sub_status"); console.log('shops: AutoPay columns added'); }
  let pc = await columns('payments');
  if (!pc.get('method')?.includes("'autopay'")) { await q("ALTER TABLE payments MODIFY method ENUM('razorpay','cash','free','autopay') NOT NULL"); console.log('payments: AutoPay method added'); }
  if (!pc.has('rzp_order_id')) { await q('ALTER TABLE payments ADD rzp_order_id VARCHAR(40) NULL AFTER status, ADD UNIQUE KEY uq_order (rzp_order_id)'); console.log('payments: order column added'); }
  // v2.2
  sc = await columns('shops');
  if (!sc.has('first_paid')) { await q('ALTER TABLE shops ADD first_paid TINYINT(1) NOT NULL DEFAULT 1 AFTER bill_day'); console.log('shops: first payment flag added (all old shops = paid)'); }
  if (!(await columns('shop_devices')).has('login_hash')) { await q('ALTER TABLE shop_devices ADD login_hash CHAR(64) NULL AFTER last_used, ADD login_uid INT UNSIGNED NULL AFTER login_hash, ADD login_ver INT UNSIGNED NULL AFTER login_uid'); console.log('devices: stay-logged-in token added'); }
  pc = await columns('payments');
  if (!pc.has('gst_paise')) { await q('ALTER TABLE payments ADD gst_paise INT UNSIGNED NOT NULL DEFAULT 0 AFTER amount'); console.log('payments: GST column added'); }
  // v2.8
  if (!(await columns('shops')).has('owner_email')) { await q('ALTER TABLE shops ADD owner_email VARCHAR(120) NULL AFTER owner_phone, ADD UNIQUE KEY uq_owner_email (owner_email)'); console.log('shops.owner_email column added'); }
  // anything else central.sql has that this database lacks
  for (const [t, def] of Object.entries(defs)) {
    const done = [];
    await addMissingColumns(t, def, done);
    if (done.length) console.log(`${t}: ${done.join(', ')}`);
  }
}

/* ---------------- 2. every shop ---------------- */
async function shops() {
  const text = fs.readFileSync(path.join(DIR, 'shop-tables.sql'), 'utf8');
  const resetMsgs = [];
  for (const { id, name } of (await q('SELECT id, name FROM shops ORDER BY id')).rows) {
    const p = shopPrefix(id), done = [];
    const defs = tableDefs(text.replaceAll('{p}', p));

    // missing tables (the file's order makes linked tables after the ones they point to)
    for (const [t, def] of Object.entries(defs)) {
      if (await hasTable(t)) continue;
      await q(def.stmt);
      if (t === `${p}settings`) await q(`INSERT IGNORE INTO \`${p}settings\` (id, shop_name, terms) VALUES (1, ?, ?)`, [name, DEFAULT_TERMS]);
      done.push(`${t.slice(p.length)} table made`);
    }

    // v2.1: login mobile + password version · which phone made the bill · GST type 'none'
    if (!(await columns(`${p}users`)).has('phone')) { await q(`ALTER TABLE \`${p}users\` ADD phone VARCHAR(10) NOT NULL DEFAULT '' AFTER role, ADD login_ver INT UNSIGNED NOT NULL DEFAULT 0 AFTER phone`); done.push('users: login mobile'); }
    if (!(await columns(`${p}bills`)).has('device_name')) { await q(`ALTER TABLE \`${p}bills\` ADD device_name VARCHAR(100) NOT NULL DEFAULT '' AFTER created_by`); done.push('bills: device name'); }
    let setc = await columns(`${p}settings`);
    if (!setc.get('gst_scheme')?.includes("'none'")) {
      await q(`ALTER TABLE \`${p}settings\` MODIFY gst_scheme ENUM('none','composition','regular') NOT NULL DEFAULT 'none'`);
      await q(`UPDATE \`${p}settings\` SET gst_scheme = 'none' WHERE gstin = ''`);
      done.push("settings: GST type 'none' (no GSTIN)");
    }

    // 2026-10-09: GST on bills (a shop moved from a v1 database made before that date)
    setc = await columns(`${p}settings`);
    if (!setc.has('bill_gst_on')) {
      await q(`ALTER TABLE \`${p}settings\` ADD bill_gst_on TINYINT(1) NOT NULL DEFAULT 0 AFTER comp_rate, ADD bill_gst_rate DECIMAL(4,2) NOT NULL DEFAULT 18.00 AFTER bill_gst_on, ADD bill_gst_mode ENUM('add','incl') NOT NULL DEFAULT 'add' AFTER bill_gst_rate`);
      done.push('settings: GST on bills');
    }
    if (!(await columns(`${p}bills`)).has('gst_mode')) {
      await q(`ALTER TABLE \`${p}bills\` ADD gst_mode ENUM('none','add','incl') NOT NULL DEFAULT 'none' AFTER total, ADD gst_rate DECIMAL(4,2) NOT NULL DEFAULT 0 AFTER gst_mode,
               ADD taxable DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER gst_rate, ADD cgst DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER taxable, ADD sgst DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER cgst,
               ADD igst DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER sgst, ADD round_off DECIMAL(6,2) NOT NULL DEFAULT 0 AFTER igst`);
      await q(`UPDATE \`${p}bills\` SET taxable = total WHERE gst_mode = 'none'`);
      done.push('bills: GST columns');
    }
    if (!(await columns(`${p}bill_items`)).has('tax')) {
      const ic = await columns(`${p}bill_items`);
      await q(`ALTER TABLE \`${p}bill_items\` ${ic.has('taxable') ? '' : 'ADD taxable DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER amount, '}ADD tax DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER taxable`);
      await q(`UPDATE \`${p}bill_items\` SET taxable = amount WHERE tax = 0`);
      done.push('bill items: GST columns');
    }

    // v2.2: Pay later
    if (!(await columns(`${p}bills`)).get('paid_by')?.includes("'Later'")) { await q(`ALTER TABLE \`${p}bills\` MODIFY paid_by ENUM('Cash','UPI','Later') NOT NULL`); done.push('Pay later added'); }

    // v2.6: Custom Bill · v2.7: the shop's own Sl. No. (only ADD empty columns; old bills are not changed)
    if (!(await columns(`${p}bills`)).has('kind')) {
      const before = await count(`${p}bills`);
      await q(`ALTER TABLE \`${p}bills\` ADD kind ENUM('normal','custom') NOT NULL DEFAULT 'normal' AFTER paid_by,
               ADD advance DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER kind, ADD advance_by ENUM('','Cash','UPI') NOT NULL DEFAULT '' AFTER advance`);
      done.push(`Custom Bill columns added (bills before ${before}, after ${await count(`${p}bills`)})`);
    }
    if (!(await columns(`${p}bills`)).has('sl_no')) {
      const before = await count(`${p}bills`);
      await q(`ALTER TABLE \`${p}bills\` ADD sl_no VARCHAR(20) NOT NULL DEFAULT '' AFTER bill_no`);
      done.push(`Sl. No. column added (bills before ${before}, after ${await count(`${p}bills`)})`);
    }

    // anything else shop-tables.sql has that this shop lacks
    for (const [t, def] of Object.entries(defs)) {
      const d = [];
      await addMissingColumns(t, def, d);
      if (d.length) done.push(`${t.slice(p.length)}: ${d.join(', ')}`);
    }

    // v2.1: an owner without a login mobile (old 6-digit PIN) sets mobile + password once, with a one-time code
    const needLogin = Number((await q(`SELECT COUNT(*) FROM \`${p}users\` WHERE role = 'owner' AND active = 1 AND phone = ''`)).col) > 0;
    if (needLogin && !Number((await q('SELECT COUNT(*) FROM shops WHERE reset_code IS NOT NULL AND id = ?', [id])).col)) {
      const code = String(randomInt(100000, 999999));
      await q('UPDATE shops SET pin_reset = 1, reset_code = ? WHERE id = ?', [sha256(`reset|${id}|${code}`), id]);
      resetMsgs.push(`🔓 <b>${h(name)}</b> moved to mobile + password login. Reset code: <code>${code}</code> (send it to the owner, it works once)`);
      done.push(`asks owner for mobile + password · RESET CODE ${code}`);
    }
    console.log(`shop #${id}: ${done.length ? done.join(', ') : 'already up to date'}`);
  }
  if (resetMsgs.length) await tgAdmins(resetMsgs.join('\n\n'));   // the codes also reach the admin on Telegram
}

/* ---------------- 3. the owner's login email (v2.8) ---------------- */
async function loginEmail() {
  const email = String(opt.email ?? DEFAULT_EMAIL).trim().toLowerCase();
  if (email.length > 120 || !EMAIL_RE.test(email)) { console.error(`Not a valid email: ${email}`); process.exitCode = 1; return; }
  const list = (await q('SELECT id, name, owner_email FROM shops ORDER BY id')).rows;
  if (!list.length) { console.log('login email: no shops yet'); return; }
  if (opt.shop === undefined) {
    const has = list.find(s => s.owner_email === email);
    if (has) { console.log(`shop #${has.id} ${has.name}: login email already ${email}`); return; }
  }
  let id;
  if (opt.shop !== undefined) id = Number(opt.shop);
  else if (list.length === 1) id = Number(list[0].id);
  else {
    id = Number(list.find(s => /sabsn|ayyappa/i.test(String(s.name)))?.id || 0);
    if (!id) {   // the tables are done; only the email waits for the owner to choose
      console.log('login email: more than one shop, run again with --shop=ID --email=...');
      for (const s of list) console.log(`  #${s.id} ${s.name} ${s.owner_email || '(no email)'}`);
      return;
    }
  }
  const shop = list.find(s => Number(s.id) === id);
  if (!shop) { console.error(`Shop #${opt.shop} not found`); process.exitCode = 1; return; }
  const other = (await q('SELECT id FROM shops WHERE owner_email = ? AND id <> ?', [email, id])).col;
  if (other) { console.error(`${email} is already the login of shop #${other}`); process.exitCode = 1; return; }
  if (shop.owner_email && opt.email === undefined) { console.log(`shop #${id} ${shop.name}: login email already ${shop.owner_email} (unchanged)`); return; }
  if (shop.owner_email === email) { console.log(`shop #${id} ${shop.name}: login email already ${email}`); return; }
  await q('UPDATE shops SET owner_email = ? WHERE id = ?', [email, id]);
  await q('INSERT INTO admin_log (shop_id, action, detail, at) VALUES (?, ?, ?, NOW())', [id, 'login_email', email]);
  console.log(`shop #${id} ${shop.name}: login email set to ${email} (password unchanged)`);
}

try {
  await withContext(newContext(), async () => {
    console.log(`Database: ${cfg().db_name}`);
    await central();
    await shops();
    await loginEmail();
  });
  console.log('Done.');
} catch (e) {
  console.error(`Migration stopped: ${e.message}`);
  process.exitCode = 1;
} finally {
  await closePool();
}
