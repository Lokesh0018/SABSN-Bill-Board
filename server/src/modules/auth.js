/**
 * Login (email + password), first-run setup, password / email / mobile change, devices.
 * One owner login for the shop, shared by its staff. A new phone or computer simply logs in: it gets its place
 * in Settings → Devices on the first right password.
 */
import {
  audit, begin, body, clientIp, commit, ctx, fail, getLock, me, needOwner, now, out, passwordHash, passwordVerify,
  pinGuardFail, q, randomHex, randomInt, rememberClear, rememberSet, rollback, session, sessionRegenerate, sessionSet, sleep, strOf,
  vEmail, vGstin, vPhone, vStr,
} from '../core.js';
import { currentDevice, deviceAdd } from './devices.js';
import { emitAdmin } from './events.js';

const FAILS_PER_DEVICE = 5;      // wrong passwords allowed per device / 15 min
const FAILS_PER_IP = 10;         // wrong passwords from one IP (new devices) / 15 min
const FAILS_ALL_HOUR = 30;       // wrong passwords from ALL new devices together / hour (someone guessing from many places)

export async function publicSettings() {
  const s = (await q('SELECT shop_name, tagline, bill_header, address, phone1, phone2, gstin, jurisdiction, terms, next_bill_no, gst_scheme, bill_gst_mode FROM {settings} WHERE id = 1')).row;
  s.next_bill_no = Number(s.next_bill_no);
  if (s.gstin === '') s.gst_scheme = 'none';   // no GSTIN = no GST anywhere (plain BILL)
  return s;
}

/** This device's id, or null when it never logged in here. */
export async function trustedDeviceId() { const d = await currentDevice(); return d ? Number(d.id) : null; }
export function deviceName() {
  const ua = String(ctx().reqHeaders['user-agent'] || '');
  const m = ua.match(/(?:SHM|SABSN)BillingApp\/[\w.-]{1,20} \((Android [\d.]{1,8}); ([^)]{1,40})\)/);
  if (m) return `Phone app · ${m[2]} · ${m[1]}`.replace(/[^\w .·()-]/gu, '').slice(0, 100) || 'Phone app';   // the phone app
  const os = ua.includes('Android') ? 'Android' : ua.includes('iPhone') ? 'iPhone' : ua.includes('Windows') ? 'Windows' : ua.includes('Mac') ? 'Mac' : 'Device';
  const br = ua.includes('Edg/') ? 'Edge' : ua.includes('Chrome') ? 'Chrome' : ua.includes('Firefox') ? 'Firefox' : ua.includes('Safari') ? 'Safari' : 'Browser';
  return `${os} · ${br}`.replace(/[^\w .·()-]/gu, '').slice(0, 100) || 'Device';
}

function vPassword(v, field = 'Password') {
  if (typeof v !== 'string') fail(`${field}: please type a password`);
  // new passwords: 8+ characters with a letter and a number (older, shorter passwords still log in)
  if ([...v].length < 8 || !/\p{L}/u.test(v) || !/\d/.test(v)) fail(`${field} needs at least 8 characters, with letters and numbers.`);
  if ([...v].length > 64) fail(`${field} is too long (max 64).`);
  return v;
}
/** The email already belongs to another login. */
async function emailTaken(email, userId = 0) { return !!(await q('SELECT 1 FROM {users} WHERE email = ? AND id <> ? LIMIT 1', [email, userId])).col; }
async function ownerRow() { return (await q("SELECT id, name, role, email, phone, password_hash, login_ver FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")).row; }
async function shopInitialized() {
  if (await ownerRow()) return true;
  if ((await q("SELECT 1 FROM {users} WHERE role IN ('owner','staff') LIMIT 1")).col) return true;
  if ((await q('SELECT 1 FROM {bills} LIMIT 1')).col) return true;
  return !!(await q("SELECT 1 FROM {audit_log} WHERE action IN ('setup','admin_user_create','admin_user_delete') LIMIT 1")).col;
}
const DUMMY = '$2y$10$rfOeKfShlN6JoZ6y/n.zcu3oGDTPKDBPxqYWJhu.C7Uec/3dr/NeO';
/** True when password is right (always runs one hash check, so the time taken tells nothing). */
export async function passwordOk(u, password) { return (await passwordVerify(password, u?.password_hash ?? DUMMY)) && !!u; }
async function checkOwnPassword(u, password, why) {
  if (typeof password !== 'string' || password === '') fail('Please type your password.', 400);
  if ([...password].length < 6 || [...password].length > 64) { await sleep(300); fail('Wrong password.', 403); }   // can never be right: not counted
  const row = (await q('SELECT id, password_hash FROM {users} WHERE id = ? AND active = 1', [Number(u.id)])).row;
  if (!(await passwordOk(row, password))) await pinGuardFail(why);
}

