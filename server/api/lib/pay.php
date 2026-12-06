<?php
/**
 * Monthly payment with Razorpay (money goes to the admin's Razorpay account) + Telegram messages to the admin.
 * The SERVER sets the amount from the shop's plan; the phone never sends an amount.
 * Paid is confirmed three ways (whichever comes first): the app checks on return, Razorpay's redirect, Razorpay's webhook.
 */
declare(strict_types=1);

function h(string $s): string { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }

/* ---------------- Telegram ---------------- */
function tg_api(string $method, array $params): ?array {
    if (isset($params['text']) && is_string($params['text'])) $params['text'] = tg_cap($params['text']);
    if (is_array($GLOBALS['tg_q'] ?? null) && $method === 'sendMessage') { $GLOBALS['tg_q'][] = $params; return null; }   // sent after the answer (tg_defer)
    if (!empty(cfg()['tg_dry'])) {   // local testing: write what would be sent, send nothing
        @file_put_contents(cfg()['log_dir'] . '/telegram-dry.log', date('c') . " $method " . json_encode($params, JSON_UNESCAPED_UNICODE) . "
", FILE_APPEND);
        return ['ok' => true, 'result' => ['message_id' => 1]];
    }
    $token = (string)(cfg()['tg_token'] ?? '');
    if ($token === '' || !function_exists('curl_init')) return null;
    $ch = curl_init("https://api.telegram.org/bot$token/$method");
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => json_encode($params, JSON_UNESCAPED_UNICODE), CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_CONNECTTIMEOUT => 4]);
    $res = curl_exec($ch); curl_close($ch);
    $j = is_string($res) ? json_decode($res, true) : null;
    if (!is_array($j) || empty($j['ok'])) { log_error("telegram $method failed: " . (is_string($res) ? substr($res, 0, 300) : 'no answer')); return null; }
    return $j;
}
/** Sends a file (e.g. the payments Excel) to a chat. */
function tg_send_file(int $chat, string $name, string $content, string $caption = ''): void {
    if (!empty(cfg()['tg_dry'])) { @file_put_contents(cfg()['log_dir'] . '/telegram-dry.log', date('c') . ' sendDocument ' . json_encode(['chat_id' => $chat, 'text' => $caption, 'file' => $name, 'bytes' => strlen($content), 'head' => mb_substr($content, 0, 40000)], JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND); return; }
    $token = (string)(cfg()['tg_token'] ?? ''); if ($token === '') return;
    $tmp = tempnam(sys_get_temp_dir(), 'tg'); file_put_contents($tmp, $content);
    $ch = curl_init("https://api.telegram.org/bot$token/sendDocument");
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20,
        CURLOPT_POSTFIELDS => ['chat_id' => (string)$chat, 'caption' => $caption, 'document' => new CURLFile($tmp, 'text/csv', $name)]]);
    $r = curl_exec($ch); curl_close($ch); @unlink($tmp);
    if (!is_string($r) || !str_contains($r, '"ok":true')) log_error('telegram sendDocument failed: ' . substr((string)$r, 0, 200));
}
/** Telegram allows 4096 letters: long texts are cut at a line end. */
function tg_cap(string $html, int $max = 3900): string {
    if (mb_strlen($html) <= $max) return $html;
    $cut = mb_substr($html, 0, $max); $nl = mb_strrpos($cut, "\n");
    return ($nl ? mb_substr($cut, 0, $nl) : $cut) . "\n… more in 📄 Excel file";
}
function tg_admin_chats(): array { return array_values(array_filter(array_map('intval', (array)(cfg()['tg_admin_chats'] ?? [])))); }
function tg_send(int $chat, string $html, ?array $buttons = null): void {
    $html = tg_cap($html);
    $p = ['chat_id' => $chat, 'text' => $html, 'parse_mode' => 'HTML', 'disable_web_page_preview' => true];
    if ($buttons) $p['reply_markup'] = ['inline_keyboard' => $buttons];
    tg_api('sendMessage', $p);
}
/** App / webhook requests: the answer goes out first, then the Telegram messages (and the daily check). Nobody waits for Telegram. */
function tg_defer(bool $daily = false): void {
    $GLOBALS['tg_q'] = [];
    register_shutdown_function(function () use ($daily) {
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
        if ($daily) { try { daily_tick(); } catch (Throwable $e) { log_error('daily: ' . $e->getMessage()); } }
        $q = $GLOBALS['tg_q'] ?? []; $GLOBALS['tg_q'] = null;
        foreach ($q as $p) tg_api('sendMessage', $p);
    });
}
function tg_admins(string $html, ?array $buttons = null): void { foreach (tg_admin_chats() as $c) tg_send($c, $html, $buttons); }

