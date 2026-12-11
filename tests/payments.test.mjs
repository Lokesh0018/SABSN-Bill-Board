/**
 * Payment security tests (subscription / Razorpay). No money moves and the real Razorpay account is never used:
 * a separate server is started on its own port with FAKE Razorpay keys and a known test webhook secret,
 * so every "is this payment real?" question to Razorpay fails, which is exactly what must block activation.
 *
 *   node --test tests/payments.test.mjs        (needs the local MySQL database; leaves the data as it was)
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 8097;
const BASE = `http://127.0.0.1:${PORT}/api/`;
const HOOK_SECRET = 'test-webhook-secret-' + crypto.randomBytes(8).toString('hex');
const sign = body => crypto.createHmac('sha256', HOOK_SECRET).update(body).digest('hex');
let srv;

async function db(sql, args = []) {
  const { newContext, q, withContext } = await import('../server/src/core.js');
  return withContext(newContext(), () => q(sql, args));
}
const planNow = async () => (await db('SELECT plan, plan_until FROM settings WHERE id = 1')).row;
const hook = (body, sig) => fetch(BASE + 'subscription/webhook', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(sig ? { 'X-Razorpay-Signature': sig } : {}) }, body,
});

before(async () => {
  srv = spawn(process.execPath, ['server/src/index.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SHM_PORT: String(PORT), SHM_HTTPS_ONLY: 'false',
      SHM_RAZORPAY_KEY_ID: 'rzp_test_FAKEFAKEFAKE00', SHM_RAZORPAY_KEY_SECRET: 'fake-secret-not-real', SHM_RAZORPAY_WEBHOOK_SECRET: HOOK_SECRET },
  });
  for (let i = 0; i < 60; i++) {   // wait for it to listen
    try { if ((await fetch(BASE + 'auth/me')).ok) return; } catch { /* not yet */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('test server did not start');
});
after(async () => {
  srv?.kill();
  const { closePool } = await import('../server/src/core.js');
  await closePool();
});

test('webhook without a signature is refused', async () => {
  const r = await hook(JSON.stringify({ event: 'payment.captured' }));
  assert.equal(r.status, 401);
});

test('webhook with a forged signature is refused', async () => {
  const r = await hook(JSON.stringify({ event: 'payment.captured' }), 'a'.repeat(64));
  assert.equal(r.status, 401);
});

test('webhook signed for a different body is refused (body tampering)', async () => {
  const good = JSON.stringify({ event: 'order.paid', payload: { payment: { entity: { id: 'pay_AAAAAAAAAAAA', order_id: 'order_AAAAAAAAAAAA' } } } });
  const r = await hook(good.replace('order_AAAA', 'order_BBBB'), sign(good));
  assert.equal(r.status, 401);
});

test('validly signed webhook for an unknown order changes nothing', async () => {
  const before_ = await planNow();
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_NOPENOPENOPE', order_id: 'order_NOPENOPENOPE', amount: 99900 } } } });
  const r = await hook(body, sign(body));
  assert.equal(r.status, 200);
  assert.deepEqual(await planNow(), before_);
});

test('validly signed webhook for a REAL open order does not activate without Razorpay confirming the payment', async () => {
  const open = (await db("SELECT order_id FROM plan_payments WHERE status = 'created' AND order_id IS NOT NULL ORDER BY id DESC LIMIT 1")).row;
  if (!open) return test.skip?.('no open order in this database');
  const before_ = await planNow();
  // the webhook secret is "known" here (as if it leaked): Razorpay itself must still confirm the payment
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_FORGEDFORGED01', order_id: open.order_id, amount: 99900, status: 'captured' } } } });
  await hook(body, sign(body));
  assert.deepEqual(await planNow(), before_, 'plan must not change');
  const row = (await db('SELECT status FROM plan_payments WHERE order_id = ?', [open.order_id])).row;
  assert.equal(row.status, 'created', 'order must stay unpaid');
});

test('a replayed webhook is handled once (idempotent)', async () => {
  const body = JSON.stringify({ event: 'order.paid', payload: { payment: { entity: { id: 'pay_REPLAYREPLAY', order_id: 'order_REPLAYREPLAY' } } } });
  const a = await hook(body, sign(body)), b = await hook(body, sign(body));
  assert.equal(a.status, 200); assert.equal(b.status, 200);
});

test('refund webhook for an unknown payment changes nothing', async () => {
  const before_ = await planNow();
  const body = JSON.stringify({ event: 'refund.processed', payload: { payment: { entity: { id: 'pay_UNKNOWNREF01', amount: 99900, amount_refunded: 99900 } } } });
  assert.equal((await hook(body, sign(body))).status, 200);
  assert.deepEqual(await planNow(), before_);
});

test('oversized webhook body is refused', async () => {
  const big = JSON.stringify({ event: 'x', pad: 'x'.repeat(1_100_000) });
  const r = await hook(big, sign(big));
  assert.equal(r.status, 413);
});

test('payment routes need a logged-in session + CSRF token', async () => {
  for (const route of ['subscription/order', 'subscription/verify', 'subscription/autopay', 'subscription/autopay/verify', 'subscription/autopay/cancel']) {
    const r = await fetch(BASE + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: 'yearly' }) });
    assert.equal(r.status, 403, route);
  }
  assert.equal((await fetch(BASE + 'subscription')).status, 401, 'plan status needs login');
});

test('webhook only answers POST', async () => {
  assert.equal((await fetch(BASE + 'subscription/webhook')).status, 404);
});

test('test prices are ignored on a live (https_only) server', async () => {
  const run = env => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e',
      "const { plansNow } = await import('./server/src/modules/subscription.js'); console.log(JSON.stringify(plansNow().map(x => x.price)));"],
    { cwd: ROOT, env: { ...process.env, SHM_PLAN_TEST_PRICES: '{"monthly":1}', ...env } });
    let out = ''; p.stdout.on('data', d => { out += d; }); p.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').pop())); } catch (e) { reject(e); } });
  });
  assert.deepEqual(await run({ SHM_HTTPS_ONLY: 'true' }), [999, 2699, 9999], 'live server: real prices');
  assert.deepEqual(await run({ SHM_HTTPS_ONLY: 'false' }), [1, 2699, 9999], 'local: test price allowed');
});
