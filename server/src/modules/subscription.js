/**
 * Subscription (Settings → Subscription): the shop's current plan, its end date and the three plans.
 * The shop pays the app provider by UPI and sends the UPI reference here; the provider checks it and extends the
 * plan from the command line (npm run subscription). An ended plan only shows a reminder: billing never stops.
 *
 * Config (shm-config.json or SHM_ env): subscription_upi = the provider's UPI ID, subscription_payee = the name shown.
 */
import { q, out, fail, body, needOwner, audit, cfg, today, date, strtotime } from '../core.js';

/** Prices in whole rupees. Quarterly ≈ 10 % off, yearly ≈ 17 % off the monthly price. */
export const PLANS = [
  { id: 'monthly', label: 'Monthly', months: 1, price: 999 },
  { id: 'quarterly', label: 'Quarterly', months: 3, price: 2699 },
  { id: 'yearly', label: 'Yearly', months: 12, price: 9999 },
];
const REMIND_DAYS = 7;

const planOf = id => PLANS.find(p => p.id === id) || null;
const daysBetween = (a, b) => Math.round((strtotime(b) - strtotime(a)) / 86400);

/** End date after adding a plan: from the current end date when it is still running, else from today. */
export function extendFrom(until, months) {
  const start = until && until >= today() ? until : today();
  return date('Y-m-d', strtotime(`${start} +${months} month`));
}

/** The shop's plan status (also used by the reminder banner). */
export async function subscriptionState() {
  const s = (await q('SELECT plan, plan_until FROM {settings} WHERE id = 1')).row || {};
  const until = s.plan_until ? String(s.plan_until).slice(0, 10) : null;
  const left = until ? daysBetween(today(), until) : null;
  const state = !until ? 'none' : left < 0 ? 'ended' : left <= REMIND_DAYS ? 'ending' : 'active';
  return { plan: s.plan || null, until, days_left: left, state };
}

export async function rSubscription() {
  await needOwner();
  const pending = (await q("SELECT id, plan, amount, utr, created_at FROM {plan_payments} WHERE status = 'pending' ORDER BY id DESC LIMIT 1")).row;
  const last = (await q("SELECT plan, amount, utr, status, created_at, decided_at, period_to FROM {plan_payments} WHERE status <> 'pending' ORDER BY id DESC LIMIT 1")).row;
  const upi = String(cfg().subscription_upi || '').trim();
  out({
    ...(await subscriptionState()),
    plans: PLANS,
    pay: upi ? { upi, payee: String(cfg().subscription_payee || 'SABSN Billing').trim() } : null,
    pending: pending ? { id: Number(pending.id), plan: pending.plan, amount: Number(pending.amount), utr: pending.utr, at: pending.created_at } : null,
    last: last ? { plan: last.plan, amount: Number(last.amount), utr: last.utr, status: last.status, at: last.decided_at || last.created_at, until: last.period_to } : null,
  });
}

/** "I have paid": the plan + the UPI reference, kept as pending until the provider confirms it. */
export async function rSubscriptionPaid() {
  const o = await needOwner();
  const b = body();
  const plan = planOf(b.plan);
  if (!plan) fail('Choose a plan.');
  const utr = String(b.utr ?? '').replace(/\s+/g, '').toUpperCase();
  if (!/^[0-9A-Z]{6,30}$/.test(utr)) fail('Type the UPI reference number (UTR) from your payment app: 12 digits.');
  if ((await q('SELECT id FROM {plan_payments} WHERE utr = ?', [utr])).col) fail('This UPI reference was already sent.', 409);
  const open = Number((await q("SELECT COUNT(*) FROM {plan_payments} WHERE status = 'pending'")).col);
  if (open >= 3) fail('There are already payments waiting for confirmation. Please wait, or contact us on WhatsApp.', 429);
  await q("INSERT INTO {plan_payments} (plan, amount, utr, status, created_by) VALUES (?, ?, ?, 'pending', ?)", [plan.id, plan.price, utr, Number(o.id)]);
  await audit(Number(o.id), 'plan_paid', `${plan.label} ₹${plan.price} UTR ${utr}`);
  out({ ok: true });
}
