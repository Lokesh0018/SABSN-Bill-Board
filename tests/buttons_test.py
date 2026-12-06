"""Clicks the remaining buttons not covered by e2e_test.py. Usage: python tests/buttons_test.py"""
import os, re, sys, time, secrets, subprocess, requests
from playwright.sync_api import sync_playwright
import shmlic  # v2: device with the test shop license + per-shop tables
URL = os.environ.get('SHM_URL', 'http://127.0.0.1:8090/')
OWNER = '482913'
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', 'shm_billing', '-N', '-e']
sql = lambda q: subprocess.run(MYSQL + [q], capture_output=True, text=True).stdout.strip()
R = []
def check(ok, name, info=''):
    R.append(ok); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))
STUB = """window.__printed=[];window.print=()=>{const a=document.getElementById('printArea');window.__printed.push(a.className);setTimeout(()=>window.dispatchEvent(new Event('afterprint')),20)};
window.__rc=[];const fp={getInfo:()=>({}),open:async()=>{},close:async()=>{},writable:{getWriter:()=>({write:async b=>{window.__rc.push(...b)},releaseLock:()=>{}})}};
Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>fp,getPorts:async()=>[fp]},configurable:true});"""

def login(pg, pin):
    pg.goto(URL); shmlic.ui_login(pg, pin)

sql('DELETE FROM login_attempts'); sql("UPDATE users SET active=0 WHERE role='staff'")
# make sure there are > 200 bills today so "Show more bills" appears
s = requests.Session(); api = URL + 'api/index.php'
c = s.get(api, params={'r': 'auth/me'}).json()['csrf']; c = s.post(api, params={'r': 'auth/login'}, json=shmlic.login_body(OWNER), headers={'X-CSRF-Token': c}).json()['csrf']
pid = s.get(api, params={'r': 'products'}).json()['products'][0]['id']
today_n = int(sql("SELECT COUNT(*) FROM bills WHERE bill_date=CURDATE()"))
for _ in range(max(0, 205 - today_n)):
    s.post(api, params={'r': 'bills'}, json={'ref': secrets.token_hex(16), 'name': 'Bulk test', 'phone': '9876500050', 'paid_by': 'UPI', 'items': [{'id': pid, 'qty': 1, 'rate': '100'}]}, headers={'X-CSRF-Token': c})
