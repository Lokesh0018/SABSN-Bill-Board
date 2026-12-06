<?php
/**
 * v2.0 → v2.1 for EVERY shop (command line, safe to run again):
 *   users: login mobile + login_ver · bills: which phone made it · settings: GST type 'none' (no GSTIN)
 *   Shops whose owner has no mobile yet are asked once to set mobile + password (the old 6-digit PIN stops working).
 *   php app/sql/migrate-v21.php
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/license.php';
require dirname(__DIR__) . '/api/lib/pay.php';
$resetMsgs = [];
$pdo = db();
$cols = fn(string $t) => array_column($pdo->query("SHOW COLUMNS FROM `$t`")->fetchAll(), 'Field');
$pdo->exec("CREATE TABLE IF NOT EXISTS kv (k VARCHAR(40) NOT NULL PRIMARY KEY, v VARCHAR(200) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
if (!in_array('bill_day', $cols('shops'), true)) { $pdo->exec("ALTER TABLE shops ADD bill_day TINYINT UNSIGNED NULL AFTER extra_devices"); $pdo->exec("UPDATE shops SET bill_day = DAY(valid_till)"); echo "shops: billing day added\n"; }
if (!in_array('reset_code', $cols('shops'), true)) { $pdo->exec("ALTER TABLE shops ADD reset_code CHAR(64) NULL AFTER pin_reset"); echo "shops: reset code column added\n"; }
if (!in_array('key_enc', $cols('shops'), true)) { $pdo->exec("ALTER TABLE shops ADD key_enc VARCHAR(255) NULL AFTER key_hint"); echo "shops: key box added\n"; }
if (!in_array('sub_id', $cols('shops'), true)) { $pdo->exec("ALTER TABLE shops ADD sub_id VARCHAR(40) NULL AFTER key_enc, ADD sub_status VARCHAR(20) NOT NULL DEFAULT '' AFTER sub_id, ADD sub_plan VARCHAR(20) NOT NULL DEFAULT '' AFTER sub_status"); echo "shops: AutoPay columns added\n"; }
$pdo->exec("ALTER TABLE payments MODIFY method ENUM('razorpay','cash','free','autopay') NOT NULL");
if (!in_array('rzp_order_id', $cols('payments'), true)) { $pdo->exec("ALTER TABLE payments ADD rzp_order_id VARCHAR(40) NULL AFTER status, ADD UNIQUE KEY uq_order (rzp_order_id)"); echo "payments: order column added\n"; }
foreach ($pdo->query('SELECT id FROM shops ORDER BY id')->fetchAll(PDO::FETCH_COLUMN) as $id) {
    $p = shop_prefix((int)$id); $done = [];
    if (!in_array('phone', $cols("{$p}users"), true)) { $pdo->exec("ALTER TABLE `{$p}users` ADD phone VARCHAR(10) NOT NULL DEFAULT '' AFTER role, ADD login_ver INT UNSIGNED NOT NULL DEFAULT 0 AFTER phone"); $done[] = 'users'; }
    if (!in_array('device_name', $cols("{$p}bills"), true)) { $pdo->exec("ALTER TABLE `{$p}bills` ADD device_name VARCHAR(100) NOT NULL DEFAULT '' AFTER created_by"); $done[] = 'bills'; }
    $pdo->exec("ALTER TABLE `{$p}settings` MODIFY gst_scheme ENUM('none','composition','regular') NOT NULL DEFAULT 'none'");
    $pdo->exec("UPDATE `{$p}settings` SET gst_scheme = 'none' WHERE gstin = ''");
    $needLogin = (int)$pdo->query("SELECT COUNT(*) FROM `{$p}users` WHERE role = 'owner' AND active = 1 AND phone = ''")->fetchColumn() > 0;
    if ($needLogin && !(int)$pdo->query('SELECT COUNT(*) FROM shops WHERE reset_code IS NOT NULL AND id = ' . (int)$id)->fetchColumn()) {
        $code = (string)random_int(100000, 999999);   // the old owner types this once, then sets mobile + password
        $pdo->prepare('UPDATE shops SET pin_reset = 1, reset_code = ? WHERE id = ?')->execute([hash('sha256', 'reset|' . $id . '|' . $code), $id]);
        $name = (string)$pdo->query('SELECT name FROM shops WHERE id = ' . (int)$id)->fetchColumn();
        $resetMsgs[] = '🔓 <b>' . h($name) . '</b> moved to mobile + password login. Reset code: <code>' . $code . '</code> (send it to the owner, it works once)';
        $done[] = "asks owner for mobile + password · RESET CODE $code";
    }
    echo "shop #$id: " . ($done ? implode(', ', $done) : 'already up to date') . "\n";
}
if ($resetMsgs) tg_admins(implode("\n\n", $resetMsgs));   // the codes also reach the admin on Telegram
echo "Done.\n";
