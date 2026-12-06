<?php
/** Bills: create (atomic numbering, the owner types every price), history, view, cancel, CSV export; customers + Pay later dues. */
declare(strict_types=1);

const MAX_LINES = 200;
const PAY_MODES = ['Cash', 'UPI', 'Later'];   // Later = "Pay later": the customer pays at month end (a due)
const MAX_RATE = 99999999;                    // ₹9,99,999.99 for one piece
const BILL_GST_RATES = ['0.00', '5.00', '12.00', '18.00', '28.00'];

/**
 * GST on one bill, in paise. Each line is taxed on its own and the lines are added up (like a printed tax invoice).
 *  add  → price + GST on top, total rounded to the nearest rupee (the round-off is shown on the bill)
 *  incl → price already contains GST: taxable = price × 100 / (100 + rate)
 *  none → no GST (switch OFF or 0%): Bill of Supply, taxable = price
 * Inter-state (customer GSTIN from another state than the shop's) → IGST, else half CGST + half SGST.
 */
function bill_gst(array $amounts, string $mode, float $rate, bool $inter): array {
    $lines = []; $taxable = 0; $tax = 0;
    foreach ($amounts as $amt) {
        if ($mode === 'add')      { $lt = $amt; $lx = (int)round($amt * $rate / 100); }
        elseif ($mode === 'incl') { $lt = (int)round($amt * 100 / (100 + $rate)); $lx = $amt - $lt; }
        else                      { $lt = $amt; $lx = 0; }
        $lines[] = [$lt, $lx]; $taxable += $lt; $tax += $lx;
    }
    $igst = $inter ? $tax : 0;
    $cgst = $inter ? 0 : intdiv($tax, 2);
    $sgst = $inter ? 0 : $tax - $cgst;
    $gross = $taxable + $tax;
    $total = $mode === 'add' ? (int)(round($gross / 100) * 100) : $gross;
    return ['lines' => $lines, 'taxable' => $taxable, 'cgst' => $cgst, 'sgst' => $sgst, 'igst' => $igst, 'round_off' => $total - $gross, 'total' => $total];
}

/** The shop's own serial number (optional): up to 20 letters / numbers / - / . */
function v_slno(mixed $v): string {
    $v = v_str($v, 'Sl. No.', 20);
    if ($v !== '' && !preg_match('~^[A-Za-z0-9][A-Za-z0-9/.\- ]*$~', $v)) fail('Sl. No.: use only numbers, letters, - or /');
    return $v;
}
function bill_full(int $id): ?array {
    $b = q('SELECT * FROM {bills} WHERE id = ?', [$id])->fetch();
    if (!$b) return null;
    $items = q('SELECT product_id, name, details, hsn, qty, rate, amount, taxable, tax FROM {bill_items} WHERE bill_id = ? ORDER BY sort', [$id])->fetchAll();
    $by = q('SELECT name FROM {users} WHERE id = ?', [(int)$b['created_by']])->fetchColumn();
    return [
        'id' => (int)$b['id'], 'bill_no' => (int)$b['bill_no'], 'sl_no' => (string)($b['sl_no'] ?? ''), 'date' => $b['bill_date'], 'time' => substr((string)$b['bill_time'], 0, 5),
        'customer' => ['name' => $b['customer_name'], 'phone' => $b['customer_phone'], 'gstin' => $b['customer_gstin']],
        'total' => (float)$b['total'],
        'gst' => ['mode' => $b['gst_mode'], 'rate' => (float)$b['gst_rate'], 'taxable' => (float)$b['taxable'], 'cgst' => (float)$b['cgst'], 'sgst' => (float)$b['sgst'],
                  'igst' => (float)$b['igst'], 'tax' => round((float)$b['cgst'] + (float)$b['sgst'] + (float)$b['igst'], 2), 'round_off' => (float)$b['round_off']],
        'items_count' => (int)$b['items_count'], 'paid_by' => $b['paid_by'],
        'kind' => (string)($b['kind'] ?? 'normal'), 'advance' => (float)($b['advance'] ?? 0), 'advance_by' => (string)($b['advance_by'] ?? ''),
        'balance' => ($b['kind'] ?? '') === 'custom' ? round((float)$b['total'] - (float)$b['advance'], 2) : 0.0,
        'status' => $b['status'], 'cancel_reason' => $b['cancel_reason'], 'cancelled_at' => $b['cancelled_at'], 'created_by' => $by ?: '', 'device' => (string)($b['device_name'] ?? ''),
        'items' => array_map(fn($i) => ['name' => $i['name'], 'details' => $i['details'], 'hsn' => $i['hsn'], 'qty' => (int)$i['qty'],
                                        'rate' => (float)$i['rate'], 'amount' => (float)$i['amount'], 'taxable' => (float)$i['taxable'], 'tax' => (float)$i['tax']], $items),
    ];
}

