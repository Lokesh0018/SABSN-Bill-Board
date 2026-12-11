/**
 * Subscription, paid with Razorpay (Settings → Subscription, and the plan screen shown when no plan is active).
 *
 * Flow: POST subscription/order makes a Razorpay order → the browser opens Razorpay Checkout → POST subscription/verify
 * checks Razorpay's signature and extends the plan. If the browser is closed right after paying, the webhook
 * (POST subscription/webhook) or the status check on GET subscription still activates the plan. Each order counts once.
 *
 * Without an active plan the app is locked: needAuth() refuses every route except LOCK_FREE (login / logout,
 * the plan itself and the data backup).
 *
 * Config (shm-config.json or SHM_ env): razorpay_key_id, razorpay_key_secret, razorpay_webhook_secret (optional).
 * Keys never reach the browser except the public key id.
 */
import crypto from 'node:crypto';
import { q, out, fail, body, needOwner, audit, cfg, ctx, today, date, strtotime, begin, commit, rollback, logError, kvRead, kvPut } from '../core.js';

/** Prices in whole rupees. Quarterly ≈ 10 % off, yearly ≈ 17 % off the monthly price. */
const BASE_PLANS = [
  { id: 'monthly', label: 'Monthly', months: 1, price: 999 },
  { id: 'quarterly', label: 'Quarterly', months: 3, price: 2699 },
  { id: 'yearly', label: 'Yearly', months: 12, price: 9999 },
];
/**
 * The plans with their prices. For a test with real money, shm-config.json may hold
 * "plan_test_prices": { "monthly": 1 } (whole rupees, at least ₹1): those plans then cost that, and the app shows
 * "Test price". Leave it out on the live server.
 */
export function plansNow() {
  // test prices only on a local / test server: a live server (https_only) always uses the real prices
  const t = !cfg().https_only && cfg().plan_test_prices && typeof cfg().plan_test_prices === 'object' ? cfg().plan_test_prices : {};
  return BASE_PLANS.map(p => {
    const v = Number(t[p.id]);
    return Number.isInteger(v) && v >= 1 && v < p.price ? { ...p, price: v, test: true } : p;
  });
}
/** Plan ids, durations and labels (prices: plansNow()). */
export const PLANS = BASE_PLANS;
const REMIND_DAYS = 7;
/** Routes that work without an active plan (needAuth lets them through). */
export const LOCK_FREE = new Set([
  'GET auth/me', 'POST auth/logout', 'GET auth/account', 'POST auth/password', 'POST auth/email', 'POST auth/phone',
  'GET subscription', 'POST subscription/order', 'POST subscription/verify', 'GET backup',
  'POST subscription/autopay', 'POST subscription/autopay/verify', 'POST subscription/autopay/cancel',
]);

const planOf = id => plansNow().find(p => p.id === id) || null;
const daysBetween = (a, b) => Math.round((strtotime(b) - strtotime(a)) / 86400);
const keys = () => ({ id: String(cfg().razorpay_key_id || '').trim(), secret: String(cfg().razorpay_key_secret || '').trim(), hook: String(cfg().razorpay_webhook_secret || '').trim() });
const hmac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/** End date after adding a plan: from the current end date when it is still running, else from today. */
export function extendFrom(until, months) {
  const start = until && until >= today() ? until : today();
  return date('Y-m-d', strtotime(`${start} +${months} month`));
}

/** The shop's plan status. */
export async function subscriptionState() {
  const s = (await q('SELECT plan, plan_until FROM {settings} WHERE id = 1')).row || {};
  const until = s.plan_until ? String(s.plan_until).slice(0, 10) : null;
  const left = until ? daysBetween(today(), until) : null;
  const state = !until ? 'none' : left < 0 ? 'ended' : left <= REMIND_DAYS ? 'ending' : 'active';
  return { plan: s.plan || null, until, days_left: left, state, active: state === 'active' || state === 'ending' };
}

/** Is the plan active? (once per request; used by needAuth) */
export async function planActive() {
  const c = ctx();
  if (c.planActive === undefined) c.planActive = (await subscriptionState()).active;
  return c.planActive;
}

