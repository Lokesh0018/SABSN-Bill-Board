<?php
/**
 * SHM Billing — shared bootstrap: config, database, security headers, session,
 * auth helpers, CSRF, input validation, JSON responses, audit log.
 */
declare(strict_types=1);

const APP_VERSION   = '2.0.0';
const SESSION_MAX = 400 * 86400;   // stays logged in until "Log out" (the phone's login token brings the login back anyway)
const SESSION_IDLE  = 400 * 86400;
const DEVICE_COOKIE = 'shm_dev';
const MAX_JSON      = 1_000_000;          // 1 MB request body

date_default_timezone_set('Asia/Kolkata');
mb_internal_encoding('UTF-8');

/* ---------------- config ---------------- */
function cfg(): array {
    static $c = null;
    if ($c !== null) return $c;
    // Looks in the folders ABOVE the app (Hostinger home folder, outside public_html), then app/config.php (blocked by .htaccess).
    $app = dirname(__DIR__, 2);
    foreach ([dirname($app) . '/shm-config.php', dirname($app, 2) . '/shm-config.php', dirname($app, 3) . '/shm-config.php', $app . '/config.php'] as $f) {
        if (is_file($f)) { $c = require $f; $cfgDir = dirname($f); break; }
    }
    if (!is_array($c)) { http_response_code(500); header('Content-Type: application/json'); echo '{"error":"Server is not configured yet."}'; exit; }
    $c += ['db_port' => 3306, 'https_only' => true, 'log_dir' => $cfgDir . '/shm-logs', 'data_dir' => $cfgDir . '/shm-data', 'setup_key' => '', 'trust_proxy_header' => ''];   // never inside the website folder
    $k = (string)$c['setup_key'];
    if (str_contains(strtoupper($k), 'PUT-') || str_contains(strtoupper($k), 'CHANGE')) $c['setup_key'] = '';          // the sample key from the guide is never accepted
    elseif ($k !== '' && strlen($k) < 24 && !empty($c['https_only'])) $c['setup_key'] = '';                          // refuse weak setup keys on the live server
    foreach ($c as $n => $v) if (is_string($v) && str_contains($v, 'PUT-')) $c[$n] = '';                              // a sample value left in the config = not set
    return $c;
}

/* ---------------- logging + errors ---------------- */
function log_error(string $msg): void {
    $dir = cfg()['log_dir'];
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    @file_put_contents($dir . '/app-' . date('Y-m') . '.log', '[' . date('c') . '] ' . $msg . "\n", FILE_APPEND | LOCK_EX);
}
set_exception_handler(function (Throwable $e) {
    log_error(get_class($e) . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) { http_response_code(500); header('Content-Type: application/json; charset=utf-8'); }
    echo '{"error":"Something went wrong. Please try again."}';
});
set_error_handler(function (int $no, string $str, string $file, int $line) {
    if (!(error_reporting() & $no)) return false;   // respect @-suppressed calls
    throw new ErrorException($str, 0, $no, $file, $line);
});
ini_set('display_errors', '0');

/* ---------------- database ---------------- */
function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $c = cfg();
    $pdo = new PDO(
        "mysql:host={$c['db_host']};port={$c['db_port']};dbname={$c['db_name']};charset=utf8mb4",
        $c['db_user'], $c['db_pass'],
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
         PDO::ATTR_EMULATE_PREPARES => false, PDO::ATTR_STRINGIFY_FETCHES => false]
    );
    $pdo->exec("SET time_zone = '+05:30'");
    return $pdo;
}
/* ---------------- one shop per request ----------------
   Every shop has its own tables (s1_bills, s2_bills, …). Queries name shop tables as {bills}; q() fills in the
   current shop's prefix. With no shop chosen, a shop query throws, so one shop can never read another's rows. */
const SHOP_TABLES = ['settings', 'users', 'login_attempts', 'products', 'customers', 'bills', 'bill_items', 'purchases', 'gst_filings', 'dues_payments', 'audit_log'];
function shop_use(?int $id): void { $GLOBALS['__shop_id'] = $id; }
function shop_id(): ?int { return $GLOBALS['__shop_id'] ?? null; }
function shop_prefix(?int $id = null): string {
    $id ??= shop_id();
    if (!$id || $id < 1) throw new RuntimeException('No shop chosen for a shop query');
    return 's' . $id . '_';
}
function shop_sql(string $sql): string {
    if (!str_contains($sql, '{')) return $sql;
    return (string)preg_replace_callback('/\{([a-z_]+)\}/', function ($m) {
        if (!in_array($m[1], SHOP_TABLES, true)) throw new RuntimeException('Unknown table {' . $m[1] . '}');
        return '`' . shop_prefix() . $m[1] . '`';
    }, $sql);
}
function q(string $sql, array $args = []): PDOStatement { $s = db()->prepare(shop_sql($sql)); $s->execute($args); return $s; }

