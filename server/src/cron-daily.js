/**
 * Daily check from the server's cron (hPanel → Advanced → Cron Jobs, every day 09:05):
 *   node /home/uXXXXXXXX/domains/…/server/src/cron-daily.js
 * Asks Razorpay about AutoPay shops whose month ends now (no Telegram message is sent).
 * It also runs by itself on the first app/bot use after 9 AM, so a missing cron only makes it later. Command line only.
 * (Node port of server/api/cron-daily.php.)
 */
import { newContext, withContext, closePool, date } from './core.js';
import { dailyTick } from './modules/pay.js';

try {
  await withContext(newContext(), async () => { await dailyTick(); });
  process.stdout.write('daily check done ' + date('c') + '\n');
} finally {
  await closePool();
}
