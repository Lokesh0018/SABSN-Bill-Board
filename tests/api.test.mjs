/**
 * SABSN Billing — end-to-end API checks against a RUNNING LOCAL server (never the live site: it makes and cancels a bill).
 *   npm run seed:demo -- --shop=3      (once: demo nursery data + owner login)
 *   npm start                          (or npm run dev)
 *   npm test
 * Settings: SHM_URL (default http://127.0.0.1:8090/), SHM_TEST_EMAIL, SHM_TEST_PASSWORD.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const BASE = process.env.SHM_URL || 'http://127.0.0.1:8090/';
const EMAIL = process.env.SHM_TEST_EMAIL || 'sabsnnursery@gmail.com';
const PASSWORD = process.env.SHM_TEST_PASSWORD || 'sabsn@123';

/** A browser-like client: keeps cookies and the CSRF token. */
function client() {
  const jar = new Map();
  let csrf = '';
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  async function call(method, route, { body, query } = {}) {
    const url = new URL(`api/${route}`, BASE);
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
    const res = await fetch(url, {
      method, redirect: 'manual',
      headers: { cookie: cookieHeader(), ...(method !== 'GET' ? { 'content-type': 'application/json', 'x-csrf-token': csrf } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(';'); const i = kv.indexOf('=');
      const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
      const exp = attrs.find(a => /^\s*expires=/i.test(a));
      if (v === '' || (exp && new Date(exp.split('=')[1]) < new Date())) jar.delete(k); else jar.set(k, v);
    }
    const data = await res.json().catch(() => ({}));
    if (data.csrf) csrf = data.csrf;
    return { status: res.status, data, headers: res.headers };
  }
  return { get: (r, o) => call('GET', r, o), post: (r, body) => call('POST', r, { body }), setCsrf: t => { csrf = t; } };
}
async function loggedIn() {
  const c = client();
  await c.get('auth/me');
  const r = await c.post('auth/login', { email: EMAIL, password: PASSWORD, install: 'wtest' + crypto.randomBytes(6).toString('hex') });
  assert.equal(r.status, 200, 'login: ' + JSON.stringify(r.data));
  return { c, login: r.data };
}

test('a new device sees the login page', async () => {
  const r = await client().get('auth/me');
  assert.equal(r.status, 200);
  assert.equal(r.data.user, null);
  assert.equal(r.data.setup, false, 'the owner login exists');
  assert.ok(!('license' in r.data), 'no licence system any more');
  assert.match(r.data.csrf, /^[a-f0-9]{64}$/);
});

test('POST without the CSRF token is refused', async () => {
  const c = client();
  await c.get('auth/me');
  c.setCsrf('');
  assert.equal((await c.post('auth/login', { email: EMAIL, password: PASSWORD })).status, 403);
});

test('wrong password and unknown email get the same answer', async () => {
  const c = client();
  await c.get('auth/me');
  const a = await c.post('auth/login', { email: EMAIL, password: 'wrong-password' });
  const b = await c.post('auth/login', { email: `nobody-${Date.now()}@example.com`, password: 'whatever1' });
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal(a.data.error, b.data.error);
});

test('owner: login → dashboard → bill → cancel → logout', async () => {
  const { c, login } = await loggedIn();
  assert.equal(login.user.role, 'owner');
  assert.ok(login.settings.shop_name);
  assert.equal((await c.get('auth/me')).data.user?.role, 'owner', 'session + device cookie keep the login');

  const dash1 = await c.get('dashboard');
  assert.equal(dash1.status, 200, JSON.stringify(dash1.data));
  for (const k of ['today', 'yesterday', 'recent', 'dues']) assert.ok(k in dash1.data, `dashboard.${k}`);

  const prods = await c.get('products');
  assert.equal(prods.status, 200, JSON.stringify(prods.data));
  let list = prods.data.products;
  let madeId = null;
  if (!list.length) {   // no products yet: add one for the test (hidden again at the end)
    const made = await c.post('products/save', { name: 'Test plant (API test)', price: 150, category: 'Test', details: '', hsn: '', barcode: '' });
    assert.equal(made.status, 200, 'products/save: ' + JSON.stringify(made.data));
    list = (await c.get('products')).data.products;
  }
  const p = list.find(x => x.name === 'Test plant (API test)') || list.find(x => x.active !== false) || list[0];
  if (p.name === 'Test plant (API test)') madeId = p.id;

  const before = dash1.data.today;
  const bill = await c.post('bills/custom', { ref: crypto.randomBytes(16).toString('hex'), name: 'Test Customer', sl_no: 'T-' + Date.now().toString().slice(-8), phone: '9876543210', date: new Date().toISOString().slice(0, 10), paid_by: 'Cash', items: [{ name: p.name, qty: 2, rate: p.price || 150 }] });
  assert.equal(bill.status, 200, JSON.stringify(bill.data));
  const id = bill.data.bill.id;
  assert.equal((await c.get('bills/get', { query: { id } })).data.bill.items.length, 1);

  const dash2 = await c.get('dashboard');
  assert.equal(dash2.data.today.bills, before.bills + 1, 'dashboard counts the new bill');
  assert.equal(dash2.data.recent[0].id, id);

  const cancel = await c.post('bills/cancel', { id, password: PASSWORD, reason: 'API test' });
  assert.equal(cancel.status, 200, JSON.stringify(cancel.data));
  assert.equal((await c.get('dashboard')).data.today.bills, before.bills, 'a cancelled bill is not counted');

  for (const r of ['reports', 'badges', 'auth/account', 'gstins', 'dues', 'bills', 'backup']) {
    const x = await c.get(r);
    assert.equal(x.status, 200, `${r}: ${x.status} ${JSON.stringify(x.data).slice(0, 200)}`);
  }
  for (const r of ['plan', 'plans', 'gst/overview', 'purchases', 'users']) assert.equal((await c.get(r)).status, 404, `${r} is gone`);
  assert.equal((await c.get('products/sales', { query: { id: p.id } })).status, 200, 'product sales history');
  assert.equal((await c.get('auth/account')).data.email, EMAIL);

  if (madeId) assert.equal((await c.post('products/delete', { id: madeId })).status, 200, 'remove the test product again');
  assert.equal((await c.post('auth/logout', {})).status, 200);
  assert.equal((await c.get('auth/me')).data.user, null);
});

test('web server: app pages, blocked files, unknown API', async () => {
  const page = await fetch(new URL('bills', BASE));
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<div id="root">/);
  assert.equal((await fetch(new URL('letterhead.jpg', BASE))).status, 200);
  for (const p of ['sql/central.sql', 'server/src/core.js', 'src/core.js', '.git/config', 'shm-config.json', 'package.json', 'uploads/x.php', 'api/lib/bootstrap.php'])
    assert.ok([403, 404].includes((await fetch(new URL(p, BASE))).status), p);
  const r = await fetch(new URL('api/nope', BASE));
  assert.equal(r.status, 404);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
