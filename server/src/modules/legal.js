/**
 * Terms · Privacy · Refund · Contact — one public page (needed by Razorpay and the Play Store).
 * The business details come from the server config: seller_name, seller_address, seller_email, support_phone, seller_gstin.
 *   api/legal.php            all four parts
 *   api/legal.php#refund     straight to one part
 * (Node port of server/api/legal.php.)
 */
import { cfg, sendRaw, apiHeaders, h, numberFormat } from '../core.js';
import { plans, planTotalPaise } from './license.js';

/** PHP (int) cast */
const intval = v => { const n = parseInt(String(v ?? '').trim(), 10); return Number.isFinite(n) ? n : 0; };

export async function legalPage() {
  const headers = {
    ...apiHeaders(),
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    'Cache-Control': 'public, max-age=3600',
  };
  const c = cfg();
  const e = (k, d = '') => { const v = c[k] === null || c[k] === undefined || c[k] === false ? '' : c[k] === true ? '1' : String(c[k]); return h(v !== '' && v !== '0' ? v : d); };
  const name = e('seller_name', 'SHM Technologies');
  const addr = e('seller_address', 'Address will be added here');
  const mail = e('seller_email', '');
  const phone = e('support_phone', '');
  const gstin = e('seller_gstin', '');
  let plansHtml = '';
  for (const p of Object.values(await plans())) plansHtml += '<li><b>' + h(p.name) + '</b> · ₹' + intval(p.price) + ' a month + 18% GST (₹' + numberFormat((await planTotalPaise(intval(p.price))) / 100, 2) + ')</li>';
  const contact = (phone ? `<li>Phone / WhatsApp: <b>${phone}</b></li>` : '') + (mail ? `<li>Email: <b>${mail}</b></li>` : '') + `<li>Address: ${addr}</li>` + (gstin ? `<li>GSTIN: ${gstin}</li>` : '');
  const upd = '9 November 2026';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SHM Billing · Terms, Privacy, Refund, Contact</title>
<style>
body{font:15px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#f6f7fb;color:#1d2433}
main{max-width:760px;margin:0 auto;padding:22px 18px 60px}
nav{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 18px}nav a{background:#fff;border:1px solid #dfe3ec;border-radius:20px;padding:6px 14px;color:#1d4ed8;text-decoration:none;font-weight:600}
section{background:#fff;border:1px solid #e4e7ef;border-radius:14px;padding:6px 20px 14px;margin:0 0 16px}
.back{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:8px;background:#7A1F2B;padding:12px 18px}
.back a{color:#fff;text-decoration:none;font-weight:700;font-size:16px;display:flex;align-items:center;gap:8px}.back b{font-size:26px;line-height:1}
h1{font-size:22px;margin:6px 0 0}h2{font-size:18px;margin:14px 0 6px}small{color:#667085}
</style></head><body><div class="back"><a href="../">&#8249; <span>Back to the app</span></a></div><main>
<h1>SHM Billing</h1><small>by ${name} · last updated ${upd}</small>
<nav><a href="#terms">Terms</a><a href="#privacy">Privacy</a><a href="#refund">Refund</a><a href="#contact">Contact</a></nav>

<section id="terms"><h2>Terms of use</h2>
<p>SHM Billing is billing software for shops, sold by ${name} ("we"). A shop gets a license key from us and pays a monthly plan:</p>
<ul>${plansHtml}</ul>
<ul>
<li>One license key is for one shop. It works on the number of phones / computers in the plan. Do not share it with another shop.</li>
<li>Each plan runs for one month from the date shown in the app (My Plan). Pay before that date to keep using all parts of the app.</li>
<li>If a month is not paid, the app keeps working for 3 more days. After that it opens in view-only mode: you can see and download your bills, but cannot make new ones until you pay. Your data is not deleted.</li>
<li>AutoPay (optional): you approve once in your UPI app or with a card, and the plan amount is taken each month on your billing date. You can stop AutoPay any time in My Plan or in your UPI app.</li>
<li>You are responsible for the bills, prices, GST details and customer details you enter. Check GST rules with your CA.</li>
<li>We may pause a shop that misuses the service (for example, sharing keys or trying to break into other shops' data).</li>
<li>Prices may change with 30 days' notice in the app. A change never applies to a month you already paid.</li>
</ul></section>

<section id="privacy"><h2>Privacy policy</h2>
<ul>
<li><b>What we keep:</b> your shop name, address, GSTIN, owner mobile number, your products, customers and bills, and which phones use your key. Passwords are stored only as a secure hash; we cannot read them.</li>
<li><b>Why:</b> only to run the billing app for your shop, to show your plan and payments, and to contact you about your account.</li>
<li><b>Payments:</b> handled by Razorpay. We never see or keep your card, UPI PIN or bank details.</li>
<li><b>Each shop is separate:</b> your data is kept apart from every other shop and only your key + login can open it.</li>
<li><b>We never sell</b> or share your data with anyone, except when the law requires it.</li>
<li><b>Phone permissions:</b> camera (to scan barcodes), Bluetooth / USB (to print bills) and notifications (reminders). They are used only for these jobs.</li>
<li><b>Delete your data:</b> ask us at the contact below. We delete the shop's data within 30 days (bills that the law asks you to keep should be downloaded first: Settings → Backup).</li>
</ul></section>

<section id="refund"><h2>Refund and cancellation</h2>
<ul>
<li>You can stop any time: just do not pay the next month, or stop AutoPay in My Plan. There is no cancellation fee.</li>
<li>A month that was paid and used is not refunded.</li>
<li>If you were charged twice for the same month, or paid but the plan did not extend, tell us within 7 days with the receipt or UPI reference. We refund the extra amount to the same account within 5–7 working days.</li>
<li>The ₹5 AutoPay check that some banks take when you turn on AutoPay is returned by Razorpay / your bank.</li>
</ul></section>

<section id="contact"><h2>Contact us</h2>
<ul><li><b>${name}</b></li>${contact}</ul>
<p><small>We reply on working days, 10 AM to 6 PM.</small></p></section>
<p style="text-align:center"><a href="../" style="color:#7A1F2B;font-weight:700">&#8249; Back to the app</a></p>
</main></body></html>
`;
  sendRaw(html, 'text/html; charset=utf-8', { headers });
}
