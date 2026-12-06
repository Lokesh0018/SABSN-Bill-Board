<?php
/**
 * Shops, license keys, plans, devices.
 * A device works only after its license key is entered (license/activate). The key decides the shop; the shop decides
 * which tables (s<ID>_…) every query uses. Plans are monthly; after the paid date + GRACE_DAYS the shop is read-only.
 */
declare(strict_types=1);

const GRACE_DAYS = 3;          // days after valid_till that still work normally (with a red "Pay now" banner)
const KEY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';   // no 0/O, 1/I/L: easy to read out on the phone
const LICENSE_FAILS_PER_IP = 10;     // wrong keys per IP / hour
const LICENSE_FAILS_ALL = 200;       // wrong keys from everyone / hour

/** The three plans. Prices in rupees per month (the amount the shop pays). */
/** Plans with today's prices: the admin can change a price from the bot (💲 Prices), saved as kv price_<plan>. */
function plans(bool $fresh = false): array {
    static $p = null;
    if ($p === null || $fresh) {
        $p = base_plans();
        try { foreach (db()->query("SELECT k, v FROM kv WHERE k LIKE 'price\\_%'")->fetchAll() as $r) { $id = substr($r['k'], 6); if (isset($p[$id]) && ctype_digit($r['v']) && (int)$r['v'] >= 1) $p[$id]['price'] = (int)$r['v']; } }
        catch (Throwable $e) { /* no kv table yet: list prices */ }
    }
    return $p;
}
const PRICE_MAX = 99999;
const PLAN_GST_RATE = 18;   // GST on the plan price (SHM Technologies, GSTIN in the server config)
/** paise of GST on a plan price in rupees: ₹499 → 8982 (₹89.82) */
function plan_gst_paise(int $price): int { return (int)round($price * PLAN_GST_RATE); }
/** what the shop pays for one month, in paise: ₹499 + 18% = 58882 (₹588.82) */
function plan_total_paise(int $price): int { return $price * 100 + plan_gst_paise($price); }
/** a plan as the app shows it: price + GST + total (rupees) */
function plan_out(string $id, array $p): array { return ['id' => $id] + $p + ['gst' => plan_gst_paise($p['price']) / 100, 'total' => plan_total_paise($p['price']) / 100, 'gst_rate' => PLAN_GST_RATE]; }
/** the shop's own price for a plan (a test price in the config wins) */
function plan_for(array $shop, string $plan): array { return plan_of(array_merge($shop, ['plan' => $plan])); }
function base_plans(): array {
    return [
        'standard' => ['name' => 'Standard', 'price' => 499, 'tag' => 'For a small shop with one counter',
                       'features' => []],
        'pro'      => ['name' => 'Pro', 'price' => 699, 'tag' => 'Most shops pick this', 'popular' => true,
                       'features' => ['import', 'scan', 'reports_full', 'gst', 'gst_bills']],
        'advanced' => ['name' => 'Advanced', 'price' => 999, 'tag' => 'Everything, for growing shops',
                       'features' => ['import', 'scan', 'reports_full', 'gst', 'gst_bills', 'purchases', 'ca_pack', 'backup', 'priority']],
    ];
}
/** What each feature means, in the order shown on the plan cards. */
function plan_feature_list(): array {
    return [
        ['core', 'New Bill, Bills, Products, Customers'],
        ['core', 'A4 bill + 3-inch receipt, PDF, WhatsApp share'],
        ['core', 'Bills history + Excel download'],
        ['core', 'Basic reports: sales, bills, Cash / UPI'],
        ['core', 'Unlimited phones + computers (you see and remove them)'],
        ['import', 'Excel product import + bulk photos'],
        ['reports_full', 'Full reports: trends, top products, best day, customers'],
        ['gst', 'GST section: CMP-08, GSTR-4, HSN, reminders'],
        ['gst_bills', 'GST on bills (Tax Invoice, CGST / SGST / IGST)'],
        ['purchases', 'Purchase bills (supplier invoices)'],
        ['ca_pack', 'Send to CA pack + business report PDF'],
        ['backup', 'Full backup download'],
        ['priority', 'Priority support'],
    ];
}
function plan_of(array $shop): array {
    $p = plans()[$shop['plan']] ?? plans()['standard'];
    $t = (array)(cfg()['test_price'] ?? []);   // server config 'test_price' => [shop id => rupees]: a real-money test with a tiny amount for that one shop
    if (isset($shop['id'], $t[(int)$shop['id']])) $p['price'] = max(1, (int)$t[(int)$shop['id']]);
    return $p;
}
function has_feature(string $f, ?array $shop = null): bool {
    $shop ??= current_shop();
    return $shop !== null && in_array($f, plan_of($shop)['features'], true);
}

