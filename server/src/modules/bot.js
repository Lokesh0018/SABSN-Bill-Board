/**
 * Telegram admin bot (@shm_billing_bot) — simple words, few buttons. Only chat IDs in config tg_admin_chats get answers.
 * Bottom keyboard (always there): ➕ New Shop · 🏪 Shops · 💰 Payments · ❓ Help. Typing any other text searches shops.
 * (Node port of server/api/lib/bot.php.)
 */
import fs from 'node:fs';
import path from 'node:path';
import { q, cfg, shopUse, date, strtotime, now, randomInt, sha256, h, numberFormat, phpRound, csvCell, mbLen } from '../core.js';
import {
  GRACE_DAYS, PRICE_MAX, QUIET_DAYS, adminLog, basePlans, daysLeft, keyShow, keyUnlock, licenseState, nameKey, nextPeriod,
  planOf, planTotalPaise, plans, shopCreate, shopGet, shopNewKey, ymdAddDays,
} from './license.js';
import {
  addMonthManual, autopayPlanChanged, rzpReady, rzpTestLink, rzpTestMode, rzpTry, tgAdminChats, tgApi, tgSend, tgSendFile,
} from './pay.js';

export const BOT_PAGE = 10;
export const BTN_NEW = '➕ New Shop', BTN_SHOPS = '🏪 Shops', BTN_PAYS = '💰 Payments', BTN_PRICES = '💲 Prices', BTN_HEALTH = '🩺 Health';

/* ---------------- small PHP-like helpers (local to the bot) ---------------- */
const has = (o, k) => o !== null && o !== undefined && typeof o === 'object' && Object.hasOwn(o, String(k));
/** PHP (int) cast */
function intval(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === undefined) return 0;
  const s = String(v);
  if (/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(s)) { const n = Math.trunc(Number(s)); return Number.isFinite(n) ? n : 0; }
  const m = s.match(/^\s*[+-]?\d+/);
  return m ? parseInt(m[0], 10) : 0;
}
/** PHP truthiness ('' / '0' / 0 / null / false / [] are false) */
function truthy(v) {
  if (v === null || v === undefined || v === false || v === 0 || v === '' || v === '0') return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}
const empty = v => !truthy(v);
/** PHP trim(): only " \t\n\r\0\x0B" */
const phpTrim = s => String(s).replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');
/** East Asian wide / fullwidth characters count 2 (like PHP's mb_strwidth). */
function charWidth(cp) {
  return (cp >= 0x1100 && cp <= 0x115F) || (cp >= 0x2E80 && cp <= 0x303E) || (cp >= 0x3041 && cp <= 0x33FF) || (cp >= 0x3400 && cp <= 0x4DBF)
    || (cp >= 0x4E00 && cp <= 0x9FFF) || (cp >= 0xA000 && cp <= 0xA4CF) || (cp >= 0xAC00 && cp <= 0xD7A3) || (cp >= 0xF900 && cp <= 0xFAFF)
    || (cp >= 0xFE30 && cp <= 0xFE4F) || (cp >= 0xFF00 && cp <= 0xFF60) || (cp >= 0xFFE0 && cp <= 0xFFE6) || (cp >= 0x1F300 && cp <= 0x1F64F)
    || (cp >= 0x1F900 && cp <= 0x1F9FF) || (cp >= 0x20000 && cp <= 0x3FFFD) ? 2 : 1;
}
const strWidth = s => [...String(s)].reduce((w, c) => w + charWidth(c.codePointAt(0)), 0);
/** mb_strimwidth($s, $start, $width, $marker) */
function mbStrimwidth(s, start, width, marker = '') {
  const chars = [...String(s ?? '')].slice(start);
  if (strWidth(chars.join('')) <= width) return chars.join('');
  const room = width - strWidth(marker);
  let w = 0, o = '';
  for (const c of chars) { const cw = charWidth(c.codePointAt(0)); if (w + cw > room) break; w += cw; o += c; }
  return o + marker;
}
const dm = v => date('d M', strtotime(String(v ?? '')));

/* ---------------- state ---------------- */
export async function botState(chat) {
  const r = (await q('SELECT state, data FROM bot_state WHERE chat_id = ?', [chat])).row;
  if (!r) return ['', {}];
  let d = null;
  try { d = JSON.parse(r.data); } catch { d = null; }
  return [r.state, truthy(d) && typeof d === 'object' && (!Array.isArray(d) || d.length) ? d : {}];
}
export async function botSet(chat, state, data = {}) {
  const j = data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length === 0 ? '[]' : JSON.stringify(data);   // PHP json_encode([]) = "[]"
  await q('INSERT INTO bot_state (chat_id, state, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE state = VALUES(state), data = VALUES(data)', [chat, state, j]);
}
/** Edits the message the button was on (keeps the chat tidy), or sends a new one. */
export async function botShow(chat, msgId, html, buttons = []) {
  const p = { chat_id: chat, text: html, parse_mode: 'HTML', disable_web_page_preview: true };
  if (buttons && buttons.length) p.reply_markup = { inline_keyboard: buttons };
  if (msgId && await tgApi('editMessageText', { ...p, message_id: msgId })) return;
  await tgApi('sendMessage', p);
}
export async function botKeyboard(chat, html) {   // the 5 buttons at the bottom of the chat (always one tap away)
  await tgApi('sendMessage', { chat_id: chat, text: html, parse_mode: 'HTML', reply_markup: { keyboard: [[{ text: BTN_NEW }, { text: BTN_SHOPS }], [{ text: BTN_PAYS }, { text: BTN_PRICES }], [{ text: BTN_HEALTH }]], resize_keyboard: true, is_persistent: true } });
}
export function btn(text, data) { return { text, callback_data: data }; }
export function dmyT(ymd) { return truthy(ymd) ? date('d M Y', strtotime(ymd)) : '—'; }
export function rsT(paise) { return '₹' + numberFormat(paise / 100); }
export async function planBtnText(id) { const p = (await plans())[id]; return `${p.name} ₹${p.price}` + (!empty(p.popular) ? ' ⭐' : ''); }

