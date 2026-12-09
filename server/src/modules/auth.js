/**
 * Login (email + password), first-time setup, password / email / mobile change, devices. One owner login per shop, shared by its staff.
 * The login email is on the shop row (shops.owner_email), so a new phone or computer finds its shop by logging in — no license key needed.
 * (Port of auth.php)
 */
import {
  audit, begin, body, clientIp, commit, ctx, fail, me, needAuth, needOwner, out, passwordHash, passwordVerify, pinGuardFail,
  q, randomHex, rememberClear, rememberSet, rollback, session, sessionRegenerate, sessionSet, sha256, hashEquals,
  shopId, shopUse, sleep, randomInt, strOf, now, vEmail, vGstin, vInt, vPhone, vStr,
} from '../core.js';
import { adminLog, currentDevice, currentShop, daysLeft, deviceAdd, hasFeature, ipGroup, licenseBlockedIp, licensePublic } from './license.js';
import { autopaySync } from './pay.js';

export const FAILS_PER_DEVICE = 5;      // wrong passwords allowed per device / 15 min
export const FAILS_PER_IP = 5;          // wrong passwords from new devices on one IP / 15 min (x2)
export const FAILS_UNKNOWN_HOUR = 20;   // wrong passwords from ALL new devices of a shop together / hour

export async function publicSettings() {
  const s = (await q('SELECT shop_name, tagline, bill_header, address, phone1, phone2, gstin, jurisdiction, terms, next_bill_no, print_mode, gst_scheme, comp_rate, bill_gst_on, bill_gst_rate, bill_gst_mode FROM {settings} WHERE id = 1')).row;
  s.next_bill_no = Number(s.next_bill_no); s.comp_rate = Number(s.comp_rate);
  if (s.gstin === '') s.gst_scheme = 'none';   // no GSTIN = no GST anywhere (plain BILL)
  s.bill_gst_on = Number(s.bill_gst_on) === 1 && (await hasFeature('gst_bills')) && s.gst_scheme === 'regular'; s.bill_gst_rate = Number(s.bill_gst_rate);
  return s;
}

/** This device's activated license slot, or null. */
export async function trustedDeviceId() { const d = await currentDevice(); return d ? Number(d.id) : null; }
export function deviceName() {
  const ua = String(ctx().reqHeaders['user-agent'] || '');
  const m = ua.match(/SHMBillingApp\/[\w.-]{1,20} \((Android [\d.]{1,8}); ([^)]{1,40})\)/);
  if (m) return `Phone app · ${m[2]} · ${m[1]}`.replace(/[^\w .·()-]/gu, '').slice(0, 100) || 'Phone app';   // the phone app
  const os = ua.includes('Android') ? 'Android' : ua.includes('iPhone') ? 'iPhone' : ua.includes('Windows') ? 'Windows' : ua.includes('Mac') ? 'Mac' : 'Device';
  const br = ua.includes('Edg/') ? 'Edge' : ua.includes('Chrome') ? 'Chrome' : ua.includes('Firefox') ? 'Firefox' : ua.includes('Safari') ? 'Safari' : 'Browser';
  return `${os} · ${br}`.replace(/[^\w .·()-]/gu, '').slice(0, 100) || 'Device';
}

export function vPassword(v, field = 'Password') {
  if (typeof v !== 'string') fail(`${field}: please type a password`);
  if ([...v].length < 6) fail(`${field} must have at least 6 letters or numbers.`);
  if ([...v].length > 64) fail(`${field} is too long (max 64).`);
  return v;
}
/** The email already belongs to another shop. */
export async function emailTaken(email, id) { return !!(await q('SELECT 1 FROM shops WHERE owner_email = ? AND id <> ? LIMIT 1', [email, id])).col; }
export async function shopEmail() { return String((await q('SELECT owner_email FROM shops WHERE id = ?', [shopId()])).col ?? ''); }
export async function ownerRow() { return (await q("SELECT id, name, role, phone, pin_hash, login_ver FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")).row; }
const DUMMY = '$2y$10$rfOeKfShlN6JoZ6y/n.zcu3oGDTPKDBPxqYWJhu.C7Uec/3dr/NeO';
/** True when password is the owner's password (always runs one hash check, so timing does not tell anything). */
export function passwordOk(u, password) { return passwordVerify(password, u?.pin_hash ?? DUMMY) && !!u; }
export async function checkOwnPassword(u, password, why) {
  if (typeof password !== 'string' || password === '') fail('Please type your password.', 400);
  if ([...password].length < 6 || [...password].length > 64) { await sleep(300); fail('Wrong password.', 403); }   // can never be right: not counted
  const row = (await q('SELECT id, pin_hash FROM {users} WHERE id = ? AND active = 1', [Number(u.id)])).row;
  if (!passwordOk(row, password)) await pinGuardFail(why);
}

