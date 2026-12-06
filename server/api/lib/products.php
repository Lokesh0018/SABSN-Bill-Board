<?php
/** Products: list, add/edit, hide, photo upload, Excel/CSV import, bulk photos, template. */
declare(strict_types=1);

const PHOTO_MAX_BYTES  = 5 * 1024 * 1024;
const IMPORT_MAX_BYTES = 3 * 1024 * 1024;
const IMPORT_MAX_ROWS  = 5000;
const DEFAULT_CATS     = ['Mattresses', 'Beds & Cots', 'Sofas', 'Dining', 'Wardrobes', 'Chairs', 'Other'];

function uploads_dir(): string {
    $d = dirname(__DIR__, 2) . '/uploads/products/s' . (int)shop_id();   // each shop its own folder
    if (!is_dir($d)) mkdir($d, 0755, true);
    return $d;
}
function product_out(array $p): array {
    return ['id' => (int)$p['id'], 'name' => $p['name'], 'details' => $p['details'], 'category' => $p['category'],
            'price' => (float)$p['price'], 'hsn' => $p['hsn'], 'barcode' => $p['barcode'],
            'photo' => $p['photo'] ? 'uploads/products/s' . (int)shop_id() . '/' . $p['photo'] : null, 'photo_name' => $p['photo_name'], 'active' => (bool)$p['active']];
}

function r_products_list(): never {
    $u = need_auth();
    $all = ($_GET['all'] ?? '') === '1' && $u['role'] === 'owner';
    $rows = q('SELECT * FROM {products}' . ($all ? '' : ' WHERE active = 1') . ' ORDER BY category, name LIMIT 20000')->fetchAll();
    $cats = q('SELECT DISTINCT category FROM {products} WHERE active = 1 ORDER BY category')->fetchAll(PDO::FETCH_COLUMN);
    out(['products' => array_map('product_out', $rows), 'categories' => array_values(array_unique(array_merge(DEFAULT_CATS, $cats)))]);
}

function r_products_save(): never {
    $o = need_owner();
    $b = body();
    $id = isset($b['id']) && $b['id'] !== null && $b['id'] !== '' ? v_int($b['id'], 'id', 1, PHP_INT_MAX) : null;
    $old = $id ? q('SELECT hsn, barcode FROM {products} WHERE id = ?', [$id])->fetch() : null;
    $d = [
        v_str($b['name'] ?? '', 'Product name', 120, true),
        v_str($b['details'] ?? '', 'Details', 160),
        v_str($b['category'] ?? 'Other', 'Category', 60) ?: 'Other',
        money(($b['price'] ?? '') === '' || ($b['price'] ?? null) === null ? 0 : v_money($b['price'], 'Price')),   // price is typed on every bill now (optional here)
        array_key_exists('hsn', $b) ? v_hsn($b['hsn']) : (string)($old['hsn'] ?? ''),          // hidden in the app: kept as it is
        array_key_exists('barcode', $b) ? v_barcode($b['barcode']) : ($old['barcode'] ?? null),
    ];
    if ($d[5] !== null) {
        $dup = q('SELECT id, name FROM {products} WHERE barcode = ? AND id <> ?', [$d[5], $id ?? 0])->fetch();
        if ($dup) fail('This barcode is already used by "' . $dup['name'] . '".', 409);
    }
    if ($id) {
        $n = q('UPDATE {products} SET name=?, details=?, category=?, price=?, hsn=?, barcode=? WHERE id = ?', [...$d, $id]);
        if (!q('SELECT id FROM {products} WHERE id = ?', [$id])->fetchColumn()) fail('Product not found.', 404);
        audit((int)$o['id'], 'product_edit', "#$id {$d[0]} ₹{$d[3]}");
    } else {
        q('INSERT INTO {products} (name, details, category, price, hsn, barcode) VALUES (?, ?, ?, ?, ?, ?)', $d);
        $id = (int)db()->lastInsertId();
        audit((int)$o['id'], 'product_add', "#$id {$d[0]} ₹{$d[3]}");
    }
    out(['product' => product_out(q('SELECT * FROM {products} WHERE id = ?', [$id])->fetch())]);
}

