<?php
/** Shop settings (owner) + reports + backup. */
declare(strict_types=1);

function r_settings_save(): never {
    $o = need_owner();
    $b = body();
    $d = [
        'shop_name'    => v_str($b['shop_name'] ?? '', 'Shop name', 120, true),
        'tagline'      => v_str($b['tagline'] ?? '', 'Tagline', 160),
        'bill_header'  => v_str($b['bill_header'] ?? '', 'Top line on the bill', 60),
        'address'      => v_str($b['address'] ?? '', 'Address', 255),
        'phone1'       => v_str($b['phone1'] ?? '', 'Phone 1', 20),
        'phone2'       => v_str($b['phone2'] ?? '', 'Phone 2', 20),
        'gstin'        => v_gstin($b['gstin'] ?? ''),
        'jurisdiction' => v_str($b['jurisdiction'] ?? '', 'Jurisdiction', 80),
        'terms'        => v_text($b['terms'] ?? '', 'Terms', 2000),
        'print_mode'   => in_array($b['print_mode'] ?? '', ['a4', 'rc', 'both'], true) ? $b['print_mode'] : 'a4',
    ];
    $next = v_int($b['next_bill_no'] ?? null, 'Next bill number', 1, 99999999);
    // GST type follows the GSTIN at once: no GSTIN = no GST (plain BILL); a GSTIN = composition unless the owner picked regular
    $scheme = in_array($b['gst_scheme'] ?? '', ['none', 'composition', 'regular'], true) ? $b['gst_scheme'] : null;
    $scheme = $d['gstin'] === '' ? 'none' : ($scheme === null || $scheme === 'none' ? (string)(q('SELECT gst_scheme FROM {settings} WHERE id = 1')->fetchColumn() ?: 'composition') : $scheme);
    if ($scheme === 'none' && $d['gstin'] !== '') $scheme = 'composition';
    $pdo = db(); $pdo->beginTransaction();
    $cur = q('SELECT next_bill_no FROM {settings} WHERE id = 1 FOR UPDATE')->fetchColumn();
    $max = (int)q('SELECT COALESCE(MAX(bill_no), 0) FROM {bills}')->fetchColumn();
    if ($next <= $max) { $pdo->rollBack(); fail("Next bill number must be more than $max (the last bill)."); }
    q('UPDATE {settings} SET shop_name=?, tagline=?, bill_header=?, address=?, phone1=?, phone2=?, gstin=?, jurisdiction=?, terms=?, print_mode=?, next_bill_no=?, gst_scheme=? WHERE id = 1',
      [...array_values($d), $next, $scheme]);
    $pdo->commit();
    audit((int)$o['id'], 'settings_save', $cur != $next ? "next_bill_no {$cur} → {$next}" : '');
    out(['ok' => true, 'settings' => public_settings()]);
}

/** GST on bills: ON/OFF, rate, on top / included. Saved at once; the very next bill uses it, old bills never change. */
function r_settings_bill_gst(): never {
    $o = need_owner(); $b = body();
    $on = ($b['on'] ?? false) === true;
    $rate = number_format((float)str_of((string)($b['rate'] ?? ''), 'GST %'), 2, '.', '');
    if (!in_array($rate, BILL_GST_RATES, true)) fail('Choose a GST % from the list.');
    $mode = (string)($b['mode'] ?? '');
    $sch = q('SELECT gstin, gst_scheme FROM {settings} WHERE id = 1')->fetch();
    if ($on && ($sch['gstin'] === '' || $sch['gst_scheme'] !== 'regular')) fail('GST on bills is only for Regular GST shops. In Settings → Shop profile add your GSTIN and choose "Regular GST" first.', 409);
    if (!in_array($mode, ['add', 'incl'], true)) fail('Choose how GST is applied.');
    $old = q('SELECT bill_gst_on, bill_gst_rate, bill_gst_mode FROM {settings} WHERE id = 1')->fetch();
    q('UPDATE {settings} SET bill_gst_on = ?, bill_gst_rate = ?, bill_gst_mode = ? WHERE id = 1', [$on ? 1 : 0, $rate, $mode]);
    audit((int)$o['id'], 'bill_gst', sprintf('%s %s%% %s -> %s %s%% %s', $old['bill_gst_on'] ? 'ON' : 'OFF', (float)$old['bill_gst_rate'], $old['bill_gst_mode'], $on ? 'ON' : 'OFF', (float)$rate, $mode));
    out(['ok' => true, 'settings' => public_settings()]);
}