/* ---------------- request basics ---------------- */
function is_https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443');
}
function client_ip(): string {
    $h = cfg()['trust_proxy_header'];
    if ($h && !empty($_SERVER[$h])) { $parts = explode(',', (string)$_SERVER[$h]); $ip = trim((string)end($parts)); if (filter_var($ip, FILTER_VALIDATE_IP)) return $ip; }
    return (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
}
function security_headers(): void {
    header_remove('X-Powered-By');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: no-referrer');
    header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    header('Cross-Origin-Resource-Policy: same-origin');
    header('Cache-Control: no-store');
    if (is_https()) header('Strict-Transport-Security: max-age=31536000');
}

/* ---------------- responses ---------------- */
function out(mixed $data, int $code = 200): never {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    exit;
}
function fail(string $msg, int $code = 400): never { out(['error' => $msg], $code); }

function body(): array {
    static $b = null;
    if ($b !== null) return $b;
    $len = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len > MAX_JSON) fail('Request too large', 413);
    $raw = (string)file_get_contents('php://input', false, null, 0, MAX_JSON);
    if ($raw === '') return $b = [];
    try { $b = json_decode($raw, true, 32, JSON_THROW_ON_ERROR); } catch (JsonException) { fail('Bad request'); }
    if (!is_array($b)) fail('Bad request');
    return $b;
}

