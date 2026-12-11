/**
 * Subscription payments (for the app provider). The shop pays by UPI and sends the UPI reference from Settings;
 * check it in your UPI / bank app, then:
 *   npm run subscription                       → plan status + payments waiting
 *   npm run subscription -- --confirm=ID       → payment ID is right: the plan is extended
 *   npm run subscription -- --reject=ID --note="not received"
 *   npm run subscription -- --set=yearly --until=2027-12-31   → set the plan by hand (e.g. a free trial)
 */
import { parseArgs } from 'node:util';
import { begin, closePool, commit, newContext, q, rollback, withContext } from '../src/core.js';
import { PLANS, extendFrom, subscriptionState } from '../src/modules/subscription.js';

const { values: opt } = parseArgs({ strict: false, options: {
  confirm: { type: 'string' }, reject: { type: 'string' }, note: { type: 'string' }, set: { type: 'string' }, until: { type: 'string' },
} });

await withContext(newContext(), async () => {
  if (opt.confirm || opt.reject) {
    const id = Number(opt.confirm || opt.reject);
    await begin();
    try {
      const p = (await q("SELECT id, plan, amount, utr FROM plan_payments WHERE id = ? AND status = 'pending' FOR UPDATE", [id])).row;
      if (!p) throw new Error(`No payment #${id} waiting`);
      if (opt.confirm) {
        const plan = PLANS.find(x => x.id === p.plan);
        const s = (await q('SELECT plan_until FROM settings WHERE id = 1 FOR UPDATE')).row;
        const until = extendFrom(s.plan_until ? String(s.plan_until).slice(0, 10) : null, plan.months);
        await q('UPDATE settings SET plan = ?, plan_until = ? WHERE id = 1', [p.plan, until]);
        await q("UPDATE plan_payments SET status = 'confirmed', period_to = ?, decided_at = NOW(), note = ? WHERE id = ?", [until, String(opt.note || ''), id]);
        console.log(`✓ #${id} ${plan.label} ₹${p.amount} (UTR ${p.utr}) confirmed → plan runs until ${until}`);
      } else {
        await q("UPDATE plan_payments SET status = 'rejected', decided_at = NOW(), note = ? WHERE id = ?", [String(opt.note || 'Payment not found'), id]);
        console.log(`✗ #${id} (UTR ${p.utr}) rejected`);
      }
      await commit();
    } catch (e) { await rollback(); throw e; }
  } else if (opt.set) {
    if (!PLANS.some(x => x.id === opt.set) || !/^\d{4}-\d{2}-\d{2}$/.test(String(opt.until || ''))) throw new Error('Use --set=monthly|quarterly|yearly --until=YYYY-MM-DD');
    await q('UPDATE settings SET plan = ?, plan_until = ? WHERE id = 1', [opt.set, opt.until]);
    console.log(`✓ plan set: ${opt.set} until ${opt.until}`);
  }
  const s = await subscriptionState();
  console.log(`plan: ${s.plan || 'none'} · until ${s.until || '—'} · ${s.state}${s.days_left !== null ? ` (${s.days_left} days left)` : ''}`);
  const waiting = (await q("SELECT id, plan, amount, utr, created_at FROM plan_payments WHERE status = 'pending' ORDER BY id")).rows;
  console.log(waiting.length ? 'waiting for you:' : 'no payments waiting');
  for (const w of waiting) console.log(`  #${w.id}  ${w.plan}  ₹${w.amount}  UTR ${w.utr}  sent ${w.created_at}`);
}).catch(e => { console.error('✗ ' + e.message); process.exitCode = 1; });
await closePool();
