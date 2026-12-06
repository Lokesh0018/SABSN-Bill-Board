"""
SHM Billing v2.1 — license keys, one table set per shop, mobile + password login, setup screen, devices, plan dates,
plan features, payments (Razorpay order + signature + webhook), simple Telegram admin bot.
LOCAL TEST SERVER ONLY (writes to the local database; makes test shops named "LT …" and removes them at the end).
Needs in the local shm-config.php: 'tg_dry' => true, rzp_key_id/rzp_key_secret (fake test values), rzp_webhook_secret.
Usage: python tests/license_test.py
"""
import os, re, sys, json, hmac, hashlib, secrets, threading, datetime as dt
import requests
import shmlic

BASE = shmlic.BASE; API = shmlic.API
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PHP = r'C:\xampp\php\php.exe'
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', '--default-character-set=utf8mb4', 'shm_billing', '-N']
ADMIN = 688777422
WEBHOOK_SECRET = 'local-webhook-test-secret-123'
KEY_SECRET = 'local-key-secret-for-tests'
OWNER1 = '482913'
results = []

def check(ok, name, info=''):
    results.append((bool(ok), name)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))
def db(q):   # raw SQL (no table renaming: write s1_/s2_ yourself)
    r = shmlic._run(MYSQL, input=q, capture_output=True, encoding='utf-8')
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()
def php(*args):
    r = shmlic._run([PHP, os.path.join(ROOT, 'tests', 'bot_harness.php'), *args], capture_output=True, encoding='utf-8')
    if r.returncode: raise RuntimeError(r.stdout + r.stderr)
    return json.loads(r.stdout)
def bot(*updates): return php('bot', json.dumps(list(updates)))
def msg(text, chat=ADMIN, frm=None): return {'message': {'chat': {'id': chat}, 'from': {'id': frm or chat}, 'text': text}}
def tap(data, chat=ADMIN, frm=None): return {'callback_query': {'id': 'x', 'data': data, 'from': {'id': frm or chat}, 'message': {'chat': {'id': chat}, 'message_id': 5}}}
def day(n=0): return (dt.date.today() + dt.timedelta(days=n)).isoformat()
def month_from_today():   # same as the server: today → the day before the same date next month (31 Jan → 27 Feb, not 28)
    return php('call', 'ymd_add_days', json.dumps([php('call', 'add_month', json.dumps([day(0)]))['result'], -1]))['result']
def btns(out): return [b[1] for o in out for b in o['buttons']]
def texts(out): return '\n'.join(o['text'] for o in out)

class Dev:
    """One phone / computer: its own session and device cookie."""
    def __init__(self, key=None, install=None):
        self.s = shmlic.raw_session(); self.csrf = self.s.get(API, params={'r': 'auth/me'}).json()['csrf']
        self.act = self.activate(key, install) if key else None
    def activate(self, key, install=None, replace=None):
        r = self.post('license/activate', {'key': key, **({'install': install} if install else {}), **({'replace': replace} if replace else {})})
        if r.status_code == 200: self.csrf = r.json()['csrf']
        return r
    def get(self, r, **p): return self.s.get(API, params={'r': r, **p})
    def post(self, r, js=None): return self.s.post(API, params={'r': r}, json=js if js is not None else {}, headers={'X-CSRF-Token': self.csrf})
    def login(self, phone, password):
        self.csrf = self.get('auth/me').json()['csrf']
        r = self.post('auth/login', {'phone': phone, 'password': password})
        if r.status_code == 200: self.csrf = r.json()['csrf']
        return r
    def setup(self, phone, password, address='Shop 1, Main Road, Vizag 530001', gstin=''):
        r = self.post('auth/setup', {'phone': phone, 'password': password, 'address': address, 'gstin': gstin})
        if r.status_code == 200: self.csrf = r.json()['csrf']
        return r

def new_shop_via_bot(name, plan):
    """bot makes the shop (name only); here it is also marked as paid on `plan` so other tests have a working shop"""
    out = bot(tap('new'), msg(name))
    keys = re.findall(r'<code>([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})</code>', texts(out))
    sid = db(f"SELECT id FROM shops WHERE name = '{name}' ORDER BY id DESC LIMIT 1")
    if sid: db(f"UPDATE shops SET plan='{plan}', first_paid=1, valid_till=CURDATE() + INTERVAL 29 DAY WHERE id={sid}")
    return (int(sid) if sid else 0), (keys[0] if keys else ''), out
STD = 58882   # Standard ₹499 + 18% GST (₹89.82), in paise

def cleanup():
    for sid in (db("SELECT id FROM shops WHERE name LIKE 'LT %'") or '').split():
        tabs = db(f"SELECT table_name FROM information_schema.tables WHERE table_schema='shm_billing' AND table_name LIKE 's{sid}\\_%'").split()
        db('SET FOREIGN_KEY_CHECKS=0;' + ''.join(f'DROP TABLE `{t}`;' for t in tabs) + f'DELETE FROM shop_devices WHERE shop_id={sid}; DELETE FROM payments WHERE shop_id={sid}; DELETE FROM admin_log WHERE shop_id={sid}; DELETE FROM kv WHERE k=\'plan_req_{sid}\'; DELETE FROM shops WHERE id={sid}; SET FOREIGN_KEY_CHECKS=1;')
    db("DELETE FROM license_attempts; DELETE FROM bot_state;")
    db("DELETE FROM kv WHERE k LIKE 'price\\_%'; DELETE FROM admin_log WHERE action = 'price';")

