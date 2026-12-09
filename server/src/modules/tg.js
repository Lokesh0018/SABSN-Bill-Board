/**
 * Telegram → SHM Billing admin bot (webhook). Telegram sends the secret set with setWebhook in a header; anything else is refused.
 * (Node port of server/api/tg.php — the router calls tgEntry() for /api/tg.php, with no session and no CSRF check.)
 */
import { ctx, cfg, sendRaw, apiHeaders, hashEquals, afterResponse, logError, Reply } from '../core.js';
import { dailyTick } from './pay.js';
import { botHandle } from './bot.js';

export async function tgEntry() {
  const c = ctx();
  const headers = apiHeaders();
  const secret = String(cfg().tg_secret ?? '');
  if (String(c.method || '').toUpperCase() !== 'POST' || secret === '' || !hashEquals(secret, String(c.reqHeaders['x-telegram-bot-api-secret-token'] ?? ''))) {
    sendRaw('{"ok":false}', 'application/json', { status: 403, headers });
  }
  let u = null;
  try { u = JSON.parse(Buffer.from(c.raw || Buffer.alloc(0)).subarray(0, 200000).toString('utf8')); } catch { u = null; }
  // answer Telegram at once, then do the work
  if (u !== null && typeof u === 'object') {
    afterResponse(async () => {
      try { await botHandle(u); await dailyTick(); }
      catch (e) { if (e instanceof Reply) return; logError(`${e?.name || 'Error'}: ${e?.message || e} @ tg webhook`); }
    });
  }
  sendRaw('{"ok":true}', 'application/json', { headers });
}
