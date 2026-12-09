/**
 * Monthly payment with Razorpay (money goes to the admin's Razorpay account) + Telegram messages to the admin
 * (port of api/lib/pay.php). The SERVER sets the amount from the shop's plan; the phone never sends an amount.
 * Paid is confirmed three ways (whichever comes first): the app checks on return, Razorpay's redirect, Razorpay's webhook.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  q, out, fail, body, cfg, ctx, isHttps, needOwner, audit, strOf, begin, commit, rollback, date, strtotime, now,
  hashEquals, hmacSha256, logError, afterResponse, mbSubstr, mbLen, numberFormat, phpRound, assoc, h,
} from '../core.js';
import {
  plans, planOf, planFor, planGstPaise, planTotalPaise, licenseState, licensePublic, nextPeriod, currentShop, receiptNo,
  shopGet, adminLog, ymdAddDays, billDay, PLAN_GST_RATE, phpInt, phpStr, truthy,
} from './license.js';

export { h };   // pay.php defined h(); the one in core.js is the same htmlspecialchars

const PHP_INT_MAX_TEXT = '9223372036854775807';
/** v_int($v, $field, 1, PHP_INT_MAX) with the same message */
function vId(v, field) {
  if (typeof v === 'string' && /^-?\d{1,10}$/.test(v)) v = parseInt(v, 10);
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 9223372036854775807) fail(`${field}: please enter a number from 1 to ${PHP_INT_MAX_TEXT}`);
  return v;
}
/** rawurlencode */
const rawurlencode = s => encodeURIComponent(String(s)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
/** json_encode without JSON_UNESCAPED_SLASHES (only used for the dry-run log) */
const phpJson = v => JSON.stringify(v).replace(/\//g, '\\/');
const isObj = v => v !== null && typeof v === 'object';
/** $a['x']['y'] ?? undefined, never throws on odd payload types */
const dig = (o, ...ks) => { for (const k of ks) { if (!isObj(o) || !Object.hasOwn(o, k)) return undefined; o = o[k]; } return o; };
/** array_filter: drops falsy values */
const arrayFilter = o => Object.fromEntries(Object.entries(o).filter(([, v]) => truthy(v)));
function tgQueue() { try { return ctx().tgQ; } catch { return null; } }
function dryLog(line) {
  try { fs.appendFileSync(path.join(cfg().log_dir, 'telegram-dry.log'), line); } catch { /* @file_put_contents */ }
}

/* ---------------- Telegram ---------------- */
export async function tgApi(method, params) {
  params = { ...params };
  if (typeof params.text === 'string') params.text = tgCap(params.text);
  const qq = tgQueue();
  if (Array.isArray(qq) && method === 'sendMessage') { qq.push(params); return null; }   // sent after the answer (tg_defer)
  if (truthy(cfg().tg_dry)) {   // local testing: write what would be sent, send nothing
    dryLog(date('c') + ` ${method} ` + phpJson(params) + '\n');
    return { ok: true, result: { message_id: 1 } };
  }
  const token = phpStr(cfg().tg_token ?? '');
  if (token === '') return null;
  let res = null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params), signal: AbortSignal.timeout(8000) });
    res = await r.text();
  } catch { res = null; }
  let j = null;
  if (typeof res === 'string') { try { j = JSON.parse(res); } catch { j = null; } }
  if (!isObj(j) || !truthy(j.ok)) { logError(`telegram ${method} failed: ` + (typeof res === 'string' ? res.slice(0, 300) : 'no answer')); return null; }
  return j;
}
/** Sends a file (e.g. the payments Excel) to a chat. */
export async function tgSendFile(chat, name, content, caption = '') {
  if (truthy(cfg().tg_dry)) {
    dryLog(date('c') + ' sendDocument ' + phpJson({ chat_id: chat, text: caption, file: name, bytes: Buffer.byteLength(content), head: mbSubstr(String(content), 0, 40000) }) + '\n');
    return;
  }
  const token = phpStr(cfg().tg_token ?? ''); if (token === '') return;
  let r = '';
  try {
    const fd = new FormData();
    fd.append('chat_id', String(chat));
    fd.append('caption', caption);
    fd.append('document', new Blob([content], { type: 'text/csv' }), name);
    const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: 'POST', body: fd, signal: AbortSignal.timeout(20000) });
    r = await res.text();
  } catch { r = ''; }
  if (!r.includes('"ok":true')) logError('telegram sendDocument failed: ' + r.slice(0, 200));
}
/** Telegram allows 4096 letters: long texts are cut at a line end. — sync */
export function tgCap(html, max = 3900) {
  if (mbLen(html) <= max) return html;
  const cut = [...html].slice(0, max);
  const nl = cut.lastIndexOf('\n');
  return (nl > 0 ? cut.slice(0, nl).join('') : cut.join('')) + '\n… more in 📄 Excel file';
}
/** sync */
export function tgAdminChats() {
  const v = cfg().tg_admin_chats ?? [];
  const list = Array.isArray(v) ? v : isObj(v) ? Object.values(v) : [v];
  return list.map(phpInt).filter(x => x !== 0);
}
export async function tgSend(chat, html, buttons = null) {
  html = tgCap(html);
  const p = { chat_id: chat, text: html, parse_mode: 'HTML', disable_web_page_preview: true };
  if (truthy(buttons)) p.reply_markup = { inline_keyboard: buttons };
  await tgApi('sendMessage', p);
}
/** App / webhook requests: the answer goes out first, then the Telegram messages (and the daily check). Nobody waits for Telegram. */
export function tgDefer(daily = false) {
  const c = ctx();
  c.tgQ = [];
  afterResponse(async () => {
    if (daily) { try { await dailyTick(); } catch (e) { logError('daily: ' + (e?.message ?? String(e?.body ?? e))); } }
    const list = c.tgQ || []; c.tgQ = null;
    for (const p of list) await tgApi('sendMessage', p);
  });
}
export async function tgAdmins(html, buttons = null) { for (const c of tgAdminChats()) await tgSend(c, html, buttons); }

