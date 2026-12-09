/**
 * LOCAL ONLY — fills ONE shop with clean demo data for the nursery (Sri Ayyappa Bala Sai Nursery), straight into the
 * database (no HTTP). Replaces tests/reset_demo.py + tests/seed_demo.py.
 *
 *   npm run seed:demo -- --shop=3 [--password=Sabsn@2026] [--email=uppadakumaraswamy@gmail.com]
 *
 * 1. wipes the shop's bills, bill items, customers, dues payments, products, audit log, login attempts, purchases, GST filings
 * 2. settings = the nursery letterhead (composition scheme, A4 bills, bill numbers from 1)
 * 3. an owner login (made if the shop has none; --password also resets an existing owner's password),
 *    shop = Advanced plan, active, paid till today + 30 days, login email + mobile
 * 4. 17 nursery products (no photos) and 25 bills over the last 30 days (5 today), 1 cancelled, 4 Pay later + 1 part payment
 *
 * Refuses to run on the live server (https_only = true in shm-config.json).
 */
import { parseArgs } from 'node:util';
import { cfg, q, newContext, withContext, closePool, shopUse, shopPrefix, passwordHash, begin, commit, rollback,
  today, addDays, date, now, strtotime, randomHex, money, EMAIL_RE } from '../src/core.js';

const DEFAULT_PASSWORD = 'Sabsn@2026';
const DEFAULT_EMAIL = 'uppadakumaraswamy@gmail.com';   // from the letterhead
const OWNER_PHONE = '9849936169';
const DEVICE = 'Counter PC · Chrome';
const WIPE = ['bill_items', 'bills', 'customers', 'dues_payments', 'products', 'audit_log', 'login_attempts', 'purchases', 'gst_filings'];

let opt;
try {
  opt = parseArgs({ options: { shop: { type: 'string' }, password: { type: 'string' }, email: { type: 'string' }, help: { type: 'boolean', short: 'h' } }, strict: true }).values;
} catch (e) { console.error(e.message); process.exit(1); }
if (opt.help || !/^\d+$/.test(opt.shop ?? '') || Number(opt.shop) < 1) {
  console.log('Usage: npm run seed:demo -- --shop=ID [--password=...] [--email=...]   (LOCAL database only: wipes that shop\'s bills and products)');
  process.exit(opt.help ? 0 : 1);
}
let SHOP = Number(opt.shop || 0);   // 0 / not found → a new shop is made (empty database)
const PASSWORD = opt.password ?? DEFAULT_PASSWORD;
const EMAIL = String(opt.email ?? DEFAULT_EMAIL).trim().toLowerCase();
if (PASSWORD.length < 6) { console.error('--password: at least 6 letters'); process.exit(1); }
if (EMAIL.length > 120 || !EMAIL_RE.test(EMAIL)) { console.error(`Not a valid email: ${EMAIL}`); process.exit(1); }

const SETTINGS = {
  shop_name: 'Sri Ayyappa Bala Sai Nursery',
  tagline: 'Growers of Hybrid Flowers & Fruit Plants',
  bill_header: '|| OM SAI RAM ||',
  address: 'Lakshmi Vilas Bank, 9-283, Sai Baba Temple, Jakkampudi Nagar, Vemagiri, Kadiam, E.G. Dist., A.P. – 533 126',
  phone1: '98499 36169',
  phone2: '94903 78689',
  gstin: '37AESFS0219P1ZB',
  jurisdiction: 'Rajahmundry',
  terms: 'Plants once sold will not be taken back or exchanged.\nPlease water and care for the plants as advised; we are not responsible for them after they leave the nursery.',
  next_bill_no: 1,
  print_mode: 'a4',
  gst_scheme: 'composition',
  comp_rate: '1.00',
  bill_gst_on: 0,
};

