"""Proves the real .htaccess files protect the app (runs against the local Apache on port 8091)."""
import sys, requests
B = 'http://127.0.0.1:8091/'
res = []
def check(ok, name, info=''):
    res.append(ok); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if not ok else ''))

r = requests.get(B); check(r.status_code == 200 and '<title>Billing</title>' in r.text, 'app home page loads through Apache')
h = r.headers
check("script-src 'self'" in h.get('Content-Security-Policy', ''), '.htaccess sends Content-Security-Policy', h.get('Content-Security-Policy'))
check(h.get('X-Frame-Options') == 'DENY' and h.get('X-Content-Type-Options') == 'nosniff', '.htaccess sends anti-clickjacking + nosniff')
check('Permissions-Policy' in h, '.htaccess sends Permissions-Policy')
a = requests.get(B + 'api/', params={'r': 'auth/me'})
check(a.status_code == 200 and 'csrf' in a.text, 'API works through Apache')
for path in ['sql/schema.sql', 'sql/', 'api/lib/bootstrap.php', 'api/lib/', 'api/lib/auth.php', '.htaccess', '.user.ini', 'uploads/.htaccess',
             'uploads/', 'uploads/products/', 'config.php', 'tests/', '.dev/', 'api/lib/.htaccess', 'index.html.bak', 'x.sql', 'readme.md']:
    r = requests.get(B + path, allow_redirects=False)
    check(r.status_code in (403, 404) and 'CREATE TABLE' not in r.text and '<?php' not in r.text and 'Index of' not in r.text, f'GET /{path} blocked', r.status_code)
# a .php dropped into uploads must never run
import os
up = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'server', 'uploads', 'products')
os.makedirs(up, exist_ok=True)
evil = os.path.join(up, 'evil.php'); open(evil, 'w').write('<?php echo "RAN-" . (40+2);')
evil2 = os.path.join(up, 'aaaaaaaaaaaaaaaaaaaaaaaa.jpg.php'); open(evil2, 'w').write('<?php echo "RAN-" . (40+2);')
try:
    for f in ['evil.php', 'aaaaaaaaaaaaaaaaaaaaaaaa.jpg.php']:
        r = requests.get(B + 'uploads/products/' + f)
        check('RAN-42' not in r.text and r.status_code in (403, 404), f'PHP planted in the photo folder never runs ({f})', r.status_code)
finally:
    os.remove(evil); os.remove(evil2)
photo = next((f for f in os.listdir(os.path.join(up, 's1')) if f.endswith('.jpg')), None)
if photo:
    r = requests.get(B + 'uploads/products/s1/' + photo)
    check(r.status_code == 200 and r.headers.get('Content-Type', '').startswith('image/jpeg'), 'real product photos still load')
r = requests.get(B + 'api/legal.php'); check(r.status_code == 200 and r.text.count('<section') == 4 and 'Refund' in r.text, 'Terms / Privacy / Refund / Contact page is public', r.status_code)
for path in ['api/cron-daily.php', 'sql/migrate-v21.php', 'sql/migrate-v2.php', 'sql/central.sql']:
    r = requests.get(B + path); check(r.status_code in (403, 404) and 'daily check done' not in r.text and 'Done.' not in r.text, f'GET /{path} never runs from the web', r.status_code)
r = requests.get('http://localhost:8091/', allow_redirects=False)
check(r.status_code == 200, 'local address is not forced to https (only the live server is)')
print(f'\n{sum(res)} passed, {len(res) - sum(res)} failed'); sys.exit(0 if all(res) else 1)
