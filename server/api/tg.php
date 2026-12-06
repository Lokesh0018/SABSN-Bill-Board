<?php
/** Telegram → SHM Billing admin bot (webhook). Telegram sends the secret set with setWebhook in a header; anything else is refused. */
declare(strict_types=1);

require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/license.php';
require __DIR__ . '/lib/pay.php';
require __DIR__ . '/lib/bot.php';

security_headers();
header('Content-Type: application/json');
$secret = (string)(cfg()['tg_secret'] ?? '');
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || $secret === '' || !hash_equals($secret, (string)($_SERVER['HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN'] ?? ''))) { http_response_code(403); echo '{"ok":false}'; exit; }
$u = json_decode((string)file_get_contents('php://input', false, null, 0, 200000), true);
echo '{"ok":true}';
if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();   // answer Telegram at once, then do the work
if (is_array($u)) { bot_handle($u); daily_tick(); }