/* ---------------- Razorpay ---------------- */
function rzp_ready(): bool { $c = cfg(); return !empty($c['rzp_key_id']) && !empty($c['rzp_key_secret']); }
function rzp_test_mode(): bool { return str_starts_with((string)(cfg()['rzp_key_id'] ?? ''), 'rzp_test_'); }
function rzp(string $method, string $path, ?array $body = null): array {
    $c = cfg();
    $ch = curl_init('https://api.razorpay.com/v1/' . $path);
    $opt = [CURLOPT_USERPWD => $c['rzp_key_id'] . ':' . $c['rzp_key_secret'], CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => ['Content-Type: application/json']];
    if ($body !== null) $opt[CURLOPT_POSTFIELDS] = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    curl_setopt_array($ch, $opt);
    $res = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    $j = is_string($res) ? json_decode($res, true) : null;
    if ($code < 200 || $code >= 300 || !is_array($j)) {
        log_error("razorpay $method $path → $code " . (is_string($res) ? substr($res, 0, 400) : ''));
        fail('Online payment is not reachable right now. Please try again in a few minutes.', 502);
    }
    return $j;
}
function site_url(): string {
    $u = (string)(cfg()['site_url'] ?? '');
    if ($u !== '') return rtrim($u, '/') . '/';
    if (!empty(cfg()['https_only'])) { log_error('site_url missing in config: using the server name'); $host = (string)($_SERVER['SERVER_NAME'] ?? 'localhost'); }   // live: never trust the Host header
    else $host = (string)($_SERVER['HTTP_HOST'] ?? 'localhost');
    $host = preg_match('/^[A-Za-z0-9.\-]+(:\d{1,5})?$/', $host) ? $host : 'localhost';
    $dir = rtrim(str_replace('\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/api/index.php'), 2)), '/');
    return (is_https() ? 'https://' : 'http://') . $host . $dir . '/';
}

/**
 * One tap: Pay ₹<plan price> for the next month. The server makes a Razorpay ORDER for the shop's own plan price;
 * the app opens Razorpay's window with everything filled in (shop, mobile, amount). Paid is then checked by the
 * Razorpay signature (pay/verify), by the webhook (order.paid / payment.captured) and by pay/check — whichever comes first.
 */
function r_pay_start(): never {
    $o = need_owner();
    $shop = current_shop(true);
    if (!rzp_ready()) fail('Online payment is not switched on yet. Please pay SHM Technologies directly; they will add the month.', 503);
    $plan = (is_string(body()['plan'] ?? null) ? body()['plan'] : '') ?: $shop['plan'];   // the owner picks the plan when paying
    if (!isset(plans()[$plan])) fail('Choose a plan.');
    if ($shop['sub_status'] === 'on' && license_state($shop) === 'active' && $plan === $shop['plan']) fail('AutoPay is on: it is paid by itself on ' . date('d M', strtotime($shop['valid_till'])) . '. No need to pay now.', 409);
    $p = plan_for($shop, $plan);
    $amount = plan_total_paise($p['price']); $gst = plan_gst_paise($p['price']);   // plan price + 18% GST
    $phone = (string)(q("SELECT phone FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")->fetchColumn() ?: $shop['owner_phone']);
    [$from, $to] = next_period($shop);
    $desc = "{$p['name']} plan · " . date('d M', strtotime($from)) . ' – ' . date('d M Y', strtotime($to));
    $info = fn(int $pid, string $order) => ['id' => $pid, 'order_id' => $order, 'key_id' => cfg()['rzp_key_id'], 'amount' => $amount / 100, 'price' => $p['price'], 'gst' => $gst / 100, 'amount_paise' => $amount,
        'name' => 'SHM Billing', 'description' => $desc, 'shop' => $shop['name'], 'plan' => $p['name'],
        'prefill' => array_filter(['name' => mb_substr($shop['name'], 0, 60), 'contact' => $phone ? '+91' . $phone : null]), 'test' => rzp_test_mode()];
    // pressing Pay twice within 25 minutes reuses the same order: never two charges for one month
    $st = db()->prepare("SELECT id, rzp_order_id FROM payments WHERE shop_id = ? AND status = 'created' AND method = 'razorpay' AND amount = ? AND plan = ? AND rzp_order_id IS NOT NULL AND created_at > NOW() - INTERVAL 25 MINUTE ORDER BY id DESC LIMIT 1");
    $st->execute([$shop['id'], $amount, $plan]);
    if ($old = $st->fetch()) out($info((int)$old['id'], $old['rzp_order_id']));
    db()->prepare("UPDATE payments SET status = 'expired' WHERE shop_id = ? AND method = 'razorpay' AND status = 'created'")->execute([$shop['id']]);   // older payment windows stop working
    db()->prepare("INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status, period_from, period_to) VALUES (?, ?, ?, ?, 'razorpay', 'created', ?, ?)")
        ->execute([$shop['id'], $plan, $amount, $gst, $from, $to]);
    $pid = (int)db()->lastInsertId();
    $order = rzp('POST', 'orders', ['amount' => $amount, 'currency' => 'INR', 'receipt' => 'shm-' . $pid,
        'notes' => ['shop_id' => (string)$shop['id'], 'shop' => mb_substr($shop['name'], 0, 60), 'plan' => $plan, 'payment' => (string)$pid, 'gst' => (string)($gst / 100)]]);
    if (empty($order['id'])) fail('Online payment is not reachable right now. Please try again.', 502);
    db()->prepare('UPDATE payments SET rzp_order_id = ? WHERE id = ?')->execute([$order['id'], $pid]);
    audit((int)$o['id'], 'pay_start', receipt_no($pid) . " $plan ₹" . ($amount / 100));
    out($info($pid, $order['id']));
}

