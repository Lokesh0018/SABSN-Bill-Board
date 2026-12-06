<?php
/**
 * v2.6 → v2.7 for EVERY shop (command line, safe to run again; only ADDS one empty column, never changes old bills):
 *   bills.sl_no — the shop's own serial number typed by the owner (optional), printed in red on the bill
 *   php app/sql/migrate-v24.php
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/license.php';
$pdo = db();
foreach ($pdo->query('SELECT id FROM shops ORDER BY id')->fetchAll(PDO::FETCH_COLUMN) as $id) {
    $p = shop_prefix((int)$id);
    if (!$pdo->query("SHOW TABLES LIKE '{$p}bills'")->fetchColumn()) { echo "shop #$id: no bills table, skipped\n"; continue; }
    $cols = array_column($pdo->query("SHOW COLUMNS FROM `{$p}bills`")->fetchAll(), 'Field');
    if (in_array('sl_no', $cols, true)) { echo "shop #$id: already up to date\n"; continue; }
    $before = (int)$pdo->query("SELECT COUNT(*) FROM `{$p}bills`")->fetchColumn();
    $pdo->exec("ALTER TABLE `{$p}bills` ADD sl_no VARCHAR(20) NOT NULL DEFAULT '' AFTER bill_no");
    $after = (int)$pdo->query("SELECT COUNT(*) FROM `{$p}bills`")->fetchColumn();
    echo "shop #$id: Sl. No. column added (bills before $before, after $after)\n";
}
echo "Done.\n";