/** ✅ paid (more than 7 days left) · ⏰ ends within 7 days · 🔴 not paid (ended) · ⏸ paused */
export async function shopMark(s) {
  const st = await licenseState(s);
  if (st === 'blocked') return '⏸';
  if (st === 'new') return '🆕';   // made, waiting for the owner's first payment
  if (st !== 'active') return '🔴';
  return (await daysLeft(s)) <= 7 ? '⏰' : '✅';
}
export async function shopStatusText(s) {
  const d = await daysLeft(s), st = await licenseState(s);
  if (st === 'blocked') return '⏸ Paused by you';
  if (st === 'new') return '🆕 New · waiting for the owner to pick a plan and pay';
  if (st === 'readonly') return '🔴 Not paid · ended ' + dmyT(s.valid_till) + ' · app is read-only';
  if (st === 'grace') return '🔴 Not paid · ended ' + dmyT(s.valid_till) + ' · ' + (GRACE_DAYS + 1 + d) + ' extra day(s) left';
  if (d <= 7) return '⏰ Ends ' + (d === 0 ? 'today' : `in ${d} day` + (d === 1 ? '' : 's')) + ' · ' + dmyT(s.valid_till);
  return '✅ Paid till ' + dmyT(s.valid_till) + ` (${d} days left)`;
}
export async function shopLine(s) { return (await shopMark(s)) + ' ' + mbStrimwidth(s.name, 0, 26, '…') + ' · ' + ((await licenseState(s)) === 'new' ? 'not paid yet' : dm(s.valid_till)); }
/** what the shop pays for a month, incl. 18% GST, in paise */
export async function shopMonthPaise(s) { return await planTotalPaise((await planOf(s)).price); }

/** [shop rows] → their shop_line buttons (one per row) */
async function shopButtons(rows) {
  const b = [];
  for (const s of rows) b.push([btn(await shopLine(s), 'shop:' + s.id)]);
  return b;
}

export async function botHandle(u) {
  const msg = u?.message ?? null, cb = u?.callback_query ?? null;
  const chat = intval(msg?.chat?.id ?? cb?.message?.chat?.id ?? 0);
  const from = intval(msg?.from?.id ?? cb?.from?.id ?? 0);
  const admins = await tgAdminChats();
  if (!chat || !admins.includes(chat) || !admins.includes(from)) return;   // private bot: only the admin person, in the admin chat
  if (cb) {
    await tgApi('answerCallbackQuery', { callback_query_id: cb.id });
    await botButton(chat, intval(cb.message?.message_id), String(cb.data ?? ''));
    return;
  }
  const text = phpTrim(String(msg?.text ?? ''));
  if (text === '') return;
  if (/^\/(start|menu)\b/i.test(text)) { await botSet(chat, ''); await botKeyboard(chat, '👋 <b>SHM Billing admin</b>\nUse the buttons below. To find a shop, just type part of its name.'); await botHome(chat, null); return; }
  if (text === BTN_NEW || /^\/new\b/i.test(text)) { await botNew(chat, null); return; }
  if (text === BTN_SHOPS || /^\/shops\b/i.test(text)) { await botSet(chat, ''); await botList(chat, null, 0); return; }
  if (text === BTN_PAYS || /^\/(payments|pay|due)\b/i.test(text)) { await botSet(chat, ''); await botPayments(chat, null); return; }
  if (text === BTN_PRICES || /^\/prices?\b/i.test(text)) { await botSet(chat, ''); await botPrices(chat, null); return; }
  if (text === BTN_HEALTH || /^\/health\b/i.test(text)) { await botSet(chat, ''); await botHealth(chat, null); return; }
  if (['❓ Help', '/help'].includes(text)) { await botSet(chat, ''); await botKeyboard(chat, '👇 Use the buttons below.'); return; }   // old Help button on phones that still show it
  const [state, data] = await botState(chat);
  if (state === 'new_name') { await botNewName(chat, text); return; }
  if (state === 'price') {
    const plan = String(data.plan ?? ''); const v = text.replace(/[\s,₹]|rs\.?|\/-/giu, '');
    if (!has(await basePlans(), plan)) { await botSet(chat, ''); return; }
    if (!/^\d+$/.test(v) || intval(v) < 1 || intval(v) > PRICE_MAX) { await tgSend(chat, 'Please send only the price in rupees, from 1 to ' + PRICE_MAX + ' (e.g. 599).', [[btn('✖️ Cancel', 'prices')]]); return; }
    const pl = await plans();
    const old = pl[plan].price, nw = intval(v);
    const ap = intval((await q("SELECT COUNT(*) FROM shops WHERE plan = ? AND sub_id IS NOT NULL AND sub_status IN ('on','failed','created')", [plan])).col);
    await tgSend(chat, '💲 Change <b>' + pl[plan].name + `</b> from ₹${old} to <b>₹${nw}</b> a month?\n\nAll shops see the new price at once. Months already paid stay as they are.`
      + (ap ? `\n⚠️ ${ap} shop(s) on this plan use AutoPay: it will be stopped and their owners asked to approve ₹${nw} once.` : ''),
    [[btn(`✅ Yes, ₹${nw}`, `pok:${plan}:${nw}`), btn('✖️ No', 'prices')]]);
    return;
  }
  if (state === 'rename') {
    const name = phpTrim(text.replace(/\s+/gu, ' '));
    if (mbLen(name) < 2 || mbLen(name) > 120) { await tgSend(chat, 'The name should be 2 to 120 letters. Send it again.'); return; }
    await q('UPDATE shops SET name = ? WHERE id = ?', [name, intval(data.id)]);
    await adminLog(intval(data.id), 'rename', name); await botSet(chat, '');
    await botShop(chat, null, intval(data.id), '✏️ Name changed.'); return;
  }
  await botFind(chat, text);   // any other text = search
}

