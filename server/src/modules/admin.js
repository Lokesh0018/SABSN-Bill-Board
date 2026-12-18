/**
 * Admin Dashboard API (/admin):
 *   - Separate admin authentication (role = 'admin', independent of shop owner login & plan gate)
 *   - UPI ID & Plan configuration
 *   - Live notifications when billboard user submits UPI payment
 *   - Payment verification & approval (starts package time from approval timestamp) or rejection
 *   - Manual access grant / lock, shop usage overview, device management, audit log, CSV export
 */
import {
  addDays, audit, begin, body, clientIp, commit, date, fail, getLock, kvPut, needAdmin, adminMe, now, out,
  passwordHash, passwordVerify, q, qr, qs, randomHex, randomInt, rollback, sendCsv,
  session, sessionRegenerate, sessionSet, sleep, strOf, today, vDate, vInt, vPhone, vStr, vEmail,
} from '../core.js';
import { plansConfig, subscriptionState, upiConfig, BASE_PLANS } from './subscription.js';
import { trustedDeviceId } from './auth.js';
import { deviceAdd } from './devices.js';
import { emitSubscription } from './events.js';

const UPI_RE = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/;
const DUMMY_HASH = '$2y$10$rfOeKfShlN6JoZ6y/n.zcu3oGDTPKDBPxqYWJhu.C7Uec/3dr/NeO';

async function adminRow() {
  return (await q("SELECT id, name, role, email, password_hash, login_ver FROM {users} WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1")).row;
}

function vAdminPassword(v, field = 'Password') {
  if (typeof v !== 'string') fail(`${field}: please type a password`);
  if ([...v].length < 8 || !/\p{L}/u.test(v) || !/\d/.test(v)) fail(`${field} needs at least 8 characters, with letters and numbers.`);
  if ([...v].length > 64) fail(`${field} is too long (max 64).`);
  return v;
}

async function adminLoginBlocked(dev, ip) {
  if (dev) {
    const n = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE kind = "admin" AND device_id = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE', [Number(dev)])).col);
    if (n >= 5) return 'Too many wrong passwords. Try again in 15 minutes.';
  }
  const known = dev ? !!(await q('SELECT 1 FROM {login_attempts} WHERE kind = "admin" AND device_id = ? AND success = 1 LIMIT 1', [Number(dev)])).col : false;
  if (!known) {
    const ipn = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE kind = "admin" AND ip = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE', [ip])).col);
    if (ipn >= 10) return 'Too many wrong passwords. Try again in 15 minutes.';
    const all = Number((await q('SELECT COUNT(*) FROM {login_attempts} WHERE kind = "admin" AND success = 0 AND at > NOW() - INTERVAL 1 HOUR')).col);
    if (all >= 30) return 'Too many failed logins from new devices. Try again later.';
  }
  return null;
}

async function adminPinGuardFail(adminId, why) {
  const s = session();
  const f = (s.admin_pin_fails || []).filter(t => t > now() - 900);
  f.push(now());
  if (f.length >= 5) {
    await audit(adminId, 'admin_pin_lockout', why);
    const next = s.uid ? { uid: s.uid, dev: s.dev, ver: s.ver, last: s.last, born: s.born } : {};
    await sessionRegenerate();
    next.csrf = randomHex(32);
    sessionSet(next);
    fail('Too many wrong passwords. Please sign in again.', 401);
  }
  s.admin_pin_fails = f;
  await sleep(400);
  fail('Wrong password.', 403);
}

async function finishAdminLogin(u) {
  const cur = session();
  await sessionRegenerate();
  sessionSet({
    ...(cur.uid ? { uid: cur.uid, dev: cur.dev, ver: cur.ver } : {}),
    admin_uid: Number(u.id),
    admin_ver: Number(u.login_ver ?? 0),
    last: now(),
    born: now(),
    csrf: randomHex(32),
  });
  await q('UPDATE {users} SET last_login = NOW() WHERE id = ?', [Number(u.id)]);
  out({ admin: { id: Number(u.id), name: u.name, email: u.email, role: 'admin' }, csrf: session().csrf });
}

/* ---------------- Admin Auth ---------------- */

export async function rAdminMe() {
  const [admin, hasAdmin] = await Promise.all([adminMe(), adminRow()]);
  out({ admin, setup: !hasAdmin, csrf: session().csrf });
}

export async function rAdminSetup() {
  const b = body();
  const ip = clientIp();
  await getLock('sabsn_admin_setup');
  if (await adminRow()) fail('Admin account is already set up. Please log in.', 409);
  const dev = await trustedDeviceId();
  const why = await adminLoginBlocked(dev, ip);
  if (why) fail(why, 429);

  const name = vStr(b.name ?? 'Admin', 'Admin name', 60, true);
  const email = vEmail(b.email ?? '');
  if (!email) fail('Please enter an admin email address.');
  const dup = (await q('SELECT 1 FROM {users} WHERE email = ? LIMIT 1', [email])).col;
  if (dup) fail('This email is already used by the shop login. Use a separate admin email.', 409);
  const pass = vAdminPassword(b.password ?? null);

  const res = await q("INSERT INTO {users} (name, role, email, phone, password_hash) VALUES (?, 'admin', ?, '', ?)", [name, email, await passwordHash(pass)]);
  const id = Number(res.insertId);
  if (!dev) await deviceAdd(strOf(b.install ?? '', 'Install'));
  await audit(id, 'admin_setup', `Admin account created (${email})`);
  const row = (await q('SELECT id, name, email, role, login_ver FROM {users} WHERE id = ?', [id])).row;
  await finishAdminLogin(row);
}

export async function rAdminLogin() {
  const b = body();
  const email = (typeof b.email === 'string' ? b.email : '').trim().toLowerCase();
  const pass = typeof b.password === 'string' ? b.password : '';
  const ip = clientIp();
  if (!email || !pass) fail('Please enter your admin email and password.');

  let dev = await trustedDeviceId();
  await getLock('sabsn_admin_login');
  const why = await adminLoginBlocked(dev, ip);
  if (why) fail(why, 429);

  const u = email.length <= 120
    ? (await q("SELECT id, name, email, role, password_hash, login_ver FROM {users} WHERE email = ? AND active = 1 AND role = 'admin'", [email])).row
    : null;
  const ok = (await passwordVerify(pass, u?.password_hash ?? DUMMY_HASH)) && !!u;   // always one hash check: the time taken does not tell whether the email is an admin
  await q('INSERT INTO {login_attempts} (kind, ip, device_id, success, at) VALUES ("admin", ?, ?, ?, NOW())', [ip, dev, ok ? 1 : 0]);
  if (Math.random() < 0.01) await q('DELETE FROM {login_attempts} WHERE at < NOW() - INTERVAL 30 DAY');
  if (!ok) {
    await sleep(randomInt(250, 450));
    await audit(null, 'admin_login_fail', ip);
    fail('Wrong admin email or password.', 401);
  }
  if (!dev) [dev] = await deviceAdd(strOf(b.install ?? '', 'Install'));
  await audit(Number(u.id), 'admin_login', email);
  await finishAdminLogin(u);
}

export async function rAdminLogout() {
  const a = await adminMe();
  if (a) await audit(Number(a.id), 'admin_logout');
  const cur = session();
  const next = cur.uid ? { uid: cur.uid, dev: cur.dev, ver: cur.ver, last: cur.last, born: cur.born } : {};
  await sessionRegenerate();
  next.csrf = randomHex(32);
  sessionSet(next);
  out({ ok: true, csrf: next.csrf });
}