/* ---------------- date filters (shared by bills + reports) ---------------- */
function date_range(): array {
    $f = str_of($_GET['f'] ?? 'today', 'Filter');
    $today = date('Y-m-d');
    return match ($f) {
        'today' => [$today, $today],
        'month' => [date('Y-m-01'), $today],
        'last'  => [date('Y-m-01', strtotime('first day of last month')), date('Y-m-t', strtotime('last day of last month'))],
        'all'   => ['2000-01-01', '2999-12-31'],
        'range' => (function () { $a = v_date($_GET['from'] ?? '', 'From date'); $b = v_date($_GET['to'] ?? '', 'To date'); if ($a > $b) fail('From date is after To date'); return [$a, $b]; })(),
        default => fail('Unknown filter'),
    };
}

function r_reports(): never {
    need_owner();
    [$from, $to] = date_range();
    if (($_GET['f'] ?? '') === 'all') {   // "All" = from the first bill to today (keeps the trend chart sensible)
        $first = q("SELECT MIN(bill_date) FROM {bills} WHERE status='ok'")->fetchColumn();
        [$from, $to] = [$first ?: date('Y-m-d'), max(date('Y-m-d'), (string)q("SELECT COALESCE(MAX(bill_date),'') FROM {bills}")->fetchColumn())];
    }
    $R = [$from, $to];
    $summary = function (string $a, string $b): array {
        $r = q("SELECT COUNT(*) bills, COALESCE(SUM(total),0) total, COALESCE(SUM(items_count),0) pcs, COALESCE(MAX(total),0) biggest,
                       COALESCE(SUM(CASE WHEN paid_by='Cash' THEN total WHEN advance_by='Cash' THEN advance END),0) cash, COALESCE(SUM(CASE WHEN paid_by='UPI' THEN total WHEN advance_by='UPI' THEN advance END),0) upi,
                       COALESCE(SUM(CASE WHEN paid_by='Cash' THEN 1 END),0) cash_bills, COALESCE(SUM(CASE WHEN paid_by='UPI' THEN 1 END),0) upi_bills,
                       COALESCE(SUM(CASE WHEN paid_by='Later' THEN total - advance END),0) later, COALESCE(SUM(CASE WHEN paid_by='Later' THEN 1 END),0) later_bills,
                       COUNT(DISTINCT customer_id) customers
                FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ?", [$a, $b])->fetch();
        return array_map(fn($v) => $v + 0, $r);
    };
    $sum = $summary($from, $to);
    $full = has_feature('reports_full');

    // previous period of the same length (for the ▲/▼ change on the cards)
    $len = (int)((strtotime($to) - strtotime($from)) / 86400) + 1;
    $prev = null;
    if (($_GET['f'] ?? '') !== 'all') {
        $pTo = date('Y-m-d', strtotime($from . ' -1 day')); $pFrom = date('Y-m-d', strtotime($from . " -$len days"));
        $prev = $summary($pFrom, $pTo) + ['from' => $pFrom, 'to' => $pTo];
    }

    // trend: every day (empty days = 0) for up to 62 days, otherwise by month
    $byMonth = $len > 62;
    $rows = $byMonth
        ? q("SELECT DATE_FORMAT(bill_date,'%Y-%m') k, SUM(total) t, COUNT(*) n FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY k", $R)->fetchAll()
        : q("SELECT bill_date k, SUM(total) t, COUNT(*) n FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY k", $R)->fetchAll();
    $got = []; foreach ($rows as $r) $got[$r['k']] = [(float)$r['t'], (int)$r['n']];
    $trend = [];
    for ($d = strtotime($from); $d <= strtotime($to); $d = $byMonth ? strtotime(date('Y-m-01', $d) . ' +1 month') : $d + 86400) {
        $k = $byMonth ? date('Y-m', $d) : date('Y-m-d', $d);
        $trend[] = ['k' => $k, 't' => $got[$k][0] ?? 0, 'n' => $got[$k][1] ?? 0];
        if (count($trend) > 400) break;
    }

    if (!$full) out(['from' => $from, 'to' => $to, 'days' => $len, 'by_month' => $byMonth, 'summary' => $sum, 'prev' => $prev, 'trend' => $trend, 'locked' => true]);   // Standard plan: basic numbers only

    $cats = q("SELECT COALESCE(NULLIF(p.category,''),'Other') name, SUM(i.amount) amount, SUM(i.qty) qty
               FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id LEFT JOIN {products} p ON p.id = i.product_id
               WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY name ORDER BY amount DESC", $R)->fetchAll();
    $top = q("SELECT i.name, SUM(i.qty) qty, SUM(i.amount) amount FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id
              WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY i.name ORDER BY amount DESC LIMIT 6", $R)->fetchAll();
    $hours = q("SELECT HOUR(bill_time) h, COUNT(*) n, SUM(total) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY h", $R)->fetchAll();
    $week = q("SELECT DAYOFWEEK(bill_date) w, COUNT(*) n, SUM(total) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY w", $R)->fetchAll();
    $newCust = (int)q("SELECT COUNT(*) FROM (SELECT customer_id FROM {bills} WHERE status='ok' AND customer_id IS NOT NULL
                       GROUP BY customer_id HAVING MIN(bill_date) BETWEEN ? AND ?) x", $R)->fetchColumn();
    $walkin = (int)q("SELECT COUNT(*) FROM {bills} WHERE status='ok' AND customer_phone='' AND bill_date BETWEEN ? AND ?", $R)->fetchColumn();
    $topCust = q("SELECT MAX(customer_name) name, customer_phone phone, COUNT(*) bills, SUM(total) amount FROM {bills}
                  WHERE status='ok' AND customer_phone<>'' AND bill_date BETWEEN ? AND ? GROUP BY customer_phone ORDER BY amount DESC LIMIT 5", $R)->fetchAll();
    $staff = q("SELECT u.name, u.role, COUNT(*) bills, SUM(b.total) amount FROM {bills} b JOIN {users} u ON u.id = b.created_by
                WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY u.id, u.name, u.role ORDER BY amount DESC", $R)->fetchAll();
    $canc = q("SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM {bills} WHERE status='cancelled' AND bill_date BETWEEN ? AND ?", $R)->fetch();
    $big = q("SELECT IF(sl_no <> '', sl_no, CAST(bill_no AS CHAR)) bill_no, customer_name, total FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? ORDER BY total DESC, bill_no LIMIT 1", $R)->fetch() ?: null;
    $best = q("SELECT bill_date d, SUM(total) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY bill_date ORDER BY t DESC LIMIT 1", $R)->fetch() ?: null;

    $num = fn(array $rows, array $ints, array $floats) => array_map(function ($r) use ($ints, $floats) {
        foreach ($ints as $k) $r[$k] = (int)$r[$k]; foreach ($floats as $k) $r[$k] = (float)$r[$k]; return $r; }, $rows);
    out(['from' => $from, 'to' => $to, 'days' => $len, 'by_month' => $byMonth,
         'summary' => $sum, 'prev' => $prev, 'trend' => $trend,
         'cats' => $num($cats, ['qty'], ['amount']), 'top' => $num($top, ['qty'], ['amount']),
         'hours' => $num($hours, ['h', 'n'], ['t']), 'week' => $num($week, ['w', 'n'], ['t']),
         'customers' => ['unique' => $sum['customers'], 'new' => $newCust, 'returning' => max(0, $sum['customers'] - $newCust), 'walkin' => $walkin],
         'top_customers' => $num($topCust, ['bills'], ['amount']), 'staff' => $num($staff, ['bills'], ['amount']),
         'cancelled' => ['n' => (int)$canc['n'], 't' => (float)$canc['t']],
         'biggest' => $big ? ['no' => (string)$big['bill_no'], 'name' => $big['customer_name'], 't' => (float)$big['total']] : null,
         'best_day' => $best ? ['d' => $best['d'], 't' => (float)$best['t']] : null]);
}

function r_backup(): never {
    $o = need_owner();
    audit((int)$o['id'], 'backup');
    $tables = ['settings', 'users', 'products', 'customers', 'bills', 'bill_items', 'purchases', 'gst_filings', 'dues_payments'];
    header('Content-Type: application/sql; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . shop_file_name() . '-Backup-' . date('d-M-Y-His') . '.sql"');
    $pdo = db();
    echo "-- SHM Billing backup " . date('c') . "\n-- Shop #" . shop_id() . " only (tables " . shop_prefix() . "…). Restore: phpMyAdmin → Import\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n";
    $pdo->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, false);   // rows go out one by one
    foreach ($tables as $t) {
        echo "\nDELETE FROM `" . shop_prefix() . "$t`;\n";
        $st = $pdo->query('SELECT * FROM ' . shop_sql('{' . $t . '}'));
        while ($r = $st->fetch()) {
            if ($t === 'users') $r['pin_hash'] = '';   // passwords are never put in a backup file (after a restore: Reset Login)
            $vals = array_map(fn($v) => $v === null ? 'NULL' : $pdo->quote((string)$v), array_values($r));
            echo "INSERT INTO `" . shop_prefix() . "$t` (`" . implode('`,`', array_keys($r)) . "`) VALUES (" . implode(',', $vals) . ");\n";
        }
        $st->closeCursor();
    }
    $pdo->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, true);
    echo "SET FOREIGN_KEY_CHECKS=1;\n";
    exit;
}

/* ---------------- small red numbers on the menu: "something inside needs you" ---------------- */
function r_badges(): never {
    need_owner();
    $shop = current_shop(); $L = license_public($shop, false);
    $seen = (int)(kv_read('dues_seen_' . shop_id()) ?? 0);   // new Pay later customers since the owner last opened Pay later
    $new = array_map('intval', q("SELECT DISTINCT customer_id FROM {bills} WHERE paid_by = 'Later' AND status = 'ok' AND customer_id IS NOT NULL AND id > ?", [$seen])->fetchAll(PDO::FETCH_COLUMN));
    $dues = count(array_filter(dues_by_customer($new), fn($v) => $v > 0));
    $gst = 0;   // composition returns waiting this financial year (same as the GST Home "to do" card)
    $g = gst_settings();
    if (has_feature('gst', $shop) && $g['gst_scheme'] === 'composition') {
        $fy = fy_param();
        foreach ([1, 2, 3, 4] as $qn) { [, $to, , $due] = quarter($fy, $qn); if ($to >= date('Y-m-d')) continue; if (in_array(cmp08_calc($fy, $qn, $g['comp_rate'])['status'], ['due', 'overdue'], true)) $gst++; }
        if (date('Y-m-d') > fy_range($fy)[1] && in_array(gstr4_calc($fy, $g['comp_rate'])['status'], ['due', 'overdue'], true)) $gst++;
    }
    $auto = $shop['sub_status'] === 'on';
    $plan = in_array($L['state'], ['grace', 'readonly'], true) || $shop['sub_status'] === 'failed' || ($L['state'] === 'active' && !$auto && $L['days_left'] <= 7) ? 1 : 0;   // a payment is waiting
    $phones = (int)db()->query('SELECT COUNT(*) FROM shop_devices WHERE revoked = 0 AND shop_id = ' . (int)$shop['id'])->fetchColumn();
    out(['dues' => $dues, 'gst' => $gst, 'plan' => $plan, 'phones' => $phones]);
}