/** 5 wrong passwords lock a device for 15 minutes; devices that never logged in are all stopped once the shop has 20 wrong passwords in an hour. */
export async function loginBlocked(dev, ip) {
  const n = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE device_id = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE', [Number(dev || 0)])).col);
  if (n >= FAILS_PER_DEVICE) return 'Too many wrong passwords. Try again in 15 minutes.';
  const known = !!(await q('SELECT 1 FROM {login_attempts} WHERE device_id = ? AND success = 1 LIMIT 1', [Number(dev || 0)])).col;
  if (!known) {
    const ipn = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE ip = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE AND (device_id IS NULL OR device_id <> ?)', [ip, Number(dev || 0)])).col);
    if (ipn >= FAILS_PER_IP * 2) return 'Too many wrong passwords. Try again in 15 minutes.';
    const all = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE success = 0 AND at > NOW() - INTERVAL 1 HOUR')).col);
    if (all >= FAILS_UNKNOWN_HOUR) return 'New phones are blocked for a while because of many wrong passwords. Use a phone that logged in before.';
  }
  return null;
}

export async function rAuthMe() {
  const csrf = () => session().csrf;
  if (!shopId()) out({ license: false, csrf: csrf() });   // this device has no shop yet: the login page
  const u = await me();
  let shop = await currentShop();
  if (u && shop.sub_id && (await daysLeft(shop)) <= 0) { await autopaySync(shop, 1200); shop = await currentShop(true); }
  const owner = await ownerRow();
  const reset = Number(shop.pin_reset) === 1;
  const s = await publicSettings();
  out({
    user: u, csrf: csrf(), setup: reset || !owner, login_reset: reset && owner !== null, license: await licensePublic(shop, !!u),
    settings: u ? s : { shop_name: s.shop_name, tagline: s.tagline, bill_header: s.bill_header, address: owner ? '' : s.address, gstin: owner ? '' : s.gstin },
  });
}

/**
 * First time on a shop: email + mobile + password + address + GSTIN (shop name comes from the admin).
 * After the admin pressed "Reset login": the one-time code + email + mobile + new password (the shop details stay).
 */
