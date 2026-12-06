"""
SHM Billing — security attack tests (run against the LOCAL test server only).
Each test tries to break the app the way an attacker would. PASS = the attack failed.
Usage: python tests/security_test.py
"""
import io, os, re, sys, json, zipfile, subprocess, threading, secrets
import requests
import shmlic  # v2: device with the test shop license + per-shop tables

BASE = os.environ.get('SHM_URL', 'http://127.0.0.1:8090/')
API = BASE + 'api/index.php'
OWNER_PIN = '482913'
STAFF_PIN = '739104'
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', 'shm_billing']
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, 'designs', 'img', 'mattress-white.jpg')
results = []

def check(ok, name, info=''):
    results.append((bool(ok), name, info))
    print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))

def sql(q):
    return subprocess.run(MYSQL + ['-N', '-e', q], capture_output=True, text=True).stdout.strip()

def reset_login_attempts():
    sql('DELETE FROM login_attempts')

class Client:
    def __init__(self, device=True):   # v2: every client is its own new device with the shop's license key (device=False: no key)
        self.s = shmlic.raw_session()
        if device: shmlic.new_device(self.s)
        self.csrf = self.s.get(API, params={'r': 'auth/me'}).json()['csrf']
    def get(self, r, **params):
        return self.s.get(API, params={'r': r, **params})
    def post(self, r, js=None, csrf=True, headers=None, **kw):
        h = {'X-CSRF-Token': self.csrf} if csrf else {}
        h.update(headers or {})
        return self.s.post(API, params={'r': r}, json=js, headers=h, **kw)
    def login(self, pin):
        r = self.post('auth/login', shmlic.login_body(pin))
        if r.status_code == 200: self.csrf = r.json()['csrf']
        return r