/** Razorpay's window says "paid": check its signature (only Razorpay + our secret can make it), then add the month. */
function r_pay_verify(): never {
    need_owner();
    $shop = current_shop();
    $b = body();
    $id = v_int($b['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $oid = str_of($b['razorpay_order_id'] ?? ''); $payId = str_of($b['razorpay_payment_id'] ?? ''); $sig = str_of($b['razorpay_signature'] ?? '');
    $st = db()->prepare('SELECT * FROM payments WHERE id = ? AND shop_id = ?'); $st->execute([$id, $shop['id']]);
    $pay = $st->fetch();
    if (!$pay || !$pay['rzp_order_id'] || !hash_equals((string)$pay['rzp_order_id'], $oid)) fail('Payment not found.', 404);
    if (!rzp_ready() || !preg_match('/^pay_[A-Za-z0-9]{6,30}$/', $payId) || !hash_equals(hash_hmac('sha256', "$oid|$payId", (string)cfg()['rzp_key_secret']), $sig)) {
        log_error("pay/verify bad signature for payment $id"); fail('This payment could not be confirmed. If money was taken, it will show in a few minutes.', 400);
    }
    $rp = rzp_try('GET', 'payments/' . rawurlencode($payId));   // money really taken (captured), for this order?
    if ($rp && ($rp['status'] ?? '') === 'captured' && ($rp['order_id'] ?? '') === $oid) mark_paid($id, $payId, (int)$rp['amount'], 'razorpay');
    elseif (!$rp) log_error("pay/verify: Razorpay not reachable for $payId, waiting for the webhook");   // the webhook adds the month
    $st->execute([$id, $shop['id']]);
    out(['status' => $st->fetch()['status'], 'license' => license_public(current_shop(true), true)]);
}

/** Back-up check (the app returns from UPI / the window closed): ask Razorpay about the order or link. */
function r_pay_check(): never {
    need_owner();
    $shop = current_shop();
    $id = v_int(body()['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $st = db()->prepare('SELECT * FROM payments WHERE id = ? AND shop_id = ?'); $st->execute([$id, $shop['id']]);
    $pay = $st->fetch();
    if (!$pay) fail('Payment not found.', 404);
    if ($pay['status'] === 'created' && rzp_ready()) {
        if ($pay['rzp_order_id']) {
            $paid = array_values(array_filter(rzp('GET', 'orders/' . rawurlencode($pay['rzp_order_id']) . '/payments')['items'] ?? [], fn($x) => ($x['status'] ?? '') === 'captured'));
            if ($paid) mark_paid($id, (string)$paid[0]['id'], (int)$paid[0]['amount'], 'razorpay');
        } elseif ($pay['rzp_link_id']) {
            $link = rzp('GET', 'payment_links/' . rawurlencode($pay['rzp_link_id']));
            if (($link['status'] ?? '') === 'paid') {
                $paid = array_values(array_filter($link['payments'] ?? [], fn($x) => ($x['status'] ?? '') === 'captured'));
                mark_paid($id, (string)($paid[0]['payment_id'] ?? ('link:' . $pay['rzp_link_id'])), (int)($link['amount_paid'] ?? 0), 'razorpay');
            } elseif (in_array($link['status'] ?? '', ['expired', 'cancelled'], true)) {
                db()->prepare("UPDATE payments SET status = 'expired' WHERE id = ? AND status = 'created'")->execute([$id]);
            }
        }
    }
    $st->execute([$id, $shop['id']]);
    out(['status' => $st->fetch()['status'], 'license' => license_public(current_shop(true), true)]);
}

/* ================= AutoPay (Razorpay Subscriptions): approve once, paid every month by itself ================= */
const AUTOPAY_MONTHS = 60;   // the mandate covers 5 years of monthly charges (the owner can stop it any time)

/** Same Razorpay call, but returns null instead of stopping the request (bot + webhook use this). */
function rzp_try(string $method, string $path, ?array $body = null): ?array {
    $c = cfg();
    if (!rzp_ready()) return null;
    $ch = curl_init('https://api.razorpay.com/v1/' . $path);
    $opt = [CURLOPT_USERPWD => $c['rzp_key_id'] . ':' . $c['rzp_key_secret'], CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => ['Content-Type: application/json']];
    if ($body !== null) $opt[CURLOPT_POSTFIELDS] = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    curl_setopt_array($ch, $opt);
    $res = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    $j = is_string($res) ? json_decode($res, true) : null;
    if ($code < 200 || $code >= 300 || !is_array($j)) { log_error("razorpay(try) $method $path → $code " . (is_string($res) ? substr($res, 0, 300) : '')); return null; }
    return $j;
}
/** One Razorpay plan per price ("SHM Billing Pro · ₹699 monthly"), made once and remembered. */
function rzp_plan_id(string $plan, ?int $price = null): string {
    $p = plans()[$plan]; if ($price) $p['price'] = $price;   // a test price gets its own Razorpay plan
    $k = 'rzp_plan_' . $plan . '_' . $p['price'] . '_g' . PLAN_GST_RATE . (rzp_test_mode() ? '_t' : '');
    $st = db()->prepare('SELECT v FROM kv WHERE k = ?'); $st->execute([$k]);
    if ($id = $st->fetchColumn()) return (string)$id;
    $r = rzp('POST', 'plans', ['period' => 'monthly', 'interval' => 1, 'item' => ['name' => "SHM Billing {$p['name']}", 'amount' => plan_total_paise($p['price']), 'currency' => 'INR', 'description' => "SHM Billing {$p['name']} plan · monthly"],
        'notes' => ['app' => 'shm-billing', 'plan' => $plan]]);
    if (empty($r['id'])) fail('Online payment is not reachable right now. Please try again.', 502);
    db()->prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)')->execute([$k, $r['id']]);
    return (string)$r['id'];
}
function autopay_public(array $shop): array {
    $on = $shop['sub_status'] === 'on';
    return ['status' => $shop['sub_status'] ?: 'off', 'next_date' => $on ? max($shop['valid_till'], date('Y-m-d')) : null, 'amount' => plan_total_paise(plan_of($shop)['price']) / 100,
            'plan_changed' => $on && $shop['sub_plan'] !== '' && $shop['sub_plan'] !== $shop['plan']];
}

/** Owner taps "Turn on AutoPay": a Razorpay subscription for the shop's plan; first charge = when the current paid month ends. */
function r_autopay_start(): never {
    $o = need_owner();
    $shop = current_shop(true);
    if (!rzp_ready()) fail('Online payment is not switched on yet.', 503);
    if ($shop['sub_status'] === 'on') fail('AutoPay is already on.', 409);
    if ($shop['sub_id'] && !autopay_stop((int)$shop['id'], (string)$shop['sub_id'])) fail('Could not stop the old AutoPay at Razorpay. Please try again in a minute.', 502);   // never two mandates
    $k = 'apstart_' . $shop['id']; $t = db()->prepare('SELECT v FROM kv WHERE k = ?'); $t->execute([$k]);
    if ((int)$t->fetchColumn() > time() - 30) fail('Please wait a few seconds and try again.', 429);
    db()->prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)')->execute([$k, (string)time()]);
    $want = (is_string(body()['plan'] ?? null) ? body()['plan'] : '') ?: $shop['plan'];   // a stray non-text value = the shop's own plan
    if (!isset(plans()[$want])) fail('Choose a plan.');
    if ($want !== $shop['plan']) {   // only before the first payment can AutoPay choose the plan; later: pay once with the new plan
        if ((int)$shop['first_paid'] === 1) fail('To change your plan, pay once with the new plan. Then turn on AutoPay.', 409);
        db()->prepare('UPDATE shops SET plan = ? WHERE id = ? AND first_paid = 0')->execute([$want, $shop['id']]); $shop = current_shop(true);
    }
    $p = plan_of($shop);
    [$from] = next_period($shop);
    $startAt = strtotime($shop['valid_till'] . ' 06:00:00');   // first charge early on the LAST paid day: the next month is added before this one ends
    $body = ['plan_id' => rzp_plan_id($shop['plan'], $p['price']), 'total_count' => AUTOPAY_MONTHS, 'quantity' => 1, 'customer_notify' => 1,
             'notes' => ['shop_id' => (string)$shop['id'], 'shop' => mb_substr($shop['name'], 0, 60), 'plan' => $shop['plan']]];
    if ($startAt > time() + 3600) $body['start_at'] = $startAt;   // plan already ended → the first charge happens right now
    $sub = rzp('POST', 'subscriptions', $body);
    if (empty($sub['id'])) fail('Online payment is not reachable right now. Please try again.', 502);
    db()->prepare("UPDATE shops SET sub_id = ?, sub_status = 'created', sub_plan = ? WHERE id = ?")->execute([$sub['id'], $shop['plan'], $shop['id']]);
    audit((int)$o['id'], 'autopay_start', $sub['id']);
    $phone = (string)(q("SELECT phone FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")->fetchColumn() ?: $shop['owner_phone']);
    out(['subscription_id' => $sub['id'], 'key_id' => cfg()['rzp_key_id'], 'name' => 'SHM Billing', 'shop' => $shop['name'], 'plan' => $p['name'], 'amount' => plan_total_paise($p['price']) / 100, 'price' => $p['price'], 'gst' => plan_gst_paise($p['price']) / 100,
         'first_date' => isset($body['start_at']) ? $shop['valid_till'] : date('Y-m-d'), 'prefill' => array_filter(['name' => mb_substr($shop['name'], 0, 60), 'contact' => $phone ? '+91' . $phone : null])]);
}

/** Razorpay's window says the mandate was approved: check the signature, switch AutoPay on (and count a first charge if it was taken now). */
function r_autopay_verify(): never {
    need_owner();
    $shop = current_shop(true);
    $b = body();
    $sid = str_of($b['razorpay_subscription_id'] ?? ''); $pid = str_of($b['razorpay_payment_id'] ?? ''); $sig = str_of($b['razorpay_signature'] ?? '');
    if (!$shop['sub_id'] || !hash_equals((string)$shop['sub_id'], $sid)) fail('AutoPay not found.', 404);
    if (!preg_match('/^pay_[A-Za-z0-9]{6,30}$/', $pid) || !hash_equals(hash_hmac('sha256', "$pid|$sid", (string)cfg()['rzp_key_secret']), $sig)) {
        log_error("autopay/verify bad signature shop {$shop['id']}"); fail('AutoPay could not be confirmed. Please try again.', 400);
    }
    autopay_set($shop, 'on');
    $pay = rzp_try('GET', 'payments/' . rawurlencode($pid));   // first month taken right now? (when the plan had already ended)
    if ($pay && ($pay['status'] ?? '') === 'captured' && !empty($pay['invoice_id'])) autopay_charge((int)$shop['id'], $pid, (int)$pay['amount']);
    out(['license' => license_public(current_shop(true), true)]);
}

/** Owner turns AutoPay off (the mandate is cancelled at Razorpay; the paid month stays). */
function r_autopay_cancel(): never {
    $o = need_owner();
    $shop = current_shop(true);
    if (!$shop['sub_id']) fail('AutoPay is not on.', 409);
    if (!autopay_stop((int)$shop['id'], (string)$shop['sub_id'])) fail('Could not stop AutoPay at Razorpay right now. Please try again in a minute.', 502);
    autopay_set($shop, '', true);
    audit((int)$o['id'], 'autopay_cancel', (string)$shop['sub_id']);
    out(['license' => license_public(current_shop(true), true)]);
}

/**
 * Asks Razorpay how the shop's AutoPay really stands and credits every PAID invoice (each Razorpay payment counts once).
 * So a month is never lost when a webhook is missed. $minGap = seconds since the last ask (keeps Razorpay calls rare).
 */
function autopay_sync(?array $shop, int $minGap = 1200): void {
    if (!$shop || !$shop['sub_id'] || !in_array($shop['sub_status'], ['on', 'failed', 'created'], true) || !rzp_ready()) return;
    $k = 'apsync_' . $shop['id']; $t = db()->prepare('SELECT v FROM kv WHERE k = ?'); $t->execute([$k]);
    if ((int)$t->fetchColumn() > time() - $minGap) return;
    db()->prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)')->execute([$k, (string)time()]);
    $sub = rzp_try('GET', 'subscriptions/' . rawurlencode($shop['sub_id']));
    if (!$sub) return;
    $st = (string)($sub['status'] ?? '');
    if (in_array($st, ['authenticated', 'active'], true)) autopay_set($shop, 'on');
    elseif (in_array($st, ['pending', 'halted'], true)) autopay_set($shop, 'failed', false, $st === 'halted' ? 'stopped after failed tries' : 'the bank did not pay yet');
    elseif (in_array($st, ['cancelled', 'completed', 'expired'], true) && $shop['sub_status'] !== 'changed') autopay_set($shop, '');
    $inv = rzp_try('GET', 'invoices?subscription_id=' . rawurlencode($shop['sub_id']) . '&count=12');
    foreach (($inv['items'] ?? []) as $i) {
        if (($i['status'] ?? '') === 'paid' && is_string($i['payment_id'] ?? null) && $i['payment_id'] !== '' && is_int($i['amount_paid'] ?? null) && ($i['amount_paid'] > 500 || $i['amount_paid'] === plan_total_paise(plan_of($shop)['price'])))
            autopay_charge((int)$shop['id'], $i['payment_id'], $i['amount_paid']);   // > ₹5: the mandate check is never a month
    }
}

/** Cancels a subscription at Razorpay. Remembers it, so a charge that still comes later is credited to the shop. */
function autopay_stop(int $shopId, string $subId): bool {
    $r = rzp_try('POST', 'subscriptions/' . rawurlencode($subId) . '/cancel', ['cancel_at_cycle_end' => 0]);
    if (!$r) { $g = rzp_try('GET', 'subscriptions/' . rawurlencode($subId)); if (!$g || !in_array($g['status'] ?? '', ['cancelled', 'completed', 'expired'], true)) return false; }
    db()->prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)')->execute(['oldsub_' . $subId, (string)$shopId]);
    return true;
}