/* ---------------- keys ---------------- */
function key_new(): string {
    $a = KEY_ALPHABET; $k = '';
    for ($i = 0; $i < 12; $i++) $k .= $a[random_int(0, 31)];
    return substr($k, 0, 4) . '-' . substr($k, 4, 4) . '-' . substr($k, 8, 4);
}
/** Keys are shown as 7K2P-9QXM-4TDA (old keys were saved as SHM-7K2P-…; the "SHM-" is never shown, typing it still works). */
function key_show(?string $key): string { return (string)preg_replace('/^SHM-/', '', (string)$key); }
/** "shm 7k2p 9qxm 4tda" → "7K2P9QXM4TDA", or null when it can't be a key. */
function key_norm(string $raw): ?string {
    $k = strtoupper((string)preg_replace('/[^A-Za-z0-9]/', '', $raw));
    if (str_starts_with($k, 'SHM') && strlen($k) === 15) $k = substr($k, 3);
    return preg_match('/^[' . KEY_ALPHABET . ']{12}$/', $k) ? $k : null;
}
function key_hash(string $norm): string { return hash('sha256', 'shm-license|' . $norm); }
function key_hint(string $key): string { $k = key_show($key); return substr($k, 0, 4) . '-••••-' . substr($k, -4); }
/** The key is kept locked (AES-256-GCM) so the admin can see it again in the bot; logins only ever use its hash. */
function key_box(): string { $c = cfg(); return hash('sha256', 'shm-keybox|' . ($c['key_secret'] ?? ($c['db_pass'] . '|' . $c['db_name'] . '|' . ($c['tg_secret'] ?? ''))), true); }
function key_lock(string $key): string {
    $iv = random_bytes(12); $ct = openssl_encrypt($key, 'aes-256-gcm', key_box(), OPENSSL_RAW_DATA, $iv, $tag);
    return base64_encode($iv . $tag . $ct);
}
function key_unlock(?string $box): ?string {
    $raw = base64_decode((string)$box, true);
    if (!$raw || strlen($raw) < 29) return null;
    $k = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', key_box(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    return is_string($k) && key_norm($k) ? $k : null;
}
/** "Sri Sai Home Needs." = "sri sai home needs" — used to stop the same shop being added twice. */
function name_key(string $n): string { return (string)preg_replace('/[^a-z0-9]/', '', strtolower($n)); }

/* ---------------- this request's device + shop ---------------- */
function current_device(): ?array {
    static $d = false;
    if ($d !== false) return $d;
    $t = (string)($_COOKIE[DEVICE_COOKIE] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $t)) return $d = null;
    $row = db()->prepare('SELECT d.id, d.shop_id, d.last_used FROM shop_devices d JOIN shops s ON s.id = d.shop_id WHERE d.token_hash = ? AND d.revoked = 0');
    $row->execute([hash('sha256', $t)]);
    $d = $row->fetch() ?: null;
    if ($d && strtotime((string)$d['last_used']) < time() - 3600) db()->prepare('UPDATE shop_devices SET last_used = NOW() WHERE id = ?')->execute([$d['id']]);   // "used" = really used (at most one write an hour)
    return $d;
}
function current_shop(bool $fresh = false): ?array {
    static $s = false;
    if ($s !== false && !$fresh) return $s;
    $id = shop_id();
    if (!$id) return $s = null;
    $st = db()->prepare('SELECT * FROM shops WHERE id = ?'); $st->execute([$id]);
    return $s = ($st->fetch() ?: null);
}
/** Chooses the shop from the device cookie. Called once per API request. */
function shop_from_device(): void {
    $d = current_device();
    shop_use($d ? (int)$d['shop_id'] : null);
}

