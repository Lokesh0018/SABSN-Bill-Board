<?php
/**
 * Telegram admin bot (@shm_billing_bot) — simple words, few buttons. Only chat IDs in config tg_admin_chats get answers.
 * Bottom keyboard (always there): ➕ New Shop · 🏪 Shops · 💰 Payments · ❓ Help. Typing any other text searches shops.
 */
declare(strict_types=1);

const BOT_PAGE = 10;
const BTN_NEW = '➕ New Shop', BTN_SHOPS = '🏪 Shops', BTN_PAYS = '💰 Payments', BTN_PRICES = '💲 Prices', BTN_HEALTH = '🩺 Health';

function bot_state(int $chat): array {
    $st = db()->prepare('SELECT state, data FROM bot_state WHERE chat_id = ?'); $st->execute([$chat]);
    $r = $st->fetch();
    return $r ? [$r['state'], json_decode($r['data'], true) ?: []] : ['', []];
}
function bot_set(int $chat, string $state, array $data = []): void {
    db()->prepare('INSERT INTO bot_state (chat_id, state, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE state = VALUES(state), data = VALUES(data)')
        ->execute([$chat, $state, json_encode($data, JSON_UNESCAPED_UNICODE)]);
}
/** Edits the message the button was on (keeps the chat tidy), or sends a new one. */
function bot_show(int $chat, ?int $msgId, string $html, array $buttons = []): void {
    $p = ['chat_id' => $chat, 'text' => $html, 'parse_mode' => 'HTML', 'disable_web_page_preview' => true];
    if ($buttons) $p['reply_markup'] = ['inline_keyboard' => $buttons];
    if ($msgId && tg_api('editMessageText', $p + ['message_id' => $msgId])) return;
    tg_api('sendMessage', $p);
}
function bot_keyboard(int $chat, string $html): void {   // the 5 buttons at the bottom of the chat (always one tap away)
    tg_api('sendMessage', ['chat_id' => $chat, 'text' => $html, 'parse_mode' => 'HTML', 'reply_markup' => ['keyboard' => [[['text' => BTN_NEW], ['text' => BTN_SHOPS]], [['text' => BTN_PAYS], ['text' => BTN_PRICES]], [['text' => BTN_HEALTH]]], 'resize_keyboard' => true, 'is_persistent' => true]]);
}
function btn(string $text, string $data): array { return ['text' => $text, 'callback_data' => $data]; }
function dmy_t(?string $ymd): string { return $ymd ? date('d M Y', strtotime($ymd)) : '—'; }
function rs_t(int $paise): string { return '₹' . number_format($paise / 100); }
function plan_btn_text(string $id): string { $p = plans()[$id]; return "{$p['name']} ₹{$p['price']}" . (!empty($p['popular']) ? ' ⭐' : ''); }

/** ✅ paid (more than 7 days left) · ⏰ ends within 7 days · 🔴 not paid (ended) · ⏸ paused */
function shop_mark(array $s): string {
    $st = license_state($s);
    if ($st === 'blocked') return '⏸';
    if ($st === 'new') return '🆕';   // made, waiting for the owner's first payment
    if ($st !== 'active') return '🔴';
    return days_left($s) <= 7 ? '⏰' : '✅';
}
function shop_status_text(array $s): string {
    $d = days_left($s); $st = license_state($s);
    return match (true) {
        $st === 'blocked' => '⏸ Paused by you',
        $st === 'new' => '🆕 New · waiting for the owner to pick a plan and pay',
        $st === 'readonly' => '🔴 Not paid · ended ' . dmy_t($s['valid_till']) . ' · app is read-only',
        $st === 'grace' => '🔴 Not paid · ended ' . dmy_t($s['valid_till']) . ' · ' . (GRACE_DAYS + 1 + $d) . ' extra day(s) left',
        $d <= 7 => '⏰ Ends ' . ($d === 0 ? 'today' : "in $d day" . ($d === 1 ? '' : 's')) . ' · ' . dmy_t($s['valid_till']),
        default => '✅ Paid till ' . dmy_t($s['valid_till']) . " ($d days left)",
    };
}
function shop_line(array $s): string { return shop_mark($s) . ' ' . mb_strimwidth($s['name'], 0, 26, '…') . ' · ' . (license_state($s) === 'new' ? 'not paid yet' : date('d M', strtotime($s['valid_till']))); }
/** what the shop pays for a month, incl. 18% GST, in paise */
function shop_month_paise(array $s): int { return plan_total_paise(plan_of($s)['price']); }