/** Changes the AutoPay state and tells the admin (only when it really changed). */
function autopay_set(array $shop, string $status, bool $byOwner = false, string $why = '', bool $tell = true): void {
    if ($shop['sub_status'] === $status) return;
    db()->prepare('UPDATE shops SET sub_status = ?' . ($status === '' ? ', sub_id = NULL' : '') . ' WHERE id = ?')->execute([$status, $shop['id']]);
    admin_log((int)$shop['id'], 'autopay', ($shop['sub_status'] ?: 'off') . ' → ' . ($status ?: 'off') . ($why ? " ($why)" : ''));
    $name = '<b>' . h($shop['name']) . '</b>';
    $msg = match ($status) {
        'on' => "🔁 $name turned on <b>AutoPay</b> · ₹" . plan_of($shop)['price'] . ' every month',
        'failed' => "⚠️ $name: <b>AutoPay failed</b>" . ($why ? " ($why)" : '') . '. The owner is asked to pay in the app.',
        'changed' => "🔁 $name: plan changed, so the old AutoPay was stopped. The owner is asked to turn it on again (one tap).",
        default => "⏹ $name turned <b>AutoPay off</b>" . ($byOwner ? ' (owner)' : '') . '.',
    };
    if ($tell) tg_admins($msg, [[['text' => '🏪 Open shop', 'callback_data' => 'shop:' . $shop['id']]]]);
}