/* ---------------- dates + state ---------------- */
function ymd_add_days(string $ymd, int $days): string { return date('Y-m-d', strtotime("$ymd " . ($days >= 0 ? '+' : '') . "$days day")); }
/** Same day next month; 31 Jan → 28/29 Feb (never jumps into March). */
function add_month(string $ymd): string {
    [$y, $m, $d] = array_map('intval', explode('-', $ymd));
    $m++; if ($m > 12) { $m = 1; $y++; }
    $last = (int)date('t', mktime(0, 0, 0, $m, 1, $y));
    return sprintf('%04d-%02d-%02d', $y, $m, min($d, $last));
}
/** Next month's end on the shop's fixed billing day (31 → 30 Apr, 28/29 Feb, then 31 May again). */
const QUIET_DAYS = 60;   // not paid for 60+ days: shown apart in the bot, not counted as money to come
function add_month_day(string $ymd, int $day): string {
    [$y, $m] = array_map('intval', explode('-', $ymd));
    $m++; if ($m > 12) { $m = 1; $y++; }
    return sprintf('%04d-%02d-%02d', $y, $m, min(max(1, $day), (int)date('t', mktime(0, 0, 0, $m, 1, $y))));
}
function bill_day(array $shop): int { return (int)($shop['bill_day'] ?? 0) ?: (int)substr($shop['valid_till'], 8, 2); }
/** active · grace (works, red banner) · readonly (view + print only) · blocked (admin) */
function license_state(array $shop): string {
    if ($shop['status'] === 'blocked') return 'blocked';
    if ((int)($shop['first_paid'] ?? 1) === 0) return 'new';   // made by the admin, owner has not picked a plan + paid yet
    $today = date('Y-m-d');
    if ($today <= $shop['valid_till']) return 'active';
    if ($today <= ymd_add_days($shop['valid_till'], GRACE_DAYS)) return 'grace';
    return 'readonly';
}
function days_left(array $shop): int { return (int)round((strtotime($shop['valid_till']) - strtotime(date('Y-m-d'))) / 86400); }

/** What the app shows in the banner / My Plan. $full = logged in (devices + payments numbers). */
function license_public(array $shop, bool $full): array {
    $p = plan_of($shop);
    $r = ['shop' => $shop['name'], 'plan' => $shop['plan'], 'plan_name' => $p['name'], 'price' => $p['price'], 'gst' => plan_gst_paise($p['price']) / 100,
          'total' => plan_total_paise($p['price']) / 100, 'gst_rate' => PLAN_GST_RATE, 'state' => license_state($shop),
          'valid_till' => $shop['valid_till'], 'days_left' => days_left($shop), 'grace_days' => GRACE_DAYS,
          'readonly_from' => ymd_add_days($shop['valid_till'], GRACE_DAYS + 1), 'features' => $p['features']];
    if ($full) {
        $r['key_hint'] = key_show($shop['key_hint']);
        $r['devices_used'] = (int)db()->query('SELECT COUNT(*) FROM shop_devices WHERE revoked = 0 AND shop_id = ' . (int)$shop['id'])->fetchColumn();
        $r['online_pay'] = rzp_ready();
        $r['autopay'] = autopay_public($shop);
        $r['support_phone'] = (string)(cfg()['support_phone'] ?? '');
        $r['seller'] = ['name' => (string)(cfg()['seller_name'] ?? '') ?: 'SHM Technologies', 'address' => (string)(cfg()['seller_address'] ?? ''),
                        'gstin' => (string)(cfg()['seller_gstin'] ?? ''), 'email' => (string)(cfg()['seller_email'] ?? '')];   // printed on payment receipts
    }
    return $r;
}

