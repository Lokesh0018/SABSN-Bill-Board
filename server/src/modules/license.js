/**
 * Shops, license keys, plans, devices (port of api/lib/license.php).
 * A device works only after its license key is entered (license/activate). The key decides the shop; the shop decides
 * which tables (s<ID>_…) every query uses. Plans are monthly; after the paid date + GRACE_DAYS the shop is read-only.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  q, out, fail, body, cfg, clientIp, getCookie, setCookie, DEVICE_COOKIE, SERVER_DIR, shopUse, shopId, shopPrefix,
  sha256, randomInt, randomHex, sleep, date, strtotime, now, cached, needOwner, audit, strOf, begin, commit,
  sessionSet, sessionRegenerate, session, mbSubstr, h, phpRound,
} from '../core.js';
import { deviceName } from './auth.js';
import { autopayPublic, autopaySync, rzpReady, tgAdmins } from './pay.js';

export const GRACE_DAYS = 3;          // days after valid_till that still work normally (with a red "Pay now" banner)
export const KEY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';   // no 0/O, 1/I/L: easy to read out on the phone
export const LICENSE_FAILS_PER_IP = 10;     // wrong keys per IP / hour
export const LICENSE_FAILS_ALL = 200;       // wrong keys from everyone / hour
export const PRICE_MAX = 99999;
export const PLAN_GST_RATE = 18;   // GST on the plan price (SHM Technologies, GSTIN in the server config)
export const QUIET_DAYS = 60;   // not paid for 60+ days: shown apart in the bot, not counted as money to come

/* ---- small PHP helpers (local) ---- */
/** (int)$v */
export function phpInt(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string') { const m = v.match(/^\s*[+-]?\d+/); return m ? parseInt(m[0], 10) : 0; }
  return 0;
}
/** (string)$v */
export const phpStr = v => (v === null || v === undefined || v === false ? '' : v === true ? '1' : String(v));
/** PHP truthiness ('' / '0' / 0 / null / [] are false) */
export function truthy(v) {
  if (v === null || v === undefined || v === false || v === 0 || v === '' || v === '0') return false;
  if (typeof v === 'number') return !Number.isNaN(v) && v !== 0;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object' && !Buffer.isBuffer(v)) return Object.keys(v).length > 0;
  return true;
}
/** isset($arr[$k]) for plain objects (own keys only) */
export const hasKey = (o, k) => o !== null && typeof o === 'object' && Object.hasOwn(o, k) && o[k] !== null && o[k] !== undefined;