/* ---------------- session + auth ---------------- */
function start_session(): void {
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    ini_set('session.gc_maxlifetime', (string)SESSION_IDLE);
    ini_set('session.sid_length', '48');
    ini_set('session.sid_bits_per_character', '6');
    session_cache_limiter('');          // keep our own 'Cache-Control: no-store'
    session_name(is_https() ? '__Host-shm_sid' : 'shm_sid');   // __Host- cookies can't be planted by other sites on the same domain
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict']);
    session_start();
    if (isset($_SESSION['uid'])) {
        if (time() - (int)($_SESSION['last'] ?? 0) > SESSION_IDLE || time() - (int)($_SESSION['born'] ?? 0) > SESSION_MAX) { $_SESSION = []; session_regenerate_id(true); }
        else $_SESSION['last'] = time();
    }
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
}
function me(): ?array {
    static $u = false;
    if ($u !== false) return $u;
    if (empty($_SESSION['uid'])) remember_login();   // app / phone restarted: this phone's login token logs it back in
    if (empty($_SESSION['uid'])) return $u = null;
    if ((int)($_SESSION['shop'] ?? 0) !== (int)shop_id() || (int)($_SESSION['dev'] ?? 0) !== (int)(current_device()['id'] ?? -1)) { $_SESSION = ['csrf' => $_SESSION['csrf'] ?? bin2hex(random_bytes(32))]; return $u = null; }   // a login belongs to one shop and one device
    $row = q('SELECT id, name, role, login_ver FROM {users} WHERE id = ? AND active = 1 AND role = "owner"', [(int)$_SESSION['uid']])->fetch();
    if (!$row || (int)$row['login_ver'] !== (int)($_SESSION['ver'] ?? -1)) { $_SESSION = ['csrf' => $_SESSION['csrf'] ?? bin2hex(random_bytes(32))]; return $u = null; }   // password changed / login reset → every other phone logs in again
    unset($row['login_ver']);
    return $u = $row;
}
/* ---------------- stay logged in until "Log out" ---------------- */
function login_cookie(): string { return is_https() ? '__Host-shm_login' : 'shm_login'; }
/** After login: a random token saved (hashed) on this phone's device row + an httponly cookie for 400 days. */
function remember_set(int $dev, int $uid, int $ver): void {
    $t = bin2hex(random_bytes(32));
    db()->prepare('UPDATE shop_devices SET login_hash = ?, login_uid = ?, login_ver = ? WHERE id = ?')->execute([hash('sha256', $t), $uid, $ver, $dev]);
    setcookie(login_cookie(), $t, ['expires' => time() + 400 * 86400, 'path' => '/', 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict']);
}
function remember_clear(int $dev): void {
    if ($dev) db()->prepare('UPDATE shop_devices SET login_hash = NULL, login_uid = NULL, login_ver = NULL WHERE id = ?')->execute([$dev]);
    setcookie(login_cookie(), '', ['expires' => time() - 3600, 'path' => '/', 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict']);
}
/** The token only works on the same phone (device not removed), for the same shop, and only while the password is unchanged (login_ver). */
function remember_login(): void {
    $t = (string)($_COOKIE[login_cookie()] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $t) || !shop_id()) return;
    $d = current_device(); if (!$d) return;
    $st = db()->prepare('SELECT login_uid, login_ver FROM shop_devices WHERE id = ? AND revoked = 0 AND shop_id = ? AND login_hash = ?');
    $st->execute([(int)$d['id'], (int)shop_id(), hash('sha256', $t)]);
    $r = $st->fetch(); if (!$r || !$r['login_uid']) return;
    session_regenerate_id(true);
    $_SESSION = ['uid' => (int)$r['login_uid'], 'dev' => (int)$d['id'], 'shop' => (int)shop_id(), 'ver' => (int)$r['login_ver'], 'last' => time(), 'born' => time(), 'csrf' => $_SESSION['csrf'] ?? bin2hex(random_bytes(32))];
}
/** Wrong password inside a logged-in session (cancel bill, change password): 5 in 15 minutes ends the session. */
function pin_guard_fail(string $why): never {
    $f = array_values(array_filter($_SESSION['pin_fails'] ?? [], fn($t) => $t > time() - 900)); $f[] = time();
    if (count($f) >= 5) { audit((int)($_SESSION['uid'] ?? 0) ?: null, 'pin_lockout', $why); remember_clear((int)($_SESSION['dev'] ?? 0)); $_SESSION = []; session_regenerate_id(true); fail('Too many wrong passwords. Please log in again.', 401); }
    $_SESSION['pin_fails'] = $f; usleep(400000); fail('Wrong password.', 403);
}
function need_auth(): array { $u = me(); if (!$u) fail('Please log in again.', 401); return $u; }
function need_owner(): array { $u = need_auth(); if ($u['role'] !== 'owner') fail('Only the owner can do this.', 403); return $u; }

function csrf_check(): void {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') return;
    $t = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if ($t === '' || empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $t)) fail('Security check failed. Please reload the page.', 403);
    $origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin !== '') {
        $p = parse_url($origin);
        $o = ($p['host'] ?? '') . (isset($p['port']) ? ':' . $p['port'] : '');
        if (strcasecmp($o, (string)($_SERVER['HTTP_HOST'] ?? '')) !== 0) fail('Request blocked.', 403);
    }
}

/* ---------------- validation ---------------- */
/** Scalar → string; arrays/objects are refused (stops "Array to string" crashes). */
function str_of(mixed $v, string $field = 'Value'): string {
    if ($v === null) return '';
    if (is_string($v)) return $v;
    if (is_int($v) || is_float($v)) return (string)$v;
    fail("$field: invalid value");
}
function clean(string $v): string { return trim((string)preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $v)); }
function v_str(mixed $v, string $field, int $max, bool $req = false): string {
    if ($v === null) $v = '';
    if (!is_string($v) && !is_int($v) && !is_float($v)) fail("$field: invalid value");
    $v = preg_replace('/\s+/u', ' ', clean((string)$v)) ?? '';
    if (!mb_check_encoding($v, 'UTF-8')) fail("$field: invalid text");
    if ($req && $v === '') fail("$field is required");
    if (mb_strlen($v) > $max) fail("$field is too long (max $max letters)");
    return $v;
}
function v_text(mixed $v, string $field, int $max): string {
    if (!is_string($v)) $v = '';
    $v = clean(str_replace("\r", '', $v));
    if (!mb_check_encoding($v, 'UTF-8')) fail("$field: invalid text");
    if (mb_strlen($v) > $max) fail("$field is too long");
    return $v;
}
function v_int(mixed $v, string $field, int $min, int $max): int {
    if (is_string($v) && preg_match('/^-?\d{1,10}$/', $v)) $v = (int)$v;
    if (!is_int($v) || $v < $min || $v > $max) fail("$field: please enter a number from $min to $max");
    return $v;
}
/** Money → paise (int). Accepts 1234, 1234.5, "1,234.50". */
function v_money(mixed $v, string $field): int {
    if (is_int($v) || is_float($v)) $v = (string)$v;
    if (!is_string($v)) fail("$field: enter a valid amount");
    $v = str_replace([',', ' ', '₹'], '', trim($v));
    if (!preg_match('/^\d{1,9}(\.\d{1,2})?$/', $v)) fail("$field: enter a valid amount");
    $p = (int)round(((float)$v) * 100);
    if ($p <= 0) fail("$field must be more than zero");
    return $p;
}
function v_phone(mixed $v): string {
    $v = preg_replace('/\D/', '', str_of($v)) ?? '';
    if ($v === '') return '';
    if (strlen($v) === 12 && str_starts_with($v, '91')) $v = substr($v, 2);
    if (!preg_match('/^[6-9]\d{9}$/', $v)) fail('Phone must be a 10-digit mobile number');
    return $v;
}
function v_gstin(mixed $v): string {
    $v = strtoupper(preg_replace('/\s/', '', str_of($v)) ?? '');
    if ($v === '') return '';
    if (!preg_match('/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', $v)) fail('GSTIN looks wrong. It has 15 letters/numbers, e.g. 37ABCDE1234F1Z5');
    return $v;
}
function v_pin(mixed $v): string {
    $v = str_of($v);
    if (!preg_match('/^\d{4,6}$/', $v)) fail('PIN must be 4 to 6 digits');
    return $v;
}
function v_hsn(mixed $v): string {
    $v = preg_replace('/\s/', '', str_of($v)) ?? '';
    if ($v !== '' && !preg_match('/^\d{4,8}$/', $v)) fail('HSN must be 4 to 8 digits');
    return $v;
}
function v_barcode(mixed $v): ?string {
    $v = preg_replace('/\s/', '', str_of($v)) ?? '';
    if ($v === '') return null;
    if (!preg_match('/^[0-9A-Za-z\-]{3,40}$/', $v)) fail('Barcode can only have letters, numbers and -');
    return $v;
}
function v_date(mixed $v, string $field): string {
    $v = str_of($v);
    $d = DateTime::createFromFormat('!Y-m-d', $v);
    if (!$d || $d->format('Y-m-d') !== $v) fail("$field: invalid date");
    return $v;
}
function money(int $paise): string { return number_format($paise / 100, 2, '.', ''); }
function to_paise(mixed $dec): int { return (int)round(((float)$dec) * 100); }

