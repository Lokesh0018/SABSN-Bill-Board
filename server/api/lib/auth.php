<?php
/** Login (mobile number + password), first-time setup, password / mobile change, devices. One owner login per shop, shared by its staff. */
declare(strict_types=1);

const FAILS_PER_DEVICE   = 5;    // wrong passwords allowed per device / 15 min
const FAILS_PER_IP       = 5;    // wrong passwords from new devices on one IP / 15 min (x2)
const FAILS_UNKNOWN_HOUR = 20;   // wrong passwords from ALL new devices of a shop together / hour

function public_settings(): array {
    $s = q('SELECT shop_name, tagline, bill_header, address, phone1, phone2, gstin, jurisdiction, terms, next_bill_no, print_mode, gst_scheme, comp_rate, bill_gst_on, bill_gst_rate, bill_gst_mode FROM {settings} WHERE id = 1')->fetch();
    $s['next_bill_no'] = (int)$s['next_bill_no']; $s['comp_rate'] = (float)$s['comp_rate'];
    if ($s['gstin'] === '') $s['gst_scheme'] = 'none';   // no GSTIN = no GST anywhere (plain BILL)
    $s['bill_gst_on'] = (int)$s['bill_gst_on'] === 1 && has_feature('gst_bills') && $s['gst_scheme'] === 'regular'; $s['bill_gst_rate'] = (float)$s['bill_gst_rate'];
    return $s;
}

/** This device's activated license slot (set by license/activate), or null. */
function trusted_device_id(): ?int { $d = current_device(); return $d ? (int)$d['id'] : null; }
function device_name(): string {
    $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
    if (preg_match('#SHMBillingApp/[\w.-]{1,20} \((Android [\d.]{1,8}); ([^)]{1,40})\)#', $ua, $m))   // the phone app
        return mb_substr(preg_replace('/[^\w .·()-]/u', '', "Phone app · {$m[2]} · {$m[1]}") ?? 'Phone app', 0, 100);
    $os = str_contains($ua, 'Android') ? 'Android' : (str_contains($ua, 'iPhone') ? 'iPhone' : (str_contains($ua, 'Windows') ? 'Windows' : (str_contains($ua, 'Mac') ? 'Mac' : 'Device')));
    $br = str_contains($ua, 'Edg/') ? 'Edge' : (str_contains($ua, 'Chrome') ? 'Chrome' : (str_contains($ua, 'Firefox') ? 'Firefox' : (str_contains($ua, 'Safari') ? 'Safari' : 'Browser')));
    return mb_substr(preg_replace('/[^\w .·()-]/u', '', "$os · $br") ?? 'Device', 0, 100);
}

function v_password(mixed $v, string $field = 'Password'): string {
    if (!is_string($v)) fail("$field: please type a password");
    if (mb_strlen($v) < 6) fail("$field must have at least 6 letters or numbers.");
    if (mb_strlen($v) > 64) fail("$field is too long (max 64).");
    return $v;
}
function owner_row(): ?array { return q("SELECT id, name, role, phone, pin_hash, login_ver FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")->fetch() ?: null; }
/** True when $password is the owner's password (always runs one hash check, so timing does not tell anything). */
function password_ok(?array $u, string $password): bool {
    static $dummy = '$2y$10$rfOeKfShlN6JoZ6y/n.zcu3oGDTPKDBPxqYWJhu.C7Uec/3dr/NeO';
    return password_verify($password, $u['pin_hash'] ?? $dummy) && $u !== null;
}
function check_own_password(array $u, mixed $password, string $why): void {
    if (!is_string($password) || $password === '') fail('Please type your password.', 400);
    if (mb_strlen($password) < 6 || mb_strlen($password) > 64) { usleep(300000); fail('Wrong password.', 403); }   // can never be right: not counted
    $row = q('SELECT id, pin_hash FROM {users} WHERE id = ? AND active = 1', [(int)$u['id']])->fetch() ?: null;
    if (!password_ok($row, $password)) pin_guard_fail($why);
}

/** Every login comes from an activated device. 5 wrong passwords lock that device for 15 minutes; devices that never logged in
    are all stopped once the shop has 20 wrong passwords in an hour (someone with the key guessing from many devices). */
