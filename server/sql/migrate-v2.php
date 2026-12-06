<?php
/**
 * ONE-TIME move from v1 (one shop, tables "bills", "products", …) to v2 (many shops, tables "s1_bills", …).
 * The existing shop becomes shop #1 and gets a license key. Command line only:
 *
 *   php app/sql/migrate-v2.php --plan=advanced --till=2026-12-06 [--key=SHM-XXXX-XXXX-XXXX] [--name="SRI SAI HOME NEEDS"] [--phone=8341651860]
 *
 * Take a database backup first. Running it again does nothing (it stops if shop #1 already exists).
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/license.php';

$o = getopt('', ['plan:', 'till:', 'key:', 'name:', 'phone:']);
$plan = $o['plan'] ?? 'advanced';
$till = $o['till'] ?? add_month(date('Y-m-d'));
if (!isset(plans()[$plan]) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $till)) { fwrite(STDERR, "Bad --plan or --till\n"); exit(1); }
$pdo = db();

// 1. shared tables
$sql = (string)file_get_contents(__DIR__ . '/central.sql');
foreach (array_filter(array_map('trim', preg_split('/;\s*\n/', (string)preg_replace('/^--.*$/m', '', $sql)))) as $stmt) $pdo->exec($stmt);
if ($pdo->query('SELECT COUNT(*) FROM shops')->fetchColumn() > 0) { echo "Already moved (shops table has rows). Nothing done.\n"; exit(0); }

$have = array_map(fn($r) => $r[0], $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_NUM));
if (!in_array('settings', $have, true)) { echo "No v1 tables found. Nothing to move.\n"; exit(0); }

// 2. shop #1 with a license key
$name = $o['name'] ?? (string)$pdo->query('SELECT shop_name FROM settings WHERE id = 1')->fetchColumn();
$key = $o['key'] ?? key_new();
$norm = key_norm($key); if (!$norm) { fwrite(STDERR, "Bad --key\n"); exit(1); }
$key = 'SHM-' . substr($norm, 0, 4) . '-' . substr($norm, 4, 4) . '-' . substr($norm, 8, 4);
$pdo->prepare('INSERT INTO shops (id, name, owner_phone, plan, valid_till, key_hash, key_hint) VALUES (1, ?, ?, ?, ?, ?, ?)')
    ->execute([$name, preg_replace('/\D/', '', $o['phone'] ?? ''), $plan, $till, key_hash($norm), key_hint($key)]);

// 3. its tables get the s1_ prefix (RENAME keeps every row, index and link)
$move = [];
foreach (SHOP_TABLES as $t) if (in_array($t, $have, true)) $move[] = "`$t` TO `s1_$t`";
if (in_array('trusted_devices', $have, true)) $move[] = '`trusted_devices` TO `s1_old_trusted_devices`';
$pdo->exec('RENAME TABLE ' . implode(', ', $move));

// 4. phones already logged in keep working (same device id → old login records still match)
if (in_array('trusted_devices', $have, true))
    // only devices used in the last 30 days, newest first, up to the plan's device limit (v1 made a device for every new browser)
    $pdo->exec('INSERT INTO shop_devices (id, shop_id, token_hash, name, revoked, created_at, last_used) SELECT id, 1, token_hash, name, revoked, created_at, last_used FROM s1_old_trusted_devices
                WHERE revoked = 0 AND last_used > NOW() - INTERVAL 30 DAY ORDER BY last_used DESC LIMIT 9999');   // v2.3: phones are unlimited

// 5. product photos + supplier bill photos into the shop's own folder
$up = dirname(__DIR__) . '/uploads/products'; @mkdir("$up/s1", 0755, true);
$n = 0; foreach (glob("$up/*.jpg") ?: [] as $f) { if (rename($f, "$up/s1/" . basename($f))) $n++; }
$bp = cfg()['data_dir'] . '/bill-photos'; $m = 0;
if (is_dir($bp)) { @mkdir("$bp/s1", 0700, true); foreach (glob("$bp/*.jpg") ?: [] as $f) { if (rename($f, "$bp/s1/" . basename($f))) $m++; } }

admin_log(1, 'migrate_v2', "plan $plan till $till");
echo "Done. Shop #1 = $name\n  Plan: " . plans()[$plan]['name'] . " · valid till $till\n  License key: $key\n  Moved " . count($move) . " tables, $n product photos, $m supplier bill photos.\n";
