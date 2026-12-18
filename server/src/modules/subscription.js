/**
 * Subscription via Admin UPI ID + Admin verification & approval.
 *
 * Flow:
 *   1. Admin configures UPI ID (and plans) in /admin.
 *   2. When the shop has no active plan (or after expiry), billing is locked (PlanScreen / 402 plan_required).
 *   3. Shop owner pays via UPI (QR / UPI ID / UPI intent) and submits the UTR via POST subscription/pay-notify.
 *   4. Admin receives a notification in /admin, verifies the UPI payment, and approves (or rejects) it.
 *   5. Upon approval, package access starts from the approval timestamp (NOW()) and runs for the plan duration.
 *   6. When the package expires, billing locks again and the same process repeats.
 */
import { audit, begin, body, cfg, commit, ctx, fail, kvRead, needAuth, needOwner, out, q, rollback, strtotime, vStr } from '../core.js';
import { emitAdmin } from './events.js';

export const BASE_PLANS = [
  { id: 'monthly', label: 'Monthly', months: 1, price: 999, active: true },
  { id: 'quarterly', label: 'Quarterly', months: 3, price: 2699, active: true },
  { id: 'yearly', label: 'Yearly', months: 12, price: 9999, active: true },
];

export const PLANS = BASE_PLANS;
const REMIND_DAYS = 7;

/** Routes that work without an active plan (needAuth lets them through). */
export const LOCK_FREE = new Set([
  'GET auth/me', 'POST auth/logout', 'GET auth/account', 'POST auth/password', 'POST auth/email', 'POST auth/phone',
  'GET subscription', 'POST subscription/pay-notify', 'POST subscription/cancel-request', 'GET backup',
]);

/** Synchronous fallback plans (used by CLI / static pages when DB context is not loaded). */
export function plansNow() {
  const t = !cfg().https_only && cfg().plan_test_prices && typeof cfg().plan_test_prices === 'object' ? cfg().plan_test_prices : {};
  return BASE_PLANS.map(p => {
    const v = Number(t[p.id]);
    return Number.isInteger(v) && v >= 1 && v < p.price ? { ...p, price: v, test: true } : p;
  });
}

/** Plans with any admin overrides from kv ('admin_plans'), plus local test prices if non-HTTPS. */
export async function plansConfig(includeInactive = false) {
  let saved = {};
  try {
    const raw = await kvRead('admin_plans');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) if (item && typeof item.id === 'string') saved[item.id] = item;
      }
    }
  } catch { /* ignore invalid json */ }
  const t = !cfg().https_only && cfg().plan_test_prices && typeof cfg().plan_test_prices === 'object' ? cfg().plan_test_prices : {};
  const list = BASE_PLANS.map(base => {
    const ov = saved[base.id] || {};
    const label = typeof ov.label === 'string' && ov.label.trim() ? ov.label.trim().slice(0, 40) : base.label;
    const months = Number.isInteger(Number(ov.months)) && Number(ov.months) >= 1 && Number(ov.months) <= 36 ? Number(ov.months) : base.months;
    let price = Number.isInteger(Number(ov.price)) && Number(ov.price) >= 1 ? Number(ov.price) : base.price;
    const active = ov.active === undefined ? base.active : !!ov.active;
    let test = false;
    const tv = Number(t[base.id]);
    if (Number.isInteger(tv) && tv >= 1 && tv < price) { price = tv; test = true; }
    return { id: base.id, label, months, price, active, ...(test ? { test: true } : {}) };
  });
  return includeInactive ? list : list.filter(p => p.active);
}

/** Admin-configured UPI details from kv (single query). */
export async function upiConfig() {
  const rows = (await q("SELECT k, v FROM {kv} WHERE k IN ('admin_upi_id','admin_upi_name','admin_pay_note')")).rows || [];
  const map = Object.fromEntries(rows.map(r => [r.k, r.v]));
  const id = String(map.admin_upi_id || '').trim();
  const name = String(map.admin_upi_name || '').trim() || 'SABSN Billing';
  const note = String(map.admin_pay_note || '').trim();
  return { upi_id: id, upi_name: name, pay_note: note, configured: id !== '' };
}

