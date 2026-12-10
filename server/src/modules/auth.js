/**
 * Login (email + password), first-run setup, password / email / mobile change, devices, staff list.
 * One owner login for the shop, shared by its staff. A new phone or computer simply logs in: it gets its place
 * in Settings → Devices on the first right password.
 */
import {
  audit, begin, body, clientIp, commit, ctx, fail, me, needAuth, needOwner, now, out, passwordHash, passwordVerify,
  pinGuardFail, q, randomHex, randomInt, rememberClear, rememberSet, rollback, session, sessionRegenerate, sessionSet, sleep, strOf,
  vEmail, vGstin, vInt, vPhone, vStr,
} from '../core.js';
import { currentDevice, deviceAdd } from './devices.js';

export const FAILS_PER_DEVICE = 5;      // wrong passwords allowed per device / 15 min
export const FAILS_PER_IP = 10;         // wrong passwords from one IP (new devices) / 15 min
export const FAILS_ALL_HOUR = 30;       // wrong passwords from ALL new devices together / hour (someone guessing from many places)

export async function publicSettings() {
  const s = (await q('SELECT shop_name, tagline, bill_header, address, phone1, phone2, gstin, jurisdiction, terms, next_bill_no, print_mode, gst_scheme, comp_rate, bill_gst_on, bill_gst_rate, bill_gst_mode FROM {settings} WHERE id = 1')).row;
  s.next_bill_no = Number(s.next_bill_no); s.comp_rate = Number(s.comp_rate);
  if (s.gstin === '') s.gst_scheme = 'none';   // no GSTIN = no GST anywhere (plain BILL)
  s.bill_gst_on = Number(s.bill_gst_on) === 1 && s.gst_scheme === 'regular'; s.bill_gst_rate = Number(s.bill_gst_rate);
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

export function vPassword(v, field = 'Password') {
  if (typeof v !== 'string') fail(`${field}: please type a password`);
  if ([...v].length < 6) fail(`${field} must have at least 6 letters or numbers.`);
  if ([...v].length > 64) fail(`${field} is too long (max 64).`);
  return v;
}
/** The email already belongs to another login. */
export async function emailTaken(email, userId = 0) { return !!(await q('SELECT 1 FROM {users} WHERE email = ? AND id <> ? LIMIT 1', [email, userId])).col; }
export async function ownerRow() { return (await q("SELECT id, name, role, email, phone, password_hash, login_ver FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")).row; }
const DUMMY = '$2y$10$rfOeKfShlN6JoZ6y/n.zcu3oGDTPKDBPxqYWJhu.C7Uec/3dr/NeO';
/** True when password is right (always runs one hash check, so the time taken tells nothing). */
export function passwordOk(u, password) { return passwordVerify(password, u?.password_hash ?? DUMMY) && !!u; }
export async function checkOwnPassword(u, password, why) {
  if (typeof password !== 'string' || password === '') fail('Please type your password.', 400);
  if ([...password].length < 6 || [...password].length > 64) { await sleep(300); fail('Wrong password.', 403); }   // can never be right: not counted
  const row = (await q('SELECT id, password_hash FROM {users} WHERE id = ? AND active = 1', [Number(u.id)])).row;
  if (!passwordOk(row, password)) await pinGuardFail(why);
}

/** 5 wrong passwords lock a device for 15 minutes; new devices are also limited per IP and all together per hour. */
export async function loginBlocked(dev, ip) {
  const n = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE device_id = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE', [Number(dev || 0)])).col);
  if (n >= FAILS_PER_DEVICE) return 'Too many wrong passwords. Try again in 15 minutes.';
  const known = dev ? !!(await q('SELECT 1 FROM {login_attempts} WHERE device_id = ? AND success = 1 LIMIT 1', [Number(dev)])).col : false;
  if (!known) {
    const ipn = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE ip = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE', [ip])).col);
    if (ipn >= FAILS_PER_IP) return 'Too many wrong passwords. Try again in 15 minutes.';
    const all = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE success = 0 AND at > NOW() - INTERVAL 1 HOUR')).col);
    if (all >= FAILS_ALL_HOUR) return 'New devices are blocked for a while because of many wrong passwords. Use a device that logged in before.';
  }
  return null;
}

export async function rAuthMe() {
  const u = await me();
  const owner = await ownerRow();
  const s = await publicSettings();
  out({
    user: u, csrf: session().csrf, setup: !owner,
    settings: u ? s : { shop_name: s.shop_name, tagline: s.tagline, bill_header: s.bill_header },
  });
}

/** First run only (no owner yet): the owner's login + the shop details printed on bills. */
export async function rAuthSetup() {
  const b = body();
  const ip = clientIp();
  await q("SELECT GET_LOCK('sabsn_setup', 10)");
  if (await ownerRow()) fail('Login is already set up. Please log in.', 409);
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
    id = (await q("INSERT INTO {users} (name, role, email, phone, password_hash) VALUES ('Owner', 'owner', ?, ?, ?)", [email, phone, passwordHash(pass)])).insertId;
    await q('UPDATE {settings} SET shop_name = ?, address = ?, phone1 = ?, gstin = ?, gst_scheme = ? WHERE id = 1', [shopName, address, phone, gstin, gstin === '' ? 'none' : 'composition']);
    await commit();
  } catch (e) { await rollback(); throw e; }
  let dev = await trustedDeviceId();
  if (!dev) [dev] = await deviceAdd(strOf(b.install ?? '', 'Install'));
  await audit(id, 'setup', 'owner login + shop details created');
  await finishLogin((await q('SELECT id, name, role, login_ver FROM {users} WHERE id = ?', [id])).row, dev);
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
  await q("SELECT GET_LOCK('sabsn_login', 10)");   // released when the request ends
  const why = await loginBlocked(dev, ip); if (why) fail(why, 429);
  const u = email.length <= 120 ? (await q('SELECT id, name, role, password_hash, login_ver FROM {users} WHERE email = ? AND active = 1', [email])).row : null;
  const ok = passwordOk(u, pass);
  await q('INSERT INTO {login_attempts} (ip, device_id, success, at) VALUES (?, ?, ?, NOW())', [ip, dev, ok ? 1 : 0]);
  if (!ok) { await sleep(randomInt(250, 450)); await audit(null, 'login_fail', ip); fail('Wrong email or password.', 401); }
  if (!dev) [dev] = await deviceAdd(strOf(b.install ?? '', 'Install'));
  if (Math.random() < 0.05) await q('DELETE FROM {login_attempts} WHERE at < NOW() - INTERVAL 30 DAY');
  await audit(Number(u.id), 'login', await deviceLabel(dev));
  await finishLogin(u, dev);
}
export async function deviceLabel(dev) { return String((await q('SELECT name FROM {devices} WHERE id = ?', [Number(dev || 0)])).col || 'device'); }

