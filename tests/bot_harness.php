<?php
/**
 * LOCAL TESTS ONLY (command line). Feeds fake Telegram updates to the admin bot and prints what it would send.
 * Needs 'tg_dry' => true in the local shm-config.php (nothing is sent to Telegram).
 *   php tests/bot_harness.php bot  '<json list of updates>'     → JSON list of {method, text, buttons}
 *   php tests/bot_harness.php call '<php function>' '<json args>' → JSON result (license/pay helpers)
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
$app = dirname(__DIR__) . '/app/api/lib';
require "$app/bootstrap.php"; require "$app/license.php"; require "$app/pay.php"; require "$app/bot.php";
if (empty(cfg()['tg_dry'])) { fwrite(STDERR, "Set 'tg_dry' => true in the local config first.\n"); exit(2); }
$log = cfg()['log_dir'] . '/telegram-dry.log';
@unlink($log);
$mode = $argv[1] ?? '';
if ($mode === 'bot') {
    foreach (json_decode($argv[2], true) as $u) bot_handle($u);
    $out = [];
    foreach (file_exists($log) ? file($log, FILE_IGNORE_NEW_LINES) : [] as $line) {
        [, $method, $json] = explode(' ', $line, 3);
        if ($method === 'answerCallbackQuery') continue;
        $p = json_decode($json, true);
        $btn = [];
        foreach ($p['reply_markup']['inline_keyboard'] ?? [] as $row) foreach ($row as $b) $btn[] = [$b['text'], $b['callback_data']];
        $out[] = ['method' => $method, 'chat' => $p['chat_id'] ?? null, 'text' => $p['text'] ?? '', 'buttons' => $btn];
    }
    echo json_encode($out, JSON_UNESCAPED_UNICODE);
} elseif ($mode === 'call') {
    $fn = $argv[2];
    if (!in_array($fn, ['add_month', 'add_month_day', 'ymd_add_days', 'next_period', 'shop_get', 'mark_paid', 'add_month_manual', 'license_state', 'key_norm', 'shop_new_key'], true)) exit(3);
    $r = $fn(...json_decode($argv[3] ?? '[]', true));
    echo json_encode(['result' => $r, 'telegram' => file_exists($log) ? file($log, FILE_IGNORE_NEW_LINES) : []], JSON_UNESCAPED_UNICODE);
}