/* ---------------- what each route needs ---------------- */
const ROUTE_FEATURES = [
    'POST products/import' => 'import', 'GET products/template' => 'import', 'POST products/photos' => 'import',
    'GET gst/overview' => 'gst', 'GET gst/cmp08' => 'gst', 'GET gst/gstr4' => 'gst', 'GET gst/hsn' => 'gst', 'POST gst/settings' => 'gst',
    'GET gst/split' => 'gst', 'POST gst/filed' => 'gst', 'POST gst/unfile' => 'gst',
    'POST settings/gst' => 'gst_bills',
    'GET purchases' => 'purchases', 'POST purchases/save' => 'purchases', 'POST purchases/delete' => 'purchases',
    'POST purchases/photo' => 'purchases', 'GET purchases/photo' => 'purchases',
    'GET gst/export' => 'ca_pack', 'GET gst/report' => 'ca_pack',
    'GET backup' => 'backup',
];
/** Work that still runs when the plan has ended (read-only) — logging in, paying, removing a lost phone. */
const READONLY_POSTS = ['POST dues/pay', 'POST auth/login', 'POST auth/logout', 'POST auth/setup', 'POST auth/pass-check', 'POST auth/password', 'POST pay/start', 'POST pay/check', 'POST pay/verify', 'POST autopay/start', 'POST autopay/verify', 'POST autopay/cancel',
                        'POST plan/request', 'POST devices/remove'];
const NO_SHOP_ROUTES = ['GET auth/me', 'POST license/activate', 'GET plans'];
/** A new shop (no payment yet) can log in, set up its login and pay — nothing else. */
const NEW_SHOP_ROUTES = ['GET auth/me', 'POST auth/login', 'POST auth/logout', 'POST auth/setup', 'POST auth/pass-check', 'GET plans', 'GET plan',
                         'POST pay/start', 'POST pay/check', 'POST pay/verify', 'POST autopay/start', 'POST autopay/verify', 'POST autopay/cancel', 'GET devices', 'POST devices/remove'];

function feature_name(string $f): string { foreach (plan_feature_list() as [$k, $label]) if ($k === $f) return $label; return $f; }
function cheapest_plan_with(string $f): string { foreach (plans() as $id => $p) if (in_array($f, $p['features'], true)) return $p['name']; return 'Advanced'; }

/** Stops the request when this device has no license, the shop is blocked or read-only, or the plan lacks the feature. */
function license_gate(string $key): void {
    if (!shop_id()) {
        if (in_array($key, NO_SHOP_ROUTES, true)) return;
        out(['error' => 'Enter your license key to use SHM Billing.', 'code' => 'license'], 403);
    }
    $shop = current_shop();
    if (!$shop) out(['error' => 'Enter your license key to use SHM Billing.', 'code' => 'license'], 403);
    $st = license_state($shop);
    if ($st === 'blocked' && !in_array($key, ['GET auth/me', 'POST auth/logout', 'GET plans'], true))
        out(['error' => 'This shop is paused by SHM Technologies. Please call them.', 'code' => 'blocked'], 403);
    if ($st === 'new' && !in_array($key, NEW_SHOP_ROUTES, true))   // new shop: only "Pick your plan" + paying work
        out(['error' => 'Pick your plan and pay to start billing.', 'code' => 'newshop'], 403);
    if ($st === 'readonly' && str_starts_with($key, 'POST ') && !in_array($key, READONLY_POSTS, true))
        out(['error' => 'Your plan ended on ' . date('d M Y', strtotime($shop['valid_till'])) . '. Pay in My Plan to make new bills. Old bills can still be opened and printed.', 'code' => 'readonly'], 403);
    $f = ROUTE_FEATURES[$key] ?? null;
    if ($f && !has_feature($f, $shop))
        out(['error' => feature_name($f) . ' is in the ' . cheapest_plan_with($f) . ' plan. Open My Plan to upgrade.', 'code' => 'feature', 'feature' => $f], 403);
}