export async function botButton(chat, mid, d) {
  const p = d.split(':');
  const id = intval(p[1] ?? 0);
  switch (p[0]) {
    case 'home': await botSet(chat, ''); await botHome(chat, mid); return;
    case 'cancel': await botSet(chat, ''); await botShow(chat, mid, '✖️ Cancelled.'); return;
    case 'new': await botNew(chat, mid); return;
    case 'np': {   // old "pick a plan" button (the owner picks the plan now)
      const [s, data] = await botState(chat);
      if (s !== 'new_plan') { await botShow(chat, mid, 'This step expired. Tap ➕ New Shop again.'); return; }
      await botSet(chat, '');
      await botCreate(chat, mid, String(data.name ?? ''));
      return;
    }
    case 'list': await botList(chat, mid, id); return;
    case 'pays': await botPayments(chat, mid); return;
    case 'xls': await botExcel(chat); return;
    case 'health': await botHealth(chat, mid); return;
    case 'prices': await botSet(chat, ''); await botPrices(chat, mid); return;
    case 'pset': {
      if (!has(await basePlans(), p[1] ?? '')) return;
      await botSet(chat, 'price', { plan: p[1] });
      const pl = await plans();
      await botShow(chat, mid, '💲 Send the new monthly price for <b>' + pl[p[1]].name + '</b> (now ₹' + pl[p[1]].price + ').\nJust the number, e.g. <code>599</code>', [[btn('✖️ Cancel', 'prices')]]);
      return;
    }
    case 'pok': {
      const plan = p[1] ?? '', nw = intval(p[2] ?? 0);
      if (!has(await basePlans(), plan) || nw < 1 || nw > PRICE_MAX) return;
      await botSet(chat, '');
      const old = (await plans())[plan].price;
      if (old === nw) { await botPrices(chat, mid, 'Nothing changed: ' + (await plans())[plan].name + ` is already ₹${nw}.`); return; }
      await q('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', ['price_' + plan, String(nw)]);
      await plans(true);
      await adminLog(null, 'price', (await plans())[plan].name + ` ₹${old} → ₹${nw}`);
      const tp = cfg().test_price;
      const test = (tp && typeof tp === 'object' ? Object.keys(tp) : []).map(intval);
      let n = 0;
      const ids = (await q("SELECT id FROM shops WHERE plan = ? AND sub_id IS NOT NULL AND sub_status IN ('on','failed','created')", [plan])).cols;
      for (const sid of ids) if (!test.includes(intval(sid)) && await autopayPlanChanged(intval(sid), false)) n++;   // UPI AutoPay is for one amount: those owners approve the new one once
      await botPrices(chat, mid, '✅ <b>' + (await plans())[plan].name + `</b> is now <b>₹${nw}</b> a month (was ₹${old}). Every shop sees it at once; it is used from their next payment.`
        + (n ? `\n🔁 AutoPay stopped for ${n} shop(s) on this plan: their app asks the owner to turn it on again for ₹${nw}.` : ''));
      return;
    }
    case 'test':
      if (!await rzpReady()) { await botShow(chat, mid, 'Online payment is not switched on (Razorpay keys missing).'); return; }
      await botShow(chat, mid, '🧪 <b>₹1 test payment</b>\nI will make a Razorpay page for ₹1. Pay it with any UPI app. When it is paid you get a ✅ message here — that proves Razorpay, the webhook and the server all work. No shop is changed.', [[btn('✅ Make the ₹1 page', 'testok'), btn('✖️ No', 'health')]]);
      return;
    case 'testok': {
      const link = await rzpTestLink();
      await botShow(chat, mid, '🧪 Pay ₹1 here (valid 1 hour):\n' + h(String(link?.short_url ?? '')) + '\n\nWaiting for Razorpay…');
      return;
    }
  }
  const shop = id ? await shopGet(id) : null;
  if (!shop) { await botShow(chat, mid, 'Shop not found.'); return; }
  const name = '<b>' + h(shop.name) + '</b>';
  const back = [btn('◀️ Back', `shop:${id}`)];
  switch (p[0]) {
    case 'shop': await botShop(chat, mid, id); return;
    case 'pay': {
      const [, to] = await nextPeriod(shop);
      await botShow(chat, mid, `✅ Mark ${name} as paid?\n\n` + (await planOf(shop)).name + ' plan · <b>' + rsT(await shopMonthPaise(shop)) + '</b> incl. 18% GST (paid to you)\nNew end date: <b>' + dmyT(to) + '</b>', [[btn('✅ Yes, paid', `payok:${id}:` + String(shop.valid_till).replace(/-/g, '')), btn('✖️ No', `shop:${id}`)]]);
      return;
    }
    case 'payok': {
      if ((p[2] ?? '') !== String(shop.valid_till).replace(/-/g, '')) { await botShop(chat, mid, id, 'ℹ️ Already marked paid (this button was used before).'); return; }
      const s2 = await addMonthManual(id, 'cash', 'marked paid in Telegram'); await botShop(chat, mid, id, '✅ Marked paid. Now valid till ' + dmyT(s2.valid_till) + '.'); return;
    }
    case 'plan': {
      const rows = [];
      for (const pid of Object.keys(await plans())) rows.push([btn((pid === shop.plan ? '✔️ ' : '') + await planBtnText(pid), `setplan:${id}:${pid}`)]);
      rows.push(back);
      await botShow(chat, mid, `🔄 Change plan for ${name}\nNow: <b>` + (await planOf(shop)).name + '</b>. The new plan works at once. The new price is used from the next payment.', rows);
      return;
    }
    case 'setplan': {
      const np = p[2] ?? '';
      if (!has(await plans(), np)) return;
      await q('UPDATE shops SET plan = ? WHERE id = ?', [np, id]);
      if (np !== shop.plan) await autopayPlanChanged(id);   // AutoPay was for the old amount
      const out = '';   // every plan has unlimited phones: nobody is logged out
      await q('DELETE FROM kv WHERE k = ?', ['plan_req_' + id]);
      await adminLog(id, 'plan', shop.plan + ' → ' + np + ((p[3] ?? '') === 'req' ? ' (owner asked)' : ''));
      await botShop(chat, mid, id, '🔄 Plan is now <b>' + await planBtnText(np) + '</b> a month.' + out);
      return;
    }
    case 'planno': await q('DELETE FROM kv WHERE k = ?', ['plan_req_' + id]); await botShow(chat, mid, `OK, plan of ${name} not changed.`, [[btn('🏪 Open shop', `shop:${id}`)]]); return;
    case 'key': {
      const key = await keyUnlock(shop.key_enc ?? null);
      if (!truthy(key)) { await botShow(chat, mid, `🔑 The key of ${name} was made before keys were saved, so it can't be shown.\nMake a new one? Phones already in use keep working.`, [[btn('🔁 Make a new key', `newkeyok:${id}`)], back]); return; }
      await botShow(chat, mid, `🔑 License key of ${name}:\n\n<code>` + h(await keyShow(key)) + '</code>\n\nTap the key to copy it. Next message is ready to forward to the owner 👇', [[btn('🔁 Make a new key', `newkey:${id}`)], back]);
      await tgSend(chat, await botWelcome(shop, key));
      return;
    }
    case 'newkey': await botShow(chat, mid, `🔁 Make a new key for ${name}?\nThe old key stops working on new phones. Phones already in use keep working.`, [[btn('✅ Yes, new key', `newkeyok:${id}`), btn('✖️ No', `shop:${id}`)]]); return;
    case 'newkeyok': {
      const key = await shopNewKey(id);
      await botShow(chat, mid, `🔑 New license key of ${name}:\n\n<code>` + h(await keyShow(key)) + '</code>\n\nTap the key to copy it. Next message is ready to forward 👇', [back]);
      await tgSend(chat, await botWelcome(await shopGet(id), key));
      return;
    }
    case 'dev': {
      const devs = (await q('SELECT name, last_used FROM shop_devices WHERE shop_id = ? AND revoked = 0 ORDER BY last_used DESC', [id])).rows;
      const lines = devs.length ? devs.map(x => '📱 ' + h(x.name) + ' · used ' + dm(x.last_used)).join('\n') : 'No phones yet.';
      await botShow(chat, mid, `📱 Phones of ${name}: <b>` + devs.length + `</b> (no limit)\n\n${lines}`, [[btn('📵 Log out all phones', `devout:${id}`)], back]);
      return;
    }
    case 'devout': await botShow(chat, mid, `📵 Log out every phone of ${name}?\nEach phone must type the license key again.`, [[btn('✅ Yes, log out all', `devoutok:${id}`), btn('✖️ No', `dev:${id}`)]]); return;
    case 'devoutok': { const n = (await q('UPDATE shop_devices SET revoked = 1 WHERE shop_id = ? AND revoked = 0', [id])).affected; await adminLog(id, 'devices_reset', n + ' devices'); await botShop(chat, mid, id, '📵 ' + n + ' phone(s) logged out.'); return; }
    case 'reset': await botShow(chat, mid, `🔓 Reset the login of ${name}?\nUse this when the owner forgot the password. All phones are logged out. On the next open the owner sets the mobile number and a new password. Bills and products stay.`, [[btn('✅ Yes, reset login', `resetok:${id}`), btn('✖️ No', `shop:${id}`)]]); return;
    case 'resetok': {
      const code = String(randomInt(100000, 999999));   // one-time code: only the owner who gets it from you can set the new login
      await q('UPDATE shops SET pin_reset = 1, reset_code = ? WHERE id = ?', [sha256('reset|' + id + '|' + code), id]);
      shopUse(id); try { await q("UPDATE {users} SET login_ver = login_ver + 1 WHERE role = 'owner'"); } finally { shopUse(null); }
      await adminLog(id, 'login_reset'); await botShop(chat, mid, id, '🔓 Login reset. The owner sets a new password when the app opens.');
      await tgSend(chat, '🔓 Reset code for <b>' + h(shop.name) + `</b>:\n\n<code>${code}</code>\n\nSend this to the owner. The app asks for it before a new password can be set. It works once.`);
      return;
    }
    case 'pause': await botShow(chat, mid, `⏸ Pause ${name}?\nThe app only shows "call SHM Technologies". Nothing is deleted.`, [[btn('✅ Yes, pause', `pauseok:${id}`), btn('✖️ No', `shop:${id}`)]]); return;
    case 'pauseok': await q("UPDATE shops SET status = 'blocked' WHERE id = ?", [id]); await adminLog(id, 'block'); await botShop(chat, mid, id, '⏸ Paused.'); return;
    case 'resume': await q("UPDATE shops SET status = 'active' WHERE id = ?", [id]); await adminLog(id, 'unblock'); await botShop(chat, mid, id, '▶️ Working again.'); return;
    case 'rename': await botSet(chat, 'rename', { id }); await botShow(chat, mid, `✏️ Send the new name for ${name}.`, [[btn('✖️ Cancel', `shop:${id}`)]]); return;
  }
}