export async function rAdminPassword() {
  const a = await needAdmin();
  const b = body();
  const oldPass = typeof b.old === 'string' ? b.old : '';
  if (!oldPass) fail('Please enter your current password.');
  const row = (await q("SELECT id, password_hash FROM {users} WHERE id = ? AND role = 'admin' AND active = 1", [a.id])).row;
  if (!row || !(await passwordVerify(oldPass, row.password_hash))) await adminPinGuardFail(a.id, 'admin password change');
  const nw = vAdminPassword(b.new ?? null, 'New password');
  await q('UPDATE {users} SET password_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [await passwordHash(nw), a.id]);
  const newVer = Number((await q('SELECT login_ver FROM {users} WHERE id = ?', [a.id])).col);
  session().admin_ver = newVer;
  await audit(a.id, 'admin_password_change');
  out({ ok: true });
}

export async function rAdminEmail() {
  const a = await needAdmin();
  const b = body();
  const pass = typeof b.password === 'string' ? b.password : '';
  if (!pass) fail('Please enter your password.');
  const row = (await q("SELECT id, email, password_hash FROM {users} WHERE id = ? AND role = 'admin' AND active = 1", [a.id])).row;
  if (!row || !(await passwordVerify(pass, row.password_hash))) await adminPinGuardFail(a.id, 'admin email change');
  const email = vEmail(b.email ?? '');
  if (!email) fail('Please enter a valid email address.');
  const taken = (await q('SELECT 1 FROM {users} WHERE email = ? AND id <> ? LIMIT 1', [email, a.id])).col;
  if (taken) fail('This email is already used by another account.', 409);
  await q('UPDATE {users} SET email = ? WHERE id = ?', [email, a.id]);
  await audit(a.id, 'admin_email_change', `${row.email || ''} -> ${email}`);
  out({ ok: true, email });
}

/* ---------------- Overview ---------------- */

const mapPayment = r => ({
  id: Number(r.id),
  plan: r.plan,
  plan_label: r.plan_label || r.plan,
  months: Number(r.months || 1),
  amount: Number(r.amount),
  upi_id: String(r.upi_id || ''),
  utr: r.utr ? String(r.utr) : '',
  payer_name: String(r.payer_name || ''),
  user_note: String(r.user_note || ''),
  status: r.status,
  period_from: r.period_from ? String(r.period_from).slice(0, 19) : null,
  period_to: r.period_to ? String(r.period_to).slice(0, 19) : null,
  admin_note: String(r.admin_note || ''),
  created_at: r.created_at ? String(r.created_at).slice(0, 19) : null,
  reviewed_at: r.reviewed_at ? String(r.reviewed_at).slice(0, 19) : null,
});

export async function rAdminOverview() {
  await needAdmin();
  const t = today();
  const from14 = addDays(t, -13);
  const from14Ts = `${from14} 00:00:00`;
  const monthStart = `${t.slice(0, 8)}01 00:00:00`;
  const todayStart = `${t} 00:00:00`;

  const [
    sub, upi, plans,
    payStats, payPeriods, upiApprovedDaily, upiSubmittedDaily, planBreakdownRows, unreadNotifs,
    shopRow, ownerUser, billStats, prodCount, custCount, devStats, userStats, resetStats,
    auditDailyRows, loginStats, pendingRows, notifRows, auditRows,
  ] = await Promise.all([
    subscriptionState(),
    upiConfig(),
    plansConfig(true),
    qr(`SELECT
          COALESCE(SUM(status = 'pending'), 0) AS pending_count,
          COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0) AS pending_amount,
          COALESCE(SUM(status = 'approved'), 0) AS approved_count,
          COALESCE(SUM(CASE WHEN status = 'approved' THEN amount ELSE 0 END), 0) AS approved_amount,
          COALESCE(SUM(status = 'rejected'), 0) AS rejected_count,
          COALESCE(SUM(CASE WHEN status = 'rejected' THEN amount ELSE 0 END), 0) AS rejected_amount,
          COALESCE(SUM(status = 'cancelled'), 0) AS cancelled_count,
          COALESCE(SUM(CASE WHEN status = 'cancelled' THEN amount ELSE 0 END), 0) AS cancelled_amount
        FROM {plan_payments}`).then(r => r.row || {}),
    qr(`SELECT
          COALESCE(SUM(CASE WHEN status = 'approved' AND COALESCE(reviewed_at, created_at) >= ? THEN amount ELSE 0 END), 0) AS today_approved_amount,
          COALESCE(SUM(CASE WHEN status = 'approved' AND COALESCE(reviewed_at, created_at) >= ? THEN 1 ELSE 0 END), 0) AS today_approved_count,
          COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS today_submissions,
          COALESCE(SUM(CASE WHEN status = 'approved' AND COALESCE(reviewed_at, created_at) >= ? THEN amount ELSE 0 END), 0) AS month_approved_amount,
          COALESCE(SUM(CASE WHEN status = 'approved' AND COALESCE(reviewed_at, created_at) >= ? THEN 1 ELSE 0 END), 0) AS month_approved_count
        FROM {plan_payments}`, [todayStart, todayStart, todayStart, monthStart, monthStart]).then(r => r.row || {}),
    qr(`SELECT DATE_FORMAT(COALESCE(reviewed_at, created_at), '%Y-%m-%d') AS k,
               COALESCE(SUM(amount), 0) AS t,
               COUNT(*) AS n
          FROM {plan_payments}
         WHERE status = 'approved' AND COALESCE(reviewed_at, created_at) >= ?
         GROUP BY k`, [from14Ts]).then(r => r.rows || []),
    qr(`SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS k,
               COALESCE(SUM(amount), 0) AS t,
               COUNT(*) AS n
          FROM {plan_payments}
         WHERE created_at >= ?
         GROUP BY k`, [from14Ts]).then(r => r.rows || []),
    qr(`SELECT plan,
               MAX(plan_label) AS plan_label,
               COUNT(*) AS submissions,
               COALESCE(SUM(status = 'approved'), 0) AS approved_count,
               COALESCE(SUM(CASE WHEN status = 'approved' THEN amount ELSE 0 END), 0) AS approved_amount
          FROM {plan_payments}
         GROUP BY plan`).then(r => r.rows || []),
    qr('SELECT COUNT(*) FROM {admin_notifications} WHERE is_read = 0').then(r => Number(r.col)),
    qr('SELECT shop_name, phone1 FROM {settings} WHERE id = 1').then(r => r.row || {}),
    qr("SELECT email, phone, last_login FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1").then(r => r.row || {}),
    qr("SELECT COUNT(*) AS bills_total, COALESCE(SUM(total), 0) AS sales_total, COALESCE(SUM(bill_date = ?), 0) AS bills_today FROM {bills} WHERE status = 'ok'", [t]).then(r => r.row || {}),
    qr('SELECT COUNT(*) FROM {products} WHERE active = 1').then(r => Number(r.col)),
    qr('SELECT COUNT(*) FROM {customers}').then(r => Number(r.col)),
    qr(`SELECT COALESCE(SUM(revoked = 0), 0) AS active_count,
               COALESCE(SUM(revoked = 1), 0) AS revoked_count
          FROM {devices}`).then(r => r.row || {}),
    qr(`SELECT COUNT(*) AS total,
               COALESCE(SUM(active = 1 AND billing_allowed = 1), 0) AS allowed,
               COALESCE(SUM(active = 1 AND billing_allowed = 0), 0) AS disallowed,
               COALESCE(SUM(active = 0), 0) AS disabled,
               COALESCE(SUM(role = 'owner' AND active = 1), 0) AS owners,
               COALESCE(SUM(role = 'staff' AND active = 1), 0) AS staff,
               COALESCE(SUM(active = 1 AND billing_allowed = 1 AND plan IS NOT NULL AND (plan_expires_at IS NULL OR plan_expires_at > DATE_ADD(NOW(), INTERVAL 7 DAY))), 0) AS plan_healthy,
               COALESCE(SUM(active = 1 AND billing_allowed = 1 AND plan_expires_at IS NOT NULL AND plan_expires_at BETWEEN NOW() AND DATE_ADD(NOW(), INTERVAL 7 DAY)), 0) AS expiring_soon,
               COALESCE(SUM(active = 1 AND billing_allowed = 1 AND plan_expires_at IS NOT NULL AND plan_expires_at <= NOW()), 0) AS expired_users,
               COALESCE(SUM(active = 1 AND plan IS NULL), 0) AS no_plan
          FROM {users} WHERE role IN ('owner','staff')`).then(r => r.row || {}),
    qr(`SELECT COALESCE(SUM(status = 'pending'), 0) AS pending,
               COALESCE(SUM(status = 'resolved'), 0) AS resolved,
               COALESCE(SUM(status = 'dismissed'), 0) AS dismissed
          FROM {password_reset_requests}`).then(r => r.row || {}),
    qr(`SELECT DATE_FORMAT(at, '%Y-%m-%d') AS k,
               COUNT(*) AS n,
               COALESCE(SUM(action LIKE '%approve%' OR action LIKE '%grant%' OR action LIKE '%upi%' OR action LIKE '%plan%'), 0) AS admin_n
          FROM {audit_log}
         WHERE at >= ?
         GROUP BY k`, [from14Ts]).then(r => r.rows || []),
    qr(`SELECT COALESCE(SUM(success = 1), 0) AS ok_count,
               COALESCE(SUM(success = 0), 0) AS fail_count
          FROM {login_attempts}
         WHERE at >= ?`, [from14Ts]).then(r => r.row || {}),
    qr("SELECT * FROM {plan_payments} WHERE status = 'pending' ORDER BY id DESC LIMIT 10").then(r => r.rows),
    qr('SELECT id, type, title, message, payment_id, reset_id, is_read, created_at FROM {admin_notifications} ORDER BY id DESC LIMIT 8').then(r => r.rows),
    qr(`SELECT a.id, a.action, a.detail, a.ip, a.at, u.name AS user_name, u.role AS user_role
          FROM {audit_log} a LEFT JOIN {users} u ON u.id = a.user_id
         ORDER BY a.id DESC LIMIT 12`).then(r => r.rows),
  ]);

  const approvedMap = {};
  for (const r of upiApprovedDaily) approvedMap[String(r.k).slice(0, 10)] = { t: Number(r.t || 0), n: Number(r.n || 0) };
  const submittedMap = {};
  for (const r of upiSubmittedDaily) submittedMap[String(r.k).slice(0, 10)] = { t: Number(r.t || 0), n: Number(r.n || 0) };
  const auditMap = {};
  for (const r of auditDailyRows) auditMap[String(r.k).slice(0, 10)] = { n: Number(r.n || 0), admin_n: Number(r.admin_n || 0) };

  const upiRevenueTrend = [];
  const upiSubmissionTrend = [];
  const adminActivityTrend = [];
  for (let i = 0; i < 14; i++) {
    const k = addDays(from14, i);
    upiRevenueTrend.push({ k, t: approvedMap[k]?.t ?? 0, n: approvedMap[k]?.n ?? 0 });
    upiSubmissionTrend.push({ k, t: submittedMap[k]?.t ?? 0, n: submittedMap[k]?.n ?? 0 });
    adminActivityTrend.push({ k, t: auditMap[k]?.admin_n ?? 0, n: auditMap[k]?.n ?? 0 });
  }

  const planMap = {};
  for (const r of planBreakdownRows) planMap[r.plan] = r;
  const planBreakdown = plans.map(p => {
    const row = planMap[p.id] || {};
    return {
      id: p.id,
      label: p.label || row.plan_label || p.id,
      submissions: Number(row.submissions || 0),
      approved_count: Number(row.approved_count || 0),
      approved_amount: Number(row.approved_amount || 0),
    };
  });

  const pendingResets = Number(resetStats.pending || 0);

  out({
    subscription: sub,
    upi,
    plans,
    stats: {
      pending_count: Number(payStats.pending_count || 0),
      pending_amount: Number(payStats.pending_amount || 0),
      approved_count: Number(payStats.approved_count || 0),
      approved_amount: Number(payStats.approved_amount || 0),
      rejected_count: Number(payStats.rejected_count || 0),
      rejected_amount: Number(payStats.rejected_amount || 0),
      cancelled_count: Number(payStats.cancelled_count || 0),
      cancelled_amount: Number(payStats.cancelled_amount || 0),
      unread_notifications: unreadNotifs,
      pending_resets: pendingResets,
    },
    shop: {
      shop_name: String(shopRow.shop_name || 'SABSN Billing'),
      owner_email: String(ownerUser.email || ''),
      owner_phone: String(ownerUser.phone || shopRow.phone1 || ''),
      owner_last_login: ownerUser.last_login ? String(ownerUser.last_login).slice(0, 19) : null,
      bills_total: Number(billStats.bills_total || 0),
      bills_today: Number(billStats.bills_today || 0),
      sales_total: Number(billStats.sales_total || 0),
      products_active: prodCount,
      customers_total: custCount,
      devices_active: Number(devStats.active_count || 0),
      devices_revoked: Number(devStats.revoked_count || 0),
      users_total: Number(userStats.total || 0),
      users_allowed: Number(userStats.allowed || 0),
      users_disallowed: Number(userStats.disallowed || 0),
      users_disabled: Number(userStats.disabled || 0),
      users_owners: Number(userStats.owners || 0),
      users_staff: Number(userStats.staff || 0),
      users_plan_healthy: Number(userStats.plan_healthy || 0),
      users_expiring_soon: Number(userStats.expiring_soon || 0),
      users_expired: Number(userStats.expired_users || 0),
      users_no_plan: Number(userStats.no_plan || 0),
    },
    analytics: {
      upi_revenue_trend: upiRevenueTrend,
      upi_submission_trend: upiSubmissionTrend,
      admin_activity_trend: adminActivityTrend,
      today_approved_amount: Number(payPeriods.today_approved_amount || 0),
      today_approved_count: Number(payPeriods.today_approved_count || 0),
      today_submissions: Number(payPeriods.today_submissions || 0),
      month_approved_amount: Number(payPeriods.month_approved_amount || 0),
      month_approved_count: Number(payPeriods.month_approved_count || 0),
      reset_breakdown: {
        pending: pendingResets,
        resolved: Number(resetStats.resolved || 0),
        dismissed: Number(resetStats.dismissed || 0),
      },
      login_security: {
        success_14d: Number(loginStats.ok_count || 0),
        failed_14d: Number(loginStats.fail_count || 0),
      },
      plan_breakdown: planBreakdown,
    },
    pending_payments: pendingRows.map(mapPayment),
    recent_notifications: notifRows.map(n => ({
      id: Number(n.id), type: n.type, title: n.title, message: n.message,
      payment_id: n.payment_id ? Number(n.payment_id) : null,
      reset_id: n.reset_id ? Number(n.reset_id) : null,
      is_read: !!n.is_read, created_at: String(n.created_at).slice(0, 19),
    })),
    recent_audit: auditRows.map(a => ({
      id: Number(a.id), action: a.action, detail: a.detail, ip: a.ip,
      at: String(a.at).slice(0, 19), user_name: a.user_name || 'System', user_role: a.user_role || '',
    })),
  });
}

/* ---------------- UPI & Plans Configuration ---------------- */

export async function rAdminConfigGet() {
  await needAdmin();
  out({ upi: await upiConfig(), plans: await plansConfig(true) });
}

export async function rAdminUpiSave() {
  const a = await needAdmin();
  const b = body();
  const upiId = vStr(b.upi_id ?? '', 'UPI ID', 120, true).replace(/\s+/g, '');
  if (!UPI_RE.test(upiId)) fail('Enter a valid UPI ID (for example: name@okaxis or merchant@upi).');
  const upiName = vStr(b.upi_name ?? 'SABSN Billing', 'Payee name', 80, true);
  const payNote = vStr(b.pay_note ?? '', 'Payment instructions', 240);

  await Promise.all([
    kvPut('admin_upi_id', upiId),
    kvPut('admin_upi_name', upiName),
    kvPut('admin_pay_note', payNote),
  ]);
  await audit(a.id, 'admin_upi_save', `${upiId} (${upiName})`);
  emitSubscription('config_updated');
  out({ ok: true, upi: await upiConfig() });
}

export async function rAdminPlansSave() {
  const a = await needAdmin();
  const b = body();
  const incoming = Array.isArray(b.plans) ? b.plans : null;
  if (!incoming) fail('Plans list is required.');

  const outPlans = BASE_PLANS.map(base => {
    const item = incoming.find(x => x && x.id === base.id) || {};
    const label = vStr(item.label ?? base.label, `${base.label} label`, 40, true);
    const months = vInt(item.months ?? base.months, `${base.label} months`, 1, 36);
    const price = vInt(item.price ?? base.price, `${base.label} price`, 1, 1_000_000);
    const active = item.active === undefined ? true : !!item.active;
    return { id: base.id, label, months, price, active };
  });
  if (!outPlans.some(p => p.active)) fail('At least one subscription plan must stay active.');

  await kvPut('admin_plans', JSON.stringify(outPlans));
  await audit(a.id, 'admin_plans_save', outPlans.map(p => `${p.id}:₹${p.price}/${p.months}m${p.active ? '' : '(off)'}`).join(', '));
  emitSubscription('config_updated');
  out({ ok: true, plans: await plansConfig(true) });
}

/* ---------------- Payments Verification Queue ---------------- */

export async function rAdminPaymentsList() {
  await needAdmin();
  const status = String(qs('status') || 'all');
  const search = vStr(qs('q') ?? '', 'Search', 80);
  const where = [];
  const args = [];
  if (['pending', 'approved', 'rejected', 'cancelled'].includes(status)) {
    where.push('status = ?');
    args.push(status);
  }
  if (search) {
    const like = `%${search}%`;
    where.push('(utr LIKE ? OR payer_name LIKE ? OR plan_label LIKE ? OR upi_id LIKE ? OR admin_note LIKE ?)');
    args.push(like, like, like, like, like);
  }
  const sql = `SELECT * FROM {plan_payments}${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, id DESC LIMIT 100`;
  const [rows, countsRow] = await Promise.all([
    qr(sql, args).then(r => r.rows),
    qr(`SELECT
          COUNT(*) AS all_count,
          COALESCE(SUM(status = 'pending'), 0) AS pending,
          COALESCE(SUM(status = 'approved'), 0) AS approved,
          COALESCE(SUM(status = 'rejected'), 0) AS rejected,
          COALESCE(SUM(status = 'cancelled'), 0) AS cancelled
        FROM {plan_payments}`).then(r => r.row || {}),
  ]);
  out({
    payments: rows.map(mapPayment),
    counts: {
      all: Number(countsRow.all_count || 0),
      pending: Number(countsRow.pending || 0),
      approved: Number(countsRow.approved || 0),
      rejected: Number(countsRow.rejected || 0),
      cancelled: Number(countsRow.cancelled || 0),
    },
  });
}

export async function rAdminPaymentsExport() {
  await needAdmin();
  const rows = (await qr('SELECT id, plan, plan_label, months, amount, upi_id, utr, payer_name, status, period_from, period_to, admin_note, created_at, reviewed_at FROM {plan_payments} ORDER BY id DESC')).rows;
  const csv = [
    ['ID', 'Plan', 'Months', 'Amount (INR)', 'UPI ID', 'UTR / Reference', 'Sender', 'Status', 'Access From', 'Access Until', 'Admin Note', 'Submitted At', 'Reviewed At'],
    ...rows.map(r => [r.id, r.plan_label || r.plan, r.months, r.amount, r.upi_id, r.utr || '', r.payer_name || '', r.status, r.period_from || '', r.period_to || '', r.admin_note || '', r.created_at || '', r.reviewed_at || '']),
  ];
  sendCsv(`SABSN-Payments-${date('d-M-Y')}.csv`, csv);
}

/**
 * Verify & approve a pending UPI payment.
 * Package time starts from approval time (NOW()) when the app has no running plan or has expired.
 * If an active plan is already running, it extends from the existing expiry timestamp so paid time is preserved.
 */
export async function rAdminPaymentApprove() {
  const a = await needAdmin();
  const b = body();
  const id = vInt(b.id ?? 0, 'Payment ID', 1, 999999999);
  const note = vStr(b.admin_note ?? '', 'Admin note', 255) || 'Verified UPI payment and approved';

  await begin();
  try {
    const p = (await q('SELECT * FROM {plan_payments} WHERE id = ? FOR UPDATE', [id])).row;
    if (!p) { await rollback(); fail('Payment request not found.', 404); }
    if (p.status !== 'pending') { await rollback(); fail(`This payment request is already ${p.status}.`, 409); }

    const s = (await q('SELECT plan_started_at, plan_expires_at, NOW() AS db_now FROM {settings} WHERE id = 1 FOR UPDATE')).row;
    const months = Number(p.months || 1);
    const hasActive = s?.plan_expires_at && String(s.plan_expires_at) > String(s.db_now);

    const calc = hasActive
      ? (await q('SELECT ? AS p_from, DATE_ADD(?, INTERVAL ? MONTH) AS p_to', [s.plan_expires_at, s.plan_expires_at, months])).row
      : (await q('SELECT NOW() AS p_from, DATE_ADD(NOW(), INTERVAL ? MONTH) AS p_to', [months])).row;

    const pFrom = String(calc.p_from).slice(0, 19);
    const pTo = String(calc.p_to).slice(0, 19);
    const startedAt = hasActive && s.plan_started_at ? String(s.plan_started_at).slice(0, 19) : pFrom;
    const untilDate = pTo.slice(0, 10);

    await q(
      'UPDATE {settings} SET plan = ?, plan_until = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = 1',
      [p.plan, untilDate, startedAt, pTo],
    );
    await q(
      "UPDATE {users} SET plan = ?, plan_started_at = ?, plan_expires_at = ?, billing_allowed = 1 WHERE role = 'owner'",
      [p.plan, startedAt, pTo],
    );
    await q(
      "UPDATE {plan_payments} SET status = 'approved', period_from = ?, period_to = ?, admin_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
      [pFrom, pTo, note, a.id, id],
    );
    await q("UPDATE {admin_notifications} SET is_read = 1, read_at = NOW() WHERE payment_id = ? AND is_read = 0", [id]);
    await commit();

    await audit(a.id, 'plan_approved', `#${id} ${p.plan_label || p.plan} ₹${p.amount} UTR:${p.utr || ''} (${pFrom} → ${pTo})`);
    const updated = (await q('SELECT * FROM {plan_payments} WHERE id = ?', [id])).row;
    const sub = await subscriptionState();
    emitSubscription('approved', { payment_id: id, plan: p.plan, expires_at: sub.expires_at });
    out({ ok: true, payment: mapPayment(updated), subscription: sub });
  } catch (e) { await rollback(); throw e; }
}

/** Reject a pending UPI payment with a reason (user sees the reason and stays locked). */
export async function rAdminPaymentReject() {
  const a = await needAdmin();
  const b = body();
  const id = vInt(b.id ?? 0, 'Payment ID', 1, 999999999);
  const reason = vStr(b.reason ?? '', 'Rejection reason', 255, true);
  if (reason.length < 3) fail('Please enter a short reason for rejecting this payment.');

  await begin();
  try {
    const p = (await q('SELECT * FROM {plan_payments} WHERE id = ? FOR UPDATE', [id])).row;
    if (!p) { await rollback(); fail('Payment request not found.', 404); }
    if (p.status !== 'pending') { await rollback(); fail(`This payment request is already ${p.status}.`, 409); }

    await q(
      "UPDATE {plan_payments} SET status = 'rejected', admin_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
      [reason, a.id, id],
    );
    await q("UPDATE {admin_notifications} SET is_read = 1, read_at = NOW() WHERE payment_id = ? AND is_read = 0", [id]);
    await commit();

    await audit(a.id, 'plan_rejected', `#${id} UTR:${p.utr || ''} · ${reason}`);
    const updated = (await q('SELECT * FROM {plan_payments} WHERE id = ?', [id])).row;
    emitSubscription('rejected', { payment_id: id, reason });
    out({ ok: true, payment: mapPayment(updated), subscription: await subscriptionState() });
  } catch (e) { await rollback(); throw e; }
}

/** Cancel an already-approved verification: marks payment cancelled and reverts/locks the granted access. */
export async function rAdminPaymentCancelVerification() {
  const a = await needAdmin();
  const b = body();
  const id = vInt(b.id ?? 0, 'Payment ID', 1, 999999999);
  const reason = vStr(b.reason ?? 'Verification cancelled by admin', 'Reason', 255, true);
  if (reason.length < 3) fail('Please enter a short reason for cancelling verification.');

  await begin();
  try {
    const p = (await q('SELECT * FROM {plan_payments} WHERE id = ? FOR UPDATE', [id])).row;
    if (!p) { await rollback(); fail('Payment record not found.', 404); }
    if (p.status !== 'approved') { await rollback(); fail(`Only approved payments can have verification cancelled (current status: ${p.status}).`, 409); }

    await q(
      "UPDATE {plan_payments} SET status = 'cancelled', admin_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
      [reason, a.id, id],
    );

    // Restore previous active approved payment if one still covers now; otherwise lock billing immediately
    const prev = (await q(
      "SELECT plan, period_from, period_to FROM {plan_payments} WHERE status = 'approved' AND id <> ? AND period_to > NOW() ORDER BY id DESC LIMIT 1",
      [id],
    )).row;

    if (prev) {
      const pFrom = String(prev.period_from).slice(0, 19);
      const pTo = String(prev.period_to).slice(0, 19);
      await q('UPDATE {settings} SET plan = ?, plan_until = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = 1',
        [prev.plan, pTo.slice(0, 10), pFrom, pTo]);
      await q("UPDATE {users} SET plan = ?, plan_started_at = ?, plan_expires_at = ? WHERE role = 'owner'",
        [prev.plan, pFrom, pTo]);
    } else {
      await q('UPDATE {settings} SET plan_expires_at = DATE_SUB(NOW(), INTERVAL 1 SECOND), plan_until = DATE_SUB(CURDATE(), INTERVAL 1 DAY) WHERE id = 1');
      await q("UPDATE {users} SET plan_expires_at = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE role = 'owner'");
    }
    await commit();

    await audit(a.id, 'plan_verification_cancelled', `#${id} UTR:${p.utr || ''} · ${reason}`);
    const updated = (await q('SELECT * FROM {plan_payments} WHERE id = ?', [id])).row;
    const sub = await subscriptionState();
    emitSubscription(sub.active ? 'config_updated' : 'revoked', { payment_id: id, reason });
    out({ ok: true, payment: mapPayment(updated), subscription: sub });
  } catch (e) { await rollback(); throw e; }
}

/** Reverify a cancelled or rejected payment: either reopen as pending or verify & approve immediately. */
export async function rAdminPaymentReverify() {
  const a = await needAdmin();
  const b = body();
  const id = vInt(b.id ?? 0, 'Payment ID', 1, 999999999);
  const mode = b.mode === 'pending' ? 'pending' : 'approve';
  const note = vStr(b.admin_note ?? '', 'Admin note', 255) || (mode === 'pending' ? 'Reopened for verification' : 'Reverified and approved by admin');

  await begin();
  try {
    const p = (await q('SELECT * FROM {plan_payments} WHERE id = ? FOR UPDATE', [id])).row;
    if (!p) { await rollback(); fail('Payment record not found.', 404); }
    if (!['cancelled', 'rejected'].includes(p.status)) {
      await rollback();
      fail(`Only cancelled or rejected payments can be reverified (current status: ${p.status}).`, 409);
    }

    if (mode === 'pending') {
      await q(
        "UPDATE {plan_payments} SET status = 'pending', period_from = NULL, period_to = NULL, admin_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
        [note, a.id, id],
      );
      await commit();
      await audit(a.id, 'plan_reopened', `#${id} UTR:${p.utr || ''} · ${note}`);
      const updated = (await q('SELECT * FROM {plan_payments} WHERE id = ?', [id])).row;
      emitSubscription('config_updated', { payment_id: id });
      out({ ok: true, payment: mapPayment(updated), subscription: await subscriptionState() });
      return;
    }

    const s = (await q('SELECT plan_started_at, plan_expires_at, NOW() AS db_now FROM {settings} WHERE id = 1 FOR UPDATE')).row;
    const months = Number(p.months || 1);
    const hasActive = s?.plan_expires_at && String(s.plan_expires_at) > String(s.db_now);
    const calc = hasActive
      ? (await q('SELECT ? AS p_from, DATE_ADD(?, INTERVAL ? MONTH) AS p_to', [s.plan_expires_at, s.plan_expires_at, months])).row
      : (await q('SELECT NOW() AS p_from, DATE_ADD(NOW(), INTERVAL ? MONTH) AS p_to', [months])).row;

    const pFrom = String(calc.p_from).slice(0, 19);
    const pTo = String(calc.p_to).slice(0, 19);
    const startedAt = hasActive && s.plan_started_at ? String(s.plan_started_at).slice(0, 19) : pFrom;
    const untilDate = pTo.slice(0, 10);

    await q('UPDATE {settings} SET plan = ?, plan_until = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = 1',
      [p.plan, untilDate, startedAt, pTo]);
    await q("UPDATE {users} SET plan = ?, plan_started_at = ?, plan_expires_at = ?, billing_allowed = 1 WHERE role = 'owner'",
      [p.plan, startedAt, pTo]);
    await q(
      "UPDATE {plan_payments} SET status = 'approved', period_from = ?, period_to = ?, admin_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
      [pFrom, pTo, note, a.id, id],
    );
    await q("UPDATE {admin_notifications} SET is_read = 1, read_at = NOW() WHERE payment_id = ? AND is_read = 0", [id]);
    await commit();

    await audit(a.id, 'plan_reverified', `#${id} ${p.plan_label || p.plan} ₹${p.amount} UTR:${p.utr || ''} (${pFrom} → ${pTo})`);
    const updated = (await q('SELECT * FROM {plan_payments} WHERE id = ?', [id])).row;
    const sub = await subscriptionState();
    emitSubscription('approved', { payment_id: id, plan: p.plan, expires_at: sub.expires_at });
    out({ ok: true, payment: mapPayment(updated), subscription: sub });
  } catch (e) { await rollback(); throw e; }
}

/* ---------------- Notifications ---------------- */

export async function rAdminNotificationsList() {
  await needAdmin();
  const [rows, unread, pending, pendingResets] = await Promise.all([
    qr('SELECT id, type, title, message, payment_id, reset_id, is_read, created_at, read_at FROM {admin_notifications} ORDER BY id DESC LIMIT 50').then(r => r.rows),
    qr('SELECT COUNT(*) FROM {admin_notifications} WHERE is_read = 0').then(r => Number(r.col)),
    qr("SELECT COUNT(*) FROM {plan_payments} WHERE status = 'pending'").then(r => Number(r.col)),
    qr("SELECT COUNT(*) FROM {password_reset_requests} WHERE status = 'pending'").then(r => Number(r.col)),
  ]);
  out({
    notifications: rows.map(n => ({
      id: Number(n.id), type: n.type, title: n.title, message: n.message,
      payment_id: n.payment_id ? Number(n.payment_id) : null,
      reset_id: n.reset_id ? Number(n.reset_id) : null,
      is_read: !!n.is_read, created_at: String(n.created_at).slice(0, 19),
      read_at: n.read_at ? String(n.read_at).slice(0, 19) : null,
    })),
    unread_count: unread,
    pending_count: pending,
    pending_resets: pendingResets,
  });
}

export async function rAdminNotificationsRead() {
  await needAdmin();
  const b = body();
  if (b.all) {
    await q('UPDATE {admin_notifications} SET is_read = 1, read_at = NOW() WHERE is_read = 0');
  } else {
    const id = vInt(b.id ?? 0, 'Notification ID', 1, 999999999999);
    await q('UPDATE {admin_notifications} SET is_read = 1, read_at = NOW() WHERE id = ?', [id]);
  }
  const unread = Number((await q('SELECT COUNT(*) FROM {admin_notifications} WHERE is_read = 0')).col);
  out({ ok: true, unread_count: unread });
}

/* ---------------- Manual Access Control, Devices & Audit ---------------- */

/** Manually grant or extend access from approval time (e.g. trial, cash payment, goodwill). */
export async function rAdminAccessGrant() {
  const a = await needAdmin();
  const b = body();
  const planId = ['monthly', 'quarterly', 'yearly'].includes(b.plan) ? b.plan : 'monthly';
  const days = b.days !== undefined && b.days !== null && b.days !== '' ? vInt(b.days, 'Days', 1, 1095) : null;
  const plans = await plansConfig(true);
  const planObj = plans.find(p => p.id === planId) || BASE_PLANS[0];
  const note = vStr(b.note ?? '', 'Note', 255) || (days ? `Manual grant (${days} days)` : `Manual grant (${planObj.label})`);

  await begin();
  try {
    const s = (await q('SELECT plan_started_at, plan_expires_at, NOW() AS db_now FROM {settings} WHERE id = 1 FOR UPDATE')).row;
    const extend = !!b.extend && s?.plan_expires_at && String(s.plan_expires_at) > String(s.db_now);
    const calc = days
      ? (extend
        ? (await q('SELECT ? AS p_from, DATE_ADD(?, INTERVAL ? DAY) AS p_to', [s.plan_expires_at, s.plan_expires_at, days])).row
        : (await q('SELECT NOW() AS p_from, DATE_ADD(NOW(), INTERVAL ? DAY) AS p_to', [days])).row)
      : (extend
        ? (await q('SELECT ? AS p_from, DATE_ADD(?, INTERVAL ? MONTH) AS p_to', [s.plan_expires_at, s.plan_expires_at, planObj.months])).row
        : (await q('SELECT NOW() AS p_from, DATE_ADD(NOW(), INTERVAL ? MONTH) AS p_to', [planObj.months])).row);

    const pFrom = String(calc.p_from).slice(0, 19);
    const pTo = String(calc.p_to).slice(0, 19);
    const startedAt = extend && s.plan_started_at ? String(s.plan_started_at).slice(0, 19) : pFrom;
    await q(
      'UPDATE {settings} SET plan = ?, plan_until = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = 1',
      [planId, pTo.slice(0, 10), startedAt, pTo],
    );
    await q(
      "UPDATE {users} SET plan = ?, plan_started_at = ?, plan_expires_at = ? WHERE role = 'owner'",
      [planId, startedAt, pTo],
    );
    await commit();
    await audit(a.id, 'admin_access_grant', `${planId} ${days ? days + 'd' : planObj.months + 'm'} → ${pTo} (${note})`);
    const sub = await subscriptionState();
    emitSubscription('granted', { plan: planId, expires_at: sub.expires_at });
    out({ ok: true, subscription: sub });
  } catch (e) { await rollback(); throw e; }
}

/** Immediately lock billing access (sets expiry to past). */
export async function rAdminAccessRevoke() {
  const a = await needAdmin();
  const b = body();
  const reason = vStr(b.reason ?? 'Access paused by admin', 'Reason', 255, true);
  await q('UPDATE {settings} SET plan_expires_at = DATE_SUB(NOW(), INTERVAL 1 SECOND), plan_until = DATE_SUB(CURDATE(), INTERVAL 1 DAY) WHERE id = 1');
  await q("UPDATE {users} SET plan_expires_at = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE role = 'owner'");
  await audit(a.id, 'admin_access_revoke', reason);
  emitSubscription('revoked', { reason });
  out({ ok: true, subscription: await subscriptionState() });
}

export async function rAdminDevicesList() {
  await needAdmin();
  const rows = (await qr('SELECT id, name, revoked, created_at, last_used, login_hash IS NOT NULL AS remembered FROM {devices} ORDER BY revoked ASC, last_used DESC, id DESC LIMIT 100')).rows;
  out({
    devices: rows.map(d => ({
      id: Number(d.id),
      name: String(d.name || 'Device'),
      revoked: !!d.revoked,
      remembered: !!d.remembered,
      created_at: d.created_at ? String(d.created_at).slice(0, 19) : null,
      last_used: d.last_used ? String(d.last_used).slice(0, 19) : null,
    })),
  });
}

export async function rAdminDeviceRevoke() {
  const a = await needAdmin();
  const id = vInt(body().id ?? 0, 'Device ID', 1, 999999999);
  const dev = (await q('SELECT id, name FROM {devices} WHERE id = ?', [id])).row;
  if (!dev) fail('Device not found.', 404);
  await q('UPDATE {devices} SET revoked = 1, login_hash = NULL, login_uid = NULL, login_ver = NULL WHERE id = ?', [id]);
  await audit(a.id, 'admin_device_revoke', `#${id} ${dev.name}`);
  out({ ok: true });
}

export async function rAdminAuditList() {
  await needAdmin();
  const rows = (await qr(`SELECT a.id, a.action, a.detail, a.ip, a.at, u.name AS user_name, u.role AS user_role
                            FROM {audit_log} a LEFT JOIN {users} u ON u.id = a.user_id
                           ORDER BY a.id DESC LIMIT 100`)).rows;
  out({
    logs: rows.map(a => ({
      id: Number(a.id), action: a.action, detail: a.detail, ip: a.ip,
      at: String(a.at).slice(0, 19), user_name: a.user_name || 'System', user_role: a.user_role || '',
    })),
  });
}

/* ---------------- Shop Users Management (create + allow/disallow billing per user) ---------------- */

const mapShopUser = u => ({
  id: Number(u.id),
  name: String(u.name),
  role: u.role,
  email: String(u.email || ''),
  phone: String(u.phone || ''),
  active: !!u.active,
  billing_allowed: Number(u.billing_allowed ?? 1) === 1,
  plan: u.plan || null,
  plan_started_at: u.plan_started_at ? String(u.plan_started_at).slice(0, 19) : null,
  plan_expires_at: u.plan_expires_at ? String(u.plan_expires_at).slice(0, 19) : null,
  created_at: u.created_at ? String(u.created_at).slice(0, 19) : null,
  last_login: u.last_login ? String(u.last_login).slice(0, 19) : null,
});

async function computeUserPlanWindow(planId, startDate) {
  const plans = await plansConfig(true);
  const p = plans.find(x => x.id === planId);
  if (!p) fail('Please choose a valid plan (Monthly, Quarterly, or Yearly).');
  const d = vDate(startDate || today(), 'Start date');
  const startExpr = d === today() ? 'NOW()' : `${d} 00:00:00`;
  const row = d === today()
    ? (await q('SELECT NOW() AS s, DATE_ADD(NOW(), INTERVAL ? MONTH) AS e', [p.months])).row
    : (await q('SELECT ? AS s, DATE_ADD(?, INTERVAL ? MONTH) AS e', [startExpr, startExpr, p.months])).row;
  return {
    plan: p.id,
    label: p.label,
    months: p.months,
    started_at: String(row.s).slice(0, 19),
    expires_at: String(row.e).slice(0, 19),
  };
}

export async function rAdminUsersList() {
  await needAdmin();
  const rows = (await qr(
    "SELECT id, name, role, email, phone, active, billing_allowed, plan, plan_started_at, plan_expires_at, created_at, last_login FROM {users} WHERE role IN ('owner','staff') ORDER BY FIELD(role,'owner','staff'), id ASC LIMIT 500",
  )).rows;
  out({ users: rows.map(mapShopUser) });
}

export async function rAdminUserCreate() {
  const a = await needAdmin();
  const b = body();
  const name = vStr(b.name ?? '', 'Name', 60, true);
  const email = vEmail(b.email ?? '');
  if (!email) fail('Email address is required.');
  const dup = (await q('SELECT 1 FROM {users} WHERE email = ? LIMIT 1', [email])).col;
  if (dup) fail('This email is already registered to another user.', 409);
  const phone = vPhone(b.phone ?? '');
  const pass = vAdminPassword(b.password ?? null, 'Password');
  const role = ['owner', 'staff'].includes(b.role) ? b.role : 'staff';
  const billingAllowed = b.billing_allowed === undefined ? true : !!b.billing_allowed;

  let win = null;
  if (billingAllowed && b.plan) {
    win = await computeUserPlanWindow(b.plan, b.start_date);
  }

  const res = await q(
    'INSERT INTO {users} (name, role, email, phone, password_hash, active, billing_allowed, plan, plan_started_at, plan_expires_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)',
    [name, role, email, phone, await passwordHash(pass), billingAllowed ? 1 : 0, win?.plan ?? null, win?.started_at ?? null, win?.expires_at ?? null],
  );
  if (win && role === 'owner') {
    await q('UPDATE {settings} SET plan = ?, plan_until = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = 1',
      [win.plan, win.expires_at.slice(0, 10), win.started_at, win.expires_at]);
  }
  const id = Number(res.insertId);
  await audit(a.id, 'admin_user_create', `${name} (${role}) ${email} · billing:${billingAllowed ? (win ? `${win.label} from ${win.started_at}` : 'allowed') : 'disallowed'}`);
  const row = (await q('SELECT id, name, role, email, phone, active, billing_allowed, plan, plan_started_at, plan_expires_at, created_at, last_login FROM {users} WHERE id = ?', [id])).row;
  out({ ok: true, user: mapShopUser(row) });
}

export async function rAdminUserUpdate() {
  const a = await needAdmin();
  const b = body();
  const id = vInt(b.id ?? 0, 'User ID', 1, 999999999);
  const cur = (await q("SELECT id, name, role, email, phone, active, billing_allowed, plan, plan_started_at, plan_expires_at FROM {users} WHERE id = ? AND role IN ('owner','staff')", [id])).row;
  if (!cur) fail('User not found.', 404);

  const name = vStr(b.name ?? cur.name, 'Name', 60, true);
  const email = vEmail(b.email ?? cur.email);
  if (!email) fail('Email address is required.');
  const dup = (await q('SELECT 1 FROM {users} WHERE email = ? AND id <> ? LIMIT 1', [email, id])).col;
  if (dup) fail('This email is already used by another user.', 409);
  const phone = vPhone(b.phone ?? cur.phone ?? '');
  const role = ['owner', 'staff'].includes(b.role) ? b.role : cur.role;
  const active = b.active === undefined ? !!cur.active : !!b.active;
  const billingAllowed = b.billing_allowed === undefined ? (Number(cur.billing_allowed) === 1) : !!b.billing_allowed;

  if (cur.role === 'owner' && (role !== 'owner' || !active)) {
    const otherOwners = Number((await q("SELECT COUNT(*) FROM {users} WHERE role = 'owner' AND active = 1 AND id <> ?", [id])).col);
    if (otherOwners === 0) fail('At least one active Owner account must remain.');
  }

  let win = null;
  if (billingAllowed && b.plan) {
    win = await computeUserPlanWindow(b.plan, b.start_date);
  }

  let passSql = '';
  const args = [name, role, email, phone, active ? 1 : 0, billingAllowed ? 1 : 0];
  if (win) {
    passSql += ', plan = ?, plan_started_at = ?, plan_expires_at = ?';
    args.push(win.plan, win.started_at, win.expires_at);
  }
  if (typeof b.password === 'string' && b.password !== '') {
    const pw = vAdminPassword(b.password, 'Password');
    passSql += ', password_hash = ?, login_ver = login_ver + 1';
    args.push(await passwordHash(pw));
  }
  args.push(id);
  await q(`UPDATE {users} SET name = ?, role = ?, email = ?, phone = ?, active = ?, billing_allowed = ?${passSql} WHERE id = ?`, args);
  if (win && role === 'owner') {
    await q('UPDATE {settings} SET plan = ?, plan_until = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = 1',
      [win.plan, win.expires_at.slice(0, 10), win.started_at, win.expires_at]);
  }
  if (!active) await q('UPDATE {devices} SET login_hash = NULL, login_uid = NULL, login_ver = NULL WHERE login_uid = ?', [id]);

  await audit(a.id, 'admin_user_update', `#${id} ${name} (${role}) · active:${active ? 1 : 0} · billing:${billingAllowed ? 'allowed' : 'disallowed'}`);
  emitSubscription('user_updated', { user_id: id, billing_allowed: billingAllowed, active });
  const row = (await q('SELECT id, name, role, email, phone, active, billing_allowed, plan, plan_started_at, plan_expires_at, created_at, last_login FROM {users} WHERE id = ?', [id])).row;
  out({ ok: true, user: mapShopUser(row) });
}

export async function rAdminUserToggleBilling() {
  const a = await needAdmin();
  const b = body();
  const id = vInt(b.id ?? 0, 'User ID', 1, 999999999);
  const cur = (await q("SELECT id, name, email, role FROM {users} WHERE id = ? AND role IN ('owner','staff')", [id])).row;
  if (!cur) fail('User not found.', 404);
  const allowed = !!b.billing_allowed;

  if (allowed) {
    const win = await computeUserPlanWindow(b.plan, b.start_date);
    await q(
      'UPDATE {users} SET billing_allowed = 1, plan = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = ?',
      [win.plan, win.started_at, win.expires_at, id],
    );
    if (cur.role === 'owner') {
      await q('UPDATE {settings} SET plan = ?, plan_until = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = 1',
        [win.plan, win.expires_at.slice(0, 10), win.started_at, win.expires_at]);
    }
    await audit(a.id, 'admin_user_billing_allow', `#${id} ${cur.name} (${cur.email}) · ${win.label} ${win.started_at} → ${win.expires_at}`);
    emitSubscription('user_updated', { user_id: id, billing_allowed: true, plan: win.plan, started_at: win.started_at, expires_at: win.expires_at });
    const row = (await q('SELECT id, name, role, email, phone, active, billing_allowed, plan, plan_started_at, plan_expires_at, created_at, last_login FROM {users} WHERE id = ?', [id])).row;
    out({ ok: true, id, billing_allowed: true, user: mapShopUser(row) });
  } else {
    await q('UPDATE {users} SET billing_allowed = 0 WHERE id = ?', [id]);
    await audit(a.id, 'admin_user_billing_disallow', `#${id} ${cur.name} (${cur.email})`);
    emitSubscription('user_updated', { user_id: id, billing_allowed: false });
    const row = (await q('SELECT id, name, role, email, phone, active, billing_allowed, plan, plan_started_at, plan_expires_at, created_at, last_login FROM {users} WHERE id = ?', [id])).row;
    out({ ok: true, id, billing_allowed: false, user: mapShopUser(row) });
  }
}

export async function rAdminUserDelete() {
  const a = await needAdmin();
  const id = vInt(body().id ?? 0, 'User ID', 1, 999999999);
  await begin();
  try {
    const cur = (await q("SELECT id, name, role, email FROM {users} WHERE id = ? AND role IN ('owner','staff') FOR UPDATE", [id])).row;
    if (!cur) { await rollback(); fail('User not found.', 404); }

    const fallbackRow = (await q(
      "SELECT id FROM {users} WHERE active = 1 AND role IN ('owner','staff') AND id <> ? ORDER BY FIELD(role,'owner','staff'), id ASC LIMIT 1",
      [id],
    )).row;
    const fallbackUid = fallbackRow ? Number(fallbackRow.id) : Number(a.id);

    await q('UPDATE {bills} SET created_by = ? WHERE created_by = ?', [fallbackUid, id]);
    await q('UPDATE {bills} SET cancelled_by = ? WHERE cancelled_by = ?', [fallbackUid, id]);
    await q('UPDATE {dues_payments} SET created_by = NULL WHERE created_by = ?', [id]);
    await q('UPDATE {plan_payments} SET created_by = NULL WHERE created_by = ?', [id]);
    await q('UPDATE {password_reset_requests} SET user_id = NULL WHERE user_id = ?', [id]);
    await q('UPDATE {audit_log} SET user_id = NULL WHERE user_id = ?', [id]);
    await q('UPDATE {devices} SET login_hash = NULL, login_uid = NULL, login_ver = NULL WHERE login_uid = ?', [id]);
    await q('DELETE FROM {users} WHERE id = ?', [id]);
    await commit();

    await audit(a.id, 'admin_user_delete', `#${id} ${cur.name} (${cur.role}, ${cur.email})`);
    emitSubscription('user_updated', { user_id: id, deleted: true });
    out({ ok: true });
  } catch (e) { await rollback(); throw e; }
}

/* ---------------- Password Reset Requests ---------------- */

const mapResetReq = r => ({
  id: Number(r.id),
  user_id: r.user_id ? Number(r.user_id) : null,
  email: String(r.email),
  user_name: String(r.user_name || ''),
  matched_name: r.matched_name ? String(r.matched_name) : null,
  matched_role: r.matched_role || null,
  matched_active: r.matched_active === null || r.matched_active === undefined ? null : !!r.matched_active,
  message: String(r.message || ''),
  ip: String(r.ip || ''),
  status: r.status,
  admin_note: String(r.admin_note || ''),
  created_at: r.created_at ? String(r.created_at).slice(0, 19) : null,
  resolved_at: r.resolved_at ? String(r.resolved_at).slice(0, 19) : null,
});

export async function rAdminResetRequestsList() {
  await needAdmin();
  const rows = (await qr(`
    SELECT r.*, u.name AS matched_name, u.role AS matched_role, u.active AS matched_active
      FROM {password_reset_requests} r
      LEFT JOIN {users} u ON u.id = r.user_id
     ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.id DESC
     LIMIT 60`)).rows;
  out({
    requests: rows.map(mapResetReq),
    pending_count: rows.filter(r => r.status === 'pending').length,
  });
}

export async function rAdminResetRequestResolve() {
  const a = await needAdmin();
  const b = body();
  const id = vInt(b.id ?? 0, 'Request ID', 1, 999999999);
  const action = b.action === 'dismiss' ? 'dismiss' : 'reset';
  const note = vStr(b.admin_note ?? '', 'Admin note', 255);

  await begin();
  try {
    const reqRow = (await q('SELECT * FROM {password_reset_requests} WHERE id = ? FOR UPDATE', [id])).row;
    if (!reqRow) { await rollback(); fail('Reset request not found.', 404); }
    if (reqRow.status !== 'pending') { await rollback(); fail(`This reset request is already ${reqRow.status}.`, 409); }

    if (action === 'dismiss') {
      await q(
        "UPDATE {password_reset_requests} SET status = 'dismissed', admin_note = ?, resolved_by = ?, resolved_at = NOW() WHERE id = ?",
        [note || 'Dismissed by admin', a.id, id],
      );
      await q('UPDATE {admin_notifications} SET is_read = 1, read_at = NOW() WHERE reset_id = ? AND is_read = 0', [id]);
      await commit();
      await audit(a.id, 'admin_reset_dismissed', `#${id} ${reqRow.email}`);
      out({ ok: true });
      return;
    }

    const newPass = vAdminPassword(b.new_password ?? null, 'New password');
    const targetUser = reqRow.user_id
      ? (await q("SELECT id, email, name FROM {users} WHERE id = ? AND role IN ('owner','staff') FOR UPDATE", [Number(reqRow.user_id)])).row
      : (await q("SELECT id, email, name FROM {users} WHERE email = ? AND role IN ('owner','staff') FOR UPDATE", [reqRow.email])).row;
    if (!targetUser) { await rollback(); fail('No user account matches this email. Create the user first or dismiss this request.', 404); }

    await q('UPDATE {users} SET password_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [await passwordHash(newPass), Number(targetUser.id)]);
    await q('UPDATE {devices} SET login_hash = NULL, login_uid = NULL, login_ver = NULL WHERE login_uid = ?', [Number(targetUser.id)]);
    await q(
      "UPDATE {password_reset_requests} SET user_id = ?, status = 'resolved', admin_note = ?, resolved_by = ?, resolved_at = NOW() WHERE id = ?",
      [Number(targetUser.id), note || 'Password reset by admin', a.id, id],
    );
    await q('UPDATE {admin_notifications} SET is_read = 1, read_at = NOW() WHERE reset_id = ? AND is_read = 0', [id]);
    await commit();

    await audit(a.id, 'admin_password_reset', `#${id} ${targetUser.email} (user #${targetUser.id})`);
    out({ ok: true, user_email: targetUser.email });
  } catch (e) { await rollback(); throw e; }
}