/** One monthly AutoPay charge → one month added. The same Razorpay payment never counts twice. */
function autopay_charge(int $shopId, string $payId, int $amount): bool {
    $st = db()->prepare('SELECT id FROM payments WHERE rzp_payment_id = ?'); $st->execute([$payId]);
    if ($st->fetchColumn()) return false;
    $shop = shop_get($shopId);
    $plan = $shop['sub_plan'] ?: $shop['plan'];
    $price = plan_for($shop, $plan)['price'];
    $expected = plan_total_paise($price);
    db()->prepare("INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status) VALUES (?, ?, ?, ?, 'autopay', 'created')")->execute([$shopId, $plan, $expected, plan_gst_paise($price)]);
    $id = (int)db()->lastInsertId();
    $ok = mark_paid($id, $payId, $amount, 'autopay', 'monthly AutoPay');
    if (!$ok) db()->prepare("DELETE FROM payments WHERE id = ? AND status = 'created'")->execute([$id]);
    return $ok;
}

/** Webhook: subscription.* events. */
function autopay_webhook(string $ev, array $e): void {
    $sub = $e['payload']['subscription']['entity'] ?? [];
    if (!is_array($sub) || !is_string($sub['id'] ?? null) || $sub['id'] === '') return;
    $st = db()->prepare('SELECT * FROM shops WHERE sub_id = ?'); $st->execute([$sub['id']]);
    $shop = $st->fetch();
    if (!$shop) {   // an AutoPay the shop already replaced / stopped: a late charge is still the shop's money → credit it, tell the admin
        $o = db()->prepare('SELECT v FROM kv WHERE k = ?'); $o->execute(['oldsub_' . $sub['id']]);
        $old = (int)($o->fetchColumn() ?: 0);
        $pay = $e['payload']['payment']['entity'] ?? [];
        if ($old && $ev === 'subscription.charged' && is_array($pay) && ($pay['status'] ?? '') === 'captured' && is_string($pay['id'] ?? null) && is_int($pay['amount'] ?? null)) {
            $s = shop_get($old);
            $plan = '';
            foreach (plans() as $pid => $pl) if (plan_total_paise($pl['price']) === $pay['amount']) $plan = $pid;
            if ($plan === '' && $s && $pay['amount'] > 0) $plan = (string)$s['plan'];   // price changed since: the money is still that shop's month
            if ($s && $plan !== '') { db()->prepare("INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status) VALUES (?, ?, ?, ?, 'autopay', 'created')")->execute([$old, $plan, $pay['amount'], (int)round($pay['amount'] * PLAN_GST_RATE / (100 + PLAN_GST_RATE))]);
                mark_paid((int)db()->lastInsertId(), $pay['id'], $pay['amount'], 'autopay', 'charge from a stopped AutoPay'); }
            tg_admins('⚠️ A stopped AutoPay of <b>' . h($s['name'] ?? ('shop ' . $old)) . '</b> still charged ₹' . ($pay['amount'] / 100) . ($plan !== '' ? ' (counted as a month).' : '. Please check it in Razorpay.'));
        }
        return;
    }
    $pay = $e['payload']['payment']['entity'] ?? [];
    if (!is_array($pay)) $pay = [];
    switch ($ev) {
        case 'subscription.authenticated': case 'subscription.activated': case 'subscription.resumed':
            autopay_set($shop, 'on'); break;
        case 'subscription.charged':
            autopay_set($shop, 'on');
            if (($pay['status'] ?? '') === 'captured' && is_string($pay['id'] ?? null) && $pay['id'] !== '' && is_int($pay['amount'] ?? null)) autopay_charge((int)$shop['id'], $pay['id'], $pay['amount']);
            break;
        case 'subscription.pending': autopay_set($shop, 'failed', false, 'the bank did not pay, Razorpay will try again'); break;
        case 'subscription.halted': autopay_set($shop, 'failed', false, 'stopped after failed tries'); break;
        case 'subscription.cancelled': case 'subscription.completed': case 'subscription.paused':
            if ($shop['sub_status'] !== 'changed') autopay_set($shop, ''); break;
    }
}