function r_bills_create(): never {
    $u = need_auth();
    $b = body();
    $ref = str_of($b['ref'] ?? '', 'Reference');
    if (!preg_match('/^[a-f0-9]{32}$/', $ref)) fail('Bad request');
    $name = v_str($b['name'] ?? '', 'Customer name', 80);
    $phone = v_phone($b['phone'] ?? '');
    $gstin = v_gstin($b['gstin'] ?? '');
    $sl = v_slno($b['sl_no'] ?? '');
    if ($sl === '') fail('Type the Sl. No. (your bill book number).');
    $paid = $b['paid_by'] ?? '';
    if (!in_array($paid, PAY_MODES, true)) fail('Choose Cash, UPI or Pay later.');
    if (mb_strlen($name) < 2) fail('Type the customer name.');                  // every bill says whom it is for
    if ($phone === '') fail('Type the customer mobile number (10 digits).');
    $items = $b['items'] ?? null;
    if (!is_array($items) || !$items) fail('Add at least one product.');
    if (count($items) > MAX_LINES) fail('Too many items on one bill.');
    $want = []; $asked = [];
    foreach ($items as $it) {
        if (!is_array($it)) fail('Bad request');
        $pid = v_int($it['id'] ?? null, 'Product', 1, PHP_INT_MAX);
        $qty = v_int($it['qty'] ?? null, 'Quantity', 1, 9999);
        if (!isset($it['rate']) || $it['rate'] === '' || $it['rate'] === null) fail('Type the price for every item.');
        $rate = v_money($it['rate'], 'Price');                                        // the owner's price for this bill (no fixed product price)
        if ($rate <= 0) fail('Type the price for every item.');
        if ($rate > MAX_RATE) fail('Price: the amount is too large.');
        $want[$pid] = ($want[$pid] ?? 0) + $qty;
        if ($want[$pid] > 9999) fail('Quantity: please enter a number from 1 to 9999');
        $asked[] = [$pid, $qty, $rate];
    }

    $pdo = db();
    // same click sent twice → return the bill already made
    if ($id = q('SELECT id FROM {bills} WHERE client_ref = ?', [$ref])->fetchColumn()) out(['bill' => bill_full((int)$id), 'repeat' => true]);

    $pdo->beginTransaction();
    try {
        $in = implode(',', array_fill(0, count($want), '?'));
        $rows = q("SELECT id, name, details, hsn, price FROM {products} WHERE active = 1 AND id IN ($in)", array_keys($want))->fetchAll();
        $byId = []; foreach ($rows as $r) $byId[(int)$r['id']] = $r;
        foreach (array_keys($want) as $pid) if (!isset($byId[$pid])) { $pdo->rollBack(); fail('A product on this bill was removed. Please refresh.', 409); }

        $no = (int)q('SELECT next_bill_no FROM {settings} WHERE id = 1 FOR UPDATE')->fetchColumn();
        q('UPDATE {settings} SET next_bill_no = ? WHERE id = 1', [$no + 1]);

        $cid = null;
        if ($phone !== '') {   // always true now: every bill has a mobile number
            q('INSERT INTO {customers} (name, phone, gstin, last_bill_at) VALUES (?, ?, ?, NOW())
               ON DUPLICATE KEY UPDATE name = VALUES(name), gstin = IF(VALUES(gstin) = "", gstin, VALUES(gstin)), last_bill_at = NOW()', [$name, $phone, $gstin]);
            $cid = (int)q('SELECT id FROM {customers} WHERE phone = ?', [$phone])->fetchColumn();
        }
        $pieces = 0; $lines = []; $amounts = [];
        foreach ($asked as [$pid, $qty, $rate]) {   // one line per item, at the price typed on this bill
            $p = $byId[$pid]; $amt = $rate * $qty;
            $pieces += $qty; $amounts[] = $amt;
            $lines[] = [$pid, $p['name'], $p['details'], $p['hsn'], $qty, money($rate), money($amt)];
        }
        // the GST setting is read inside the same transaction, so a bill always uses the setting saved at that moment
        $set = q('SELECT gstin, gst_scheme, bill_gst_on, bill_gst_rate, bill_gst_mode FROM {settings} WHERE id = 1')->fetch();
        $grate = (float)$set['bill_gst_rate'];
        $gmode = ((int)$set['bill_gst_on'] === 1 && $grate > 0 && has_feature('gst_bills') && (string)$set['gstin'] !== '' && $set['gst_scheme'] === 'regular') ? (string)$set['bill_gst_mode'] : 'none';
        $inter = $gstin !== '' && strlen((string)$set['gstin']) === 15 && substr($gstin, 0, 2) !== substr((string)$set['gstin'], 0, 2);
        $g = bill_gst($amounts, $gmode, $grate, $inter);
        $total = $g['total'];
        if ($total > 99_999_999_999) { $pdo->rollBack(); fail('Bill total is too large.'); }
        q('INSERT INTO {bills} (bill_no, sl_no, bill_date, bill_time, customer_id, customer_name, customer_phone, customer_gstin, total, gst_mode, gst_rate, taxable, cgst, sgst, igst, round_off, items_count, paid_by, created_by, device_name, client_ref)
           VALUES (?, ?, CURDATE(), CURTIME(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [$no, $sl, $cid, $name, $phone, $gstin, money($total), $gmode, $gmode === 'none' ? '0.00' : number_format($grate, 2, '.', ''), money($g['taxable']),
           money($g['cgst']), money($g['sgst']), money($g['igst']), money($g['round_off']), $pieces, $paid, (int)$u['id'], mb_substr(device_label(trusted_device_id()), 0, 100), $ref]);
        $bid = (int)$pdo->lastInsertId();
        $st = $pdo->prepare(shop_sql('INSERT INTO {bill_items} (bill_id, product_id, name, details, hsn, qty, rate, amount, taxable, tax, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'));
        foreach ($lines as $k => $l) $st->execute([$bid, ...$l, money($g['lines'][$k][0]), money($g['lines'][$k][1]), $k]);
        $pdo->commit();
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if (($e->errorInfo[1] ?? 0) === 1062 && ($id = q('SELECT id FROM {bills} WHERE client_ref = ?', [$ref])->fetchColumn())) out(['bill' => bill_full((int)$id), 'repeat' => true]);
        throw $e;
    }
    audit((int)$u['id'], 'bill_create', "No.$no ₹" . money($total) . " $paid" . ($gmode !== 'none' ? " GST $grate% $gmode" : ''));
    out(['bill' => bill_full($bid)]);
}

/**
 * Custom Bill: products typed by hand (not from Products), a date (today or earlier), an advance paid now.
 * Saved as a normal bill (same numbering, GST setting, reports) with kind = custom; the balance (total - advance) is owed like Pay later.
 */
function r_bills_custom(): never {
    $u = need_auth();
    $b = body();
    $ref = str_of($b['ref'] ?? '', 'Reference');
    if (!preg_match('/^[a-f0-9]{32}$/', $ref)) fail('Bad request');
    $name = v_str($b['name'] ?? '', 'Customer name', 80);
    $phone = v_phone($b['phone'] ?? '');
    if (mb_strlen($name) < 2) fail('Type the customer name.');
    if ($phone === '') fail('Type the customer mobile number (10 digits).');
    $date = v_date($b['date'] ?? '', 'Date');
    $sl = v_slno($b['sl_no'] ?? '');
    if ($sl === '') fail('Type the Sl. No. (your bill book number).');
    if ($date > date('Y-m-d')) fail('The date cannot be in the future.');
    if ($date < date('Y-m-d', strtotime('-1 year'))) fail('The date can be at most 1 year back.');
    if ($why = gst_period_locked($date)) fail($why, 409);
    $items = $b['items'] ?? null;
    if (!is_array($items) || !$items) fail('Add at least one product.');
    if (count($items) > MAX_LINES) fail('Too many items on one bill.');
    $asked = [];
    foreach ($items as $it) {
        if (!is_array($it)) fail('Bad request');
        $pn = v_str($it['name'] ?? '', 'Product name', 120);
        if ($pn === '') fail('Type the product name.');
        $qty = v_int($it['qty'] ?? null, 'Quantity', 1, 9999);
        if (!isset($it['rate']) || $it['rate'] === '' || $it['rate'] === null) fail("Type the price of \"$pn\".");
        $rate = v_money($it['rate'], 'Price');
        if ($rate <= 0) fail("Type the price of \"$pn\".");
        if ($rate > MAX_RATE) fail('Price: the amount is too large.');
        $asked[] = [$pn, $qty, $rate];
    }
    // advance is optional: empty = ₹0 (the whole total goes to Pay later)
    $adv = (!isset($b['advance']) || $b['advance'] === '' || $b['advance'] === null || (is_string($b['advance']) && preg_match('/^\s*0+(\.0+)?\s*$/', $b['advance'])) || $b['advance'] === 0) ? 0 : v_money($b['advance'], 'Advance');
    if ($adv < 0) fail('Advance: please type a correct amount.');
    $advBy = $adv > 0 ? ($b['advance_by'] ?? '') : '';
    if ($adv > 0 && !in_array($advBy, ['Cash', 'UPI'], true)) fail('Choose how the advance was paid: Cash or UPI.');

    $pdo = db();
    if ($id = q('SELECT id FROM {bills} WHERE client_ref = ?', [$ref])->fetchColumn()) out(['bill' => bill_full((int)$id), 'repeat' => true]);   // same tap sent twice

    $pdo->beginTransaction();
    try {
        $set = q('SELECT gstin, gst_scheme, bill_gst_on, bill_gst_rate, bill_gst_mode FROM {settings} WHERE id = 1')->fetch();
        $grate = (float)$set['bill_gst_rate'];
        $gmode = ((int)$set['bill_gst_on'] === 1 && $grate > 0 && has_feature('gst_bills') && (string)$set['gstin'] !== '' && $set['gst_scheme'] === 'regular') ? (string)$set['bill_gst_mode'] : 'none';
        $amounts = array_map(fn($x) => $x[2] * $x[1], $asked);
        $g = bill_gst($amounts, $gmode, $grate, false);
        $total = $g['total'];
        if ($total > 99_999_999_999) { $pdo->rollBack(); fail('Bill total is too large.'); }
        if ($adv > $total) { $pdo->rollBack(); fail('The advance is more than the bill total (₹' . money($total) . ').'); }

        $no = (int)q('SELECT next_bill_no FROM {settings} WHERE id = 1 FOR UPDATE')->fetchColumn();
        q('UPDATE {settings} SET next_bill_no = ? WHERE id = 1', [$no + 1]);
        q('INSERT INTO {customers} (name, phone, gstin, last_bill_at) VALUES (?, ?, "", NOW())
           ON DUPLICATE KEY UPDATE name = VALUES(name), last_bill_at = NOW()', [$name, $phone]);
        $cid = (int)q('SELECT id FROM {customers} WHERE phone = ?', [$phone])->fetchColumn();
        $pieces = array_sum(array_map(fn($x) => $x[1], $asked));
        q('INSERT INTO {bills} (bill_no, sl_no, bill_date, bill_time, customer_id, customer_name, customer_phone, customer_gstin, total, gst_mode, gst_rate, taxable, cgst, sgst, igst, round_off, items_count, paid_by, kind, advance, advance_by, created_by, device_name, client_ref)
           VALUES (?, ?, ?, CURTIME(), ?, ?, ?, "", ?, ?, ?, ?, ?, ?, ?, ?, ?, "Later", "custom", ?, ?, ?, ?, ?)',
          [$no, $sl, $date, $cid, $name, $phone, money($total), $gmode, $gmode === 'none' ? '0.00' : number_format($grate, 2, '.', ''), money($g['taxable']),
           money($g['cgst']), money($g['sgst']), money($g['igst']), money($g['round_off']), $pieces, money($adv), $advBy, (int)$u['id'], mb_substr(device_label(trusted_device_id()), 0, 100), $ref]);
        $bid = (int)$pdo->lastInsertId();
        $st = $pdo->prepare(shop_sql('INSERT INTO {bill_items} (bill_id, product_id, name, details, hsn, qty, rate, amount, taxable, tax, sort) VALUES (?, NULL, ?, "", "", ?, ?, ?, ?, ?, ?)'));
        foreach ($asked as $k => [$pn, $qty, $rate]) $st->execute([$bid, $pn, $qty, money($rate), money($rate * $qty), money($g['lines'][$k][0]), money($g['lines'][$k][1]), $k]);
        $pdo->commit();
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if (($e->errorInfo[1] ?? 0) === 1062 && ($id = q('SELECT id FROM {bills} WHERE client_ref = ?', [$ref])->fetchColumn())) out(['bill' => bill_full((int)$id), 'repeat' => true]);
        throw $e;
    }
    audit((int)$u['id'], 'bill_custom', "No.$no ₹" . money($total) . " advance ₹" . money($adv) . ($advBy ? " $advBy" : '') . ($date !== date('Y-m-d') ? " date $date" : ''));
    out(['bill' => bill_full($bid)]);
}

function bill_where(): array {
    [$from, $to] = date_range();
    if ((me()['role'] ?? '') !== 'owner') { $from = max($from, date('Y-m-d', strtotime('-6 days'))); if ($to < $from) $to = $from; }   // staff: last 7 days only
    $w = 'bill_date BETWEEN ? AND ?'; $a = [$from, $to];
    $qv = v_str($_GET['q'] ?? '', 'Search', 80);
    if ($qv !== '') {
        $like = '%' . addcslashes($qv, '%_\\') . '%';
        $isNumber = (bool)preg_match('/^[\d\s+\-]+$/', $qv);          // phone search only when the search is just a number
        $digits = $isNumber ? (preg_replace('/\D/', '', $qv) ?? '') : '';
        $w .= ' AND (customer_name LIKE ? OR customer_phone LIKE ? OR sl_no = ?' . (ctype_digit($qv) ? ' OR bill_no = ?' : '') . ')';
        $a[] = $like; $a[] = $digits !== '' ? '%' . $digits . '%' : '~~none~~'; $a[] = $qv;
        if (ctype_digit($qv)) $a[] = (int)$qv;
    }
    return [$w, $a, $from, $to, $qv];
}

function r_bills_list(): never {
    need_auth();
    [$w, $a, $from, $to, $qv] = bill_where();
    $page = v_int($_GET['page'] ?? '1', 'page', 1, 100000);
    $rows = q("SELECT id, bill_no, sl_no, bill_date, bill_time, customer_name, customer_phone, total, items_count, paid_by, kind, advance, status, device_name,
                 (SELECT GROUP_CONCAT(CONCAT(name, IF(qty > 1, CONCAT(' ×', qty), '')) ORDER BY sort SEPARATOR ', ') FROM {bill_items} WHERE bill_id = bills.id) items
               FROM {bills} bills WHERE $w ORDER BY bill_no DESC LIMIT 200 OFFSET " . (($page - 1) * 200), $a)->fetchAll();
    $sum = q("SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN status='ok' THEN total END),0) total,
                     COALESCE(SUM(CASE WHEN status='ok' AND paid_by='Cash' THEN total WHEN status='ok' AND advance_by='Cash' THEN advance END),0) cash,
                     COALESCE(SUM(CASE WHEN status='ok' AND paid_by='UPI' THEN total WHEN status='ok' AND advance_by='UPI' THEN advance END),0) upi,
                     COALESCE(SUM(CASE WHEN status='ok' AND paid_by='Later' THEN total - advance END),0) later,
                     COALESCE(SUM(status='cancelled'),0) cancelled FROM {bills} WHERE $w", $a)->fetch();
    $cust = null;
    $digits = preg_replace('/\D/', '', $qv);
    if (strlen($digits) === 10) {
        $c = q("SELECT COUNT(*) n, MIN(bill_date) since, COALESCE(SUM(CASE WHEN status='ok' THEN total END),0) total, MAX(customer_name) name FROM {bills} WHERE customer_phone = ?", [$digits])->fetch();
        if ((int)$c['n'] > 0) $cust = ['name' => $c['name'], 'phone' => $digits, 'bills' => (int)$c['n'], 'since' => $c['since'], 'total' => (float)$c['total']];
    }
    $owner = me()['role'] === 'owner';
    out(['from' => $from, 'to' => $to, 'page' => $page,
         'summary' => $owner ? ['bills' => (int)$sum['n'], 'total' => (float)$sum['total'], 'cash' => (float)$sum['cash'], 'upi' => (float)$sum['upi'], 'later' => (float)$sum['later'], 'cancelled' => (int)$sum['cancelled']]
                             : ['bills' => (int)$sum['n'], 'total' => null, 'cash' => null, 'upi' => null, 'later' => null, 'cancelled' => (int)$sum['cancelled']],
         'customer' => $owner ? $cust : null,
         'bills' => array_map(fn($r) => ['id' => (int)$r['id'], 'bill_no' => (int)$r['bill_no'], 'sl_no' => (string)$r['sl_no'], 'date' => $r['bill_date'], 'time' => substr((string)$r['bill_time'], 0, 5),
                                         'name' => $r['customer_name'], 'phone' => $r['customer_phone'], 'total' => (float)$r['total'], 'pieces' => (int)$r['items_count'],
                                         'paid_by' => $r['paid_by'], 'kind' => (string)$r['kind'], 'advance' => (float)$r['advance'], 'status' => $r['status'], 'items' => (string)$r['items'], 'device' => (string)$r['device_name']], $rows)]);
}

function r_bills_get(): never {
    need_auth();
    $id = v_int($_GET['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $b = bill_full($id);
    if (!$b) fail('Bill not found.', 404);
    out(['bill' => $b]);
}

function r_bills_cancel(): never {
    $o = need_owner();
    $b = body();
    $id = v_int($b['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $reason = v_str($b['reason'] ?? '', 'Reason', 160);
    if (mb_strlen($reason) < 3) fail('Please write the reason (at least 3 letters).');
    $row = q('SELECT id, pin_hash FROM {users} WHERE id = ?', [(int)$o['id']])->fetch() ?: null;
    if (!is_string($b['password'] ?? null) || !password_ok($row, $b['password'])) { audit((int)$o['id'], 'cancel_pass_fail', "#$id"); pin_guard_fail('cancel bill'); }
    $bd = q('SELECT bill_date FROM {bills} WHERE id = ?', [$id])->fetchColumn();
    if ($bd && ($why = gst_period_locked((string)$bd))) fail($why, 409);
    $n = q("UPDATE {bills} SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ? AND status = 'ok'", [$reason, (int)$o['id'], $id])->rowCount();
    if (!$n) fail('Bill not found or already cancelled.', 409);
    $no = q('SELECT bill_no FROM {bills} WHERE id = ?', [$id])->fetchColumn();
    audit((int)$o['id'], 'bill_cancel', "No.$no: $reason");
    out(['bill' => bill_full($id)]);
}

function r_bills_export(): never {
    $u = need_owner();   // customer list is sensitive: owner only
    [$w, $a, $from, $to] = bill_where();
    $rows = [['Sl. No.', 'Date', 'Time', 'Customer', 'Phone', 'GSTIN', 'Items', 'Pieces', 'Paid by', 'Owner amount (before GST)', 'GST %', 'CGST', 'SGST', 'IGST', 'GST total', 'Round off', 'Total paid', 'Status', 'Cancel reason']];
    $st = q("SELECT b.*, (SELECT GROUP_CONCAT(CONCAT(name, ' x', qty, ' @ ', rate) ORDER BY sort SEPARATOR '; ') FROM {bill_items} WHERE bill_id = b.id) items
             FROM {bills} b WHERE $w ORDER BY bill_no", $a);
    while ($r = $st->fetch()) {
        $rows[] = [($r['sl_no'] ?? '') !== '' ? $r['sl_no'] : $r['bill_no'], date('d-m-Y', strtotime($r['bill_date'])), substr((string)$r['bill_time'], 0, 5), $r['customer_name'], $r['customer_phone'], $r['customer_gstin'],
                   $r['items'], $r['items_count'], ($r['kind'] ?? '') === 'custom' ? 'Custom · advance ' . $r['advance'] . ($r['advance_by'] ? ' ' . $r['advance_by'] : '') . ' · balance ' . money(to_paise($r['total']) - to_paise($r['advance'])) : ($r['paid_by'] === 'Later' ? 'Pay later' : $r['paid_by']), $r['taxable'], $r['gst_mode'] === 'none' ? 'No GST' : (float)$r['gst_rate'] . '%' . ($r['gst_mode'] === 'incl' ? ' (in price)' : ''),
                   $r['cgst'], $r['sgst'], $r['igst'], money(to_paise($r['cgst']) + to_paise($r['sgst']) + to_paise($r['igst'])), $r['round_off'], $r['total'],
                   $r['status'] === 'ok' ? 'OK' : 'Cancelled', $r['cancel_reason'] ?? ''];
    }
    audit((int)$u['id'], 'bills_export', "$from..$to " . (count($rows) - 1) . ' bills');
    send_csv(shop_file_name() . '-Bills-' . date('d-M-Y', strtotime($from)) . '-to-' . date('d-M-Y', strtotime($to)) . '.csv', $rows);
}

function r_customers_lookup(): never {
    need_auth();
    $phone = v_phone($_GET['phone'] ?? '');
    if ($phone === '') out(['customer' => null]);
    $c = q('SELECT name, gstin FROM {customers} WHERE phone = ?', [$phone])->fetch();
    out(['customer' => $c ?: null]);
}

/* ---------------- customers: search by name / mobile ---------------- */
/** Typing "har" in the bill's name box → old customers whose name or mobile matches (newest first), with what they owe. */
function r_customers_search(): never {
    need_auth();
    $qv = v_str($_GET['q'] ?? '', 'Search', 40);
    if (mb_strlen($qv) < 2) out(['customers' => []]);
    $like = '%' . addcslashes($qv, '%_\\') . '%';
    $digits = preg_replace('/\D/', '', $qv) ?? '';
    $rows = q('SELECT id, name, phone, gstin FROM {customers} WHERE phone IS NOT NULL AND (name LIKE ? OR phone LIKE ?)
               ORDER BY (name LIKE ?) DESC, last_bill_at DESC LIMIT 20', [$like, strlen($digits) >= 3 ? '%' . $digits . '%' : '~~none~~', addcslashes($qv, '%_\\') . '%'])->fetchAll();
    $due = dues_by_customer(array_map(fn($r) => (int)$r['id'], $rows));
    out(['customers' => array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'], 'phone' => (string)$r['phone'], 'gstin' => $r['gstin'], 'due' => ($due[(int)$r['id']] ?? 0) / 100], $rows)]);
}

/* ---------------- Pay later (dues) ---------------- */
/** paise each customer still owes: Pay later bills (not cancelled) minus money received. */
function dues_by_customer(?array $ids = null): array {
    if ($ids === []) return [];
    $in = $ids === null ? '' : ' AND customer_id IN (' . implode(',', array_map('intval', $ids)) . ')';
    $out = [];
    foreach (q("SELECT customer_id, SUM(total - advance) t FROM {bills} WHERE paid_by = 'Later' AND status = 'ok' AND customer_id IS NOT NULL$in GROUP BY customer_id")->fetchAll() as $r) $out[(int)$r['customer_id']] = to_paise($r['t']);
    foreach (q("SELECT customer_id, SUM(amount) t FROM {dues_payments} WHERE 1=1$in GROUP BY customer_id")->fetchAll() as $r) $out[(int)$r['customer_id']] = ($out[(int)$r['customer_id']] ?? 0) - to_paise($r['t']);
    return $out;
}
/** Who owes how much (biggest first) + the total. */
function r_dues_list(): never {
    need_owner();
    kv_put('dues_seen_' . shop_id(), (string)(int)q("SELECT COALESCE(MAX(id), 0) FROM {bills} WHERE paid_by = 'Later'")->fetchColumn());   // the red number on Pay later goes away
    $due = array_filter(dues_by_customer(), fn($v) => $v > 0);
    $list = [];
    if ($due) {
        $in = implode(',', array_map('intval', array_keys($due)));
        $info = q("SELECT c.id, c.name, c.phone, (SELECT MIN(bill_date) FROM {bills} WHERE customer_id = c.id AND paid_by = 'Later' AND status = 'ok') since,
                          (SELECT COUNT(*) FROM {bills} WHERE customer_id = c.id AND paid_by = 'Later' AND status = 'ok') bills FROM {customers} c WHERE c.id IN ($in)")->fetchAll();
        foreach ($info as $c) $list[] = ['id' => (int)$c['id'], 'name' => $c['name'], 'phone' => (string)$c['phone'], 'due' => $due[(int)$c['id']] / 100, 'since' => $c['since'], 'bills' => (int)$c['bills']];
        usort($list, fn($a, $b) => $b['due'] <=> $a['due']);
    }
    out(['customers' => $list, 'total' => array_sum($due) / 100, 'shop' => (string)q('SELECT shop_name FROM {settings} WHERE id = 1')->fetchColumn()]);
}
/** One customer: their Pay later bills and the money received. */
function r_dues_customer(): never {
    need_owner();
    $id = v_int($_GET['id'] ?? null, 'Customer', 1, PHP_INT_MAX);
    $c = q('SELECT id, name, phone FROM {customers} WHERE id = ?', [$id])->fetch();
    if (!$c) fail('Customer not found.', 404);
    $bills = q("SELECT id, bill_no, bill_date, total, advance, kind, status, items_count FROM {bills} WHERE customer_id = ? AND paid_by = 'Later' ORDER BY bill_date DESC, bill_no DESC LIMIT 200", [$id])->fetchAll();
    $pays = q('SELECT amount, method, paid_at, note FROM {dues_payments} WHERE customer_id = ? ORDER BY paid_at DESC, id DESC LIMIT 200', [$id])->fetchAll();
    out(['customer' => ['id' => (int)$c['id'], 'name' => $c['name'], 'phone' => (string)$c['phone'], 'due' => (dues_by_customer([$id])[$id] ?? 0) / 100],
         'bills' => array_map(fn($b) => ['id' => (int)$b['id'], 'bill_no' => (int)$b['bill_no'], 'date' => $b['bill_date'], 'total' => (float)$b['total'], 'advance' => (float)$b['advance'], 'kind' => (string)$b['kind'], 'status' => $b['status'], 'pieces' => (int)$b['items_count']], $bills),
         'payments' => array_map(fn($p) => ['amount' => (float)$p['amount'], 'method' => $p['method'], 'at' => (string)$p['paid_at'], 'note' => (string)$p['note']], $pays)]);
}
/** "Received money": full or part of what the customer owes, by Cash or UPI. */
function r_dues_pay(): never {
    $o = need_owner();
    $b = body();
    $id = v_int($b['customer_id'] ?? null, 'Customer', 1, PHP_INT_MAX);
    $amt = v_money($b['amount'] ?? null, 'Amount');
    $method = $b['method'] ?? '';
    if (!in_array($method, ['Cash', 'UPI'], true)) fail('Choose Cash or UPI.');
    $note = v_str($b['note'] ?? '', 'Note', 120);
    if ($amt <= 0) fail('Type the amount received.');
    $pdo = db(); $pdo->beginTransaction();
    $c = q('SELECT id, name FROM {customers} WHERE id = ? FOR UPDATE', [$id])->fetch();
    if (!$c) { $pdo->rollBack(); fail('Customer not found.', 404); }
    $due = dues_by_customer([$id])[$id] ?? 0;
    if ($amt > $due) { $pdo->rollBack(); fail('This is more than the customer owes (₹' . number_format($due / 100, 2) . ').', 409); }
    q('INSERT INTO {dues_payments} (customer_id, amount, method, note, paid_at, created_by) VALUES (?, ?, ?, ?, NOW(), ?)', [$id, money($amt), $method, $note, (int)$o['id']]);
    $pdo->commit();
    audit((int)$o['id'], 'due_received', $c['name'] . ' ₹' . money($amt) . " $method");
    out(['ok' => true, 'due' => ($due - $amt) / 100]);
}