function bot_handle(array $u) {
    $msg = $u['message'] ?? null; $cb = $u['callback_query'] ?? null;
    $chat = (int)($msg['chat']['id'] ?? $cb['message']['chat']['id'] ?? 0);
    $from = (int)($msg['from']['id'] ?? $cb['from']['id'] ?? 0);
    if (!$chat || !in_array($chat, tg_admin_chats(), true) || !in_array($from, tg_admin_chats(), true)) return;   // private bot: only the admin person, in the admin chat
    if ($cb) {
        tg_api('answerCallbackQuery', ['callback_query_id' => $cb['id']]);
        bot_button($chat, (int)$cb['message']['message_id'], (string)($cb['data'] ?? ''));
        return;
    }
    $text = trim((string)($msg['text'] ?? ''));
    if ($text === '') return;
    if (preg_match('#^/(start|menu)\b#i', $text)) { bot_set($chat, ''); bot_keyboard($chat, "👋 <b>SHM Billing admin</b>\nUse the buttons below. To find a shop, just type part of its name."); bot_home($chat, null); return; }
    if ($text === BTN_NEW || preg_match('#^/new\b#i', $text)) { bot_new($chat, null); return; }
    if ($text === BTN_SHOPS || preg_match('#^/shops\b#i', $text)) { bot_set($chat, ''); bot_list($chat, null, 0); return; }
    if ($text === BTN_PAYS || preg_match('#^/(payments|pay|due)\b#i', $text)) { bot_set($chat, ''); bot_payments($chat, null); return; }
    if ($text === BTN_PRICES || preg_match('#^/prices?\b#i', $text)) { bot_set($chat, ''); bot_prices($chat, null); return; }
    if ($text === BTN_HEALTH || preg_match('#^/health\b#i', $text)) { bot_set($chat, ''); bot_health($chat, null); return; }
    if (in_array($text, ['❓ Help', '/help'], true)) { bot_set($chat, ''); bot_keyboard($chat, '👇 Use the buttons below.'); return; }   // old Help button on phones that still show it
    [$state, $data] = bot_state($chat);
    if ($state === 'new_name') { bot_new_name($chat, $text); return; }
    if ($state === 'price') {
        $plan = (string)($data['plan'] ?? ''); $v = preg_replace('/[\s,₹]|rs\.?|\/-/iu', '', $text);
        if (!isset(base_plans()[$plan])) { bot_set($chat, ''); return; }
        if (!ctype_digit((string)$v) || (int)$v < 1 || (int)$v > PRICE_MAX) { tg_send($chat, 'Please send only the price in rupees, from 1 to ' . PRICE_MAX . ' (e.g. 599).', [[btn('✖️ Cancel', 'prices')]]); return; }
        $old = plans()[$plan]['price']; $new = (int)$v;
        $ap = db()->prepare("SELECT COUNT(*) FROM shops WHERE plan = ? AND sub_id IS NOT NULL AND sub_status IN ('on','failed','created')"); $ap->execute([$plan]); $ap = (int)$ap->fetchColumn();
        tg_send($chat, '💲 Change <b>' . plans()[$plan]['name'] . "</b> from ₹$old to <b>₹$new</b> a month?\n\nAll shops see the new price at once. Months already paid stay as they are."
            . ($ap ? "\n⚠️ $ap shop(s) on this plan use AutoPay: it will be stopped and their owners asked to approve ₹$new once." : ''),
            [[btn("✅ Yes, ₹$new", "pok:$plan:$new"), btn('✖️ No', 'prices')]]);
        return;
    }
    if ($state === 'rename') {
        $name = trim((string)preg_replace('/\s+/u', ' ', $text));
        if (mb_strlen($name) < 2 || mb_strlen($name) > 120) { tg_send($chat, 'The name should be 2 to 120 letters. Send it again.'); return; }
        db()->prepare('UPDATE shops SET name = ? WHERE id = ?')->execute([$name, (int)$data['id']]);
        admin_log((int)$data['id'], 'rename', $name); bot_set($chat, '');
        bot_shop($chat, null, (int)$data['id'], '✏️ Name changed.'); return;
    }
    bot_find($chat, $text);   // any other text = search
}