/** Admin changed the plan: the old mandate is for the old amount → stop it; the app asks the owner to approve the new amount. */
function autopay_plan_changed(int $shopId, bool $tell = true): bool {
    $shop = shop_get($shopId);
    if (!$shop || !$shop['sub_id'] || !in_array($shop['sub_status'], ['on', 'failed', 'created'], true)) return false;
    if (!autopay_stop($shopId, (string)$shop['sub_id'])) { tg_admins('⚠️ Could not stop the old AutoPay of <b>' . h($shop['name']) . '</b> at Razorpay. Please cancel it in the Razorpay dashboard (subscription ' . h((string)$shop['sub_id']) . ').'); return false; }
    autopay_set($shop, 'changed', false, $tell ? '' : 'price changed', $tell);
    db()->prepare('UPDATE shops SET sub_id = NULL WHERE id = ?')->execute([$shopId]);
    return true;
}

/** Admin's ₹1 test (from the bot): a Razorpay page for ₹1 that touches no shop. Paid → the bot says the webhook works. */
function rzp_test_link(): array {
    $link = rzp('POST', 'payment_links', ['amount' => 100, 'currency' => 'INR', 'accept_partial' => false,
        'description' => 'SHM Billing · ₹1 test payment (admin)', 'reference_id' => 'shm-test-' . date('YmdHis'),
        'notify' => ['sms' => false, 'email' => false], 'reminder_enable' => false, 'expire_by' => time() + 3600,
        'callback_url' => site_url() . 'api/rzp.php?done=1', 'callback_method' => 'get']);
    admin_log(null, 'rzp_test', (string)($link['id'] ?? ''));
    return $link;
}

