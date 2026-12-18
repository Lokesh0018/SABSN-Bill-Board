/**
 * Subscription (for the app provider). Plans are paid via Admin UPI ID and verified in /admin.
 *   npm run subscription                                   → plan status + UPI config + recent payment requests
 *   npm run subscription -- --set=yearly --until=2027-03-31 → set the plan by hand (free trial / offline grant)
 *   npm run subscription -- --clear                         → no plan (the app shows the plan screen)
 */
import { parseArgs } from 'node:util';
import { closePool, newContext, q, withContext } from '../src/core.js';
import { PLANS, subscriptionState, upiConfig } from '../src/modules/subscription.js';

const { values: opt } = parseArgs({ strict: false, options: { set: { type: 'string' }, until: { type: 'string' }, clear: { type: 'boolean' } } });

await withContext(newContext(), async () => {
  if (opt.set) {
    if (!PLANS.some(x => x.id === opt.set) || !/^\d{4}-\d{2}-\d{2}$/.test(String(opt.until || ''))) throw new Error('Use --set=monthly|quarterly|yearly --until=YYYY-MM-DD');
    await q('UPDATE settings SET plan = ?, plan_until = ?, plan_started_at = NOW(), plan_expires_at = ? WHERE id = 1', [opt.set, opt.until, `${opt.until} 23:59:59`]);
    await q("UPDATE users SET plan = ?, plan_started_at = NOW(), plan_expires_at = ? WHERE role = 'owner'", [opt.set, `${opt.until} 23:59:59`]);
    await q("INSERT INTO audit_log (user_id, action, detail, ip, at) VALUES (NULL, 'plan_set', ?, 'cli', NOW())", [`${opt.set} until ${opt.until}`]);
    console.log(`✓ plan set: ${opt.set} until ${opt.until}`);
  } else if (opt.clear) {
    await q('UPDATE settings SET plan = NULL, plan_until = NULL, plan_started_at = NULL, plan_expires_at = NULL WHERE id = 1');
    await q("UPDATE users SET plan = NULL, plan_started_at = NULL, plan_expires_at = NULL WHERE role = 'owner'");
    console.log('✓ plan cleared');
  }
  const [s, upi] = await Promise.all([subscriptionState(), upiConfig()]);
  console.log(`plan: ${s.plan || 'none'} · started ${s.started_at || '—'} · expires ${s.expires_at || '—'} · ${s.state}${s.days_left !== null ? ` (${s.days_left} days left)` : ''} · app ${s.active ? 'open' : 'LOCKED (plan screen)'}`);
  console.log(`admin UPI: ${upi.configured ? `${upi.upi_id} (${upi.upi_name})` : 'not configured yet (set in /admin)'}`);
  const rows = (await q('SELECT id, plan, amount, utr, status, admin_note, created_at, reviewed_at, period_to FROM plan_payments ORDER BY id DESC LIMIT 10')).rows;
  console.log(rows.length ? 'recent UPI payment requests:' : 'no UPI payment requests yet');
  for (const r of rows) console.log(`  #${r.id} ${r.plan} ₹${r.amount} ${r.status} UTR:${r.utr || '—'}${r.status === 'approved' ? ` → ${r.period_to}` : r.admin_note ? ` (${r.admin_note})` : ''}  ${r.reviewed_at || r.created_at}`);
}).catch(e => { console.error('✗ ' + e.message); process.exitCode = 1; });
await closePool();