function bot_button(int $chat, int $mid, string $d) {
    $p = explode(':', $d);
    $id = (int)($p[1] ?? 0);
    switch ($p[0]) {
        case 'home': bot_set($chat, ''); bot_home($chat, $mid); return;
        case 'cancel': bot_set($chat, ''); bot_show($chat, $mid, '✖️ Cancelled.'); return;
        case 'new': bot_new($chat, $mid); return;
        case 'np':   // old "pick a plan" button (the owner picks the plan now)
            [$s, $data] = bot_state($chat);
            if ($s !== 'new_plan') { bot_show($chat, $mid, 'This step expired. Tap ➕ New Shop again.'); return; }
            bot_set($chat, '');
            bot_create($chat, $mid, (string)$data['name']);
            return;
        case 'list': bot_list($chat, $mid, $id); return;
        case 'pays': bot_payments($chat, $mid); return;
        case 'xls': bot_excel($chat); return;
        case 'health': bot_health($chat, $mid); return;
        case 'prices': bot_set($chat, ''); bot_prices($chat, $mid); return;
        case 'pset':
            if (!isset(base_plans()[$p[1] ?? ''])) return;
            bot_set($chat, 'price', ['plan' => $p[1]]);
            bot_show($chat, $mid, '💲 Send the new monthly price for <b>' . plans()[$p[1]]['name'] . '</b> (now ₹' . plans()[$p[1]]['price'] . ").\nJust the number, e.g. <code>599</code>", [[btn('✖️ Cancel', 'prices')]]);
            return;
        case 'pok':
            $plan = $p[1] ?? ''; $new = (int)($p[2] ?? 0);
            if (!isset(base_plans()[$plan]) || $new < 1 || $new > PRICE_MAX) return;
            bot_set($chat, '');
            $old = plans()[$plan]['price'];
            if ($old === $new) { bot_prices($chat, $mid, 'Nothing changed: ' . plans()[$plan]['name'] . " is already ₹$new."); return; }
            db()->prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)')->execute(['price_' . $plan, (string)$new]);
            plans(true);
            admin_log(null, 'price', plans()[$plan]['name'] . " ₹$old → ₹$new");
            $test = array_map('intval', array_keys((array)(cfg()['test_price'] ?? [])));
            $n = 0;
            $st = db()->prepare("SELECT id FROM shops WHERE plan = ? AND sub_id IS NOT NULL AND sub_status IN ('on','failed','created')"); $st->execute([$plan]);
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $sid) if (!in_array((int)$sid, $test, true) && autopay_plan_changed((int)$sid, false)) $n++;   // UPI AutoPay is for one amount: those owners approve the new one once
            bot_prices($chat, $mid, '✅ <b>' . plans()[$plan]['name'] . "</b> is now <b>₹$new</b> a month (was ₹$old). Every shop sees it at once; it is used from their next payment."
                . ($n ? "\n🔁 AutoPay stopped for $n shop(s) on this plan: their app asks the owner to turn it on again for ₹$new." : ''));
            return;
        case 'test':
            if (!rzp_ready()) { bot_show($chat, $mid, 'Online payment is not switched on (Razorpay keys missing).'); return; }
            bot_show($chat, $mid, "🧪 <b>₹1 test payment</b>\nI will make a Razorpay page for ₹1. Pay it with any UPI app. When it is paid you get a ✅ message here — that proves Razorpay, the webhook and the server all work. No shop is changed.", [[btn('✅ Make the ₹1 page', 'testok'), btn('✖️ No', 'health')]]);
            return;
        case 'testok':
            $link = rzp_test_link();
            bot_show($chat, $mid, "🧪 Pay ₹1 here (valid 1 hour):\n" . h((string)($link['short_url'] ?? '')) . "\n\nWaiting for Razorpay…");
            return;
    }
    $shop = $id ? shop_get($id) : null;
    if (!$shop) { bot_show($chat, $mid, 'Shop not found.'); return; }
    $name = '<b>' . h($shop['name']) . '</b>';
    $back = [btn('◀️ Back', "shop:$id")];
    switch ($p[0]) {
        case 'shop': bot_shop($chat, $mid, $id); return;
        case 'pay':
            [$from, $to] = next_period($shop);
            bot_show($chat, $mid, "✅ Mark $name as paid?\n\n" . plan_of($shop)['name'] . ' plan · <b>' . rs_t(shop_month_paise($shop)) . "</b> incl. 18% GST (paid to you)\nNew end date: <b>" . dmy_t($to) . '</b>', [[btn('✅ Yes, paid', "payok:$id:" . str_replace('-', '', $shop['valid_till'])), btn('✖️ No', "shop:$id")]]);
            return;
        case 'payok':
            if (($p[2] ?? '') !== str_replace('-', '', $shop['valid_till'])) { bot_shop($chat, $mid, $id, 'ℹ️ Already marked paid (this button was used before).'); return; }
            $s2 = add_month_manual($id, 'cash', 'marked paid in Telegram'); bot_shop($chat, $mid, $id, '✅ Marked paid. Now valid till ' . dmy_t($s2['valid_till']) . '.'); return;
        case 'plan':
            $rows = [];
            foreach (plans() as $pid => $pl) $rows[] = [btn(($pid === $shop['plan'] ? '✔️ ' : '') . plan_btn_text($pid), "setplan:$id:$pid")];
            $rows[] = $back;
            bot_show($chat, $mid, "🔄 Change plan for $name\nNow: <b>" . plan_of($shop)['name'] . "</b>. The new plan works at once. The new price is used from the next payment.", $rows);
            return;
        case 'setplan':
            $np = $p[2] ?? '';
            if (!isset(plans()[$np])) return;
            db()->prepare('UPDATE shops SET plan = ? WHERE id = ?')->execute([$np, $id]);
            if ($np !== $shop['plan']) autopay_plan_changed($id);   // AutoPay was for the old amount
            $out = '';   // every plan has unlimited phones: nobody is logged out
            db()->prepare('DELETE FROM kv WHERE k = ?')->execute(['plan_req_' . $id]);
            admin_log($id, 'plan', $shop['plan'] . ' → ' . $np . (($p[3] ?? '') === 'req' ? ' (owner asked)' : ''));
            bot_shop($chat, $mid, $id, '🔄 Plan is now <b>' . plan_btn_text($np) . '</b> a month.' . $out);
            return;
        case 'planno': db()->prepare('DELETE FROM kv WHERE k = ?')->execute(['plan_req_' . $id]); bot_show($chat, $mid, "OK, plan of $name not changed.", [[btn('🏪 Open shop', "shop:$id")]]); return;
        case 'key':
            $key = key_unlock($shop['key_enc'] ?? null);
            if (!$key) { bot_show($chat, $mid, "🔑 The key of $name was made before keys were saved, so it can't be shown.\nMake a new one? Phones already in use keep working.", [[btn('🔁 Make a new key', "newkeyok:$id")], $back]); return; }
            bot_show($chat, $mid, "🔑 License key of $name:\n\n<code>" . h(key_show($key)) . "</code>\n\nTap the key to copy it. Next message is ready to forward to the owner 👇", [[btn('🔁 Make a new key', "newkey:$id")], $back]);
            tg_send($chat, bot_welcome($shop, $key));
            return;
        case 'newkey': bot_show($chat, $mid, "🔁 Make a new key for $name?\nThe old key stops working on new phones. Phones already in use keep working.", [[btn('✅ Yes, new key', "newkeyok:$id"), btn('✖️ No', "shop:$id")]]); return;
        case 'newkeyok':
            $key = shop_new_key($id);
            bot_show($chat, $mid, "🔑 New license key of $name:\n\n<code>" . h(key_show($key)) . "</code>\n\nTap the key to copy it. Next message is ready to forward 👇", [$back]);
            tg_send($chat, bot_welcome(shop_get($id), $key));
            return;
        case 'dev':
            $devs = db()->prepare('SELECT name, last_used FROM shop_devices WHERE shop_id = ? AND revoked = 0 ORDER BY last_used DESC'); $devs->execute([$id]); $devs = $devs->fetchAll();
            $lines = $devs ? implode("\n", array_map(fn($x) => '📱 ' . h($x['name']) . ' · used ' . date('d M', strtotime((string)$x['last_used'])), $devs)) : 'No phones yet.';
            bot_show($chat, $mid, "📱 Phones of $name: <b>" . count($devs) . "</b> (no limit)\n\n$lines", [[btn('📵 Log out all phones', "devout:$id")], $back]);
            return;
        case 'devout': bot_show($chat, $mid, "📵 Log out every phone of $name?\nEach phone must type the license key again.", [[btn('✅ Yes, log out all', "devoutok:$id"), btn('✖️ No', "dev:$id")]]); return;
        case 'devoutok': $n = db()->prepare('UPDATE shop_devices SET revoked = 1 WHERE shop_id = ? AND revoked = 0'); $n->execute([$id]); admin_log($id, 'devices_reset', $n->rowCount() . ' devices'); bot_shop($chat, $mid, $id, '📵 ' . $n->rowCount() . ' phone(s) logged out.'); return;
        case 'reset': bot_show($chat, $mid, "🔓 Reset the login of $name?\nUse this when the owner forgot the password. All phones are logged out. On the next open the owner sets the mobile number and a new password. Bills and products stay.", [[btn('✅ Yes, reset login', "resetok:$id"), btn('✖️ No', "shop:$id")]]); return;
        case 'resetok':
            $code = (string)random_int(100000, 999999);   // one-time code: only the owner who gets it from you can set the new login
            db()->prepare('UPDATE shops SET pin_reset = 1, reset_code = ? WHERE id = ?')->execute([hash('sha256', 'reset|' . $id . '|' . $code), $id]);
            shop_use($id); try { q("UPDATE {users} SET login_ver = login_ver + 1 WHERE role = 'owner'"); } finally { shop_use(null); }
            admin_log($id, 'login_reset'); bot_shop($chat, $mid, $id, '🔓 Login reset. The owner sets a new password when the app opens.');
            tg_send($chat, "🔓 Reset code for <b>" . h($shop['name']) . "</b>:\n\n<code>$code</code>\n\nSend this to the owner. The app asks for it before a new password can be set. It works once.");
            return;
        case 'pause': bot_show($chat, $mid, "⏸ Pause $name?\nThe app only shows \"call SHM Technologies\". Nothing is deleted.", [[btn('✅ Yes, pause', "pauseok:$id"), btn('✖️ No', "shop:$id")]]); return;
        case 'pauseok': db()->prepare("UPDATE shops SET status = 'blocked' WHERE id = ?")->execute([$id]); admin_log($id, 'block'); bot_shop($chat, $mid, $id, '⏸ Paused.'); return;
        case 'resume': db()->prepare("UPDATE shops SET status = 'active' WHERE id = ?")->execute([$id]); admin_log($id, 'unblock'); bot_shop($chat, $mid, $id, '▶️ Working again.'); return;
        case 'rename': bot_set($chat, 'rename', ['id' => $id]); bot_show($chat, $mid, "✏️ Send the new name for $name.", [[btn('✖️ Cancel', "shop:$id")]]); return;
    }
}

