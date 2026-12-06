"""
SHM Billing — end-to-end test of the REAL app (local server), the way the owner and staff use it.
Usage: python tests/e2e_test.py
"""
import os, re, sys, time, tempfile, subprocess
from playwright.sync_api import sync_playwright
import openpyxl
import shmlic  # v2: device with the test shop license + per-shop tables

URL = os.environ.get('SHM_URL', 'http://127.0.0.1:8090/')
OWNER_PIN, STAFF_PIN = '482913', '551234'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, 'designs', 'img')
SHOTS = os.path.join(ROOT, 'tests', 'shots'); os.makedirs(SHOTS, exist_ok=True)
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', 'shm_billing', '-N', '-e']
TAG = str(int(time.time()))[-5:]
results = []

def sql(q): return subprocess.run(MYSQL + [q], capture_output=True, text=True).stdout.strip()
def check(ok, name, info=''):
    results.append((bool(ok), name, info)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))

PRINT_STUB = """
window.__printed = []; window.print = () => { const a = document.getElementById('printArea'); window.__printed.push(a.className + ':' + (a.textContent || '').slice(0, 400)); setTimeout(() => window.dispatchEvent(new Event('afterprint')), 20); };
// fake USB-serial receipt printer: records every byte sent
window.__rcBytes = [];
const fakePort = { getInfo: () => ({ usbVendorId: 1155, usbProductId: 22339 }), open: async () => {}, close: async () => {},
  writable: { getWriter: () => ({ write: async b => { window.__rcBytes.push(...b); }, releaseLock: () => {} }) } };
Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => fakePort, getPorts: async () => [fakePort] }, configurable: true });
"""

def login(pg, pin):
    pg.goto(URL); shmlic.ui_login(pg, pin)