/** The three plans. Prices in rupees per month (the amount the shop pays). */
/** Plans with today's prices: the admin can change a price from the bot (💲 Prices), saved as kv price_<plan>. */
export async function plans(fresh = false) {
  const p = await cached('plans', async () => {
    const x = basePlans();
    try {
      for (const r of (await q("SELECT k, v FROM kv WHERE k LIKE 'price\\_%'")).rows) {
        const id = String(r.k).slice(6), v = String(r.v ?? '');
        if (Object.hasOwn(x, id) && /^\d+$/.test(v) && parseInt(v, 10) >= 1) x[id].price = parseInt(v, 10);
      }
    } catch { /* no kv table yet: list prices */ }
    return x;
  }, fresh);
  return structuredClone(p);   // PHP arrays are copies: a caller changing a plan never changes the list
}
/** paise of GST on a plan price in rupees: ₹499 → 8982 (₹89.82) — sync */
export function planGstPaise(price) { return phpRound(phpInt(price) * PLAN_GST_RATE); }
/** what the shop pays for one month, in paise: ₹499 + 18% = 58882 (₹588.82) — sync */
export function planTotalPaise(price) { return phpInt(price) * 100 + planGstPaise(price); }
/** a plan as the app shows it: price + GST + total (rupees) — sync */
export function planOut(id, p) { return { id, ...p, gst: planGstPaise(p.price) / 100, total: planTotalPaise(p.price) / 100, gst_rate: PLAN_GST_RATE }; }
/** the shop's own price for a plan (a test price in the config wins) */
export async function planFor(shop, plan) { return planOf({ ...shop, plan }); }
/** sync */
export function basePlans() {
  return {
    standard: { name: 'Standard', price: 499, tag: 'For a small shop with one counter',
      features: [] },
    pro: { name: 'Pro', price: 699, tag: 'Most shops pick this', popular: true,
      features: ['import', 'scan', 'reports_full', 'gst', 'gst_bills'] },
    advanced: { name: 'Advanced', price: 999, tag: 'Everything, for growing shops',
      features: ['import', 'scan', 'reports_full', 'gst', 'gst_bills', 'purchases', 'ca_pack', 'backup', 'priority'] },
  };
}
/** What each feature means, in the order shown on the plan cards. — sync */
export function planFeatureList() {
  return [
    ['core', 'New Bill, Bills, Products, Customers'],
    ['core', 'A4 bill + 3-inch receipt, PDF, WhatsApp share'],
    ['core', 'Bills history + Excel download'],
    ['core', 'Basic reports: sales, bills, Cash / UPI'],
    ['core', 'Unlimited phones + computers (you see and remove them)'],
    ['import', 'Excel product import + bulk photos'],
    ['reports_full', 'Full reports: trends, top products, best day, customers'],
    ['gst', 'GST section: CMP-08, GSTR-4, HSN, reminders'],
    ['gst_bills', 'GST on bills (Tax Invoice, CGST / SGST / IGST)'],
    ['purchases', 'Purchase bills (supplier invoices)'],
    ['ca_pack', 'Send to CA pack + business report PDF'],
    ['backup', 'Full backup download'],
    ['priority', 'Priority support'],
  ];
}
export async function planOf(shop) {
  const all = await plans();
  const p = Object.hasOwn(all, String(shop.plan)) ? all[shop.plan] : all.standard;
  const tp = cfg().test_price ?? [];   // server config 'test_price' => {shop id: rupees}: a real-money test with a tiny amount for that one shop
  const t = tp !== null && typeof tp === 'object' ? tp : {};
  if (hasKey(shop, 'id')) {
    const k = String(phpInt(shop.id));
    if (hasKey(t, k)) p.price = Math.max(1, phpInt(t[k]));
  }
  return p;
}
export async function hasFeature(f, shop = null) {
  shop ??= await currentShop();
  return shop !== null && (await planOf(shop)).features.includes(f);
}

/* ---------------- keys (all sync) ---------------- */
export function keyNew() {
  const a = KEY_ALPHABET; let k = '';
  for (let i = 0; i < 12; i++) k += a[randomInt(0, 31)];
  return k.slice(0, 4) + '-' + k.slice(4, 8) + '-' + k.slice(8, 12);
}
/** Keys are shown as 7K2P-9QXM-4TDA (old keys were saved as SHM-7K2P-…; the "SHM-" is never shown, typing it still works). */
export function keyShow(key) { return phpStr(key).replace(/^SHM-/, ''); }
/** "shm 7k2p 9qxm 4tda" → "7K2P9QXM4TDA", or null when it can't be a key. */
export function keyNorm(raw) {
  let k = phpStr(raw).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (k.startsWith('SHM') && k.length === 15) k = k.slice(3);
  return new RegExp('^[' + KEY_ALPHABET + ']{12}$').test(k) ? k : null;
}
export function keyHash(norm) { return sha256('shm-license|' + norm); }
export function keyHint(key) { const k = keyShow(key); return k.slice(0, 4) + '-••••-' + k.slice(-4); }
/** The key is kept locked (AES-256-GCM) so the admin can see it again in the bot; logins only ever use its hash. */
export function keyBox() {
  const c = cfg();
  const secret = c.key_secret ?? (phpStr(c.db_pass) + '|' + phpStr(c.db_name) + '|' + phpStr(c.tg_secret ?? ''));
  return sha256('shm-keybox|' + phpStr(secret), true);
}
/** base64( iv[12] · tag[16] · ciphertext ) — the same bytes PHP's openssl_encrypt made */
export function keyLock(key) {
  const iv = crypto.randomBytes(12);
  const ci = crypto.createCipheriv('aes-256-gcm', keyBox(), iv);
  const ct = Buffer.concat([ci.update(String(key), 'utf8'), ci.final()]);
  return Buffer.concat([iv, ci.getAuthTag(), ct]).toString('base64');
}
export function keyUnlock(box) {
  const s = phpStr(box);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;   // base64_decode(…, true)
  const raw = Buffer.from(s, 'base64');
  if (!raw.length || raw.length < 29) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', keyBox(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const k = Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
    return keyNorm(k) ? k : null;
  } catch { return null; }
}
/** "SABSN." = "sabsn" — used to stop the same shop being added twice. (sync; ASCII lower case like PHP strtolower) */
export function nameKey(n) { return phpStr(n).replace(/[A-Z]/g, c => c.toLowerCase()).replace(/[^a-z0-9]/g, ''); }