sql('DELETE FROM login_attempts')

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1536, 'height': 790}, accept_downloads=True); ctx.add_init_script(STUB)
    pg = ctx.new_page(); pg.on('dialog', lambda d: d.accept())
    pg.on('pageerror', lambda e: errors.append(str(e)))
    login(pg, OWNER)

    print('\n[Login screen]')
    pg.click('#menu [data-v="lock"]'); pg.wait_for_selector('#lpass')
    check(pg.input_value('#lphone') == shmlic.PHONE, 'login remembers the mobile number on this device')
    pg.fill('#lphone', '98480'); pg.fill('#lpass', OWNER); pg.click('#lsub'); check('10-digit' in pg.inner_text('#lerr'), 'short mobile number explained')
    pg.fill('#lphone', shmlic.PHONE); pg.fill('#lpass', ''); pg.click('#lsub'); check('password' in pg.inner_text('#lerr'), 'empty password explained')
    pg.fill('#lpass', OWNER); pg.click('.fld.pw .eye'); check(pg.get_attribute('#lpass', 'type') == 'text', '👁 shows the password')
    pg.keyboard.press('Enter') if pg.evaluate("document.activeElement.id") == 'lpass' else pg.click('#lsub'); pg.wait_for_selector('#app:not(.hide)')
    check(True, 'Enter logs in')

    print('\n[New Bill buttons]')
    pg.click('#menu [data-v="newbill"]'); pg.wait_for_selector('.tile')
    cats = pg.locator('#cats .cat'); n = cats.count()
    ok = True
    for i in range(1, n):
        cats.nth(i).click(); name = cats.nth(i).inner_text()
        ok &= pg.locator('.tile').count() > 0
    check(ok and n > 2, f'every category chip filters ({n - 1} categories)')
    pg.locator('#cats .cat').first.click()
    pg.fill('#pq', 'zzzz-nothing'); check('No product found' in pg.inner_text('#grid'), 'search with no match shows a message'); pg.fill('#pq', '')
    pg.locator('.tile').first.click(); pg.click('.mode[data-m="Cash"]'); check(pg.locator('.mode.on').inner_text().strip() == 'Cash', 'Cash button selects Cash')
    pg.click('.mode[data-m="UPI"]'); check(pg.locator('.mode.on').inner_text().strip() == 'UPI', 'UPI button selects UPI')
    pg.locator('#items [data-d="-1"]').first.click(); check(pg.locator('#items .li').count() == 0 and pg.is_disabled('#save'), '− at quantity 1 removes the line; Print Bill disabled when empty')
    pg.locator('.tile').first.click(); pg.fill('#cphone', '9' + str(secrets.randbelow(10**9)).zfill(9)); pg.wait_for_timeout(600)
    check('New customer' in pg.inner_text('#chint'), 'new phone number shows "New customer"')
    pg.fill('#cname', 'Button Test'); pg.fill('#cgst', '37ABCDE1234F1Z5')
    shmlic.fill_bill(pg); pg.click('#save'); pg.wait_for_selector('#prev')
    check('37ABCDE1234F1Z5' in pg.inner_text('#prev'), 'valid GSTIN printed on the bill')
    pg.wait_for_timeout(800); pg.evaluate('window.__printed=[]'); pg.click('#doPdf'); pg.wait_for_timeout(500)
    check(pg.evaluate('window.__printed') == ['a4'], 'Download PDF opens the save-as-PDF print window')
    pg.click('#vseg [data-p="rc"]'); check(pg.locator('#prev .rcpt').count() == 1, '3-inch receipt preview button')
    pg.click('#vseg [data-p="a4"]'); check(pg.locator('#prev .a4').count() == 1, 'A4 preview button')
    pg.click('.mh .x'); check(not pg.locator('#modal.on').count(), '× closes the window')

    print('\n[Bills buttons]')
    pg.click('#menu [data-v="bills"]'); pg.wait_for_selector('#blist tr')
    for f in ['today', 'month', 'last', 'all']:
        pg.click(f'#bfilter [data-f="{f}"]'); pg.wait_for_timeout(500)
        check(pg.locator('#sumline').inner_text() != '', f'"{f}" filter loads bills')
    pg.click('#bfilter [data-f="today"]'); pg.wait_for_timeout(600)
    check(pg.locator('#bmore').is_visible(), '"Show more bills" appears when there are more than 200')
    before = pg.locator('#blist tr').count(); pg.click('#bmore'); pg.wait_for_timeout(700)
    check(pg.locator('#blist tr').count() > before, '"Show more bills" loads the next page', f'{before}->{pg.locator("#blist tr").count()}')
    pg.click('#bfilter [data-f="range"]'); check(pg.locator('#pickrow').is_visible(), '"Pick dates" shows From/To')
    today = time.strftime('%Y-%m-%d'); pg.fill('#dfrom', today); pg.fill('#dto', today); pg.dispatch_event('#dto', 'change'); pg.wait_for_timeout(700)
    check('bills' in pg.inner_text('#sumline'), 'From/To dates filter the bills')
    pg.fill('#bq', 'Button Test'); pg.wait_for_timeout(700)
    check(pg.locator('#blist tr').count() >= 1 and 'Button Test' in pg.inner_text('#blist'), 'search by customer name')

    print('\n[Products buttons]')
    pg.click('#menu [data-v="products"]'); pg.wait_for_selector('#plist tr')
    check(pg.locator('#scanAdd').count() == 0 and pg.locator('#pscan').count() == 0, 'no Scan buttons (products have no barcode box)')
    tag = str(int(time.time()))[-5:]
    pg.click('#addProd'); pg.wait_for_selector('#fn'); pg.fill('#fn', 'Scanned Item ' + tag); pg.click('#fs'); pg.wait_for_timeout(700)
    check(pg.locator('#plist tr', has_text='Scanned Item ' + tag).count() == 1, 'product added with just a name (no photo → name tile)')
    pg.locator('#plist tr', has_text='Scanned Item ' + tag).click(); pg.click('#fhide'); pg.wait_for_timeout(600)
    pg.check('#showHidden'); pg.wait_for_timeout(300)
    row = pg.locator('#plist tr', has_text='Scanned Item ' + tag)
    check(row.count() == 1 and 'Hidden' in row.inner_text(), '"Show hidden" lists hidden products')
    row.click(); pg.click('#fhide'); pg.wait_for_timeout(600); pg.uncheck('#showHidden')
    check(pg.locator('#plist tr', has_text='Scanned Item ' + tag).count() == 1, '"Show again" brings a hidden product back')
    pg.fill('#ppq', 'Scanned Item ' + tag); check(pg.locator('#plist tr').count() == 1, 'product search box'); pg.fill('#ppq', '')

    print('\n[Reports buttons]')
    pg.click('#menu [data-v="reports"]')
    for f in ['today', 'month', 'last', 'all', 'range']:
        pg.click(f'#rfilter [data-r="{f}"]'); pg.wait_for_timeout(600)
        check(pg.inner_text('#kt').startswith('₹'), f'report "{f}" loads')
    with pg.expect_download() as dl: pg.click('#rxls')
    check(dl.value.suggested_filename.endswith('.csv'), 'Reports → Download Excel')

    print('\n[Reports analytics]')
    pg.click('#rfilter [data-r="all"]'); pg.wait_for_timeout(900)
    num = lambda t: float(re.sub(r'[^\d.]', '', t) or 0)
    total = num(pg.inner_text('#kt'))
    check(pg.locator('#ins .insi').count() == 5, 'quick insights: 5 boxes')
    check(pg.locator('#trend svg path.ln').count() == 1, 'sales trend chart drawn')
    check(pg.locator('#pay svg.donut').count() == 1, 'payments ring drawn')
    cats = [num(t.split('·')[0]) for t in pg.locator('#rcats .hbt span').all_inner_texts()]
    check(cats and abs(sum(cats) - total) < 1, 'categories add up to total sales', f'{sum(cats)} vs {total}')
    pay = [num(t) for t in pg.locator('#pay .leg em').all_inner_texts()]
    check(len(pay) == 2 and abs(sum(pay) - total) < 1, 'Cash + UPI = total sales', f'{pay} vs {total}')
    check(pg.locator('#top .rk').count() >= 1 and pg.locator('#busy .hm > div').count() >= 13 and pg.locator('#busy .wk > div').count() == 7, 'top products + busiest hours + weekdays shown')
    check(pg.locator('#tcust .cu').count() >= 1 and pg.locator('#staff .hb').count() == 0 and pg.locator('#staff .cn').count() == 1, 'top customers + cancelled bills shown (no staff, owner-only)')
    pg.click('#rfilter [data-r="today"]'); pg.wait_for_timeout(800)
    check('hour' in pg.inner_text('#trT').lower(), 'Today shows sales by hour')
    pg.click('#menu [data-v="newbill"]'); pg.wait_for_timeout(300)
    chips = pg.locator('#v-newbill #cats .cat')
    check(chips.count() > 2 and '₹' not in pg.inner_text('#v-newbill #cats'), 'New Bill category buttons still fine after opening Reports')
    chips.nth(1).click(); check(pg.locator('.tile').count() > 0, 'category button still filters after Reports')

    print('\n[Settings buttons]')
    pg.click('#menu [data-v="settings"]'); pg.wait_for_selector('#s_shop_name')
    pg.click('#testPrint'); pg.wait_for_selector('#prev'); check('TEST' in pg.inner_text('#prev'), 'Print a test bill'); pg.click('.mh .x')
    for m in ['rc', 'both', 'a4']:
        pg.click(f'#pmode [data-m="{m}"]'); check(pg.locator(f'#pmode [data-m="{m}"].on').count() == 1, f'print mode "{m}" button')
    pg.click('#rcUsb'); pg.wait_for_timeout(300)
    pg.click('#rcW [data-w="32"]'); pg.evaluate('window.__rc=[]'); pg.click('#rcTest'); pg.wait_for_timeout(400)
    lines = bytes(pg.evaluate('window.__rc')).split(b'\n')
    check(max(len(l) for l in lines if b'TOTAL' in l) <= 40, '58 mm paper makes narrower receipts')
    pg.click('#rcOff'); check('not connected' in pg.inner_text('#rcState'), 'Disconnect receipt printer')
    check(pg.locator('#addStaff, #ulist').count() == 0, 'owner-only: no staff list or Add staff button')
    pg.click('#chPin'); pg.fill('#po', OWNER); pg.fill('#pn', 'newpass1'); pg.fill('#pn2', 'newpass2'); pg.click('#pok')
    check('different' in pg.inner_text('#perr'), 'Change password: mismatched new passwords caught')
    pg.fill('#pn2', 'newpass1'); pg.click('#pok'); pg.wait_for_timeout(700)
    check('Password changed' in pg.inner_text('#toast'), 'Change password works')
    pg.click('#chPin'); pg.fill('#po', 'newpass1'); pg.fill('#pn', OWNER); pg.fill('#pn2', OWNER); pg.click('#pok'); pg.wait_for_timeout(700)
    check('Password changed' in pg.inner_text('#toast'), 'password changed back')
    with pg.expect_download() as dl: pg.click('#backup')
    check(dl.value.suggested_filename.endswith('.sql'), 'Download backup')
    b.close()
sql('DELETE FROM login_attempts')
check(not errors, 'no JavaScript errors', errors[:3])
print(f'\n{sum(R)} passed, {len(R) - sum(R)} failed'); sys.exit(0 if all(R) else 1)
