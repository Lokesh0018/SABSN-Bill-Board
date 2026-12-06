"""
SHM Billing — GST on bills (switch, rate, on top / included, IGST, receipt/A4/printer, records). LOCAL server only.
Usage: python tests/gst_bill_test.py
"""
import os, sys, secrets, subprocess
import requests
from playwright.sync_api import sync_playwright
import shmlic  # v2: device with the test shop license + per-shop tables

URL = os.environ.get('SHM_URL', 'http://127.0.0.1:8090/'); API = URL + 'api/index.php'
OWNER = '482913'
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', 'shm_billing', '-N', '-e']
res = []
def check(ok, name, info=''):
    res.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))
def sql(q): return subprocess.run(MYSQL + [q], capture_output=True, text=True).stdout.strip()

sql('DELETE FROM login_attempts')
OLD_SCHEME = sql('SELECT gst_scheme FROM settings WHERE id = 1')
sql("UPDATE settings SET gst_scheme = 'regular' WHERE id = 1")   # GST on bills is only for Regular GST shops
s = requests.Session(); c = s.get(API, params={'r': 'auth/me'}).json()['csrf']
c = s.post(API, params={'r': 'auth/login'}, json=shmlic.login_body(OWNER), headers={'X-CSRF-Token': c}).json()['csrf']; H = {'X-CSRF-Token': c}
P = {p['name']: p['id'] for p in s.get(API, params={'r': 'products'}).json()['products']}
PRICE = {p['name']: p['price'] for p in s.get(API, params={'r': 'products'}).json()['products']}   # v2.2: typed on every bill
def setg(on, rate, mode): return s.post(API, params={'r': 'settings/gst'}, headers=H, json={'on': on, 'rate': rate, 'mode': mode})
def bill(items, gstin=''):
    r = s.post(API, params={'r': 'bills'}, headers=H, json={'ref': secrets.token_hex(16), 'name': 'GST test', 'phone': '9876500020', 'gstin': gstin, 'paid_by': 'Cash',
               'items': [{'id': P[n], 'qty': q, 'rate': PRICE[n]} for n, q in items]})
    return r.json()['bill']

print('\n[Composition shop can never charge GST]')
sql("UPDATE settings SET gst_scheme = 'composition' WHERE id = 1")
r = setg(True, '18', 'add'); check(r.status_code == 409 and 'Regular GST' in r.json().get('error', ''), 'composition shop: turning GST on bills ON is refused (409)', r.text[:120])
sql("UPDATE settings SET gst_scheme = 'regular' WHERE id = 1")

print('\n[Maths: 18% added on top]')
check(setg(True, '18', 'add').status_code == 200, 'owner turns GST ON at 18% (on top)')
b = bill([('Lifestyle Mattress', 1)]); g = b['gst']
check(b['total'] == 22960 and g['taxable'] == 19458 and g['cgst'] == 1751.22 and g['sgst'] == 1751.22 and g['round_off'] == -0.44, '1 mattress ₹19,458 → CGST 1,751.22 + SGST 1,751.22, total ₹22,960 (round off −0.44)', b['total'])
b = bill([('Memory Foam Pillow', 10)])
check(b['total'] == 10030 and b['gst']['cgst'] + b['gst']['sgst'] == 1530, '10 pillows ₹8,500 → GST ₹1,530, total ₹10,030', b['total'])
b = bill([('Lifestyle Mattress', 1), ('Memory Foam Pillow', 9)])
check(b['total'] == 31987 and abs(b['gst']['tax'] - 4879.44) < 0.01 and len(b['items']) == 2 and abs(b['items'][0]['tax'] - 3502.44) < 0.01, 'mixed bill: GST per line, added up = ₹4,879.44, total ₹31,987', b['total'])
b = bill([('Lifestyle Mattress', 1)], '29ABCDE1234F1Z5')
check(b['gst']['igst'] == 3502.44 and b['gst']['cgst'] == 0, 'customer GSTIN from another state (29) → IGST 18% instead of CGST + SGST')
b = bill([('Lifestyle Mattress', 1)], '37ABCDE1234F1Z5')
check(b['gst']['igst'] == 0 and b['gst']['cgst'] == 1751.22, 'customer GSTIN from the same state (37) → CGST + SGST')