/* ---------------- this request's device + shop ---------------- */
/** The device row {id, shop_id, last_used} of this request's device cookie, or null (cached per request). */
export async function currentDevice() {
  return cached('device', async () => {
    const t = phpStr(getCookie(DEVICE_COOKIE));
    if (!/^[a-f0-9]{64}$/.test(t)) return null;
    const d = (await q('SELECT d.id, d.shop_id, d.last_used FROM shop_devices d JOIN shops s ON s.id = d.shop_id WHERE d.token_hash = ? AND d.revoked = 0', [sha256(t)])).row;
    if (d) {
      const lu = d.last_used ? strtotime(String(d.last_used)) : false;
      if ((lu === false ? 0 : lu) < now() - 3600) await q('UPDATE shop_devices SET last_used = NOW() WHERE id = ?', [d.id]);   // "used" = really used (at most one write an hour)
    }
    return d;
  });
}
export async function currentShop(fresh = false) {
  return cached('shop', async () => {
    const id = shopId();
    if (!id) return null;
    return (await q('SELECT * FROM shops WHERE id = ?', [id])).row;
  }, fresh);
}
/** Chooses the shop from the device cookie. Called once per API request. */
export async function shopFromDevice() {
  const d = await currentDevice();
  shopUse(d ? phpInt(d.shop_id) : null);
}