/** 5 wrong passwords lock a device for 15 minutes; new devices are also limited per IP and all together per hour. */
async function loginBlocked(dev, ip) {
  const n = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE kind = "shop" AND device_id = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE', [Number(dev || 0)])).col);
  if (n >= FAILS_PER_DEVICE) return 'Too many wrong passwords. Try again in 15 minutes.';
  const known = dev ? !!(await q('SELECT 1 FROM {login_attempts} WHERE kind = "shop" AND device_id = ? AND success = 1 LIMIT 1', [Number(dev)])).col : false;
  if (!known) {
    const ipn = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE kind = "shop" AND ip = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE', [ip])).col);
    if (ipn >= FAILS_PER_IP) return 'Too many wrong passwords. Try again in 15 minutes.';
    const all = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE kind = "shop" AND success = 0 AND at > NOW() - INTERVAL 1 HOUR')).col);
    if (all >= FAILS_ALL_HOUR) return 'New devices are blocked for a while because of many wrong passwords. Use a device that logged in before.';
  }
  return null;
}

export async function rAuthMe() {
  const u = await me();
  const initialized = await shopInitialized();
  const s = await publicSettings();
  out({
    user: u, csrf: session().csrf, setup: !initialized,
    settings: u ? s : { shop_name: s.shop_name, tagline: s.tagline, bill_header: s.bill_header },
  });
}

/** First run only (no owner/shop activity yet): the owner's login + the shop details printed on bills. */
export async function rAuthSetup() {
  const b = body();
  const ip = clientIp();
  await getLock('sabsn_setup');
  if (await shopInitialized()) fail('Login is already set up. Please log in.', 409);
  const why = await loginBlocked(await trustedDeviceId(), ip); if (why) fail(why, 429);
  const shopName = vStr(b.shop_name ?? '', 'Shop name', 120, true);
  const email = vEmail(b.email ?? '');
  if (email === '') fail('Please type the email address you will log in with.');
  const phone = vPhone(b.phone ?? '');
  if (phone === '') fail('Please type your 10-digit mobile number.');
  const pass = vPassword(b.password ?? null);
  const address = vStr(b.address ?? '', 'Address', 255, true);
  const gstin = vGstin(b.gstin ?? '');
  await begin();
  let id;
  try {
    id = (await q("INSERT INTO {users} (name, role, email, phone, password_hash) VALUES ('Owner', 'owner', ?, ?, ?)", [email, phone, await passwordHash(pass)])).insertId;
    await q('UPDATE {settings} SET shop_name = ?, address = ?, phone1 = ?, gstin = ?, gst_scheme = ? WHERE id = 1', [shopName, address, phone, gstin, gstin === '' ? 'none' : 'composition']);
    await commit();
  } catch (e) { await rollback(); throw e; }
  let dev = await trustedDeviceId();
  if (!dev) [dev] = await deviceAdd(strOf(b.install ?? '', 'Install'));
  await audit(id, 'setup', 'owner login + shop details created');
  await finishLogin((await q('SELECT id, name, role, billing_allowed, login_ver FROM {users} WHERE id = ?', [id])).row, dev);
}

/**
 * Email + password. Works on a brand-new phone or computer too: after the right password the device gets its place.
 * Wrong passwords are counted per device, per IP and in total (loginBlocked); the answer never tells whether the email exists.
 */