/** The shop's (or a specific user's) current plan state, checked against exact start/expiry timestamps. */
export async function subscriptionState(userId = null) {
  const [settingsRes, userRes] = await Promise.all([
    q('SELECT plan, plan_until, plan_started_at, plan_expires_at, NOW() AS db_now FROM {settings} WHERE id = 1'),
    userId ? q('SELECT plan, plan_started_at, plan_expires_at FROM {users} WHERE id = ?', [Number(userId)]) : Promise.resolve(null),
  ]);
  const s = settingsRes.row || {};
  const u = userRes ? userRes.row : null;
  const useUser = !!(u && u.plan_expires_at);
  const planId = useUser ? u.plan : s.plan;
  const expiresRaw = useUser
    ? String(u.plan_expires_at).slice(0, 19)
    : (s.plan_expires_at ? String(s.plan_expires_at).slice(0, 19) : (s.plan_until ? `${String(s.plan_until).slice(0, 10)} 23:59:59` : null));
  const startedRaw = useUser
    ? (u.plan_started_at ? String(u.plan_started_at).slice(0, 19) : null)
    : (s.plan_started_at ? String(s.plan_started_at).slice(0, 19) : null);
  const until = expiresRaw ? expiresRaw.slice(0, 10) : null;
  let state = 'none';
  let daysLeft = null;
  let hoursLeft = 0;
  if (expiresRaw) {
    const nowTs = Number(strtotime(String(s.db_now).slice(0, 19))) || Math.floor(Date.now() / 1000);
    const startTs = startedRaw ? (Number(strtotime(startedRaw)) || 0) : 0;
    const expTs = Number(strtotime(expiresRaw)) || 0;
    const diff = expTs - nowTs;
    if (startTs > 0 && nowTs < startTs) {
      state = 'scheduled';
      daysLeft = Math.ceil((expTs - startTs) / 86400);
      hoursLeft = 0;
    } else if (diff <= 0) {
      state = 'ended';
      daysLeft = Math.floor(diff / 86400);
      hoursLeft = 0;
    } else {
      daysLeft = Math.ceil(diff / 86400);
      hoursLeft = Math.ceil(diff / 3600);
      state = diff <= REMIND_DAYS * 86400 ? 'ending' : 'active';
    }
  }
  return {
    plan: planId || null,
    until,
    started_at: startedRaw,
    expires_at: expiresRaw,
    days_left: daysLeft,
    hours_left: hoursLeft,
    state,
    active: state === 'active' || state === 'ending',
  };
}

/** Is the plan active for this user? (cached once per request; used by needAuth). */
export async function planActive(u = null) {
  const c = ctx();
  const key = u?.id ? `planActive:${u.id}` : 'planActive';
  if (c[key] === undefined) c[key] = (await subscriptionState(u?.id ?? null)).active;
  return c[key];
}

const mapPayment = r => r ? ({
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
}) : null;

export async function rSubscription() {
  const u = await needAuth();
  if (u.role !== 'owner') {
    const [state, pendingRow] = await Promise.all([
      subscriptionState(u.id),
      q("SELECT id, plan, plan_label, amount, status, created_at FROM {plan_payments} WHERE status = 'pending' ORDER BY id DESC LIMIT 1").then(r => r.row),
    ]);
    out({
      ...state,
      plans: [],
      upi: { upi_id: '', upi_name: 'SABSN Billing', pay_note: '', configured: false },
      pending: pendingRow ? { id: Number(pendingRow.id), plan: pendingRow.plan, plan_label: pendingRow.plan_label || pendingRow.plan, months: 1, amount: Number(pendingRow.amount), upi_id: '', utr: '', payer_name: '', user_note: '', status: 'pending', period_from: null, period_to: null, admin_note: '', created_at: pendingRow.created_at ? String(pendingRow.created_at).slice(0, 19) : null, reviewed_at: null } : null,
      last: null,
      latest_rejected: null,
      history: [],
    });
  }
  const [state, plans, upi, pendingRow, lastRow, latestRow, historyRows] = await Promise.all([
    subscriptionState(u.id),
    plansConfig(false),
    upiConfig(),
    q("SELECT * FROM {plan_payments} WHERE status = 'pending' ORDER BY id DESC LIMIT 1").then(r => r.row),
    q("SELECT * FROM {plan_payments} WHERE status = 'approved' ORDER BY id DESC LIMIT 1").then(r => r.row),
    q("SELECT * FROM {plan_payments} WHERE status IN ('approved','rejected') ORDER BY id DESC LIMIT 1").then(r => r.row),
    q('SELECT * FROM {plan_payments} ORDER BY id DESC LIMIT 12').then(r => r.rows),
  ]);
  out({
    ...state,
    plans,
    upi,
    pending: mapPayment(pendingRow),
    last: mapPayment(lastRow),
    latest_rejected: !pendingRow && latestRow?.status === 'rejected' ? mapPayment(latestRow) : null,
    history: historyRows.map(mapPayment),
  });
}

