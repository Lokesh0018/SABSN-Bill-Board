/**
 * UPI Subscription & Admin Verification / Approval end-to-end tests.
 * Starts a dedicated server on port 8097 against local MySQL, verifies the full flow,
 * and restores the original subscription/UPI/admin state in `after()`.
 *
 *   node --test tests/payments.test.mjs
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 8097;
const BASE = `http://127.0.0.1:${PORT}/api/`;
const OWNER_EMAIL = process.env.SHM_TEST_EMAIL || 'sabsnnursery@gmail.com';
const OWNER_PASS = process.env.SHM_TEST_PASSWORD || 'sabsn@123';
const TEST_ADMIN_EMAIL = `test-admin-${Date.now()}@example.com`;
const TEST_ADMIN_PASS = 'AdminPass123';

let srv;
let snap = null;
const createdPaymentIds = [];
const createdUserIds = [];
const createdResetIds = [];
let createdAdminId = null;

async function db(sql, args = []) {
  const { newContext, q, withContext } = await import('../server/src/core.js');
  return withContext(newContext(), () => q(sql, args));
}

function makeClient() {
  const jar = new Map();
  let csrf = '';
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  async function call(method, route, { body, query } = {}) {
    const url = new URL(route, BASE);
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
    const res = await fetch(url, {
      method,
      redirect: 'manual',
      headers: {
        cookie: cookieHeader(),
        ...(method !== 'GET' ? { 'content-type': 'application/json', 'x-csrf-token': csrf } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(';');
      const i = kv.indexOf('=');
      const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
      const exp = attrs.find(a => /^\s*expires=/i.test(a));
      if (v === '' || (exp && new Date(exp.split('=')[1]) < new Date())) jar.delete(k);
      else jar.set(k, v);
    }
    const data = await res.json().catch(() => ({}));
    if (data.csrf) csrf = data.csrf;
    return { status: res.status, data };
  }
  return {
    get: (r, query) => call('GET', r, { query }),
    post: (r, body = {}) => call('POST', r, { body }),
    setCsrf: t => { csrf = t; },
    cookieHeader,
  };
}

before(async () => {
  // Snapshot original settings + owner plan + active plan_payments + kv UPI config so we restore cleanly
  const setRow = (await db('SELECT plan, plan_until, plan_started_at, plan_expires_at FROM settings WHERE id = 1')).row;
  const ownerRow = (await db("SELECT plan, plan_started_at, plan_expires_at, billing_allowed FROM users WHERE role = 'owner' ORDER BY id LIMIT 1")).row;
  const prevPayments = (await db("SELECT id, period_to FROM plan_payments WHERE status = 'approved' AND period_to > NOW()")).rows;
  const kvRows = (await db("SELECT k, v FROM kv WHERE k IN ('admin_upi_id','admin_upi_name','admin_pay_note')")).rows;
  snap = { setRow, ownerRow, prevPayments, kvRows };
  if (prevPayments.length) {
    const ph = prevPayments.map(() => '?').join(',');
    await db(`UPDATE plan_payments SET period_to = DATE_SUB(NOW(), INTERVAL 1 DAY) WHERE id IN (${ph})`, prevPayments.map(r => r.id));
  }

  srv = spawn(process.execPath, ['server/src/index.js'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SHM_PORT: String(PORT), SHM_HTTPS_ONLY: 'false' },
  });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE + 'auth/me')).ok) break; } catch { /* wait */ }
    await new Promise(r => setTimeout(r, 250));
  }
  const check = await fetch(BASE + 'auth/me');
  if (!check.ok) throw new Error('test server did not start');
});