/** Razorpay REST call (fixed host, our own keys). */
async function razorpay(method, path, data) {
  const k = keys();
  if (!k.id || !k.secret) fail('Online payment is not set up on the server yet.', 503);
  let res;
  try {
    res = await fetch('https://api.razorpay.com/v1/' + path, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { Authorization: 'Basic ' + Buffer.from(`${k.id}:${k.secret}`).toString('base64'), 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch (e) { logError('razorpay ' + path + ': ' + e.message); fail('Could not reach Razorpay. Please try again.', 502); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { logError(`razorpay ${path}: ${res.status} ${JSON.stringify(j?.error || j).slice(0, 300)}`); fail('Razorpay did not accept the request. Please try again.', 502); }
  return j;
}

/**
 * Asks Razorpay for the payment itself (a checkout signature or a webhook is not enough on its own) and returns it only when it
 * belongs to this order / subscription, is in INR for exactly the expected amount and is CAPTURED. An only-authorized payment
 * is captured here first: otherwise Razorpay would refund it after a few days while the plan stayed on.
 */
async function confirmedPayment(paymentId, { orderId = null, subId = null, amountPaise }) {
  if (!/^pay_[A-Za-z0-9]{6,40}$/.test(String(paymentId))) return null;
  let pay = await razorpay('GET', `payments/${encodeURIComponent(paymentId)}`);
  if (orderId && pay.order_id !== orderId) return null;
  if (subId && pay.subscription_id && pay.subscription_id !== subId) return null;
  if (pay.currency !== 'INR' || Number(pay.amount) !== Number(amountPaise)) { logError(`plan payment ${paymentId}: amount ${pay.amount} ${pay.currency}, expected ${amountPaise} INR`); return null; }
  if (pay.status === 'authorized') pay = await razorpay('POST', `payments/${encodeURIComponent(paymentId)}/capture`, { amount: Number(amountPaise), currency: 'INR' });
  return pay.status === 'captured' ? pay : null;
}

/** Marks an order paid and extends the plan — only for a payment Razorpay confirms, exactly once per order. */
async function activate(orderId, paymentId, via) {
  const pre = (await q('SELECT plan, amount, status, period_to FROM {plan_payments} WHERE order_id = ?', [orderId])).row;
  if (!pre) return null;
  if (pre.status === 'paid') return pre.period_to;
  if (!(await confirmedPayment(paymentId, { orderId, amountPaise: Math.round(Number(pre.amount) * 100) }))) return null;   // before any row lock
  await begin();
  try {
    const p = (await q('SELECT id, plan, amount, status FROM {plan_payments} WHERE order_id = ? FOR UPDATE', [orderId])).row;
    if (!p) { await rollback(); return null; }
    if (p.status === 'paid') { await commit(); return (await q('SELECT period_to FROM {plan_payments} WHERE id = ?', [p.id])).col; }
    const plan = planOf(p.plan);
    const s = (await q('SELECT plan_until FROM {settings} WHERE id = 1 FOR UPDATE')).row;
    const until = extendFrom(s.plan_until ? String(s.plan_until).slice(0, 10) : null, plan.months);
    await q('UPDATE {settings} SET plan = ?, plan_until = ? WHERE id = 1', [p.plan, until]);
    await q("UPDATE {plan_payments} SET status = 'paid', payment_id = ?, period_to = ?, paid_at = NOW(), note = ? WHERE id = ?", [paymentId, until, via, p.id]);
    await commit();
    await audit(null, 'plan_paid', `${plan.label} ₹${p.amount} ${orderId} ${paymentId} → ${until} (${via})`);
    return until;
  } catch (e) { await rollback(); throw e; }
}

/** Orders opened in the last 2 days and not marked paid: ask Razorpay (covers a closed browser without a webhook). */
let lastCheck = 0;   // Razorpay is asked at most once every 30 s from the plan screen (checkout / webhook are never throttled)
async function reconcile() {
  const k = keys(); if (!k.id || !k.secret) return;
  if (Date.now() - lastCheck < 30_000) return;
  lastCheck = Date.now();
  const open = (await q("SELECT order_id FROM {plan_payments} WHERE status = 'created' AND created_at > NOW() - INTERVAL 2 DAY ORDER BY id DESC LIMIT 3")).cols;
  for (const oid of open) {
    try {
      const r = await razorpay('GET', `orders/${encodeURIComponent(oid)}/payments`);
      const paid = (r.items || []).find(x => x.status === 'captured' || x.status === 'authorized');
      if (paid) await activate(oid, String(paid.id), 'status check');   // activate() confirms + captures it
    } catch { /* next time */ }
  }
}

export async function rSubscription() {
  await needOwner();
  const due = Date.now() - lastCheck >= 30_000;
  await reconcile();
  const ap = await currentAutopay();
  if (due && ap && ['authenticated', 'active', 'pending'].includes(ap.status)) await syncAutopay(ap.subscription_id).catch(() => {});
  const auto = await currentAutopay();
  const last = (await q("SELECT plan, amount, payment_id, paid_at, period_to FROM {plan_payments} WHERE status = 'paid' ORDER BY id DESC LIMIT 1")).row;
  out({
    ...(await subscriptionState()),
    plans: plansNow(),
    online: !!(keys().id && keys().secret),
    autopay: auto && !['cancelled', 'completed', 'expired'].includes(auto.status)
      ? { plan: auto.plan, status: auto.status, next_at: auto.next_at ? String(auto.next_at).slice(0, 10) : null, method: auto.method || null } : null,
    last: last ? { plan: last.plan, amount: Number(last.amount), payment_id: last.payment_id, at: last.paid_at, until: last.period_to } : null,
  });
}

/** Opens a Razorpay order for a plan; the browser shows Razorpay Checkout with it. */
export async function rSubscriptionOrder() {
  const o = await needOwner();
  const plan = planOf(body().plan);
  if (!plan) fail('Choose a plan.');
  const recent = Number((await q("SELECT COUNT(*) FROM {plan_payments} WHERE status = 'created' AND created_at > NOW() - INTERVAL 1 HOUR")).col);
  if (recent >= 10) fail('Too many payment attempts. Please wait a little and try again.', 429);
  const r = await q("INSERT INTO {plan_payments} (plan, amount, status, created_by) VALUES (?, ?, 'created', ?)", [plan.id, plan.price, Number(o.id)]);
  const rid = Number(r.insertId);
  const order = await razorpay('POST', 'orders', { amount: plan.price * 100, currency: 'INR', receipt: `sabsn-plan-${rid}`, notes: { plan: plan.id } });
  await q('UPDATE {plan_payments} SET order_id = ? WHERE id = ?', [String(order.id), rid]);
  const acct = (await q('SELECT email, phone FROM {users} WHERE id = ?', [Number(o.id)])).row || {};
  const shop = String((await q('SELECT shop_name FROM {settings} WHERE id = 1')).col || '');
  out({
    key: keys().id, order_id: order.id, amount: order.amount, currency: 'INR',
    name: 'SABSN Billing', description: `${plan.label} plan`, prefill: { name: shop, email: acct.email || '', contact: acct.phone || '' },
  });
}

/** Razorpay Checkout's answer: order_id + payment_id signed with our key secret. */
export async function rSubscriptionVerify() {
  const o = await needOwner();
  const b = body();
  const orderId = String(b.order_id ?? ''), paymentId = String(b.payment_id ?? ''), sig = String(b.signature ?? '');
  if (!/^order_[A-Za-z0-9]{6,40}$/.test(orderId) || !/^pay_[A-Za-z0-9]{6,40}$/.test(paymentId) || !/^[a-f0-9]{64}$/.test(sig)) fail('Bad payment answer.');
  const k = keys();
  if (!k.secret || !same(hmac(k.secret, `${orderId}|${paymentId}`), sig)) { await audit(Number(o.id), 'plan_sig_fail', orderId); fail('The payment could not be verified. If money was taken, it will be checked automatically.', 400); }
  const until = await activate(orderId, paymentId, 'checkout');
  if (!until) fail('The payment is not confirmed by Razorpay yet. It is checked again automatically: open this page in a minute.', 409);
  out({ ...(await subscriptionState()) });
}

/** Razorpay webhook (payment.captured / order.paid), signed with the webhook secret. No login, no CSRF. */
/** A plan payment refunded in full: the plan time it bought is taken back (part refunds are only logged). */
async function refunded(paymentId, amount, refundedAmt) {
  await begin();
  try {
    const p = (await q("SELECT id, plan, amount FROM {plan_payments} WHERE payment_id = ? AND status = 'paid' FOR UPDATE", [paymentId])).row;
    if (!p) { await rollback(); return; }
    if (!(refundedAmt >= amount && amount > 0)) { await commit(); await audit(null, 'plan_part_refund', `${paymentId} ${refundedAmt}/${amount}`); return; }
    const plan = planOf(p.plan);
    await q("UPDATE {plan_payments} SET status = 'refunded', note = CONCAT(note, ' · refunded') WHERE id = ?", [p.id]);
    await q('UPDATE {settings} SET plan_until = DATE_SUB(plan_until, INTERVAL ? MONTH) WHERE id = 1 AND plan_until IS NOT NULL', [plan.months]);
    await commit();
    await audit(null, 'plan_refunded', `${plan.label} ${paymentId}: ${plan.months} month(s) taken back`);
  } catch (e) { await rollback(); throw e; }
}

export async function rSubscriptionWebhook() {
  const c = ctx();
  const k = keys();
  const sig = String(c.reqHeaders['x-razorpay-signature'] || '');
  if (!k.hook || !/^[a-f0-9]{64}$/.test(sig) || !same(hmac(k.hook, c.raw.toString('utf8')), sig)) fail('Bad signature', 401);
  const ev = c.json || {};
  const pay = ev.payload?.payment?.entity;
  if ((ev.event === 'payment.captured' || ev.event === 'order.paid') && pay?.order_id) await activate(String(pay.order_id), String(pay.id), 'webhook');
  if ((ev.event === 'refund.processed' || ev.event === 'payment.refunded') && pay?.id) await refunded(String(pay.id), Number(pay.amount), Number(pay.amount_refunded));
  const subId = ev.payload?.subscription?.entity?.id;
  if (String(ev.event || '').startsWith('subscription.') && subId) await syncAutopay(String(subId));   // charged / halted / cancelled …
  out({ ok: true });
}

/* ---------------- AutoPay (Razorpay Subscriptions: UPI AutoPay / card / netbanking mandate) ---------------- */

/** Most recent AutoPay row (one at a time). */
async function currentAutopay() {
  return (await q('SELECT id, plan, subscription_id, status, paid_applied, next_at, method FROM {plan_autopay} ORDER BY id DESC LIMIT 1')).row || null;
}

/** Razorpay plan id for one of our plans (made once through the API, kept in kv; a price change makes a new one). */
async function razorpayPlanId(plan) {
  const key = `rzp_plan_${plan.id}_${plan.price}`;
  const have = await kvRead(key);
  if (have) return have;
  const p = await razorpay('POST', 'plans', { period: 'monthly', interval: plan.months, item: { name: `SABSN Billing ${plan.label}`, amount: plan.price * 100, currency: 'INR' } });
  await kvPut(key, String(p.id));
  return String(p.id);
}

/**
 * Ask Razorpay for the subscription and apply what it says: each new paid cycle (paid_count) extends the plan once;
 * the status (authenticated / active / halted / cancelled …) and the next charge date are stored.
 * Called by the webhook, by GET subscription and after the mandate is approved.
 */
async function syncAutopay(subId, firstPaymentId = null) {
  const r = await razorpay('GET', `subscriptions/${encodeURIComponent(subId)}`);
  // first payment of a subscription that starts now: Razorpay may still show paid_count 0 for a moment after checkout,
  // so the checkout's own payment counts as charge 1 once Razorpay reports it captured / authorized for the full price
  let firstOk = false;
  if (firstPaymentId && Number(r.paid_count || 0) === 0) {
    const row = (await q('SELECT plan FROM {plan_autopay} WHERE subscription_id = ?', [subId])).row;
    const pl = row && planOf(row.plan);
    const pay = pl ? await confirmedPayment(firstPaymentId, { subId, amountPaise: pl.price * 100 }) : null;   // captured, exact amount
    firstOk = pay ? Number(pay.amount) : 0;
  }
  await begin();
  try {
    const a = (await q('SELECT id, plan, paid_applied, first_now FROM {plan_autopay} WHERE subscription_id = ? FOR UPDATE', [subId])).row;
    if (!a) { await rollback(); return; }
    const plan = planOf(a.plan);
    let paid = Number(r.paid_count || 0);
    if (paid === 0 && Number(a.first_now) === 1 && firstOk === plan.price * 100) paid = 1;
    let until = null;
    for (let i = Number(a.paid_applied); i < paid; i++) {   // one plan period per charge Razorpay has made
      const s = (await q('SELECT plan_until FROM {settings} WHERE id = 1 FOR UPDATE')).row;
      until = extendFrom(s.plan_until ? String(s.plan_until).slice(0, 10) : null, plan.months);
      await q('UPDATE {settings} SET plan = ?, plan_until = ? WHERE id = 1', [plan.id, until]);
      await q("INSERT INTO {plan_payments} (plan, amount, payment_id, status, period_to, note, paid_at) VALUES (?, ?, ?, 'paid', ?, 'autopay', NOW())",
        [plan.id, plan.price, `${subId}#${i + 1}`, until]);
    }
    const next = r.charge_at ? date('Y-m-d', Number(r.charge_at)) : null;
    await q('UPDATE {plan_autopay} SET status = ?, paid_applied = ?, next_at = ?, method = COALESCE(?, method) WHERE id = ?',
      [String(r.status || 'created'), Math.max(paid, Number(a.paid_applied)), next, r.payment_method || null, a.id]);
    await commit();
    if (until) await audit(null, 'plan_autopay_charged', `${plan.label} ${subId} → ${until}`);
  } catch (e) { await rollback(); throw e; }
}

/** Turn on AutoPay for a plan: a Razorpay subscription that starts charging when the current plan ends. */
export async function rSubscriptionAutopay() {
  const o = await needOwner();
  const plan = planOf(body().plan);
  if (!plan) fail('Choose a plan.');
  const cur = await currentAutopay();
  if (cur && ['authenticated', 'active', 'pending'].includes(cur.status)) fail('AutoPay is already on. Turn it off first to change the plan.', 409);
  if (Number((await q('SELECT COUNT(*) FROM {plan_autopay} WHERE created_at > NOW() - INTERVAL 1 HOUR')).col) >= 5) fail('Too many attempts. Please wait a little and try again.', 429);
  const st = await subscriptionState();
  // no running plan (first payment / expired): the first charge is taken now, in the same checkout, and the app opens.
  // a plan is running: the first automatic charge waits for its end date, so no day is paid twice.
  const now = !st.active;
  const startAt = now ? null : Math.max(Math.floor(Date.now() / 1000) + 600, Number(strtotime(`${st.until} 06:00:00`)));
  const sub = await razorpay('POST', 'subscriptions', {
    plan_id: await razorpayPlanId(plan), total_count: Math.max(5, Math.floor(120 / plan.months)), quantity: 1,
    customer_notify: 0,                                        // checkout happens in the app: Razorpay sends no approval links
    expire_by: Math.floor(Date.now() / 1000) + 2 * 86400,     // never approved within 2 days → it can no longer be approved
    ...(startAt ? { start_at: startAt } : {}),
    notes: { plan: plan.id, shop: String((await q('SELECT shop_name FROM {settings} WHERE id = 1')).col || '') },
  });
  await q("INSERT INTO {plan_autopay} (plan, subscription_id, status, first_now, created_by) VALUES (?, ?, 'created', ?, ?)", [plan.id, String(sub.id), now ? 1 : 0, Number(o.id)]);
  const acct = (await q('SELECT email, phone FROM {users} WHERE id = ?', [Number(o.id)])).row || {};
  out({
    key: keys().id, subscription_id: sub.id, name: 'SABSN Billing',
    description: now ? `${plan.label} plan · renews automatically` : `${plan.label} plan AutoPay · first charge ${date('d-m-Y', startAt)}`,
    prefill: { email: acct.email || '', contact: acct.phone || '' }, first_charge: date('Y-m-d', startAt ?? Math.floor(Date.now() / 1000)), now,
  });
}

/** Razorpay Checkout's answer after the mandate is approved: payment_id + subscription_id signed with our key secret. */
export async function rSubscriptionAutopayVerify() {
  const o = await needOwner();
  const b = body();
  const subId = String(b.subscription_id ?? ''), paymentId = String(b.payment_id ?? ''), sig = String(b.signature ?? '');
  if (!/^sub_[A-Za-z0-9]{6,40}$/.test(subId) || !/^pay_[A-Za-z0-9]{6,40}$/.test(paymentId) || !/^[a-f0-9]{64}$/.test(sig)) fail('Bad AutoPay answer.');
  const k = keys();
  if (!k.secret || !same(hmac(k.secret, `${paymentId}|${subId}`), sig)) { await audit(Number(o.id), 'autopay_sig_fail', subId); fail('AutoPay could not be verified. Please try again.', 400); }
  if (!(await q('SELECT id FROM {plan_autopay} WHERE subscription_id = ?', [subId])).col) fail('AutoPay not found.', 404);
  await syncAutopay(subId, paymentId);
  await audit(Number(o.id), 'autopay_on', subId);
  out({ ok: true, ...(await subscriptionState()) });
}

/** Turn off AutoPay: no more automatic charges (the days already paid keep running). */
export async function rSubscriptionAutopayCancel() {
  const o = await needOwner();
  const cur = await currentAutopay();
  if (!cur || ['cancelled', 'completed', 'expired'].includes(cur.status)) fail('AutoPay is not on.', 409);
  if (cur.status === 'created') await q("UPDATE {plan_autopay} SET status = 'cancelled' WHERE id = ?", [cur.id]);   // never approved: nothing at Razorpay to stop
  else {
    await razorpay('POST', `subscriptions/${encodeURIComponent(cur.subscription_id)}/cancel`, { cancel_at_cycle_end: 0 });
    await syncAutopay(cur.subscription_id);
  }
  await audit(Number(o.id), 'autopay_off', cur.subscription_id);
  out({ ok: true });
}

/**
 * Checked once at start-up (messages go to the console and the error log, never to a browser; the secret is never printed):
 * both keys or none, a well-formed key id, and a loud warning when LIVE keys run on a local (non-https) server,
 * where every test payment would be real money.
 */
export function checkRazorpayConfig() {
  const k = keys(), notes = [];
  if (!k.id && !k.secret) return notes;   // payments simply off
  if (!k.id || !k.secret) notes.push('Razorpay: razorpay_key_id and razorpay_key_secret must both be set; online payment is off until then.');
  if (k.id && !/^rzp_(live|test)_[A-Za-z0-9]{10,}$/.test(k.id)) notes.push('Razorpay: razorpay_key_id does not look like a Razorpay key id (rzp_live_… / rzp_test_…).');
  if (k.secret && (k.secret.length < 16 || /\s/.test(k.secret))) notes.push('Razorpay: razorpay_key_secret looks wrong (too short or has spaces).');
  if (k.id.startsWith('rzp_live_') && !cfg().https_only) notes.push('Razorpay: LIVE keys on a local (non-https) server: every payment here is REAL money. Use rzp_test_ keys for testing.');
  if (k.id.startsWith('rzp_test_') && cfg().https_only) notes.push('Razorpay: TEST keys on the live server: customers cannot pay real money. Put the Live keys in the server settings.');
  if (cfg().https_only && !k.hook) notes.push('Razorpay: no razorpay_webhook_secret on the live server: AutoPay renewals and refunds are only picked up when the owner opens the plan screen.');
  for (const n of notes) logError(n);
  return notes;
}
