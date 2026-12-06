<?php
/**
 * v2.5 → v2.6 for EVERY shop (command line, safe to run again; only ADDS empty columns, never changes old bills):
 *   bills.kind (normal / custom) · bills.advance (money paid now on a Custom Bill) · bills.advance_by (Cash / UPI)
 *   php app/sql/migrate-v23.php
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
    if (in_array('kind', $cols, true)) { echo "shop #$id: already up to date\n"; continue; }
    $before = (int)$pdo->query("SELECT COUNT(*) FROM `{$p}bills`")->fetchColumn();
    $pdo->exec("ALTER TABLE `{$p}bills` ADD kind ENUM('normal','custom') NOT NULL DEFAULT 'normal' AFTER paid_by,
                ADD advance DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER kind, ADD advance_by ENUM('','Cash','UPI') NOT NULL DEFAULT '' AFTER advance");
    $after = (int)$pdo->query("SELECT COUNT(*) FROM `{$p}bills`")->fetchColumn();
    echo "shop #$id: Custom Bill columns added (bills before $before, after $after)\n";
}
echo "Done.\n";