print('\n[Price already includes GST]')
setg(True, '18', 'incl'); b = bill([('Lifestyle Mattress', 1)]); g = b['gst']
check(b['total'] == 19458 and g['taxable'] == 16489.83 and abs(g['tax'] - 2968.17) < 0.01, 'included: customer pays ₹19,458 → owner ₹16,489.83 + GST ₹2,968.17', g)

print('\n[0% and OFF: no change]')
setg(True, '0', 'add'); b = bill([('Lifestyle Mattress', 1)])
check(b['total'] == 19458 and b['gst']['mode'] == 'none', '0% → no GST, Bill of Supply, ₹19,458')
setg(False, '18', 'add'); b = bill([('Lifestyle Mattress', 1)])
check(b['total'] == 19458 and b['gst']['mode'] == 'none', 'switch OFF → no GST, ₹19,458')
for r in ['5', '12', '28']:
    setg(True, r, 'add'); b = bill([('Memory Foam Pillow', 1)])
    check(abs(b['gst']['tax'] - 850 * int(r) / 100) < 0.01, f'{r}% works ({b["gst"]["tax"]})')

print('\n[Old bills never change]')
setg(True, '18', 'add'); old = bill([('Memory Foam Pillow', 1)])
setg(False, '18', 'add')
again = s.get(API, params={'r': 'bills/get', 'id': old['id']}).json()['bill']
check(again['total'] == old['total'] and again['gst']['rate'] == 18, 'a bill made at 18% still shows 18% after GST is switched OFF')

print('\n[Safety]')
check(setg(True, '17', 'add').status_code == 400, 'a rate not in the list (17%) is refused')
check(setg(True, '18', 'x').status_code == 400, 'an unknown mode is refused')
anon = requests.Session(); ac = anon.get(API, params={'r': 'auth/me'}).json()['csrf']
check(anon.post(API, params={'r': 'settings/gst'}, json={'on': True, 'rate': '18', 'mode': 'add'}, headers={'X-CSRF-Token': ac}).status_code == 401, 'not logged in → cannot change GST (401)')
check(s.post(API, params={'r': 'settings/gst'}, json={'on': True, 'rate': '18', 'mode': 'add'}).status_code == 403, 'no security token → cannot change GST (403)')
check('bill_gst' in sql("SELECT GROUP_CONCAT(DISTINCT action) FROM audit_log"), 'every GST change is written to the audit log')

print('\n[Records: where the money went]')
sp = s.get(API, params={'r': 'gst/split'}).json()
t = sp['total']
check(t['paid'] == t['owner'] + t['gst'], 'customers paid = owner\'s money + GST to government', t)
check(t['gst'] == t['cgst'] + t['sgst'] + t['igst'] and t['gst_bills'] >= 10, 'GST total = CGST + SGST + IGST and GST bills are counted')
ov = s.get(API, params={'r': 'gst/overview'}).json()
check('split' in ov and ov['split']['total']['paid'] == t['paid'], 'GST overview shows the same money split')
r = s.get(API, params={'r': 'gst/export'})
import zipfile, io
names = zipfile.ZipFile(io.BytesIO(r.content)).read('xl/workbook.xml').decode() if r.status_code == 200 else ''
check('Money split' in names, 'CA Excel pack has a "Money split" sheet')
csv = s.get(API, params={'r': 'bills/export', 'f': 'all'}).text
check('Owner amount (before GST)' in csv and 'CGST' in csv and 'IGST' in csv, 'bills Excel has owner amount, CGST, SGST, IGST columns')