function r_products_hide(): never {
    $o = need_owner();
    $b = body();
    $id = v_int($b['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $active = !empty($b['show']) ? 1 : 0;
    if (!q('UPDATE {products} SET active = ? WHERE id = ?', [$active, $id])->rowCount() && !q('SELECT id FROM {products} WHERE id = ?', [$id])->fetchColumn()) fail('Product not found.', 404);
    audit((int)$o['id'], $active ? 'product_show' : 'product_hide', "#$id");
    out(['ok' => true]);
}

/** Delete a product for good. Old bills keep its name, price and amount (they are saved on each bill line). */
function r_products_delete(): never {
    $o = need_owner();
    $id = v_int(body()['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $p = q('SELECT name, photo FROM {products} WHERE id = ?', [$id])->fetch();
    if (!$p) fail('Product not found.', 404);
    $pdo = db(); $pdo->beginTransaction();
    q('UPDATE {bill_items} SET product_id = NULL WHERE product_id = ?', [$id]);   // the bill line stays, it just no longer points at the product
    q('DELETE FROM {products} WHERE id = ?', [$id]);
    $pdo->commit();
    if ($p['photo'] && preg_match('/^[a-f0-9]{24}\.jpg$/', (string)$p['photo'])) @unlink(uploads_dir() . '/' . $p['photo']);
    audit((int)$o['id'], 'product_delete', "#$id {$p['name']}");
    out(['ok' => true]);
}

/* ---------------- photos ---------------- */
function uploaded(array $f): string {
    if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) fail('Upload failed. Please try again.');
    if (($f['size'] ?? 0) > PHOTO_MAX_BYTES) fail('Photo is larger than 5 MB.');
    if (!is_uploaded_file($f['tmp_name'])) fail('Upload failed.');
    return $f['tmp_name'];
}
/** Re-draws the image (removes hidden code/metadata), resizes, saves as a new random .jpg. */
function save_photo(string $tmp, ?string $dir = null, int $max = 600): string {
    if (!extension_loaded('gd')) fail('Photo processing is not available on this server.', 500);
    $info = @getimagesize($tmp);
    if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) fail('Photo must be a JPG, PNG or WEBP picture.');
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($tmp);
    if (!in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true)) fail('Photo must be a JPG, PNG or WEBP picture.');
    [$w, $h] = $info;
    if ($w < 1 || $h < 1 || $w * $h > 40_000_000) fail('Photo size is not supported.');
    $src = @imagecreatefromstring((string)file_get_contents($tmp));
    if (!$src) fail('This photo could not be read.');
    $scale = min(1, $max / max($w, $h));   // product tiles: 600 px is sharp on HD screens · supplier bills: 1600 px stays readable
    $nw = max(1, (int)round($w * $scale)); $nh = max(1, (int)round($h * $scale));
    $dst = imagecreatetruecolor($nw, $nh);
    imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));
    imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
    $name = bin2hex(random_bytes(12)) . '.jpg';
    imagejpeg($dst, ($dir ?? uploads_dir()) . '/' . $name, 80);
    imagedestroy($src); imagedestroy($dst);
    return $name;
}
function set_photo(int $id, string $file): void {
    $old = q('SELECT photo FROM {products} WHERE id = ?', [$id])->fetchColumn();
    q('UPDATE {products} SET photo = ? WHERE id = ?', [$file, $id]);
    if ($old && preg_match('/^[a-f0-9]{24}\.jpg$/', (string)$old)) @unlink(uploads_dir() . '/' . $old);
}