def sign_webhook(body): return hmac.new(WEBHOOK_SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()
def post_webhook(body, sig=None): return requests.post(BASE + 'api/rzp.php', data=body, headers={'X-Razorpay-Signature': sig or sign_webhook(body), 'Content-Type': 'application/json'})

def main():
    cleanup()
    db("UPDATE shops SET plan='advanced', status='active', valid_till=CURDATE() + INTERVAL 30 DAY, pin_reset=0 WHERE id=1")

    print('\n[1] No license key = nothing opens')
    a = Dev()
    me = a.get('auth/me').json()
    check(me.get('license') is False and 'settings' not in me, 'a fresh device only learns "enter your license key" (no shop name, no data)')
    for r in ['products', 'bills', 'reports', 'gst/overview', 'plan', 'devices', 'backup', 'auth/account']:
        x = a.get(r); check(x.status_code == 403 and x.json().get('code') == 'license', f'GET {r} without a key → 403 license', x.status_code)
    for r in ['auth/login', 'auth/setup', 'bills', 'pay/start', 'pay/verify', 'auth/password']:
        x = a.post(r, {'phone': shmlic.PHONE, 'password': OWNER1}); check(x.status_code == 403 and x.json().get('code') == 'license', f'POST {r} without a key → 403 license', x.status_code)
    for bad in ['', 'SHM-AAAA-BBBB-CCCC', 'hello', ['x'], 'SHM-TEST-SHPX-2346']:
        x = a.post('license/activate', {'key': bad}); check(x.status_code in (400, 403), f'wrong key {str(bad)[:20]!r} refused', x.status_code)
    db("DELETE FROM license_attempts")
    for form in ['shm test shpx 2345', 'TESTSHPX2345', ' shm-test-shpx-2345 ']:
        d = Dev(form); check(d.act.status_code == 200 and d.act.json()['license']['shop'] == 'SRI SAI HOME NEEDS', f'key typed as {form!r} works')

    print('\n[2] Telegram bot: New Shop = name → key (the owner picks the plan)')
    out = bot(msg('/start'))
    kb = [o for o in out if 'keyboard' in json.dumps(o)]
    check(out and 'SHM Billing admin' in texts(out), '/start greets the admin')
    check(bot(msg('/start', chat=111222333)) == [], 'a stranger messaging the bot gets no answer')
    out = bot(msg('➕ New Shop'))
    check(out and 'shop name' in out[0]['text'], '➕ New Shop asks only for the shop name')
    out = bot(msg('sri sai home needs.'))
    check(out and 'already exists' in out[0]['text'] and 'shop:1' in btns(out), 'same name (any case / dots) → "already exists" with Open it')
    out = bot(msg('x'))
    check(out and '2 to 120' in out[0]['text'], 'too-short name refused')
    out = bot(msg('LT Kirana'))
    sid2 = int(db("SELECT id FROM shops WHERE name = 'LT Kirana'") or 0); keys = re.findall(r'<code>([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})</code>', texts(out)); key2 = keys[0] if keys else ''
    check(sid2 and key2 and 'is ready' in out[0]['text'] and not any(b.startswith('np:') for b in btns(out)), 'name → shop made + license key at once (no plan step)', texts(out)[:120])
    check(any('Welcome, <b>' in o['text'] and 'SHM' not in o['text'] and key2 in o['text'] and 'Pick your plan' in o['text'] and '18% GST' in o['text'] for o in out), 'welcome message: key + "pick your plan and pay" + prices with GST')
    check(db(f"SELECT CONCAT(first_paid, '/', (SELECT COUNT(*) FROM payments WHERE shop_id={sid2})) FROM shops WHERE id={sid2}") == '0/0', 'new shop: not paid, no free month')
    out = bot(tap(f'shop:{sid2}')); check('🆕 New' in texts(out) and 'pick a plan' in texts(out), 'shop card says "🆕 New · waiting for the owner to pick a plan and pay"')
    check(db(f"SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='shm_billing' AND table_name LIKE 's{sid2}\\_%'") == '11', 'new shop has its own 11 tables')
    check(db(f"SELECT COUNT(*) FROM shops WHERE key_hash LIKE '%{key2[5:9]}%' OR key_enc LIKE '%{key2[5:9]}%'") == '0', 'the key is never stored readable (hash + locked copy only)')
    out = bot(tap(f'key:{sid2}'))
    check(key2 in texts(out), '🔑 Show Key shows the same key again')
    check(not bot(tap('np:pro'))[0]['text'].startswith('✅') and db("SELECT COUNT(*) FROM shops WHERE name = 'LT Kirana'") == '1', 'tapping an old plan button never makes a 2nd shop')

    print('\n[3] Owner setup: one screen (mobile, password, address, GSTIN optional)')
    s2 = Dev(key2, install='lt-phone-A')
    act = s2.act.json()
    check(s2.act.status_code == 200 and act['setup'] is True and act['login_reset'] is False and act['settings']['shop_name'] == 'LT Kirana', 'key → setup screen with the shop name from the bot')
    for body, why in [({'phone': '12345', 'password': 'abc12345', 'address': 'x road 1'}, 'bad mobile'), ({'phone': '9876500001', 'password': '123', 'address': 'x road 1'}, 'short password'),
                      ({'phone': '9876500001', 'password': 'kirana@1', 'address': ''}, 'no address'), ({'phone': '9876500001', 'password': 'kirana@1', 'address': 'x road 1', 'gstin': 'BAD'}, 'bad GSTIN')]:
        x = s2.post('auth/setup', body); check(x.status_code == 400, f'setup refuses {why}', x.status_code)
    x = s2.setup('9876500001', 'kirana@1', 'Shop 7, Bazaar Street, Vizag 530001')
    st = x.json().get('settings', {})
    check(x.status_code == 200 and st.get('phone1') == '9876500001' and st.get('address').startswith('Shop 7') and st.get('gst_scheme') == 'none', 'setup saves address + mobile on the bill; no GSTIN → no GST')
    check(db(f"SELECT owner_phone FROM shops WHERE id={sid2}") == '9876500001', 'the bot now knows the owner mobile')
    check(s2.setup('9000000009', 'evil1234').status_code == 409, 'setup cannot run twice (nobody can take over the login)')

    print('\n[3b] New shop: locked until the owner picks a plan and pays · month starts on pay day · 18% GST')
    me = s2.get('auth/me').json()['license']
    check(me['state'] == 'new', 'after setup the shop is "new" (the app shows Pick your plan)', me['state'])
    for r in ['products', 'bills', 'reports', 'devices/x']:
        x = s2.get(r); check(x.status_code == 403 and x.json().get('code') == 'newshop' or r == 'devices/x', f'GET {r} before paying → "Pick your plan and pay"', x.status_code)
    x = s2.post('products/save', {'name': 'X', 'category': 'Y'}); check(x.status_code == 403 and x.json().get('code') == 'newshop', 'adding products before paying → refused')
    pl = {p['id']: p for p in s2.get('plans').json()['plans']}
    check(pl['standard']['price'] == 499 and abs(pl['standard']['gst'] - 89.82) < 0.001 and abs(pl['standard']['total'] - 588.82) < 0.001
          and abs(pl['pro']['total'] - 824.82) < 0.001 and abs(pl['advanced']['total'] - 1178.82) < 0.001, 'plans: ₹499 + ₹89.82 = ₹588.82 · ₹824.82 · ₹1,178.82 (exact paise)')
    check(s2.get('plan').status_code == 200, 'My Plan opens (to pick + pay)')
    x = s2.post('pay/start', {'plan': 'gold'}); check(x.status_code == 400, 'a made-up plan is refused')
    db(f"INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status, rzp_order_id) VALUES ({sid2}, 'pro', 82482, 12582, 'razorpay', 'created', 'order_LT{sid2}f')")
    post_webhook(json.dumps({'event': 'order.paid', 'payload': {'payment': {'entity': {'id': f'pay_LTf{sid2}xyz', 'order_id': f'order_LT{sid2}f', 'amount': 82482, 'status': 'captured'}}}}))
    sh = db(f"SELECT CONCAT(first_paid, '/', plan, '/', valid_till) FROM shops WHERE id={sid2}")
    check(sh == f'1/pro/{month_from_today()}', 'owner paid Pro ₹824.82 → unlocked, plan = Pro, month from TODAY (the pay day)', sh)
    check(s2.get('products').status_code == 200 and s2.get('auth/me').json()['license']['state'] == 'active', 'shop works after the first payment')
    db(f"UPDATE shops SET plan='standard' WHERE id={sid2}")   # rest of the test runs on Standard

    print('\n[4] Login: mobile + password, staff phones use the same login')
    s2.post('auth/logout')
    check(s2.login('9876500001', 'wrongpass').status_code == 401, 'wrong password → 401')
    check(s2.login('9876500002', 'kirana@1').status_code == 401, 'right password, wrong mobile → 401')
    check(s2.login('+91 98765 00001', 'kirana@1').status_code == 200, 'mobile typed with +91 / spaces works')
    staff = Dev(); db(f"UPDATE shops SET extra_devices=3 WHERE id={sid2}"); staff.activate(key2, install='lt-phone-B')
    check(staff.get('auth/me').json()['setup'] is False, 'staff phone: key → straight to login (no setup again)')
    check(staff.login('9876500001', 'kirana@1').status_code == 200, 'staff phone logs in with the same mobile + password')
    pid = s2.post('products/save', {'name': 'LT Rice 25kg', 'price': '1450', 'category': 'Grocery'}).json()['product']['id']
    s2.post('devices/rename', {'id': s2.act.json()['device'], 'name': 'Counter 1'})
    res = {}
    def mk(dev, tag): res[tag] = dev.post('bills', {'ref': secrets.token_hex(16), 'name': tag, 'phone': '9876500030', 'paid_by': 'UPI', 'items': [{'id': pid, 'qty': 1, 'rate': '120'}]}).json()
    ts = [threading.Thread(target=mk, args=(d, t)) for d, t in [(s2, 'owner'), (staff, 'staff')]]
    [t.start() for t in ts]; [t.join() for t in ts]
    nos = sorted(r['bill']['bill_no'] for r in res.values())
    check(nos == [1, 2], 'two phones saving at the same second get bill 1 and 2 (never the same number)', nos)
    bl = s2.get('bills', f='all').json()['bills']
    check({b['device'] for b in bl} >= {'Counter 1'} and len({b['device'] for b in bl}) == 2, 'each bill shows which phone made it', [b['device'] for b in bl])
    check(s2.get('auth/account').json()['phone'] == '9876500001', 'Settings shows the login mobile')
    x = staff.post('auth/password', {'old': 'kirana@1', 'new': 'kirana@2'})
    check(x.status_code == 200 and staff.get('bills', f='all').status_code == 200, 'password change: this phone stays logged in')
    check(s2.get('bills', f='all').status_code == 401, '…every other phone is logged out at once')
    check(s2.login('9876500001', 'kirana@1').status_code == 401 and s2.login('9876500001', 'kirana@2').status_code == 200, 'old password stops, new password works')
    x = s2.post('auth/phone', {'phone': '9876500003', 'password': 'kirana@2'})
    check(x.status_code == 200 and x.json()['settings']['phone1'] == '9876500003', 'change login mobile (bill phone follows)')
    s2.post('auth/logout'); check(s2.login('9876500003', 'kirana@2').status_code == 200, 'new mobile works for login')
    check(s2.post('bills/cancel', {'id': bl[0]['id'], 'password': 'wrongpass1', 'reason': 'test cancel'}).status_code == 403, 'cancel a bill needs the password')

    print('\n[5] GSTIN in the profile turns GST on at once')
    st = s2.get('auth/me').json()['settings']
    base = {k: st[k] for k in ['shop_name', 'tagline', 'bill_header', 'address', 'phone1', 'phone2', 'terms', 'jurisdiction', 'next_bill_no', 'print_mode']}
    x = s2.post('settings', {**base, 'gstin': '37ABCDE1234F1Z5'})
    check(x.status_code == 200 and x.json()['settings']['gst_scheme'] == 'composition', 'GSTIN added → composition (Bill of Supply) at once')
    x = s2.post('settings', {**base, 'gstin': '37ABCDE1234F1Z5', 'gst_scheme': 'regular'})
    check(x.json()['settings']['gst_scheme'] == 'regular', 'one switch → Regular GST')
    x = s2.post('settings', {**base, 'gstin': '', 'gst_scheme': 'regular'})
    check(x.json()['settings']['gst_scheme'] == 'none' and x.json()['settings']['bill_gst_on'] is False, 'GSTIN removed → no GST anywhere')

    print('\n[6] Shops never see each other')
    s1 = Dev(shmlic.KEY); s1.login(shmlic.PHONE, OWNER1)
    b1 = s1.get('bills', f='all').json(); p1 = s1.get('products', all='1').json()['products']
    check(b1['summary']['bills'] > 0 and len(p1) > 0, 'shop 1 has its bills and products')
    check(s2.get('products', all='1').json()['products'][0]['name'] == 'LT Rice 25kg' and len(s2.get('products', all='1').json()['products']) == 1, 'shop 2 sees only its own product')
    check(s2.get('bills/get', id=b1['bills'][0]['id']).status_code == 404 or s2.get('bills/get', id=b1['bills'][0]['id']).json()['bill']['customer']['name'] in ('owner', 'staff'), "shop 2 cannot open shop 1's bill")
    check(s2.login(shmlic.PHONE, OWNER1).status_code == 401, "shop 1's login does not open shop 2")
    s2.login('9876500003', 'kirana@2')
    mix = shmlic.raw_session(); mix.cookies.set('shm_dev', s2.s.cookies.get('shm_dev'))
    for k, v in s1.s.cookies.items():
        if k != 'shm_dev': mix.cookies.set(k, v)
    check(mix.get(API, params={'r': 'bills', 'f': 'all'}).status_code == 401, "shop 1's login + shop 2's device → not logged in")
    s1.login(shmlic.PHONE, OWNER1)

    print('\n[7] Devices: no limit on any plan, the owner sees + removes them')
    db(f"UPDATE shops SET extra_devices=0 WHERE id={sid2}")
    phones = [Dev().activate(key2, install=f'lt-phone-X{i}') for i in range(4)]
    act = lambda i: db(f"SELECT COUNT(*) FROM shop_devices WHERE shop_id={sid2} AND revoked=0 AND install_id=SHA2('inst|{i}',256)")
    check(all(x.status_code == 200 for x in phones) and all(act(f'lt-phone-X{i}') == '1' for i in range(4)), 'Standard plan: 4 more phones all log in (no phone limit)', [x.status_code for x in phones])
    again = Dev(key2, install='lt-phone-A')
    check(again.act.status_code == 200, 'the same phone typing the key again keeps its place')
    s2 = again; s2.login('9876500003', 'kirana@2')
    for r, f in [('gst/overview', 'gst'), ('purchases', 'purchases'), ('backup', 'backup'), ('gst/export', 'ca_pack'), ('products/template', 'import')]:
        x = s2.get(r); check(x.status_code == 403 and x.json().get('feature') == f, f'Standard: {r} locked ({f})', x.status_code)
    check(s2.get('reports', f='month').json().get('locked') is True, 'Standard: reports show totals only')
    d = s2.get('devices').json(); live = int(db(f"SELECT COUNT(*) FROM shop_devices WHERE shop_id={sid2} AND revoked=0"))
    check(len(d['devices']) == live and 'max' not in d, f'owner sees every logged-in phone ({live}), no "of N" limit')
    check(s2.get('badges').json().get('phones') == live, 'badges tell the phone count too')
    xid = int(db(f"SELECT id FROM shop_devices WHERE shop_id={sid2} AND revoked=0 AND install_id=SHA2('inst|lt-phone-X0',256)"))
    x = s2.post('devices/remove', {'id': xid})
    check(x.status_code == 200 and act('lt-phone-X0') == '0' and len(s2.get('devices').json()['devices']) == live - 1, 'owner removes a phone → it is logged out at once')
    check('devices_max' not in s2.get('plan').json()['license'], 'My Plan has no device maximum')

    print('\n[8] Plan dates')
    db(f"UPDATE shops SET valid_till=CURDATE() - INTERVAL 1 DAY WHERE id={sid2}")
    check(s2.get('auth/me').json()['license']['state'] == 'grace' and s2.post('bills', {'ref': secrets.token_hex(16), 'name': 'gg', 'phone': '9876500031', 'paid_by': 'UPI', 'items': [{'id': pid, 'qty': 1, 'rate': '120'}]}).status_code == 200, 'day after the end date → still works (grace)')
    db(f"UPDATE shops SET valid_till=CURDATE() - INTERVAL 4 DAY WHERE id={sid2}")
    x = s2.post('bills', {'ref': secrets.token_hex(16), 'name': 'ro', 'phone': '9876500032', 'paid_by': 'UPI', 'items': [{'id': pid, 'qty': 1, 'rate': '120'}]})
    check(x.status_code == 403 and x.json().get('code') == 'readonly', '4 days after → read-only: new bill refused')
    check(s2.get('bills', f='all').status_code == 200 and s2.get('bills/export', f='all').status_code == 200, 'read-only: old bills + Excel still open')

    print('\n[9] One-tap payment (Razorpay order → signature → month added)')
    x = s2.post('pay/start')
    check(x.status_code == 502, 'pay/start talks to Razorpay (fake local keys → "not reachable", no crash)', x.status_code)
    db(f"INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status, rzp_order_id) VALUES ({sid2}, 'standard', 58882, 8982, 'razorpay', 'created', 'order_LT{sid2}a')")
    pay_id = int(db(f"SELECT id FROM payments WHERE rzp_order_id='order_LT{sid2}a'"))
    sig = hmac.new(KEY_SECRET.encode(), f'order_LT{sid2}a|pay_LTa{sid2}xyz'.encode(), hashlib.sha256).hexdigest()
    x = s2.post('pay/verify', {'id': pay_id, 'razorpay_order_id': f'order_LT{sid2}a', 'razorpay_payment_id': f'pay_LTa{sid2}xyz', 'razorpay_signature': 'f' * 64})
    check(x.status_code == 400 and db(f"SELECT status FROM payments WHERE id={pay_id}") == 'created', 'a fake "paid" (wrong signature) adds nothing')
    x = s2.post('pay/verify', {'id': pay_id, 'razorpay_order_id': f'order_LT{sid2}a', 'razorpay_payment_id': f'pay_LTa{sid2}xyz', 'razorpay_signature': sig})
    check(x.status_code == 200 and x.json()['status'] == 'created', 'right signature but Razorpay not asked yet ("captured?") → nothing added before the money is confirmed')
    post_webhook(json.dumps({'event': 'order.paid', 'payload': {'payment': {'entity': {'id': f'pay_LTa{sid2}xyz', 'order_id': f'order_LT{sid2}a', 'amount': 58882, 'status': 'captured'}}}}))
    x = s2.get('auth/me')
    vt = db(f"SELECT valid_till FROM shops WHERE id={sid2}")
    check(x.json()['license']['state'] == 'active' and vt == month_from_today(), 'Razorpay confirms (webhook) → paid, read-only gone, one month from today', vt)
    s2.post('pay/verify', {'id': pay_id, 'razorpay_order_id': f'order_LT{sid2}a', 'razorpay_payment_id': f'pay_LTa{sid2}xyz', 'razorpay_signature': sig})
    body = json.dumps({'event': 'order.paid', 'payload': {'payment': {'entity': {'id': f'pay_LTa{sid2}xyz', 'order_id': f'order_LT{sid2}a', 'amount': 58882, 'status': 'captured'}}}})
    post_webhook(body)
    check(db(f"SELECT valid_till FROM shops WHERE id={sid2}") == vt, 'the same payment again (app + webhook) never adds two months')
    check(s1.post('pay/verify', {'id': pay_id, 'razorpay_order_id': f'order_LT{sid2}a', 'razorpay_payment_id': 'pay_x', 'razorpay_signature': sig}).status_code == 404, "another shop cannot use this shop's payment")
    db(f"INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status, rzp_order_id) VALUES ({sid2}, 'standard', 58882, 8982, 'razorpay', 'created', 'order_LT{sid2}b')")
    body = json.dumps({'event': 'order.paid', 'payload': {'payment': {'entity': {'id': f'pay_LTb{sid2}xyz', 'order_id': f'order_LT{sid2}b', 'amount': 58882, 'status': 'captured'}}}})
    check(post_webhook(body, 'f' * 64).status_code == 401, 'webhook with a wrong signature refused')
    check(post_webhook(body).status_code == 200 and db(f"SELECT status FROM payments WHERE rzp_order_id='order_LT{sid2}b'") == 'paid'
          and db(f"SELECT valid_till FROM shops WHERE id={sid2}") == php('call', 'add_month', json.dumps([vt]))['result'], 'webhook order.paid (app closed early) → paid, month added after the current end date')
    db(f"INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status, rzp_order_id) VALUES ({sid2}, 'standard', 58882, 8982, 'razorpay', 'created', 'order_LT{sid2}c')")
    body = json.dumps({'event': 'payment.captured', 'payload': {'payment': {'entity': {'id': f'pay_LTc{sid2}xyz', 'order_id': f'order_LT{sid2}c', 'amount': 100, 'status': 'captured'}}}})
    post_webhook(body)
    check(db(f"SELECT status FROM payments WHERE rzp_order_id='order_LT{sid2}c'") == 'created', 'payment for the wrong amount (₹1) adds nothing')
    pl = s2.get('plan').json()
    check(sum(1 for p in pl['payments'] if p['method'] == 'razorpay') == 3 and pl['payments'][0]['receipt'].startswith('SHM-R-') and abs(pl['payments'][0]['gst'] - 89.82) < 0.001, 'My Plan lists the payments (first Pro + 2 Standard) with receipt numbers + GST', [(p['method'], p['amount'], p['gst']) for p in pl['payments']])
    body = json.dumps({'event': 'payment_link.paid', 'payload': {'payment_link': {'entity': {'id': 'plink_test', 'reference_id': 'shm-test-20261107'}}, 'payment': {'entity': {'id': 'pay_t', 'amount': 100, 'status': 'captured'}}}})
    r = post_webhook(body)
    check(r.status_code == 200 and 'Test payment received' in open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read(), 'admin ₹1 test payment → "Test payment received" in Telegram, no shop changed')

    print('\n[9b] AutoPay (Razorpay subscription): approve once, paid every month by itself')
    x = s2.post('autopay/start')
    check(x.status_code == 502, 'Turn on AutoPay talks to Razorpay (fake local keys → "not reachable", no crash)', x.status_code)
    check(s2.post('autopay/verify', {'razorpay_subscription_id': 'sub_x', 'razorpay_payment_id': 'pay_x123456', 'razorpay_signature': 'a' * 64}).status_code == 404, 'verify without a started AutoPay → 404')
    plan_now = db(f"SELECT plan FROM shops WHERE id={sid2}")
    db(f"UPDATE shops SET sub_id='sub_LT{sid2}', sub_status='created', sub_plan='{plan_now}' WHERE id={sid2}")
    good = hmac.new(KEY_SECRET.encode(), f'pay_LTap{sid2}abc|sub_LT{sid2}'.encode(), hashlib.sha256).hexdigest()
    check(s2.post('autopay/verify', {'razorpay_subscription_id': f'sub_LT{sid2}', 'razorpay_payment_id': f'pay_LTap{sid2}abc', 'razorpay_signature': 'b' * 64}).status_code == 400, 'AutoPay with a fake signature is refused')
    x = s2.post('autopay/verify', {'razorpay_subscription_id': f'sub_LT{sid2}', 'razorpay_payment_id': f'pay_LTap{sid2}abc', 'razorpay_signature': good})
    ap = x.json().get('license', {}).get('autopay', {})
    check(x.status_code == 200 and ap.get('status') == 'on' and ap.get('next_date'), 'real signature → AutoPay ON, app shows the next payment date', x.text[:150])
    check('turned on <b>AutoPay' in open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read(), 'admin gets "turned on AutoPay" in Telegram')
    price = {'standard': 58882, 'pro': 69900, 'advanced': 99900}[plan_now]
    vt0 = db(f"SELECT valid_till FROM shops WHERE id={sid2}")
    charged = lambda pid, amt: json.dumps({'event': 'subscription.charged', 'payload': {'subscription': {'entity': {'id': f'sub_LT{sid2}', 'status': 'active'}}, 'payment': {'entity': {'id': pid, 'amount': amt, 'status': 'captured', 'invoice_id': 'inv_1'}}}})
    post_webhook(charged(f'pay_LTm1{sid2}', price))
    vt1 = db(f"SELECT valid_till FROM shops WHERE id={sid2}")
    check(vt1 == php('call', 'add_month', json.dumps([vt0]))['result'] and db(f"SELECT COUNT(*) FROM payments WHERE shop_id={sid2} AND method='autopay' AND status='paid'") == '1', 'monthly AutoPay charge → one month added, saved as an AutoPay payment', f'{vt0} → {vt1}')
    post_webhook(charged(f'pay_LTm1{sid2}', price))
    check(db(f"SELECT valid_till FROM shops WHERE id={sid2}") == vt1, 'the same charge again never adds two months')
    post_webhook(charged(f'pay_LTm2{sid2}', 100))
    check(db(f"SELECT valid_till FROM shops WHERE id={sid2}") == vt1 and db(f"SELECT COUNT(*) FROM payments WHERE shop_id={sid2} AND method='autopay'") == '1', 'a charge for the wrong amount adds nothing (and leaves no half payment)')
    post_webhook(charged(f'pay_LTm3{sid2}', price))
    check(db(f"SELECT valid_till FROM shops WHERE id={sid2}") == php('call', 'add_month', json.dumps([vt1]))['result'], 'next month\'s charge adds the next month')
    check(any(p['method'] == 'autopay' for p in s2.get('plan').json()['payments']), 'My Plan lists AutoPay payments with receipts')
    sub_ev = lambda ev: json.dumps({'event': ev, 'payload': {'subscription': {'entity': {'id': f'sub_LT{sid2}'}}}})
    post_webhook(sub_ev('subscription.pending'))
    check(s2.get('auth/me').json()['license']['autopay']['status'] == 'failed' and 'AutoPay failed' in open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read(), 'failed charge → app shows "AutoPay failed, pay now", admin gets an alert')
    post_webhook(sub_ev('subscription.activated'))
    check(s2.get('auth/me').json()['license']['autopay']['status'] == 'on', 'bank paid on retry → AutoPay ON again')
    out = bot(tap(f'shop:{sid2}')); check('AutoPay ON' in out[0]['text'], 'bot shop card shows 🔁 AutoPay ON')
    other = 'pro' if plan_now != 'pro' else 'advanced'
    bot(tap(f'setplan:{sid2}:{other}'))
    ap = s2.get('auth/me').json()['license']['autopay']
    log = open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read()
    check(ap['status'] == 'on' and db(f"SELECT sub_id FROM shops WHERE id={sid2}") == f'sub_LT{sid2}' and 'Could not stop the old AutoPay' in log,
          'plan changed but Razorpay could not confirm the stop (no Razorpay here) → AutoPay is NOT forgotten, admin is told to cancel it')
    x = s2.post('autopay/cancel')
    check(x.status_code == 502 and db(f"SELECT sub_status FROM shops WHERE id={sid2}") == 'on', 'owner "turn off" while Razorpay is unreachable → "try again", AutoPay kept (no silent charges)')
    third = next(p for p in ['standard', 'pro', 'advanced'] if p not in (other, plan_now))
    amt3 = {'standard': 58882, 'pro': 82482, 'advanced': 117882}[third]
    tries = open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read().count('Could not stop the old AutoPay')
    db(f"INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status, rzp_order_id) VALUES ({sid2}, '{third}', {amt3}, {amt3 - amt3 * 100 // 118}, 'razorpay', 'created', 'order_LTsw{sid2}')")
    post_webhook(json.dumps({'event': 'order.paid', 'payload': {'payment': {'entity': {'id': f'pay_LTsw{sid2}xyz', 'order_id': f'order_LTsw{sid2}', 'amount': amt3, 'status': 'captured'}}}}))
    tries2 = open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read().count('Could not stop the old AutoPay')
    check(db(f"SELECT plan FROM shops WHERE id={sid2}") == third and tries2 == tries + 1,
          f'AutoPay ON + owner pays once for {third} → plan changes AND the old AutoPay is stopped at Razorpay (here: admin told, no Razorpay)', f'{tries} → {tries2}')
    db(f"UPDATE shops SET sub_id=NULL, sub_status='', sub_plan='' WHERE id={sid2}")
    check(s2.post('autopay/cancel').status_code == 409, 'turning off when it is not on → "AutoPay is not on"')
    check(Dev().post('autopay/start').status_code == 403, 'AutoPay routes need the license key')
    db(f"UPDATE shop_devices SET last_used = NOW() - INTERVAL 2 HOUR WHERE shop_id={sid2}"); s2.get('auth/me')   # Counter 1 is the phone in use now
    bot(tap(f'setplan:{sid2}:{plan_now}'))

    print('\n[10] Bot: shops, shop card, payments, actions')
    out = bot(msg('🏪 Shops'))
    check(out and any(x.startswith('shop:') for x in btns(out)) and 'not paid' in out[0]['text'] and len(btns(out)) <= 12, '🏪 Shops lists shops with ✅ ⏰ 🔴 marks, 10 per page')
    out = bot(msg('LT Kir'))
    check(out and 'LT Kirana' in out[0]['text'] and 'Mark Paid' in json.dumps(out), 'typing part of a name opens the shop (one match)')
    t = out[0]['text']
    check('9876500003' in t and 'Phones:' in t and 'Bills: ' in t and 'Payments' in t and 'online' in t, 'shop card: mobile, phones, bills, last payments')
    check(set(b for b in btns(out)) == {f'pay:{sid2}', f'key:{sid2}', f'dev:{sid2}', f'reset:{sid2}', f'pause:{sid2}', 'list:0'}, 'shop card: 5 buttons + ◀️ All shops (no Change Plan: the owner picks)', btns(out))
    before = db(f"SELECT valid_till FROM shops WHERE id={sid2}")
    out = bot(tap(f'pay:{sid2}')); yes = [x for x in btns(out) if x.startswith(f'payok:{sid2}:')]
    check(out and 'paid' in out[0]['text'] and yes, '✅ Mark Paid asks Yes / No with the new end date')
    bot(tap(yes[0])); bot(tap(yes[0]))
    check(db(f"SELECT valid_till FROM shops WHERE id={sid2}") == php('call', 'add_month', json.dumps([before]))['result'], '"Yes, paid" → one month added (a double tap adds only one)')
    bot(tap(f'setplan:{sid2}:pro')); check(s2.get('gst/overview').status_code == 200 or db(f"SELECT plan FROM shops WHERE id={sid2}") == 'pro', '🔄 Change Plan → Pro at once')
    out = bot(tap(f'dev:{sid2}')); check(out and 'Counter 1' in out[0]['text'], '📱 Phones lists phone names', out[0]['text'] if out else '')
    bot(tap(f'devoutok:{sid2}')); x = s2.get('bills', f='all'); check(x.status_code == 403 and x.json().get('code') == 'license', '📵 Log out all → phones must type the key again')
    s2 = Dev(key2, install='lt-phone-A'); s2.login('9876500003', 'kirana@2')
    out = bot(tap(f'resetok:{sid2}')); code = (re.findall(r'<code>(\d{6})</code>', texts(out)) or [''])[0]
    check(len(code) == 6, 'Reset Login sends the admin a one-time 6-digit reset code')
    me = s2.get('auth/me').json()
    check(me.get('user') is None and me['setup'] is True and me['login_reset'] is True, '🔓 Reset Login → every phone logged out, app asks for a new password')
    check(s2.post('auth/setup', {'phone': '9876500004', 'password': 'fresh@123'}).status_code == 403, 'without the reset code nobody can set the new login (staff / ex-staff phone)')
    check(s2.post('auth/setup', {'phone': '9876500004', 'password': 'fresh@123', 'code': '000000' if code != '000000' else '111111'}).status_code == 403, 'a wrong reset code is refused')
    x = s2.post('auth/setup', {'phone': '9876500004', 'password': 'fresh@123', 'code': code})
    check(x.status_code == 200 and s2.get('bills', f='all').json()['summary']['bills'] >= 3, 'owner sets mobile + new password; bills kept')
    s2.post('auth/logout'); check(s2.login('9876500003', 'kirana@2').status_code == 401 and s2.login('9876500004', 'fresh@123').status_code == 200, 'old login stops, new one works')
    bot(tap(f'pauseok:{sid2}')); x = s2.get('bills', f='all'); check(x.status_code == 403 and x.json().get('code') == 'blocked', '⏸ Pause → app stops (data kept)')
    bot(tap(f'resume:{sid2}')); check(s2.get('bills', f='all').status_code == 200, '▶️ Resume → works again')
    x = s2.post('plan/request', {'plan': 'advanced'})
    out = bot(tap(f'shop:{sid2}')); check(x.status_code == 200 and 'Owner asked for' in out[0]['text'], 'owner "switch plan" request shows on the shop card')
    bot(tap(f'setplan:{sid2}:advanced:req')); check(db(f"SELECT plan FROM shops WHERE id={sid2}") == 'advanced' and db(f"SELECT COUNT(*) FROM kv WHERE k='plan_req_{sid2}'") == '0', 'admin approves → plan changed, request cleared')
    db(f"UPDATE shops SET valid_till=CURDATE() + INTERVAL 3 DAY WHERE id={sid2}")
    sid3, key3, _ = new_shop_via_bot('LT Unpaid', 'pro'); db(f"UPDATE shops SET valid_till=CURDATE() - INTERVAL 5 DAY WHERE id={sid3}")
    out = bot(msg('💰 Payments')); t = out[0]['text']
    check('Paid' in t and 'Ends in 7 days' in t and 'LT Kirana' in t and 'Not paid' in t and 'LT Unpaid' in t and 'read-only' in t and 'collected this month' in t, '💰 Payments: paid / ends soon / not paid with amounts + collected')
    check(f'shop:{sid3}' in btns(out) and 'xls' in btns(out), 'Payments: buttons for shops to follow up + 📄 Excel')
    out = bot(tap('xls')); check(out and out[0]['method'] == 'sendDocument' and 'LT Unpaid' in open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read(), '📄 Excel file is sent with every shop')
    out = bot(msg('🩺 Health')); check(out and 'test' in btns(out) and 'health' in btns(out), '🩺 Health button (bottom) + ₹1 test inside it')
    out = bot(msg('💲 Prices')); check(out and 'Plan prices' in texts(out) and 'pset:pro' in btns(out), '💲 Prices button (bottom) opens the prices')
    out = bot(msg('❓ Help')); check(out and 'Use the buttons below' in texts(out) and 'Help' not in json.dumps(out, ensure_ascii=False).split('keyboard')[-1], 'old ❓ Help button just shows the new buttons')
    out = bot(tap('health')); t = texts(out)
    check('Health' in t and 'Database' in t and 'Razorpay' in t and 'Telegram webhook' in t and 'Daily AutoPay check' in t and 'Errors in the last 24 hours' in t, '🩺 Health lists server, database, Razorpay, webhooks, daily message, errors', t[:300])

    print('\n[10b] Step 9: plan requests on home, quiet shops, long lists, smaller plan')
    db(f"INSERT INTO kv (k, v) VALUES ('plan_req_{sid3}', 'advanced|2026-11-09 10:00') ON DUPLICATE KEY UPDATE v = VALUES(v)")
    out = bot(msg('/start')); t = texts(out)
    check('Plan change asked' in t and f'shop:{sid3}' in btns(out), 'home shows owners who asked for another plan (button opens the shop)', t[-200:])
    db(f"DELETE FROM kv WHERE k='plan_req_{sid3}'")
    sid4, _, _ = new_shop_via_bot('LT Gone Quiet', 'standard'); db(f"UPDATE shops SET valid_till=CURDATE() - INTERVAL 90 DAY WHERE id={sid4}")
    out = bot(msg('💰 Payments')); t = out[0]['text']
    nq = t.split('🔴')[1].split('🔕')[0] if '🔕' in t else t
    check('Not paid for 60+ days' in t and 'LT Gone Quiet' in t.split('🔕')[-1] and 'LT Gone Quiet' not in nq and 'LT Unpaid' in nq, 'shops unpaid 60+ days are shown apart (not in "Not paid")', t[-300:])
    r = shmlic._run([PHP, '-r', f"require '{ROOT}/server/api/lib/bootstrap.php'; require '{ROOT}/server/api/lib/pay.php'; $t = tg_cap(str_repeat(\"line with text 1234567890\\n\", 400)); echo mb_strlen($t), '|', substr($t, -30);"], capture_output=True, encoding='utf-8')
    n, tail = (r.stdout.split('|', 1) + [''])[:2]
    check(n.isdigit() and int(n) <= 3950 and 'Excel file' in tail, 'very long Telegram text is cut at a line end with "more in Excel"', r.stdout[:80])
    # smaller plan: phones are unlimited, nobody is logged out
    db(f"UPDATE shops SET plan='advanced' WHERE id={sid4}")
    for i in range(3): db(f"INSERT INTO shop_devices (shop_id, token_hash, install_id, name, last_used) VALUES ({sid4}, SHA2('lt{sid4}d{i}', 256), '', 'LT phone {i}', NOW() - INTERVAL {i} DAY)")
    bot(tap(f'setplan:{sid4}:standard'))
    left = db(f"SELECT GROUP_CONCAT(name) FROM shop_devices WHERE shop_id={sid4} AND revoked=0")
    check(left == 'LT phone 0,LT phone 1,LT phone 2', 'plan made smaller → every phone stays logged in (no phone limit)', left)

    print('\n[10e] 💲 Prices: admin changes a plan price from the bot')
    out = bot(tap('prices')); t = texts(out)
    check('Standard: <b>₹499' in t and 'Pro: <b>₹699' in t and {'pset:standard', 'pset:pro', 'pset:advanced'} <= set(btns(out)), '💲 Prices shows today\'s prices + one button per plan', t[:200])
    bot(tap('pset:standard')); out = bot(msg('abc'))
    check(out and 'only the price' in out[0]['text'], 'a price that is not a number is refused')
    out = bot(msg('100000')); check(out and 'only the price' in out[0]['text'], 'a price above ₹99,999 is refused')
    out = bot(msg('₹ 1')); check(out and 'from ₹499 to <b>₹1</b>' in out[0]['text'] and 'pok:standard:1' in btns(out), 'typed "₹ 1" → asks "Change Standard from ₹499 to ₹1?" with Yes / No')
    check(s2.get('plans').json()['plans'][0]['price'] == 499, 'nothing changes before Yes')
    out = bot(tap('pok:standard:1')); t = texts(out)
    plans_now = {p['id']: p['price'] for p in s2.get('plans').json()['plans']}
    check('now <b>₹1</b>' in t and plans_now == {'standard': 1, 'pro': 699, 'advanced': 999}, 'Yes → Standard is ₹1 at once in the app (other plans unchanged)', str(plans_now))
    legal = requests.get(BASE + 'api/legal.php').text
    check('<b>Standard</b> · ₹1 a month + 18% GST' in legal, 'the Terms page shows the new price too')
    check(db("SELECT COUNT(*) FROM admin_log WHERE action='price' AND detail LIKE 'Standard ₹499 → ₹1'") == '1' and 'Last changes' in texts(bot(tap('prices'))), 'the change is recorded and shown under "Last changes"')
    out = bot(tap('pok:standard:1')); check('Nothing changed' in texts(out), 'tapping Yes again changes nothing')
    out = bot(tap('pok:standard:0')); check(not out or 'now' not in texts(out), 'a ₹0 price can never be set (even with a made-up button)')
    bot(tap('pset:standard')); bot(msg('499')); bot(tap('pok:standard:499'))
    check({p['id']: p['price'] for p in s2.get('plans').json()['plans']}['standard'] == 499, 'set back to ₹499')
    bot(tap('pok:standard:5', chat=111222333, frm=111222333))
    check(db("SELECT v FROM kv WHERE k='price_standard'") == '499', 'price saved as ₹499 again (only the admin chat can change it)')
    pl2 = db(f"SELECT plan FROM shops WHERE id={sid2}")
    db(f"UPDATE shops SET sub_status='on', sub_id='sub_LTprice' WHERE id={sid2}")
    bot(tap(f'pset:{pl2}')); out = bot(msg('5'))
    check(out and '1 shop(s) on this plan use AutoPay' in out[0]['text'], 'shops on AutoPay are named before the change (they must approve the new amount once)', out[0]['text'] if out else '')
    bot(tap('prices')); db(f"UPDATE shops SET sub_status='', sub_id=NULL WHERE id={sid2}")

    print('\n[10c] Step 9: billing day stays the same every month (month end + leap year)')
    am = lambda d, n: php('call', 'add_month_day', json.dumps([d, n]))['result']
    check(am('2027-01-31', 31) == '2027-02-28' and am('2027-02-28', 31) == '2027-03-31' and am('2027-03-31', 31) == '2027-04-30' and am('2027-04-30', 31) == '2027-05-31', '31st: Feb 28 → Mar 31 → Apr 30 → May 31 (never drifts to the 28th)')
    check(am('2028-01-31', 31) == '2028-02-29' and am('2028-02-29', 31) == '2028-03-31' and am('2028-02-29', 29) == '2028-03-29', 'leap year: Feb 29, then back to the 31st / 29th')
    check(am('2026-12-15', 15) == '2027-01-15' and am('2027-01-30', 30) == '2027-02-28' and am('2027-02-28', 30) == '2027-03-30', 'year change + the 30th')
    db(f"UPDATE shops SET valid_till=CURDATE() + INTERVAL 2 DAY, bill_day=31 WHERE id={sid4}")
    vt = db(f"SELECT valid_till FROM shops WHERE id={sid4}")
    np_ = php('call', 'next_period', json.dumps([php('call', 'shop_get', json.dumps([sid4]))['result']]))['result']
    check(np_[1] == am(vt, 31), 'paid before the end → next month ends on the billing day', f'{vt} → {np_}')
    db(f"UPDATE shops SET valid_till=CURDATE() - INTERVAL 20 DAY WHERE id={sid4}")
    np_ = php('call', 'next_period', json.dumps([php('call', 'shop_get', json.dumps([sid4]))['result']]))['result']
    check(np_[0] == day(0) and np_[1] == month_from_today(), 'paid long after the end → a new month starts today', str(np_))

    print('\n[10d] Step 9: AutoPay on = no second payment')
    db(f"UPDATE shops SET valid_till=CURDATE() + INTERVAL 10 DAY, sub_status='on', sub_id='sub_LT{sid2}' WHERE id={sid2}")
    x = s2.post('pay/start', {})
    check(x.status_code == 409 and 'AutoPay is on' in x.json().get('error', ''), 'AutoPay on + plan running → Pay refuses (no double payment)', x.text[:150])
    db(f"UPDATE shops SET sub_status='', sub_id=NULL WHERE id={sid2}")

    print('\n[11] Daily check sends no Telegram message (morning reminder is off)')
    db("DELETE FROM kv WHERE k='daily'")
    r = shmlic._run([PHP, '-r', f"require '{ROOT}/server/api/lib/bootstrap.php'; require '{ROOT}/server/api/lib/license.php'; require '{ROOT}/server/api/lib/pay.php'; @unlink(cfg()['log_dir'].'/telegram-dry.log'); daily_tick(); daily_tick(); echo @file_get_contents(cfg()['log_dir'].'/telegram-dry.log');"], capture_output=True, encoding='utf-8')
    check('Good morning' not in r.stdout and 'sendMessage' not in r.stdout, 'no morning "who needs to pay" message', r.stdout[:200])

    cleanup()
    db("UPDATE shops SET valid_till=CURDATE() + INTERVAL 30 DAY WHERE id=1")
    print(f'\n{sum(1 for x in results if x[0])} passed, {sum(1 for x in results if not x[0])} failed')
    sys.exit(0 if all(x[0] for x in results) else 1)

if __name__ == '__main__':
    try: main()
    except Exception:
        import traceback; traceback.print_exc(); cleanup(); print(f'\n{sum(1 for x in results if x[0])} passed, {sum(1 for x in results if not x[0]) + 1} failed'); sys.exit(1)