// name, details, category, price ₹, HSN
const PRODUCTS = [
  ['Hybrid Rose', 'Grafted · 1.5 ft · mixed colours', 'Flowering plants', 120, '0602'],
  ['Hibiscus (Mandaram)', 'Double layer · red', 'Flowering plants', 80, '0602'],
  ['Jasmine (Mallepuvvu)', 'Madurai malli · bush', 'Flowering plants', 60, '0602'],
  ['Bougainvillea', 'Mixed colours · 2 ft', 'Flowering plants', 150, '0602'],
  ['Chrysanthemum (Chamanthi)', 'Yellow · in bloom', 'Flowering plants', 50, '0602'],
  ['Mango graft (Banganapalli)', 'Grafted · 3 ft', 'Fruit plants', 350, '0602'],
  ['Guava (Taiwan pink)', 'Layered · 2 ft', 'Fruit plants', 180, '0602'],
  ['Coconut seedling', 'East Coast Tall · 1 year', 'Fruit plants', 250, '0602'],
  ['Sapota graft (Kalipatti)', 'Grafted · 2.5 ft', 'Fruit plants', 220, '0602'],
  ['Lemon (Balaji)', 'Seedling · 2 ft', 'Fruit plants', 120, '0602'],
  ['Areca palm', '3 ft · bushy', 'Indoor plants', 450, '0602'],
  ['Money plant', 'Golden · hanging pot', 'Indoor plants', 90, '0602'],
  ['Snake plant', 'Laurentii · 1.5 ft', 'Indoor plants', 180, '0602'],
  ['Terracotta pot 10"', 'With drain hole', 'Pots & planters', 120, '6914'],
  ['Plastic grow bag', '15 × 15 in · UV treated', 'Pots & planters', 25, '3923'],
  ['Vermicompost 5 kg', 'Organic manure', 'Soil & manure', 150, '3101'],
  ['Cocopeat block', '5 kg · expands to 75 L', 'Soil & manure', 180, '5305'],
];

// name, mobile, GSTIN
const CUSTOMERS = [
  ['Ramesh Babu', '9848012345', ''],
  ['Lakshmi Prasanna', '9701234560', ''],
  ['K. Srinivasa Rao', '9849123456', ''],
  ['Padmavathi', '9440123456', ''],
  ['Venkatesh Naidu', '9490012345', ''],
  ['Durga Bhavani', '9177012345', ''],
  ['Sai Kiran', '9390012345', ''],
  ['Ravi Teja', '9010012345', ''],
  ['Anjali', '9963012345', ''],
  ['Godavari Farms', '9866012345', '37AAFFG1234K1Z8'],
  ['Satyanarayana Murthy', '9603012345', ''],
  ['Hotel Anand Regency', '9246012345', '37AABCA5678L1Z2'],
];
const LATER = [9, 10, 11, 4];   // these customers take plants on Pay later (one bill each)

/* repeatable "random": the same demo every run */
let seed = 20261209;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));

/** 25 bills: 20 on earlier days of the last 30 days, 5 today (before now). Sorted so bill No. order = time order. */
function schedule() {
  const t0 = strtotime('today'), nowS = now(), out = [];
  for (let i = 0; i < 20; i++) {
    const ago = between(1, 29), mins = between(8 * 60, 18 * 60 + 30);
    out.push(t0 - ago * 86400 + mins * 60 + between(0, 59));
  }
  for (let j = 0; j < 5; j++) out.push(Math.max(t0 + (j + 1) * 300, nowS - (5 - j) * 47 * 60 - between(0, 600)));
  return out.sort((a, b) => a - b);
}

