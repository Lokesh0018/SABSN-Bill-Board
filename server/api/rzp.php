<?php
/**
 * Razorpay → SHM Billing.
 *   GET  ?done=1&razorpay_…   the shop owner's browser after paying (redirect from the payment page)
 *   POST (webhook)            Razorpay's server: payment_link.paid — checked with the webhook secret
 * Both only mark a payment that already exists in our table, for the amount we set.
 */
declare(strict_types=1);

require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/license.php';
require __DIR__ . '/lib/pay.php';

security_headers();
tg_defer();   // Razorpay gets its answer at once
$c = cfg();

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    header('Content-Type: application/json');
    $raw = (string)file_get_contents('php://input', false, null, 0, 200000);
    $sig = (string)($_SERVER['HTTP_X_RAZORPAY_SIGNATURE'] ?? '');
    $secret = (string)($c['rzp_webhook_secret'] ?? '');
    if ($secret === '' || $sig === '' || !hash_equals(hash_hmac('sha256', $raw, $secret), $sig)) { http_response_code(401); echo '{"ok":false}'; exit; }
    $e = json_decode($raw, true);
    if (!is_array($e)) { echo '{"ok":true}'; exit; }   // signed but not an event we know
    $sv = fn($v) => is_string($v) || is_int($v) ? (string)$v : '';   // odd types from a payload are read as "nothing"
    $ev = $sv($e['event'] ?? null);
    $pay = $e['payload']['payment']['entity'] ?? [];
    if (!is_array($pay)) $pay = [];
    $link = $e['payload']['payment_link']['entity'] ?? [];
    if (!is_array($link)) $link = [];
    [$payId, $orderId, $amount, $captured] = [$sv($pay['id'] ?? null), $sv($pay['order_id'] ?? null), (int)$sv($pay['amount'] ?? null), $sv($pay['status'] ?? null) === 'captured'];
    if (str_starts_with($ev, 'subscription.')) autopay_webhook($ev, $e);   // AutoPay
    elseif (in_array($ev, ['order.paid', 'payment.captured'], true) && $orderId !== '' && $payId !== '' && $captured) {   // one-tap payment in the app
        $st = db()->prepare("SELECT id FROM payments WHERE rzp_order_id = ? AND method = ? AND status <> 'paid'"); $st->execute([$orderId, 'razorpay']);
        if ($id = $st->fetchColumn()) mark_paid((int)$id, $payId, $amount, 'razorpay');
    }
    if ($ev === 'payment_link.paid' && str_starts_with($sv($link['reference_id'] ?? null), 'shm-test-')) {
        if ($captured) tg_admins("✅ <b>Test payment received</b> · ₹" . ($amount / 100) . "
Razorpay → webhook → server all work. (Refund it from the Razorpay dashboard if you like.)");
    } elseif ($ev === 'payment_link.paid' && $sv($link['id'] ?? null) !== '' && $captured) {
        $st = db()->prepare('SELECT id FROM payments WHERE rzp_link_id = ? AND method = ?'); $st->execute([$sv($link['id']), 'razorpay']);
        if ($id = $st->fetchColumn()) mark_paid((int)$id, $payId, $amount, 'razorpay');
    }
    echo '{"ok":true}';
    exit;
}

/* the owner's browser, back from the payment page */
$lid = (string)($_GET['razorpay_payment_link_id'] ?? ''); $ref = (string)($_GET['razorpay_payment_link_reference_id'] ?? '');
$status = (string)($_GET['razorpay_payment_link_status'] ?? ''); $pid = (string)($_GET['razorpay_payment_id'] ?? ''); $sig = (string)($_GET['razorpay_signature'] ?? '');
$ok = false;
if ($lid !== '' && rzp_ready() && hash_equals(hash_hmac('sha256', "$lid|$ref|$status|$pid", (string)$c['rzp_key_secret']), $sig) && $status === 'paid') {
    $st = db()->prepare('SELECT id, amount FROM payments WHERE rzp_link_id = ? AND method = ?'); $st->execute([$lid, 'razorpay']);
    if ($row = $st->fetch()) { mark_paid((int)$row['id'], $pid, (int)$row['amount'], 'razorpay'); $ok = true; }   // signature proves Razorpay paid this link, for our amount
}
header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
$back = h(!empty($c['site_url']) ? site_url() : '../');   // relative link back to the app (no Host header in it)
echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>SHM Billing · Payment</title>
<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#FBF6EE;color:#2A1A12;display:grid;place-items:center;min-height:100vh}.c{background:#fff;border-radius:18px;padding:30px 26px;max-width:380px;text-align:center;box-shadow:0 6px 30px rgba(0,0,0,.08)}
.i{font-size:52px}h1{font-size:22px;margin:8px 0}p{color:#6B5B50}a{display:inline-block;margin-top:14px;background:#7A1F2B;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:700}</style></head><body><div class="c">'
    . ($ok ? '<div class="i">✅</div><h1>Payment received</h1><p>Thank you! Your plan has one more month. Go back to the SHM Billing app — it updates by itself.</p>'
           : '<div class="i">⏳</div><h1>Payment not finished</h1><p>If money was taken, it will show in the app in a few minutes. Otherwise go back to the app and press Pay again.</p>')
    . '<a href="' . $back . '">Open SHM Billing</a></div></body></html>';