/** Bill board user submits UPI payment proof (UTR) -> creates pending payment + notifies Admin. Does NOT unlock app. */
export async function rSubscriptionPayNotify() {
  const o = await needOwner();
  const b = body();
  const upi = await upiConfig();
  if (!upi.configured) fail('Admin has not configured a UPI ID yet. Please contact the administrator.', 503);

  const plans = await plansConfig(false);
  const plan = plans.find(p => p.id === b.plan) || null;
  if (!plan) fail('Please choose a valid plan.');

  const utr = vStr(b.utr ?? '', 'UTR / Transaction Reference', 40, true).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9._-]{6,40}$/.test(utr)) fail('UTR / Transaction ID must be 6 to 40 letters or numbers (no spaces).');

  const payerName = vStr(b.payer_name ?? '', 'Sender name / UPI ID', 80);
  const userNote = vStr(b.user_note ?? '', 'Note', 255);

  let pid;
  await begin();
  try {
    const shopRow = (await q('SELECT shop_name FROM {settings} WHERE id = 1 FOR UPDATE')).row;
    const alreadyPending = (await q("SELECT id FROM {plan_payments} WHERE status = 'pending' LIMIT 1")).col;
    if (alreadyPending) { await rollback(); fail('A payment verification request is already pending admin approval. Cancel it first if you need to re-submit.', 409); }

    const dupUtr = (await q("SELECT id FROM {plan_payments} WHERE utr = ? AND status IN ('pending','approved') LIMIT 1", [utr])).col;
    if (dupUtr) { await rollback(); fail('This UTR / Transaction Reference has already been submitted.', 409); }

    const recent = Number((await q("SELECT COUNT(*) FROM {plan_payments} WHERE created_at > NOW() - INTERVAL 1 HOUR")).col);
    if (recent >= 8) { await rollback(); fail('Too many payment notifications. Please wait a little before trying again.', 429); }

    const shopName = String(shopRow?.shop_name || 'SABSN Billing');
    const r = await q(
      `INSERT INTO {plan_payments} (plan, plan_label, months, amount, upi_id, utr, payer_name, user_note, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [plan.id, plan.label, plan.months, plan.price, upi.upi_id, utr, payerName, userNote, Number(o.id)],
    );
    pid = Number(r.insertId);

    await q(
      `INSERT INTO {admin_notifications} (type, title, message, payment_id) VALUES (?, ?, ?, ?)`,
      [
        'payment_submitted',
        `New UPI payment: ₹${plan.price} (${plan.label})`,
        `${shopName} submitted UTR ${utr}${payerName ? ` from ${payerName}` : ''} for ${plan.label} plan (₹${plan.price}). Verify and approve to activate.`,
        pid,
      ],
    );
    await commit();
  } catch (e) { await rollback(); throw e; }

  await audit(Number(o.id), 'plan_pay_notify', `${plan.label} ₹${plan.price} UTR:${utr} (#${pid})`);
  emitAdmin('payment_notify', { payment_id: pid, plan: plan.id, amount: plan.price, utr });
  const created = (await q('SELECT * FROM {plan_payments} WHERE id = ?', [pid])).row;
  out({ ok: true, payment: mapPayment(created) });
}

/** Bill board user cancels their own still-pending payment notification (e.g., typo in UTR). */
export async function rSubscriptionCancelRequest() {
  const o = await needOwner();
  const id = Number(body().id || 0);
  const row = id
    ? (await q("SELECT id, utr FROM {plan_payments} WHERE id = ? AND status = 'pending'", [id])).row
    : (await q("SELECT id, utr FROM {plan_payments} WHERE status = 'pending' ORDER BY id DESC LIMIT 1")).row;
  if (!row) fail('No pending payment request found.', 404);
  await q("UPDATE {plan_payments} SET status = 'cancelled', admin_note = 'Cancelled by user before review', reviewed_at = NOW() WHERE id = ?", [Number(row.id)]);
  await q("UPDATE {admin_notifications} SET is_read = 1, read_at = NOW() WHERE payment_id = ? AND is_read = 0", [Number(row.id)]);
  await audit(Number(o.id), 'plan_pay_cancelled', `#${row.id} UTR:${row.utr || ''}`);
  emitAdmin('payment_cancelled', { payment_id: Number(row.id) });
  out({ ok: true });
}
