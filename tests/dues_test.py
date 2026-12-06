"""
SHM Billing v2.2 — Pay later (dues) + customer search + "no bill without details" (LOCAL TEST SERVER ONLY).
Uses the test shop (shop 1). Makes customers named "DT …" and leaves them (demo reset clears them).
Usage: python tests/dues_test.py
"""
import secrets, sys, time
import shmlic
from license_test import Dev, db

R = []
def check(ok, name, info=''):
    R.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))

def main():
    T = time.strftime('%H%M%S')
    o = Dev(shmlic.KEY); o.login(shmlic.PHONE, '482913')
    pid = o.get('products').json()['products'][0]['id']
    def bill(name, phone, rate, paid='Later', qty=1):
        return o.post('bills', {'ref': secrets.token_hex(16), 'name': name, 'phone': phone, 'paid_by': paid, 'items': [{'id': pid, 'qty': qty, 'rate': rate}]})
    A, PA = f'DT Hari Prasad {T}', '9' + T + '001'
    B, PB = f'DT Harika {T}', '9' + T + '002'

    print('\n[1] Pay later bills')
    r = bill(A, PA, '12500'); check(r.status_code == 200 and r.json()['bill']['paid_by'] == 'Later' and r.json()['bill']['total'] == 12500, 'Pay later bill saved (₹12,500)', r.text[:120])
    a_bill = r.json()['bill']['id']
    check(bill(A, PA, '2500.50', qty=2).status_code == 200, 'second Pay later bill for the same customer (2 × ₹2,500.50)')
    check(bill(B, PB, '800').status_code == 200 and bill(B, PB, '300', paid='Cash').status_code == 200, 'another customer: one Pay later, one Cash bill')

    print('\n[2] Customer search (bill name box)')
    hits = o.get('customers/search', q=f'DT Har').json()['customers']
    names = [c['name'] for c in hits]
    check(A in names and B in names, 'typing "DT Har" finds both customers', names[:5])
    ha = next((c for c in hits if c['name'] == A), {})
    check(ha.get('phone') == PA and abs(ha.get('due', 0) - 17501) < 0.01, 'each suggestion has the mobile + what they owe (₹17,501)', ha)
    check(o.get('customers/search', q=PA[-6:]).json()['customers'][0]['name'] == A, 'search by part of the mobile number works')
    check(o.get('customers/search', q='D').json()['customers'] == [], 'one letter → no list (starts from 2 letters)')
    check(len(o.get('customers/search', q='%').json()['customers']) <= 20, 'a "%" search is not a wildcard dump (max 20)')

    print('\n[3] Pay later list')
    d = o.get('dues').json(); row = next((c for c in d['customers'] if c['name'] == A), None)
    check(row and abs(row['due'] - 17501) < 0.01 and row['bills'] == 2, f'{A} owes ₹17,501 on 2 bills', row)
    rb = next((c for c in d['customers'] if c['name'] == B), None)
    check(rb and abs(rb['due'] - 800) < 0.01, 'Cash bills are not dues (Harika owes only ₹800)', rb)
    dues = [c['due'] for c in d['customers']]
    check(dues == sorted(dues, reverse=True), 'biggest amount first')
    check(abs(d['total'] - sum(dues)) < 0.01, 'total = sum of all dues')
    check(o.get('badges').json().get('dues') == 0, 'owner opened Pay later → its red number goes away', o.get('badges').json())
    check(bill(f'DT New {T}', '9' + T + '003', '450').status_code == 200 and o.get('badges').json().get('dues') == 1, 'a NEW Pay later customer → red number 1')
    check(bill(f'DT New2 {T}', '9' + T + '004', '650').status_code == 200 and o.get('badges').json().get('dues') == 2, 'another new one → 2')
    o.get('dues'); check(o.get('badges').json().get('dues') == 0, 'owner looks again → 0')

    print('\n[4] Received money')
    aid = row['id']
    x = o.post('dues/pay', {'customer_id': aid, 'amount': '20000', 'method': 'Cash'})
    check(x.status_code == 409, 'more than the customer owes is refused', x.status_code)
    for bad, why in [('0', 'zero'), ('-5', 'negative'), ('abc', 'letters')]:
        check(o.post('dues/pay', {'customer_id': aid, 'amount': bad, 'method': 'Cash'}).status_code == 400, f'amount {why} refused')
    check(o.post('dues/pay', {'customer_id': aid, 'amount': '100', 'method': 'Card'}).status_code == 400, 'only Cash or UPI')
    x = o.post('dues/pay', {'customer_id': aid, 'amount': '5000', 'method': 'UPI'})
    check(x.status_code == 200 and abs(x.json()['due'] - 12501) < 0.01, 'part payment ₹5,000 → still owes ₹12,501', x.text[:100])
    c = o.get('dues/customer', id=aid).json()
    check(len(c['bills']) == 2 and len(c['payments']) == 1 and c['payments'][0]['method'] == 'UPI', 'customer page: 2 bills + 1 payment (UPI)')

    print('\n[5] A cancelled Pay later bill is not owed any more')
    x = o.post('bills/cancel', {'id': a_bill, 'reason': 'Returned the item', 'password': '482913'})
    check(x.status_code == 200, 'Pay later bill cancelled')
    c = o.get('dues/customer', id=aid).json()['customer']
    check(abs(c['due'] - 1) < 0.01, 'due drops by ₹12,500 → ₹1 left (₹5,001 bill − ₹5,000 paid)', c['due'])
    check(o.post('dues/pay', {'customer_id': aid, 'amount': '1', 'method': 'Cash'}).status_code == 200, 'last ₹1 received')
    d = o.get('dues').json()
    check(all(c['name'] != A for c in d['customers']), 'paid-up customer leaves the Pay later list')
    check(o.get('badges').json().get('dues') == 0, 'money received does not bring the number back')

    print('\n[6] Bills list + reports count Pay later apart')
    s = o.get('bills', f='today').json()['summary']
    check('later' in s and s['later'] >= 800, 'bills summary has a "Pay later" total', s)
    rep = o.get('reports', f='today').json()
    check('later' in rep.get('summary', rep) or 'later' in str(rep)[:2000], 'reports know Pay later sales')

    print('\n[7] Only the owner sees dues; other shops never')
    check(Dev().get('dues').status_code in (401, 403), 'no login → no dues list')
    other = Dev(); other.activate(shmlic.KEY)
    check(other.get('dues').status_code == 401, 'a phone with the key but not logged in → no dues list')

    check(Dev().get('badges').status_code in (401, 403) and other.get('badges').status_code == 401, 'red numbers only for the logged-in owner')

    print('\n[8] Red numbers: My Plan + GST + phones')
    vt, sub = db(f"SELECT CONCAT(valid_till,'|',sub_status) FROM shops WHERE id={shmlic.SHOP}").split('|')
    try:
        db(f"UPDATE shops SET valid_till=CURDATE() + INTERVAL 30 DAY, sub_status='off' WHERE id={shmlic.SHOP}")
        check(o.get('badges').json()['plan'] == 0, 'plan paid for a month → no number on My Plan')
        db(f"UPDATE shops SET valid_till=CURDATE() + INTERVAL 5 DAY WHERE id={shmlic.SHOP}")
        check(o.get('badges').json()['plan'] == 1, '5 days left, no AutoPay → 1 on My Plan')
        db(f"UPDATE shops SET sub_status='on' WHERE id={shmlic.SHOP}")
        check(o.get('badges').json()['plan'] == 0, '5 days left but AutoPay is on → no number')
        db(f"UPDATE shops SET valid_till=CURDATE() - INTERVAL 1 DAY, sub_status='off' WHERE id={shmlic.SHOP}")
        check(o.get('badges').json()['plan'] == 1, 'payment due (grace days) → 1 on My Plan')
    finally:
        db(f"UPDATE shops SET valid_till='{vt}', sub_status='{sub}' WHERE id={shmlic.SHOP}")
    b = o.get('badges').json()
    check(isinstance(b.get('gst'), int) and b['gst'] >= 0, f'GST number is a count of returns to file ({b["gst"]})')
    check(b['phones'] == int(db(f"SELECT COUNT(*) FROM shop_devices WHERE shop_id={shmlic.SHOP} AND revoked=0")), f'phones logged in = {b["phones"]}')

    print('\n[9] The numbers show on the screen')
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        br = p.chromium.launch()
        for w, h, tab in [(1280, 800, 'dues'), (400, 860, 'more')]:
            pg = br.new_page(viewport={'width': w, 'height': h}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.goto(shmlic.BASE); shmlic.ui_login(pg, '482913'); pg.wait_for_timeout(1500)
            if tab == 'dues': bill(f'DT Screen {T}', '9' + T + '005', '120'); pg.reload(); shmlic.ui_login(pg, '482913', wait=False) if pg.locator('#lpw, #pw').count() else None; pg.wait_for_timeout(1800)
            bd = o.get('badges').json(); want = bd['dues'] + (bd['plan'] if tab == 'more' else 0)
            got = pg.locator(f'#menu [data-v="{tab}"] .bdg')
            check((got.count() == 1 and got.inner_text() == str(want)) if want else got.count() == 0, f'{"computer" if w > 900 else "phone"}: {tab} button shows {want or "no number"}', got.count())
            if tab == 'more':
                pg.click('#menu [data-v="more"]'); pg.wait_for_timeout(500)
                check(pg.locator('#v-more [data-m="devices"] i').inner_text().startswith(str(bd['phones'])), 'More → Phone app & devices shows how many phones are logged in')
                check((pg.locator('#v-more [data-m="dues"] .bdg').count() == 1) == (bd['dues'] > 0), 'More → Pay later row has the number too')
            if tab == 'dues' and want:
                pg.click('#menu [data-v="dues"]'); pg.wait_for_timeout(1500)
                check(pg.locator('#menu [data-v="dues"] .bdg').count() == 0, 'open Pay later → the number goes away on the screen')
            check(not errs, 'no page errors', errs[:2]); pg.close()
        br.close()

    print(f'\n{sum(R)} passed, {len(R) - sum(R)} failed'); sys.exit(0 if all(R) else 1)

if __name__ == '__main__':
    main()
