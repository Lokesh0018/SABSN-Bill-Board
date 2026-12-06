"""
SHM Billing — Custom Bill (LOCAL TEST SERVER ONLY): typed products, date, advance → bill + balance in Pay later.
Usage: python tests/custom_bill_test.py      (screenshots → shots/custom-bill/)
"""
import os, sys, time, secrets, datetime
import shmlic
from license_test import Dev, db
from playwright.sync_api import sync_playwright

R = []
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'shots', 'custom-bill'); os.makedirs(OUT, exist_ok=True)
def check(ok, name, info=''):
    R.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))

def main():
    T = time.strftime('%H%M%S'); S = shmlic.SHOP
    o = Dev(shmlic.KEY); o.login(shmlic.PHONE, '482913')
    today = datetime.date.today().isoformat()
    def cb(**kw):
        body = {'ref': secrets.token_hex(16), 'name': f'CB Ramesh {T}', 'phone': '7' + T + '011', 'date': today, 'advance': '2000', 'advance_by': 'Cash',
                'items': [{'name': 'Teak Sofa (custom size)', 'qty': 1, 'rate': '15000'}, {'name': 'Cushion covers', 'qty': 4, 'rate': '250'}]}
        body.update(kw); return o.post('bills/custom', body)

    print('\n[1] Rules')
    for kw, why in [({'advance': '-5'}, 'a minus advance'), ({'advance': '99999'}, 'advance more than the total'), ({'sl_no': ''}, 'no Sl. No.'), ({'sl_no': 'A<b>'}, 'odd letters in Sl. No.'), ({'sl_no': '1' * 21}, 'Sl. No. too long'),
                    ({'advance_by': 'Card'}, 'advance by Card'), ({'date': '2099-01-01'}, 'a future date'), ({'date': '2020-01-01'}, 'more than 1 year back'),
                    ({'items': [{'name': '', 'qty': 1, 'rate': '100'}]}, 'a price without a product name'), ({'items': [{'name': 'Chair', 'qty': 1, 'rate': ''}]}, 'a product without a price'),
                    ({'items': []}, 'no products'), ({'name': ''}, 'no customer name'), ({'phone': '123'}, 'a short phone number')]:
        x = cb(**kw); check(x.status_code in (400, 409) and x.json().get('error'), f'refused: {why} ("{(x.json().get("error") or "")[:60]}")', x.text[:120])

    print('\n[1b] Advance is optional, Sl. No. is required')
    x = cb(advance='', advance_by='', sl_no='SB-1045'); y = x.json().get('bill', {})
    check(x.status_code == 200 and y.get('advance') == 0 and y.get('balance') == 16000 and y.get('advance_by') == '' and y.get('sl_no') == 'SB-1045',
          'no advance → saved, whole ₹16,000 goes to Pay later · Sl. No. SB-1045 saved', x.text[:160])
    check(o.get('bills', f='all', q='SB-1045').json()['bills'][0]['id'] == y.get('id'), 'Bills search finds it by Sl. No.')
    check('SB-1045' in o.get('bills/export', f='all').text, 'Bills Excel has the Sl. No.')
    o.post('bills/cancel', {'id': y.get('id'), 'reason': 'test bill', 'password': '482913'})
    x = cb(advance='0'); check(x.status_code == 200 and x.json()['bill']['advance'] == 0, 'advance 0 → saved (same as empty)', x.text[:120])
    o.post('bills/cancel', {'id': x.json().get('bill', {}).get('id'), 'reason': 'test bill', 'password': '482913'})
    pid = o.get('products').json()['products'][0]['id']
    x = o.post('bills', {'ref': secrets.token_hex(16), 'name': f'SL Test {T}', 'sl_no': '245', 'phone': '7' + T + '099', 'paid_by': 'Cash', 'items': [{'id': pid, 'qty': 1, 'rate': '500'}]})
    check(x.status_code == 200 and x.json()['bill']['sl_no'] == '245', 'New Bill saves the Sl. No. (245)', x.text[:120])
    o.post('bills/cancel', {'id': x.json().get('bill', {}).get('id'), 'reason': 'test bill', 'password': '482913'})
    x = o.post('bills', {'ref': secrets.token_hex(16), 'name': f'SL Test {T}', 'sl_no': '', 'phone': '7' + T + '099', 'paid_by': 'Cash', 'items': [{'id': pid, 'qty': 1, 'rate': '500'}]})
    check(x.status_code == 400 and 'Sl. No' in x.json().get('error', ''), 'New Bill without Sl. No. → refused ("Type the Sl. No.")', x.text[:120])

    print('\n[2] A Custom Bill')
    before_no = int(db(f"SELECT next_bill_no FROM s{S}_settings WHERE id=1"))
    dues_before = o.get('dues').json(); o.get('dues')
    sum0 = o.get('bills', f='today').json()['summary']
    ref = secrets.token_hex(16)
    x = cb(ref=ref); b = x.json().get('bill', {})
    check(x.status_code == 200 and b.get('kind') == 'custom', 'saved as a Custom bill', x.text[:150])
    check(b.get('bill_no') == before_no and b.get('sl_no'), f'saved with its Sl. No. ({b.get("sl_no")})')
    check(b.get('total') == 16000 and b.get('advance') == 2000 and b.get('balance') == 14000 and b.get('advance_by') == 'Cash', 'total ₹16,000 · advance ₹2,000 Cash · balance ₹14,000', b)
    check([(i['name'], i['qty'], i['rate']) for i in b.get('items', [])] == [('Teak Sofa (custom size)', 1, 15000), ('Cushion covers', 4, 250)], 'typed products saved with quantities')
    check(db(f"SELECT COUNT(*) FROM s{S}_bill_items WHERE bill_id={b['id']} AND product_id IS NULL") == '2', 'products are typed by hand (not from the Products list)')
    check(cb(ref=ref).json()['bill']['id'] == b['id'], 'the same tap sent twice → still one bill')
    cid = int(db(f"SELECT customer_id FROM s{S}_bills WHERE id={b['id']}"))
    due = next((c for c in o.get('dues').json()['customers'] if c['id'] == cid), None)
    check(due and abs(due['due'] - 14000) < .01, 'balance ₹14,000 is in Pay later', due)
    sum1 = o.get('bills', f='today').json()['summary']
    check(abs((sum1['cash'] - sum0['cash']) - 2000) < .01 and abs((sum1['later'] - sum0['later']) - 14000) < .01 and abs((sum1['total'] - sum0['total']) - 16000) < .01,
          'Bills totals: +₹16,000 sale = ₹2,000 Cash + ₹14,000 Pay later', (sum0, sum1))
    rep = o.get('reports', f='today').json()
    check('later' in str(rep)[:3000], 'reports know the custom bill')
    rows = o.get('bills', f='today').json()['bills']
    check(any(r['id'] == b['id'] and r['kind'] == 'custom' for r in rows), 'listed in Bills (marked Custom)')

    print('\n[3] An older date + UPI advance')
    old = (datetime.date.today() - datetime.timedelta(days=3)).isoformat()
    y = cb(date=old, advance='500', advance_by='UPI', phone='7' + T + '012', name=f'CB Old {T}', items=[{'name': 'Repair work', 'qty': 1, 'rate': '1200'}]).json().get('bill', {})
    check(y.get('date') == old and y.get('advance_by') == 'UPI' and y.get('balance') == 700, f'date {old} kept · UPI advance · balance ₹700', y)

    print('\n[4] Rest of the money + cancel')
    x = o.post('dues/pay', {'customer_id': cid, 'amount': '14000', 'method': 'UPI'})
    check(x.status_code == 200 and abs(x.json()['due']) < .01, 'customer pays the balance → owes ₹0', x.text[:100])
    cid2 = int(db(f"SELECT customer_id FROM s{S}_bills WHERE id={y['id']}"))
    x = o.post('bills/cancel', {'id': y['id'], 'password': '482913', 'reason': 'test cancel'})
    d2 = o.get('dues').json()['customers']
    check(x.status_code == 200 and not any(c['id'] == cid2 for c in d2), 'cancelled custom bill → its balance leaves Pay later')
    check(Dev().post('bills/custom', {'ref': secrets.token_hex(16)}).status_code in (401, 403), 'not logged in → refused')

    print('\n[5] On the screen (phone) — screenshots in shots/custom-bill/')
    with sync_playwright() as p:
        br = p.chromium.launch()
        ctx = br.new_context(viewport={'width': 400, 'height': 860}, is_mobile=True, has_touch=True, device_scale_factor=2)
        pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.add_init_script('window.print = () => {};')
        pg.goto(shmlic.BASE); shmlic.ui_login(pg, '482913'); pg.wait_for_timeout(1200)
        pg.screenshot(path=os.path.join(OUT, '1-new-bill-button.png'))
        check(pg.locator('#custBill').is_visible(), '"📝 Custom Bill" button on New Bill')
        pg.tap('#mview'); pg.wait_for_timeout(500)
        check(pg.locator('#custBill2').is_visible(), '"📝 Custom Bill" also inside View bill'); pg.screenshot(path=os.path.join(OUT, '1b-inside-view-bill.png'))
        pg.tap('#custBill2'); pg.wait_for_selector('#xname'); check(True, 'it opens the same form'); pg.tap('.mf [data-close]'); pg.wait_for_timeout(400)
        pg.tap('#bback'); pg.wait_for_timeout(400)
        pg.tap('#custBill'); pg.wait_for_selector('#xname'); pg.wait_for_timeout(300)
        check(pg.locator('#xdate').input_value() == today, 'date is filled with today')
        check(pg.locator('[data-qi="0"].hide').count() == 1, 'no quantity shown before a product name')
        pg.screenshot(path=os.path.join(OUT, '2-form-empty.png'))
        pg.fill('#xname', 'Suresh Kumar'); pg.evaluate("document.querySelector('#xsug').classList.add('hide')"); pg.fill('#xphone', '98' + T + '45')
        pg.locator('.xn').nth(0).fill('Wooden Cot 6x5 (custom)')
        check(pg.locator('[data-qi="0"]:not(.hide) em').inner_text() == '1', 'product name typed → quantity 1 shows with − +')
        pg.locator('.xr').nth(0).fill('18500')
        pg.tap('#xadd'); pg.locator('.xn').nth(1).fill('Mattress 6x5'); pg.locator('.xr').nth(1).fill('6500')
        pg.locator('[data-qi="1"] [data-d="1"]').tap(); pg.wait_for_timeout(150)
        check(pg.locator('[data-qi="1"] em').inner_text() == '2', '+ makes quantity 2')
        pg.tap('#xadd'); pg.locator('.xn').nth(2).fill('Pillow')
        pg.locator('.lx[data-rm="2"]').tap(); pg.wait_for_timeout(150)
        check(pg.locator('.cbrow').count() == 2, '✕ removes a product row')
        pg.fill('#xadv', '10000'); pg.wait_for_timeout(200)
        check(pg.inner_text('#xtot') == '₹31,500' and pg.inner_text('#xbal') == '₹21,500', f'total ₹31,500 · balance ₹21,500 ({pg.inner_text("#xtot")} / {pg.inner_text("#xbal")})')
        pg.locator('.mb.cbf').evaluate('e => e.scrollTop = 0'); pg.screenshot(path=os.path.join(OUT, '3-form-filled.png'))
        pg.locator('.mb.cbf').evaluate('e => e.scrollTop = e.scrollHeight'); pg.screenshot(path=os.path.join(OUT, '4-form-advance.png'))
        check('optional' in pg.inner_text('label:has(#xadv)').lower() and '*' in pg.inner_text('label:has(#xslno)'), 'Advance says (optional), Sl. No. is required (*)')
        pg.tap('#xgo'); pg.wait_for_timeout(300)
        check('sl. no' in pg.inner_text('#xerr').lower(), 'Generate without Sl. No. → "Type the Sl. No."')
        pg.fill('#xslno', '1077'); pg.tap('#xgo'); pg.wait_for_selector('.mh h3:has-text("saved")', timeout=15000); pg.wait_for_timeout(800)
        pv = pg.inner_text('#prev')
        check('Wooden Cot 6x5 (custom)' in pv and 'Suresh Kumar' in pv and 'BALANCE DUE' in pv.upper() and '21,500' in pv and '10,000' in pv, 'bill shows products, customer, advance ₹10,000 and BALANCE DUE ₹21,500')
        red = pg.locator('#prev .no2').first
        check(red.count() == 1 and red.inner_text() == '1077' and 'rgb(180, 35, 24)' in red.evaluate('e => getComputedStyle(e).color') and 'Bill No' not in pv and 'Sl. No. 1077' in pg.inner_text('.mh h3'), 'A4 bill: only Sl. No. 1077, in RED (no other bill number) · title "Sl. No. 1077 saved"')
        pg.screenshot(path=os.path.join(OUT, '5-bill-a4.png'))
        pg.tap('#vseg [data-p="rc"]'); pg.wait_for_timeout(400); pg.screenshot(path=os.path.join(OUT, '6-bill-receipt.png'))
        check('1077' in pg.inner_text('#prev .slno') and 'rgb(180, 35, 24)' in pg.locator('#prev .slno').evaluate('e => getComputedStyle(e).color'), 'receipt: Sl. No. 1077 in red')
        pg.tap('.mf [data-close]'); pg.wait_for_timeout(500)
        pg.tap('#menu [data-v="bills"]'); pg.wait_for_timeout(1500); pg.screenshot(path=os.path.join(OUT, '7-bills-list.png'))
        check(pg.locator('#blist .pill.custom').count() >= 1, 'Bills list marks it "Custom"')
        pg.tap('#menu [data-v="more"]'); pg.tap('#v-more [data-m="dues"]'); pg.wait_for_timeout(1500); pg.screenshot(path=os.path.join(OUT, '8-pay-later.png'))
        check('Suresh Kumar' in pg.inner_text('#v-dues') and '21,500' in pg.inner_text('#v-dues'), 'Pay later shows Suresh Kumar owes ₹21,500')
        check(not errs, 'no page errors', errs[:2]); br.close()
    print(f'\n{sum(R)} passed, {len(R) - sum(R)} failed'); sys.exit(0 if all(R) else 1)

if __name__ == '__main__':
    main()