after(async () => {
  srv?.kill();
  if (snap) {
    const s = snap.setRow;
    await db('UPDATE settings SET plan = ?, plan_until = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = 1',
      [s.plan, s.plan_until, s.plan_started_at, s.plan_expires_at]);
    if (snap.ownerRow) {
      await db("UPDATE users SET plan = ?, plan_started_at = ?, plan_expires_at = ?, billing_allowed = ? WHERE role = 'owner'",
        [snap.ownerRow.plan, snap.ownerRow.plan_started_at, snap.ownerRow.plan_expires_at, snap.ownerRow.billing_allowed]);
    }
    for (const r of snap.prevPayments || []) {
      await db('UPDATE plan_payments SET period_to = ? WHERE id = ?', [r.period_to, r.id]);
    }
    await db("DELETE FROM kv WHERE k IN ('admin_upi_id','admin_upi_name','admin_pay_note')");
    for (const r of snap.kvRows) await db('INSERT INTO kv (k, v) VALUES (?, ?)', [r.k, r.v]);
  }
  if (createdPaymentIds.length) {
    const ph = createdPaymentIds.map(() => '?').join(',');
    await db(`DELETE FROM admin_notifications WHERE payment_id IN (${ph})`, createdPaymentIds);
    await db(`DELETE FROM plan_payments WHERE id IN (${ph})`, createdPaymentIds);
  }
  if (createdResetIds.length) {
    const ph = createdResetIds.map(() => '?').join(',');
    await db(`DELETE FROM admin_notifications WHERE reset_id IN (${ph})`, createdResetIds);
    await db(`DELETE FROM password_reset_requests WHERE id IN (${ph})`, createdResetIds);
  }
  if (createdUserIds.length) {
    const ph = createdUserIds.map(() => '?').join(',');
    await db(`DELETE FROM users WHERE id IN (${ph})`, createdUserIds);
  }
  if (createdAdminId) {
    await db('DELETE FROM users WHERE id = ?', [createdAdminId]);
  }
  const { closePool } = await import('../server/src/core.js');
  await closePool();
});

test('removed Razorpay routes return 404', async () => {
  for (const r of ['subscription/order', 'subscription/verify', 'subscription/webhook', 'subscription/autopay', 'subscription/autopay/verify', 'subscription/autopay/cancel']) {
    assert.equal((await fetch(BASE + r, { method: 'POST' })).status, 404, r);
    assert.equal((await fetch(BASE + r)).status, 404, r);
  }
});

test('admin routes require admin authentication and CSRF token', async () => {
  const anon = makeClient();
  await anon.get('admin/me');
  assert.equal((await anon.get('admin/overview')).status, 401);
  assert.equal((await anon.get('admin/payments')).status, 401);
  assert.equal((await anon.get('admin/notifications')).status, 401);

  anon.setCsrf('');
  assert.equal((await anon.post('admin/upi', { upi_id: 'x@upi', upi_name: 'X' })).status, 403);
});