function login_blocked(?int $dev, string $ip): ?string {
    $n = (int)q('SELECT COUNT(*) FROM {login_attempts} WHERE device_id = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE', [(int)$dev])->fetchColumn();
    if ($n >= FAILS_PER_DEVICE) return 'Too many wrong passwords. Try again in 15 minutes.';
    $known = (bool)q('SELECT 1 FROM {login_attempts} WHERE device_id = ? AND success = 1 LIMIT 1', [(int)$dev])->fetchColumn();
    if (!$known) {
        $ipn = (int)q('SELECT COUNT(*) FROM {login_attempts} WHERE ip = ? AND success = 0 AND at > NOW() - INTERVAL 15 MINUTE AND (device_id IS NULL OR device_id <> ?)', [$ip, (int)$dev])->fetchColumn();
        if ($ipn >= FAILS_PER_IP * 2) return 'Too many wrong passwords. Try again in 15 minutes.';
        $all = (int)q('SELECT COUNT(*) FROM {login_attempts} WHERE success = 0 AND at > NOW() - INTERVAL 1 HOUR')->fetchColumn();
        if ($all >= FAILS_UNKNOWN_HOUR) return 'New phones are blocked for a while because of many wrong passwords. Use a phone that logged in before.';
    }
    return null;
}

function r_auth_me(): never {
    if (!shop_id()) out(['license' => false, 'csrf' => $_SESSION['csrf']]);   // fresh install: only the license key screen
    $u = me();
    $shop = current_shop();
    if ($u && $shop['sub_id'] && days_left($shop) <= 0) { autopay_sync($shop, 1200); $shop = current_shop(true); }
    $owner = owner_row();
    $reset = (int)$shop['pin_reset'] === 1;
    $s = public_settings();
    out(['user' => $u, 'csrf' => $_SESSION['csrf'], 'setup' => $reset || !$owner, 'login_reset' => $reset && $owner !== null, 'license' => license_public($shop, (bool)$u),
         'settings' => $u ? $s : ['shop_name' => $s['shop_name'], 'tagline' => $s['tagline'], 'bill_header' => $s['bill_header'], 'address' => $owner ? '' : $s['address'], 'gstin' => $owner ? '' : $s['gstin']]]);
}

/**
 * First time on a shop: mobile + password + address + GSTIN (shop name comes from the admin).
 * After the admin pressed "Reset login": only a new mobile + password (the shop details stay).
 */