/* ---------------- audit ---------------- */
function audit(?int $uid, string $action, string $detail = ''): void {
    q('INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (?, ?, ?, ?, NOW())', [$uid, $action, mb_substr($detail, 0, 500), client_ip()]);
}

/* ---------------- CSV (safe against Excel formula injection) ---------------- */
function csv_cell(mixed $v): string {
    $s = (string)$v;
    if ($s !== '' && in_array($s[0], ['=', '+', '-', '@', "\t", "\r"], true) && !is_numeric($s)) $s = "'" . $s;
    return '"' . str_replace('"', '""', $s) . '"';
}
/** SRI-SAI-HOME-NEEDS: the shop name as a file-name part (CA and owner see whose file it is). */
function shop_file_name(): string {
    $n = strtoupper(trim((string)preg_replace('/[^A-Za-z0-9]+/', '-', (string)(q('SELECT shop_name FROM {settings} WHERE id = 1')->fetchColumn() ?: 'Shop')), '-'));
    return substr($n !== '' ? $n : 'SHOP', 0, 40);
}
function send_csv(string $filename, array $rows): never {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . preg_replace('/[^A-Za-z0-9._-]/', '_', $filename) . '"');
    echo "\xEF\xBB\xBF";
    foreach ($rows as $r) echo implode(',', array_map('csv_cell', $r)), "\r\n";
    exit;
}

/* small saved values (central kv table) */
function kv_read(string $k): ?string { $s = db()->prepare('SELECT v FROM kv WHERE k = ?'); $s->execute([$k]); $v = $s->fetchColumn(); return $v === false ? null : (string)$v; }
function kv_put(string $k, string $v): void { db()->prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)')->execute([$k, $v]); }