export async function rAuthSetup() {
  const b = body();
  const ip = clientIp(); const dev = await trustedDeviceId();
  if (!dev) fail('Enter your license key first.', 403);
  await q('SELECT GET_LOCK(?, 10)', ['shm_login_' + shopId()]);
  const why = await loginBlocked(dev, ip); if (why) fail(why, 429);
  const email = vEmail(b.email ?? '');
  if (email === '') fail('Please type the email address you will log in with.');
  if (await emailTaken(email, Number(shopId()))) fail('This email is already used by another shop. Please use a different email.', 409);
  const phone = vPhone(b.phone ?? '');
  if (phone === '') fail('Please type your 10-digit mobile number.');
  const pass = vPassword(b.password ?? null);
  await begin();
  const srow = (await q('SELECT pin_reset, reset_code FROM shops WHERE id = ? FOR UPDATE', [shopId()])).row;
  const reset = Number(srow.pin_reset) === 1;
  const owner = (await q("SELECT id FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1 FOR UPDATE")).col;
  if (owner && !reset) { await rollback(); fail('Login is already set up. Please log in.', 409); }
  if (owner) {   // login reset: only with the one-time code SHM Technologies gave the owner
    const code = (typeof b.code === 'string' ? b.code : '').replace(/\D/g, '');
    if (!srow.reset_code || !hashEquals(String(srow.reset_code), sha256(`reset|${shopId()}|${code}`))) {
      await rollback(); await q('INSERT INTO {login_attempts} (ip, device_id, success, at) VALUES (?, ?, 0, NOW())', [ip, dev]); await sleep(400);
      fail('The reset code is not right. Ask SHM Technologies for the code.', 403);
    }
  }
  const hash = passwordHash(pass);
  let id;
  if (owner) {
    await q('UPDATE {users} SET phone = ?, pin_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [phone, hash, Number(owner)]);   // every other phone is logged out
    id = Number(owner);
  } else {
    const address = vStr(b.address ?? '', 'Address', 255, true);
    const gstin = vGstin(b.gstin ?? '');
    id = (await q("INSERT INTO {users} (name, role, phone, pin_hash) VALUES ('Owner', 'owner', ?, ?)", [phone, hash])).insertId;
    await q('UPDATE {settings} SET address = ?, phone1 = ?, gstin = ?, gst_scheme = ? WHERE id = 1', [address, phone, gstin, gstin === '' ? 'none' : 'composition']);
  }
  await q('UPDATE shops SET pin_reset = 0, reset_code = NULL, owner_phone = ?, owner_email = ? WHERE id = ?', [phone, email, shopId()]);
  await commit();
  await audit(id, 'setup', owner ? 'login reset by admin' : 'owner login + shop details created');
  await finishLogin((await q('SELECT id, name, role, login_ver FROM {users} WHERE id = ?', [id])).row, dev);
}

/**
 * Email + password. The email finds the shop, so this works on a brand-new phone or computer too: after the right
 * password the device gets its place in the shop (as the license key screen used to do). Wrong passwords are counted
 * per device, per IP and per shop (loginBlocked); unknown emails are counted per IP like wrong license keys.
 */
export async function rAuthLogin() {
  const b = body();
  const email = (typeof b.email === 'string' ? b.email : '').trim().toLowerCase();
  const pass = typeof b.password === 'string' ? b.password : '';
  const ip = clientIp();
  if (email === '' || pass === '') fail('Please type your email and password.');
  const shop = email.length <= 120 ? (await q('SELECT * FROM shops WHERE owner_email = ? LIMIT 1', [email])).row : null;
  if (!shop) {   // nobody has this email: counted like a wrong license key (stops guessing emails)
    const g = ipGroup(ip);
    const why = await licenseBlockedIp(g); if (why) fail(why, 429);
    await q('INSERT INTO license_attempts (ip, ok, at) VALUES (?, 0, NOW())', [g]);
    await sleep(randomInt(250, 450));
    fail('Wrong email or password.', 401);
  }
  let dev = await trustedDeviceId();
  if (dev && Number((await currentDevice()).shop_id) !== Number(shop.id)) dev = null;   // this device belongs to another shop: it gets a new place in this one
  shopUse(Number(shop.id));
  if (shop.status === 'blocked') fail('This shop is paused by SHM Technologies. Please call them.', 403);
  await q('SELECT GET_LOCK(?, 10)', ['shm_login_' + shopId()]);   // released when the request ends
  const why = await loginBlocked(dev, ip); if (why) fail(why, 429);
  const o = await ownerRow();
  const ok = passwordOk(o, pass) && o !== null;
  await q('INSERT INTO {login_attempts} (ip, device_id, success, at) VALUES (?, ?, ?, NOW())', [ip, dev, ok ? 1 : 0]);
  if (!ok) { await sleep(randomInt(250, 450)); await audit(null, 'login_fail', ip); fail('Wrong email or password.', 401); }
  if (!dev) {
    const [d, same] = await deviceAdd(shop, strOf(b.install ?? '', 'Install'));
    dev = d;
    await adminLog(Number(shop.id), 'activate', deviceName() + ' (email login' + (same ? ', same device again)' : ')'));
  }
  await q('DELETE FROM {login_attempts} WHERE at < NOW() - INTERVAL 30 DAY');
  await audit(Number(o.id), 'login', await deviceLabel(dev));
  await finishLogin(o, dev);
}
export async function deviceLabel(dev) { return String((await q('SELECT name FROM shop_devices WHERE id = ?', [Number(dev || 0)])).col || 'device'); }

export async function finishLogin(u, dev) {
  await sessionRegenerate();
  if (!dev) fail('Enter your license key first.', 403);
  await q('UPDATE shop_devices SET last_used = NOW() WHERE id = ?', [dev]);
  sessionSet({ uid: Number(u.id), dev, shop: shopId(), ver: Number(u.login_ver ?? 0), last: now(), born: now(), csrf: randomHex(32) });
  await rememberSet(dev, Number(u.id), Number(u.login_ver ?? 0));   // stays logged in on this phone until "Log out"
  await q('UPDATE {users} SET last_login = NOW() WHERE id = ?', [Number(u.id)]);
  out({ user: { id: Number(u.id), name: u.name, role: u.role }, csrf: session().csrf, settings: await publicSettings(), license: await licensePublic(await currentShop(true), true) });
}

export async function rAuthLogout() {
  const u = await me();
  if (u) await audit(Number(u.id), 'logout');
  const s = session();
  await rememberClear(Number(s.dev ?? ((await currentDevice())?.id ?? 0)));   // "Log out" = really out on this phone
  sessionSet({});
  await sessionRegenerate();
  session().csrf = randomHex(32);
  out({ ok: true, csrf: session().csrf });
}

/** Change password (old one needed). Every other phone is logged out; this one stays in. */
export async function rAuthPassword() {
  const u = await needOwner();
  const b = body();
  await checkOwnPassword(u, b.old ?? null, 'old password');
  const nw = vPassword(b.new ?? null, 'New password');
  await q('UPDATE {users} SET pin_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [passwordHash(nw), Number(u.id)]);
  session().ver = Number((await q('SELECT login_ver FROM {users} WHERE id = ?', [Number(u.id)])).col);
  await rememberSet(Number(session().dev), Number(u.id), session().ver);   // this phone stays in; every other phone is out
  await audit(Number(u.id), 'password_change');
  out({ ok: true });
}
/** Change the shop's mobile number (password needed). Also used as the shop phone on bills when that was the same. */
export async function rAuthPhone() {
  const u = await needOwner();
  const b = body();
  await checkOwnPassword(u, b.password ?? null, 'phone change');
  const phone = vPhone(b.phone ?? '');
  if (phone === '') fail('Please type a 10-digit mobile number.');
  const old = String((await q('SELECT phone FROM {users} WHERE id = ?', [Number(u.id)])).col ?? '');
  await q('UPDATE {users} SET phone = ? WHERE id = ?', [phone, Number(u.id)]);
  await q("UPDATE {settings} SET phone1 = ? WHERE id = 1 AND (phone1 = ? OR phone1 = '')", [phone, old]);
  await q('UPDATE shops SET owner_phone = ? WHERE id = ?', [phone, shopId()]);
  await audit(Number(u.id), 'phone_change', `${old} -> ${phone}`);
  out({ ok: true, settings: await publicSettings() });
}

/** Confirms the logged-in person's password (before turning on fingerprint unlock in the app). */
export async function rAuthPassCheck() {
  const u = await needAuth();
  await checkOwnPassword(u, body().password ?? null, 'password check');
  out({ ok: true });
}
/** Login email + mobile of this shop (shown in Settings). */
export async function rAuthAccount() {
  const u = await needOwner();
  out({ phone: String((await q('SELECT phone FROM {users} WHERE id = ?', [Number(u.id)])).col ?? ''), email: await shopEmail() });
}
/** Change the login email (password needed). Other devices stay logged in; next time they log in with the new email. */
export async function rAuthEmail() {
  const u = await needOwner();
  const b = body();
  await checkOwnPassword(u, b.password ?? null, 'email change');
  const email = vEmail(b.email ?? '');
  if (email === '') fail('Please type the new email address.');
  if (await emailTaken(email, Number(shopId()))) fail('This email is already used by another shop. Please use a different email.', 409);
  const old = await shopEmail();
  await q('UPDATE shops SET owner_email = ? WHERE id = ?', [email, shopId()]);
  await audit(Number(u.id), 'email_change', `${old} -> ${email}`);
  out({ ok: true, email });
}

/* ---------------- devices (owner): name a phone, remove a lost phone ---------------- */
export async function rDevicesList() {
  await needOwner();
  const rows = (await q('SELECT id, name, created_at, last_used FROM shop_devices WHERE shop_id = ? AND revoked = 0 ORDER BY last_used IS NULL, last_used DESC LIMIT 300', [shopId()])).rows;
  const cur = Number(session().dev ?? 0);
  out({ devices: rows.map(r => ({ id: Number(r.id), name: r.name || 'Device', since: String(r.created_at).slice(0, 10), last_used: String(r.last_used ?? r.created_at), current: Number(r.id) === cur })) });
}
export async function rDevicesRemove() {
  const o = await needOwner();
  const id = vInt(body().id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  if (id === Number(session().dev ?? 0)) fail('This is the device you are using now.');
  const n = (await q('UPDATE shop_devices SET revoked = 1 WHERE id = ? AND shop_id = ? AND revoked = 0', [id, shopId()])).affected;
  if (!n) fail('Device not found.', 404);
  await audit(Number(o.id), 'device_remove', `#${id}`);
  out({ ok: true });
}
export async function rDevicesRename() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const name = vStr(b.name ?? '', 'Name', 40, true);
  const n = (await q('UPDATE shop_devices SET name = ? WHERE id = ? AND shop_id = ? AND revoked = 0', [name, id, shopId()])).affected;
  if (!n && !(await q('SELECT 1 FROM shop_devices WHERE id = ? AND shop_id = ? AND revoked = 0', [id, shopId()])).col) fail('Device not found.', 404);
  await audit(Number(o.id), 'device_rename', `#${id} ${name}`);
  out({ ok: true });
}

/* ---------------- staff (owner only) — one shared login per shop; separate staff logins stay off ---------------- */
export async function rUsersList() {
  await needOwner();
  out({ users: (await q('SELECT id, name, role, last_login FROM {users} WHERE active = 1 ORDER BY role = "owner" DESC, name')).rows });
}
export async function rUsersAdd() {
  await needOwner();
  fail('Staff use the same login as the owner (same email + password).', 403);
}
export async function rUsersRemove() {
  const o = await needOwner();
  const id = vInt(body().id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const n = (await q("UPDATE {users} SET active = 0 WHERE id = ? AND role = 'staff'", [id])).affected;
  if (!n) fail('Staff member not found.', 404);
  await audit(Number(o.id), 'staff_remove', String(id));
  out({ ok: true });
}