export async function finishLogin(u, dev) {
  await sessionRegenerate();
  await q('UPDATE {devices} SET last_used = NOW() WHERE id = ?', [dev]);
  sessionSet({ uid: Number(u.id), dev, ver: Number(u.login_ver ?? 0), last: now(), born: now(), csrf: randomHex(32) });
  await rememberSet(dev, Number(u.id), Number(u.login_ver ?? 0));   // stays logged in on this device until "Log out"
  await q('UPDATE {users} SET last_login = NOW() WHERE id = ?', [Number(u.id)]);
  out({ user: { id: Number(u.id), name: u.name, role: u.role }, csrf: session().csrf, settings: await publicSettings() });
}

export async function rAuthLogout() {
  const u = await me();
  if (u) await audit(Number(u.id), 'logout');
  await rememberClear(Number(session().dev ?? ((await currentDevice())?.id ?? 0)));   // "Log out" = really out on this device
  sessionSet({});
  await sessionRegenerate();
  session().csrf = randomHex(32);
  out({ ok: true, csrf: session().csrf });
}

/** Change password (old one needed). Every other device is logged out; this one stays in. */
export async function rAuthPassword() {
  const u = await needOwner();
  const b = body();
  await checkOwnPassword(u, b.old ?? null, 'old password');
  const nw = vPassword(b.new ?? null, 'New password');
  await q('UPDATE {users} SET password_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [passwordHash(nw), Number(u.id)]);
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

/** Confirms the logged-in person's password (before turning on fingerprint unlock in the app). */
export async function rAuthPassCheck() {
  const u = await needAuth();
  await checkOwnPassword(u, body().password ?? null, 'password check');
  out({ ok: true });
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

/* ---------------- devices (owner): name a phone, remove a lost phone ---------------- */
export async function rDevicesList() {
  await needOwner();
  const rows = (await q('SELECT id, name, created_at, last_used FROM {devices} WHERE revoked = 0 ORDER BY last_used IS NULL, last_used DESC LIMIT 300')).rows;
  const cur = Number(session().dev ?? 0);
  out({ devices: rows.map(r => ({ id: Number(r.id), name: r.name || 'Device', since: String(r.created_at).slice(0, 10), last_used: String(r.last_used ?? r.created_at), current: Number(r.id) === cur })) });
}
export async function rDevicesRemove() {
  const o = await needOwner();
  const id = vInt(body().id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  if (id === Number(session().dev ?? 0)) fail('This is the device you are using now.');
  const n = (await q('UPDATE {devices} SET revoked = 1, login_hash = NULL, login_uid = NULL WHERE id = ? AND revoked = 0', [id])).affected;
  if (!n) fail('Device not found.', 404);
  await audit(Number(o.id), 'device_remove', `#${id}`);
  out({ ok: true });
}
export async function rDevicesRename() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const name = vStr(b.name ?? '', 'Name', 40, true);
  const n = (await q('UPDATE {devices} SET name = ? WHERE id = ? AND revoked = 0', [name, id])).affected;
  if (!n && !(await q('SELECT 1 FROM {devices} WHERE id = ? AND revoked = 0', [id])).col) fail('Device not found.', 404);
  await audit(Number(o.id), 'device_rename', `#${id} ${name}`);
  out({ ok: true });
}

/* ---------------- staff (owner only) — one shared login; separate staff logins stay off ---------------- */
export async function rUsersList() {
  await needOwner();
  out({ users: (await q("SELECT id, name, role, last_login FROM {users} WHERE active = 1 ORDER BY role = 'owner' DESC, name")).rows });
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