export async function rAuthLogin() {
  const b = body();
  const email = (typeof b.email === 'string' ? b.email : '').trim().toLowerCase();
  const pass = typeof b.password === 'string' ? b.password : '';
  const ip = clientIp();
  if (email === '' || pass === '') fail('Please type your email and password.');
  let dev = await trustedDeviceId();
  await getLock('sabsn_login');   // released when the request ends
  const why = await loginBlocked(dev, ip); if (why) fail(why, 429);
  const u = email.length <= 120 ? (await q("SELECT id, name, role, active, billing_allowed, password_hash, login_ver FROM {users} WHERE email = ? AND role IN ('owner','staff')", [email])).row : null;
  const ok = await passwordOk(u, pass);
  await q('INSERT INTO {login_attempts} (kind, ip, device_id, success, at) VALUES ("shop", ?, ?, ?, NOW())', [ip, dev, ok && u?.active ? 1 : 0]);
  if (!ok) { await sleep(randomInt(250, 450)); await audit(null, 'login_fail', ip); fail('Wrong email or password.', 401); }
  if (!u.active) { await audit(Number(u.id), 'login_disabled', ip); fail('This account has been disabled by the administrator.', 403); }
  if (!dev) [dev] = await deviceAdd(strOf(b.install ?? '', 'Install'));
  if (Math.random() < 0.05) await q('DELETE FROM {login_attempts} WHERE at < NOW() - INTERVAL 30 DAY');
  await audit(Number(u.id), 'login', await deviceLabel(dev));
  await finishLogin(u, dev);
}
export async function deviceLabel(dev) { return String((await q('SELECT name FROM {devices} WHERE id = ?', [Number(dev || 0)])).col || 'device'); }

async function finishLogin(u, dev) {
  const cur = session();
  await sessionRegenerate();
  await q('UPDATE {devices} SET last_used = NOW() WHERE id = ?', [dev]);
  sessionSet({
    ...(cur.admin_uid ? { admin_uid: cur.admin_uid, admin_ver: cur.admin_ver } : {}),
    uid: Number(u.id), dev, ver: Number(u.login_ver ?? 0), last: now(), born: now(), csrf: randomHex(32),
  });
  await rememberSet(dev, Number(u.id), Number(u.login_ver ?? 0));   // stays logged in on this device until "Log out"
  await q('UPDATE {users} SET last_login = NOW() WHERE id = ?', [Number(u.id)]);
  out({ user: { id: Number(u.id), name: u.name, role: u.role, billing_allowed: Number(u.billing_allowed ?? 1) === 1 }, csrf: session().csrf, settings: await publicSettings() });
}

export async function rAuthLogout() {
  const u = await me();
  if (u) await audit(Number(u.id), 'logout');
  await rememberClear(Number(session().dev ?? ((await currentDevice())?.id ?? 0)));   // "Log out" = really out on this device
  const cur = session();
  const next = cur.admin_uid ? { admin_uid: cur.admin_uid, admin_ver: cur.admin_ver, last: cur.last, born: cur.born } : {};
  await sessionRegenerate();
  next.csrf = randomHex(32);
  sessionSet(next);
  out({ ok: true, csrf: next.csrf });
}