/* ---------------- routes ---------------- */
function r_plans(): never {
    $list = [];
    foreach (plans() as $id => $p) $list[] = plan_out($id, $p);
    out(['plans' => $list, 'features' => array_map(fn($x) => ['id' => $x[0], 'label' => $x[1]], plan_feature_list()), 'grace_days' => GRACE_DAYS]);
}

/** IPv6 addresses are counted per /64 network (one home or phone gets a whole /64), IPv4 per address. */
function ip_group(string $ip): string {
    if (str_contains($ip, ':') && ($bin = @inet_pton($ip)) !== false && strlen($bin) === 16) return bin2hex(substr($bin, 0, 8)) . '::/64';
    return $ip;
}
function license_blocked_ip(string $ip): ?string {
    $st = db()->prepare('SELECT COUNT(*) FROM license_attempts WHERE ip = ? AND ok = 0 AND at > NOW() - INTERVAL 1 HOUR'); $st->execute([$ip]);
    if ((int)$st->fetchColumn() >= LICENSE_FAILS_PER_IP) return 'Too many wrong keys. Try again in one hour.';
    if ((int)db()->query('SELECT COUNT(*) FROM license_attempts WHERE ok = 0 AND at > NOW() - INTERVAL 1 HOUR')->fetchColumn() >= LICENSE_FAILS_ALL)
        return 'Key checks are paused for a while. Please try again later.';
    return null;
}