/* ---------------- Razorpay ---------------- */
/** sync */
export function rzpReady() { const c = cfg(); return truthy(c.rzp_key_id) && truthy(c.rzp_key_secret); }
/** sync */
export function rzpTestMode() { return phpStr(cfg().rzp_key_id ?? '').startsWith('rzp_test_'); }
async function rzpCall(method, p, payload) {
  const c = cfg();
  let code = 0, res = null;
  try {
    const r = await fetch('https://api.razorpay.com/v1/' + p, {
      method,
      headers: { Authorization: 'Basic ' + Buffer.from(phpStr(c.rzp_key_id) + ':' + phpStr(c.rzp_key_secret)).toString('base64'), 'Content-Type': 'application/json' },
      body: payload !== null && payload !== undefined ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    code = r.status; res = await r.text();
  } catch { code = 0; res = null; }
  let j = null;
  if (typeof res === 'string') { try { j = JSON.parse(res); } catch { j = null; } }
  return { code, res, j };
}
export async function rzp(method, p, payload = null) {
  const { code, res, j } = await rzpCall(method, p, payload);
  if (code < 200 || code >= 300 || !isObj(j)) {
    logError(`razorpay ${method} ${p} → ${code} ` + (typeof res === 'string' ? res.slice(0, 400) : ''));
    fail('Online payment is not reachable right now. Please try again in a few minutes.', 502);
  }
  return j;
}
/** sync. Node has no trusted server name: with https_only and no site_url, 'localhost' is used (and logged). The app is served at the root. */
export function siteUrl() {
  const u = phpStr(cfg().site_url ?? '');
  if (u !== '') return u.replace(/\/+$/, '') + '/';
  let host;
  if (truthy(cfg().https_only)) { logError('site_url missing in config: using the server name'); host = phpStr(process.env.SERVER_NAME ?? 'localhost'); }   // live: never trust the Host header
  else host = phpStr(ctx().reqHeaders.host ?? 'localhost');
  host = /^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host) ? host : 'localhost';
  const dir = '';
  return (isHttps() ? 'https://' : 'http://') + host + dir + '/';
}

/**
 * One tap: Pay ₹<plan price> for the next month. The server makes a Razorpay ORDER for the shop's own plan price;
 * the app opens Razorpay's window with everything filled in (shop, mobile, amount). Paid is then checked by the
 * Razorpay signature (pay/verify), by the webhook (order.paid / payment.captured) and by pay/check — whichever comes first.
 */
export async function rPayStart() {
  const o = await needOwner();
  const shop = await currentShop(true);
  if (!rzpReady()) fail('Online payment is not switched on yet. Please pay SHM Technologies directly; they will add the month.', 503);
  const bp = body().plan;
  const plan = truthy(typeof bp === 'string' ? bp : '') ? bp : shop.plan;   // the owner picks the plan when paying
  if (!Object.hasOwn(await plans(), plan)) fail('Choose a plan.');
  if (shop.sub_status === 'on' && licenseState(shop) === 'active' && plan === shop.plan) fail('AutoPay is on: it is paid by itself on ' + date('d M', strtotime(shop.valid_till)) + '. No need to pay now.', 409);
  const p = await planFor(shop, plan);
  const amount = planTotalPaise(p.price), gst = planGstPaise(p.price);   // plan price + 18% GST
  const pc = (await q("SELECT phone FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")).col;
  const phone = phpStr(truthy(pc) ? pc : shop.owner_phone);
  const [from, to] = nextPeriod(shop);
  const desc = `${p.name} plan · ` + date('d M', strtotime(from)) + ' – ' + date('d M Y', strtotime(to));
  const info = (pid, order) => ({ id: pid, order_id: order, key_id: cfg().rzp_key_id ?? null, amount: amount / 100, price: p.price, gst: gst / 100, amount_paise: amount,
    name: 'SHM Billing', description: desc, shop: shop.name, plan: p.name,
    prefill: assoc(arrayFilter({ name: mbSubstr(shop.name, 0, 60), contact: truthy(phone) ? '+91' + phone : null })), test: rzpTestMode() });
  // pressing Pay twice within 25 minutes reuses the same order: never two charges for one month
  const old = (await q("SELECT id, rzp_order_id FROM payments WHERE shop_id = ? AND status = 'created' AND method = 'razorpay' AND amount = ? AND plan = ? AND rzp_order_id IS NOT NULL AND created_at > NOW() - INTERVAL 25 MINUTE ORDER BY id DESC LIMIT 1",
    [shop.id, amount, plan])).row;
  if (old) out(info(phpInt(old.id), old.rzp_order_id));
  await q("UPDATE payments SET status = 'expired' WHERE shop_id = ? AND method = 'razorpay' AND status = 'created'", [shop.id]);   // older payment windows stop working
  const ins = await q("INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status, period_from, period_to) VALUES (?, ?, ?, ?, 'razorpay', 'created', ?, ?)",
    [shop.id, plan, amount, gst, from, to]);
  const pid = phpInt(ins.insertId);
  const order = await rzp('POST', 'orders', { amount, currency: 'INR', receipt: 'shm-' + pid,
    notes: { shop_id: phpStr(shop.id), shop: mbSubstr(shop.name, 0, 60), plan, payment: String(pid), gst: String(gst / 100) } });
  if (!truthy(order.id)) fail('Online payment is not reachable right now. Please try again.', 502);
  await q('UPDATE payments SET rzp_order_id = ? WHERE id = ?', [order.id, pid]);
  await audit(phpInt(o.id), 'pay_start', receiptNo(pid) + ` ${plan} ₹` + (amount / 100));
  out(info(pid, order.id));
}

/** Razorpay's window says "paid": check its signature (only Razorpay + our secret can make it), then add the month. */
export async function rPayVerify() {
  await needOwner();
  const shop = await currentShop();
  const b = body();
  const id = vId(b.id ?? null, 'id');
  const oid = strOf(b.razorpay_order_id ?? ''), payId = strOf(b.razorpay_payment_id ?? ''), sig = strOf(b.razorpay_signature ?? '');
  const pay = (await q('SELECT * FROM payments WHERE id = ? AND shop_id = ?', [id, shop.id])).row;
  if (!pay || !truthy(pay.rzp_order_id) || !hashEquals(phpStr(pay.rzp_order_id), oid)) fail('Payment not found.', 404);
  if (!rzpReady() || !/^pay_[A-Za-z0-9]{6,30}$/.test(payId) || !hashEquals(hmacSha256(`${oid}|${payId}`, phpStr(cfg().rzp_key_secret)), sig)) {
    logError(`pay/verify bad signature for payment ${id}`); fail('This payment could not be confirmed. If money was taken, it will show in a few minutes.', 400);
  }
  const rp = await rzpTry('GET', 'payments/' + rawurlencode(payId));   // money really taken (captured), for this order?
  if (truthy(rp) && (rp.status ?? '') === 'captured' && (rp.order_id ?? '') === oid) await markPaid(id, payId, phpInt(rp.amount), 'razorpay');
  else if (!truthy(rp)) logError(`pay/verify: Razorpay not reachable for ${payId}, waiting for the webhook`);   // the webhook adds the month
  const again = (await q('SELECT * FROM payments WHERE id = ? AND shop_id = ?', [id, shop.id])).row;
  out({ status: again?.status ?? null, license: await licensePublic(await currentShop(true), true) });
}

/** Back-up check (the app returns from UPI / the window closed): ask Razorpay about the order or link. */
export async function rPayCheck() {
  await needOwner();
  const shop = await currentShop();
  const id = vId(body().id ?? null, 'id');
  const pay = (await q('SELECT * FROM payments WHERE id = ? AND shop_id = ?', [id, shop.id])).row;
  if (!pay) fail('Payment not found.', 404);
  if (pay.status === 'created' && rzpReady()) {
    if (truthy(pay.rzp_order_id)) {
      const items = (await rzp('GET', 'orders/' + rawurlencode(pay.rzp_order_id) + '/payments')).items ?? [];
      const paid = (isObj(items) ? Object.values(items) : []).filter(x => (x?.status ?? '') === 'captured');
      if (paid.length) await markPaid(id, phpStr(paid[0].id), phpInt(paid[0].amount), 'razorpay');
    } else if (truthy(pay.rzp_link_id)) {
      const link = await rzp('GET', 'payment_links/' + rawurlencode(pay.rzp_link_id));
      if ((link.status ?? '') === 'paid') {
        const lp = link.payments ?? [];
        const paid = (isObj(lp) ? Object.values(lp) : []).filter(x => (x?.status ?? '') === 'captured');
        await markPaid(id, phpStr(paid[0]?.payment_id ?? ('link:' + pay.rzp_link_id)), phpInt(link.amount_paid ?? 0), 'razorpay');
      } else if (['expired', 'cancelled'].includes(link.status ?? '')) {
        await q("UPDATE payments SET status = 'expired' WHERE id = ? AND status = 'created'", [id]);
      }
    }
  }
  const again = (await q('SELECT * FROM payments WHERE id = ? AND shop_id = ?', [id, shop.id])).row;
  out({ status: again?.status ?? null, license: await licensePublic(await currentShop(true), true) });
}

/* ================= AutoPay (Razorpay Subscriptions): approve once, paid every month by itself ================= */
export const AUTOPAY_MONTHS = 60;   // the mandate covers 5 years of monthly charges (the owner can stop it any time)

/** Same Razorpay call, but returns null instead of stopping the request (bot + webhook use this). */
export async function rzpTry(method, p, payload = null) {
  if (!rzpReady()) return null;
  const { code, res, j } = await rzpCall(method, p, payload);
  if (code < 200 || code >= 300 || !isObj(j)) { logError(`razorpay(try) ${method} ${p} → ${code} ` + (typeof res === 'string' ? res.slice(0, 300) : '')); return null; }
  return j;
}
/** One Razorpay plan per price ("SHM Billing Pro · ₹699 monthly"), made once and remembered. */
export async function rzpPlanId(plan, price = null) {
  const p = (await plans())[plan]; if (truthy(price)) p.price = price;   // a test price gets its own Razorpay plan
  const k = 'rzp_plan_' + plan + '_' + p.price + '_g' + PLAN_GST_RATE + (rzpTestMode() ? '_t' : '');
  const id = (await q('SELECT v FROM kv WHERE k = ?', [k])).col;
  if (truthy(id)) return String(id);
  const r = await rzp('POST', 'plans', { period: 'monthly', interval: 1, item: { name: `SHM Billing ${p.name}`, amount: planTotalPaise(p.price), currency: 'INR', description: `SHM Billing ${p.name} plan · monthly` },
    notes: { app: 'shm-billing', plan } });
  if (!truthy(r.id)) fail('Online payment is not reachable right now. Please try again.', 502);
  await q('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, r.id]);
  return String(r.id);
}
export async function autopayPublic(shop) {
  const on = shop.sub_status === 'on';
  const td = date('Y-m-d');
  return { status: truthy(shop.sub_status) ? shop.sub_status : 'off', next_date: on ? (shop.valid_till >= td ? shop.valid_till : td) : null, amount: planTotalPaise((await planOf(shop)).price) / 100,
    plan_changed: on && shop.sub_plan !== '' && shop.sub_plan !== shop.plan };
}

/** Owner taps "Turn on AutoPay": a Razorpay subscription for the shop's plan; first charge = when the current paid month ends. */
export async function rAutopayStart() {
  const o = await needOwner();
  let shop = await currentShop(true);
  if (!rzpReady()) fail('Online payment is not switched on yet.', 503);
  if (shop.sub_status === 'on') fail('AutoPay is already on.', 409);
  if (truthy(shop.sub_id) && !(await autopayStop(phpInt(shop.id), phpStr(shop.sub_id)))) fail('Could not stop the old AutoPay at Razorpay. Please try again in a minute.', 502);   // never two mandates
  const k = 'apstart_' + shop.id;
  if (phpInt((await q('SELECT v FROM kv WHERE k = ?', [k])).col) > now() - 30) fail('Please wait a few seconds and try again.', 429);
  await q('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, String(now())]);
  const bp = body().plan;
  const want = truthy(typeof bp === 'string' ? bp : '') ? bp : shop.plan;   // a stray non-text value = the shop's own plan
  if (!Object.hasOwn(await plans(), want)) fail('Choose a plan.');
  if (want !== shop.plan) {   // only before the first payment can AutoPay choose the plan; later: pay once with the new plan
    if (phpInt(shop.first_paid) === 1) fail('To change your plan, pay once with the new plan. Then turn on AutoPay.', 409);
    await q('UPDATE shops SET plan = ? WHERE id = ? AND first_paid = 0', [want, shop.id]); shop = await currentShop(true);
  }
  const p = await planOf(shop);
  nextPeriod(shop);   // [$from] = next_period($shop) — not used further
  const startAt = strtotime(shop.valid_till + ' 06:00:00');   // first charge early on the LAST paid day: the next month is added before this one ends
  const payload = { plan_id: await rzpPlanId(shop.plan, p.price), total_count: AUTOPAY_MONTHS, quantity: 1, customer_notify: 1,
    notes: { shop_id: phpStr(shop.id), shop: mbSubstr(shop.name, 0, 60), plan: shop.plan } };
  if (startAt > now() + 3600) payload.start_at = startAt;   // plan already ended → the first charge happens right now
  const sub = await rzp('POST', 'subscriptions', payload);
  if (!truthy(sub.id)) fail('Online payment is not reachable right now. Please try again.', 502);
  await q("UPDATE shops SET sub_id = ?, sub_status = 'created', sub_plan = ? WHERE id = ?", [sub.id, shop.plan, shop.id]);
  await audit(phpInt(o.id), 'autopay_start', sub.id);
  const pc = (await q("SELECT phone FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")).col;
  const phone = phpStr(truthy(pc) ? pc : shop.owner_phone);
  out({ subscription_id: sub.id, key_id: cfg().rzp_key_id ?? null, name: 'SHM Billing', shop: shop.name, plan: p.name, amount: planTotalPaise(p.price) / 100, price: p.price, gst: planGstPaise(p.price) / 100,
    first_date: payload.start_at !== undefined ? shop.valid_till : date('Y-m-d'), prefill: assoc(arrayFilter({ name: mbSubstr(shop.name, 0, 60), contact: truthy(phone) ? '+91' + phone : null })) });
}

/** Razorpay's window says the mandate was approved: check the signature, switch AutoPay on (and count a first charge if it was taken now). */
export async function rAutopayVerify() {
  await needOwner();
  const shop = await currentShop(true);
  const b = body();
  const sid = strOf(b.razorpay_subscription_id ?? ''), pid = strOf(b.razorpay_payment_id ?? ''), sig = strOf(b.razorpay_signature ?? '');
  if (!truthy(shop.sub_id) || !hashEquals(phpStr(shop.sub_id), sid)) fail('AutoPay not found.', 404);
  if (!/^pay_[A-Za-z0-9]{6,30}$/.test(pid) || !hashEquals(hmacSha256(`${pid}|${sid}`, phpStr(cfg().rzp_key_secret)), sig)) {
    logError(`autopay/verify bad signature shop ${shop.id}`); fail('AutoPay could not be confirmed. Please try again.', 400);
  }
  await autopaySet(shop, 'on');
  const pay = await rzpTry('GET', 'payments/' + rawurlencode(pid));   // first month taken right now? (when the plan had already ended)
  if (truthy(pay) && (pay.status ?? '') === 'captured' && truthy(pay.invoice_id)) await autopayCharge(phpInt(shop.id), pid, phpInt(pay.amount));
  out({ license: await licensePublic(await currentShop(true), true) });
}

/** Owner turns AutoPay off (the mandate is cancelled at Razorpay; the paid month stays). */
export async function rAutopayCancel() {
  const o = await needOwner();
  const shop = await currentShop(true);
  if (!truthy(shop.sub_id)) fail('AutoPay is not on.', 409);
  if (!(await autopayStop(phpInt(shop.id), phpStr(shop.sub_id)))) fail('Could not stop AutoPay at Razorpay right now. Please try again in a minute.', 502);
  await autopaySet(shop, '', true);
  await audit(phpInt(o.id), 'autopay_cancel', phpStr(shop.sub_id));
  out({ license: await licensePublic(await currentShop(true), true) });
}

/**
 * Asks Razorpay how the shop's AutoPay really stands and credits every PAID invoice (each Razorpay payment counts once).
 * So a month is never lost when a webhook is missed. minGap = seconds since the last ask (keeps Razorpay calls rare).
 */
export async function autopaySync(shop, minGap = 1200) {
  if (!shop || !truthy(shop.sub_id) || !['on', 'failed', 'created'].includes(shop.sub_status) || !rzpReady()) return;
  const k = 'apsync_' + shop.id;
  if (phpInt((await q('SELECT v FROM kv WHERE k = ?', [k])).col) > now() - minGap) return;
  await q('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, String(now())]);
  const sub = await rzpTry('GET', 'subscriptions/' + rawurlencode(shop.sub_id));
  if (!truthy(sub)) return;
  const st = typeof sub.status === 'string' || typeof sub.status === 'number' ? String(sub.status) : '';
  if (['authenticated', 'active'].includes(st)) await autopaySet(shop, 'on');
  else if (['pending', 'halted'].includes(st)) await autopaySet(shop, 'failed', false, st === 'halted' ? 'stopped after failed tries' : 'the bank did not pay yet');
  else if (['cancelled', 'completed', 'expired'].includes(st) && shop.sub_status !== 'changed') await autopaySet(shop, '');
  const inv = await rzpTry('GET', 'invoices?subscription_id=' + rawurlencode(shop.sub_id) + '&count=12');
  const items = dig(inv, 'items');
  for (const i of isObj(items) ? Object.values(items) : []) {
    if (!isObj(i)) continue;
    const ap = i.amount_paid;
    if ((i.status ?? '') === 'paid' && typeof i.payment_id === 'string' && i.payment_id !== '' && Number.isInteger(ap) && (ap > 500 || ap === planTotalPaise((await planOf(shop)).price)))
      await autopayCharge(phpInt(shop.id), i.payment_id, ap);   // > ₹5: the mandate check is never a month
  }
}

/** Cancels a subscription at Razorpay. Remembers it, so a charge that still comes later is credited to the shop. */
export async function autopayStop(shopId, subId) {
  const r = await rzpTry('POST', 'subscriptions/' + rawurlencode(subId) + '/cancel', { cancel_at_cycle_end: 0 });
  if (!truthy(r)) { const g = await rzpTry('GET', 'subscriptions/' + rawurlencode(subId)); if (!truthy(g) || !['cancelled', 'completed', 'expired'].includes(g.status ?? '')) return false; }
  await q('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', ['oldsub_' + subId, String(shopId)]);
  return true;
}

/** Changes the AutoPay state and tells the admin (only when it really changed). */
export async function autopaySet(shop, status, byOwner = false, why = '', tell = true) {
  if (shop.sub_status === status) return;
  await q('UPDATE shops SET sub_status = ?' + (status === '' ? ', sub_id = NULL' : '') + ' WHERE id = ?', [status, shop.id]);
  await adminLog(phpInt(shop.id), 'autopay', (truthy(shop.sub_status) ? shop.sub_status : 'off') + ' → ' + (truthy(status) ? status : 'off') + (truthy(why) ? ` (${why})` : ''));
  const name = '<b>' + h(shop.name) + '</b>';
  let msg;
  switch (status) {
    case 'on': msg = `🔁 ${name} turned on <b>AutoPay</b> · ₹` + (await planOf(shop)).price + ' every month'; break;
    case 'failed': msg = `⚠️ ${name}: <b>AutoPay failed</b>` + (truthy(why) ? ` (${why})` : '') + '. The owner is asked to pay in the app.'; break;
    case 'changed': msg = `🔁 ${name}: plan changed, so the old AutoPay was stopped. The owner is asked to turn it on again (one tap).`; break;
    default: msg = `⏹ ${name} turned <b>AutoPay off</b>` + (byOwner ? ' (owner)' : '') + '.';
  }
  if (tell) await tgAdmins(msg, [[{ text: '🏪 Open shop', callback_data: 'shop:' + shop.id }]]);
}

/** One monthly AutoPay charge → one month added. The same Razorpay payment never counts twice. */
export async function autopayCharge(shopId, payId, amount) {
  if (truthy((await q('SELECT id FROM payments WHERE rzp_payment_id = ?', [payId])).col)) return false;
  const shop = await shopGet(shopId);
  const plan = truthy(shop.sub_plan) ? shop.sub_plan : shop.plan;
  const price = (await planFor(shop, plan)).price;
  const expected = planTotalPaise(price);
  const ins = await q("INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status) VALUES (?, ?, ?, ?, 'autopay', 'created')", [shopId, plan, expected, planGstPaise(price)]);
  const id = phpInt(ins.insertId);
  const ok = await markPaid(id, payId, amount, 'autopay', 'monthly AutoPay');
  if (!ok) await q("DELETE FROM payments WHERE id = ? AND status = 'created'", [id]);
  return ok;
}

/** Webhook: subscription.* events. */
export async function autopayWebhook(ev, e) {
  const sub = dig(e, 'payload', 'subscription', 'entity') ?? [];
  if (!isObj(sub) || typeof sub.id !== 'string' || sub.id === '') return;
  const shop = (await q('SELECT * FROM shops WHERE sub_id = ?', [sub.id])).row;
  if (!shop) {   // an AutoPay the shop already replaced / stopped: a late charge is still the shop's money → credit it, tell the admin
    const oc = (await q('SELECT v FROM kv WHERE k = ?', ['oldsub_' + sub.id])).col;
    const old = phpInt(truthy(oc) ? oc : 0);
    const pay = dig(e, 'payload', 'payment', 'entity') ?? [];
    if (old && ev === 'subscription.charged' && isObj(pay) && (pay.status ?? '') === 'captured' && typeof pay.id === 'string' && Number.isInteger(pay.amount)) {
      const s = await shopGet(old);
      let plan = '';
      for (const [pid, pl] of Object.entries(await plans())) if (planTotalPaise(pl.price) === pay.amount) plan = pid;
      if (plan === '' && s && pay.amount > 0) plan = phpStr(s.plan);   // price changed since: the money is still that shop's month
      if (s && plan !== '') {
        const ins = await q("INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status) VALUES (?, ?, ?, ?, 'autopay', 'created')", [old, plan, pay.amount, phpInt(phpRound(pay.amount * PLAN_GST_RATE / (100 + PLAN_GST_RATE)))]);
        await markPaid(phpInt(ins.insertId), pay.id, pay.amount, 'autopay', 'charge from a stopped AutoPay');
      }
      await tgAdmins('⚠️ A stopped AutoPay of <b>' + h(s?.name ?? ('shop ' + old)) + '</b> still charged ₹' + (pay.amount / 100) + (plan !== '' ? ' (counted as a month).' : '. Please check it in Razorpay.'));
    }
    return;
  }
  let pay = dig(e, 'payload', 'payment', 'entity') ?? [];
  if (!isObj(pay)) pay = [];
  switch (ev) {
    case 'subscription.authenticated': case 'subscription.activated': case 'subscription.resumed':
      await autopaySet(shop, 'on'); break;
    case 'subscription.charged':
      await autopaySet(shop, 'on');
      if ((pay.status ?? '') === 'captured' && typeof pay.id === 'string' && pay.id !== '' && Number.isInteger(pay.amount)) await autopayCharge(phpInt(shop.id), pay.id, pay.amount);
      break;
    case 'subscription.pending': await autopaySet(shop, 'failed', false, 'the bank did not pay, Razorpay will try again'); break;
    case 'subscription.halted': await autopaySet(shop, 'failed', false, 'stopped after failed tries'); break;
    case 'subscription.cancelled': case 'subscription.completed': case 'subscription.paused':
      if (shop.sub_status !== 'changed') await autopaySet(shop, ''); break;
  }
}

/** Admin changed the plan: the old mandate is for the old amount → stop it; the app asks the owner to approve the new amount. */
export async function autopayPlanChanged(shopId, tell = true) {
  const shop = await shopGet(shopId);
  if (!shop || !truthy(shop.sub_id) || !['on', 'failed', 'created'].includes(shop.sub_status)) return false;
  if (!(await autopayStop(shopId, phpStr(shop.sub_id)))) { await tgAdmins('⚠️ Could not stop the old AutoPay of <b>' + h(shop.name) + '</b> at Razorpay. Please cancel it in the Razorpay dashboard (subscription ' + h(phpStr(shop.sub_id)) + ').'); return false; }
  await autopaySet(shop, 'changed', false, tell ? '' : 'price changed', tell);
  await q('UPDATE shops SET sub_id = NULL WHERE id = ?', [shopId]);
  return true;
}

/** Admin's ₹1 test (from the bot): a Razorpay page for ₹1 that touches no shop. Paid → the bot says the webhook works. */
export async function rzpTestLink() {
  const link = await rzp('POST', 'payment_links', { amount: 100, currency: 'INR', accept_partial: false,
    description: 'SHM Billing · ₹1 test payment (admin)', reference_id: 'shm-test-' + date('YmdHis'),
    notify: { sms: false, email: false }, reminder_enable: false, expire_by: now() + 3600,
    callback_url: siteUrl() + 'api/rzp.php?done=1', callback_method: 'get' });
  await adminLog(null, 'rzp_test', phpStr(link.id ?? ''));
  return link;
}

/**
 * Marks a payment paid and adds the month. Safe to call many times for the same payment (only the first one counts).
 * Returns true when this call added the month.
 */
export async function markPaid(payId, ref, amountPaise, method, note = '') {
  await begin();
  const pay = (await q('SELECT * FROM payments WHERE id = ? FOR UPDATE', [payId])).row;
  if (!pay || pay.status === 'paid') { await rollback(); return false; }
  if (method !== 'razorpay' && pay.status !== 'created') { await rollback(); return false; }
  if (['razorpay', 'autopay'].includes(method) && amountPaise !== phpInt(pay.amount)) {
    await rollback(); logError(`payment ${payId} amount mismatch: got ${amountPaise}, expected ${pay.amount}`);
    await tgAdmins('⚠️ Payment ' + receiptNo(payId) + ' amount looks wrong (₹' + (amountPaise / 100) + '). Not added. Please check Razorpay.');
    return false;
  }
  const shop = (await q('SELECT * FROM shops WHERE id = ? FOR UPDATE', [pay.shop_id])).row;
  const all = await plans();
  const known = Object.hasOwn(all, String(pay.plan));
  if (method === 'razorpay' && (pay.status !== 'created' || !known)) {   // paid an old (expired) window: money is taken, but it is not a current price
    await rollback(); logError(`payment ${payId}: plan ${pay.plan} / status ${pay.status} vs shop plan ${shop.plan}`);
    await tgAdmins('⚠️ <b>' + h(shop.name) + '</b> paid an OLD payment window (₹' + (phpInt(pay.amount) / 100) + ', ' + h(pay.plan) + ' plan, Razorpay ' + h(ref) + ').' + '\nNo month was added. Please check: refund it in Razorpay, or tap ✅ Mark Paid if you accept it.',
      [[{ text: '🏪 Open shop', callback_data: 'shop:' + shop.id }]]);
    return false;
  }
  const [from, to] = nextPeriod(shop);   // worked out again now (the shop may have paid cash meanwhile)
  const first = phpInt(shop.first_paid ?? 1) === 0;
  const day = first || (from === date('Y-m-d') && from > ymdAddDays(shop.valid_till, 1)) ? phpInt(to.slice(8, 10)) : billDay(shop);
  const newPlan = known ? pay.plan : shop.plan;   // the plan the owner paid for
  await q('UPDATE shops SET valid_till = ?, bill_day = ?, first_paid = 1, plan = ? WHERE id = ?', [to, day, newPlan, shop.id]);
  if (newPlan !== shop.plan && method !== 'autopay') await q('DELETE FROM kv WHERE k = ?', ['plan_req_' + shop.id]);
  await q("UPDATE payments SET status = 'paid', paid_at = NOW(), rzp_payment_id = ?, period_from = ?, period_to = ?, note = ? WHERE id = ?",
    [['razorpay', 'autopay'].includes(method) ? ref : null, from, to, mbSubstr(note, 0, 160), payId]);
  await commit();
  if (newPlan !== shop.plan && method !== 'autopay') await autopayPlanChanged(phpInt(shop.id));   // paid once for another plan: the old plan's AutoPay stops (the app asks to turn it on again for the new plan)
  await adminLog(phpInt(shop.id), 'paid', receiptNo(payId) + ` ${method} ₹` + (phpInt(pay.amount) / 100) + ` → till ${to}`);
  const how = { razorpay: 'online', cash: 'paid to you', free: 'free month', autopay: '🔁 AutoPay' }[method] ?? method;
  await tgAdmins('💰 <b>' + h(shop.name) + '</b> paid <b>₹' + numberFormat(phpInt(pay.amount) / 100) + `</b> (${how})\n`
    + (known ? all[pay.plan].name : pay.plan) + ' plan · now valid till <b>' + date('d M Y', strtotime(to)) + '</b>' + (truthy(ref) && method !== 'cash' && method !== 'free' ? '\nRazorpay ID ' + h(ref) : ''),
  [[{ text: '🏪 Open shop', callback_data: 'shop:' + shop.id }]]);
  return true;
}

/** Admin adds a month by hand (cash/UPI paid straight to the admin, or a free month). */
export async function addMonthManual(shopId, method, note = '') {
  const shop = await shopGet(shopId);
  const price = (await planOf(shop)).price;
  const amount = method === 'free' ? 0 : planTotalPaise(price);   // paid to the admin: price + 18% GST
  const ins = await q("INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status) VALUES (?, ?, ?, ?, ?, 'created')", [shopId, shop.plan, amount, method === 'free' ? 0 : planGstPaise(price), method]);
  const pid = phpInt(ins.insertId);
  await markPaid(pid, '', amount, method, note);
  return shopGet(shopId);
}

/* ---------------- once a day: ask Razorpay about AutoPay shops whose month ends now (no message is sent) ---------------- */
export async function dailyTick() {
  const today = date('Y-m-d');
  if (phpInt(date('G')) < 9) return;
  if (phpStr((await q("SELECT v FROM kv WHERE k = 'daily'")).col) === today) return;   // already done today: a plain read, no write
  const n = await q("INSERT INTO kv (k, v) VALUES ('daily', ?) ON DUPLICATE KEY UPDATE v = IF(v = VALUES(v), v, VALUES(v))", [today]);
  if (n.affected === 0) return;   // already done today (rowCount 0 = value unchanged)
  for (const s of (await q("SELECT * FROM shops WHERE status = 'active' AND sub_status IN ('on','failed') AND valid_till <= CURDATE() + INTERVAL 1 DAY LIMIT 40")).rows) await autopaySync(s, 3600);
}