/* ---------------- screens ---------------- */
export async function botHome(chat, mid) {
  const all = (await q('SELECT * FROM shops')).rows;
  const c = { '✅': 0, '⏰': 0, '🔴': 0, '⏸': 0, '🆕': 0 };
  for (const s of all) c[await shopMark(s)]++;
  const got = intval((await q("SELECT COALESCE(SUM(amount),0) FROM payments WHERE status = 'paid' AND paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')")).col);
  const byId = new Map(all.map(s => [intval(s.id), s])); const reqs = [];   // owners who asked for another plan (the yes/no message may be far up the chat)
  for (const r of (await q("SELECT k, v FROM kv WHERE k LIKE 'plan\\_req\\_%'")).rows) { const sid = intval(String(r.k).slice(9)); if (byId.has(sid)) reqs.push([byId.get(sid), String(r.v).split('|')[0]]); }
  const pl = await plans();
  await botShow(chat, mid, '🏪 <b>' + all.length + ' shops</b>\n✅ Paid ' + c['✅'] + '   ⏰ Ends soon ' + c['⏰'] + '   🔴 Not paid ' + c['🔴'] + (c['⏸'] ? '   ⏸ Paused ' + c['⏸'] : '') + (c['🆕'] ? '   🆕 New ' + c['🆕'] : '')
    + '\n💰 Collected this month: <b>' + rsT(got) + '</b>' + (reqs.length ? '\n\n🔄 <b>Plan change asked</b> (' + reqs.length + ')' : ''),
  reqs.slice(0, 6).map(r => [btn('🔄 ' + mbStrimwidth(r[0].name, 0, 22, '…') + ' → ' + (has(pl, r[1]) ? pl[r[1]].name ?? r[1] : r[1]), 'shop:' + r[0].id)]));
}
/** 🩺 Is everything working? Server, database, Razorpay, both webhooks, the daily message, errors. */
export async function botHealth(chat, mid) {
  const c = cfg(); const ok = b => (b ? '✅' : '❌');
  const l = [];
  l.push('✅ Server · Node ' + process.versions.node + ' · ' + date('d M H:i'));
  try { const n = intval((await q('SELECT COUNT(*) FROM shops')).col); l.push(`✅ Database · ${n} shops`); } catch (e) { l.push('❌ Database: ' + h(e.message)); }
  l.push(ok(!empty(c.site_url)) + ' Site address ' + h(String(c.site_url ?? 'not set')));
  l.push(ok(!empty(c.key_secret)) + ' Key lock (key_secret)' + (empty(c.key_secret) ? ' — Show Key cannot work' : ''));
  if (await rzpReady()) {
    const r = await rzpTry('GET', 'orders?count=1');
    l.push(ok(r !== null && r !== undefined) + ' Razorpay keys · ' + (await rzpTestMode() ? 'TEST mode' : 'LIVE money') + (r === null || r === undefined ? ' — keys refused or Razorpay down' : ''));
  } else l.push('❌ Razorpay keys missing (owners cannot pay in the app)');
  l.push(ok(!empty(c.rzp_webhook_secret)) + ' Razorpay webhook secret');
  const last = (await q("SELECT MAX(paid_at) FROM payments WHERE status = 'paid' AND method IN ('razorpay','autopay')")).col;
  l.push('ℹ️ Last online payment: ' + (truthy(last) ? date('d M Y H:i', strtotime(String(last))) : 'none yet'));
  const w = await tgApi('getWebhookInfo', {});
  const wi = w?.result ?? {};
  l.push(ok(!empty(wi.url) && empty(wi.last_error_message)) + ' Telegram webhook' + (!empty(wi.pending_update_count) ? ' · ' + intval(wi.pending_update_count) + ' waiting' : '')
    + (!empty(wi.last_error_message) ? ' · last error: ' + h(String(wi.last_error_message)) : ''));
  const dv = (await q("SELECT v FROM kv WHERE k = 'daily'")).col;
  const d = dv === null ? '' : String(dv);
  l.push(ok(d >= date('Y-m-d', strtotime('-1 day'))) + ' Daily AutoPay check last ran: ' + (truthy(d) ? d : 'never'));
  const log = String(c.log_dir).replace(/[/\\]+$/, '') + '/app-' + date('Y-m') + '.log'; let errs = 0;
  try {
    const st = fs.statSync(path.normalize(log));
    if (st.isFile() && st.size < 5000000) {
      for (const x of fs.readFileSync(log, 'utf8').split('\n')) {
        // a log line starts with "[<time>]" (PHP wrote date('c'), Node writes an ISO time): count the last 24 hours
        const m = x.match(/^\[([^\]]{1,40})\]/);
        const t = m ? Date.parse(m[1]) : NaN;
        if (!Number.isNaN(t) && Math.floor(t / 1000) > now() - 86400) errs++;
      }
    }
  } catch { /* no log file yet */ }
  l.push((errs ? '⚠️' : '✅') + ` Errors in the last 24 hours: ${errs}`);
  const ap = intval((await q("SELECT COUNT(*) FROM shops WHERE sub_status = 'failed'")).col);
  if (ap) l.push(`⚠️ AutoPay failed for ${ap} shop(s): open 💰 Payments`);
  await botShow(chat, mid, '🩺 <b>Health</b>\n\n' + l.join('\n'), [[btn('🔄 Check again', 'health'), btn('🧪 ₹1 test payment', 'test')]]);
}
/** 💲 Prices: today's prices, one button per plan, last changes. */
export async function botPrices(chat, mid, top = '') {
  const hist = (await q("SELECT detail, at FROM admin_log WHERE action = 'price' ORDER BY id DESC LIMIT 5")).rows;
  const pl = await plans();
  const t = (top ? top + '\n\n' : '') + '💲 <b>Plan prices</b> (a month)\n'
    + Object.values(pl).map(p => `• ${p.name}: <b>₹${p.price}</b>`).join('\n')
    + '\n\nShops pay the price + 18% GST. Tap a plan to change its price.' + (hist.length ? '\n\n🕘 <b>Last changes</b>\n' + hist.map(x => '• ' + date('d M H:i', strtotime(String(x.at))) + ' · ' + h(String(x.detail ?? ''))).join('\n') : '');
  await botShow(chat, mid, t, [Object.keys(pl).map(id => btn(pl[id].name + ' ₹' + pl[id].price, `pset:${id}`))]);
}
export async function botNew(chat, mid) {
  await botSet(chat, 'new_name');
  await botShow(chat, mid, '➕ <b>New shop</b>\n\nWhat is the <b>shop name</b>?', [[btn('✖️ Cancel', 'cancel')]]);
}
export async function botNewName(chat, text) {
  const name = phpTrim(text.replace(/\s+/gu, ' '));
  if (mbLen(name) < 2 || mbLen(name) > 120) { await tgSend(chat, 'The shop name should be 2 to 120 letters. Send it again.', [[btn('✖️ Cancel', 'cancel')]]); return; }
  for (const s of (await q('SELECT id, name, plan, valid_till, status FROM shops')).rows) {
    const k = await nameKey(String(s.name));
    if (k !== '' && k === await nameKey(name)) {
      await tgSend(chat, '⚠️ <b>' + h(s.name) + '</b> already exists (' + (await planOf(s)).name + ', till ' + dmyT(s.valid_till) + ').\nSend another name, or open that shop.', [[btn('🏪 Open it', 'shop:' + s.id)], [btn('✖️ Cancel', 'cancel')]]);
      return;   // still waiting for a name
    }
  }
  await botSet(chat, '');
  await botCreate(chat, null, name);   // the owner picks the plan in the app
}
export async function botCreate(chat, mid, name) {
  const [id, key] = await shopCreate(name, '', 'standard', date('Y-m-d'), false);   // locked until the owner picks a plan and pays; the month starts that day
  const shop = await shopGet(id);
  await botShow(chat, mid, '✅ <b>' + h(name) + '</b> is ready\n\n🔑 License key:\n<code>' + h(await keyShow(key)) + '</code>\n\nThe owner types the key, sets the login and <b>picks the plan</b> in the app. The month starts on the day they pay.\n\nTap the key to copy it. Next message is ready to forward to the owner 👇', [[btn('🏪 Open shop', `shop:${id}`)]]);
  await tgSend(chat, await botWelcome(shop, key));
}
export async function botWelcome(shop, key) {
  const pl = Object.values(await plans()).map(p => `   • ${p.name} ₹${p.price} + 18% GST a month`).join('\n');
  return '🙏 Welcome, <b>' + h(shop.name) + '</b>!\n\n🔑 Your license key:\n<code>' + h(await keyShow(key)) + '</code>\n\n'
    + `1️⃣ Install the billing app\n2️⃣ Type this key\n3️⃣ Set your mobile number + password, address\n4️⃣ Pick your plan and pay — your month starts that day\n${pl}\n\n`
    + 'Your staff use the same key and the same login.';
}
export async function botList(chat, mid, page) {
  let all = (await q('SELECT * FROM shops')).rows;
  if (!all.length) { await botShow(chat, mid, 'No shops yet. Tap <b>➕ New Shop</b>.'); return; }
  const order = ['🔴', '⏰', '🆕', '⏸', '✅'];
  const rank = new Map();
  for (const s of all) rank.set(s, order.indexOf(await shopMark(s)));
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  all = [...all].sort((a, b) => cmp(rank.get(a), rank.get(b)) || cmp(String(a.valid_till), String(b.valid_till)));   // not paid first
  const total = all.length;
  page = Math.max(0, Math.min(page, Math.trunc((total - 1) / BOT_PAGE)));
  const b = await shopButtons(all.slice(page * BOT_PAGE, page * BOT_PAGE + BOT_PAGE));
  const nav = []; if (page > 0) nav.push(btn('◀️ Back', 'list:' + (page - 1))); if ((page + 1) * BOT_PAGE < total) nav.push(btn('More ▶️', 'list:' + (page + 1)));
  if (nav.length) b.push(nav);
  await botShow(chat, mid, `🏪 <b>Shops</b> (${total})\n✅ paid · ⏰ ends in 7 days · 🔴 not paid · 🆕 new (not paid yet) · ⏸ paused\nTap a shop. Or type part of a name to search.`, b);
}
export async function botFind(chat, text) {
  const like = '%' + text.replace(/%/g, '\\%').replace(/_/g, '\\_') + '%';
  const rows = (await q('SELECT * FROM shops WHERE name LIKE ? OR owner_phone LIKE ? ORDER BY name LIMIT 20', [like, like])).rows;
  if (rows.length === 1) { await botShop(chat, null, intval(rows[0].id)); return; }
  const b = await shopButtons(rows);
  await tgSend(chat, rows.length ? '🔎 ' + rows.length + ' shops match "' + h(text) + '":' : '🔎 No shop matches "' + h(text) + '". Tap <b>🏪 Shops</b> to see all.', b.length ? b : null);
}
export async function botShop(chat, mid, id, top = '') {
  const s = await shopGet(id);
  if (!s) { await botShow(chat, mid, 'Shop not found.'); return; }
  const p = await planOf(s);
  const dev = intval((await q('SELECT COUNT(*) FROM shop_devices WHERE revoked = 0 AND shop_id = ?', [id])).col);
  const pays = (await q("SELECT amount, method, paid_at, period_to FROM payments WHERE shop_id = ? AND status = 'paid' ORDER BY paid_at DESC, id DESC LIMIT 6", [id])).rows;
  let bills = '—', mobile = truthy(s.owner_phone) ? s.owner_phone : '';
  try {
    shopUse(id);
    const b = (await q("SELECT COUNT(*) n, MAX(bill_date) d FROM {bills} WHERE status = 'ok'")).row;
    const o = (await q("SELECT phone FROM {users} WHERE role = 'owner' AND active = 1 LIMIT 1")).row;
    bills = b.n + (truthy(b.d) ? ' · last ' + dm(b.d) : '');
    if (!o) mobile = 'owner has not set up yet';
    else if (truthy(o.phone)) mobile = o.phone;
  } finally { shopUse(null); }
  const rv = (await q('SELECT v FROM kv WHERE k = ?', ['plan_req_' + id])).col;
  const req = truthy(rv) ? String(rv) : '';
  const how = { razorpay: 'online', cash: 'paid to you', free: 'first month', autopay: 'AutoPay' };
  const auto = { on: `🔁 AutoPay ON · ₹${p.price} every month\n`, failed: '⚠️ AutoPay failed — owner must pay\n', created: '🔁 AutoPay: waiting for the owner to approve\n', changed: '🔁 AutoPay stopped (plan changed) — owner asked to turn it on again\n' };
  const pl = await plans();
  const reqPlan = req.split('|')[0];
  const text = (top ? top + '\n\n' : '') + '🏪 <b>' + h(s.name) + '</b>\n'
    + `📦 ${p.name} · ₹${p.price} + GST = ` + rsT(await shopMonthPaise(s)) + ' a month\n' + await shopStatusText(s) + '\n'
    + (has(auto, s.sub_status ?? '') ? auto[s.sub_status] : '🔁 AutoPay off\n')
    + '📱 Owner mobile: ' + h(truthy(mobile) ? mobile : '—') + `\n📲 Phones: ${dev}\n🧾 Bills: ${bills}`
    + (intval(s.pin_reset) ? '\n🔓 Login reset is waiting for the owner' : '')
    + (req ? '\n🔄 Owner asked for: <b>' + h(has(pl, reqPlan) ? pl[reqPlan].name ?? '' : '') + '</b>' : '')
    + '\n\n💰 <b>Payments</b>\n' + (pays.length ? pays.map(x => '• ' + dm(x.paid_at) + ' · ' + (intval(x.amount) ? rsT(intval(x.amount)) : '₹0') + ' · ' + (has(how, x.method) ? how[x.method] : x.method) + ' · till ' + dm(x.period_to)).join('\n') : 'None yet');
  await botShow(chat, mid, text, [
    [btn('✅ Mark Paid', `pay:${id}`), btn('🔑 Show Key', `key:${id}`)],
    [btn('📱 Phones', `dev:${id}`), btn('🔓 Reset Login', `reset:${id}`)],
    [s.status === 'blocked' ? btn('▶️ Resume', `resume:${id}`) : btn('⏸ Pause', `pause:${id}`)],
    [btn('◀️ All shops', 'list:0')]]);
}