/** Change password (old one needed). Every other device is logged out; this one stays in. */
export async function rAuthPassword() {
  const u = await needOwner();
  const b = body();
  await checkOwnPassword(u, b.old ?? null, 'old password');
  const nw = vPassword(b.new ?? null, 'New password');
  await q('UPDATE {users} SET password_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [await passwordHash(nw), Number(u.id)]);
  session().ver = Number((await q('SELECT login_ver FROM {users} WHERE id = ?', [Number(u.id)])).col);
  await rememberSet(Number(session().dev), Number(u.id), session().ver);
  await audit(Number(u.id), 'password_change');
  out({ ok: true });
}
/** Change the shop mobile (password needed). The bill phone changes too when it was the same number. */
export async function rAuthPhone() {
  const u = await needOwner();
  const b = body();
  await checkOwnPassword(u, b.password ?? null, 'phone change');
  const phone = vPhone(b.phone ?? '');
  if (phone === '') fail('Please type a 10-digit mobile number.');
  const old = String((await q('SELECT phone FROM {users} WHERE id = ?', [Number(u.id)])).col ?? '');
  await q('UPDATE {users} SET phone = ? WHERE id = ?', [phone, Number(u.id)]);
  await q("UPDATE {settings} SET phone1 = ? WHERE id = 1 AND (phone1 = ? OR phone1 = '')", [phone, old]);
  await audit(Number(u.id), 'phone_change', `${old} -> ${phone}`);
  out({ ok: true, settings: await publicSettings() });
}

/** Login email + mobile (shown in Settings). */
export async function rAuthAccount() {
  const u = await needOwner();
  const r = (await q('SELECT email, phone FROM {users} WHERE id = ?', [Number(u.id)])).row;
  out({ phone: String(r?.phone ?? ''), email: String(r?.email ?? '') });
}
/** Change the login email (password needed). Other devices stay logged in; next time they use the new email. */
export async function rAuthEmail() {
  const u = await needOwner();
  const b = body();
  await checkOwnPassword(u, b.password ?? null, 'email change');
  const email = vEmail(b.email ?? '');
  if (email === '') fail('Please type the new email address.');
  if (await emailTaken(email, Number(u.id))) fail('This email is already used by another login.', 409);
  const old = String((await q('SELECT email FROM {users} WHERE id = ?', [Number(u.id)])).col ?? '');
  await q('UPDATE {users} SET email = ? WHERE id = ?', [email, Number(u.id)]);
  await audit(Number(u.id), 'email_change', `${old} -> ${email}`);
  out({ ok: true, email });
}

/**
 * Unauthenticated password-reset request from the Login screen.
 * Rate-limited by IP and returns an identical generic message regardless of whether the email exists (no user enumeration).
 */
export async function rAuthForgotPassword() {
  const b = body();
  const email = vEmail(b.email ?? '');
  if (!email) fail('Please enter your email address.');
  const senderName = vStr(b.name ?? '', 'Your name', 80);
  const msg = vStr(b.message ?? '', 'Message', 400, true);
  if (msg.length < 4) fail('Please write a short message for the administrator.');

  const ip = clientIp();
  const ipCount = Number((await q('SELECT COUNT(*) FROM {password_reset_requests} WHERE ip = ? AND created_at > NOW() - INTERVAL 15 MINUTE', [ip])).col);
  if (ipCount >= 5) fail('Too many reset requests. Please try again in 15 minutes.', 429);

  const recentSame = (await q("SELECT id FROM {password_reset_requests} WHERE email = ? AND status = 'pending' AND created_at > NOW() - INTERVAL 10 MINUTE LIMIT 1", [email])).col;
  if (!recentSame) {
    const user = (await q("SELECT id, name, role FROM {users} WHERE email = ? AND role IN ('owner','staff') LIMIT 1", [email])).row;
    const displayUser = user ? `${user.name} (${user.role})` : (senderName || email);
    const res = await q(
      'INSERT INTO {password_reset_requests} (user_id, email, user_name, message, ip, status) VALUES (?, ?, ?, ?, ?, ?)',
      [user ? Number(user.id) : null, email, senderName || (user ? String(user.name) : ''), msg, ip, 'pending'],
    );
    const rid = Number(res.insertId);
    await q(
      'INSERT INTO {admin_notifications} (type, title, message, reset_id) VALUES (?, ?, ?, ?)',
      [
        'password_reset_request',
        `Password reset requested · ${displayUser}`,
        `${email}${senderName ? ` (${senderName})` : ''}: "${msg}"`,
        rid,
      ],
    );
    await audit(user ? Number(user.id) : null, 'password_reset_request', `${email} (#${rid})`);
    emitAdmin('password_reset_request', { reset_id: rid, email });
  }

  out({ ok: true, message: 'Your request has been sent to the administrator. Contact them for your new password.' });
}
