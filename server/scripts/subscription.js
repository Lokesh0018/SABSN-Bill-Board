/**
 * Subscription (for the app provider). Plans are paid with Razorpay inside the app and switch on by themselves.
 *   npm run subscription                                   → plan status + the last Razorpay payments
 *   npm run subscription -- --set=yearly --until=2027-03-31 → set the plan by hand (free trial, payment made outside Razorpay)
 *   npm run subscription -- --clear                         → no plan (the app shows the plan screen)
 */
import { parseArgs } from 'node:util';
import { closePool, newContext, q, withContext } from '../src/core.js';
import { PLANS, subscriptionState } from '../src/modules/subscription.js';

const { values: opt } = parseArgs({ strict: false, options: { set: { type: 'string' }, until: { type: 'string' }, clear: { type: 'boolean' } } });

await withContext(newContext(), async () => {
  if (opt.set) {
    if (!PLANS.some(x => x.id === opt.set) || !/^\d{4}-\d{2}-\d{2}$/.test(String(opt.until || ''))) throw new Error('Use --set=monthly|quarterly|yearly --until=YYYY-MM-DD');
    await q('UPDATE settings SET plan = ?, plan_until = ? WHERE id = 1', [opt.set, opt.until]);
    await q("INSERT INTO audit_log (user_id, action, detail, ip, at) VALUES (NULL, 'plan_set', ?, 'cli', NOW())", [`${opt.set} until ${opt.until}`]);
    console.log(`✓ plan set: ${opt.set} until ${opt.until}`);
  } else if (opt.clear) {
    await q('UPDATE settings SET plan = NULL, plan_until = NULL WHERE id = 1');
    console.log('✓ plan cleared');
  }
  const s = await subscriptionState();
  console.log(`plan: ${s.plan || 'none'} · until ${s.until || '—'} · ${s.state}${s.days_left !== null ? ` (${s.days_left} days left)` : ''} · app ${s.active ? 'open' : 'LOCKED (plan screen)'}`);
  const ap = (await q('SELECT plan, subscription_id, status, paid_applied, next_at, method, created_at FROM plan_autopay ORDER BY id DESC LIMIT 1')).row;
  console.log(ap ? `autopay: ${ap.status} · ${ap.plan} · ${ap.subscription_id} · charges applied ${ap.paid_applied} · next charge ${ap.next_at || '—'}${ap.method ? ' · ' + ap.method : ''}` : 'autopay: never set up');
  const rows = (await q('SELECT id, plan, amount, order_id, payment_id, status, note, created_at, paid_at, period_to FROM plan_payments ORDER BY id DESC LIMIT 10')).rows;
  console.log(rows.length ? 'last Razorpay payments:' : 'no Razorpay payments yet');
  for (const r of rows) console.log(`  #${r.id} ${r.plan} ₹${r.amount} ${r.status}${r.status === 'paid' ? ` ${r.payment_id} → ${r.period_to} (${r.note})` : ` ${r.order_id || ''}`}  ${r.paid_at || r.created_at}`);
}).catch(e => { console.error('✗ ' + e.message); process.exitCode = 1; });
await closePool();
