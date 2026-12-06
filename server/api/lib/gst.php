<?php
/** GST returns for a composition dealer: CMP-08 (quarterly), GSTR-4 (yearly), HSN summary, purchases, CA pack. Owner only. */
declare(strict_types=1);

const COMP_RATES = ['1.00', '5.00', '6.00'];

/* ---------------- periods ---------------- */
/** '2026-27' → ['2026-04-01', '2027-03-31']; default = current financial year. */
function fy_param(): string {
    $fy = str_of($_GET['fy'] ?? '', 'Financial year');
    if ($fy === '') { $y = (int)date('Y'); if ((int)date('n') < 4) $y--; return sprintf('%d-%02d', $y, ($y + 1) % 100); }
    if (!preg_match('/^(20\d\d)-(\d\d)$/', $fy, $m) || ((int)$m[1] + 1) % 100 !== (int)$m[2]) fail('Financial year looks wrong (e.g. 2026-27)');
    return $fy;
}
function fy_range(string $fy): array { $y = (int)substr($fy, 0, 4); return ["$y-04-01", ($y + 1) . '-03-31']; }
/** quarter 1..4 of a financial year → [from, to, label, due] */
function quarter(string $fy, int $q): array {
    $y = (int)substr($fy, 0, 4);
    [$m1, $yy] = [[4, $y], [7, $y], [10, $y], [1, $y + 1]][$q - 1];
    $from = sprintf('%d-%02d-01', $yy, $m1);
    $to = date('Y-m-t', strtotime(sprintf('%d-%02d-01', $yy, $m1 + 2)));
    $label = date('M', strtotime($from)) . '–' . date('M Y', strtotime($to));
    $due = date('Y-m-18', strtotime($to . ' +1 day'));
    return [$from, $to, $label, $due];
}
function q_param(bool $allowYear = false): int {
    $q = $_GET['q'] ?? ($allowYear ? '0' : '1');
    return v_int($q, 'Quarter', $allowYear ? 0 : 1, 4);
}
function fy_list(): array {
    $first = q("SELECT MIN(d) FROM (SELECT MIN(bill_date) d FROM {bills} UNION ALL SELECT MIN(inv_date) FROM {purchases}) x")->fetchColumn() ?: date('Y-m-d');
    $y = (int)substr($first, 0, 4); if ((int)substr($first, 5, 2) < 4) $y--;
    $cy = (int)date('Y'); if ((int)date('n') < 4) $cy--;
    $out = []; for ($i = $cy; $i >= max($y, $cy - 7); $i--) $out[] = sprintf('%d-%02d', $i, ($i + 1) % 100);
    return $out;
}
/** GST state code → name (place of supply comes from the shop's own GSTIN, not a fixed state). */
const GST_STATES = ['01' => 'Jammu and Kashmir', '02' => 'Himachal Pradesh', '03' => 'Punjab', '04' => 'Chandigarh', '05' => 'Uttarakhand', '06' => 'Haryana', '07' => 'Delhi',
    '08' => 'Rajasthan', '09' => 'Uttar Pradesh', '10' => 'Bihar', '11' => 'Sikkim', '12' => 'Arunachal Pradesh', '13' => 'Nagaland', '14' => 'Manipur', '15' => 'Mizoram',
    '16' => 'Tripura', '17' => 'Meghalaya', '18' => 'Assam', '19' => 'West Bengal', '20' => 'Jharkhand', '21' => 'Odisha', '22' => 'Chhattisgarh', '23' => 'Madhya Pradesh',
    '24' => 'Gujarat', '26' => 'Dadra and Nagar Haveli and Daman and Diu', '27' => 'Maharashtra', '29' => 'Karnataka', '30' => 'Goa', '31' => 'Lakshadweep', '32' => 'Kerala',
    '33' => 'Tamil Nadu', '34' => 'Puducherry', '35' => 'Andaman and Nicobar Islands', '36' => 'Telangana', '37' => 'Andhra Pradesh', '38' => 'Ladakh', '97' => 'Other Territory'];
function shop_pos(): string {
    $code = substr((string)q('SELECT gstin FROM {settings} WHERE id = 1')->fetchColumn(), 0, 2);
    return isset(GST_STATES[$code]) ? GST_STATES[$code] . " ($code)" : '';
}
function gst_settings(): array {
    $s = q('SELECT shop_name, address, gstin, gst_scheme, comp_rate FROM {settings} WHERE id = 1')->fetch();
    $s['comp_rate'] = (float)$s['comp_rate'];
    if ($s['gstin'] === '') $s['gst_scheme'] = 'none';
    return $s;
}