/** Who paid and who did not — this month. */
export async function paymentsOverview() {
  const all = (await q('SELECT * FROM shops ORDER BY name')).rows;
  const paid = (await q("SELECT p.*, s.name FROM payments p JOIN shops s ON s.id = p.shop_id WHERE p.status = 'paid' AND p.amount > 0 AND p.paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01') ORDER BY p.paid_at DESC")).rows;
  const mark = new Map();
  for (const s of all) mark.set(s, await shopMark(s));
  const cut = await ymdAddDays(date('Y-m-d'), -QUIET_DAYS);
  const quiet = s => String(s.valid_till) < cut;
  const due = all.filter(s => mark.get(s) === '⏰');
  const not = all.filter(s => mark.get(s) === '🔴' && !quiet(s));
  const gone = all.filter(s => mark.get(s) === '🔴' && quiet(s));
  const nw = all.filter(s => mark.get(s) === '🆕');
  let expected = 0; for (const s of all) if (s.status === 'active' && !quiet(s) && mark.get(s) !== '🆕') expected += await shopMonthPaise(s);   // incl. GST; quiet + new shops are not money to come yet
  return [all, paid, due, not, expected, gone, nw];
}
export async function botPayments(chat, mid) {
  const [all, paid, due, not, expected, gone, nw] = await paymentsOverview();
  const cap = (l, n = 15) => l.slice(0, n).join('\n') + (l.length > n ? '\n   … and ' + (l.length - n) + ' more' : '');
  const got = paid.reduce((a, p) => a + intval(p.amount), 0);
  const how = { razorpay: 'online', cash: 'paid to you', autopay: '🔁 AutoPay' };
  const monthOf = async l => { let t = 0; for (const s of l) t += await shopMonthPaise(s); return t; };
  const dueLines = []; for (const s of due) dueLines.push('   ' + h(mbStrimwidth(s.name, 0, 24, '…')) + ' · ' + rsT(await shopMonthPaise(s)) + ' · ends ' + dm(s.valid_till));
  const notLines = []; for (const s of not) notLines.push('   ' + h(mbStrimwidth(s.name, 0, 24, '…')) + ' · ' + rsT(await shopMonthPaise(s)) + ' · ended ' + dm(s.valid_till) + ((await licenseState(s)) === 'readonly' ? ' · read-only' : ''));
  const t = '💰 <b>Payments · ' + date('F Y') + '</b>\n\n✅ <b>Paid</b> (' + paid.length + ') — ' + rsT(got) + '\n'
    + (paid.length ? paid.slice(0, 15).map(p => '   ' + h(mbStrimwidth(p.name, 0, 24, '…')) + ' · ' + rsT(intval(p.amount)) + ' · ' + dm(p.paid_at) + ' · ' + (has(how, p.method) ? how[p.method] : p.method)).join('\n') + (paid.length > 15 ? '\n   … and ' + (paid.length - 15) + ' more' : '') : '   none yet')
    + '\n\n⏰ <b>Ends in 7 days</b> (' + due.length + ') — ' + rsT(await monthOf(due)) + '\n'
    + (due.length ? cap(dueLines) : '   none')
    + '\n\n🔴 <b>Not paid</b> (' + not.length + ') — ' + rsT(await monthOf(not)) + '\n'
    + (not.length ? cap(notLines) : '   none 👍')
    + (gone.length ? '\n\n🔕 <b>Not paid for ' + QUIET_DAYS + '+ days</b> (' + gone.length + '): ' + h(gone.slice(0, 10).map(s => mbStrimwidth(s.name, 0, 20, '…')).join(', ')) + (gone.length > 10 ? ' …' : '') : '')
    + (nw.length ? '\n\n🆕 <b>New, not paid yet</b> (' + nw.length + '): ' + h(nw.slice(0, 10).map(s => mbStrimwidth(s.name, 0, 20, '…')).join(', ')) + (nw.length > 10 ? ' …' : '') : '')
    + '\n\n🔁 AutoPay on: <b>' + all.filter(s => s.sub_status === 'on').length + '</b> of ' + all.length + ' shops'
    + '\n📈 All active plans: <b>' + rsT(expected) + '</b> a month · collected this month <b>' + rsT(got) + '</b>' + (expected ? ' (' + phpRound(got * 100 / expected) + '%)' : '');
  const act = await shopButtons([...not, ...due].slice(0, 8));   // shops to follow up
  act.push([btn('📄 Excel file', 'xls')]);
  await botShow(chat, mid, t, act);
}
/** Excel (CSV) with every shop and its last payment, sent as a file in the chat. */
export async function botExcel(chat) {
  const [all] = await paymentsOverview();
  const rows = [['Shop', 'Plan', 'Price a month', 'Status', 'AutoPay', 'Valid till', 'Owner mobile', 'Last payment date', 'Last payment amount', 'Paid how', 'Paid this month']];
  const how = { razorpay: 'Online', cash: 'Paid to admin', free: 'First month', autopay: 'AutoPay' };
  const stName = { '✅': 'Paid', '⏰': 'Ends in 7 days', '🔴': 'Not paid', '⏸': 'Paused', '🆕': 'New (not paid yet)' };
  const auto = { on: 'ON', failed: 'FAILED', created: 'waiting', changed: 'stopped (plan changed)' };
  for (const s of all) {
    const lp = (await q("SELECT amount, method, paid_at FROM payments WHERE status = 'paid' AND shop_id = ? ORDER BY paid_at DESC LIMIT 1", [intval(s.id)])).row;
    const month = intval((await q("SELECT COALESCE(SUM(amount),0) FROM payments WHERE status = 'paid' AND shop_id = ? AND paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')", [intval(s.id)])).col);
    const st = stName[await shopMark(s)];
    const p = await planOf(s);
    rows.push([s.name, p.name, p.price, st, has(auto, s.sub_status ?? '') ? auto[s.sub_status] : 'off', s.valid_till, s.owner_phone, lp ? String(lp.paid_at ?? '').slice(0, 10) : '', lp ? intval(lp.amount) / 100 : '', lp ? (has(how, lp.method) ? how[lp.method] : lp.method) : '', month / 100]);
  }
  const csv = '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  await tgSendFile(chat, 'shm-billing-payments-' + date('Y-m-d') + '.csv', csv, '📄 All shops and payments · ' + date('d M Y') + ' (opens in Excel)');
}