/**
 * Marks a payment paid and adds the month. Safe to call many times for the same payment (only the first one counts).
 * Returns true when this call added the month.
 */
function mark_paid(int $payId, string $ref, int $amountPaise, string $method, string $note = ''): bool {
    $pdo = db();
    $pdo->beginTransaction();
    $st = $pdo->prepare('SELECT * FROM payments WHERE id = ? FOR UPDATE'); $st->execute([$payId]);
    $pay = $st->fetch();
    if (!$pay || $pay['status'] === 'paid') { $pdo->rollBack(); return false; }
    if ($method !== 'razorpay' && $pay['status'] !== 'created') { $pdo->rollBack(); return false; }
    if (in_array($method, ['razorpay', 'autopay'], true) && $amountPaise !== (int)$pay['amount']) {
        $pdo->rollBack(); log_error("payment $payId amount mismatch: got $amountPaise, expected {$pay['amount']}");
        tg_admins('⚠️ Payment ' . receipt_no($payId) . ' amount looks wrong (₹' . ($amountPaise / 100) . '). Not added. Please check Razorpay.');
        return false;
    }
    $s = $pdo->prepare('SELECT * FROM shops WHERE id = ? FOR UPDATE'); $s->execute([$pay['shop_id']]);
    $shop = $s->fetch();
    if ($method === 'razorpay' && ($pay['status'] !== 'created' || !isset(plans()[$pay['plan']]))) {   // paid an old (expired) window: money is taken, but it is not a current price
        $pdo->rollBack(); log_error("payment $payId: plan {$pay['plan']} / status {$pay['status']} vs shop plan {$shop['plan']}");
        tg_admins('⚠️ <b>' . h($shop['name']) . '</b> paid an OLD payment window (₹' . ((int)$pay['amount'] / 100) . ', ' . h($pay['plan']) . ' plan, Razorpay ' . h($ref) . ').' . "\nNo month was added. Please check: refund it in Razorpay, or tap ✅ Mark Paid if you accept it.",
            [[['text' => '🏪 Open shop', 'callback_data' => 'shop:' . $shop['id']]]]);
        return false;
    }
    [$from, $to] = next_period($shop);   // worked out again now (the shop may have paid cash meanwhile)
    $first = (int)($shop['first_paid'] ?? 1) === 0;
    $day = $first || ($from === date('Y-m-d') && $from > ymd_add_days($shop['valid_till'], 1)) ? (int)substr($to, 8, 2) : bill_day($shop);
    $newPlan = isset(plans()[$pay['plan']]) ? $pay['plan'] : $shop['plan'];   // the plan the owner paid for
    $pdo->prepare('UPDATE shops SET valid_till = ?, bill_day = ?, first_paid = 1, plan = ? WHERE id = ?')->execute([$to, $day, $newPlan, $shop['id']]);
    if ($newPlan !== $shop['plan'] && $method !== 'autopay') $pdo->prepare('DELETE FROM kv WHERE k = ?')->execute(['plan_req_' . $shop['id']]);
    $pdo->prepare("UPDATE payments SET status = 'paid', paid_at = NOW(), rzp_payment_id = ?, period_from = ?, period_to = ?, note = ? WHERE id = ?")
        ->execute([in_array($method, ['razorpay', 'autopay'], true) ? $ref : null, $from, $to, mb_substr($note, 0, 160), $payId]);
    $pdo->commit();
    if ($newPlan !== $shop['plan'] && $method !== 'autopay') autopay_plan_changed((int)$shop['id']);   // paid once for another plan: the old plan's AutoPay stops (the app asks to turn it on again for the new plan)
    admin_log((int)$shop['id'], 'paid', receipt_no($payId) . " $method ₹" . ((int)$pay['amount'] / 100) . " → till $to");
    $how = ['razorpay' => 'online', 'cash' => 'paid to you', 'free' => 'free month', 'autopay' => '🔁 AutoPay'][$method] ?? $method;
    tg_admins("💰 <b>" . h($shop['name']) . "</b> paid <b>₹" . number_format((int)$pay['amount'] / 100) . "</b> ($how)\n"
        . (plans()[$pay['plan']]['name'] ?? $pay['plan']) . " plan · now valid till <b>" . date('d M Y', strtotime($to)) . "</b>" . ($ref && $method !== 'cash' && $method !== 'free' ? "\nRazorpay ID " . h($ref) : ''),
        [[['text' => '🏪 Open shop', 'callback_data' => 'shop:' . $shop['id']]]]);
    return true;
}