def main():
    reset_login_attempts()
    owner = Client(); assert owner.login(OWNER_PIN).status_code == 200, 'owner login failed (check OWNER_PIN)'
    sql("UPDATE settings SET bill_gst_on=0")   # price checks below expect bills without GST

    print('\n[1] Pages that need login refuse anonymous visitors')
    anon = Client()
    for r, m in [('users', 'GET'), ('products', 'GET'), ('bills', 'GET'), ('bills/get', 'GET'), ('reports', 'GET'), ('backup', 'GET'),
                 ('bills/export', 'GET'), ('products/template', 'GET'), ('customers/lookup', 'GET'),
                 ('gst/overview', 'GET'), ('gst/cmp08', 'GET'), ('gst/gstr4', 'GET'), ('gst/hsn', 'GET'), ('gst/export', 'GET'), ('purchases', 'GET')]:
        res = anon.get(r, id=1, phone='9392891793')
        check(res.status_code == 401, f'anonymous GET {r} → 401', res.status_code)
    for r in ['products/save', 'products/hide', 'bills', 'bills/cancel', 'settings', 'users/add', 'users/remove', 'auth/password', 'products/import', 'products/photos', 'products/photo',
              'gst/settings', 'gst/filed', 'gst/unfile', 'purchases/save', 'purchases/delete']:
        res = anon.post(r, {})
        check(res.status_code == 401, f'anonymous POST {r} → 401', res.status_code)

    print('\n[2] Forged requests from other websites (CSRF) are blocked')
    for r in ['bills', 'products/save', 'settings', 'users/add', 'auth/logout', 'purchases/save', 'gst/filed']:
        res = owner.post(r, {}, csrf=False)
        check(res.status_code == 403, f'POST {r} without security token → 403', res.status_code)
        res = owner.s.post(API, params={'r': r}, json={}, headers={'X-CSRF-Token': 'a' * 64})
        check(res.status_code == 403, f'POST {r} with fake token → 403', res.status_code)
    res = owner.post('settings', {}, headers={'Origin': 'https://evil.example'})
    check(res.status_code == 403, 'POST from another website (Origin) → 403', res.status_code)

    print('\n[3] Owner-only app: no other login can exist')
    sql("UPDATE users SET active=0 WHERE role='staff'")
    res = owner.post('users/add', {'name': 'SecTest Staff', 'pin': STAFF_PIN})
    check(res.status_code == 403 and int(sql("SELECT COUNT(*) FROM users WHERE active=1 AND role='staff'")) == 0, 'owner cannot create staff logins (403, none created)', res.status_code)
    ph = subprocess.run([r'C:\xampp\php\php.exe', '-r', f"echo password_hash('{STAFF_PIN}', PASSWORD_DEFAULT);"], capture_output=True, text=True).stdout
    sql(f"INSERT INTO users (name, role, pin_hash, active) VALUES ('SecTest Old Staff', 'staff', '{ph}', 1)")
    check(Client().login(STAFF_PIN).status_code == 401, 'an old staff account left in the database still cannot log in (401)')
    sql("UPDATE users SET active=0 WHERE role='staff'")
    for r in ['users', 'reports', 'backup', 'bills/export', 'products/template', 'gst/overview', 'purchases']:
        res = Client().get(r)
        check(res.status_code == 401, f'not logged in GET {r} → 401', res.status_code)
    reset_login_attempts()

    print('\n[5] PIN guessing is stopped (brute force)')
    reset_login_attempts()
    guess = Client()
    codes = [guess.login(f'{n:04d}').status_code for n in range(1000, 1007)]
    check(codes[:5] == [401] * 5 and codes[5] == 429, 'after 5 wrong PINs from a new device → locked (429)', codes)
    check(guess.login(OWNER_PIN).status_code == 429, 'even the right PIN is refused while locked')
    owner2 = Client(); owner2.s.cookies.update({k: v for k, v in owner.s.cookies.items() if k == 'shm_dev'})
    check(owner2.login(OWNER_PIN).status_code == 200, 'shop computer (trusted device) still logs in during an attack')
    reset_login_attempts()
    sql("INSERT INTO login_attempts (ip, device_id, success, at) SELECT CONCAT('10.0.0.', seq), NULL, 0, NOW() FROM (SELECT 1 seq UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9 UNION SELECT 10 UNION SELECT 11 UNION SELECT 12 UNION SELECT 13 UNION SELECT 14 UNION SELECT 15 UNION SELECT 16 UNION SELECT 17 UNION SELECT 18 UNION SELECT 19 UNION SELECT 20) t")
    check(Client().login('2468').status_code == 429, 'guessing from many different addresses → new devices blocked (429)')
    reset_login_attempts()
    bad = [Client().post('auth/login', {'phone': ph, 'password': p}).status_code for ph, p in [('', ''), ('abcd', 'abcd'), (shmlic.PHONE, '12'), (shmlic.PHONE, "1' OR '1'='1"), ("' OR 1=1 --", OWNER_PIN), (['x'], ['1234']), (None, None), (shmlic.PHONE, 'x' * 5000)]]
    check(all(c in (400, 401, 429) for c in bad), 'odd PIN values are refused cleanly (no crash)', bad)
    reset_login_attempts()

    print('\n[6] Database break-in attempts (SQL injection)')
    payloads = ["' OR '1'='1", "1; DROP TABLE bills; --", "\" UNION SELECT pin_hash FROM users --", "1' AND SLEEP(3) --", "%' OR 1=1 #", "\\'; DELETE FROM products; --"]
    before = sql('SELECT COUNT(*) FROM bills'), sql('SELECT COUNT(*) FROM products'), sql('SELECT COUNT(*) FROM users')
    for p in payloads:
        r1 = owner.get('bills', f='all', q=p)
        check(r1.status_code in (200, 400) and r1.status_code != 500 and (r1.status_code == 400 or r1.json()['summary']['bills'] == 0), f'bill search with {p[:22]!r} returns nothing', r1.status_code)
        r2 = owner.get('bills/get', id=p); check(r2.status_code == 400, f'bill id {p[:22]!r} rejected', r2.status_code)
        r3 = owner.get('customers/lookup', phone=p); check(r3.status_code in (200, 400) and 'pin_hash' not in r3.text, f'phone lookup {p[:22]!r} safe', r3.status_code)
        r4 = owner.get('bills', f='range', **{'from': p, 'to': p}); check(r4.status_code == 400, f'date filter {p[:22]!r} rejected', r4.status_code)
    after = sql('SELECT COUNT(*) FROM bills'), sql('SELECT COUNT(*) FROM products'), sql('SELECT COUNT(*) FROM users')
    check(before == after, 'no table was changed or dropped', f'{before} vs {after}')
    r = owner.post('products/save', {'name': "Robert'); DROP TABLE products;--", 'price': '10', 'details': "' OR 1=1 --"})
    check(r.status_code == 200 and sql('SELECT COUNT(*) FROM products') != '', 'product named like an attack is stored as plain text')
    owner.post('products/hide', {'id': r.json()['product']['id']})

    print('\n[7] Bills cannot be tampered with')
    pid = [p for p in owner.get('products').json()['products'] if p['name'] == 'Lifestyle Mattress'][0]['id']
    CU = {'name': 'Tamper Test', 'phone': '9876500010'}   # v2.2: every bill needs a customer name + mobile
    ref = secrets.token_hex(16)
    r = owner.post('bills', {'ref': ref, **CU, 'paid_by': 'Cash', 'items': [{'id': pid, 'qty': 2, 'rate': '19458', 'price': 1, 'amount': 1}], 'total': 1})
    check(r.status_code == 200 and r.json()['bill']['total'] == 38916, 'total / amount sent by the browser are ignored (server works out price × qty)', r.text[:120])
    r2 = owner.post('bills', {'ref': ref, **CU, 'paid_by': 'Cash', 'items': [{'id': pid, 'qty': 2, 'rate': '19458'}]})
    check(r2.json().get('repeat') and r2.json()['bill']['bill_no'] == r.json()['bill']['bill_no'], 'same bill sent twice (double-click) makes only one bill')
    for bad, why in [({'qty': 0}, 'qty 0'), ({'qty': -5}, 'negative qty'), ({'qty': 10000}, 'qty 10000'), ({'qty': 1.5}, 'qty 1.5'), ({'qty': '1e3'}, 'qty 1e3'), ({'id': 99999999}, 'missing product'),
                     ({'rate': None}, 'no price'), ({'rate': ''}, 'empty price'), ({'rate': '0'}, 'price 0'), ({'rate': '-50'}, 'negative price'), ({'rate': 'abc'}, 'price in letters'),
                     ({'rate': '1e5'}, 'price 1e5'), ({'rate': '100000000'}, 'price ₹10 crore'), ({'rate': ['1']}, 'price as a list')]:
        item = {'id': pid, 'qty': 1, 'rate': '500', **bad}
        if bad.get('rate', 1) is None: item.pop('rate')
        res = owner.post('bills', {'ref': secrets.token_hex(16), **CU, 'paid_by': 'Cash', 'items': [item]})
        check(res.status_code in (400, 409), f'bill with {why} refused', res.status_code)
    for cu, why in [({'name': '', 'phone': '9876500010'}, 'no customer name'), ({'name': 'A', 'phone': '9876500010'}, 'one-letter name'),
                    ({'name': 'Ravi', 'phone': ''}, 'no mobile'), ({'name': 'Ravi', 'phone': '12345'}, 'short mobile'), ({'name': 'Ravi'}, 'mobile missing')]:
        res = owner.post('bills', {'ref': secrets.token_hex(16), **cu, 'paid_by': 'Cash', 'items': [{'id': pid, 'qty': 1, 'rate': '500'}]})
        check(res.status_code == 400, f'bill with {why} refused', res.status_code)
    res = owner.post('bills', {'ref': secrets.token_hex(16), **CU, 'paid_by': 'Card', 'items': [{'id': pid, 'qty': 1, 'rate': '500'}]})
    check(res.status_code == 400, 'payment mode other than Cash / UPI / Pay later refused', res.status_code)
    res = owner.post('bills', {'ref': 'not-hex', **CU, 'paid_by': 'Cash', 'items': [{'id': pid, 'qty': 1, 'rate': '500'}]})
    check(res.status_code == 400, 'malformed bill reference refused', res.status_code)
    res = owner.post('bills', {'ref': secrets.token_hex(16), **CU, 'paid_by': 'Cash', 'items': [{'id': pid, 'qty': 1, 'rate': '500'}] * 201})
    check(res.status_code == 400, 'more than 200 lines on one bill refused', res.status_code)

    print('\n[8] Two counters printing at the same moment never share a bill number')
    nums, errs = [], []
    def make():
        try:
            r = owner.s.post(API, params={'r': 'bills'}, json={'ref': secrets.token_hex(16), 'name': 'Race', 'phone': '9876500011', 'paid_by': 'UPI', 'items': [{'id': pid, 'qty': 1, 'rate': '100'}]}, headers={'X-CSRF-Token': owner.csrf})
            nums.append(r.json()['bill']['bill_no'])
        except Exception as e: errs.append(str(e))
    th = [threading.Thread(target=make) for _ in range(15)]; [t.start() for t in th]; [t.join() for t in th]
    check(not errs and len(nums) == 15 and len(set(nums)) == 15 and max(nums) - min(nums) == 14, '15 bills at once → 15 different numbers in a row', sorted(nums))

    print('\n[9] Cancelling needs the owner PIN and a reason')
    bid = r.json()['bill']['id']
    check(owner.post('bills/cancel', {'id': bid, 'password': '000000', 'reason': 'testing'}).status_code == 403, 'wrong password cannot cancel')
    check(owner.post('bills/cancel', {'id': bid, 'password': OWNER_PIN, 'reason': 'x'}).status_code == 400, 'cancel without a real reason refused')
    check(owner.post('bills/cancel', {'id': bid, 'password': OWNER_PIN, 'reason': 'security test'}).status_code == 200, 'owner with password can cancel')
    check(owner.post('bills/cancel', {'id': bid, 'password': OWNER_PIN, 'reason': 'again'}).status_code == 409, 'a bill cannot be cancelled twice')
    check(sql(f'SELECT COUNT(*) FROM bills WHERE id={bid}') == '1', 'cancelled bill is kept (never deleted)')

    print('\n[10] Bill numbers cannot be reused')
    s = owner.get('auth/me').json()['settings']
    res = owner.post('settings', {**s, 'next_bill_no': 1})
    check(res.status_code == 400, 'next bill number cannot go back to an old number', res.status_code)

    print('\n[11] Script injection (XSS) is stored as harmless text')
    xss = '<img src=x onerror="document.title=\'HACKED\'">'
    pr = owner.post('products/save', {'name': xss, 'details': '<script>document.title="HACKED"</script>', 'price': '99', 'category': '<b>cat</b>'}).json()['product']
    owner.post('bills', {'ref': secrets.token_hex(16), 'name': '<svg onload=document.title="HACKED">', 'phone': '9876500012', 'paid_by': 'Cash', 'items': [{'id': pr['id'], 'qty': 1, 'rate': '99'}]})
    xss_result = run_browser_xss_check()
    check(xss_result == 'safe', 'malicious product/customer names never run in the browser', xss_result)
    owner.post('products/hide', {'id': pr['id']})

    print('\n[12] Dangerous file uploads are rejected or made harmless')
    p_id = pid
    def up(name, data, mime):
        return owner.s.post(API, params={'r': 'products/photo'}, data={'id': p_id}, files={'file': (name, data, mime)}, headers={'X-CSRF-Token': owner.csrf})
    check(up('shell.php', b'<?php system($_GET["c"]); ?>', 'image/jpeg').status_code == 400, 'PHP file pretending to be a photo → refused')
    check(up('x.svg', b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', 'image/svg+xml').status_code == 400, 'SVG with script → refused')
    check(up('x.html', b'<html><script>alert(1)</script></html>', 'image/png').status_code == 400, 'HTML file → refused')
    jpg = open(IMG, 'rb').read()
    res = up('poly.jpg', jpg + b'<?php echo "PWNED"; system($_GET["c"]); ?>', 'image/jpeg')
    saved = res.json().get('photo', '') if res.status_code == 200 else ''
    content = open(os.path.join(ROOT, 'server', saved), 'rb').read() if saved else b''
    check(res.status_code == 200 and b'<?php' not in content and b'PWNED' not in content, 'real photo with hidden PHP code → code removed (photo re-drawn)')
    check(re.fullmatch(r'uploads/products/s1/[a-f0-9]{24}\.jpg', saved or '') is not None, 'saved photo gets a random safe name')
    big = jpg + b'\0' * (6 * 1024 * 1024)
    check(up('big.jpg', big, 'image/jpeg').status_code in (400, 413), 'photo over 5 MB → refused')
    res = owner.s.post(API, params={'r': 'products/photos'}, files=[('files[]', ('../../../evil.jpg', jpg, 'image/jpeg'))], headers={'X-CSRF-Token': owner.csrf})
    check(res.status_code == 200 and not os.path.exists(os.path.join(ROOT, 'evil.jpg')) and not os.path.exists(os.path.join(ROOT, 'server', 'evil.jpg')), 'file name with ../ cannot write outside the photos folder')
    for path in ['uploads/products/x.php', 'uploads/.htaccess', 'uploads/products/', 'uploads/']:
        res = requests.get(BASE + path); check(res.status_code in (403, 404), f'GET /{path} blocked', res.status_code)

    print('\n[13] Excel import attacks')
    xxe = make_xlsx('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///C:/Windows/win.ini">]>'
                    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
                    '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Price</t></is></c></row>'
                    '<row r="2"><c r="A2" t="inlineStr"><is><t>XXE &xxe; end</t></is></c><c r="B2"><v>10</v></c></row></sheetData></worksheet>')
    res = owner.s.post(API, params={'r': 'products/import'}, files={'file': ('x.xlsx', xxe, 'application/octet-stream')}, headers={'X-CSRF-Token': owner.csrf})
    leaked = sql("SELECT COUNT(*) FROM products WHERE name LIKE '%fonts%' OR name LIKE '%extensions%' OR name LIKE '%[%'")
    check(res.status_code in (200, 400) and leaked == '0', 'Excel file trying to read server files (XXE) leaks nothing', res.text[:100])
    sql("UPDATE products SET active=0 WHERE name LIKE 'XXE%'")
    res = owner.s.post(API, params={'r': 'products/import'}, files={'file': ('x.php', b'<?php phpinfo();', 'text/plain')}, headers={'X-CSRF-Token': owner.csrf})
    check(res.status_code == 400, 'importing a .php file refused', res.status_code)
    csv = 'Name,Price\n=HYPERLINK("http://evil","click"),10\n'.encode()
    owner.s.post(API, params={'r': 'products/import'}, files={'file': ('f.csv', csv, 'text/csv')}, headers={'X-CSRF-Token': owner.csrf})
    owner.post('bills', {'ref': secrets.token_hex(16), 'name': '=cmd|"/c calc"!A1', 'phone': '9876500013', 'paid_by': 'Cash', 'items': [{'id': pid, 'qty': 1, 'rate': '100'}]})
    exp = owner.get('bills/export', f='all').text
    check('"=cmd' not in exp and "\"'=cmd" in exp, 'Excel download neutralises formula tricks (=cmd…)')
    sql("UPDATE products SET active=0 WHERE name LIKE '=HYPERLINK%'")

    print('\n[14] Secret files cannot be downloaded')
    for path in ['sql/schema.sql', 'api/lib/bootstrap.php', 'api/lib/', 'api/lib/auth.php', 'config.php', '.htaccess', 'api/lib/.htaccess',
                 '../shm-config.php', '..%2fshm-config.php', '%2e%2e/shm-config.php', 'tests/security_test.py', '.dev/mariadb.log', 'dev/router.php',
                 'api/index.php.bak', 'index.html%00.php', 'assets/../../shm-config.php']:
        res = requests.get(BASE + path, allow_redirects=False)
        body = res.text
        check(res.status_code in (400, 403, 404) and 'db_pass' not in body and 'CREATE TABLE' not in body and '<?php' not in body, f'GET /{path} → blocked', res.status_code)
    res = requests.get(API, params={'r': '../../shm-config'})
    check(res.status_code == 404 and 'db_pass' not in res.text, 'API route with ../ → not found')

    print('\n[15] Security headers + cookies')
    h = requests.get(BASE).headers
    check("default-src 'self'" in h.get('Content-Security-Policy', '') and "script-src 'self'" in h.get('Content-Security-Policy', ''), 'Content-Security-Policy blocks outside scripts')
    check(h.get('X-Frame-Options') == 'DENY' and "frame-ancestors 'none'" in h.get('Content-Security-Policy', ''), 'page cannot be put inside another site (clickjacking)')
    check(h.get('X-Content-Type-Options') == 'nosniff' and h.get('Referrer-Policy') == 'no-referrer', 'nosniff + no-referrer set')
    ah = requests.get(API, params={'r': 'auth/me'})
    sc = ah.headers.get('Set-Cookie', '')
    check('HttpOnly' in sc and 'SameSite=Strict' in sc, 'session cookie is HttpOnly + SameSite=Strict (Secure is added on https)', sc)
    check(ah.headers.get('Cache-Control') == 'no-store', 'API answers are never cached')

    print('\n[16] Session safety')
    c = Client(); before_sid = c.s.cookies.get('shm_sid'); c.login(OWNER_PIN); after_sid = c.s.cookies.get('shm_sid')
    check(before_sid and after_sid and before_sid != after_sid, 'login gives a brand-new session id (no session fixation)')
    old = c.s.cookies.get('shm_sid'); c.post('auth/logout')
    stolen = requests.Session(); stolen.cookies.set('shm_sid', old)
    check(stolen.get(API, params={'r': 'bills', 'f': 'all'}).status_code == 401, 'old session cookie is useless after logout')
    fake = requests.Session(); fake.cookies.set('shm_sid', 'attackerchosenid' * 3)
    check(fake.get(API, params={'r': 'bills'}).status_code == 401, 'made-up session id gives no access')
    check(owner.post('auth/setup', {'phone': '9000000001', 'password': 'evilpass1', 'address': 'x road'}).status_code in (403, 409), 'setup cannot be run again to take over the login')
    check(owner.post('auth/password', {'old': '000000', 'new': '222222'}).status_code == 403, 'password change needs the old password')

    print('\n[17] Broken or huge requests fail safely (no crash, no details shown)')
    r = owner.s.post(API, params={'r': 'bills'}, data='{"ref":', headers={'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json'})
    check(r.status_code == 400, 'broken JSON → 400', r.status_code)
    r = owner.s.post(API, params={'r': 'bills'}, data='x' * 1_100_000, headers={'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json'})
    check(r.status_code == 413, 'request over 1 MB → 413', r.status_code)
    r = owner.post('products/save', {'name': 'A' * 10000, 'price': '1'})
    check(r.status_code == 400, '10,000-letter name → 400', r.status_code)
    r = owner.post('products/save', {'name': ['x'], 'price': {'a': 1}})
    check(r.status_code == 400, 'wrong data types → 400', r.status_code)
    r = owner.post('products/save', {'name': 'x', 'price': '99999999999999'})
    check(r.status_code == 400, 'absurd price → 400', r.status_code)
    r = owner.get('bills/get', id='99999999')
    check(r.status_code == 404 and 'Stack' not in r.text and '.php' not in r.text, 'missing bill → plain 404 with no technical details')
    r = requests.get(API, params={'r': 'bills'}, headers={'Content-Type': 'application/json'}, data='x')
    check(r.status_code == 401, 'GET with junk body still needs login')
    r = owner.s.get(API, params={'r': 'bills/cancel'})
    check(r.status_code == 404, 'wrong method (GET on a POST action) → 404')

    print('\n[18] Audit trail records who did what')
    acts = sql("SELECT GROUP_CONCAT(DISTINCT action) FROM audit_log")
    check(all(a in acts for a in ['login', 'login_fail', 'bill_create', 'bill_cancel', 'product_add']), 'logins, bills, cancels + product changes are logged', acts)

    print('\n[19] Lists/objects sent instead of text are refused (no crash)')
    H = {'X-CSRF-Token': owner.csrf}
    arr = [owner.s.get(API, params={'r': 'bills', 'f[]': 'x'}).status_code,
           owner.s.get(API, params={'r': 'customers/lookup', 'phone[]': '1'}).status_code,
           owner.s.get(API, params={'r': 'bills', 'f': 'range', 'from[]': '1', 'to': '2026-01-01'}).status_code,
           owner.s.post(API, params={'r': 'bills'}, json={'ref': ['a'], 'items': []}, headers=H).status_code,
           owner.s.post(API, params={'r': 'products/save'}, json={'name': 'x', 'price': '1', 'hsn': ['1'], 'barcode': {'a': 1}}, headers=H).status_code,
           owner.s.post(API, params={'r': 'settings'}, json={'shop_name': 'x', 'gstin': ['x'], 'next_bill_no': 999}, headers=H).status_code,
           owner.s.post(API, params={'r': 'auth/setup'}, json={'key': ['x']}, headers=H).status_code]
    check(all(c in (400, 403) for c in arr), 'array/object inputs → clean 400/403', arr)

    print('\n[20] Fuzzing: hundreds of random junk requests, nothing may crash')
    import random
    random.seed(7)
    junk = [None, '', ' ', 0, -1, 1.5, 10**20, True, [], {}, [1, 2], {'a': {'b': []}}, 'A' * 5000, "'\"<>%;\\", '١٢٣', '\u0000x', '😀', '../../etc/passwd', '${7*7}', '{{7*7}}']
    post_routes = ['products/save', 'products/hide', 'bills', 'bills/cancel', 'settings', 'users/add', 'users/remove', 'auth/password',
                   'purchases/save', 'purchases/delete', 'gst/filed', 'gst/unfile', 'gst/settings']
    get_routes = [('bills', ['f', 'q', 'from', 'to', 'page']), ('bills/get', ['id']), ('customers/lookup', ['phone']), ('reports', ['f', 'from', 'to']), ('products', ['all']),
                  ('gst/overview', ['fy']), ('gst/cmp08', ['fy', 'q']), ('gst/gstr4', ['fy']), ('gst/hsn', ['fy', 'q']), ('purchases', ['fy', 'q']), ('gst/export', ['fy', 'format'])]
    crashes = []
    for _ in range(300):
        r = random.choice(post_routes)
        body = {k: random.choice(junk) for k in random.sample(['id', 'name', 'price', 'qty', 'items', 'pin', 'reason', 'ref', 'phone', 'gstin', 'paid_by', 'next_bill_no', 'shop_name', 'terms', 'print_mode', 'old', 'new', 'details', 'category', 'hsn', 'barcode', 'date', 'supplier', 'inv_no', 'taxable', 'cgst', 'sgst', 'igst', 'rcm', 'note', 'form', 'period', 'filed_on', 'arn', 'amount_paid', 'comp_rate', 'show'], 6)}
        if random.random() < .3: body['items'] = [{'id': random.choice(junk), 'qty': random.choice(junk)}]
        res = owner.s.post(API, params={'r': r}, json=body, headers=H)
        if res.status_code >= 500: crashes.append((r, body, res.status_code))
        if res.status_code == 401: reset_login_attempts(); owner.login(OWNER_PIN); H['X-CSRF-Token'] = owner.csrf   # junk "old password" 5 times = logged out (by design)
    for _ in range(200):
        r, keys = random.choice(get_routes)
        params = {'r': r, **{k: random.choice([str(j) for j in junk if j is not None]) for k in keys}}
        res = owner.s.get(API, params=params)
        if res.status_code >= 500: crashes.append((r, params, res.status_code))
    check(not crashes, '500 random junk requests → 0 crashes', crashes[:3])
    s0 = owner.get('auth/me').json()['settings']
    check(s0['shop_name'] == 'SRI SAI HOME NEEDS', 'shop settings unchanged after fuzzing', s0['shop_name'])


    print('\n[21] Fixes from the independent security review')
    reset_login_attempts()
    o2 = Client(); o2.login(OWNER_PIN)
    check(o2.post('auth/password', {'old': OWNER_PIN, 'new': '1234'}).status_code == 400, 'password must have at least 6 letters / numbers')
    codes = [o2.post('auth/password', {'old': f'00000{i}', 'new': '246813'}).status_code for i in range(5)]
    check(codes[:4] == [403] * 4 and codes[4] == 401 and o2.get('reports').status_code == 401, f'5 wrong passwords inside a session → logged out ({codes})')
    reset_login_attempts()
    from concurrent.futures import ThreadPoolExecutor
    def wrong(_):
        ss = requests.Session(); tok = ss.get(API, params={'r': 'auth/me'}).json()['csrf']
        return ss.post(API, params={'r': 'auth/login'}, json=shmlic.login_body('000111'), headers={'X-CSRF-Token': tok}).status_code
    with ThreadPoolExecutor(12) as ex: burst = list(ex.map(wrong, range(12)))
    check(burst.count(401) <= 5 and burst.count(429) >= 7, f'12 logins sent at the same moment cannot get past the 5-try limit ({burst.count(401)} tried, {burst.count(429)} blocked)')
    reset_login_attempts()
    sql("DELETE FROM license_attempts")
    sc = [Client(device=False).post('license/activate', {'key': f'SHM-GUES-SXXX-{i:04d}'.replace('0', '2').replace('1', '3')}).status_code for i in range(12)]
    check(sc[:10].count(403) == 10 and sc[10:].count(429) == 2, f'guessing license keys: after 10 wrong keys the address is blocked for an hour ({sc})')
    sql("DELETE FROM license_attempts")
    reset_login_attempts()
    check('X-Powered-By' not in owner.get('auth/me').headers, 'PHP version is not shown in headers')
    check(requests.get(BASE + 'shm-billing-upload.zip').status_code == 403, 'a forgotten upload .zip cannot be downloaded')
    bad = make_xlsx('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="ZZZZZZZ1" t="inlineStr"><is><t>Name</t></is></c></row></sheetData></worksheet>')
    r = owner.s.post(API, params={'r': 'products/import'}, files={'file': ('x.xlsx', bad, 'application/octet-stream')}, headers={'X-CSRF-Token': owner.csrf})
    check(r.status_code in (200, 400), 'Excel with a fake huge cell address does not crash the server', r.status_code)
    # GST: a quarter marked filed is frozen
    owner.post('gst/filed', {'form': 'CMP-08', 'period': '2025-26-Q4', 'filed_on': '2026-04-15'})
    r = owner.post('purchases/save', {'date': '2026-02-10', 'supplier': 'Locked Test', 'inv_no': 'L-1', 'taxable': 100})
    check(r.status_code == 409 and 'filed' in r.text, 'no purchase can be added inside a quarter already filed', r.status_code)
    bid = sql("SELECT id FROM bills WHERE status='ok' ORDER BY id DESC LIMIT 1")
    d0 = sql(f'SELECT bill_date FROM bills WHERE id={bid}'); sql(f"UPDATE bills SET bill_date='2026-02-10' WHERE id={bid}")
    r = owner.post('bills/cancel', {'id': int(bid), 'password': OWNER_PIN, 'reason': 'locked test'})
    check(r.status_code == 409 and sql(f'SELECT status FROM bills WHERE id={bid}') == 'ok', 'a bill inside a filed quarter cannot be cancelled', r.status_code)
    sql(f"UPDATE bills SET bill_date='{d0}' WHERE id={bid}"); owner.post('gst/unfile', {'form': 'CMP-08', 'period': '2025-26-Q4'})
    sql("UPDATE users SET active=0 WHERE role='staff'")

    print('\n[P] Phone app routes (devices, purchase bill photos, product sales, PIN check)')
    reset_login_attempts()
    anon = Client()
    for r in ['devices', 'products/sales', 'purchases/photo']:
        res = anon.get(r, id=1); check(res.status_code == 401, f'anonymous GET {r} → 401', res.status_code)
    for r in ['devices/remove', 'devices/rename', 'purchases/photo', 'auth/pass-check', 'auth/phone']:
        res = anon.post(r, {'id': 1, 'password': OWNER_PIN, 'name': 'x', 'phone': '9000000000'}); check(res.status_code == 401, f'anonymous POST {r} → 401', res.status_code)
    for r in ['devices/remove', 'devices/rename', 'purchases/photo', 'auth/pass-check', 'auth/phone']:
        res = owner.post(r, {'id': 1}, csrf=False); check(res.status_code == 403, f'POST {r} without security token → 403', res.status_code)
    me_dev = next((d['id'] for d in owner.get('devices').json()['devices'] if d['current']), None)
    check(me_dev and owner.post('devices/remove', {'id': me_dev}).status_code == 400, 'owner cannot remove the device they are using')
    phone = Client(); phone.login(OWNER_PIN)
    ph_dev = next((d['id'] for d in phone.get('devices').json()['devices'] if d['current']), None)
    check(ph_dev and owner.post('devices/remove', {'id': ph_dev}).status_code == 200, 'owner removes a lost phone')
    r = phone.get('bills', f='all'); check(r.status_code == 403 and r.json().get('code') == 'license', 'the removed phone is logged out at once and must type the license key again', r.status_code)
    check(owner.post('devices/remove', {'id': ph_dev}).status_code == 404, 'removing the same phone twice → 404')
    for bad in ["1 OR 1=1", "-1", "0", "abc"]:
        res = owner.get('products/sales', id=bad); check(res.status_code == 400, f'product sales with id {bad!r} → 400', res.status_code)
    pid = owner.post('purchases/save', {'date': __import__('datetime').date.today().isoformat(), 'supplier': 'Photo Sec Test', 'inv_no': 'PS-' + secrets.token_hex(3), 'taxable': 100}).json().get('id')
    up = lambda name, data, mime: owner.s.post(API, params={'r': 'purchases/photo'}, data={'id': pid}, files={'file': (name, data, mime)}, headers={'X-CSRF-Token': owner.csrf})
    check(up('evil.jpg', b'<?php system($_GET[1]); ?>', 'image/jpeg').status_code == 400, 'PHP code named .jpg is refused as a bill photo')
    check(up('x.svg', b'<svg onload=alert(1)></svg>', 'image/svg+xml').status_code == 400, 'SVG (script) is refused as a bill photo')
    check(up('bill.jpg', open(IMG, 'rb').read(), 'image/jpeg').status_code == 200, 'a real photo of the supplier bill is saved')
    v = owner.get('purchases/photo', id=pid)
    check(v.status_code == 200 and v.headers.get('Content-Type') == 'image/jpeg' and v.content[:2] == b'\xff\xd8', 'owner can view the bill photo (re-made as a clean JPEG)')
    row = next((p for p in owner.get('purchases').json()['rows'] if p['id'] == pid), {})
    check(row.get('photo') is True, 'purchase list only says "has photo", never the file name')
    check(requests.get(BASE + 'shm-data/bill-photos/').status_code in (403, 404), 'bill photo folder is not reachable from the web')
    owner.post('purchases/delete', {'id': pid})
    check(owner.get('purchases/photo', id=pid).status_code == 404, 'deleting the purchase also removes its photo')
    o3 = Client(); o3.login(OWNER_PIN)
    check(o3.post('auth/pass-check', {'password': OWNER_PIN}).status_code == 200, 'password check accepts the right password')
    codes = [o3.post('auth/pass-check', {'password': f'99999{i}'}).status_code for i in range(5)]
    check(codes[:4] == [403] * 4 and codes[4] == 401 and o3.get('bills', f='all').status_code == 401, f'5 wrong PINs at the PIN check → logged out ({codes})')
    reset_login_attempts()

    reset_login_attempts()
    fails = [r for r in results if not r[0]]
    print(f'\n{len(results) - len(fails)} passed, {len(fails)} failed')
    for f in fails: print('  FAILED:', f[1], f[2])
    sys.exit(1 if fails else 0)

def make_xlsx(sheet_xml):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        z.writestr('xl/worksheets/sheet1.xml', sheet_xml)
    return b.getvalue()

def run_browser_xss_check():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
        fired = []
        pg.on('dialog', lambda d: (fired.append(d.message), d.dismiss()))
        pg.goto(BASE); shmlic.ui_login(pg, OWNER_PIN, wait=False)
        pg.wait_for_selector('.tile'); pg.fill('#pq', 'img'); pg.wait_for_timeout(300)
        t1 = pg.title()
        pg.click('#menu [data-v="bills"]'); pg.click('#bfilter [data-f="all"]'); pg.wait_for_timeout(500)
        pg.click('#blist tr >> nth=0'); pg.wait_for_selector('#prev'); pg.wait_for_timeout(300)
        t2 = pg.title()
        pg.click('#menu [data-v="products"]', force=True) if False else None
        injected = pg.evaluate("document.querySelectorAll('#prev img[src=x], svg[onload], script:not([src])').length")
        b.close()
    if fired or 'HACKED' in (t1 + t2) or injected: return f'UNSAFE dialogs={fired} titles={t1},{t2} injected={injected}'
    return 'safe'

if __name__ == '__main__':
    main()