/* ---------------- screens ---------------- */
function bot_home(int $chat, ?int $mid): void {
    $all = db()->query('SELECT * FROM shops')->fetchAll();
    $c = ['✅' => 0, '⏰' => 0, '🔴' => 0, '⏸' => 0, '🆕' => 0];
    foreach ($all as $s) $c[shop_mark($s)]++;
    $got = (int)db()->query("SELECT COALESCE(SUM(amount),0) FROM payments WHERE status = 'paid' AND paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')")->fetchColumn();
    $byId = array_column($all, null, 'id'); $reqs = [];   // owners who asked for another plan (the yes/no message may be far up the chat)
    foreach (db()->query("SELECT k, v FROM kv WHERE k LIKE 'plan\\_req\\_%'")->fetchAll() as $r) { $sid = (int)substr($r['k'], 9); if (isset($byId[$sid])) $reqs[] = [$byId[$sid], explode('|', $r['v'])[0]]; }
    bot_show($chat, $mid, "🏪 <b>" . count($all) . " shops</b>\n✅ Paid " . $c['✅'] . "   ⏰ Ends soon " . $c['⏰'] . "   🔴 Not paid " . $c['🔴'] . ($c['⏸'] ? "   ⏸ Paused " . $c['⏸'] : '') . ($c['🆕'] ? "   🆕 New " . $c['🆕'] : '')
        . "\n💰 Collected this month: <b>" . rs_t($got) . '</b>' . ($reqs ? "\n\n🔄 <b>Plan change asked</b> (" . count($reqs) . ')' : ''),
        array_map(fn($r) => [btn('🔄 ' . mb_strimwidth($r[0]['name'], 0, 22, '…') . ' → ' . (plans()[$r[1]]['name'] ?? $r[1]), 'shop:' . $r[0]['id'])], array_slice($reqs, 0, 6)));
}
/** 🩺 Is everything working? Server, database, Razorpay, both webhooks, the daily message, errors. */
function bot_health(int $chat, ?int $mid): void {
    $c = cfg(); $ok = fn(bool $b) => $b ? '✅' : '❌';
    $l = [];
    $l[] = '✅ Server · PHP ' . PHP_VERSION . ' · ' . date('d M H:i');
    try { $n = (int)db()->query('SELECT COUNT(*) FROM shops')->fetchColumn(); $l[] = "✅ Database · $n shops"; } catch (Throwable $e) { $l[] = '❌ Database: ' . h($e->getMessage()); }
    $l[] = $ok(!empty($c['site_url'])) . ' Site address ' . h((string)($c['site_url'] ?? 'not set'));
    $l[] = $ok(!empty($c['key_secret'])) . ' Key lock (key_secret)' . (empty($c['key_secret']) ? ' — Show Key cannot work' : '');
    if (rzp_ready()) {
        $r = rzp_try('GET', 'orders?count=1');
        $l[] = $ok($r !== null) . ' Razorpay keys · ' . (rzp_test_mode() ? 'TEST mode' : 'LIVE money') . ($r === null ? ' — keys refused or Razorpay down' : '');
    } else $l[] = '❌ Razorpay keys missing (owners cannot pay in the app)';
    $l[] = $ok(!empty($c['rzp_webhook_secret'])) . ' Razorpay webhook secret';
    $last = db()->query("SELECT MAX(paid_at) FROM payments WHERE status = 'paid' AND method IN ('razorpay','autopay')")->fetchColumn();
    $l[] = 'ℹ️ Last online payment: ' . ($last ? date('d M Y H:i', strtotime((string)$last)) : 'none yet');
    $w = tg_api('getWebhookInfo', []);
    $wi = $w['result'] ?? [];
    $l[] = $ok(!empty($wi['url']) && empty($wi['last_error_message'])) . ' Telegram webhook' . (!empty($wi['pending_update_count']) ? ' · ' . (int)$wi['pending_update_count'] . ' waiting' : '')
        . (!empty($wi['last_error_message']) ? ' · last error: ' . h((string)$wi['last_error_message']) : '');
    $d = (string)db()->query("SELECT v FROM kv WHERE k = 'daily'")->fetchColumn();
    $l[] = $ok($d >= date('Y-m-d', strtotime('-1 day'))) . ' Daily AutoPay check last ran: ' . ($d ?: 'never');
    $log = rtrim((string)$c['log_dir'], '/\\') . '/app-' . date('Y-m') . '.log'; $errs = 0;
    if (is_file($log) && filesize($log) < 5000000) foreach (file($log, FILE_IGNORE_NEW_LINES) ?: [] as $x) if (strtotime(substr($x, 1, 25)) > time() - 86400) $errs++;
    $l[] = ($errs ? '⚠️' : '✅') . " Errors in the last 24 hours: $errs";
    $ap = (int)db()->query("SELECT COUNT(*) FROM shops WHERE sub_status = 'failed'")->fetchColumn();
    if ($ap) $l[] = "⚠️ AutoPay failed for $ap shop(s): open 💰 Payments";
    bot_show($chat, $mid, "🩺 <b>Health</b>\n\n" . implode("\n", $l), [[btn('🔄 Check again', 'health'), btn('🧪 ₹1 test payment', 'test')]]);
}
/** 💲 Prices: today's prices, one button per plan, last changes. */
function bot_prices(int $chat, ?int $mid, string $top = ''): void {
    $hist = db()->query("SELECT detail, at FROM admin_log WHERE action = 'price' ORDER BY id DESC LIMIT 5")->fetchAll();
    $t = ($top ? $top . "\n\n" : '') . "💲 <b>Plan prices</b> (a month)\n"
        . implode("\n", array_map(fn($p) => "• {$p['name']}: <b>₹{$p['price']}</b>", plans()))
        . "\n\nShops pay the price + 18% GST. Tap a plan to change its price." . ($hist ? "\n\n🕘 <b>Last changes</b>\n" . implode("\n", array_map(fn($h) => '• ' . date('d M H:i', strtotime((string)$h['at'])) . ' · ' . h((string)$h['detail']), $hist)) : '');
    bot_show($chat, $mid, $t, [array_map(fn($id) => btn(plans()[$id]['name'] . ' ₹' . plans()[$id]['price'], "pset:$id"), array_keys(plans()))]);
}
function bot_new(int $chat, ?int $mid): void {
    bot_set($chat, 'new_name');
    bot_show($chat, $mid, "➕ <b>New shop</b>\n\nWhat is the <b>shop name</b>?", [[btn('✖️ Cancel', 'cancel')]]);
}
function bot_new_name(int $chat, string $text): void {
    $name = trim((string)preg_replace('/\s+/u', ' ', $text));
    if (mb_strlen($name) < 2 || mb_strlen($name) > 120) { tg_send($chat, 'The shop name should be 2 to 120 letters. Send it again.', [[btn('✖️ Cancel', 'cancel')]]); return; }
    foreach (db()->query('SELECT id, name, plan, valid_till, status FROM shops')->fetchAll() as $s) {
        if (name_key($s['name']) !== '' && name_key($s['name']) === name_key($name)) {
            tg_send($chat, "⚠️ <b>" . h($s['name']) . "</b> already exists (" . plan_of($s)['name'] . ', till ' . dmy_t($s['valid_till']) . ").\nSend another name, or open that shop.", [[btn('🏪 Open it', 'shop:' . $s['id'])], [btn('✖️ Cancel', 'cancel')]]);
            return;   // still waiting for a name
        }
    }
    bot_set($chat, '');
    bot_create($chat, null, $name);   // the owner picks the plan in the app
}
function bot_create(int $chat, ?int $mid, string $name): void {
    [$id, $key] = shop_create($name, '', 'standard', date('Y-m-d'), false);   // locked until the owner picks a plan and pays; the month starts that day
    $shop = shop_get($id);
    bot_show($chat, $mid, "✅ <b>" . h($name) . "</b> is ready\n\n🔑 License key:\n<code>" . h(key_show($key)) . "</code>\n\nThe owner types the key, sets the login and <b>picks the plan</b> in the app. The month starts on the day they pay.\n\nTap the key to copy it. Next message is ready to forward to the owner 👇", [[btn('🏪 Open shop', "shop:$id")]]);
    tg_send($chat, bot_welcome($shop, $key));
}
function bot_welcome(array $shop, string $key): string {
    $pl = implode("\n", array_map(fn($p) => "   • {$p['name']} ₹{$p['price']} + 18% GST a month", plans()));
    return "🙏 Welcome, <b>" . h($shop['name']) . "</b>!\n\n🔑 Your license key:\n<code>" . h(key_show($key)) . "</code>\n\n"
        . "1️⃣ Install the billing app\n2️⃣ Type this key\n3️⃣ Set your mobile number + password, address\n4️⃣ Pick your plan and pay — your month starts that day\n$pl\n\n"
        . "Your staff use the same key and the same login.";
}
function bot_list(int $chat, ?int $mid, int $page): void {
    $all = db()->query('SELECT * FROM shops')->fetchAll();
    if (!$all) { bot_show($chat, $mid, "No shops yet. Tap <b>➕ New Shop</b>."); return; }
    usort($all, fn($a, $b) => [array_search(shop_mark($a), ['🔴', '⏰', '🆕', '⏸', '✅']), $a['valid_till']] <=> [array_search(shop_mark($b), ['🔴', '⏰', '🆕', '⏸', '✅']), $b['valid_till']]);   // not paid first
    $total = count($all);
    $page = max(0, min($page, intdiv($total - 1, BOT_PAGE)));
    $b = array_map(fn($s) => [btn(shop_line($s), 'shop:' . $s['id'])], array_slice($all, $page * BOT_PAGE, BOT_PAGE));
    $nav = []; if ($page > 0) $nav[] = btn('◀️ Back', 'list:' . ($page - 1)); if (($page + 1) * BOT_PAGE < $total) $nav[] = btn('More ▶️', 'list:' . ($page + 1));
    if ($nav) $b[] = $nav;
    bot_show($chat, $mid, "🏪 <b>Shops</b> ($total)\n✅ paid · ⏰ ends in 7 days · 🔴 not paid · 🆕 new (not paid yet) · ⏸ paused\nTap a shop. Or type part of a name to search.", $b);
}
function bot_find(int $chat, string $q): void {
    $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $q) . '%';
    $st = db()->prepare('SELECT * FROM shops WHERE name LIKE ? OR owner_phone LIKE ? ORDER BY name LIMIT 20'); $st->execute([$like, $like]);
    $rows = $st->fetchAll();
    if (count($rows) === 1) { bot_shop($chat, null, (int)$rows[0]['id']); return; }
    tg_send($chat, $rows ? '🔎 ' . count($rows) . ' shops match "' . h($q) . '":' : '🔎 No shop matches "' . h($q) . '". Tap <b>🏪 Shops</b> to see all.', array_map(fn($s) => [btn(shop_line($s), 'shop:' . $s['id'])], $rows));
}
function bot_shop(int $chat, ?int $mid, int $id, string $top = ''): void {
    $s = shop_get($id);
    if (!$s) { bot_show($chat, $mid, 'Shop not found.'); return; }
    $p = plan_of($s);
    $dev = (int)db()->query("SELECT COUNT(*) FROM shop_devices WHERE revoked = 0 AND shop_id = $id")->fetchColumn();
    $pays = db()->query("SELECT amount, method, paid_at, period_to FROM payments WHERE shop_id = $id AND status = 'paid' ORDER BY paid_at DESC, id DESC LIMIT 6")->fetchAll();
    $bills = '—'; $mobile = $s['owner_phone'] ?: '';
    try {
        shop_use($id);
        $b = q("SELECT COUNT(*) n, MAX(bill_date) d FROM {bills} WHERE status = 'ok'")->fetch();
        $o = q("SELECT phone FROM {users} WHERE role = 'owner' AND active = 1 LIMIT 1")->fetch();
        $bills = $b['n'] . ($b['d'] ? ' · last ' . date('d M', strtotime($b['d'])) : '');
        if (!$o) $mobile = 'owner has not set up yet';
        elseif ($o['phone']) $mobile = $o['phone'];
    } finally { shop_use(null); }
    $req = db()->prepare('SELECT v FROM kv WHERE k = ?'); $req->execute(['plan_req_' . $id]); $req = (string)($req->fetchColumn() ?: '');
    $how = ['razorpay' => 'online', 'cash' => 'paid to you', 'free' => 'first month', 'autopay' => 'AutoPay'];
    $text = ($top ? $top . "\n\n" : '') . "🏪 <b>" . h($s['name']) . "</b>\n"
        . "📦 {$p['name']} · ₹{$p['price']} + GST = " . rs_t(shop_month_paise($s)) . " a month\n" . shop_status_text($s) . "\n"
        . (['on' => "🔁 AutoPay ON · ₹{$p['price']} every month\n", 'failed' => "⚠️ AutoPay failed — owner must pay\n", 'created' => "🔁 AutoPay: waiting for the owner to approve\n", 'changed' => "🔁 AutoPay stopped (plan changed) — owner asked to turn it on again\n"][$s['sub_status']] ?? "🔁 AutoPay off\n")
        . "📱 Owner mobile: " . h($mobile ?: '—') . "\n📲 Phones: $dev\n🧾 Bills: $bills"
        . ((int)$s['pin_reset'] ? "\n🔓 Login reset is waiting for the owner" : '')
        . ($req ? "\n🔄 Owner asked for: <b>" . h(plans()[explode('|', $req)[0]]['name'] ?? '') . '</b>' : '')
        . "\n\n💰 <b>Payments</b>\n" . ($pays ? implode("\n", array_map(fn($x) => '• ' . date('d M', strtotime((string)$x['paid_at'])) . ' · ' . ((int)$x['amount'] ? rs_t((int)$x['amount']) : '₹0') . ' · ' . ($how[$x['method']] ?? $x['method']) . ' · till ' . date('d M', strtotime((string)$x['period_to'])), $pays)) : 'None yet');
    bot_show($chat, $mid, $text, [
        [btn('✅ Mark Paid', "pay:$id"), btn('🔑 Show Key', "key:$id")],
        [btn('📱 Phones', "dev:$id"), btn('🔓 Reset Login', "reset:$id")],
        [$s['status'] === 'blocked' ? btn('▶️ Resume', "resume:$id") : btn('⏸ Pause', "pause:$id")],
        [btn('◀️ All shops', 'list:0')]]);
}

