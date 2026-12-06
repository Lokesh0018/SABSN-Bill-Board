"""
SHM Billing v2 — attack tests (LOCAL TEST SERVER ONLY). PASS = the attack failed.
Cross-shop writes on every route, payment / webhook / AutoPay abuse, Telegram bot abuse, stored XSS in every new field,
Excel formula injection, Host-header tricks. Makes a shop "LT Attacker" and removes it at the end.
Usage: python tests/attack_v2_test.py
"""
import os, re, sys, json, hmac, hashlib, secrets
import requests
import shmlic
from license_test import Dev, db, bot, msg, tap, php, post_webhook, sign_webhook, cleanup, WEBHOOK_SECRET, KEY_SECRET, ROOT, BASE, API

R = []
def check(ok, name, info=''):
    R.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))
XSS = '<img src=x onerror="window.__xss=1">'

def shop1_fingerprint():
    return db("SELECT CONCAT((SELECT COUNT(*) FROM s1_bills), '/', (SELECT COALESCE(SUM(total),0) FROM s1_bills WHERE status='ok'), '/', (SELECT COUNT(*) FROM s1_bills WHERE status='cancelled'), '/', "
              "(SELECT COUNT(*) FROM s1_products WHERE active=1), '/', (SELECT COALESCE(SUM(price),0) FROM s1_products), '/', (SELECT COUNT(*) FROM s1_purchases), '/', "
              "(SELECT COUNT(*) FROM shop_devices WHERE shop_id=1 AND revoked=0), '/', (SELECT GROUP_CONCAT(name) FROM shop_devices WHERE shop_id=1), '/', (SELECT shop_name FROM s1_settings), '/', (SELECT COUNT(*) FROM s1_gst_filings))")