/* ---------------- numbers ---------------- */
function sales_in(string $from, string $to): array {
    $r = q("SELECT COUNT(*) n, COALESCE(SUM(taxable),0) t,
                   COALESCE(SUM(CASE WHEN customer_gstin<>'' THEN taxable END),0) b2b, COALESCE(SUM(CASE WHEN customer_gstin<>'' THEN 1 END),0) b2b_n
            FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ?", [$from, $to])->fetch();
    return ['bills' => (int)$r['n'], 'turnover' => to_paise($r['t']), 'b2b' => to_paise($r['b2b']), 'b2b_bills' => (int)$r['b2b_n']];
}
function purchases_in(string $from, string $to): array {
    $sum = fn(string $where) => q("SELECT COUNT(*) n, COALESCE(SUM(taxable),0) tx, COALESCE(SUM(igst),0) i, COALESCE(SUM(cgst),0) c, COALESCE(SUM(sgst),0) s, COALESCE(SUM(total),0) t
                                   FROM {purchases} WHERE inv_date BETWEEN ? AND ? AND $where", [$from, $to])->fetch();
    $fmt = fn($r) => ['n' => (int)$r['n'], 'taxable' => to_paise($r['tx']), 'igst' => to_paise($r['i']), 'cgst' => to_paise($r['c']), 'sgst' => to_paise($r['s']), 'total' => to_paise($r['t'])];
    return ['all' => $fmt($sum('1=1')), 'reg' => $fmt($sum("supplier_gstin<>'' AND rcm=0")), 'reg_rcm' => $fmt($sum("supplier_gstin<>'' AND rcm=1")),
            'unreg' => $fmt($sum("supplier_gstin=''")), 'rcm' => $fmt($sum('rcm=1'))];
}
/** Interest on late GST payment: 18% a year, simple, from the day after the due date (Section 50). Paise. */
function late_interest(int $tax, string $due, ?string $paidOn): int {
    $end = $paidOn ?: date('Y-m-d');
    $days = (int)((strtotime($end) - strtotime($due)) / 86400);
    return ($tax > 0 && $days > 0) ? (int)round($tax * 0.18 * $days / 365) : 0;
}
/** CMP-08 figures for one quarter, all in paise. Rows match FORM GST CMP-08 table 3 (rows 1–5). */
/** Day of the first bill or purchase in the app. Returns before that day were filed outside the app, so they are never shown as overdue. */
function first_record_day(): string {
    static $d = null;
    return $d ??= (string)(q("SELECT LEAST(COALESCE((SELECT MIN(bill_date) FROM {bills}), '9999-12-31'), COALESCE((SELECT MIN(inv_date) FROM {purchases}), '9999-12-31'))")->fetchColumn() ?: '9999-12-31');
}
function cmp08_calc(string $fy, int $q, float $rate): array {
    [$from, $to, $label, $due] = quarter($fy, $q);
    $s = sales_in($from, $to); $p = purchases_in($from, $to);
    $half = (int)round($s['turnover'] * $rate / 200);           // composition tax is split equally: CGST + SGST
    $rcm = $p['rcm'];
    $pay = ['igst' => $rcm['igst'], 'cgst' => $half + $rcm['cgst'], 'sgst' => $half + $rcm['sgst']];
    $pay['total'] = $pay['igst'] + $pay['cgst'] + $pay['sgst'];
    $period = "$fy-Q$q";
    $f = q("SELECT filed_on, arn, amount_paid FROM {gst_filings} WHERE form='CMP-08' AND period=?", [$period])->fetch() ?: null;
    $today = date('Y-m-d');
    $status = $f ? 'filed' : ($to >= $today ? ($from > $today ? 'upcoming' : 'open') : ($to < first_record_day() ? 'before' : ($today <= $due ? 'due' : 'overdue')));
    $interest = late_interest($pay['total'], $due, $f['filed_on'] ?? null);
    $paid = $f ? to_paise($f['amount_paid']) : 0;
    return ['q' => $q, 'period' => $period, 'label' => $label, 'from' => $from, 'to' => $to, 'due' => $due, 'status' => $status,
            'bills' => $s['bills'], 'turnover' => $s['turnover'], 'tax' => ['cgst' => $half, 'sgst' => $half, 'total' => 2 * $half],
            'rcm' => ['value' => $rcm['taxable'], 'igst' => $rcm['igst'], 'cgst' => $rcm['cgst'], 'sgst' => $rcm['sgst']],
            'payable' => $pay, 'interest' => $interest, 'paid' => $paid,
            'filing' => $f ? ['filed_on' => $f['filed_on'], 'arn' => $f['arn'], 'amount_paid' => $paid] : null];
}
/** GST rate of a purchase, snapped to the nearest official slab. */
function purchase_rate(int $taxable, int $tax): float {
    if ($taxable <= 0 || $tax <= 0) return 0.0;
    $r = $tax * 100 / $taxable;
    foreach ([0.25, 1.5, 3, 5, 6, 12, 18, 28, 40] as $slab) if (abs($r - $slab) < 0.3) return (float)$slab;
    return round($r, 2);
}
function gstr4_calc(string $fy, float $rate): array {
    [$from, $to] = fy_range($fy);
    $qs = array_map(fn($q) => cmp08_calc($fy, $q, $rate), [1, 2, 3, 4]);
    $p = purchases_in($from, $to); $s = sales_in($from, $to);
    $f = q("SELECT filed_on, arn, amount_paid FROM {gst_filings} WHERE form='GSTR-4' AND period=?", [$fy])->fetch() ?: null;
    $due = ((int)substr($fy, 0, 4) + 1) . '-06-30';   // GSTR-4: 30 June after the year (Notification 12/2024, from FY 2024-25)
    $today = date('Y-m-d');
    $status = $f ? 'filed' : ($to >= $today ? 'open' : ($to < first_record_day() ? 'before' : ($today <= $due ? 'due' : 'overdue')));
    $sum = fn(string $k, string $t) => array_sum(array_map(fn($x) => $x[$k][$t], $qs));

    // 3(a) aggregate turnover of the previous financial year
    $py = (int)substr($fy, 0, 4) - 1; [$pf, $pt] = fy_range(sprintf('%d-%02d', $py, ($py + 1) % 100));
    $prevTurnover = sales_in($pf, $pt)['turnover'];

    // Table 4: invoice-wise inward supplies (4A registered, 4B registered + reverse charge, 4C unregistered, 4D import of services)
    $inv = ['A' => [], 'B' => [], 'C' => [], 'D' => []];
    $pos = shop_pos();
    foreach (q('SELECT inv_date, supplier, supplier_gstin, inv_no, taxable, igst, cgst, sgst, total, rcm FROM {purchases} WHERE inv_date BETWEEN ? AND ? ORDER BY inv_date, id', [$from, $to])->fetchAll() as $r) {
        $tx = to_paise($r['taxable']); $i = to_paise($r['igst']); $c = to_paise($r['cgst']); $sg = to_paise($r['sgst']);
        $sec = $r['supplier_gstin'] === '' ? 'C' : ($r['rcm'] ? 'B' : 'A');
        $inv[$sec][] = ['gstin' => $r['supplier_gstin'], 'supplier' => $r['supplier'], 'no' => $r['inv_no'], 'date' => $r['inv_date'], 'value' => to_paise($r['total']),
                        'rate' => purchase_rate($tx, $i + $c + $sg), 'taxable' => $tx, 'igst' => $i, 'cgst' => $c, 'sgst' => $sg, 'pos' => $pos];
    }

    // Table 5: summary of CMP-08 for the year (rows 1–4 of the form)
    $t5 = ['outward' => ['value' => $s['turnover'], 'igst' => 0, 'cgst' => $sum('tax', 'cgst'), 'sgst' => $sum('tax', 'sgst')],
           'inward_rcm' => ['value' => $p['rcm']['taxable'], 'igst' => $p['rcm']['igst'], 'cgst' => $p['rcm']['cgst'], 'sgst' => $p['rcm']['sgst']],
           'interest' => array_sum(array_map(fn($x) => $x['interest'], $qs))];
    $t5['tax'] = ['igst' => $t5['outward']['igst'] + $t5['inward_rcm']['igst'], 'cgst' => $t5['outward']['cgst'] + $t5['inward_rcm']['cgst'], 'sgst' => $t5['outward']['sgst'] + $t5['inward_rcm']['sgst']];

    // Table 6: rate-wise outward (composition rate) and inward reverse-charge supplies
    $t6 = [['type' => 'Outward', 'rate' => $rate, 'value' => $s['turnover'], 'igst' => 0, 'cgst' => $t5['outward']['cgst'], 'sgst' => $t5['outward']['sgst']]];
    $byRate = [];
    foreach ($inv['B'] as $r) { $k = (string)$r['rate']; $byRate[$k] ??= ['type' => 'Inward (reverse charge)', 'rate' => $r['rate'], 'value' => 0, 'igst' => 0, 'cgst' => 0, 'sgst' => 0];
        foreach (['igst', 'cgst', 'sgst'] as $t) $byRate[$k][$t] += $r[$t]; $byRate[$k]['value'] += $r['taxable']; }
    $t6 = array_merge($t6, array_values($byRate));

    // Table 8: per tax type – payable (table 6) vs paid through CMP-08 (quarters marked filed), interest, late fee
    $paidT = ['igst' => 0, 'cgst' => 0, 'sgst' => 0];
    foreach ($qs as $x) if ($x['filing']) foreach ($paidT as $t => $_) $paidT[$t] += $x['payable'][$t];
    $lateDays = $f ? max(0, (int)((strtotime($f['filed_on']) - strtotime($due)) / 86400)) : max(0, (int)((strtotime($today) - strtotime($due)) / 86400));
    $totalTax = array_sum(array_map(fn($r) => $r['igst'] + $r['cgst'] + $r['sgst'], $t6));
    $lateFee = min($lateDays * 5000, $totalTax > 0 ? 200000 : 50000);   // ₹50/day (₹25 CGST + ₹25 SGST), max ₹2,000 (₹500 if no tax) – Notification 07/2023
    $t8 = [];
    foreach (['igst' => 'Integrated tax', 'cgst' => 'Central tax', 'sgst' => 'State/UT tax', 'cess' => 'Cess'] as $t => $label) {
        $payable = $t === 'cess' ? 0 : array_sum(array_map(fn($r) => $r[$t], $t6));
        $paid = $t === 'cess' ? 0 : $paidT[$t];
        $t8[] = ['type' => $label, 'payable' => $payable, 'paid' => $paid, 'balance' => max(0, $payable - $paid),
                 'interest' => $t === 'cgst' || $t === 'sgst' ? (int)round($t5['interest'] / 2) : 0,
                 'late_fee' => $t === 'cgst' || $t === 'sgst' ? intdiv($lateFee, 2) : 0];
    }
    $payableAll = array_sum(array_column($t8, 'payable')); $paidAll = array_sum(array_column($t8, 'paid'));
    return ['fy' => $fy, 'from' => $from, 'to' => $to, 'due' => $due, 'status' => $status,
            'filing' => $f ? ['filed_on' => $f['filed_on'], 'arn' => $f['arn'], 'amount_paid' => to_paise($f['amount_paid'])] : null,
            't3a' => $prevTurnover,
            't4' => ['A' => $p['reg'], 'B' => $p['reg_rcm'], 'C' => $p['unreg'], 'D' => ['n' => 0, 'taxable' => 0, 'igst' => 0, 'cgst' => 0, 'sgst' => 0, 'total' => 0]],
            't4_invoices' => $inv,
            't5' => $t5,
            't5_quarters' => array_map(fn($x) => ['q' => $x['q'], 'label' => $x['label'], 'turnover' => $x['turnover'], 'rcm' => $x['rcm']['value'], 'payable' => $x['payable'], 'status' => $x['status'], 'interest' => $x['interest']], $qs),
            't6' => $t6, 't7' => [], 't8' => $t8,
            't8_total' => ['payable' => $payableAll, 'paid' => $paidAll, 'balance' => max(0, $payableAll - $paidAll), 'late_fee' => $lateFee, 'interest' => $t5['interest']],
            'turnover' => $s['turnover'], 'bills' => $s['bills'], 'purchases' => $p['all']];
}
/** Composition limit for goods traders in a normal state such as Andhra Pradesh: ₹1.5 crore aggregate turnover in a year. */
const COMP_LIMIT_PAISE = 1500000000;
function hsn_calc(string $from, string $to): array {
    $rows = q("SELECT COALESCE(NULLIF(i.hsn,''),'—') hsn, SUM(i.qty) qty, SUM(i.taxable) amount, SUM(i.tax) tax, COUNT(DISTINCT i.bill_id) bills
               FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ?
               GROUP BY hsn ORDER BY amount DESC", [$from, $to])->fetchAll();
    $names = [];   // top 3 different products per HSN, biggest first
    foreach (q("SELECT COALESCE(NULLIF(i.hsn,''),'—') hsn, i.name, SUM(i.amount) a FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id
                WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY hsn, i.name ORDER BY a DESC", [$from, $to])->fetchAll() as $n)
        if (count($names[$n['hsn']] ?? []) < 3) $names[$n['hsn']][] = $n['name'];
    foreach ($rows as &$r) $r['names'] = implode("\n", $names[$r['hsn']] ?? []);
    unset($r);
    $b2b = q("SELECT IF(sl_no <> '', sl_no, CAST(bill_no AS CHAR)) bill_no, bill_date, customer_name, customer_gstin, total FROM {bills}
              WHERE status='ok' AND customer_gstin<>'' AND bill_date BETWEEN ? AND ? ORDER BY bill_date, id LIMIT 500", [$from, $to])->fetchAll();
    $s = sales_in($from, $to);
    return ['rows' => array_map(fn($r) => ['hsn' => $r['hsn'], 'qty' => (int)$r['qty'], 'amount' => to_paise($r['amount']), 'tax' => to_paise($r['tax']), 'bills' => (int)$r['bills'],
                                          'names' => array_values(array_filter(explode("\n", (string)$r['names'])))], $rows),
            'b2b' => array_map(fn($r) => ['no' => (string)$r['bill_no'], 'date' => $r['bill_date'], 'name' => $r['customer_name'], 'gstin' => $r['customer_gstin'], 'total' => to_paise($r['total'])], $b2b),
            'totals' => ['turnover' => $s['turnover'], 'bills' => $s['bills'], 'b2b' => $s['b2b'], 'b2b_bills' => $s['b2b_bills'], 'b2c' => $s['turnover'] - $s['b2b'], 'b2c_bills' => $s['bills'] - $s['b2b_bills']]];
}
function period_of(string $fy, int $q): array { if ($q === 0) { [$a, $b] = fy_range($fy); return [$a, $b, "FY $fy"]; } [$a, $b, $l] = quarter($fy, $q); return [$a, $b, "Q$q · $l"]; }

/** Once a quarter's CMP-08 (or the year's GSTR-4) is marked filed, its bills and purchases are frozen, so the app always matches what was filed. */
function gst_period_locked(string $date): ?string {
    $y = (int)substr($date, 0, 4); $m = (int)substr($date, 5, 2); if ($m < 4) $y--;
    $fy = sprintf('%d-%02d', $y, ($y + 1) % 100); $q = intdiv(($m + 8) % 12, 3) + 1;
    if (q("SELECT 1 FROM {gst_filings} WHERE form='GSTR-4' AND period=?", [$fy])->fetchColumn()) return "GSTR-4 for FY $fy is already marked filed. Undo \"filed\" in the GST section first.";
    if (q("SELECT 1 FROM {gst_filings} WHERE form='CMP-08' AND period=?", ["$fy-Q$q"])->fetchColumn()) return "CMP-08 for Q$q of FY $fy is already marked filed. Undo \"filed\" in the GST section first.";
    return null;
}

/* ---------------- routes ---------------- */
/** Where the money went, month by month: what customers paid, GST collected on bills (government's), and the owner's money. */
function gst_split(string $from, string $to): array {
    $rows = q("SELECT DATE_FORMAT(bill_date, '%Y-%m') m, COUNT(*) n, SUM(gst_mode <> 'none') ng, SUM(total) paid, SUM(taxable) own, SUM(cgst) c, SUM(sgst) s, SUM(igst) i, SUM(round_off) ro
               FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY m ORDER BY m", [$from, $to])->fetchAll();
    $out = []; $tot = ['bills' => 0, 'gst_bills' => 0, 'paid' => 0, 'owner' => 0, 'cgst' => 0, 'sgst' => 0, 'igst' => 0, 'gst' => 0];
    foreach ($rows as $r) {
        $c = to_paise($r['c']); $s = to_paise($r['s']); $i = to_paise($r['i']);
        $row = ['month' => $r['m'], 'bills' => (int)$r['n'], 'gst_bills' => (int)$r['ng'], 'paid' => to_paise($r['paid']),
                'owner' => to_paise($r['own']) + to_paise($r['ro']), 'cgst' => $c, 'sgst' => $s, 'igst' => $i, 'gst' => $c + $s + $i];
        foreach ($tot as $k => $_) $tot[$k] += $row[$k];
        $out[] = $row;
    }
    return ['months' => $out, 'total' => $tot];
}
function r_gst_split(): never {
    need_owner(); $fy = fy_param(); [$a, $b, $l] = period_of($fy, q_param(true));
    out(['fy' => $fy, 'label' => $l, 'from' => $a, 'to' => $b] + gst_split($a, $b));
}
function r_gst_overview(): never {
    need_owner(); $fy = fy_param(); $g = gst_settings();
    $qs = array_map(fn($q) => cmp08_calc($fy, $q, $g['comp_rate']), [1, 2, 3, 4]);
    $y = gstr4_calc($fy, $g['comp_rate']);
    [$fa, $fb] = fy_range($fy);
    out(['fy' => $fy, 'fys' => fy_list(), 'settings' => $g, 'today' => date('Y-m-d'), 'quarters' => $qs, 'limit' => COMP_LIMIT_PAISE, 'split' => gst_split($fa, $fb),
         'annual' => ['due' => $y['due'], 'status' => $y['status'], 'filing' => $y['filing'], 'turnover' => $y['turnover'], 'bills' => $y['bills'],
                      'tax' => $y['t8_total']['payable'], 'paid' => $y['t8_total']['paid'], 'late_fee' => $y['t8_total']['late_fee'], 'purchases' => $y['purchases'], 'prev_turnover' => $y['t3a']]]);
}
function r_gst_cmp08(): never { need_owner(); $fy = fy_param(); $g = gst_settings(); out(['fy' => $fy, 'settings' => $g] + cmp08_calc($fy, q_param(), $g['comp_rate'])); }
function r_gst_gstr4(): never { need_owner(); $fy = fy_param(); $g = gst_settings(); out(['settings' => $g] + gstr4_calc($fy, $g['comp_rate'])); }
function r_gst_hsn(): never { need_owner(); $fy = fy_param(); [$a, $b, $l] = period_of($fy, q_param(true)); out(['fy' => $fy, 'from' => $a, 'to' => $b, 'label' => $l] + hsn_calc($a, $b)); }

function r_gst_settings(): never {
    $o = need_owner(); $b = body();
    $rate = number_format((float)str_of($b['comp_rate'] ?? '', 'Rate'), 2, '.', '');
    if (!in_array($rate, COMP_RATES, true)) fail('Choose a composition rate from the list.');
    q('UPDATE {settings} SET comp_rate = ? WHERE id = 1', [$rate]);
    audit((int)$o['id'], 'gst_rate', $rate . '%');
    out(['ok' => true, 'settings' => gst_settings()]);
}
function r_gst_filed(): never {
    $o = need_owner(); $b = body();
    $form = str_of($b['form'] ?? '', 'Form'); $period = str_of($b['period'] ?? '', 'Period');
    if (!(($form === 'CMP-08' && preg_match('/^20\d\d-\d\d-Q[1-4]$/', $period)) || ($form === 'GSTR-4' && preg_match('/^20\d\d-\d\d$/', $period)))) fail('Unknown return.');
    $on = v_date($b['filed_on'] ?? '', 'Filed on');
    if ($on > date('Y-m-d')) fail('Filed-on date cannot be in the future.');
    $arn = strtoupper(preg_replace('/\s/', '', str_of($b['arn'] ?? '', 'ARN')) ?? '');
    if ($arn !== '' && !preg_match('/^[A-Z0-9]{10,20}$/', $arn)) fail('ARN looks wrong (10–20 letters/numbers, e.g. AA370926123456X).');
    $paid = ($b['amount_paid'] ?? '') === '' || ($b['amount_paid'] ?? null) === 0 || ($b['amount_paid'] ?? null) === '0' ? 0 : v_money($b['amount_paid'], 'Amount paid');
    q('INSERT INTO {gst_filings} (form, period, filed_on, arn, amount_paid, created_by) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE filed_on = VALUES(filed_on), arn = VALUES(arn), amount_paid = VALUES(amount_paid)', [$form, $period, $on, $arn, money($paid), (int)$o['id']]);
    audit((int)$o['id'], 'gst_filed', "$form $period $arn");
    out(['ok' => true]);
}
function r_gst_unfile(): never {
    $o = need_owner(); $b = body();
    $form = str_of($b['form'] ?? '', 'Form'); $period = str_of($b['period'] ?? '', 'Period');
    if (!in_array($form, ['CMP-08', 'GSTR-4'], true) || !preg_match('/^20\d\d-\d\d(-Q[1-4])?$/', $period)) fail('Unknown return.');
    q('DELETE FROM {gst_filings} WHERE form = ? AND period = ?', [$form, $period]);
    audit((int)$o['id'], 'gst_unfile', "$form $period");
    out(['ok' => true]);
}

function r_purchases_list(): never {
    need_owner(); $fy = fy_param(); [$a, $b, $l] = period_of($fy, q_param(true));
    $rows = q('SELECT id, inv_date, supplier, supplier_gstin, inv_no, taxable, cgst, sgst, igst, total, rcm, note, photo FROM {purchases}
               WHERE inv_date BETWEEN ? AND ? ORDER BY inv_date DESC, id DESC LIMIT 2000', [$a, $b])->fetchAll();
    $p = purchases_in($a, $b);
    out(['fy' => $fy, 'label' => $l, 'from' => $a, 'to' => $b, 'totals' => $p['all'],
         'rows' => array_map(fn($r) => ['id' => (int)$r['id'], 'date' => $r['inv_date'], 'supplier' => $r['supplier'], 'gstin' => $r['supplier_gstin'], 'inv_no' => $r['inv_no'],
                                       'taxable' => to_paise($r['taxable']), 'cgst' => to_paise($r['cgst']), 'sgst' => to_paise($r['sgst']), 'igst' => to_paise($r['igst']),
                                       'total' => to_paise($r['total']), 'rcm' => (bool)$r['rcm'], 'note' => $r['note'], 'photo' => (bool)$r['photo']], $rows)]);
}
function bill_photo_dir(): string { $d = cfg()['data_dir'] . '/bill-photos/s' . (int)shop_id(); if (!is_dir($d)) @mkdir($d, 0700, true); return $d; }
function r_purchases_photo_upload(): never {
    $o = need_owner();
    $id = v_int($_POST['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $r = q('SELECT inv_date, photo FROM {purchases} WHERE id = ?', [$id])->fetch();
    if (!$r) fail('Purchase not found.', 404);
    if ($why = gst_period_locked((string)$r['inv_date'])) fail($why, 409);
    $tmp = save_photo(uploaded($_FILES['file'] ?? []), bill_photo_dir(), 1600);
    $name = bin2hex(random_bytes(16)) . '.jpg'; rename(bill_photo_dir() . '/' . $tmp, bill_photo_dir() . '/' . $name);
    q('UPDATE {purchases} SET photo = ? WHERE id = ?', [$name, $id]);
    if ($r['photo'] && preg_match('/^[a-f0-9]{32}\.jpg$/', $r['photo'])) @unlink(bill_photo_dir() . '/' . $r['photo']);
    audit((int)$o['id'], 'purchase_photo', "#$id");
    out(['ok' => true]);
}
function r_purchases_photo_view(): never {
    need_owner();
    $id = v_int($_GET['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $p = q('SELECT photo FROM {purchases} WHERE id = ?', [$id])->fetchColumn();
    if (!$p || !preg_match('/^[a-f0-9]{32}\.jpg$/', (string)$p) || !is_file(bill_photo_dir() . '/' . $p)) fail('No photo for this bill.', 404);
    header('Content-Type: image/jpeg'); header('Content-Length: ' . filesize(bill_photo_dir() . '/' . $p)); header('Cache-Control: private, no-store');
    readfile(bill_photo_dir() . '/' . $p); exit;
}
function money0(mixed $v, string $field): int { if ($v === null || $v === '' || $v === 0 || $v === '0') return 0; return v_money($v, $field); }
function r_purchases_save(): never {
    $o = need_owner(); $b = body();
    $id = isset($b['id']) && $b['id'] !== null && $b['id'] !== '' ? v_int($b['id'], 'id', 1, PHP_INT_MAX) : null;
    $date = v_date($b['date'] ?? '', 'Invoice date');
    if ($date > date('Y-m-d')) fail('Invoice date cannot be in the future.');
    $sup = v_str($b['supplier'] ?? '', 'Supplier name', 120, true);
    $gstin = v_gstin($b['gstin'] ?? '');
    $inv = v_str($b['inv_no'] ?? '', 'Invoice number', 40, true);
    $tx = v_money($b['taxable'] ?? null, 'Taxable value');
    [$c, $s, $i] = [money0($b['cgst'] ?? 0, 'CGST'), money0($b['sgst'] ?? 0, 'SGST'), money0($b['igst'] ?? 0, 'IGST')];
    if ($i > 0 && ($c > 0 || $s > 0)) fail('Use either IGST (other state) or CGST + SGST (same state), not both.');
    if ($c + $s + $i > $tx) fail('Tax cannot be more than the taxable value.');
    $rcm = !empty($b['rcm']) ? 1 : 0;
    $note = v_str($b['note'] ?? '', 'Note', 160);
    if ($why = gst_period_locked($date)) fail($why, 409);
    if ($id && ($old = q('SELECT inv_date FROM {purchases} WHERE id = ?', [$id])->fetchColumn()) && ($why = gst_period_locked((string)$old))) fail($why, 409);
    $dup = q('SELECT id FROM {purchases} WHERE supplier = ? AND inv_no = ? AND id <> ?', [$sup, $inv, $id ?? 0])->fetchColumn();
    if ($dup) fail("Invoice $inv from $sup is already entered.", 409);
    $vals = [$date, $sup, $gstin, $inv, money($tx), money($c), money($s), money($i), money($tx + $c + $s + $i), $rcm, $note];
    if ($id) {
        if (!q('SELECT id FROM {purchases} WHERE id = ?', [$id])->fetchColumn()) fail('Purchase not found.', 404);
        q('UPDATE {purchases} SET inv_date=?, supplier=?, supplier_gstin=?, inv_no=?, taxable=?, cgst=?, sgst=?, igst=?, total=?, rcm=?, note=? WHERE id = ?', [...$vals, $id]);
        audit((int)$o['id'], 'purchase_edit', "#$id $sup $inv");
    } else {
        q('INSERT INTO {purchases} (inv_date, supplier, supplier_gstin, inv_no, taxable, cgst, sgst, igst, total, rcm, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [...$vals, (int)$o['id']]);
        $id = (int)db()->lastInsertId();
        audit((int)$o['id'], 'purchase_add', "#$id $sup $inv");
    }
    out(['ok' => true, 'id' => $id]);
}
function r_purchases_delete(): never {
    $o = need_owner(); $b = body();
    $id = v_int($b['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $r = q('SELECT supplier, inv_no, inv_date, photo FROM {purchases} WHERE id = ?', [$id])->fetch();
    if (!$r) fail('Purchase not found.', 404);
    if ($why = gst_period_locked((string)$r['inv_date'])) fail($why, 409);
    q('DELETE FROM {purchases} WHERE id = ?', [$id]);
    if ($r['photo'] && preg_match('/^[a-f0-9]{32}\.jpg$/', $r['photo'])) @unlink(bill_photo_dir() . '/' . $r['photo']);
    audit((int)$o['id'], 'purchase_delete', "#$id {$r['supplier']} {$r['inv_no']}");
    out(['ok' => true]);
}

/* ---------------- plain-language business + GST report (data for the PDF) ---------------- */
function r_gst_report(): never {
    $o = need_owner(); $fy = fy_param(); $g = gst_settings(); $q = q_param(true);
    [$from, $to, $label] = period_of($fy, $q);
    $months = [];
    for ($d = strtotime(substr($from, 0, 7) . '-01'); $d <= strtotime($to); $d = strtotime(date('Y-m-01', $d) . ' +1 month')) $months[date('Y-m', $d)] = ['m' => date('Y-m', $d), 'bills' => 0, 'sales' => 0, 'purchases' => 0, 'gst_paid_to_suppliers' => 0];
    foreach (q("SELECT DATE_FORMAT(bill_date,'%Y-%m') m, COUNT(*) n, SUM(taxable) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY m", [$from, $to])->fetchAll() as $r)
        if (isset($months[$r['m']])) { $months[$r['m']]['bills'] = (int)$r['n']; $months[$r['m']]['sales'] = to_paise($r['t']); }
    foreach (q("SELECT DATE_FORMAT(inv_date,'%Y-%m') m, SUM(total) t, SUM(igst+cgst+sgst) g FROM {purchases} WHERE inv_date BETWEEN ? AND ? GROUP BY m", [$from, $to])->fetchAll() as $r)
        if (isset($months[$r['m']])) { $months[$r['m']]['purchases'] = to_paise($r['t']); $months[$r['m']]['gst_paid_to_suppliers'] = to_paise($r['g']); }
    $qs = array_values(array_filter(array_map(fn($x) => cmp08_calc($fy, $x, $g['comp_rate']), [1, 2, 3, 4]), fn($x) => $q === 0 || $x['q'] === $q));
    $y = gstr4_calc($fy, $g['comp_rate']);
    $s = sales_in($from, $to); $p = purchases_in($from, $to);
    $pay = q("SELECT paid_by, COUNT(*) n, SUM(total) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY paid_by", [$from, $to])->fetchAll();
    $canc = q("SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM {bills} WHERE status='cancelled' AND bill_date BETWEEN ? AND ?", [$from, $to])->fetch();
    $top = q("SELECT i.name, SUM(i.qty) qty, SUM(i.amount) amount FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY i.name ORDER BY amount DESC LIMIT 8", [$from, $to])->fetchAll();
    $cats = q("SELECT COALESCE(NULLIF(p.category,''),'Other') name, SUM(i.amount) amount FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id LEFT JOIN {products} p ON p.id = i.product_id WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY name ORDER BY amount DESC", [$from, $to])->fetchAll();
    $sup = q('SELECT supplier, supplier_gstin, COUNT(*) n, SUM(total) t, SUM(igst+cgst+sgst) g FROM {purchases} WHERE inv_date BETWEEN ? AND ? GROUP BY supplier, supplier_gstin ORDER BY t DESC LIMIT 10', [$from, $to])->fetchAll();
    $gstSales = array_sum(array_map(fn($x) => $x['tax']['total'], $qs));
    $gstRcm = array_sum(array_map(fn($x) => $x['payable']['total'] - $x['tax']['total'], $qs));
    audit((int)$o['id'], 'gst_report', "$fy Q$q");
    out(['fy' => $fy, 'q' => $q, 'label' => $label, 'from' => $from, 'to' => $to, 'generated' => date('Y-m-d H:i'), 'settings' => $g,
         'sales' => ['bills' => $s['bills'], 'total' => $s['turnover'], 'b2b' => $s['b2b'], 'b2b_bills' => $s['b2b_bills'], 'cancelled_bills' => (int)$canc['n'], 'cancelled_total' => to_paise($canc['t'])],
         'purchases' => $p['all'] + ['rcm_taxable' => $p['rcm']['taxable']],
         'gst' => ['on_sales' => $gstSales, 'reverse_charge' => $gstRcm, 'total' => $gstSales + $gstRcm,
                   'paid' => array_sum(array_map(fn($x) => $x['filing'] ? $x['payable']['total'] : 0, $qs)), 'interest' => array_sum(array_map(fn($x) => $x['interest'], $qs))],
         'quarters' => $qs, 'annual' => ['due' => $y['due'], 'status' => $y['status'], 'filing' => $y['filing'], 'late_fee' => $y['t8_total']['late_fee'], 'turnover' => $y['turnover'], 'prev_turnover' => $y['t3a']],
         'limit' => COMP_LIMIT_PAISE, 'months' => array_values($months),
         'payments' => array_map(fn($r) => ['mode' => $r['paid_by'], 'bills' => (int)$r['n'], 'total' => to_paise($r['t'])], $pay),
         'top' => array_map(fn($r) => ['name' => $r['name'], 'qty' => (int)$r['qty'], 'amount' => to_paise($r['amount'])], $top),
         'cats' => array_map(fn($r) => ['name' => $r['name'], 'amount' => to_paise($r['amount'])], $cats),
         'suppliers' => array_map(fn($r) => ['name' => $r['supplier'], 'gstin' => $r['supplier_gstin'], 'invoices' => (int)$r['n'], 'total' => to_paise($r['t']), 'gst' => to_paise($r['g'])], $sup),
         'hsn' => hsn_calc($from, $to)['rows']]);
}

/* ---------------- CA pack (Excel with one sheet per report, or JSON) ---------------- */
function r_gst_export(): never {
    $o = need_owner(); $fy = fy_param(); $g = gst_settings();
    $fmt = str_of($_GET['format'] ?? 'xlsx', 'Format'); if (!in_array($fmt, ['xlsx', 'json'], true)) fail('Format must be xlsx or json');
    [$from, $to] = fy_range($fy);
    $y = gstr4_calc($fy, $g['comp_rate']); $h = hsn_calc($from, $to);
    $qs = array_map(fn($q) => cmp08_calc($fy, $q, $g['comp_rate']), [1, 2, 3, 4]);
    $bills = q("SELECT IF(sl_no <> '', sl_no, CAST(bill_no AS CHAR)) bill_no, bill_date, customer_name, customer_phone, customer_gstin, items_count, total, paid_by, status FROM {bills}
                WHERE bill_date BETWEEN ? AND ? ORDER BY bill_date, id LIMIT 200000", [$from, $to])->fetchAll();
    $pur = q('SELECT inv_date, supplier, supplier_gstin, inv_no, taxable, cgst, sgst, igst, total, rcm, note FROM {purchases} WHERE inv_date BETWEEN ? AND ? ORDER BY inv_date, id', [$from, $to])->fetchAll();
    audit((int)$o['id'], 'gst_export', "$fy $fmt");
    $r = fn(int $p) => round($p / 100, 2);
    $name = shop_file_name() . '-CA-Pack-FY' . $fy;
    $t4n = ['A' => '4A Inward supplies from a registered supplier (other than reverse charge)', 'B' => '4B Inward supplies from a registered supplier (attracting reverse charge)',
            'C' => '4C Inward supplies from an unregistered supplier', 'D' => '4D Import of service'];
    if ($fmt === 'json') {
        $data = ['generated_at' => date('c'), 'business' => ['name' => $g['shop_name'], 'gstin' => $g['gstin'], 'scheme' => $g['gst_scheme'], 'composition_rate_percent' => $g['comp_rate']],
            'financial_year' => $fy, 'note' => 'Prepared from SHM Billing records. Amounts in rupees. Check with your CA before filing.',
            'cmp08' => array_map(fn($x) => ['quarter' => "Q{$x['q']}", 'period' => $x['label'], 'due_date' => $x['due'], 'status' => $x['status'],
                'table3' => ['1_outward_supplies_incl_exempt' => ['value' => $r($x['turnover']), 'igst' => 0, 'cgst' => $r($x['tax']['cgst']), 'sgst' => $r($x['tax']['sgst']), 'cess' => 0],
                             '2_inward_reverse_charge_incl_import_of_services' => ['value' => $r($x['rcm']['value']), 'igst' => $r($x['rcm']['igst']), 'cgst' => $r($x['rcm']['cgst']), 'sgst' => $r($x['rcm']['sgst']), 'cess' => 0],
                             '3_tax_payable' => ['igst' => $r($x['payable']['igst']), 'cgst' => $r($x['payable']['cgst']), 'sgst' => $r($x['payable']['sgst']), 'cess' => 0],
                             '4_interest_payable' => $r($x['interest']), '5_tax_and_interest_paid' => $r($x['paid'])],
                'filed' => $x['filing'] ? ['filed_on' => $x['filing']['filed_on'], 'arn' => $x['filing']['arn'], 'amount_paid' => $r($x['filing']['amount_paid'])] : null], $qs),
            'gstr4' => ['due_date' => $y['due'], 'status' => $y['status'], 'table3a_previous_year_turnover' => $r($y['t3a']),
                'table4_summary' => array_map(fn($t) => ['invoices' => $t['n'], 'taxable' => $r($t['taxable']), 'igst' => $r($t['igst']), 'cgst' => $r($t['cgst']), 'sgst' => $r($t['sgst'])], $y['t4']),
                'table4_invoices' => array_map(fn($list) => array_map(fn($i) => ['supplier_gstin' => $i['gstin'], 'supplier' => $i['supplier'], 'invoice_no' => $i['no'], 'invoice_date' => $i['date'], 'invoice_value' => $r($i['value']),
                    'rate_percent' => $i['rate'], 'taxable' => $r($i['taxable']), 'igst' => $r($i['igst']), 'cgst' => $r($i['cgst']), 'sgst' => $r($i['sgst']), 'cess' => 0, 'place_of_supply' => $i['pos']], $list), $y['t4_invoices']),
                'table5' => ['1_outward' => array_map($r, $y['t5']['outward']), '2_inward_reverse_charge' => array_map($r, $y['t5']['inward_rcm']), '3_tax_paid' => array_map($r, $y['t5']['tax']), '4_interest' => $r($y['t5']['interest'])],
                'table6' => array_map(fn($t) => ['type' => $t['type'], 'rate_percent' => $t['rate'], 'value' => $r($t['value']), 'igst' => $r($t['igst']), 'cgst' => $r($t['cgst']), 'sgst' => $r($t['sgst']), 'cess' => 0], $y['t6']),
                'table7_tds_tcs' => [],
                'table8' => array_map(fn($t) => ['type' => $t['type'], 'payable' => $r($t['payable']), 'paid_through_cmp08' => $r($t['paid']), 'balance' => $r($t['balance']), 'interest_payable' => $r($t['interest']), 'late_fee_payable' => $r($t['late_fee'])], $y['t8'])],
            'money_split' => array_map(fn($m) => ['month' => $m['month'], 'bills' => $m['bills'], 'bills_with_gst' => $m['gst_bills'], 'customers_paid' => $r($m['paid']),
                'cgst' => $r($m['cgst']), 'sgst' => $r($m['sgst']), 'igst' => $r($m['igst']), 'gst_to_government' => $r($m['gst']), 'owner_money' => $r($m['owner'])], gst_split($from, $to)['months']),
            'hsn_summary' => array_map(fn($x) => ['hsn' => $x['hsn'], 'quantity' => $x['qty'], 'value' => $r($x['amount']), 'bills' => $x['bills']], $h['rows']),
            'b2b_sales' => array_map(fn($x) => ['bill_no' => $x['no'], 'date' => $x['date'], 'customer' => $x['name'], 'gstin' => $x['gstin'], 'value' => $r($x['total'])], $h['b2b']),
            'sales_register' => array_map(fn($x) => ['bill_no' => (string)$x['bill_no'], 'date' => $x['bill_date'], 'customer' => $x['customer_name'], 'phone' => $x['customer_phone'], 'gstin' => $x['customer_gstin'],
                'pieces' => (int)$x['items_count'], 'value' => (float)$x['total'], 'paid_by' => $x['paid_by'], 'status' => $x['status']], $bills),
            'purchases' => array_map(fn($x) => ['date' => $x['inv_date'], 'supplier' => $x['supplier'], 'gstin' => $x['supplier_gstin'], 'invoice_no' => $x['inv_no'], 'taxable' => (float)$x['taxable'],
                'cgst' => (float)$x['cgst'], 'sgst' => (float)$x['sgst'], 'igst' => (float)$x['igst'], 'total' => (float)$x['total'], 'reverse_charge' => (bool)$x['rcm'], 'note' => $x['note']], $pur)];
        header('Content-Type: application/json; charset=utf-8');
        header('Content-Disposition: attachment; filename="' . $name . '.json"');
        echo json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        exit;
    }
    $B = fn(string $t) => ['b', $t];
    $invRows = [];
    foreach ($y['t4_invoices'] as $k => $list) {
        $invRows[] = [$B($t4n[$k])];
        foreach ($list as $i) $invRows[] = [$i['gstin'] ?: '—', $i['supplier'], $i['no'], $i['date'], $r($i['value']), $i['rate'], $r($i['taxable']), $r($i['igst']), $r($i['cgst']), $r($i['sgst']), 0.0, $i['pos']];
        if (!$list) $invRows[] = ['(none)'];
    }
    $sp = gst_split($from, $to);
    $sheets = [
        'Money split' => array_merge([[$B("Where the money went · FY $fy")], [$B('Month'), $B('Bills'), $B('Bills with GST'), $B('Customers paid'), $B('CGST'), $B('SGST'), $B('IGST'), $B('GST to government'), $B("Owner's money")]],
            array_map(fn($m) => [$m['month'], $m['bills'], $m['gst_bills'], $r($m['paid']), $r($m['cgst']), $r($m['sgst']), $r($m['igst']), $r($m['gst']), $r($m['owner'])], $sp['months']),
            [[$B('Total'), $sp['total']['bills'], $sp['total']['gst_bills'], $r($sp['total']['paid']), $r($sp['total']['cgst']), $r($sp['total']['sgst']), $r($sp['total']['igst']), $r($sp['total']['gst']), $r($sp['total']['owner'])],
             [], ['GST to government = GST added on Tax Invoice bills (GST on bills switch ON). Bills of Supply have no GST.']]),
        'Summary' => [[$B("GST summary · FY $fy")], ['Business', $g['shop_name']], ['GSTIN', $g['gstin']], ['Scheme', 'Composition · ' . $g['comp_rate'] . '% on sales'],
            ['Sales (turnover)', $r($y['turnover'])], ['Bills', $y['bills']], ['Previous year turnover (GSTR-4 table 3a)', $r($y['t3a'])],
            ['Composition tax for the year', $r($y['t8_total']['payable'])], ['Paid through CMP-08 (quarters marked filed)', $r($y['t8_total']['paid'])], ['Balance', $r($y['t8_total']['balance'])],
            ['Purchases (total incl. GST)', $r($y['purchases']['total'])], ['GSTR-4 due date', $y['due']], [], ['Prepared from SHM Billing records on ' . date('d-m-Y') . '. Check with your CA before filing.']],
        'CMP-08' => array_merge([[$B('Quarter'), $B('Period'), $B('Due date'), $B('Status'), $B('1 Outward value'), $B('1 Central tax'), $B('1 State/UT tax'), $B('2 RCM inward value'), $B('2 Integrated'), $B('2 Central'), $B('2 State/UT'),
            $B('3 Tax payable'), $B('4 Interest'), $B('5 Tax + interest paid'), $B('Filed on'), $B('ARN')]],
            array_map(fn($x) => ["Q{$x['q']}", $x['label'], $x['due'], ucfirst($x['status']), $r($x['turnover']), $r($x['tax']['cgst']), $r($x['tax']['sgst']), $r($x['rcm']['value']), $r($x['rcm']['igst']), $r($x['rcm']['cgst']), $r($x['rcm']['sgst']),
                $r($x['payable']['total']), $r($x['interest']), $r($x['paid']), $x['filing']['filed_on'] ?? '', $x['filing']['arn'] ?? ''], $qs)),
        'GSTR-4' => array_merge([[$B("GSTR-4 · FY $fy · due {$y['due']}")], ['3(a) Aggregate turnover in the preceding financial year', $r($y['t3a'])], [],
            [$B('Table 4 summary'), $B('Invoices'), $B('Taxable'), $B('Integrated'), $B('Central'), $B('State/UT')]],
            array_map(fn($k, $t) => [$t4n[$k], $t['n'], $r($t['taxable']), $r($t['igst']), $r($t['cgst']), $r($t['sgst'])], array_keys($y['t4']), $y['t4']),
            [[], [$B('Table 5 · Summary of self-assessed liability as per CMP-08'), $B('Value'), $B('Integrated'), $B('Central'), $B('State/UT')],
             ['1 Outward supplies (including exempt supplies)', $r($y['t5']['outward']['value']), 0.0, $r($y['t5']['outward']['cgst']), $r($y['t5']['outward']['sgst'])],
             ['2 Inward supplies attracting reverse charge', $r($y['t5']['inward_rcm']['value']), $r($y['t5']['inward_rcm']['igst']), $r($y['t5']['inward_rcm']['cgst']), $r($y['t5']['inward_rcm']['sgst'])],
             ['3 Tax paid (1+2)', '', $r($y['t5']['tax']['igst']), $r($y['t5']['tax']['cgst']), $r($y['t5']['tax']['sgst'])], ['4 Interest paid, if any', $r($y['t5']['interest'])],
             [], [$B('Table 6 · Type'), $B('Rate %'), $B('Value'), $B('Integrated'), $B('Central'), $B('State/UT')]],
            array_map(fn($t) => [$t['type'], $t['rate'], $r($t['value']), $r($t['igst']), $r($t['cgst']), $r($t['sgst'])], $y['t6']),
            [[], [$B('Table 7 · TDS/TCS credit received'), 'None'], [], [$B('Table 8 · Tax type'), $B('Payable (table 6)'), $B('Paid through CMP-08'), $B('Balance'), $B('Interest payable'), $B('Late fee payable')]],
            array_map(fn($t) => [$t['type'], $r($t['payable']), $r($t['paid']), $r($t['balance']), $r($t['interest']), $r($t['late_fee'])], $y['t8']),
            [[], [$B('Table 9 · Refund claimed from electronic cash ledger'), 'Not applicable']]),
        'GSTR-4 Table 4 invoices' => array_merge([[$B('Supplier GSTIN'), $B('Supplier'), $B('Invoice no.'), $B('Invoice date'), $B('Invoice value'), $B('Rate %'), $B('Taxable value'), $B('Integrated'), $B('Central'), $B('State/UT'), $B('Cess'), $B('Place of supply')]], $invRows),
        'HSN summary' => array_merge([[$B('HSN'), $B('Main products'), $B('Quantity'), $B('Value'), $B('Bills')]],
            array_map(fn($x) => [$x['hsn'], implode(', ', $x['names']), $x['qty'], $r($x['amount']), $x['bills']], $h['rows'])),
        'B2B sales' => array_merge([[$B('Sl. No.'), $B('Date'), $B('Customer'), $B('Customer GSTIN'), $B('Value')]],
            array_map(fn($x) => [$x['no'], $x['date'], $x['name'], $x['gstin'], $r($x['total'])], $h['b2b'])),
        'Sales register' => array_merge([[$B('Sl. No.'), $B('Date'), $B('Customer'), $B('Phone'), $B('GSTIN'), $B('Pieces'), $B('Value'), $B('Paid by'), $B('Status')]],
            array_map(fn($x) => [(string)$x['bill_no'], $x['bill_date'], $x['customer_name'], $x['customer_phone'], $x['customer_gstin'], (int)$x['items_count'], (float)$x['total'], $x['paid_by'] === 'Later' ? 'Pay later' : $x['paid_by'], $x['status'] === 'ok' ? 'OK' : 'Cancelled'], $bills)),
        'Purchases' => array_merge([[$B('Date'), $B('Supplier'), $B('Supplier GSTIN'), $B('Invoice no.'), $B('Taxable'), $B('CGST'), $B('SGST'), $B('IGST'), $B('Total'), $B('Reverse charge'), $B('Note')]],
            array_map(fn($x) => [$x['inv_date'], $x['supplier'], $x['supplier_gstin'], $x['inv_no'], (float)$x['taxable'], (float)$x['cgst'], (float)$x['sgst'], (float)$x['igst'], (float)$x['total'], $x['rcm'] ? 'Yes' : 'No', $x['note']], $pur)),
    ];
    send_xlsx($name . '.xlsx', $sheets);
}

/** Minimal Excel writer: text is written as inline strings (never formulas), numbers as numbers. A cell ['b', text] is bold. */
function send_xlsx(string $filename, array $sheets): never {
    $x = fn(string $s) => htmlspecialchars(preg_replace('/[^\x09\x0A\x0D\x20-\x{D7FF}\x{E000}-\x{FFFD}]/u', '', $s) ?? '', ENT_XML1 | ENT_QUOTES, 'UTF-8');
    $col = function (int $i): string { $s = ''; for ($i++; $i > 0; $i = intdiv($i - 1, 26)) $s = chr(65 + ($i - 1) % 26) . $s; return $s; };
    $tmp = tempnam(sys_get_temp_dir(), 'xl'); $z = new ZipArchive(); $z->open($tmp, ZipArchive::OVERWRITE);
    $names = array_keys($sheets); $n = count($names);
    $z->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        . implode('', array_map(fn($i) => '<Override PartName="/xl/worksheets/sheet' . $i . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>', range(1, $n))) . '</Types>');
    $z->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    $z->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
        . implode('', array_map(fn($i) => '<sheet name="' . $x(mb_substr($names[$i - 1], 0, 31)) . '" sheetId="' . $i . '" r:id="rId' . $i . '"/>', range(1, $n))) . '</sheets></workbook>');
    $z->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        . implode('', array_map(fn($i) => '<Relationship Id="rId' . $i . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $i . '.xml"/>', range(1, $n)))
        . '<Relationship Id="rId' . ($n + 1) . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    $z->addFromString('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf fontId="0"/><xf fontId="1" applyFont="1"/><xf fontId="0" numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>');
    foreach ($names as $si => $sn) {
        $rows = ''; $w = [];
        foreach (array_values($sheets[$sn]) as $ri => $row) {
            $cells = '';
            foreach (array_values($row) as $ci => $v) {
                $ref = $col($ci) . ($ri + 1); $bold = is_array($v); if ($bold) $v = $v[1];
                if (is_int($v) || is_float($v)) $cells .= '<c r="' . $ref . '"' . (is_float($v) ? ' s="2"' : '') . '><v>' . $v . '</v></c>';
                else $cells .= '<c r="' . $ref . '" t="inlineStr"' . ($bold ? ' s="1"' : '') . '><is><t xml:space="preserve">' . $x((string)$v) . '</t></is></c>';
                $w[$ci] = max($w[$ci] ?? 8, min(60, mb_strlen((string)$v) + 2));
            }
            $rows .= '<row r="' . ($ri + 1) . '">' . $cells . '</row>';
        }
        $cols = $w ? '<cols>' . implode('', array_map(fn($i, $v) => '<col min="' . ($i + 1) . '" max="' . ($i + 1) . '" width="' . $v . '" customWidth="1"/>', array_keys($w), $w)) . '</cols>' : '';
        $z->addFromString('xl/worksheets/sheet' . ($si + 1) . '.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' . $cols . '<sheetData>' . $rows . '</sheetData></worksheet>');
    }
    $z->close();
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . preg_replace('/[^A-Za-z0-9._-]/', '_', $filename) . '"');
    header('Content-Length: ' . filesize($tmp));
    readfile($tmp); @unlink($tmp);
    exit;
}