/** Who paid and who did not — this month. */
function payments_overview(): array {
    $all = db()->query('SELECT * FROM shops ORDER BY name')->fetchAll();
    $paid = db()->query("SELECT p.*, s.name FROM payments p JOIN shops s ON s.id = p.shop_id WHERE p.status = 'paid' AND p.amount > 0 AND p.paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01') ORDER BY p.paid_at DESC")->fetchAll();
    $due = array_values(array_filter($all, fn($s) => shop_mark($s) === '⏰'));
    $quiet = fn($s) => $s['valid_till'] < ymd_add_days(date('Y-m-d'), -QUIET_DAYS);
    $not = array_values(array_filter($all, fn($s) => shop_mark($s) === '🔴' && !$quiet($s)));
    $gone = array_values(array_filter($all, fn($s) => shop_mark($s) === '🔴' && $quiet($s)));
    $new = array_values(array_filter($all, fn($s) => shop_mark($s) === '🆕'));
    $expected = 0; foreach ($all as $s) if ($s['status'] === 'active' && !$quiet($s) && shop_mark($s) !== '🆕') $expected += shop_month_paise($s);   // incl. GST; quiet + new shops are not money to come yet
    return [$all, $paid, $due, $not, $expected, $gone, $new];
}
function bot_payments(int $chat, ?int $mid): void {
    [$all, $paid, $due, $not, $expected, $gone, $new] = payments_overview();
    $cap = fn(array $l, int $n = 15) => implode("\n", array_slice($l, 0, $n)) . (count($l) > $n ? "\n   … and " . (count($l) - $n) . ' more' : '');
    $got = array_sum(array_map(fn($p) => (int)$p['amount'], $paid));
    $how = ['razorpay' => 'online', 'cash' => 'paid to you', 'autopay' => '🔁 AutoPay'];
    $t = "💰 <b>Payments · " . date('F Y') . "</b>\n\n✅ <b>Paid</b> (" . count($paid) . ") — " . rs_t($got) . "\n"
        . ($paid ? implode("\n", array_map(fn($p) => '   ' . h(mb_strimwidth($p['name'], 0, 24, '…')) . ' · ' . rs_t((int)$p['amount']) . ' · ' . date('d M', strtotime($p['paid_at'])) . ' · ' . ($how[$p['method']] ?? $p['method']), array_slice($paid, 0, 15))) . (count($paid) > 15 ? "\n   … and " . (count($paid) - 15) . ' more' : '') : '   none yet')
        . "\n\n⏰ <b>Ends in 7 days</b> (" . count($due) . ") — " . rs_t(array_sum(array_map(fn($s) => shop_month_paise($s), $due))) . "\n"
        . ($due ? $cap(array_map(fn($s) => '   ' . h(mb_strimwidth($s['name'], 0, 24, '…')) . ' · ' . rs_t(shop_month_paise($s)) . ' · ends ' . date('d M', strtotime($s['valid_till'])), $due)) : '   none')
        . "\n\n🔴 <b>Not paid</b> (" . count($not) . ") — " . rs_t(array_sum(array_map(fn($s) => shop_month_paise($s), $not))) . "\n"
        . ($not ? $cap(array_map(fn($s) => '   ' . h(mb_strimwidth($s['name'], 0, 24, '…')) . ' · ' . rs_t(shop_month_paise($s)) . ' · ended ' . date('d M', strtotime($s['valid_till'])) . (license_state($s) === 'readonly' ? ' · read-only' : ''), $not)) : '   none 👍')
        . ($gone ? "\n\n🔕 <b>Not paid for " . QUIET_DAYS . "+ days</b> (" . count($gone) . "): " . h(implode(', ', array_map(fn($s) => mb_strimwidth($s['name'], 0, 20, '…'), array_slice($gone, 0, 10)))) . (count($gone) > 10 ? ' …' : '') : '')
        . ($new ? "\n\n🆕 <b>New, not paid yet</b> (" . count($new) . "): " . h(implode(', ', array_map(fn($s) => mb_strimwidth($s['name'], 0, 20, '…'), array_slice($new, 0, 10)))) . (count($new) > 10 ? ' …' : '') : '')
        . "\n\n🔁 AutoPay on: <b>" . count(array_filter($all, fn($s) => $s['sub_status'] === 'on')) . '</b> of ' . count($all) . ' shops'
        . "\n📈 All active plans: <b>" . rs_t($expected) . "</b> a month · collected this month <b>" . rs_t($got) . '</b>' . ($expected ? ' (' . round($got * 100 / $expected) . '%)' : '');
    $act = array_map(fn($s) => [btn(shop_line($s), 'shop:' . $s['id'])], array_slice(array_merge($not, $due), 0, 8));   // shops to follow up
    $act[] = [btn('📄 Excel file', 'xls')];
    bot_show($chat, $mid, $t, $act);
}
/** Excel (CSV) with every shop and its last payment, sent as a file in the chat. */
function bot_excel(int $chat): void {
    [$all] = payments_overview();
    $rows = [['Shop', 'Plan', 'Price a month', 'Status', 'AutoPay', 'Valid till', 'Owner mobile', 'Last payment date', 'Last payment amount', 'Paid how', 'Paid this month']];
    $how = ['razorpay' => 'Online', 'cash' => 'Paid to admin', 'free' => 'First month', 'autopay' => 'AutoPay'];
    foreach ($all as $s) {
        $lp = db()->query('SELECT amount, method, paid_at FROM payments WHERE status = \'paid\' AND shop_id = ' . (int)$s['id'] . ' ORDER BY paid_at DESC LIMIT 1')->fetch();
        $month = (int)db()->query("SELECT COALESCE(SUM(amount),0) FROM payments WHERE status = 'paid' AND shop_id = " . (int)$s['id'] . " AND paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')")->fetchColumn();
        $st = ['✅' => 'Paid', '⏰' => 'Ends in 7 days', '🔴' => 'Not paid', '⏸' => 'Paused', '🆕' => 'New (not paid yet)'][shop_mark($s)];
        $rows[] = [$s['name'], plan_of($s)['name'], plan_of($s)['price'], $st, ['on' => 'ON', 'failed' => 'FAILED', 'created' => 'waiting', 'changed' => 'stopped (plan changed)'][$s['sub_status']] ?? 'off', $s['valid_till'], $s['owner_phone'], $lp ? substr((string)$lp['paid_at'], 0, 10) : '', $lp ? (int)$lp['amount'] / 100 : '', $lp ? ($how[$lp['method']] ?? $lp['method']) : '', $month / 100];
    }
    $csv = "\xEF\xBB\xBF" . implode("\r\n", array_map(fn($r) => implode(',', array_map('csv_cell', $r)), $rows)) . "\r\n";
    tg_send_file($chat, 'shm-billing-payments-' . date('Y-m-d') . '.csv', $csv, '📄 All shops and payments · ' . date('d M Y') . ' (opens in Excel)');
}