def main():
    sql('DELETE FROM login_attempts'); sql("UPDATE users SET active=0 WHERE role='staff'")
    # the "old customer" checks need this customer to exist (works on a fresh database too)
    sql("INSERT INTO customers (name, phone) VALUES ('Avala Satya', '9392891793') ON DUPLICATE KEY UPDATE name='Avala Satya'")
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1536, 'height': 790}, accept_downloads=True)
        ctx.add_init_script(PRINT_STUB)
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append('page: ' + str(e)))
        pg.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
        pg.on('dialog', lambda d: d.accept())

        print('\n[Login]')
        pg.goto(URL); shmlic.ui_login(pg, '000000', wait=False)
        pg.wait_for_timeout(900)
        check('Wrong mobile number or password' in pg.inner_text('#lerr'), 'wrong password shows "Wrong mobile number or password"')
        sql('DELETE FROM login_attempts')
        login(pg, OWNER_PIN)
        check(pg.locator('#menu button').count() == 9, 'owner sees 9 menu items (New Bill, Bills, Products, Pay later, Reports, GST, My Plan, Settings, Lock)')

        print('\n[Products: add, photo, edit, hide, import Excel, bulk photos]')
        pg.click('#menu [data-v="products"]'); pg.wait_for_selector('#plist tr')
        pg.click('#addProd'); pg.fill('#fn', f'Kurlon Queen {TAG}'); pg.fill('#fc', 'Mattresses')
        pg.set_input_files('#fphoto', os.path.join(IMG, 'mattress-grey.jpg')); pg.click('#fs')
        pg.wait_for_selector('#modal:not(.on)', state='attached', timeout=15000); pg.wait_for_timeout(300)
        row = pg.locator('#plist tr', has_text=f'Kurlon Queen {TAG}')
        check(row.count() == 1 and 'uploads/products/' in (row.locator('.pthumb').get_attribute('style') or ''), 'new product saved with its photo')
        row.click(); pg.wait_for_selector('#fc'); pg.fill('#fc', 'Bedding'); pg.click('#fs'); pg.wait_for_timeout(700)
        check('Bedding' in pg.locator('#plist tr', has_text=f'Kurlon Queen {TAG}').inner_text(), 'tap row → change category → saved (no price box: price is typed on every bill)')
        pg.click('#impX')
        with pg.expect_download() as dl: pg.click('#tpl')
        check(dl.value.suggested_filename.endswith('.csv'), 'Excel template downloads')
        x = os.path.join(tempfile.gettempdir(), f'shm-import-{TAG}.xlsx')
        wb = openpyxl.Workbook(); ws = wb.active
        ws.append(['Name', 'Category', 'HSN', 'Barcode', 'Photo name'])   # v2.2 template: no Price column
        ws.append([f'Steel Almirah {TAG}', 'Wardrobes', '9403', f'ALM{TAG}', f'alm{TAG}.jpg'])
        ws.append([f'Plastic Chair {TAG}', 'Chairs', '9401', '', f'chair{TAG}.jpg'])
        ws.append(['', 'Chairs', '9401', '', ''])
        ws.append([f'Bad HSN {TAG}', 'Chairs', '12', '', ''])
        wb.save(x)
        pg.set_input_files('#xfile', x); pg.wait_for_selector('#impRes .note, #impRes .err', timeout=8000)
        res = pg.inner_text('#impRes')
        check('2 added' in res and 'Row 4' in res and 'Row 5' in res, 'real .xlsx import (no Price column): 2 added, rows with no name / bad HSN reported', res[:160])
        pg.click('.mf [data-close]')
        pg.click('#upPh')
        a = os.path.join(tempfile.gettempdir(), f'alm{TAG}.jpg'); c = os.path.join(tempfile.gettempdir(), f'chair{TAG}.jpg'); u = os.path.join(tempfile.gettempdir(), f'unknown{TAG}.jpg')
        for src, dst in [('wardrobe.jpg', a), ('chair-black.jpg', c), ('stool.jpg' if os.path.exists(os.path.join(IMG, 'stool.jpg')) else 'armchair.jpg', u)]:
            open(dst, 'wb').write(open(os.path.join(IMG, src), 'rb').read())
        pg.set_input_files('#phs', [a, c, u]); pg.wait_for_selector('#phRes .note, #phRes .err', timeout=10000)
        check('2 of 3 photos matched' in pg.inner_text('#phRes'), 'bulk photos matched by file name (2 of 3)', pg.inner_text('#phRes')[:100])
        pg.click('.mf [data-close]')
        pg.locator('#plist tr', has_text=f'Plastic Chair {TAG}').click(); pg.click('#fhide'); pg.wait_for_timeout(600)
        check(pg.locator('#plist tr', has_text=f'Plastic Chair {TAG}').count() == 0, 'hidden product leaves the list')
        pg.screenshot(path=f'{SHOTS}/e2e-products.png')

        print('\n[New Bill]')
        pg.click('#menu [data-v="newbill"]'); pg.wait_for_selector('.tile')
        check(pg.locator('.tile', has_text=f'Plastic Chair {TAG}').count() == 0, 'hidden product is not offered on New Bill')
        start_no = int(pg.evaluate("fetch('api/index.php?r=auth/me').then(r => r.json()).then(d => d.settings.next_bill_no)"))
        tile = pg.locator('.tile', has_text=f'Kurlon Queen {TAG}')
        tile.click(); check(tile.locator('.inb').count() == 1, 'tap product → selected (In bill)')
        tile.click(); check(pg.locator('#items .li').count() == 0, 'tap again → removed (quantity never changes by tapping)')
        tile.click(); pg.locator('.tile', has_text='Memory Foam Pillow').click()
        pg.locator('#items .li', has_text='Memory Foam Pillow').locator('[data-d="1"]').click()
        check(pg.is_disabled('#save') and 'price' in pg.inner_text('#need'), 'no price typed yet → Print is locked with "Type the price"')
        pg.locator('#items .li', has_text=f'Kurlon Queen {TAG}').locator('.lprice').fill('14900')
        pg.locator('#items .li', has_text='Memory Foam Pillow').locator('.lprice').fill('850')
        check(pg.inner_text('#ttotal') == '₹16,600', 'qty − / + in the bill; total right (14,900 + 2×850)', pg.inner_text('#ttotal'))
        pg.fill('#pq', 'ALM' + TAG); pg.press('#pq', 'Enter')
        check(pg.locator('#items .li', has_text=f'Steel Almirah {TAG}').count() == 1, 'barcode scan (type + Enter) adds the product')
        pg.locator('#items .li', has_text=f'Steel Almirah {TAG}').locator('[data-d="-1"]').click()
        pg.fill('#cphone', '9392891793'); pg.wait_for_timeout(700)
        check('Old customer' in pg.inner_text('#chint') and pg.input_value('#cname') != '', 'old customer phone fills the name')
        pg.fill('#cgst', 'BADGSTIN'); pg.click('.mode[data-m="Cash"]'); shmlic.fill_bill(pg); pg.click('#save'); pg.wait_for_timeout(700)
        check('GSTIN looks wrong' in pg.inner_text('#toast'), 'wrong GSTIN is caught with a clear message')
        pg.fill('#cgst', '')
        pg.evaluate('window.__printed = []'); shmlic.fill_bill(pg); pg.click('#save'); pg.wait_for_selector('#prev .a4')
        txt = pg.inner_text('#prev')
        check(f'{start_no}' in txt and 'BILL OF SUPPLY' in txt and 'Composition taxable person' in txt and 'Cash' in txt, 'bill saved with next number, Bill of Supply + composition line')
        check('Sixteen Thousand Six Hundred' in txt, 'amount in words printed')
        pg.wait_for_timeout(300)
        check(len(pg.evaluate('window.__printed')) >= 1 and pg.evaluate('window.__printed')[0].startswith('a4'), 'Print Bill prints the A4 bill automatically')
        pg.screenshot(path=f'{SHOTS}/e2e-bill.png')
        pg.click('.mf [data-close]')
        check(pg.input_value('#cslno') == '' and pg.locator('#items .li').count() == 0, 'screen resets for the next bill (Sl. No. box empty again)')

        print('\n[Bills history]')
        pg.click('#menu [data-v="bills"]'); pg.wait_for_selector('#blist tr')
        check(pg.locator('#blist tr', has_text=str(start_no)).count() >= 1, "today's bill is in the list")
        pg.fill('#bq', '9392891793'); pg.wait_for_timeout(800)
        check('Avala Satya' in pg.inner_text('#cview') and 'Total bought' in pg.inner_text('#cview'), 'phone search shows the customer history card')
        pg.fill('#bq', ''); pg.click('#bfilter [data-f="all"]'); pg.wait_for_timeout(700)
        with pg.expect_download() as dl: pg.click('#dlx')
        csv_text = open(dl.value.path(), encoding='utf-8-sig').read()
        check(dl.value.suggested_filename.endswith('.csv') and str(start_no) in csv_text and 'Kurlon Queen' in csv_text, 'Download Excel has all the bills')
        pg.locator('#blist tr', has_text=str(start_no)).first.click(); pg.wait_for_selector('#prev')
        pg.evaluate('window.__printed = []'); pg.click('#vseg [data-p="rc"]'); pg.click('#doPrint'); pg.wait_for_timeout(300)
        check(pg.evaluate('window.__printed')[0].startswith('rc'), 'reprint as 3-inch receipt')
        pg.click('#cancelB'); pg.fill('#crs', 'customer returned'); pg.fill('#cpin', '000000'); pg.click('#cOk'); pg.wait_for_timeout(700)
        check('Wrong password' in pg.inner_text('#cerr'), 'cancel with wrong password refused')
        pg.fill('#cpin', OWNER_PIN); pg.click('#cOk'); pg.wait_for_selector('.mh h3:has-text("CANCELLED")', timeout=5000)
        check(True, 'cancel with owner PIN works; bill shows CANCELLED')
        pg.click('.mf [data-close]'); pg.wait_for_timeout(500)
        check(pg.locator('#blist tr', has_text=str(start_no)).first.locator('.pill.can').count() == 1, 'cancelled bill stays in history, marked Cancelled')
        pg.screenshot(path=f'{SHOTS}/e2e-bills.png')

        print('\n[Reports]')
        pg.click('#menu [data-v="reports"]'); pg.click('#rfilter [data-r="all"]'); pg.wait_for_timeout(800)
        api_total = float(sql("SELECT COALESCE(SUM(total),0) FROM bills WHERE status='ok'"))
        shown = float(re.sub(r'[^\d.]', '', pg.inner_text('#kt')))
        check(abs(shown - api_total) < 0.01, 'report total equals the database total (cancelled bills left out)', f'{shown} vs {api_total}')
        pg.screenshot(path=f'{SHOTS}/e2e-reports.png')

        print('\n[Settings: shop details, numbering, staff, printers, backup]')
        pg.click('#menu [data-v="settings"]'); pg.wait_for_selector('#s_phone2')
        pg.fill('#s_phone2', '97014 97975'); pg.click('#saveSet'); pg.wait_for_timeout(700)
        check('Saved' in pg.inner_text('#toast'), 'shop details saved')
        pg.evaluate("document.querySelector('#s_next_bill_no').value = '1'"); pg.click('#saveSet'); pg.wait_for_timeout(700)
        check('must be more than' in pg.inner_text('#serr'), 'next bill number cannot reuse old numbers')
        pg.evaluate("v => document.querySelector('#s_next_bill_no').value = v", str(int(sql('SELECT next_bill_no FROM settings')))); pg.fill('#s_phone2', '97014 97974'); pg.click('#saveSet'); pg.wait_for_timeout(600)
        check(pg.locator('#addStaff').count() == 0 and 'Change mobile' in pg.inner_text('#v-settings'), 'one shared login: no Add staff button, "Login" card with Change password / mobile')
        with pg.expect_download() as dl: pg.click('#dlIcon')
        bat = open(dl.value.path(), encoding='utf-8').read()
        check('--kiosk-printing' in bat and URL.split('//')[1].rstrip('/') in bat, 'desktop icon (instant printing) downloads')
        pg.click('#rcUsb'); pg.wait_for_timeout(500)
        check('Connected' in pg.inner_text('#rcState'), 'receipt printer connects (USB) and is remembered')
        pg.evaluate('window.__rcBytes = []'); pg.click('#rcTest'); pg.wait_for_timeout(500)
        rb = bytes(pg.evaluate('window.__rcBytes'))
        check(b'SRI SAI HOME NEEDS' in rb and b'BILL OF SUPPLY' in rb and b'TOTAL' in rb and rb.endswith(bytes([0x1d, 0x56, 66, 0])), 'test receipt sends correct printer bytes (shop, total, paper cut)')
        with pg.expect_download() as dl: pg.click('#backup')
        bk = open(dl.value.path(), encoding='utf-8').read()
        check('INSERT INTO `s1_bills`' in bk and 'INSERT INTO `s1_products`' in bk and 's2_' not in bk, 'backup download contains this shop bills + products only')
        pg.screenshot(path=f'{SHOTS}/e2e-settings.png')

        print('\n[Receipt printing after a bill, using the connected printer]')
        pg.locator('#pmode [data-m="rc"]').click(); pg.click('#saveSet'); pg.wait_for_timeout(600)
        pg.click('#menu [data-v="newbill"]'); pg.locator('.tile', has_text='Memory Foam Pillow').click()
        pg.evaluate('window.__rcBytes = []; window.__printed = []'); shmlic.fill_bill(pg); pg.click('#save'); pg.wait_for_selector('#prev'); pg.wait_for_timeout(600)
        rb = bytes(pg.evaluate('window.__rcBytes'))
        check(b'Memory Foam Pillow' in rb and not pg.evaluate('window.__printed'), 'mode "Receipt only": bill goes straight to the receipt printer, no pop-up')
        pg.click('.mf [data-close]')
        pg.click('#menu [data-v="settings"]'); pg.locator('#pmode [data-m="a4"]').click(); pg.click('#saveSet'); pg.wait_for_timeout(500)

        print('\n[Owner only: no staff logins]')
        pg.click('#menu [data-v="newbill"]')
        r = pg.evaluate("fetch('api/index.php?r=auth/me').then(r => r.json()).then(d => fetch('api/index.php?r=users/add', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': d.csrf}, body: JSON.stringify({name: 'x', pin: '135790'})})).then(r => r.status)")
        check(r == 403, 'adding a staff login is refused by the server', r)
        import subprocess as sp
        ph = sp.run([r'C:\xampp\php\php.exe', '-r', f"echo password_hash('{STAFF_PIN}', PASSWORD_DEFAULT);"], capture_output=True, text=True).stdout
        sql(f"INSERT INTO users (name, role, pin_hash, active) VALUES ('Old staff {TAG}', 'staff', '{ph}', 1)")
        pg.click('#menu [data-v="lock"]'); shmlic.ui_login(pg, STAFF_PIN, wait=False)
        pg.wait_for_timeout(1200)
        check(pg.locator('#app.hide').count() == 1 and 'Wrong mobile number or password' in pg.inner_text('#lerr'), 'an old staff password cannot open the app', pg.inner_text('#lerr'))
        sql("UPDATE users SET active=0 WHERE role='staff'"); sql('DELETE FROM login_attempts')

        print('\n[Fits the window + phone]')
        small = b.new_page(viewport={'width': 1366, 'height': 680}); small.add_init_script(PRINT_STUB)
        login(small, OWNER_PIN); small.wait_for_selector('#save')
        bot = small.evaluate("document.querySelector('#save').getBoundingClientRect().bottom")
        check(bot <= 680 and small.evaluate('document.documentElement.scrollWidth') <= 1366, 'small laptop 1366×680: Print Bill visible, no sideways scroll', bot)
        small.close()
        ph = b.new_context(**p.devices['Pixel 7']); ph.add_init_script(PRINT_STUB); m = ph.new_page()
        m.on('pageerror', lambda e: errors.append('phone: ' + str(e)))
        m.goto(URL); shmlic.ui_login(m, OWNER_PIN)
        m.wait_for_selector('.tile')
        check(m.evaluate('document.documentElement.scrollWidth') <= m.viewport_size['width'], 'phone: no sideways scrolling')
        m.locator('.tile', has_text='Memory Foam Pillow').tap()
        m.evaluate("(() => { const i = document.querySelector('#items .lprice'); i.value = '850'; i.dispatchEvent(new Event('input', { bubbles: true })); })()")
        check('₹850' in m.inner_text('#mbar'), 'phone: bottom bar shows the total')
        m.screenshot(path=f'{SHOTS}/e2e-phone-products.png')
        m.tap('#mview'); m.wait_for_timeout(300)
        check(m.locator('#billp').is_visible(), 'phone: "View bill" opens the bill')
        m.screenshot(path=f'{SHOTS}/e2e-phone-bill.png')
        shmlic.fill_bill(m); m.tap('#save'); m.wait_for_selector('#prev')
        check('saved' in m.inner_text('.mh h3'), 'phone: bill saved')
        m.screenshot(path=f'{SHOTS}/e2e-phone-saved.png')
        ph.close()
        b.close()
    sql("UPDATE users SET active=0 WHERE role='staff'"); sql('DELETE FROM login_attempts')
    check(not errors, 'no JavaScript errors anywhere', errors[:3])
    fails = [r for r in results if not r[0]]
    print(f'\n{len(results) - len(fails)} passed, {len(fails)} failed')
    for f in fails: print('  FAILED:', f[1], f[2])
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