/** Enter the license key on this phone / computer. */
function r_license_activate(): never {
    $b = body();
    $ip = ip_group(client_ip());
    $pdo = db();
    $pdo->query("SELECT GET_LOCK('shm_license', 10)");
    if ($why = license_blocked_ip($ip)) fail($why, 429);
    $norm = key_norm(str_of($b['key'] ?? '', 'License key'));
    $st = $pdo->prepare('SELECT * FROM shops WHERE key_hash = ?'); $st->execute([$norm ? key_hash($norm) : '-']);
    $shop = $st->fetch() ?: null;
    $pdo->prepare('INSERT INTO license_attempts (ip, ok, at) VALUES (?, ?, NOW())')->execute([$ip, $shop ? 1 : 0]);
    if (!$shop) { $pdo->query("SELECT RELEASE_LOCK('shm_license')"); usleep(random_int(300000, 600000)); fail($norm ? 'This license key is not right. Please check the key you received.' : 'A license key looks like XXXX-XXXX-XXXX.', 403); }
    if ($shop['status'] === 'blocked') fail('This shop is paused by SHM Technologies. Please call them.', 403);
    $pdo->exec('DELETE FROM license_attempts WHERE at < NOW() - INTERVAL 2 DAY');

    $install = str_of($b['install'] ?? '', 'Install');
    $install = preg_match('/^[A-Za-z0-9_-]{8,80}$/', $install) ? hash('sha256', 'inst|' . $install) : '';
    $pdo->beginTransaction();
    $pdo->query('SELECT id FROM shops WHERE id = ' . (int)$shop['id'] . ' FOR UPDATE');
    $same = null;
    if ($install !== '') { $x = $pdo->prepare('SELECT id FROM shop_devices WHERE shop_id = ? AND install_id = ? AND revoked = 0 LIMIT 1'); $x->execute([$shop['id'], $install]); $same = $x->fetchColumn() ?: null; }
    $t = bin2hex(random_bytes(32));
    if ($same) {   // the same phone app entering the key again (app data cleared): reuse its place
        $pdo->prepare('UPDATE shop_devices SET token_hash = ?, last_used = NOW() WHERE id = ?')->execute([hash('sha256', $t), $same]);   // keeps the name the owner gave it
        $dev = (int)$same;
    } else {
        // v2.3: no phone limit on any plan; the owner sees every phone in Settings → Phone app & devices and removes old ones
        $pdo->prepare('INSERT INTO shop_devices (shop_id, token_hash, install_id, name, last_used) VALUES (?, ?, ?, ?, NOW())')->execute([$shop['id'], hash('sha256', $t), $install, device_name()]);
        $dev = (int)$pdo->lastInsertId();
    }
    $pdo->commit();
    setcookie(DEVICE_COOKIE, $t, ['expires' => time() + 400 * 86400, 'path' => '/', 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict']);
    $_SESSION = ['csrf' => bin2hex(random_bytes(32))];
    session_regenerate_id(true);
    admin_log((int)$shop['id'], 'activate', device_name() . ($same ? ' (same phone again)' : ''));
    shop_use((int)$shop['id']);
    $hasOwner = (int)q("SELECT COUNT(*) FROM {users} WHERE role = 'owner' AND active = 1")->fetchColumn() > 0;
    $setup = (int)$shop['pin_reset'] === 1 || !$hasOwner;
    out(['ok' => true, 'csrf' => $_SESSION['csrf'], 'setup' => $setup, 'login_reset' => $setup && $hasOwner, 'license' => license_public($shop, false), 'device' => $dev,
         'settings' => q('SELECT shop_name, tagline, bill_header FROM {settings} WHERE id = 1')->fetch()]);
}

/** My Plan screen: plan, dates, devices, payments. */
function r_plan(): never {
    need_owner();
    autopay_sync(current_shop(), 120);   // a charge whose webhook never came is found here
    $shop = current_shop(true);
    $st = db()->prepare("SELECT id, plan, amount, gst_paise, method, status, rzp_payment_id, period_from, period_to, paid_at, created_at FROM payments WHERE shop_id = ? AND status = 'paid' ORDER BY paid_at DESC, id DESC LIMIT 36");
    $st->execute([$shop['id']]);
    $pays = array_map(fn($r) => ['id' => (int)$r['id'], 'receipt' => receipt_no((int)$r['id']), 'plan' => plans()[$r['plan']]['name'] ?? $r['plan'], 'amount' => (int)$r['amount'] / 100, 'gst' => (int)$r['gst_paise'] / 100,
        'method' => $r['method'], 'ref' => (string)$r['rzp_payment_id'], 'from' => $r['period_from'], 'to' => $r['period_to'], 'paid_at' => (string)$r['paid_at']], $st->fetchAll());
    $list = []; foreach (plans() as $id => $p) $list[] = plan_out($id, plan_for($shop, $id));
    $req = db()->prepare("SELECT v FROM kv WHERE k = ?"); $req->execute(['plan_req_' . $shop['id']]);
    out(['license' => license_public($shop, true), 'payments' => $pays, 'plans' => $list,
         'features' => array_map(fn($x) => ['id' => $x[0], 'label' => $x[1]], plan_feature_list()), 'requested' => (string)($req->fetchColumn() ?: '')]);
}
function receipt_no(int $id): string { return 'SHM-R-' . str_pad((string)$id, 5, '0', STR_PAD_LEFT); }

/** Owner asks to change plan → Telegram message to the admin with Approve / Not now. */
function r_plan_request(): never {
    $o = need_owner();
    $shop = current_shop();
    $plan = str_of(body()['plan'] ?? '', 'Plan');
    if (!isset(plans()[$plan])) fail('Choose a plan.');
    if ($plan === $shop['plan']) fail('You are already on this plan.');
    $last = db()->prepare('SELECT v FROM kv WHERE k = ?'); $last->execute(['plan_req_' . $shop['id']]); $last = (string)($last->fetchColumn() ?: '');
    if ($last !== '' && strtotime(substr($last, strpos($last, '|') + 1)) > time() - 600) fail('Your request was sent. SHM Technologies will switch your plan soon.', 429);
    db()->prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)')->execute(['plan_req_' . $shop['id'], $plan . '|' . date('Y-m-d H:i')]);
    $from = plan_of($shop); $to = plans()[$plan];
    tg_admins("🔄 <b>" . h($shop['name']) . "</b> wants to change plan\n" . h($from['name']) . " ₹{$from['price']} → <b>" . h($to['name']) . " ₹{$to['price']}</b>/month",
              [[['text' => '✅ Yes, switch to ' . $to['name'], 'callback_data' => "setplan:{$shop['id']}:$plan:req"], ['text' => 'Not now', 'callback_data' => "planno:{$shop['id']}"]]]);
    audit((int)$o['id'], 'plan_request', $plan);
    out(['ok' => true]);
}

/* ---------------- shops (used by the Telegram bot) ---------------- */
/** Makes the shop row, its own tables and its first settings row. Returns [shop id, license key]. */
function shop_create(string $name, string $phone, string $plan, string $validTill, bool $paid = true): array {
    if (!isset(plans()[$plan])) throw new InvalidArgumentException('plan');
    $pdo = db();
    for ($i = 0; $i < 5; $i++) {
        $key = key_new();
        try {
            $pdo->prepare('INSERT INTO shops (name, owner_phone, plan, valid_till, bill_day, first_paid, key_hash, key_hint, key_enc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$name, $phone, $plan, $validTill, (int)substr($validTill, 8, 2), $paid ? 1 : 0, key_hash((string)key_norm($key)), key_hint($key), key_lock($key)]);
            break;
        } catch (PDOException $e) { if ($i === 4 || $e->getCode() !== '23000') throw $e; }
    }
    $id = (int)$pdo->lastInsertId();
    create_shop_tables($id, $name);
    admin_log($id, 'shop_create', $paid ? "$name · $plan · till $validTill" : "$name · waiting for the owner to pick a plan and pay");
    return [$id, $key];
}
function create_shop_tables(int $id, string $name): void {
    $p = shop_prefix($id);
    $sql = str_replace('{p}', $p, (string)file_get_contents(dirname(__DIR__, 2) . '/sql/shop-tables.sql'));
    foreach (array_filter(array_map('trim', preg_split('/;\s*\n/', (string)preg_replace('/^--.*$/m', '', $sql)))) as $stmt) db()->exec($stmt);
    db()->prepare("INSERT IGNORE INTO `{$p}settings` (id, shop_name, terms) VALUES (1, ?, ?)")
        ->execute([$name, "Goods once sold will not be taken back or exchanged.\nOur responsibility ceases once the goods leave our premises."]);
}
function shop_new_key(int $id): string {
    $key = key_new();
    db()->prepare('UPDATE shops SET key_hash = ?, key_hint = ?, key_enc = ? WHERE id = ?')->execute([key_hash((string)key_norm($key)), key_hint($key), key_lock($key), $id]);
    admin_log($id, 'new_key', key_hint($key));
    return $key;
}
function shop_get(int $id): ?array { $st = db()->prepare('SELECT * FROM shops WHERE id = ?'); $st->execute([$id]); return $st->fetch() ?: null; }

/**
 * Adds one paid month. Paid on time or within the grace days → continues from the old end date (no gap, no free days).
 * Paid later (read-only time) → starts today.
 * Returns [from, to].
 */
function next_period(array $shop): array {
    $today = date('Y-m-d');
    if ((int)($shop['first_paid'] ?? 1) === 0) return [$today, ymd_add_days(add_month($today), -1)];   // first payment: the month starts on the day they pay
    if ($today <= ymd_add_days($shop['valid_till'], GRACE_DAYS)) return [ymd_add_days($shop['valid_till'], 1), add_month_day($shop['valid_till'], bill_day($shop))];   // same billing day every month, no drift
    return [$today, ymd_add_days(add_month($today), -1)];   // paid long after: a new cycle starts today (billing day moves to the new end)
}

function admin_log(?int $shop, string $action, string $detail = ''): void {
    db()->prepare('INSERT INTO admin_log (shop_id, action, detail, at) VALUES (?, ?, ?, NOW())')->execute([$shop, $action, mb_substr($detail, 0, 500)]);
}
