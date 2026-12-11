/**
 * Public pages (no login): pricing, terms, privacy, refund / cancellation, shipping / delivery, contact.
 * Plain server-made HTML so they work without JavaScript and without an active plan; the login screen links to them.
 * Payment providers (Razorpay) need these pages to approve the website.
 */
import { plansNow } from './modules/subscription.js';

const BIZ = {
  product: 'SABSN Billing',
  company: 'SHM Technologies',
  email: 'info@shmtechnologies.com',
  phone: '+91 89857 56795',
  hours: 'Monday – Friday, 9:00 AM – 5:30 PM IST',
  address: 'R985+423, Vinayaka Swamy Temple Rd, Krishna Nagar, Srinivasa Nagar, Madhurawada, Visakhapatnam, Andhra Pradesh 530048, India',
  city: 'Visakhapatnam',
  updated: '16 December 2026',
};

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inr = n => '₹' + Number(n).toLocaleString('en-IN');

const NAV = [['pricing', 'Pricing'], ['terms', 'Terms'], ['privacy', 'Privacy'], ['refund', 'Refunds & Cancellation'], ['shipping', 'Delivery'], ['contact', 'Contact']];

const CSS = `
*{box-sizing:border-box}body{margin:0;font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#17251e;background:#f4f7f5}
a{color:#0b6b48}header{background:#063d2c;color:#fff}header .in,main,footer .in{max-width:880px;margin:0 auto;padding:0 20px}
header .in{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:16px;padding-bottom:16px}
.brand{color:#fff;text-decoration:none;font-weight:700;font-size:18px}.brand small{display:block;font-weight:400;font-size:12px;opacity:.7}
nav{display:flex;flex-wrap:wrap;gap:4px 14px}nav a{color:#d6eee0;text-decoration:none;font-size:14px}nav a[aria-current]{color:#fff;text-decoration:underline}
main{padding-top:32px;padding-bottom:40px}h1{font-size:30px;line-height:1.2;margin:0 0 6px}h2{font-size:19px;margin:28px 0 6px}
.muted{color:#5b6b63;font-size:14px}.card{background:#fff;border:1px solid #dfe8e3;border-radius:14px;padding:20px 22px;margin:18px 0}
.plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin:22px 0}
.plan{background:#fff;border:1px solid #dfe8e3;border-radius:14px;padding:20px}.plan b{font-size:15px}.price{font-size:28px;font-weight:700;margin:6px 0 2px}
ul{padding-left:20px}li{margin:4px 0}.btn{display:inline-block;background:#0b6b48;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:600}
footer{border-top:1px solid #dfe8e3;background:#fff}footer .in{padding-top:18px;padding-bottom:22px;font-size:13px;color:#5b6b63}footer nav a{color:#0b6b48}
`;