test('full UPI payment -> notification -> reject -> resubmit -> verify & approve -> expiry lock cycle', async () => {
  // 1. Clear plan on settings and owner so app starts locked
  await db('UPDATE settings SET plan = NULL, plan_until = NULL, plan_started_at = NULL, plan_expires_at = NULL WHERE id = 1');
  await db("UPDATE users SET plan = NULL, plan_started_at = NULL, plan_expires_at = NULL WHERE role = 'owner'");

  // 2. Owner logs in; cannot access billing or admin routes
  const owner = makeClient();
  await owner.get('auth/me');
  const login = await owner.post('auth/login', { email: OWNER_EMAIL, password: OWNER_PASS, install: 'paytest' + crypto.randomBytes(5).toString('hex') });
  assert.equal(login.status, 200, JSON.stringify(login.data));

  assert.equal((await owner.get('dashboard')).status, 402, 'billing locked without active plan');
  assert.equal((await owner.get('bills')).status, 402, 'bills locked without active plan');
  assert.equal((await owner.get('admin/overview')).status, 401, 'owner cannot access admin APIs');

  // 3. Admin logs in (create temporary admin if none exists yet, or use temporary admin)
  const admin = makeClient();
  const me = await admin.get('admin/me');
  assert.equal(me.status, 200);
  if (me.data.setup) {
    const su = await admin.post('admin/setup', { name: 'Test Admin', email: TEST_ADMIN_EMAIL, password: TEST_ADMIN_PASS, install: 'adm' + crypto.randomBytes(5).toString('hex') });
    assert.equal(su.status, 200, JSON.stringify(su.data));
    createdAdminId = su.data.admin.id;
  } else {
    const { passwordHash } = await import('../server/src/core.js');
    const ins = await db("INSERT INTO users (name, role, email, phone, password_hash) VALUES ('Test Admin', 'admin', ?, '', ?)", [TEST_ADMIN_EMAIL, passwordHash(TEST_ADMIN_PASS)]);
    createdAdminId = Number(ins.insertId);
    const al = await admin.post('admin/login', { email: TEST_ADMIN_EMAIL, password: TEST_ADMIN_PASS, install: 'adm' + crypto.randomBytes(5).toString('hex') });
    assert.equal(al.status, 200, JSON.stringify(al.data));
  }

  // 4. Admin sets UPI ID
  const upiRes = await admin.post('admin/upi', { upi_id: 'sabsn.test@okaxis', upi_name: 'SABSN Test Admin', pay_note: 'Verify in 5 mins' });
  assert.equal(upiRes.status, 200, JSON.stringify(upiRes.data));

  const sub1 = await owner.get('subscription');
  assert.equal(sub1.status, 200);
  assert.equal(sub1.data.active, false);
  assert.equal(sub1.data.upi.configured, true);
  assert.equal(sub1.data.upi.upi_id, 'sabsn.test@okaxis');

  // 4.5 Open real-time SSE streams for Admin & Owner to verify instant push notifications
  const readSseEvent = async (res, matchType) => {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const { value, done } = await Promise.race([
        reader.read(),
        new Promise(r => setTimeout(() => r({ value: undefined, done: true }), 5000)),
      ]);
      if (done) break;
      buf += dec.decode(value, { stream: true });
      for (const block of buf.split('\n\n')) {
        const line = block.split('\n').find(l => l.startsWith('data: '));
        if (line) {
          const parsed = JSON.parse(line.slice(6));
          if (parsed.type === matchType) { reader.cancel().catch(() => {}); return parsed; }
        }
      }
    }
    reader.cancel().catch(() => {});
    throw new Error(`Timed out waiting for SSE event ${matchType}`);
  };
  const adminSseRes = await fetch(BASE + 'admin/events', { headers: { cookie: admin.cookieHeader() } });
  assert.equal(adminSseRes.status, 200, 'admin SSE connected');
  const adminEventPromise = readSseEvent(adminSseRes, 'payment_notify');

  // 5. Owner submits UPI payment notification -> Admin notified in real time, billing STILL LOCKED
  const utr1 = 'UTRTEST' + Date.now();
  const pay1 = await owner.post('subscription/pay-notify', { plan: 'monthly', utr: utr1, payer_name: 'Test Shop', user_note: 'Paid via GPay' });
  assert.equal(pay1.status, 200, JSON.stringify(pay1.data));
  const pid1 = pay1.data.payment.id;
  createdPaymentIds.push(pid1);
  assert.equal(pay1.data.payment.status, 'pending');
  const pushedAdminEv = await adminEventPromise;
  assert.equal(pushedAdminEv.payment_id, pid1, 'admin SSE received payment_notify immediately');

  // Duplicate pending request blocked
  assert.equal((await owner.post('subscription/pay-notify', { plan: 'monthly', utr: utr1 })).status, 409);

  // Billing MUST remain locked until Admin verifies & approves
  assert.equal((await owner.get('dashboard')).status, 402, 'still locked while pending admin verification');

  // Admin sees notification & pending payment
  const notifs = await admin.get('admin/notifications');
  assert.equal(notifs.status, 200);
  assert.ok(notifs.data.unread_count >= 1, 'admin receives unread notification');
  assert.ok(notifs.data.notifications.some(n => n.payment_id === pid1), 'notification linked to payment');

  // 6. Admin rejects first payment -> user stays locked and sees rejection reason
  const rej = await admin.post('admin/payments/reject', { id: pid1, reason: 'UTR not found in bank statement' });
  assert.equal(rej.status, 200, JSON.stringify(rej.data));
  assert.equal(rej.data.payment.status, 'rejected');
  assert.equal((await owner.get('dashboard')).status, 402, 'still locked after rejection');
  const subAfterRej = await owner.get('subscription');
  assert.equal(subAfterRej.data.latest_rejected?.id, pid1);
  assert.match(subAfterRej.data.latest_rejected?.admin_note || '', /not found/);

  // Concurrent pay-notify race condition test: only 1 succeeds, the other gets 409
  const utrRace = 'UTRRACE' + Date.now();
  const [raceA, raceB] = await Promise.all([
    owner.post('subscription/pay-notify', { plan: 'monthly', utr: utrRace }),
    owner.post('subscription/pay-notify', { plan: 'monthly', utr: utrRace + 'X' }),
  ]);
  const raceWinner = [raceA, raceB].find(r => r.status === 200);
  const raceLoser = [raceA, raceB].find(r => r.status !== 200);
  assert.ok(raceWinner, `one concurrent pay-notify succeeds (${raceA.status}, ${raceB.status})`);
  assert.equal(raceLoser?.status, 409, 'concurrent duplicate pending request blocked');
  createdPaymentIds.push(raceWinner.data.payment.id);
  assert.equal((await owner.post('subscription/cancel-request', { id: raceWinner.data.payment.id })).status, 200);

  // Prototype pollution & non-object JSON payload check
  const arrRes = await admin.post('admin/upi', []);
  assert.equal(arrRes.status, 400, 'top-level JSON array rejected');
  const protoRes = await admin.post('admin/upi', JSON.parse('{"__proto__":{"polluted":"yes"},"upi_id":"sabsn.test@okaxis","upi_name":"SABSN Test Admin"}'));
  assert.equal(protoRes.status, 200);
  assert.equal(({}).polluted, undefined, 'Object.prototype not polluted');

  // 7. Owner submits valid payment -> Admin verifies & approves -> package starts from approval time & unlocks billing!
  const utr2 = 'UTRGOOD' + Date.now();
  const pay2 = await owner.post('subscription/pay-notify', { plan: 'monthly', utr: utr2, payer_name: 'Test Shop' });
  assert.equal(pay2.status, 200, JSON.stringify(pay2.data));
  const pid2 = pay2.data.payment.id;
  createdPaymentIds.push(pid2);

  const subSseRes = await fetch(BASE + 'subscription/events', { headers: { cookie: owner.cookieHeader() } });
  assert.equal(subSseRes.status, 200, 'subscription SSE connected');
  const approvedEventPromise = readSseEvent(subSseRes, 'approved');

  const appRes = await admin.post('admin/payments/approve', { id: pid2, admin_note: 'Verified in UPI statement' });
  assert.equal(appRes.status, 200, JSON.stringify(appRes.data));
  assert.equal(appRes.data.payment.status, 'approved');
  assert.ok(appRes.data.payment.period_from, 'period_from set at approval time');
  assert.ok(appRes.data.payment.period_to, 'period_to set from approval time');
  assert.equal(appRes.data.subscription.active, true);
  const pushedApproveEv = await approvedEventPromise;
  assert.equal(pushedApproveEv.payment_id, pid2, 'owner SSE received approved event immediately');

  // Double-approval is rejected (409)
  assert.equal((await admin.post('admin/payments/approve', { id: pid2 })).status, 409);

  // Billing is now UNLOCKED!
  const dash = await owner.get('dashboard');
  assert.equal(dash.status, 200, 'billing unlocked immediately after admin approval');

  // 7.2 Admin cancels verification -> billing immediately locks; Admin reverifies same payment -> unlocks!
  const cancelVer = await admin.post('admin/payments/cancel-verification', { id: pid2, reason: 'Checking bank statement again' });
  assert.equal(cancelVer.status, 200, JSON.stringify(cancelVer.data));
  assert.equal(cancelVer.data.payment.status, 'cancelled');
  assert.equal(cancelVer.data.subscription.active, false);
  assert.equal((await owner.get('dashboard')).status, 402, 'billing locked immediately after cancelling verification');

  // Reverify same payment -> first move back to pending, then reverify & approve
  const reopen = await admin.post('admin/payments/reverify', { id: pid2, mode: 'pending', admin_note: 'Reopened for recheck' });
  assert.equal(reopen.status, 200, JSON.stringify(reopen.data));
  assert.equal(reopen.data.payment.status, 'pending');
  assert.equal((await owner.get('dashboard')).status, 402, 'still locked while reopened as pending');

  // Approve again after reopening
  const reApp = await admin.post('admin/payments/approve', { id: pid2, admin_note: 'Re-checked and confirmed' });
  assert.equal(reApp.status, 200, JSON.stringify(reApp.data));
  assert.equal(reApp.data.payment.status, 'approved');
  assert.equal((await owner.get('dashboard')).status, 200, 'billing unlocked after re-approval');

  // Cancel verification again and directly reverify & approve in one step
  assert.equal((await admin.post('admin/payments/cancel-verification', { id: pid2, reason: 'Double check' })).status, 200);
  const directReverify = await admin.post('admin/payments/reverify', { id: pid2, mode: 'approve', admin_note: 'Confirmed directly' });
  assert.equal(directReverify.status, 200, JSON.stringify(directReverify.data));
  assert.equal(directReverify.data.payment.status, 'approved');
  assert.equal((await owner.get('dashboard')).status, 200, 'billing unlocked after direct reverify');

  // 7.5 Admin creates a staff user -> allow/disallow billing per user -> expiry locks everyone
  const staffEmail = `staff-${Date.now()}@example.com`;
  const staffCreate = await admin.post('admin/users/create', {
    name: 'Counter Staff', email: staffEmail, password: 'StaffPass123', role: 'staff', billing_allowed: true,
  });
  assert.equal(staffCreate.status, 200, JSON.stringify(staffCreate.data));
  const staffId = staffCreate.data.user.id;
  createdUserIds.push(staffId);

  let staff = makeClient();
  await staff.get('auth/me');
  const staffLogin = await staff.post('auth/login', { email: staffEmail, password: 'StaffPass123', install: 'stf' + crypto.randomBytes(5).toString('hex') });
  assert.equal(staffLogin.status, 200, JSON.stringify(staffLogin.data));
  assert.equal(staffLogin.data.user.role, 'staff');
  assert.equal(staffLogin.data.user.billing_allowed, true);
  assert.equal((await staff.get('bills')).status, 200, 'allowed staff user can access billing');
  assert.equal((await staff.get('products')).status, 200, 'allowed staff user can access products');

  // Admin disallows billing for this staff user (with real-time SSE check)
  const staffSseRes = await fetch(BASE + 'subscription/events', { headers: { cookie: staff.cookieHeader() } });
  assert.equal(staffSseRes.status, 200, 'staff SSE connected');
  const staffUpdateProm = readSseEvent(staffSseRes, 'user_updated');

  const disallowRes = await admin.post('admin/users/toggle-billing', { id: staffId, billing_allowed: false });
  assert.equal(disallowRes.status, 200, JSON.stringify(disallowRes.data));
  const staffEv = await staffUpdateProm;
  assert.equal(staffEv.billing_allowed, false, 'staff SSE received disallow event');

  const disallowedBills = await staff.get('bills');
  assert.equal(disallowedBills.status, 403, 'disallowed staff cannot use billing');
  assert.equal(disallowedBills.data.code, 'billing_disallowed');
  assert.equal((await staff.get('auth/me')).data.user.billing_allowed, false);
  // Owner is still allowed!
  assert.equal((await owner.get('dashboard')).status, 200, 'owner still has billing access');

  // Re-allow billing for staff user with selected plan & start_date (today)
  const todayStr = new Date().toISOString().slice(0, 10);
  const allowWithPlan = await admin.post('admin/users/toggle-billing', { id: staffId, billing_allowed: true, plan: 'quarterly', start_date: todayStr });
  assert.equal(allowWithPlan.status, 200, JSON.stringify(allowWithPlan.data));
  assert.equal(allowWithPlan.data.user.plan, 'quarterly');
  assert.ok(allowWithPlan.data.user.plan_started_at);
  assert.ok(allowWithPlan.data.user.plan_expires_at);
  assert.equal((await staff.get('bills')).status, 200, 're-allowed staff with plan can use billing');

  // Forgot-password request from login screen -> Admin receives notification & resets password
  const anonReset = makeClient();
  await anonReset.get('auth/me');
  const unknownReset = await anonReset.post('auth/forgot-password', { email: `nobody-${Date.now()}@example.com`, message: 'Forgot my pass' });
  const knownReset = await anonReset.post('auth/forgot-password', { email: staffEmail, name: 'Counter Staff', message: 'Forgot my staff password, please reset' });
  assert.equal(unknownReset.status, 200);
  assert.equal(knownReset.status, 200);
  assert.equal(unknownReset.data.message, knownReset.data.message, 'no user enumeration on forgot-password');

  const resetsList = await admin.get('admin/reset-requests');
  assert.equal(resetsList.status, 200);
  const matchedReq = resetsList.data.requests.find(r => r.email === staffEmail && r.status === 'pending');
  assert.ok(matchedReq, 'admin portal received password reset request');
  createdResetIds.push(matchedReq.id);
  for (const r of resetsList.data.requests.filter(x => x.email.startsWith('nobody-'))) createdResetIds.push(r.id);

  const resetAction = await admin.post('admin/reset-requests/resolve', {
    id: matchedReq.id, action: 'reset', new_password: 'NewStaffPass99', admin_note: 'Reset and shared',
  });
  assert.equal(resetAction.status, 200, JSON.stringify(resetAction.data));
  const staffReloginOld = makeClient();
  await staffReloginOld.get('auth/me');
  assert.equal((await staffReloginOld.post('auth/login', { email: staffEmail, password: 'StaffPass123' })).status, 401, 'old password rejected');
  assert.equal((await staffReloginOld.post('auth/login', { email: staffEmail, password: 'NewStaffPass99', install: 'stf2' + crypto.randomBytes(5).toString('hex') })).status, 200, 'new reset password works');
  // Previous session invalidated on password reset; use the newly logged-in session
  assert.equal((await staff.get('bills')).status, 401, 'old staff session invalidated after password reset');
  staff = staffReloginOld;

  // Future start_date -> scheduled (cannot use billing until start date)
  const futureDate = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
  const schedRes = await admin.post('admin/users/toggle-billing', { id: staffId, billing_allowed: true, plan: 'monthly', start_date: futureDate });
  assert.equal(schedRes.status, 200);
  assert.equal((await staff.get('subscription')).data.state, 'scheduled');
  assert.equal((await staff.get('bills')).status, 402, 'scheduled future plan locks billing until start date');

  // Per-user plan expired -> staff locked even while owner is active
  await db('UPDATE users SET plan_started_at = DATE_SUB(NOW(), INTERVAL 35 DAY), plan_expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE id = ?', [staffId]);
  assert.equal((await staff.get('subscription')).data.state, 'ended');
  assert.equal((await staff.get('bills')).status, 402, 'staff locked when their assigned plan expires');
  assert.equal((await owner.get('dashboard')).status, 200, 'owner still active while owner plan has not expired');

  // Reset staff to active plan starting today, then expire shop + owner plan -> BOTH locked!
  assert.equal((await admin.post('admin/users/toggle-billing', { id: staffId, billing_allowed: true, plan: 'monthly', start_date: todayStr })).status, 200);

  // 8. Simulate expiry -> billing immediately locks for BOTH owner AND staff!
  await db('UPDATE settings SET plan_expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE), plan_until = DATE_SUB(CURDATE(), INTERVAL 1 DAY) WHERE id = 1');
  await db('UPDATE users SET plan_expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE id IN (?, 1)', [staffId]);
  const subExpired = await owner.get('subscription');
  assert.equal(subExpired.data.active, false);
  assert.equal(subExpired.data.state, 'ended');
  assert.equal((await owner.get('dashboard')).status, 402, 'owner locked immediately after package expiry');
  assert.equal((await staff.get('bills')).status, 402, 'staff locked immediately after package expiry');
  assert.equal((await staff.get('subscription')).data.active, false, 'staff subscription endpoint reports inactive');
});

test('test prices are ignored on a live (https_only) server', async () => {
  const run = env => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e',
      "const { plansNow } = await import('./server/src/modules/subscription.js'); console.log(JSON.stringify(plansNow().map(x => x.price)));"],
    { cwd: ROOT, env: { ...process.env, SHM_PLAN_TEST_PRICES: '{"monthly":1}', ...env } });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').pop())); } catch (e) { reject(e); } });
  });
  assert.deepEqual(await run({ SHM_HTTPS_ONLY: 'true' }), [999, 2699, 9999], 'live server: real prices');
  assert.deepEqual(await run({ SHM_HTTPS_ONLY: 'false' }), [1, 2699, 9999], 'local: test price allowed');
});