/** Admin adds a month by hand (cash/UPI paid straight to the admin, or a free month). */
function add_month_manual(int $shopId, string $method, string $note = ''): array {
    $shop = shop_get($shopId);
    $price = plan_of($shop)['price'];
    $amount = $method === 'free' ? 0 : plan_total_paise($price);   // paid to the admin: price + 18% GST
    db()->prepare("INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status) VALUES (?, ?, ?, ?, ?, 'created')")->execute([$shopId, $shop['plan'], $amount, $method === 'free' ? 0 : plan_gst_paise($price), $method]);
    $pid = (int)db()->lastInsertId();
    mark_paid($pid, '', $amount, $method, $note);
    return shop_get($shopId);
}

/* ---------------- once a day: ask Razorpay about AutoPay shops whose month ends now (no message is sent) ---------------- */
function daily_tick(): void {
    $today = date('Y-m-d');
    if ((int)date('G') < 9) return;
    if ((string)db()->query("SELECT v FROM kv WHERE k = 'daily'")->fetchColumn() === $today) return;   // already done today: a plain read, no write
    $n = db()->prepare("INSERT INTO kv (k, v) VALUES ('daily', ?) ON DUPLICATE KEY UPDATE v = IF(v = VALUES(v), v, VALUES(v))");
    $n->execute([$today]);
    if ($n->rowCount() === 0) return;   // already done today (rowCount 0 = value unchanged)
    foreach (db()->query("SELECT * FROM shops WHERE status = 'active' AND sub_status IN ('on','failed') AND valid_till <= CURDATE() + INTERVAL 1 DAY LIMIT 40")->fetchAll() as $s) autopay_sync($s, 3600);
}