def main():
    cleanup()
    db("UPDATE shops SET plan='advanced', status='active', valid_till=CURDATE() + INTERVAL 30 DAY, pin_reset=0 WHERE id=1")
    s1 = Dev(shmlic.KEY); s1.login(shmlic.PHONE, '482913')
    ids = {
        'bill': [b['id'] for b in s1.get('bills', f='all').json()['bills'][:5]],
        'product': [p['id'] for p in s1.get('products', all='1').json()['products'][:5]],
        'purchase': [p['id'] for p in s1.get('purchases').json().get('purchases', [])[:3]],
        'device': [d['id'] for d in s1.get('devices').json()['devices'][:3]],
    }
    # attacker: a real paying shop with its own key + login (Advanced so no route is plan-locked)
    out = bot(tap('new'), msg('LT Attacker'), tap('np:advanced'))
    key = re.findall(r'<code>([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})</code>', '\n'.join(o['text'] for o in out))[0]
    sid = int(db("SELECT id FROM shops WHERE name='LT Attacker'"))
    db(f"UPDATE shops SET plan='advanced', first_paid=1, valid_till=CURDATE() + INTERVAL 29 DAY WHERE id={sid}")   # v2.2: a bot shop is locked until paid; the attacker 'paid'
    a = Dev(key, install='attacker-phone'); a.setup('9000099999', 'attack@123', 'Somewhere 1')
    before = shop1_fingerprint()

    print('\n[1] Attacker shop uses shop 1 ids on every route')
    for bid in ids['bill']:
        check(a.get('bills/get', id=bid).status_code == 404 or db(f"SELECT COUNT(*) FROM s{sid}_bills WHERE id={bid}") == '1', f'GET bills/get id={bid} (shop 1 bill) not readable')
    for pid in ids['product']:
        r = a.get('products/sales', id=pid); check(r.status_code in (200, 404) and 'Lifestyle' not in r.text and 'Mattress' not in r.text, f'products/sales id={pid} shows no shop 1 data')
    for pid in ids['purchase']:
        r = a.get('purchases/photo', id=pid); check(r.status_code in (403, 404), f'purchases/photo id={pid} → {r.status_code}')
    writes = []
    for pid in ids['product']:
        writes += [('products/save', {'id': pid, 'name': 'HACKED', 'price': '1', 'category': 'x'}), ('products/hide', {'id': pid})]
    for bid in ids['bill']:
        writes.append(('bills/cancel', {'id': bid, 'password': 'attack@123', 'reason': 'hacked by other shop'}))
    for pid in ids['purchase']:
        writes.append(('purchases/delete', {'id': pid}))
    for did in ids['device']:
        writes += [('devices/remove', {'id': did}), ('devices/rename', {'id': did, 'name': 'HACKED'})]
    writes += [('gst/unfile', {'form': 'CMP-08', 'period': '2026-27-Q1'}), ('settings', {'shop_name': 'HACKED', 'next_bill_no': 999999})]
    codes = {}
    for r, body in writes:
        x = a.post(r, body); codes.setdefault(r, set()).add(x.status_code)
    check(not any(c >= 500 for v in codes.values() for c in v), 'no server errors on any cross-shop write', codes)
    check(shop1_fingerprint() == before, f'shop 1 bills, products, purchases, devices, settings, GST filings all unchanged after {len(writes)} cross-shop writes', f'{before} → {shop1_fingerprint()}')
    check(db(f"SELECT shop_name FROM s{sid}_settings") == 'HACKED', '(the attacker only changed its own shop)')

    print('\n[2] Payment fraud')
    db(f"INSERT INTO payments (shop_id, plan, amount, method, status, rzp_order_id) VALUES (1, 'advanced', 99900, 'razorpay', 'created', 'order_ATK1')")
    p1 = int(db("SELECT id FROM payments WHERE rzp_order_id='order_ATK1'"))
    sig = hmac.new(KEY_SECRET.encode(), b'order_ATK1|pay_ATK1xyz', hashlib.sha256).hexdigest()
    check(a.post('pay/verify', {'id': p1, 'razorpay_order_id': 'order_ATK1', 'razorpay_payment_id': 'pay_ATK1xyz', 'razorpay_signature': sig}).status_code == 404, "attacker cannot use shop 1's payment, even with a valid signature")
    check(a.post('pay/check', {'id': p1}).status_code == 404, "pay/check on another shop's payment → 404")
    vt = db(f"SELECT valid_till FROM shops WHERE id={sid}")
    for bad in [{'id': p1, 'razorpay_order_id': 'order_ATK1', 'razorpay_payment_id': 'pay_ATK1xyz', 'razorpay_signature': sig, 'amount': 1},
                {'id': 'x', 'razorpay_order_id': ['a']}, {'id': p1, 'razorpay_order_id': "' OR 1=1 --"}]:
        x = a.post('pay/verify', bad); check(x.status_code in (400, 404) and db(f"SELECT valid_till FROM shops WHERE id={sid}") == vt, f'odd pay/verify input refused cleanly ({x.status_code})')
    db(f"UPDATE shops SET sub_id='sub_ATK1', sub_status='on', sub_plan='advanced' WHERE id=1")
    s_sig = hmac.new(KEY_SECRET.encode(), b'pay_ATKs1xyz|sub_ATK1', hashlib.sha256).hexdigest()
    check(a.post('autopay/verify', {'razorpay_subscription_id': 'sub_ATK1', 'razorpay_payment_id': 'pay_ATKs1xyz', 'razorpay_signature': s_sig}).status_code == 404, "attacker cannot claim shop 1's AutoPay")
    check(a.post('autopay/cancel').status_code == 409 and db("SELECT sub_status FROM shops WHERE id=1") == 'on', "attacker's 'turn off AutoPay' cannot touch shop 1")
    vt1 = db("SELECT valid_till FROM shops WHERE id=1")
    body = json.dumps({'event': 'subscription.charged', 'payload': {'subscription': {'entity': {'id': 'sub_ATK1'}}, 'payment': {'entity': {'id': 'pay_ATKfake', 'amount': 99900, 'status': 'captured'}}}})
    check(requests.post(BASE + 'api/rzp.php', data=body, headers={'X-Razorpay-Signature': ''}).status_code == 401 and requests.post(BASE + 'api/rzp.php', data=body).status_code == 401, 'webhook without a signature → 401')
    check(post_webhook(body, hmac.new(b'guessed-secret', body.encode(), hashlib.sha256).hexdigest()).status_code == 401, 'webhook signed with a guessed secret → 401')
    check(post_webhook(body + ' ', sign_webhook(body)).status_code == 401, 'changing the body after signing → 401')
    check(db("SELECT valid_till FROM shops WHERE id=1") == vt1, 'no month added by any forged webhook')
    big = json.dumps({'event': 'order.paid', 'pad': 'x' * 300000})
    check(post_webhook(big).status_code in (200, 401, 413), 'a 300 KB webhook does not crash the server')
    for ev in [{'event': 'subscription.charged'}, {'event': 'order.paid', 'payload': None}, {'event': 'subscription.charged', 'payload': {'subscription': {'entity': {'id': ['x']}}}}, [1, 2], 'text']:
        b = json.dumps(ev); x = post_webhook(b); check(x.status_code in (200, 400), f'odd signed event {b[:40]} handled ({x.status_code})')
    body = json.dumps({'event': 'order.paid', 'payload': {'payment': {'entity': {'id': 'pay_ATKfail', 'order_id': 'order_ATK1', 'amount': 99900, 'status': 'failed'}}}})
    post_webhook(body); check(db(f"SELECT status FROM payments WHERE id={p1}") == 'created', 'a FAILED payment event never marks paid')
    x = requests.get(BASE + 'api/rzp.php', params={'done': '1', 'razorpay_payment_link_id': 'plink_x', 'razorpay_payment_link_reference_id': 'shm-1', 'razorpay_payment_link_status': 'paid', 'razorpay_payment_id': 'pay_x', 'razorpay_signature': 'f' * 64})
    check('Payment not finished' in x.text, 'forged "paid" return link → "Payment not finished"')
    db("UPDATE shops SET sub_id=NULL, sub_status='', sub_plan='' WHERE id=1"); db(f"DELETE FROM payments WHERE id={p1}")

    print('\n[3] Telegram bot abuse')
    check(requests.post(BASE + 'api/tg.php', json=msg('/start')).status_code == 403, 'bot address without the Telegram secret → 403')
    check(requests.post(BASE + 'api/tg.php', json=msg('/start'), headers={'X-Telegram-Bot-Api-Secret-Token': 'guess'}).status_code == 403, 'wrong secret → 403')
    for upd in [tap('payok:1', chat=555), tap('devoutok:1', chat=555), tap('resetok:1', chat=555), msg('➕ New Shop', chat=555), tap('key:1', chat=555)]:
        check(bot(upd) == [], f'stranger {json.dumps(upd)[:50]}… → no answer, nothing done')
    check(db("SELECT COUNT(*) FROM shop_devices WHERE shop_id=1 AND revoked=0") != '0' and db("SELECT pin_reset FROM shops WHERE id=1") == '0', '…shop 1 devices + login untouched')
    for d in ['shop:1 OR 1=1', 'setplan:1:root', 'setplan:1:advanced;DROP', 'pay:999999', 'list:-5', 'list:abc', 'np:../../x', 'x' * 64]:
        try: out = bot(tap(d)); ok = True
        except Exception as e: ok = False
        check(ok and db("SELECT plan FROM shops WHERE id=1") == 'advanced', f'odd button data {d[:25]!r} handled safely')

    print('\n[4] Stored XSS in every new field (web + Telegram)')
    db(f"UPDATE shops SET name = 'LT {XSS.replace(chr(39), chr(39)*2)}' WHERE id={sid}")
    a.post('devices/rename', {'id': a.act.json()['device'], 'name': XSS[:40]})
    a.post('products/save', {'name': XSS, 'price': '10', 'category': XSS[:40]})
    st = a.get('auth/me').json()['settings']
    a.post('settings', {**{k: st[k] for k in ['tagline', 'bill_header', 'address', 'phone1', 'phone2', 'terms', 'jurisdiction', 'next_bill_no', 'print_mode']}, 'shop_name': XSS, 'gstin': ''})
    pid = a.get('products', all='1').json()['products'][0]['id']
    a.post('bills', {'ref': secrets.token_hex(16), 'name': XSS[:80], 'phone': '9876500040', 'paid_by': 'UPI', 'items': [{'id': pid, 'qty': 1, 'rate': '100'}]})
    out = bot(tap(f'shop:{sid}')) + bot(msg('🏪 Shops')) + bot(msg('💰 Payments'))
    check(all('<img' not in o['text'] for o in out) and any('&lt;img' in o['text'] for o in out), 'Telegram: shop names are escaped (no raw HTML)')
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 1366, 'height': 800}); ctx.add_cookies(shmlic.cookie_for_browser(a.s.cookies.get('shm_dev')))
        pg = ctx.new_page(); dialogs = []; pg.on('dialog', lambda d: (dialogs.append(d.message), d.dismiss()))
        pg.goto(BASE); shmlic.ui_login(pg, 'attack@123', phone='9000099999')
        for v in ['newbill', 'bills', 'products', 'reports', 'plan', 'settings']:
            pg.click(f'#menu [data-v="{v}"]'); pg.wait_for_timeout(700)
        pg.click('#menu [data-v="bills"]'); pg.wait_for_timeout(600); pg.locator('#blist tr[data-id]').first.click(); pg.wait_for_timeout(600)
        hit = pg.evaluate('window.__xss === 1')
        check(not hit and not dialogs, 'web app: XSS text in shop name, device name, product, category, customer is shown as text on every screen + the bill')
        br.close()

    print('\n[5] Excel / CSV formula injection + Host header')
    db(f"UPDATE shops SET name = '=HYPERLINK(\"http://evil.example\",\"x\")' WHERE id={sid}")
    bot(tap('xls'))
    log = open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read()
    check("\\\"'=HYPERLINK" in log or "'=HYPERLINK" in log, 'payments Excel: a shop name starting with = is made harmless (prefixed with \')')
    db(f"UPDATE shops SET name = 'LT Attacker' WHERE id={sid}")
    x = requests.get(BASE + 'api/rzp.php', params={'done': '1'}, headers={'Host': 'evil.example'})
    check('evil.example' not in x.text, 'payment return page never links to a faked Host header', re.findall(r'href="[^"]+"', x.text)[:1])

    print('\n[5b] Fixes from the security review')
    out = bot(msg('/start', chat=688777422, frm=999)) + bot(tap(f'payok:{sid}:20990101', chat=688777422, frm=999))
    check(out == [], 'admin chat but a different person (e.g. a group member) → no answer, nothing done')
    db(f"UPDATE shops SET plan='standard' WHERE id={sid}")
    db(f"INSERT INTO payments (shop_id, plan, amount, gst_paise, method, status, rzp_order_id) VALUES ({sid}, 'standard', 58882, 8982, 'razorpay', 'expired', 'order_OLD{sid}')")   # a newer Pay window expired it
    db(f"UPDATE shops SET plan='advanced' WHERE id={sid}")
    vt = db(f"SELECT valid_till FROM shops WHERE id={sid}")
    post_webhook(json.dumps({'event': 'order.paid', 'payload': {'payment': {'entity': {'id': f'pay_OLD{sid}x', 'order_id': f'order_OLD{sid}', 'amount': 58882, 'status': 'captured'}}}}))
    log = open(os.path.join(ROOT, '.dev', 'logs', 'telegram-dry.log'), encoding='utf-8').read()
    check(db(f"SELECT valid_till FROM shops WHERE id={sid}") == vt and 'OLD payment window' in log, 'an old (expired) ₹588.82 window paid later adds no month and keeps the plan; admin is told')
    db(f"INSERT INTO kv (k, v) VALUES ('oldsub_sub_GONE{sid}', '{sid}') ON DUPLICATE KEY UPDATE v=VALUES(v)")
    post_webhook(json.dumps({'event': 'subscription.charged', 'payload': {'subscription': {'entity': {'id': f'sub_GONE{sid}'}}, 'payment': {'entity': {'id': f'pay_GONE{sid}x', 'amount': 117882, 'status': 'captured'}}}}))
    check(db(f"SELECT COUNT(*) FROM payments WHERE shop_id={sid} AND rzp_payment_id='pay_GONE{sid}x' AND status='paid'") == '1', 'a late charge from a stopped AutoPay is still credited to the shop (money never lost)')
    bk = a.get('backup').text
    check('$2y$' not in bk, 'the backup file has no password hashes')
    a.post('plan/request', {'plan': 'pro'}); x = a.post('plan/request', {'plan': 'standard'})
    check(x.status_code == 429, 'plan-change requests cannot flood the admin (1 per 10 minutes)')

    print('\n[6] Login / license abuse')
    db("DELETE FROM license_attempts")
    b = Dev(); x = b.post('license/activate', {'key': 'SHM-' + 'A' * 4000})
    check(x.status_code in (400, 403), 'a 4000-letter key is refused cleanly')
    x = b.post('license/activate', {'key': shmlic.KEY, 'install': '<script>' + 'x' * 500})
    check(x.status_code in (200, 409), 'odd install id cannot break activation (ignored)')
    c = Dev(key)
    x = c.post('auth/setup', {'phone': '9111111111', 'password': 'takeover1', 'address': 'x road'})
    check(x.status_code == 409, "a new phone with the key cannot take over the shop's login (setup already done)")
    db(f"UPDATE shops SET pin_reset=1 WHERE id={sid}")
    other = Dev(shmlic.KEY)
    check(other.post('auth/setup', {'phone': '9111111112', 'password': 'takeover2'}).status_code == 409, "a phone of ANOTHER shop cannot use this shop's login reset")
    db(f"UPDATE shops SET pin_reset=0 WHERE id={sid}")
    for body in [{'phone': ['9000099999'], 'password': 'attack@123'}, {'phone': '9000099999', 'password': {'$ne': 1}}, {'phone': "9000099999' OR '1'='1", 'password': "x' OR '1'='1"}, {'phone': '9000099999', 'password': 'a' * 100000}]:
        x = c.post('auth/login', body); check(x.status_code in (400, 401, 413, 429), f'odd login {str(body)[:45]} refused ({x.status_code})')

    cleanup()
    print(f'\n{sum(R)} passed, {len(R) - sum(R)} failed'); sys.exit(0 if all(R) else 1)

if __name__ == '__main__':
    try: main()
    except Exception:
        import traceback; traceback.print_exc(); cleanup(); print(f'\n{sum(R)} passed, {len(R) - sum(R) + 1} failed'); sys.exit(1)
