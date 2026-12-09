/**
 * Razorpay → SHM Billing (port of api/rzp.php).
 *   GET  ?done=1&razorpay_…   the shop owner's browser after paying (redirect from the payment page)
 *   POST (webhook)            Razorpay's server: payment_link.paid — checked with the webhook secret
 * Both only mark a payment that already exists in our table, for the amount we set.
 * Called by the router for /api/rzp.php inside a request context, without a session or CSRF check.
 */
import { q, cfg, ctx, qs, sendRaw, setHeader, apiHeaders, hashEquals, hmacSha256, h } from '../core.js';
import { tgDefer, tgAdmins, autopayWebhook, markPaid, rzpReady, siteUrl } from './pay.js';
import { phpInt, phpStr, truthy } from './license.js';

const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";
const isObj = v => v !== null && typeof v === 'object';
const dig = (o, ...ks) => { for (const k of ks) { if (!isObj(o) || !Object.hasOwn(o, k)) return undefined; o = o[k]; } return o; };

export async function rzpEntry() {
  for (const [k, v] of Object.entries(apiHeaders())) setHeader(k, v);   // security_headers()
  tgDefer();   // Razorpay gets its answer at once
  const c = cfg();
  const cx = ctx();

  if (cx.method === 'POST') {
    const json = (text, status = 200) => sendRaw(text, 'application/json', { status });
    const r0 = cx.raw;
    const raw = (Buffer.isBuffer(r0) ? r0 : Buffer.from(phpStr(r0))).subarray(0, 200000);
    const sig = phpStr(cx.reqHeaders['x-razorpay-signature'] ?? '');
    const secret = phpStr(c.rzp_webhook_secret ?? '');
    if (secret === '' || sig === '' || !hashEquals(hmacSha256(raw, secret), sig)) json('{"ok":false}', 401);
    let e = null;
    try { e = JSON.parse(raw.toString('utf8')); } catch { e = null; }
    if (!isObj(e)) json('{"ok":true}');   // signed but not an event we know
    const sv = v => (typeof v === 'string' ? v : Number.isInteger(v) ? String(v) : '');   // odd types from a payload are read as "nothing"
    const ev = sv(dig(e, 'event'));
    let pay = dig(e, 'payload', 'payment', 'entity') ?? [];
    if (!isObj(pay)) pay = [];
    let link = dig(e, 'payload', 'payment_link', 'entity') ?? [];
    if (!isObj(link)) link = [];
    const payId = sv(dig(pay, 'id')), orderId = sv(dig(pay, 'order_id')), amount = phpInt(sv(dig(pay, 'amount'))), captured = sv(dig(pay, 'status')) === 'captured';
    if (ev.startsWith('subscription.')) await autopayWebhook(ev, e);   // AutoPay
    else if (['order.paid', 'payment.captured'].includes(ev) && orderId !== '' && payId !== '' && captured) {   // one-tap payment in the app
      const id = (await q("SELECT id FROM payments WHERE rzp_order_id = ? AND method = ? AND status <> 'paid'", [orderId, 'razorpay'])).col;
      if (truthy(id)) await markPaid(phpInt(id), payId, amount, 'razorpay');
    }
    if (ev === 'payment_link.paid' && sv(dig(link, 'reference_id')).startsWith('shm-test-')) {
      if (captured) await tgAdmins('✅ <b>Test payment received</b> · ₹' + (amount / 100) + '\nRazorpay → webhook → server all work. (Refund it from the Razorpay dashboard if you like.)');
    } else if (ev === 'payment_link.paid' && sv(dig(link, 'id')) !== '' && captured) {
      const id = (await q('SELECT id FROM payments WHERE rzp_link_id = ? AND method = ?', [sv(dig(link, 'id')), 'razorpay'])).col;
      if (truthy(id)) await markPaid(phpInt(id), payId, amount, 'razorpay');
    }
    json('{"ok":true}');
  }

  /* the owner's browser, back from the payment page */
  const lid = qs('razorpay_payment_link_id') ?? '', ref = qs('razorpay_payment_link_reference_id') ?? '';
  const status = qs('razorpay_payment_link_status') ?? '', pid = qs('razorpay_payment_id') ?? '', sig = qs('razorpay_signature') ?? '';
  let ok = false;
  if (lid !== '' && rzpReady() && hashEquals(hmacSha256(`${lid}|${ref}|${status}|${pid}`, phpStr(c.rzp_key_secret)), sig) && status === 'paid') {
    const row = (await q('SELECT id, amount FROM payments WHERE rzp_link_id = ? AND method = ?', [lid, 'razorpay'])).row;
    if (row) { await markPaid(phpInt(row.id), pid, phpInt(row.amount), 'razorpay'); ok = true; }   // signature proves Razorpay paid this link, for our amount
  }
  setHeader('Content-Security-Policy', PAGE_CSP);
  const back = h(truthy(c.site_url) ? siteUrl() : '../');   // relative link back to the app (no Host header in it)
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>SHM Billing · Payment</title>\n'
    + '<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#FBF6EE;color:#2A1A12;display:grid;place-items:center;min-height:100vh}.c{background:#fff;border-radius:18px;padding:30px 26px;max-width:380px;text-align:center;box-shadow:0 6px 30px rgba(0,0,0,.08)}\n'
    + '.i{font-size:52px}h1{font-size:22px;margin:8px 0}p{color:#6B5B50}a{display:inline-block;margin-top:14px;background:#7A1F2B;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:700}</style></head><body><div class="c">'
    + (ok ? '<div class="i">✅</div><h1>Payment received</h1><p>Thank you! Your plan has one more month. Go back to the SHM Billing app — it updates by itself.</p>'
      : '<div class="i">⏳</div><h1>Payment not finished</h1><p>If money was taken, it will show in the app in a few minutes. Otherwise go back to the app and press Pay again.</p>')
    + '<a href="' + back + '">Open SHM Billing</a></div></body></html>';
  sendRaw(html, 'text/html; charset=utf-8', { headers: { 'Content-Security-Policy': PAGE_CSP } });
}