function r_auth_setup(): never {
    $b = body();
    $ip = client_ip(); $dev = trusted_device_id();
    if (!$dev) fail('Enter your license key first.', 403);
    q("SELECT GET_LOCK(?, 10)", ['shm_login_' . shop_id()]);
    if ($why = login_blocked($dev, $ip)) fail($why, 429);
    $phone = v_phone($b['phone'] ?? '');
    if ($phone === '') fail('Please type your 10-digit mobile number.');
    $pass = v_password($b['password'] ?? null);
    $pdo = db(); $pdo->beginTransaction();
    $srow = $pdo->query('SELECT pin_reset, reset_code FROM shops WHERE id = ' . (int)shop_id() . ' FOR UPDATE')->fetch();
    $reset = (int)$srow['pin_reset'] === 1;
    $owner = q("SELECT id FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1 FOR UPDATE")->fetchColumn();
    if ($owner && !$reset) { $pdo->rollBack(); fail('Login is already set up. Please log in.', 409); }
    if ($owner) {   // login reset: only with the one-time code SHM Technologies gave the owner
        $code = preg_replace('/\D/', '', is_string($b['code'] ?? null) ? $b['code'] : '') ?? '';
        if (!$srow['reset_code'] || !hash_equals((string)$srow['reset_code'], hash('sha256', 'reset|' . shop_id() . '|' . $code))) {
            $pdo->rollBack(); q('INSERT INTO {login_attempts} (ip, device_id, success, at) VALUES (?, ?, 0, NOW())', [$ip, $dev]); usleep(400000);
            fail('The reset code is not right. Ask SHM Technologies for the code.', 403);
        }
    }
    $hash = password_hash($pass, PASSWORD_DEFAULT);
    if ($owner) {
        q('UPDATE {users} SET phone = ?, pin_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [$phone, $hash, (int)$owner]);   // every other phone is logged out
        $id = (int)$owner;
    } else {
        $address = v_str($b['address'] ?? '', 'Address', 255, true);
        $gstin = v_gstin($b['gstin'] ?? '');
        q("INSERT INTO {users} (name, role, phone, pin_hash) VALUES ('Owner', 'owner', ?, ?)", [$phone, $hash]);
        $id = (int)$pdo->lastInsertId();
        q("UPDATE {settings} SET address = ?, phone1 = ?, gstin = ?, gst_scheme = ? WHERE id = 1", [$address, $phone, $gstin, $gstin === '' ? 'none' : 'composition']);
    }
    $pdo->prepare('UPDATE shops SET pin_reset = 0, reset_code = NULL, owner_phone = ? WHERE id = ?')->execute([$phone, shop_id()]);
    $pdo->commit();
    audit($id, 'setup', $owner ? 'login reset by admin' : 'owner login + shop details created');
    finish_login(q('SELECT id, name, role, login_ver FROM {users} WHERE id = ?', [$id])->fetch(), $dev);
}

function r_auth_login(): never {
    $b = body();
    $phone = preg_replace('/\D/', '', is_string($b['phone'] ?? null) ? $b['phone'] : '') ?? '';
    if (strlen($phone) === 12 && str_starts_with($phone, '91')) $phone = substr($phone, 2);
    $pass = is_string($b['password'] ?? null) ? $b['password'] : '';
    $ip = client_ip();
    $dev = trusted_device_id();
    q("SELECT GET_LOCK(?, 10)", ['shm_login_' . shop_id()]);   // released when the request ends
    if ($why = login_blocked($dev, $ip)) fail($why, 429);
    $o = owner_row();
    $ok = password_ok($o, $pass) && $o !== null && hash_equals((string)$o['phone'], $phone);
    q('INSERT INTO {login_attempts} (ip, device_id, success, at) VALUES (?, ?, ?, NOW())', [$ip, $dev, $ok ? 1 : 0]);
    if (!$ok) { usleep(random_int(250000, 450000)); audit(null, 'login_fail', $ip); fail('Wrong mobile number or password.', 401); }
    q('DELETE FROM {login_attempts} WHERE at < NOW() - INTERVAL 30 DAY');
    audit((int)$o['id'], 'login', device_label($dev));
    finish_login($o, $dev);
}
function device_label(?int $dev): string { return (string)(db()->query('SELECT name FROM shop_devices WHERE id = ' . (int)$dev)->fetchColumn() ?: 'device'); }

function finish_login(array $u, ?int $dev): never {
    session_regenerate_id(true);
    if (!$dev) fail('Enter your license key first.', 403);
    q('UPDATE shop_devices SET last_used = NOW() WHERE id = ?', [$dev]);
    $_SESSION = ['uid' => (int)$u['id'], 'dev' => $dev, 'shop' => shop_id(), 'ver' => (int)($u['login_ver'] ?? 0), 'last' => time(), 'born' => time(), 'csrf' => bin2hex(random_bytes(32))];
    remember_set($dev, (int)$u['id'], (int)($u['login_ver'] ?? 0));   // stays logged in on this phone until "Log out"
    q('UPDATE {users} SET last_login = NOW() WHERE id = ?', [(int)$u['id']]);
    out(['user' => ['id' => (int)$u['id'], 'name' => $u['name'], 'role' => $u['role']], 'csrf' => $_SESSION['csrf'], 'settings' => public_settings(), 'license' => license_public(current_shop(true), true)]);
}

function r_auth_logout(): never {
    $u = me();
    if ($u) audit((int)$u['id'], 'logout');
    remember_clear((int)($_SESSION['dev'] ?? (current_device()['id'] ?? 0)));   // "Log out" = really out on this phone
    $_SESSION = [];
    session_regenerate_id(true);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    out(['ok' => true, 'csrf' => $_SESSION['csrf']]);
}

/** Change password (old one needed). Every other phone is logged out; this one stays in. */
function r_auth_password(): never {
    $u = need_owner();
    $b = body();
    check_own_password($u, $b['old'] ?? null, 'old password');
    $new = v_password($b['new'] ?? null, 'New password');
    q('UPDATE {users} SET pin_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [password_hash($new, PASSWORD_DEFAULT), (int)$u['id']]);
    $_SESSION['ver'] = (int)q('SELECT login_ver FROM {users} WHERE id = ?', [(int)$u['id']])->fetchColumn();
    remember_set((int)$_SESSION['dev'], (int)$u['id'], (int)$_SESSION['ver']);   // this phone stays in; every other phone is out
    audit((int)$u['id'], 'password_change');
    out(['ok' => true]);
}
/** Change the login mobile number (password needed). Also used as the shop phone on bills when that was the same. */
function r_auth_phone(): never {
    $u = need_owner();
    $b = body();
    check_own_password($u, $b['password'] ?? null, 'phone change');
    $phone = v_phone($b['phone'] ?? '');
    if ($phone === '') fail('Please type a 10-digit mobile number.');
    $old = (string)q('SELECT phone FROM {users} WHERE id = ?', [(int)$u['id']])->fetchColumn();
    q('UPDATE {users} SET phone = ? WHERE id = ?', [$phone, (int)$u['id']]);
    q('UPDATE {settings} SET phone1 = ? WHERE id = 1 AND (phone1 = ? OR phone1 = \'\')', [$phone, $old]);
    db()->prepare('UPDATE shops SET owner_phone = ? WHERE id = ?')->execute([$phone, shop_id()]);
    audit((int)$u['id'], 'phone_change', "$old -> $phone");
    out(['ok' => true, 'settings' => public_settings()]);
}

/** Confirms the logged-in person's password (before turning on fingerprint unlock in the app). */
function r_auth_pass_check(): never {
    $u = need_auth();
    check_own_password($u, body()['password'] ?? null, 'password check');
    out(['ok' => true]);
}
/** Login mobile of this shop (shown in Settings). */
function r_auth_account(): never {
    $u = need_owner();
    out(['phone' => (string)q('SELECT phone FROM {users} WHERE id = ?', [(int)$u['id']])->fetchColumn()]);
}

/* ---------------- devices (owner): name a phone, remove a lost phone ---------------- */
function r_devices_list(): never {
    need_owner();
    $rows = q('SELECT id, name, created_at, last_used FROM shop_devices WHERE shop_id = ? AND revoked = 0 ORDER BY last_used IS NULL, last_used DESC LIMIT 300', [shop_id()])->fetchAll();
    out(['devices' => array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'] ?: 'Device', 'since' => substr((string)$r['created_at'], 0, 10), 'last_used' => (string)($r['last_used'] ?? $r['created_at']), 'current' => (int)$r['id'] === (int)($_SESSION['dev'] ?? 0)], $rows)]);
}
function r_devices_remove(): never {
    $o = need_owner();
    $id = v_int(body()['id'] ?? null, 'id', 1, PHP_INT_MAX);
    if ($id === (int)($_SESSION['dev'] ?? 0)) fail('This is the device you are using now.');
    $n = q('UPDATE shop_devices SET revoked = 1 WHERE id = ? AND shop_id = ? AND revoked = 0', [$id, shop_id()])->rowCount();
    if (!$n) fail('Device not found.', 404);
    audit((int)$o['id'], 'device_remove', "#$id");
    out(['ok' => true]);
}
function r_devices_rename(): never {
    $o = need_owner();
    $b = body();
    $id = v_int($b['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $name = v_str($b['name'] ?? '', 'Name', 40, true);
    $n = q('UPDATE shop_devices SET name = ? WHERE id = ? AND shop_id = ? AND revoked = 0', [$name, $id, shop_id()])->rowCount();
    if (!$n && !q('SELECT 1 FROM shop_devices WHERE id = ? AND shop_id = ? AND revoked = 0', [$id, shop_id()])->fetchColumn()) fail('Device not found.', 404);
    audit((int)$o['id'], 'device_rename', "#$id $name");
    out(['ok' => true]);
}

/* ---------------- staff (owner only) — one shared login per shop; separate staff logins stay off ---------------- */
function r_users_list(): never {
    need_owner();
    out(['users' => q('SELECT id, name, role, last_login FROM {users} WHERE active = 1 ORDER BY role = "owner" DESC, name')->fetchAll()]);
}
function r_users_add(): never {
    need_owner();
    fail('Staff use the same login as the owner (same mobile + password).', 403);
}
function r_users_remove(): never {
    $o = need_owner();
    $id = v_int(body()['id'] ?? null, 'id', 1, PHP_INT_MAX);
    $n = q("UPDATE {users} SET active = 0 WHERE id = ? AND role = 'staff'", [$id])->rowCount();
    if (!$n) fail('Staff member not found.', 404);
    audit((int)$o['id'], 'staff_remove', (string)$id);
    out(['ok' => true]);
}
