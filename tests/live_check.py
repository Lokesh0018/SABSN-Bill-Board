"""
SHM Billing — SAFE check of the LIVE website after deploying to Hostinger.
It never creates, changes or deletes bills, products or settings, so it is safe on the real shop data.

Usage:  python tests/live_check.py https://billing.yourshop.in/
        (it asks for the owner PIN to also check the logged-in screens; press Enter to skip that part)
"""
import os, sys, getpass, requests

if len(sys.argv) < 2: sys.exit(__doc__)
B = sys.argv[1].rstrip('/') + '/'
API = B + 'api/index.php'
res = []
def check(ok, name, info=''):
    res.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))

print('\n[1] Website and https')
check(B.startswith('https://'), 'address uses https (the phone app only connects over https)', B)
r = requests.get(B, timeout=20)
check(r.status_code == 200 and '<title>Billing</title>' in r.text, 'home page loads', r.status_code)
check('__V__' not in r.text, 'assets have a version tag (cache-busting worked in deploy/build.py)')
h = r.headers
check('max-age' in h.get('Strict-Transport-Security', ''), 'browser is told to always use https (HSTS)', h.get('Strict-Transport-Security'))
http = requests.get('http://' + B.split('://', 1)[1], allow_redirects=False, timeout=20)
check(http.status_code in (301, 302, 308) and http.headers.get('Location', '').startswith('https://'), 'plain http is sent to https', http.status_code)

print('\n[2] Security headers')
check("script-src 'self'" in h.get('Content-Security-Policy', ''), 'Content-Security-Policy is sent')
check(h.get('X-Frame-Options') == 'DENY' and h.get('X-Content-Type-Options') == 'nosniff', 'anti-clickjacking + nosniff')
check('noindex' in h.get('X-Robots-Tag', ''), 'Google is told not to list the app (private)')
check('X-Powered-By' not in h, 'PHP version is hidden')

print('\n[3] Private files cannot be downloaded')
for path in ['shm-config.php', 'config.php', 'sql/schema.sql', 'sql/', 'sql/central.sql', 'sql/shop-tables.sql', 'sql/migrate-v2.php', 'api/lib/bootstrap.php', 'api/lib/', '.htaccess', '.user.ini', '.git/', '.git/config',
             'uploads/', 'uploads/products/', 'tests/', '.dev/', 'shm-billing-upload.zip', 'readme.md', 'x.sql', 'shm-data/', 'shm-logs/']:
    x = requests.get(B + path, allow_redirects=False, timeout=20)
    leak = any(s in x.text for s in ('CREATE TABLE', '<?php', 'Index of', 'db_pass', 'setup_key'))
    check(x.status_code in (403, 404) and not leak, f'/{path} blocked', x.status_code)

print('\n[4] API protection (no login)')
me = requests.get(API, params={'r': 'auth/me'}, allow_redirects=False, timeout=20)
check(me.status_code == 200 and 'csrf' in me.text, 'API answers directly, no redirect (the phone app needs this to connect)', me.status_code)
check(me.status_code == 200 and me.json().get('license') is False and 'settings' not in me.json(), 'a device without a license key learns nothing about any shop')
for route in ['bills', 'products', 'reports', 'gst/overview', 'purchases', 'devices', 'backup', 'users', 'plan']:
    x = requests.get(API, params={'r': route}, timeout=20)
    check(x.status_code == 403 and x.json().get('code') == 'license', f'no license key: GET {route} → 403', x.status_code)
x = requests.post(B + 'api/tg.php', json={'message': {'chat': {'id': 1}, 'text': '/start'}}, timeout=20)
check(x.status_code == 403, 'Telegram bot address refuses calls without the secret', x.status_code)
x = requests.post(B + 'api/rzp.php', data='{}', headers={'X-Razorpay-Signature': 'x'}, timeout=20)
check(x.status_code == 401, 'Razorpay webhook refuses calls without the right signature', x.status_code)
s = requests.Session(); s.get(API, params={'r': 'auth/me'}, timeout=20)
x = s.post(API, params={'r': 'auth/login'}, json={'phone': '9000000000', 'password': '000000'}, timeout=20)
check(x.status_code == 403, 'login without the security token is refused (CSRF)', x.status_code)
cookie = next((c for c in s.cookies if 'shm_sid' in c.name), None)
check(cookie is not None and cookie.name.startswith('__Host-') and cookie.secure, 'login cookie is __Host- and https-only', cookie and cookie.name)

key = os.environ.get('SHM_KEY') or input('\nLicense key to check the logged-in screens (Enter = skip): ').strip()
phone = key and (os.environ.get('SHM_PHONE') or input('Login mobile: ').strip())
pin = key and (os.environ.get('SHM_PASSWORD') or getpass.getpass('Password: ').strip())
if key and pin:
    print('\n[5] Logged-in screens (read only)')
    s = requests.Session(); tok = s.get(API, params={'r': 'auth/me'}, timeout=20).json()['csrf']
    a = s.post(API, params={'r': 'license/activate'}, json={'key': key, 'install': 'live-check-script'}, headers={'X-CSRF-Token': tok}, timeout=20)   # same device slot every run
    check(a.status_code == 200, 'license key accepted (uses one device slot, the same one every run)', a.status_code); tok = a.json().get('csrf', tok)
    x = s.post(API, params={'r': 'auth/login'}, json={'phone': phone, 'password': pin}, headers={'X-CSRF-Token': tok}, timeout=20)
    check(x.status_code == 200, 'owner logs in', x.status_code)
    if x.status_code == 200:
        tok = x.json()['csrf']
        for route, params in [('products', {}), ('bills', {'f': 'all'}), ('reports', {}), ('devices', {}), ('users', {}), ('plan', {}), ('badges', {})]:
            y = s.get(API, params={'r': route, **params}, timeout=30)
            check(y.status_code == 200, f'GET {route} works', y.status_code)
        lic = s.get(API, params={'r': 'plan'}, timeout=20).json()['license']
        print(f"        plan {lic['plan_name']} · {lic['state']} · valid till {lic['valid_till']} · phones {lic['devices_used']} (no limit) · badges {s.get(API, params={'r': 'badges'}, timeout=20).json()} · online pay {'ON' if lic['online_pay'] else 'off'}")
        st = s.get(API, params={'r': 'products'}, timeout=20).json().get('products', [])
        ph = next((p['photo'] for p in st if p.get('photo')), None)
        if ph:
            y = requests.get(B + ph, timeout=20)
            check(y.status_code == 200 and y.headers.get('Content-Type', '').startswith('image/'), 'product photos load', y.status_code)
        s.post(API, params={'r': 'auth/logout'}, headers={'X-CSRF-Token': tok}, timeout=20)

print(f'\n{sum(res)} passed, {len(res) - sum(res)} failed'); sys.exit(0 if all(res) else 1)
