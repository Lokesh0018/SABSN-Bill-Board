/**
 * SABSN Billing — full feature test of the API: every route, the normal path + the important error paths.
 * It CHANGES DATA (bills, products, settings, logins are changed and put back), so it only runs against a TEST database:
 *   SHM_DB_NAME=sabsn_billing_test node server/sql/migrate.js
 *   SHM_DB_NAME=sabsn_billing_test node server/scripts/seed-demo.js
 *   SHM_DB_NAME=sabsn_billing_test SHM_PORT=8099 node server/src/index.js          (in another terminal)
 *   SHM_FEATURE_TESTS=1 SHM_URL=http://127.0.0.1:8099/ node --test tests/features.test.mjs
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const RUN = process.env.SHM_FEATURE_TESTS === '1';
const BASE = process.env.SHM_URL || 'http://127.0.0.1:8099/';
const EMAIL = process.env.SHM_TEST_EMAIL || 'sabsnnursery@gmail.com';
const PASSWORD = process.env.SHM_TEST_PASSWORD || 'sabsn@123';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeAQMAAABkE86eAAAAA1BMVEUufTLH7wALAAAAC0lEQVR4AWMYggAAALQAAadj7LQAAAAASUVORK5CYII=', 'base64');   // 40×30 green PNG
const ref = () => crypto.randomBytes(16).toString('hex');
const t = RUN ? test : test.skip;

function client() {
  const jar = new Map();
  let csrf = '';
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  async function call(method, route, { body, query, form, raw } = {}) {
    const url = new URL(`api/${route}`, BASE);
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
    const headers = { cookie: cookie() };
    let payload;
    if (method !== 'GET') headers['x-csrf-token'] = csrf;
    if (form) payload = form;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = typeof body === 'string' ? body : JSON.stringify(body); }
    const res = await fetch(url, { method, headers, body: payload, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(';'); const i = kv.indexOf('=');
      const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
      const exp = attrs.find(a => /^\s*expires=/i.test(a));
      if (v === '' || (exp && new Date(exp.split('=')[1]) < new Date())) jar.delete(k); else jar.set(k, v);
    }
    const type = res.headers.get('content-type') || '';
    const buf = Buffer.from(await res.arrayBuffer());
    let data = null;
    if (type.includes('json')) { try { data = JSON.parse(buf.toString('utf8')); } catch { data = null; } }
    if (data?.csrf) csrf = data.csrf;
    return { status: res.status, data, type, buf, headers: res.headers, raw };
  }
  return { get: (r, query) => call('GET', r, { query }), post: (r, body) => call('POST', r, { body }), form: (r, form) => call('POST', r, { form }), call, setCsrf: v => { csrf = v; } };
}
const ok = (r, what) => assert.equal(r.status, 200, `${what}: ${r.status} ${JSON.stringify(r.data ?? r.buf.toString('utf8', 0, 200))}`);
const err = (r, code, what, re) => {
  assert.equal(r.status, code, `${what}: expected ${code}, got ${r.status} ${JSON.stringify(r.data)}`);
  assert.ok(r.data && typeof r.data.error === 'string' && r.data.error.length > 3, `${what}: error message`);
  if (re) assert.match(r.data.error, re, what);
};

let c;
before(async () => {
  if (!RUN) return;
  c = client();
  await c.get('auth/me');
  ok(await c.post('auth/login', { email: EMAIL, password: PASSWORD, install: 'wfeat' + crypto.randomBytes(5).toString('hex') }), 'login');
});
after(async () => { if (RUN && c) await c.post('auth/logout', {}); });

t('auth: me, account, pass-check, wrong passwords', async () => {
  const me = await c.get('auth/me');
  ok(me, 'me'); assert.equal(me.data.user.role, 'owner'); assert.equal(me.data.setup, false); assert.ok(!('license' in me.data));
  const acc = await c.get('auth/account'); ok(acc, 'account'); assert.equal(acc.data.email, EMAIL);
  ok(await c.post('auth/pass-check', { password: PASSWORD }), 'pass-check right');
  err(await c.post('auth/pass-check', { password: 'wrongpass1' }), 403, 'pass-check wrong', /Wrong password/);
  err(await c.post('auth/pass-check', { password: '' }), 400, 'pass-check empty');
  err(await c.post('users/add', {}), 403, 'users/add is off');
  ok(await c.get('users'), 'users');
});

t('auth: change email + password and back', async () => {
  const other = 'sabsn.test.' + Date.now() + '@example.com';
  err(await c.post('auth/email', { email: 'not-an-email', password: PASSWORD }), 400, 'bad email');
  err(await c.post('auth/setup', { shop_name: 'X', email: 'x@example.com', phone: '9876543210', password: 'abcdef', address: 'Somewhere 1' }), 409, 'setup only before the first login exists');
  ok(await c.post('auth/email', { email: other, password: PASSWORD }), 'email change');
  assert.equal((await c.get('auth/account')).data.email, other);
  ok(await c.post('auth/email', { email: EMAIL, password: PASSWORD }), 'email back');
  err(await c.post('auth/password', { old: PASSWORD, new: '123' }), 400, 'short new password');
  ok(await c.post('auth/password', { old: PASSWORD, new: 'Tmp-pass-77' }), 'password change');
  assert.equal((await c.get('auth/me')).data.user?.role, 'owner', 'this device stays logged in after a password change');
  ok(await c.post('auth/password', { old: 'Tmp-pass-77', new: PASSWORD }), 'password back');
  err(await c.post('auth/phone', { phone: '12345', password: PASSWORD }), 400, 'bad phone');
});

t('dashboard + badges, removed plan/payment routes', async () => {
  const d = await c.get('dashboard'); ok(d, 'dashboard');
  for (const k of ['today', 'yesterday', 'month', 'last_month', 'trend', 'recent', 'dues']) assert.ok(k in d.data, k);
  assert.equal(d.data.trend.length, 14);
  assert.ok(Array.isArray(d.data.dues.top));
  const b = await c.get('badges'); ok(b, 'badges');
  for (const k of ['dues', 'gst', 'phones']) assert.equal(typeof b.data[k], 'number', `badges.${k}`);
  assert.ok(!('plan' in b.data), 'no plan badge');
  for (const [m, r] of [['GET', 'plans'], ['GET', 'plan'], ['POST', 'pay/start'], ['POST', 'autopay/start'], ['POST', 'license/activate']])
    assert.equal((await c.call(m, r, m === 'POST' ? { body: {} } : {})).status, 404, `${r} removed`);
  for (const p of ['api/rzp.php', 'api/tg.php', 'api/legal.php']) assert.equal((await fetch(new URL(p, BASE), { method: 'POST' })).status, 404, `${p} removed`);
});

let pid, svc;
t('products: add (no price), edit, hide/show, sales, photos, template, import, delete', async () => {
  const list = await c.get('products'); ok(list, 'products');
  assert.ok(Array.isArray(list.data.products));
  svc = list.data.products.find(p => p.category === 'Services');
  err(await c.post('products/save', { name: '' }), 400, 'product without name');
  const made = await c.post('products/save', { name: 'Test Croton', category: 'Indoor plants', details: 'Feature test' });
  ok(made, 'product add'); pid = made.data.product?.id ?? made.data.id;
  assert.ok(pid, 'new product id: ' + JSON.stringify(made.data));
  ok(await c.post('products/save', { id: pid, name: 'Test Croton (big)', category: 'Indoor plants', details: 'Feature test', price: '' }), 'product edit');
  ok(await c.post('products/save', { id: pid, name: 'Test Croton (big)', category: 'Indoor plants' }), 'edit like the app form (no details/price)');
  assert.equal((await c.get('products')).data.products.find(p => p.id === pid).details, 'Feature test', 'editing name/category keeps the details');
  ok(await c.post('products/hide', { id: pid, show: false }), 'hide');
  assert.ok(!(await c.get('products')).data.products.some(p => p.id === pid && p.active !== false), 'hidden product leaves the list');
  ok(await c.post('products/hide', { id: pid, show: true }), 'show');
  ok(await c.get('products/sales', { id: pid }), 'sales');
  err(await c.get('products/sales', { id: 0 }), 400, 'sales without id');

  const fd = new FormData(); fd.set('id', String(pid)); fd.set('file', new Blob([PNG], { type: 'image/png' }), 'croton.png');
  const ph = await c.form('products/photo', fd); ok(ph, 'photo upload');
  assert.match(ph.data.photo, /^uploads\/products\/s\d+\/[a-f0-9]{24}\.jpg$/);
  const img = await fetch(new URL(ph.data.photo, BASE)); assert.equal(img.status, 200, 'photo is served'); assert.equal(img.headers.get('content-type'), 'image/jpeg');
  const bad = new FormData(); bad.set('id', String(pid)); bad.set('file', new Blob([Buffer.from('<?php echo 1; ?>')], { type: 'image/png' }), 'x.png');
  err(await c.form('products/photo', bad), 400, 'non-image refused');

  const tpl = await c.get('products/template'); ok(tpl, 'template'); assert.match(tpl.type, /csv/);
  const csv = '﻿Name,Category,Photo name\r\nTest Tulsi plant,Indoor plants,tulsi.jpg\r\n"Test Rose, red",Flowering plants,\r\n';
  const im = new FormData(); im.set('file', new Blob([csv], { type: 'text/csv' }), 'products.csv');
  const imp = await c.form('products/import', im); ok(imp, 'CSV import');
  const after1 = (await c.get('products')).data.products;
  const tulsi = after1.find(p => p.name === 'Test Tulsi plant'); assert.ok(tulsi, 'imported product'); assert.ok(after1.find(p => p.name === 'Test Rose, red'), 'quoted CSV name');
  const bulk = new FormData(); bulk.append('files[]', new Blob([PNG], { type: 'image/png' }), 'tulsi.jpg'); bulk.append('files[]', new Blob([PNG], { type: 'image/png' }), 'nomatch.jpg');
  const bp = await c.form('products/photos', bulk); ok(bp, 'bulk photos'); assert.equal(bp.data.matched, 1, 'bulk photo matched by photo name');
  for (const p of after1.filter(x => /^Test (Tulsi|Rose)/.test(x.name))) ok(await c.post('products/delete', { id: p.id }), 'delete imported');
});

let billId, laterId, custId;
t('bills: create, same ref twice, validation, list/search/get/export, cancel', async () => {
  const s = (await c.get('auth/me')).data.settings;
  const line = svc ? { id: svc.id, qty: 1, rate: 2500 } : { id: pid, qty: 2, rate: 150 };
  err(await c.post('bills', { ref: ref(), name: 'X', sl_no: 'F1', phone: '9876543210', paid_by: 'Cash', items: [{ id: pid, qty: 1, rate: '' }] }), 400, 'missing price');
  err(await c.post('bills', { ref: 'bad', name: 'X', sl_no: 'F1', phone: '9876543210', paid_by: 'Cash', items: [line] }), 400, 'bad ref');
  err(await c.post('bills', { ref: ref(), name: 'X', sl_no: 'F1', phone: '123', paid_by: 'Cash', items: [line] }), 400, 'bad phone');
  err(await c.post('bills', { ref: ref(), name: 'X', sl_no: 'F1', phone: '9876543210', paid_by: 'Bitcoin', items: [line] }), 400, 'bad pay mode');
  err(await c.post('bills', { ref: ref(), name: 'X', sl_no: 'F1', phone: '9876543210', paid_by: 'Cash', items: [] }), 400, 'no items');
  const r1 = ref();
  const body = { ref: r1, name: 'Feature Test Farms', sl_no: 'FT-' + Date.now().toString().slice(-6), phone: '9876501234', gstin: '', paid_by: 'Cash', items: [line, { id: pid, qty: 3, rate: '120.50' }] };
  const b1 = await c.post('bills', body); ok(b1, 'bill');
  billId = b1.data.bill.id;
  assert.equal(b1.data.bill.total, Math.round((line.qty * line.rate + 3 * 120.5) * 100) / 100, 'total = sum of lines');
  assert.equal(b1.data.bill.items.length, 2);
  assert.equal(Number(b1.data.bill.bill_no), Number(s.next_bill_no), 'bill number = settings.next_bill_no');
  const again = await c.post('bills', body); ok(again, 'same ref again');
  assert.equal(again.data.bill.id, billId, 'a double tap with the same ref does not make a second bill');
  const later = await c.post('bills', { ...body, ref: ref(), sl_no: 'FT-L' + Date.now().toString().slice(-5), paid_by: 'Later', items: [{ id: pid, qty: 1, rate: 999 }] });
  ok(later, 'pay-later bill'); laterId = later.data.bill.id;
  custId = later.data.bill.customer?.id ?? later.data.bill.customer_id;

  for (const f of ['today', 'month', 'last', 'all']) ok(await c.get('bills', { f }), `bills f=${f}`);
  ok(await c.get('bills', { f: 'range', from: '2026-11-01', to: '2026-12-31' }), 'bills range');
  err(await c.get('bills', { f: 'range', from: '2026-12-31', to: '2026-11-01' }), 400, 'range backwards');
  err(await c.get('bills', { f: 'nope' }), 400, 'unknown filter');
  const srch = await c.get('bills', { f: 'all', q: "Feature Test' OR 1=1 --" }); ok(srch, 'search with quotes');
  const s2 = await c.get('bills', { f: 'all', q: 'Feature Test Farms' }); ok(s2, 'search'); assert.ok(s2.data.bills.some(b => b.id === billId), 'search finds the bill');
  const g = await c.get('bills/get', { id: billId }); ok(g, 'get'); assert.equal(g.data.bill.customer.name, 'Feature Test Farms');
  err(await c.get('bills/get', { id: 99999999 }), 404, 'missing bill');
  const ex = await c.get('bills/export', { f: 'month' }); ok(ex, 'export'); assert.match(ex.type, /csv/); assert.ok(ex.buf.length > 20);
  ok(await c.get('customers/lookup', { phone: '9876501234' }), 'customer lookup');
  ok(await c.get('customers/search', { q: 'Feature' }), 'customer search');
  err(await c.post('bills/cancel', { id: billId, password: PASSWORD, reason: 'x' }), 400, 'cancel needs a reason');
  err(await c.post('bills/cancel', { id: billId, password: 'wrongpass1', reason: 'feature test' }), 403, 'cancel wrong password');
  ok(await c.post('bills/cancel', { id: billId, password: PASSWORD, reason: 'feature test' }), 'cancel');
  assert.equal((await c.get('bills/get', { id: billId })).data.bill.status, 'cancelled');
  const twice = await c.post('bills/cancel', { id: billId, password: PASSWORD, reason: 'again' });
  assert.ok(twice.status >= 400 && twice.status < 500, 'cancelling twice is refused: ' + twice.status);
});

t('custom bill with advance', async () => {
  err(await c.post('bills/custom', { ref: ref(), name: 'Feature Custom', sl_no: 'C1', phone: '9876502222', date: '2999-01-01', items: [{ name: 'Lawn work', qty: 1, rate: 5000 }] }), 400, 'future date');
  const cb = await c.post('bills/custom', { ref: ref(), name: 'Feature Custom', sl_no: 'FC-' + Date.now().toString().slice(-6), phone: '9876502222', date: new Date().toISOString().slice(0, 10),
    advance: 1500, advance_by: 'UPI', items: [{ name: 'Vertical garden (5 x 4 ft)', qty: 1, rate: 12000 }, { name: 'Ferns', qty: 20, rate: '45.50' }] });
  ok(cb, 'custom bill');
  assert.equal(cb.data.bill.kind, 'custom');
  assert.equal(cb.data.bill.total, 12910);
  assert.equal(cb.data.bill.balance, 11410, 'balance = total - advance');
});

t('pay later: list, customer, part payment, over-payment', async () => {
  const dl = await c.get('dues'); ok(dl, 'dues'); assert.ok(dl.data.customers.length > 0);
  const cust = custId ?? dl.data.customers.find(x => x.name === 'Feature Test Farms')?.id;
  assert.ok(cust, 'customer id for the pay-later bill');
  const dc = await c.get('dues/customer', { id: cust }); ok(dc, 'dues/customer');
  assert.ok(dc.data.bills.length && dc.data.bills.every(b => typeof b.sl_no === 'string'), 'pay-later bills carry the shop Sl. No.');
  assert.ok(dc.data.bills.some(b => /^FT-L/.test(b.sl_no)), 'the pay-later bill shows its bill-book number');
  err(await c.post('dues/pay', { customer_id: cust, amount: 100, method: 'Card' }), 400, 'bad method');
  ok(await c.post('dues/pay', { customer_id: cust, amount: 400, method: 'Cash', note: 'part' }), 'part payment');
  const over = await c.post('dues/pay', { customer_id: cust, amount: 99999, method: 'UPI' });
  assert.ok(over.status >= 400 && over.status < 500, 'paying more than owed is refused: ' + over.status + ' ' + JSON.stringify(over.data));
  ok(await c.post('dues/pay', { customer_id: cust, amount: 599, method: 'UPI' }), 'rest paid');
  const after2 = await c.get('dues');
  assert.ok(!after2.data.customers.some(x => x.id === cust), 'fully paid customer leaves the dues list');
});

t('reports: every filter', async () => {
  for (const f of ['today', 'month', 'last', 'all']) {
    const r = await c.get('reports', { f }); ok(r, `reports ${f}`);
    assert.equal(typeof r.data.summary.total, 'number');
    assert.ok(Array.isArray(r.data.trend));
  }
  ok(await c.get('reports', { f: 'range', from: '2026-11-15', to: '2026-12-05' }), 'reports range');
});

t('settings: save round trip, bill number guard, GST on bills', async () => {
  const s = (await c.get('auth/me')).data.settings;
  const save = { shop_name: s.shop_name, tagline: s.tagline, bill_header: s.bill_header, address: s.address, phone1: s.phone1, phone2: s.phone2, gstin: s.gstin, jurisdiction: s.jurisdiction, terms: s.terms, print_mode: s.print_mode, next_bill_no: s.next_bill_no, gst_scheme: s.gst_scheme };
  err(await c.post('settings', { ...save, next_bill_no: 1 }), 400, 'next bill number below last bill', /more than/);
  err(await c.post('settings', { ...save, gstin: 'BADGSTIN' }), 400, 'bad GSTIN');
  const r = await c.post('settings', { ...save, tagline: 'Feature test tagline' }); ok(r, 'settings save');
  assert.equal(r.data.settings.tagline, 'Feature test tagline');
  ok(await c.post('settings', save), 'settings back');
  err(await c.post('settings/gst', { on: true, rate: 18, mode: 'add' }), 409, 'GST on bills needs regular GST');
});

t('GST: overview, returns, exports, filing, purchases with photo', async () => {
  for (const r of ['gst/overview', 'gst/gstr4', 'gst/hsn', 'gst/split', 'gst/report']) ok(await c.get(r), r);
  for (const qn of [1, 2, 3, 4]) ok(await c.get('gst/cmp08', { q: qn }), `cmp08 q${qn}`);
  err(await c.get('gst/overview', { fy: '2026-29' }), 400, 'bad FY');
  const x = await c.get('gst/export', { format: 'xlsx' }); ok(x, 'xlsx'); assert.equal(x.buf.toString('ascii', 0, 2), 'PK', 'xlsx is a zip');
  const j = await c.get('gst/export', { format: 'json' }); ok(j, 'json export');
  err(await c.get('gst/export', { format: 'pdf' }), 400, 'bad export format');
  ok(await c.post('gst/settings', { comp_rate: 1 }), 'comp rate');
  const today = new Date().toISOString().slice(0, 10);
  const fy = (await c.get('gst/overview')).data;
  const fyName = fy.fy || fy.year || '2026-27';
  err(await c.post('gst/filed', { form: 'CMP-08', period: 'nope', filed_on: today }), 400, 'bad period');
  ok(await c.post('gst/filed', { form: 'CMP-08', period: `${fyName}-Q1`, filed_on: today, arn: 'AA370926123456X', amount_paid: 120 }), 'mark filed');
  ok(await c.post('gst/unfile', { form: 'CMP-08', period: `${fyName}-Q1` }), 'unfile');

  err(await c.post('purchases/save', { date: today, supplier: '', taxable: 100 }), 400, 'purchase without supplier');
  const ps = await c.post('purchases/save', { date: today, supplier: 'Feature Seeds Co', gstin: '', inv_no: 'INV-' + Date.now().toString().slice(-7), taxable: 1000, cgst: 25, sgst: 25, igst: 0, rcm: false, note: 'feature test' });
  ok(ps, 'purchase save');
  const list = await c.get('purchases'); ok(list, 'purchases');
  const p = (list.data.purchases || list.data.rows || []).find(r => r.supplier === 'Feature Seeds Co');
  assert.ok(p, 'saved purchase listed');
  const fd = new FormData(); fd.set('id', String(p.id)); fd.set('file', new Blob([PNG], { type: 'image/png' }), 'bill.png');
  ok(await c.form('purchases/photo', fd), 'purchase photo');
  const view = await c.get('purchases/photo', { id: p.id }); ok(view, 'purchase photo view'); assert.equal(view.type.split(';')[0], 'image/jpeg');
  ok(await c.post('purchases/delete', { id: p.id }), 'purchase delete');
});

t('devices + backup', async () => {
  const dv = await c.get('devices'); ok(dv, 'devices');
  const cur = dv.data.devices.find(d => d.current);
  assert.ok(cur, 'this device is listed as current');
  ok(await c.post('devices/rename', { id: cur.id, name: 'Feature test PC' }), 'rename');
  err(await c.post('devices/remove', { id: cur.id }), 400, 'cannot remove the device in use');
  const bk = await c.get('backup'); ok(bk, 'backup'); assert.match(bk.buf.toString('utf8'), /INSERT INTO `bills`/); assert.ok(!/\$2[aby]\$/.test(bk.buf.toString('utf8')), 'no password hashes in a backup');
});

t('security: login required, CSRF, bad input, files', async () => {
  const anon = client(); await anon.get('auth/me');
  for (const r of ['dashboard', 'bills', 'products', 'reports', 'backup', 'gst/overview']) {
    const x = await anon.get(r);
    assert.ok([401, 403].includes(x.status), `${r} without login: ${x.status}`);
  }
  const noCsrf = client(); await noCsrf.get('auth/me'); noCsrf.setCsrf('x'.repeat(64));
  err(await noCsrf.post('auth/login', { email: EMAIL, password: PASSWORD }), 403, 'wrong CSRF token');
  err(await c.call('POST', 'products/save', { body: '{"name": ' }), 400, 'broken JSON');
  const big = await c.call('POST', 'products/save', { body: JSON.stringify({ name: 'x'.repeat(1_200_000) }) });
  assert.equal(big.status, 413, 'body over 1 MB');
  err(await c.post('products/save', { name: ['array'] }), 400, 'array instead of text');
  err(await c.get('bills/get', { id: '1 OR 1=1' }), 400, 'injection in id');
  for (const p of ['../shm-config.json', 'uploads/../../shm-config.json', '%2e%2e/shm-config.json', 'server/src/core.js', 'api/../package.json'])
    assert.ok([400, 403, 404].includes((await fetch(new URL(p, BASE))).status) || (await fetch(new URL(p, BASE))).headers.get('content-type')?.includes('text/html'), `path ${p} must not leak files`);
  const h = (await fetch(new URL('api/auth/me', BASE))).headers;
  assert.equal(h.get('x-frame-options'), 'DENY'); assert.equal(h.get('cache-control'), 'no-store');
});

t('cleanup: remove the test product', async () => {
  ok(await c.post('products/delete', { id: pid }), 'delete test product');
});