function layout(name, title, body) {
  const nav = NAV.map(([k, t]) => `<a href="/${k}"${k === name ? ' aria-current="page"' : ''}>${t}</a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${BIZ.product} by ${BIZ.company}</title><link rel="icon" href="/logo-64.png" type="image/png"><style>${CSS}</style></head><body>
<header><div class="in"><a class="brand" href="/pricing">${BIZ.product}<small>by ${BIZ.company}</small></a><nav>${nav}</nav></div></header>
<main>${body}</main>
<footer><div class="in"><nav>${nav}<a href="/">Log in</a></nav>
<p>© ${new Date().getFullYear()} ${BIZ.company}. ${esc(BIZ.address)}. ${BIZ.email} · ${BIZ.phone}</p></div></footer></body></html>`;
}

const updated = `<p class="muted">Last updated: ${BIZ.updated}</p>`;

const PAGES = {
  pricing: () => {
    const plans = plansNow().map(p => `<div class="plan"><b>${esc(p.label)}</b><div class="price">${inr(p.price)}</div>
<div class="muted">every ${p.months === 1 ? 'month' : p.months + ' months'}${p.months > 1 ? ` (${inr(Math.round(p.price / p.months))} a month)` : ''}</div></div>`).join('');
    return ['Pricing', `<h1>${BIZ.product}</h1>
<p>${BIZ.product} is an online billing and invoicing software for shops, made and sold by <b>${BIZ.company}</b>. It runs in the web browser on a computer, tablet or phone.</p>
<div class="card"><b>What you get</b><ul>
<li>GST and non-GST bills on your own letterhead, printed or shared as PDF and WhatsApp</li>
<li>Product and service list with prices, photos and categories</li>
<li>Customers, pay-later dues and payments received</li>
<li>Daily sales, GST and product reports, and data backup</li>
<li>Owner and staff logins</li></ul></div>
<h2>Subscription plans</h2><p>One subscription covers one shop. All prices are in Indian Rupees (INR).</p>
<div class="plans">${plans}</div>
<p>Payment is taken online through <b>Razorpay</b> (UPI, debit and credit cards, net banking, wallets). You can pay once for a period, or turn on AutoPay (UPI AutoPay, card or e-mandate): with AutoPay the same amount is charged automatically at the start of each period until you cancel; you can cancel at any time from Settings → Subscription. Access starts as soon as the payment succeeds.</p>
<p>See also: <a href="/terms">Terms</a>, <a href="/refund">Refunds &amp; Cancellation</a>, <a href="/privacy">Privacy</a>.</p>
<p><a class="btn" href="/">Log in to subscribe</a></p>`];
  },

  terms: () => ['Terms and Conditions', `<h1>Terms and Conditions</h1>${updated}
<p>These terms apply to the use of ${BIZ.product} (the "Service") at this website, provided by <b>${BIZ.company}</b>, ${esc(BIZ.address)} ("we", "us"). By creating an account, logging in or paying for a subscription you agree to these terms.</p>
<h2>1. The Service</h2><p>${BIZ.product} is online software for making bills and keeping shop records. It is sold as a subscription; the plans and prices are on the <a href="/pricing">Pricing</a> page.</p>
<h2>2. Accounts</h2><p>You are responsible for the logins you create, for keeping passwords secret and for everything done with your account. Tell us at once if you think your account has been misused.</p>
<h2>3. Payments</h2><p>Subscriptions are paid in advance through Razorpay. With AutoPay the plan renews and is charged automatically until it is cancelled. Prices may change; a new price applies only from your next renewal after we tell you. If a payment fails or the plan ends, the Service is locked until a plan is active again; your data is kept and can be backed up.</p>
<h2>4. Your data</h2><p>The bills, products and customer details you enter belong to you. You are responsible for their accuracy and for meeting your own tax and legal duties (including GST). We handle the data as set out in the <a href="/privacy">Privacy Policy</a>.</p>
<h2>5. Acceptable use</h2><p>Do not use the Service for anything unlawful, try to break into it or other accounts, or overload it on purpose.</p>
<h2>6. Availability</h2><p>We work to keep the Service running at all times but cannot promise it will never be interrupted, for example during maintenance.</p>
<h2>7. Liability</h2><p>To the extent the law allows, our total liability for any claim is limited to the amount you paid us for the Service in the three months before the claim.</p>
<h2>8. Cancellation and refunds</h2><p>See <a href="/refund">Refunds &amp; Cancellation</a>.</p>
<h2>9. Changes</h2><p>We may update these terms; the date above shows the latest version.</p>
<h2>10. Law and jurisdiction</h2><p>These terms are governed by the laws of India. Courts at ${BIZ.city}, Andhra Pradesh have jurisdiction.</p>
<h2>11. Contact</h2><p>${BIZ.company} · ${BIZ.email} · ${BIZ.phone}</p>`],

  privacy: () => ['Privacy Policy', `<h1>Privacy Policy</h1>${updated}
<p>This policy explains how <b>${BIZ.company}</b> handles information in ${BIZ.product}.</p>
<h2>What we collect</h2><ul>
<li><b>Account details:</b> name, email address, phone number and password (stored only as a secure hash).</li>
<li><b>Shop data you enter:</b> shop details, products and services, bills, customers and payments.</li>
<li><b>Subscription details:</b> plan, dates and Razorpay payment / subscription IDs.</li>
<li><b>Technical data:</b> device name, IP address and log entries needed to keep the Service secure.</li></ul>
<h2>Payments</h2><p>Payments are processed by Razorpay. Card, UPI and bank details are entered on Razorpay's secure checkout and are <b>never stored by us</b>.</p>
<h2>How we use it</h2><p>Only to provide the Service: logging in, making bills and reports, managing your subscription, support and security. We do not sell or rent your data and do not use it for advertising.</p>
<h2>Sharing</h2><p>We share data only with providers needed to run the Service (hosting and Razorpay for payments), or when the law requires it.</p>
<h2>Storage and security</h2><p>Data is stored on secured servers, sent over encrypted HTTPS connections and protected by login and access controls.</p>
<h2>Your choices</h2><p>You can view, correct and back up your data inside the app. To have your account and data deleted, write to ${BIZ.email}.</p>
<h2>Cookies</h2><p>We use one essential login cookie and no tracking or advertising cookies.</p>
<h2>Contact</h2><p>${BIZ.company} · ${BIZ.email} · ${BIZ.phone}</p>`],

  refund: () => ['Refunds & Cancellation', `<h1>Refund and Cancellation Policy</h1>${updated}
<h2>Cancelling</h2><p>You can cancel AutoPay at any time from <b>Settings → Subscription</b>, or by writing to ${BIZ.email}. After cancelling, no further amount is charged and the Service stays available until the end of the period already paid for.</p>
<h2>Refunds</h2><ul>
<li>A payment for a period that has started is not refunded for unused days.</li>
<li>If you are charged twice, or charged after cancelling AutoPay, the extra amount is refunded in full.</li>
<li>If a payment is taken but the plan is not activated, and we cannot activate it, the amount is refunded in full.</li>
<li>For a first-time subscription, you may ask for a full refund within 7 days of payment if the Service does not work for you.</li></ul>
<h2>How refunds are paid</h2><p>Write to ${BIZ.email} or call ${BIZ.phone} with the payment ID. Approved refunds are sent back to the original payment method through Razorpay within 5–7 working days.</p>`],

  shipping: () => ['Delivery Policy', `<h1>Shipping and Delivery Policy</h1>${updated}
<p>${BIZ.product} is online software. <b>Nothing is shipped physically.</b></p>
<p>The subscription is delivered online: the plan is activated on your account immediately after a successful payment, usually within a minute, and you can use the Service at this website straight away. If the plan is not active within 24 hours of a successful payment, contact us at ${BIZ.email} or ${BIZ.phone}.</p>`],

  contact: () => ['Contact', `<h1>Contact us</h1>
<div class="card"><p><b>${BIZ.company}</b><br>${esc(BIZ.address)}</p>
<p>Email: <a href="mailto:${BIZ.email}">${BIZ.email}</a><br>Phone / WhatsApp: <a href="tel:${BIZ.phone.replace(/\s/g, '')}">${BIZ.phone}</a><br>Hours: ${BIZ.hours}</p></div>
<p>For billing and subscription questions, include your shop name and, for a payment, the Razorpay payment ID.</p>`],
};

/** The public page for this path ('/pricing', '/terms/' …), or null. */
export function publicPage(p) {
  const name = /^\/([a-z]+)\/?$/.exec(p)?.[1];
  if (!name || !Object.hasOwn(PAGES, name)) return null;
  const [title, body] = PAGES[name]();
  return layout(name, title, body);
}