print('\n[Screens: bill, receipt, A4, printer]')
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context(**p.devices['Pixel 7']).new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); shmlic.ui_login(pg, OWNER)
    pg.click('#menu [data-v="more"]'); pg.click('.mi[data-m="gstbill"]'); pg.wait_for_selector('#gsOn', state='attached')
    check('BILL OF SUPPLY' in pg.inner_text('#gsEx'), 'GST sheet (OFF) explains: Bill of Supply, price unchanged')
    pg.click('.gswitch'); pg.click('#gsRate button[data-r="18"]'); pg.click('#gsMode button[data-m="add"]')
    check('₹1,180' in pg.inner_text('#gsEx') and '₹180' in pg.inner_text('#gsEx'), 'example updates live: ₹1,000 → customer ₹1,180, GST ₹180')
    pg.once('dialog', lambda dg: dg.accept()); pg.click('#gsSave'); pg.wait_for_timeout(800)
    check('ON' in pg.inner_text('#toast'), 'saved: "GST 18% ON from the next bill"')
    pg.click('#menu [data-v="newbill"]'); pg.locator('.tile', has_text='Lifestyle Mattress').click(); pg.click('text=View bill'); pg.wait_for_timeout(400); shmlic.fill_bill(pg)
    check(pg.inner_text('#ttotal') == '₹22,960' and 'TAX INVOICE' in pg.inner_text('#billkind') and '3,502.44' in pg.inner_text('#tgst'), 'bill screen: live total ₹22,960, TAX INVOICE, GST line', pg.inner_text('#ttotal'))
    pg.fill('#cgst', '29ABCDE1234F1Z5'); pg.wait_for_timeout(200)
    check('IGST' in pg.inner_text('#tgst'), 'typing an other-state GSTIN switches the live line to IGST')
    pg.fill('#cgst', '')
    shmlic.fill_bill(pg); pg.click('#save'); pg.wait_for_selector('#prev .a4')
    a4 = pg.inner_text('#prev')
    check('TAX INVOICE' in a4 and 'CGST 9%' in a4 and 'SGST 9%' in a4 and '22,960.00' in a4, 'A4 bill: TAX INVOICE with CGST 9% + SGST 9% and total')
    pg.click('#vseg button[data-p="rc"]'); rc = pg.inner_text('#prev')
    check('TAX INVOICE' in rc and 'CGST 9%' in rc and '22,960.00' in rc, 'receipt: TAX INVOICE with CGST/SGST and total')
    bts = pg.evaluate("(() => { const b = { bill_no: 1, date: '2026-10-09', time: '10:00', customer: { name: 'X', phone: '', gstin: '' }, items: [{ name: 'Mattress', qty: 1, rate: 19458, amount: 19458, hsn: '9404' }], items_count: 1, total: 22960, paid_by: 'Cash', status: 'ok', gst: { mode: 'add', rate: 18, taxable: 19458, cgst: 1751.22, sgst: 1751.22, igst: 0, tax: 3502.44, round_off: -0.44 } }; return String.fromCharCode(...SHMPrinter.receiptBytes(b, { shop_name: 'S', address: '', gstin: '37GOVPK7007G1ZF', gst_scheme: 'composition' }, n => '', 48)); })()")
    check('TAX INVOICE' in bts and 'CGST 9%' in bts and '1,751.22' in bts and 'Composition' not in bts, 'Bluetooth/USB printer bytes: TAX INVOICE, CGST 9%, no "Composition" line')
    pg.click('#modal button:has-text("New bill")')
    pg.click('#menu [data-v="gst"]'); pg.wait_for_selector('.gyear')
    t = pg.inner_text('.gyear')
    check('GST you collected on bills' in t and 'GST you paid on purchases' in t and 'About this much to pay' in t, 'Regular GST Home: GST collected · GST on purchases · about this much to pay (simple words)', t[:200])
    check(not errs, 'no JavaScript errors', errs[:3])
    br.close()

setg(False, '18', 'add'); sql('DELETE FROM login_attempts'); sql(f"UPDATE settings SET gst_scheme = '{OLD_SCHEME or 'composition'}' WHERE id = 1")
print(f'\n{sum(res)} passed, {len(res) - sum(res)} failed'); sys.exit(0 if all(res) else 1)
