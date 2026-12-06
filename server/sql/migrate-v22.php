<?php
/**
 * v2.1 → v2.2 for EVERY shop (command line, safe to run again; only adds, never changes old bills):
 *   bills: "Pay later" as a way of paying · dues_payments: money received for Pay later bills
 *   shops: first_paid (a new shop is locked until its first payment) · payments: gst_paise (18% GST on plan payments)
 *   php app/sql/migrate-v22.php
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/license.php';
$pdo = db();
$cols = fn(string $t) => array_column($pdo->query("SHOW COLUMNS FROM `$t`")->fetchAll(), 'Field');
if (!in_array('first_paid', $cols('shops'), true)) { $pdo->exec("ALTER TABLE shops ADD first_paid TINYINT(1) NOT NULL DEFAULT 1 AFTER bill_day"); echo "shops: first payment flag added (all old shops = paid)\n"; }
if (!in_array('login_hash', $cols('shop_devices'), true)) { $pdo->exec("ALTER TABLE shop_devices ADD login_hash CHAR(64) NULL AFTER last_used, ADD login_uid INT UNSIGNED NULL AFTER login_hash, ADD login_ver INT UNSIGNED NULL AFTER login_uid"); echo "devices: stay-logged-in token added\n"; }
if (!in_array('gst_paise', $cols('payments'), true)) { $pdo->exec("ALTER TABLE payments ADD gst_paise INT UNSIGNED NOT NULL DEFAULT 0 AFTER amount"); echo "payments: GST column added\n"; }
$sql = (string)file_get_contents(__DIR__ . '/shop-tables.sql');
preg_match('/CREATE TABLE IF NOT EXISTS \{p\}dues_payments \(.*?\) ENGINE=[^;]+;/s', $sql, $m);
if (!$m) exit("dues_payments table not found in shop-tables.sql\n");
foreach ($pdo->query('SELECT id FROM shops ORDER BY id')->fetchAll(PDO::FETCH_COLUMN) as $id) {
    $p = shop_prefix((int)$id); $done = [];
    $type = (string)$pdo->query("SHOW COLUMNS FROM `{$p}bills` LIKE 'paid_by'")->fetch()['Type'];
    if (!str_contains($type, "'Later'")) { $pdo->exec("ALTER TABLE `{$p}bills` MODIFY paid_by ENUM('Cash','UPI','Later') NOT NULL"); $done[] = 'Pay later added'; }
    if (!$pdo->query("SHOW TABLES LIKE '{$p}dues\\_payments'")->fetchColumn()) { $pdo->exec(str_replace('{p}', $p, $m[0])); $done[] = 'dues table made'; }
    echo "shop #$id: " . ($done ? implode(', ', $done) : 'already up to date') . "\n";
}
echo "Done.\n";