/* ---------------- dates + state (all sync) ---------------- */
export function ymdAddDays(ymd, days) { return date('Y-m-d', strtotime(`${ymd} ${days >= 0 ? '+' : ''}${days} day`)); }
const daysIn = (y, m) => new Date(y, m, 0).getDate();   // m = 1..12
/** Same day next month; 31 Jan → 28/29 Feb (never jumps into March). */
export function addMonth(ymd) {
  let [y, m, d] = String(ymd).split('-').map(x => phpInt(x));
  m++; if (m > 12) { m = 1; y++; }
  const last = daysIn(y, m);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/** Next month's end on the shop's fixed billing day (31 → 30 Apr, 28/29 Feb, then 31 May again). */
export function addMonthDay(ymd, day) {
  let [y, m] = String(ymd).split('-').map(x => phpInt(x));
  m++; if (m > 12) { m = 1; y++; }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(Math.max(1, day), daysIn(y, m))).padStart(2, '0')}`;
}
export function billDay(shop) { return phpInt(shop.bill_day ?? 0) || phpInt(String(shop.valid_till).slice(8, 10)); }
/** active · grace (works, red banner) · readonly (view + print only) · blocked (admin) · new */
export function licenseState(shop) {
  if (shop.status === 'blocked') return 'blocked';
  if (phpInt(shop.first_paid ?? 1) === 0) return 'new';   // made by the admin, owner has not picked a plan + paid yet
  const today = date('Y-m-d');
  if (today <= shop.valid_till) return 'active';
  if (today <= ymdAddDays(shop.valid_till, GRACE_DAYS)) return 'grace';
  return 'readonly';
}
export function daysLeft(shop) { return phpInt(phpRound((strtotime(shop.valid_till) - strtotime(date('Y-m-d'))) / 86400)); }

/** What the app shows in the banner / My Plan. full = logged in (devices + payments numbers). */
export async function licensePublic(shop, full) {
  const p = await planOf(shop);
  const r = { shop: shop.name, plan: shop.plan, plan_name: p.name, price: p.price, gst: planGstPaise(p.price) / 100,
    total: planTotalPaise(p.price) / 100, gst_rate: PLAN_GST_RATE, state: licenseState(shop),
    valid_till: shop.valid_till, days_left: daysLeft(shop), grace_days: GRACE_DAYS,
    readonly_from: ymdAddDays(shop.valid_till, GRACE_DAYS + 1), features: p.features };
  if (full) {
    const c = cfg();
    r.key_hint = keyShow(shop.key_hint);
    r.devices_used = phpInt((await q('SELECT COUNT(*) FROM shop_devices WHERE revoked = 0 AND shop_id = ?', [phpInt(shop.id)])).col);
    r.online_pay = rzpReady();
    r.autopay = await autopayPublic(shop);
    r.support_phone = phpStr(c.support_phone ?? '');
    const sn = phpStr(c.seller_name ?? '');
    r.seller = { name: truthy(sn) ? sn : 'SHM Technologies', address: phpStr(c.seller_address ?? ''),
      gstin: phpStr(c.seller_gstin ?? ''), email: phpStr(c.seller_email ?? '') };   // printed on payment receipts
  }
  return r;
}

/* ---------------- what each route needs ---------------- */
export const ROUTE_FEATURES = {
  'POST products/import': 'import', 'GET products/template': 'import', 'POST products/photos': 'import',
  'GET gst/overview': 'gst', 'GET gst/cmp08': 'gst', 'GET gst/gstr4': 'gst', 'GET gst/hsn': 'gst', 'POST gst/settings': 'gst',
  'GET gst/split': 'gst', 'POST gst/filed': 'gst', 'POST gst/unfile': 'gst',
  'POST settings/gst': 'gst_bills',
  'GET purchases': 'purchases', 'POST purchases/save': 'purchases', 'POST purchases/delete': 'purchases',
  'POST purchases/photo': 'purchases', 'GET purchases/photo': 'purchases',
  'GET gst/export': 'ca_pack', 'GET gst/report': 'ca_pack',
  'GET backup': 'backup',
};
/** Work that still runs when the plan has ended (read-only) — logging in, paying, removing a lost phone. */
export const READONLY_POSTS = ['POST dues/pay', 'POST auth/login', 'POST auth/logout', 'POST auth/setup', 'POST auth/pass-check', 'POST auth/password', 'POST auth/email', 'POST pay/start', 'POST pay/check', 'POST pay/verify', 'POST autopay/start', 'POST autopay/verify', 'POST autopay/cancel',
  'POST plan/request', 'POST devices/remove'];
/** Before this device knows its shop: the login page (email + password finds the shop), the license key screen. */
export const NO_SHOP_ROUTES = ['GET auth/me', 'POST auth/login', 'POST license/activate', 'GET plans'];
/** A new shop (no payment yet) can log in, set up its login and pay — nothing else. */
export const NEW_SHOP_ROUTES = ['GET auth/me', 'POST auth/login', 'POST auth/logout', 'POST auth/setup', 'POST auth/pass-check', 'GET plans', 'GET plan',
  'POST pay/start', 'POST pay/check', 'POST pay/verify', 'POST autopay/start', 'POST autopay/verify', 'POST autopay/cancel', 'GET devices', 'POST devices/remove'];

/** sync */
export function featureName(f) { for (const [k, label] of planFeatureList()) if (k === f) return label; return f; }
export async function cheapestPlanWith(f) { for (const p of Object.values(await plans())) if (p.features.includes(f)) return p.name; return 'Advanced'; }

/** Stops the request when this device has no license, the shop is blocked or read-only, or the plan lacks the feature. */
export async function licenseGate(key) {
  if (!shopId()) {
    if (NO_SHOP_ROUTES.includes(key)) return;
    out({ error: 'Enter your license key to use SHM Billing.', code: 'license' }, 403);
  }
  const shop = await currentShop();
  if (!shop) out({ error: 'Enter your license key to use SHM Billing.', code: 'license' }, 403);
  const st = licenseState(shop);
  if (st === 'blocked' && !['GET auth/me', 'POST auth/logout', 'GET plans'].includes(key))
    out({ error: 'This shop is paused by SHM Technologies. Please call them.', code: 'blocked' }, 403);
  if (st === 'new' && !NEW_SHOP_ROUTES.includes(key))   // new shop: only "Pick your plan" + paying work
    out({ error: 'Pick your plan and pay to start billing.', code: 'newshop' }, 403);
  if (st === 'readonly' && key.startsWith('POST ') && !READONLY_POSTS.includes(key))
    out({ error: 'Your plan ended on ' + date('d M Y', strtotime(shop.valid_till)) + '. Pay in My Plan to make new bills. Old bills can still be opened and printed.', code: 'readonly' }, 403);
  const f = Object.hasOwn(ROUTE_FEATURES, key) ? ROUTE_FEATURES[key] : null;
  if (f && !(await hasFeature(f, shop)))
    out({ error: featureName(f) + ' is in the ' + (await cheapestPlanWith(f)) + ' plan. Open My Plan to upgrade.', code: 'feature', feature: f }, 403);
}

/* ---------------- routes ---------------- */
export async function rPlans() {
  const list = [];
  for (const [id, p] of Object.entries(await plans())) list.push(planOut(id, p));
  out({ plans: list, features: planFeatureList().map(x => ({ id: x[0], label: x[1] })), grace_days: GRACE_DAYS });
}

/** inet_pton for IPv6: 16 bytes, or null */
function ipv6Bytes(ip) {
  if (!net.isIPv6(ip) || ip.includes('%')) return null;
  let s = ip;
  const m = s.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (m) {
    if (!net.isIPv4(m[2])) return null;
    const b = m[2].split('.').map(Number);
    s = m[1] + ((b[0] << 8) | b[1]).toString(16) + ':' + ((b[2] << 8) | b[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let groups;
  if (halves.length === 1) groups = head;
  else { const fill = 8 - head.length - tail.length; if (fill < 1) return null; groups = [...head, ...Array(fill).fill('0'), ...tail]; }
  if (groups.length !== 8) return null;
  const buf = Buffer.alloc(16);
  for (let i = 0; i < 8; i++) { if (!/^[0-9a-f]{1,4}$/i.test(groups[i])) return null; buf.writeUInt16BE(parseInt(groups[i], 16), i * 2); }
  return buf;
}
/** IPv6 addresses are counted per /64 network (one home or phone gets a whole /64), IPv4 per address. — sync */
export function ipGroup(ip) {
  if (String(ip).includes(':')) { const bin = ipv6Bytes(String(ip)); if (bin) return bin.subarray(0, 8).toString('hex') + '::/64'; }
  return ip;
}
export async function licenseBlockedIp(ip) {
  if (phpInt((await q('SELECT COUNT(*) FROM license_attempts WHERE ip = ? AND ok = 0 AND at > NOW() - INTERVAL 1 HOUR', [ip])).col) >= LICENSE_FAILS_PER_IP) return 'Too many wrong keys. Try again in one hour.';
  if (phpInt((await q('SELECT COUNT(*) FROM license_attempts WHERE ok = 0 AND at > NOW() - INTERVAL 1 HOUR')).col) >= LICENSE_FAILS_ALL)
    return 'Key checks are paused for a while. Please try again later.';
  return null;
}

/**
 * Gives this phone / computer a place in the shop (cookie for 400 days). The same browser or phone app coming back
 * (same install id) keeps its old place and name. Used by the license key screen and by email login.
 * @returns {Promise<[number, boolean]>} [device id, was it the same install again]
 */
export async function deviceAdd(shop, installRaw) {
  const install = /^[A-Za-z0-9_-]{8,80}$/.test(installRaw) ? sha256('inst|' + installRaw) : '';
  await begin();
  await q('SELECT id FROM shops WHERE id = ? FOR UPDATE', [phpInt(shop.id)]);
  let same = null;
  if (install !== '') { const x = (await q('SELECT id FROM shop_devices WHERE shop_id = ? AND install_id = ? AND revoked = 0 LIMIT 1', [shop.id, install])).col; same = truthy(x) ? x : null; }
  const t = randomHex(32);
  let dev;
  if (same) {   // the same phone app entering the key again (app data cleared): reuse its place
    await q('UPDATE shop_devices SET token_hash = ?, last_used = NOW() WHERE id = ?', [sha256(t), same]);   // keeps the name the owner gave it
    dev = phpInt(same);
  } else {
    // v2.3: no phone limit on any plan; the owner sees every phone in Settings → Phone app & devices and removes old ones
    const r = await q('INSERT INTO shop_devices (shop_id, token_hash, install_id, name, last_used) VALUES (?, ?, ?, ?, NOW())', [shop.id, sha256(t), install, deviceName()]);
    dev = phpInt(r.insertId);
  }
  await commit();
  setCookie(DEVICE_COOKIE, t, { expires: now() + 400 * 86400 });
  return [dev, !!same];
}

/** Enter the license key on this phone / computer. */
export async function rLicenseActivate() {
  const b = body();
  const ip = ipGroup(clientIp());
  await q("SELECT GET_LOCK('shm_license', 10)");
  const why = await licenseBlockedIp(ip);
  if (why) fail(why, 429);
  const norm = keyNorm(strOf(b.key ?? '', 'License key'));
  const shop = (await q('SELECT * FROM shops WHERE key_hash = ?', [norm ? keyHash(norm) : '-'])).row;
  await q('INSERT INTO license_attempts (ip, ok, at) VALUES (?, ?, NOW())', [ip, shop ? 1 : 0]);
  if (!shop) {
    await q("SELECT RELEASE_LOCK('shm_license')");
    await sleep(randomInt(300000, 600000) / 1000);
    fail(norm ? 'This license key is not right. Please check the key you received.' : 'A license key looks like XXXX-XXXX-XXXX.', 403);
  }
  if (shop.status === 'blocked') fail('This shop is paused by SHM Technologies. Please call them.', 403);
  await q('DELETE FROM license_attempts WHERE at < NOW() - INTERVAL 2 DAY');

  const [dev, same] = await deviceAdd(shop, strOf(b.install ?? '', 'Install'));
  sessionSet({ csrf: randomHex(32) });
  await sessionRegenerate();
  await adminLog(phpInt(shop.id), 'activate', deviceName() + (same ? ' (same phone again)' : ''));
  shopUse(phpInt(shop.id));
  const hasOwner = phpInt((await q("SELECT COUNT(*) FROM {users} WHERE role = 'owner' AND active = 1")).col) > 0;
  const setup = phpInt(shop.pin_reset) === 1 || !hasOwner;
  out({ ok: true, csrf: session().csrf, setup, login_reset: setup && hasOwner, license: await licensePublic(shop, false), device: dev,
    settings: (await q('SELECT shop_name, tagline, bill_header FROM {settings} WHERE id = 1')).row ?? false });
}

/** My Plan screen: plan, dates, devices, payments. */
export async function rPlan() {
  await needOwner();
  await autopaySync(await currentShop(), 120);   // a charge whose webhook never came is found here
  const shop = await currentShop(true);
  const all = await plans();
  const rows = (await q("SELECT id, plan, amount, gst_paise, method, status, rzp_payment_id, period_from, period_to, paid_at, created_at FROM payments WHERE shop_id = ? AND status = 'paid' ORDER BY paid_at DESC, id DESC LIMIT 36", [shop.id])).rows;
  const pays = rows.map(r => ({ id: phpInt(r.id), receipt: receiptNo(phpInt(r.id)), plan: (Object.hasOwn(all, String(r.plan)) ? all[r.plan].name : null) ?? r.plan, amount: phpInt(r.amount) / 100, gst: phpInt(r.gst_paise) / 100,
    method: r.method, ref: phpStr(r.rzp_payment_id), from: r.period_from, to: r.period_to, paid_at: phpStr(r.paid_at) }));
  const list = []; for (const id of Object.keys(all)) list.push(planOut(id, await planFor(shop, id)));
  const req = (await q('SELECT v FROM kv WHERE k = ?', ['plan_req_' + shop.id])).col;
  out({ license: await licensePublic(shop, true), payments: pays, plans: list,
    features: planFeatureList().map(x => ({ id: x[0], label: x[1] })), requested: phpStr(truthy(req) ? req : '') });
}
/** sync */
export function receiptNo(id) { return 'SHM-R-' + String(id).padStart(5, '0'); }

/** Owner asks to change plan → Telegram message to the admin with Approve / Not now. */
export async function rPlanRequest() {
  const o = await needOwner();
  const shop = await currentShop();
  const plan = strOf(body().plan ?? '', 'Plan');
  const all = await plans();
  if (!Object.hasOwn(all, plan)) fail('Choose a plan.');
  if (plan === shop.plan) fail('You are already on this plan.');
  const lc = (await q('SELECT v FROM kv WHERE k = ?', ['plan_req_' + shop.id])).col;
  const last = phpStr(truthy(lc) ? lc : '');
  if (last !== '') {
    const pos = last.indexOf('|');
    const t = strtotime(last.slice(pos === -1 ? 1 : pos + 1));   // PHP: strpos false + 1 = 1
    if (t !== false && t > now() - 600) fail('Your request was sent. SHM Technologies will switch your plan soon.', 429);
  }
  await q('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', ['plan_req_' + shop.id, plan + '|' + date('Y-m-d H:i')]);
  const from = await planOf(shop), to = all[plan];
  await tgAdmins('🔄 <b>' + h(shop.name) + '</b> wants to change plan\n' + h(from.name) + ` ₹${from.price} → <b>` + h(to.name) + ` ₹${to.price}</b>/month`,
    [[{ text: '✅ Yes, switch to ' + to.name, callback_data: `setplan:${shop.id}:${plan}:req` }, { text: 'Not now', callback_data: `planno:${shop.id}` }]]);
  await audit(phpInt(o.id), 'plan_request', plan);
  out({ ok: true });
}

/* ---------------- shops (used by the Telegram bot) ---------------- */
/** Makes the shop row, its own tables and its first settings row. Returns [shop id, license key]. Throws Error('plan') for an unknown plan. */
export async function shopCreate(name, phone, plan, validTill, paid = true) {
  if (!Object.hasOwn(await plans(), plan)) { const e = new RangeError('plan'); e.name = 'InvalidArgumentException'; throw e; }
  let key, id = 0;
  for (let i = 0; i < 5; i++) {
    key = keyNew();
    try {
      const r = await q('INSERT INTO shops (name, owner_phone, plan, valid_till, bill_day, first_paid, key_hash, key_hint, key_enc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [name, phone, plan, validTill, phpInt(String(validTill).slice(8, 10)), paid ? 1 : 0, keyHash(phpStr(keyNorm(key))), keyHint(key), keyLock(key)]);
      id = phpInt(r.insertId);
      break;
    } catch (e) { if (i === 4 || e?.sqlState !== '23000') throw e; }
  }
  await createShopTables(id, name);
  await adminLog(id, 'shop_create', paid ? `${name} · ${plan} · till ${validTill}` : `${name} · waiting for the owner to pick a plan and pay`);
  return [id, key];
}
export async function createShopTables(id, name) {
  const p = shopPrefix(id);
  const sql = fs.readFileSync(path.join(SERVER_DIR, 'sql', 'shop-tables.sql'), 'utf8').replaceAll('{p}', p);
  for (const stmt of sql.replace(/^--.*$/gm, '').split(/;\s*\n/).map(s => s.trim()).filter(s => s !== '' && s !== '0')) await q(stmt);
  await q(`INSERT IGNORE INTO \`${p}settings\` (id, shop_name, terms) VALUES (1, ?, ?)`,
    [name, 'Goods once sold will not be taken back or exchanged.\nOur responsibility ceases once the goods leave our premises.']);
}
export async function shopNewKey(id) {
  const key = keyNew();
  await q('UPDATE shops SET key_hash = ?, key_hint = ?, key_enc = ? WHERE id = ?', [keyHash(phpStr(keyNorm(key))), keyHint(key), keyLock(key), id]);
  await adminLog(id, 'new_key', keyHint(key));
  return key;
}
export async function shopGet(id) { return (await q('SELECT * FROM shops WHERE id = ?', [id])).row; }

/**
 * Adds one paid month. Paid on time or within the grace days → continues from the old end date (no gap, no free days).
 * Paid later (read-only time) → starts today.
 * Returns [from, to]. — sync
 */
export function nextPeriod(shop) {
  const today = date('Y-m-d');
  if (phpInt(shop.first_paid ?? 1) === 0) return [today, ymdAddDays(addMonth(today), -1)];   // first payment: the month starts on the day they pay
  if (today <= ymdAddDays(shop.valid_till, GRACE_DAYS)) return [ymdAddDays(shop.valid_till, 1), addMonthDay(shop.valid_till, billDay(shop))];   // same billing day every month, no drift
  return [today, ymdAddDays(addMonth(today), -1)];   // paid long after: a new cycle starts today (billing day moves to the new end)
}

export async function adminLog(shop, action, detail = '') {
  await q('INSERT INTO admin_log (shop_id, action, detail, at) VALUES (?, ?, ?, NOW())', [shop ?? null, action, mbSubstr(detail, 0, 500)]);
}