function r_products_sales(): never {
    need_owner();
    $id = v_int($_GET['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $q = fn(string $from) => q("SELECT COALESCE(SUM(i.qty),0) qty, COALESCE(SUM(i.amount),0) amount, COUNT(DISTINCT b.id) bills, MAX(b.bill_date) last
        FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id WHERE i.product_id = ? AND b.status = 'ok' AND b.bill_date >= ?", [$id, $from])->fetch();
    $m = $q(date('Y-m-01')); $all = $q('2000-01-01');
    out(['month' => ['qty' => (int)$m['qty'], 'amount' => (float)$m['amount'], 'bills' => (int)$m['bills']], 'all' => ['qty' => (int)$all['qty'], 'amount' => (float)$all['amount'], 'bills' => (int)$all['bills'], 'last' => $all['last']]]);
}

function r_products_photo(): never {
    $o = need_owner();
    $id = v_int($_POST['id'] ?? null, 'id', 1, PHP_INT_MAX);
    if (!q('SELECT id FROM {products} WHERE id = ?', [$id])->fetchColumn()) fail('Product not found.', 404);
    $file = save_photo(uploaded($_FILES['file'] ?? []));
    set_photo($id, $file);
    audit((int)$o['id'], 'product_photo', "#$id");
    out(['photo' => 'uploads/products/s' . (int)shop_id() . '/' . $file]);
}

function r_products_photos(): never {
    $o = need_owner();
    $files = $_FILES['files'] ?? null;
    if (!$files || !is_array($files['name'] ?? null)) fail('Choose some photos first.');
    $n = count($files['name']);
    if ($n > 60) fail('Upload up to 60 photos at a time.');
    $matched = 0; $unmatched = [];
    for ($i = 0; $i < $n; $i++) {
        $orig = basename((string)$files['name'][$i]);
        if (($files['error'][$i] ?? 1) !== UPLOAD_ERR_OK || $files['size'][$i] > PHOTO_MAX_BYTES || !is_uploaded_file($files['tmp_name'][$i])) { $unmatched[] = $orig; continue; }
        $ids = q('SELECT id FROM {products} WHERE photo_name = ? AND active = 1', [mb_substr($orig, 0, 120)])->fetchAll(PDO::FETCH_COLUMN);
        if (!$ids) { $unmatched[] = $orig; continue; }
        $file = save_photo($files['tmp_name'][$i]);
        foreach ($ids as $k => $pid) {
            if ($k === 0) set_photo((int)$pid, $file);
            else { $copy = bin2hex(random_bytes(12)) . '.jpg'; copy(uploads_dir() . '/' . $file, uploads_dir() . '/' . $copy); set_photo((int)$pid, $copy); }
        }
        $matched++;
    }
    audit((int)$o['id'], 'photos_bulk', "$matched matched");
    out(['matched' => $matched, 'total' => $n, 'unmatched' => array_slice($unmatched, 0, 50)]);
}

/* ---------------- Excel / CSV import ---------------- */
function r_products_template(): never {
    need_owner();
    send_csv(shop_file_name() . '-Products-Template.csv', [
        ['Name', 'Category', 'Photo name'],   // just these: no price (typed on every bill), no HSN / barcode
        ['Kurlon Mattress Queen', 'Mattresses', 'kurlon-queen.jpg'],
        ['Steel Almirah', 'Wardrobes', 'almirah.jpg'],
    ]);
}

function read_csv_file(string $path): array {
    $raw = (string)file_get_contents($path);
    if (str_starts_with($raw, "\xEF\xBB\xBF")) $raw = substr($raw, 3);
    if (!mb_check_encoding($raw, 'UTF-8')) $raw = mb_convert_encoding($raw, 'UTF-8', 'Windows-1252');
    $first = strtok($raw, "\n") ?: '';
    $sep = substr_count($first, ';') > substr_count($first, ',') ? ';' : ',';
    $fh = fopen('php://temp', 'r+'); fwrite($fh, $raw); rewind($fh);
    $rows = [];
    while (($r = fgetcsv($fh, 0, $sep, '"', '')) !== false) { $rows[] = $r; if (count($rows) > IMPORT_MAX_ROWS + 1) break; }
    fclose($fh);
    return $rows;
}
function read_xlsx_file(string $path): array {
    if (!class_exists('ZipArchive')) fail('This server cannot read .xlsx files. In Excel use "Save as → CSV" and upload that.');
    $z = new ZipArchive();
    if ($z->open($path) !== true) fail('This Excel file could not be read.');
    $total = 0;
    for ($i = 0; $i < $z->numFiles; $i++) $total += (int)($z->statIndex($i)['size'] ?? 0);
    if ($total > 40 * 1024 * 1024) fail('This Excel file is too big.');
    $xml = fn(string $s) => simplexml_load_string($s, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA);
    $shared = [];
    if (($s = $z->getFromName('xl/sharedStrings.xml')) !== false) {
        foreach ($xml($s)->si as $si) {
            if (isset($si->t)) $shared[] = (string)$si->t;
            else { $t = ''; foreach ($si->r as $r) $t .= (string)$r->t; $shared[] = $t; }
        }
    }
    $sheet = $z->getFromName('xl/worksheets/sheet1.xml');
    if ($sheet === false) fail('No sheet found in this Excel file.');
    $rows = [];
    foreach ($xml($sheet)->sheetData->row as $row) {
        $r = [];
        foreach ($row->c as $c) {
            $ref = (string)$c['r']; $col = 0;
            if (!preg_match('/^[A-Z]{1,2}\d{1,6}$/', $ref)) continue;            // ignore odd cell addresses (no huge column numbers)
            foreach (str_split(preg_replace('/\d/', '', $ref)) as $ch) $col = $col * 26 + (ord($ch) - 64);
            $t = (string)$c['t'];
            $v = $t === 's' ? ($shared[(int)$c->v] ?? '') : ($t === 'inlineStr' ? (string)$c->is->t : (string)$c->v);
            $r[max(0, $col - 1)] = $v;
        }
        if ($r) { $max = max(array_keys($r)); $rows[] = array_map(fn($i) => $r[$i] ?? '', range(0, $max)); }
        if (count($rows) > IMPORT_MAX_ROWS + 1) break;
    }
    $z->close();
    return $rows;
}

function r_products_import(): never {
    $o = need_owner();
    $f = $_FILES['file'] ?? [];
    if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) fail('Choose the filled sheet first.');
    if ($f['size'] > IMPORT_MAX_BYTES) fail('The sheet is larger than 3 MB.');
    $ext = strtolower(pathinfo((string)$f['name'], PATHINFO_EXTENSION));
    $rows = match ($ext) { 'csv' => read_csv_file($f['tmp_name']), 'xlsx' => read_xlsx_file($f['tmp_name']), default => fail('Upload the template as .xlsx or .csv') };
    if (count($rows) < 2) fail('The sheet has no products.');
    if (count($rows) > IMPORT_MAX_ROWS + 1) fail('Up to ' . IMPORT_MAX_ROWS . ' products at a time.');
    $head = array_map(fn($h) => strtolower(trim((string)$h)), $rows[0]);
    $col = fn(string $name) => array_search($name, $head, true);
    $c = ['name' => $col('name'), 'details' => $col('details'), 'category' => $col('category'), 'price' => $col('price'), 'hsn' => $col('hsn'), 'barcode' => $col('barcode'), 'photo' => $col('photo name')];
    if ($c['name'] === false) fail('The first row must have the column names from the template (Name, Category, …).');
    $added = 0; $updated = 0; $errors = [];
    $pdo = db(); $pdo->beginTransaction();
    foreach (array_slice($rows, 1) as $i => $r) {
        $line = $i + 2;
        $g = fn($k) => $c[$k] === false ? '' : clean((string)($r[$c[$k]] ?? ''));
        $name = preg_replace('/\s+/u', ' ', $g('name'));
        if ($name === '' && implode('', array_map('trim', array_map('strval', $r))) === '') continue;   // empty row
        $err = null;   // a Price column in an old sheet is ignored: the price is typed on every bill
        if ($name === '' || mb_strlen($name) > 120) $err = 'name missing or too long';
        $details = ''; $cat = mb_substr($g('category'), 0, 60) ?: 'Other';
        $hsn = preg_replace('/\s/', '', $g('hsn')); if ($hsn !== '' && !preg_match('/^\d{4,8}$/', $hsn)) $err ??= 'HSN must be 4–8 digits';
        $bc = preg_replace('/\s/', '', $g('barcode')); if ($bc !== '' && !preg_match('/^[0-9A-Za-z\-]{3,40}$/', $bc)) $err ??= 'barcode has odd characters';
        $photo = mb_substr(basename($g('photo')), 0, 120) ?: null;
        if ($err) { $errors[] = "Row $line: $err"; continue; }
        if ($bc !== '') { $dup = q('SELECT id FROM {products} WHERE barcode = ? AND name <> ?', [$bc, $name])->fetchColumn(); if ($dup) { $errors[] = "Row $line: barcode already used by another product"; continue; } }
        $ex = q('SELECT id FROM {products} WHERE name = ? ORDER BY active DESC, id LIMIT 1', [$name])->fetchColumn();   // same name = same product
        if ($ex) { q('UPDATE {products} SET category=?, hsn=IF(?, ?, hsn), barcode=IF(?, ?, barcode), photo_name=COALESCE(?, photo_name), active=1 WHERE id=?', [$cat, (int)($c['hsn'] !== false), $hsn, (int)($c['barcode'] !== false), $bc ?: null, $photo, $ex]); $updated++; }   // no HSN / barcode column = keep them
        else { q('INSERT INTO {products} (name, details, category, price, hsn, barcode, photo_name) VALUES (?,?,?,?,?,?,?)', [$name, $details, $cat, '0.00', $hsn, $bc ?: null, $photo]); $added++; }
    }
    $pdo->commit();
    audit((int)$o['id'], 'products_import', "$added added, $updated updated, " . count($errors) . ' errors');
    out(['added' => $added, 'updated' => $updated, 'errors' => array_slice($errors, 0, 100)]);
}