async function run() {
  console.log(`Database: ${cfg().db_name} · shop #${SHOP}`);
  let shop = SHOP ? (await q('SELECT * FROM shops WHERE id = ?', [SHOP])).row : null;
  if (!shop) {   // empty / new database: make the nursery's shop (same as the bot's "New Shop")
    const { shopCreate } = await import('../src/modules/license.js');
    const [id] = await shopCreate('Sri Ayyappa Bala Sai Nursery', '9849936169', 'advanced', addDays(today(), 30));
    console.log(`Shop #${SHOP || '?'} not found: made a new shop #${id} "Sri Ayyappa Bala Sai Nursery"`);
    SHOP = id;
    shop = (await q('SELECT * FROM shops WHERE id = ?', [SHOP])).row;
  }
  const p = shopPrefix(SHOP);
  for (const t of ['settings', 'users', ...WIPE]) {
    if (!(await q('SHOW TABLES LIKE ?', [`${p}${t}`.replace(/_/g, '\\_')])).rows.length) throw new Error(`Table ${p}${t} is missing: run "npm run migrate" first`);
  }
  const billCols = (await q(`SHOW COLUMNS FROM \`${p}bills\``)).rows.map(r => r.Field);
  if (!billCols.includes('sl_no') || !billCols.includes('kind')) throw new Error('Old database: run "npm run migrate" first');
  shopUse(SHOP);

  /* 1. wipe */
  await q('SET FOREIGN_KEY_CHECKS = 0');
  try { for (const t of WIPE) await q(`TRUNCATE TABLE {${t}}`); }
  finally { await q('SET FOREIGN_KEY_CHECKS = 1'); }
  await q('DELETE FROM kv WHERE k = ?', [`dues_seen_${SHOP}`]);   // bill ids start again from 1
  console.log(`1. wiped: ${WIPE.join(', ')}`);

  /* 2. letterhead settings (only columns this database has) */
  await q('INSERT IGNORE INTO {settings} (id, shop_name, terms) VALUES (1, ?, ?)', [SETTINGS.shop_name, SETTINGS.terms]);
  const setCols = new Set((await q('SHOW COLUMNS FROM {settings}')).rows.map(r => r.Field));
  const set = Object.entries(SETTINGS).filter(([k]) => setCols.has(k));
  await q(`UPDATE {settings} SET ${set.map(([k]) => `\`${k}\` = ?`).join(', ')} WHERE id = 1`, set.map(([, v]) => v));
  console.log(`2. settings: ${SETTINGS.shop_name} (composition ${SETTINGS.comp_rate}%, A4)`);

  /* 3. owner login + plan */
  let owner = (await q("SELECT id, phone FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")).row;
  let passNote;
  if (!owner) {
    const r = await q("INSERT INTO {users} (name, role, phone, pin_hash) VALUES ('Owner', 'owner', ?, ?)", [OWNER_PHONE, passwordHash(PASSWORD)]);
    owner = { id: r.insertId, phone: OWNER_PHONE };
    passNote = PASSWORD;
    console.log(`3. owner login made (user #${owner.id})`);
  } else if (opt.password !== undefined) {
    await q("UPDATE {users} SET pin_hash = ?, login_ver = login_ver + 1, phone = IF(phone = '', ?, phone) WHERE id = ?", [passwordHash(PASSWORD), OWNER_PHONE, owner.id]);
    passNote = PASSWORD;
    console.log(`3. owner #${owner.id}: password changed (other phones log in again)`);
  } else {
    passNote = '(unchanged — run with --password=... to set it)';
    console.log(`3. owner #${owner.id} kept`);
  }
  const ownerId = Number(owner.id);
  const shopCols = new Set((await q('SHOW COLUMNS FROM shops')).rows.map(r => r.Field));
  const up = { plan: 'advanced', status: 'active', valid_till: addDays(today(), 30), first_paid: 1, pin_reset: 0, reset_code: null, owner_phone: OWNER_PHONE };
  let loginEmail = shop.owner_email || null;
  if (shopCols.has('owner_email')) {
    const other = (await q('SELECT id FROM shops WHERE owner_email = ? AND id <> ?', [EMAIL, SHOP])).col;
    if (other) console.log(`   ${EMAIL} is already the login of shop #${other}: login email left as ${loginEmail || '(none)'}`);
    else { up.owner_email = EMAIL; loginEmail = EMAIL; }
  }
  const su = Object.entries(up).filter(([k]) => shopCols.has(k));
  await q(`UPDATE shops SET ${su.map(([k]) => `\`${k}\` = ?`).join(', ')} WHERE id = ?`, [...su.map(([, v]) => v), SHOP]);
  console.log(`   shop: Advanced plan, active, paid till ${up.valid_till}`);

  /* 4. products (no photos) */
  const prod = [];
  for (const [name, details, category, price, hsn] of PRODUCTS) {
    const r = await q('INSERT INTO {products} (name, details, category, price, hsn, barcode, photo, photo_name, active) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, 1)', [name, details, category, money(price * 100), hsn]);
    prod.push({ id: r.insertId, name, details, hsn, category, rate: price * 100 });
  }
  console.log(`4. ${prod.length} products`);

  /* 5. bills — the same rows bills/create writes (composition scheme: no GST on the bill, taxable = amount) */
  const times = schedule();
  const laterAt = new Set([3, 9, 15, 21]);   // which bills are Pay later
  const bills = [];
  let li = 0;
  for (let k = 0; k < times.length; k++) {
    const ts = times[k], d = date('Y-m-d', ts), t = date('H:i:s', ts), at = `${d} ${t}`;
    const later = laterAt.has(k);
    const [name, phone, gstin] = later ? CUSTOMERS[LATER[li++ % LATER.length]] : pick(CUSTOMERS);
    const paid = later ? 'Later' : rnd() < 0.6 ? 'UPI' : 'Cash';
    const nLines = between(1, 5), used = new Set(), lines = [];
    while (lines.length < nLines) {
      const pr = pick(prod);
      if (used.has(pr.id)) continue;
      used.add(pr.id);
      const qty = pr.category === 'Pots & planters' ? between(2, 10) : pr.category === 'Fruit plants' ? between(1, 3) : between(1, 5);
      lines.push({ ...pr, qty, amount: pr.rate * qty });
    }
    const total = lines.reduce((s, l) => s + l.amount, 0), pieces = lines.reduce((s, l) => s + l.qty, 0);
    await begin();
    try {
      const no = Number((await q('SELECT next_bill_no FROM {settings} WHERE id = 1 FOR UPDATE')).col);
      await q('UPDATE {settings} SET next_bill_no = ? WHERE id = 1', [no + 1]);
      await q(`INSERT INTO {customers} (name, phone, gstin, last_bill_at) VALUES (?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE name = VALUES(name), gstin = IF(VALUES(gstin) = "", gstin, VALUES(gstin)), last_bill_at = VALUES(last_bill_at)`, [name, phone, gstin, at]);
      const cid = Number((await q('SELECT id FROM {customers} WHERE phone = ?', [phone])).col);
      const r = await q(`INSERT INTO {bills} (bill_no, sl_no, bill_date, bill_time, customer_id, customer_name, customer_phone, customer_gstin, total, gst_mode, gst_rate, taxable, cgst, sgst, igst, round_off,
                          items_count, paid_by, kind, status, created_by, device_name, client_ref, created_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', '0.00', ?, '0.00', '0.00', '0.00', '0.00', ?, ?, 'normal', 'ok', ?, ?, ?, ?)`,
        [no, String(no), d, t, cid, name, phone, gstin, money(total), money(total), pieces, paid, ownerId, DEVICE, randomHex(16), at]);
      for (const [sort, l] of lines.entries()) {
        await q('INSERT INTO {bill_items} (bill_id, product_id, name, details, hsn, qty, rate, amount, taxable, tax, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [r.insertId, l.id, l.name, l.details, l.hsn, l.qty, money(l.rate), money(l.amount), money(l.amount), '0.00', sort]);
      }
      await commit();
      bills.push({ id: r.insertId, no, d, ts, at, paid, total, cid, name });
    } catch (e) { await rollback(); throw e; }
  }

  // one cancelled bill (an earlier Cash/UPI bill)
  const cx = bills.find((b, i) => i >= 6 && b.paid !== 'Later');
  await q("UPDATE {bills} SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = ? WHERE id = ? AND status = 'ok'",
    ['Customer changed the plant variety', ownerId, date('Y-m-d H:i:s', cx.ts + 20 * 60), cx.id]);

  // part payment on the oldest Pay later bill
  const lb = bills.find(b => b.paid === 'Later');
  const part = Math.max(1000, Math.floor(lb.total / 2 / 1000) * 1000);   // about half, in whole ₹10s
  const paidAt = Math.min(now() - 3600, lb.ts + 3 * 86400);
  if (part < lb.total) {
    await q('INSERT INTO {dues_payments} (customer_id, amount, method, note, paid_at, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      [lb.cid, money(part), 'UPI', 'Part payment', date('Y-m-d H:i:s', paidAt), ownerId]);
  }

  /* summary */
  const td = today();
  const ok = bills.filter(b => b.id !== cx.id);
  const tToday = ok.filter(b => b.d === td);
  const dues = ok.filter(b => b.paid === 'Later').reduce((s, b) => s + b.total, 0) - (part < lb.total ? part : 0);
  console.log(`5. ${bills.length} bills (${bills[0].d} → ${td}), 1 cancelled (No.${cx.no}), ${tToday.length} today = ₹${money(tToday.reduce((s, b) => s + b.total, 0))}`);
  console.log(`   Pay later: ${bills.filter(b => b.paid === 'Later').length} bills, ₹${money(part)} received from ${lb.name}, still due ₹${money(dues)}`);
  console.log('');
  console.log(`Done. Log in to shop #${SHOP}:`);
  console.log(`  email:    ${loginEmail || '(no login email column: run "npm run migrate")'}`);
  console.log(`  password: ${passNote}`);
}

try {
  if (cfg().https_only) {
    console.error('Refused: https_only is true in the config — this looks like the LIVE server. The demo seed wipes bills; local databases only.');
    process.exit(1);
  }
} catch (e) { console.error(e.message); process.exit(1); }
try {
  await withContext(newContext(), run);
} catch (e) {
  console.error(`Seed stopped: ${e.message}`);
  process.exitCode = 1;
} finally {
  await closePool();
}
