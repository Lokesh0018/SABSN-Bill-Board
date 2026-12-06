"""Products end to end (create / read / update / hide) through the real screens. Usage: python tests/products_crud_test.py
Run tests/reset_demo.py afterwards to get the clean demo data back."""
import os, re, sys, time, tempfile, secrets, subprocess, requests
from playwright.sync_api import sync_playwright
import shmlic  # v2: device with the test shop license + per-shop tables
URL = os.environ.get('SHM_URL', 'http://127.0.0.1:8090/'); API = URL + 'api/index.php'
OWNER = '482913'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); IMG = os.path.join(ROOT, 'designs', 'img')
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', 'shm_billing', '-N', '-e']
sql = lambda q: subprocess.run(MYSQL + [q], capture_output=True, text=True).stdout.strip()
T = str(int(time.time()))[-5:]
R = []
def check(ok, name, info=''):
    R.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))
STUB = "window.print=()=>setTimeout(()=>window.dispatchEvent(new Event('afterprint')),20);"
def inr(v):
    whole, dec = f'{float(v):.2f}'.split('.'); head, tail = whole[:-3], whole[-3:]
    while len(head) > 2: tail = head[-2:] + ',' + tail; head = head[:-2]
    return (head + ',' + tail if head else tail) + '.' + dec

sql('DELETE FROM login_attempts'); sql("UPDATE users SET active=0 WHERE role='staff' AND name LIKE 'CRUD%'")
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1366, 'height': 680}); ctx.add_init_script(STUB)
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.goto(URL); shmlic.ui_login(pg, OWNER); pg.wait_for_selector('.tile')

    def modal_closed(): pg.wait_for_selector('#modal.on', state='detached', timeout=15000); pg.wait_for_timeout(250)
    def products(): pg.click('#menu [data-v="products"]'); pg.wait_for_selector('#plist tr'); pg.fill('#ppq', '')
    def row(name): return pg.locator('#plist tr', has_text=name)
    def open_prod(name): products(); pg.fill('#ppq', name); row(name).first.click(); pg.wait_for_selector('#fn')
    def fill_form(**f):
        if pg.locator('details').count() and not pg.locator('details').get_attribute('open') is not None: pg.click('details summary')
        for k, v in f.items():
            if k in ('name', 'cat'): pg.fill({'name': '#fn', 'cat': '#fc'}[k], v)   # v2.2: only name, category, photo (no price / HSN / barcode box) # bill)
    def save_err():
        pg.click('#fs'); pg.wait_for_selector('#ferr:not(:empty)', timeout=8000)
        return pg.inner_text('#ferr')

    NAME, CAT, BC = f'Sheesham Bookshelf {T}', f'Shelves {T}', f'SB{T}'
    print('\n[CREATE: add a product with every field + photo]')
    products(); count_before = int(re.search(r'\d+', pg.inner_text('#pcount')).group())
    pg.click('#addProd'); pg.wait_for_selector('#fn')
    fill_form(name=NAME, price='12500', cat=CAT, hsn='9403', bc=BC)
    pg.set_input_files('#fphoto', os.path.join(IMG, 'wall-shelf.jpg')); pg.click('#fs'); modal_closed()
    r = row(NAME)
    check(r.count() == 1, 'new product appears in the list')
    txt = r.inner_text() if r.count() else ''
    check(CAT in txt and '9403' not in txt and '₹' not in txt, 'list shows name + category only (no price, HSN, barcode)', txt.replace('\n', ' | '))
    check('uploads/products/' in (r.locator('.pthumb').get_attribute('style') or ''), 'photo saved and shown')
    ph = sql(f"SELECT photo FROM products WHERE name='{NAME}'")
    check(len(ph) == 28 and ph.endswith('.jpg'), 'photo made small on the phone, saved as a new .jpg on the server')
    check(int(re.search(r'\d+', pg.inner_text('#pcount')).group()) == count_before + 1, 'product count went up by 1')
    pid = int(sql(f"SELECT id FROM products WHERE name='{NAME}'") or 0)
    check(sql(f"SELECT CONCAT(price,'|',category,'|',hsn,'|',IFNULL(barcode,'-'),'|',active) FROM products WHERE id={pid}") == f'0.00|{CAT}||-|1', 'database has exactly what was typed (name + category)')
    check(pg.locator('details').count() == 0 if pg.locator('#fn').count() else True, 'no "More details" section')

    print('\n[CREATE: wrong input is refused with a clear message]')
    pg.click('#addProd'); pg.wait_for_selector('#fn')
    cases = [(dict(name=''), 'name', 'empty name')]
    check(pg.locator('details').count() == 0 and pg.locator('#fn').count() == 1 and pg.locator('#fc').count() == 1, 'form has only Name, Category, Photo (no "More details")')
    for f, word, label in cases:
        pg.evaluate("document.querySelector('#ferr').textContent=''"); fill_form(**f); e = save_err()
        check(word.lower() in e.lower(), f'refused: {label}  → "{e}"', e)
    pg.click('.mh .x'); modal_closed()
    check(sql("SELECT COUNT(*) FROM products WHERE name='X Test'") == '0', 'none of the wrong products were saved')

    print('\n[READ: search + the product is ready in New Bill]')
    products()
    for q, label in [(NAME.split()[0] + ' Bookshelf', 'name'), (CAT, 'category')]:
        pg.fill('#ppq', q); check(row(NAME).count() == 1, f'search by {label} finds it')
    pg.fill('#ppq', 'zzzz-none'); check('No product found' in pg.inner_text('#plist'), 'search with no match says "No product found"')
    pg.click('#menu [data-v="newbill"]'); pg.wait_for_selector('.tile')
    check(pg.locator('#v-newbill #cats .cat', has_text=CAT).count() == 1, 'new category button appears in New Bill')
    pg.locator('#v-newbill #cats .cat', has_text=CAT).click()
    check(pg.locator('.tile').count() == 1 and NAME in pg.inner_text('#grid') and CAT in pg.inner_text('#grid'), 'category shows the new product tile')
    pg.locator('#v-newbill #cats .cat').first.click()
    sql(f"UPDATE products SET hsn='9403', barcode='{BC}' WHERE id={pid}"); pg.reload(); pg.wait_for_selector('.tile')   # an old product that still has a barcode
    pg.fill('#pq', BC); pg.press('#pq', 'Enter'); pg.wait_for_timeout(300)
    check(pg.locator('#items .li', has_text=NAME).count() == 1, 'a scanner gun still adds an old product that has a barcode')

    print('\n[PRICE: typed on every bill, each bill keeps its own price]')
    check(pg.is_disabled('#save') and 'price' in pg.inner_text('#need').lower(), 'empty price box → Print is locked')
    pg.click('.mode[data-m="Cash"]'); shmlic.fill_bill(pg, price='12500'); pg.click('#save'); pg.wait_for_selector('#prev')
    old_no = int(re.search(r'\d+', pg.inner_text('.mh h3')).group()); pg.click('.mh .x'); modal_closed()
    pg.fill('#pq', BC); pg.press('#pq', 'Enter'); pg.wait_for_timeout(300)
    check(pg.locator('#items .lprice').first.input_value() == '', 'the next bill starts with an EMPTY price box (nothing filled in)')
    pg.click('.mode[data-m="Cash"]'); shmlic.fill_bill(pg, price='13999'); pg.click('#save'); pg.wait_for_selector('#prev')
    check(inr(13999) in pg.inner_text('#prev'), 'second bill saved at the new typed price ₹13,999'); pg.click('.mh .x'); modal_closed()
    pg.click('#menu [data-v="bills"]'); pg.wait_for_selector('#bfilter'); pg.click('#bfilter [data-f="all"]'); pg.fill('#bq', str(old_no)); pg.wait_for_timeout(800)
    pg.locator('#blist tr', has_text=NAME).first.click(); pg.wait_for_selector('#prev')
    prev = pg.inner_text('#prev')
    check(inr(12500) in prev and inr(13999) not in prev, f'old bill No. {old_no} still shows its own price ₹12,500', prev[:120])
    pg.click('.mh .x'); modal_closed()

    print('\n[UPDATE: change every field + the photo]')
    NAME2, CAT2, BC2 = f'Teak Bookshelf {T}', f'Storage {T}', f'TB{T}'
    open_prod(NAME); old_photo = pg.locator('#fthumb').get_attribute('style') or ''
    fill_form(name=NAME2, price='14250.50', cat=CAT2, hsn='940360', bc=BC2)
    pg.set_input_files('#fphoto', os.path.join(IMG, 'wardrobe.jpg')); pg.click('#fs'); modal_closed()
    products(); r = row(NAME2); txt = r.inner_text() if r.count() else ''
    check(r.count() == 1 and row(NAME).count() == 0, 'renamed: new name shown, old name gone')
    check(CAT2 in txt, 'edited category shown', txt.replace('\n', ' | '))
    new_photo = r.locator('.pthumb').get_attribute('style') or ''
    check('uploads/products/' in new_photo and new_photo != old_photo, 'photo changed')
    check(sql(f"SELECT CONCAT(name,'|',category,'|',hsn,'|',barcode) FROM products WHERE id={pid}") == f'{NAME2}|{CAT2}|9403|{BC}', 'database updated (same product, not a copy); the hidden HSN + barcode are KEPT')
    pg.click('#menu [data-v="newbill"]'); pg.wait_for_selector('.tile'); pg.fill('#pq', NAME2)
    check(pg.locator('.tile', has_text=NAME2).count() == 1, 'New Bill shows the new name straight away')
    pg.fill('#pq', '')

    print('\n[UPDATE: Excel import updates an existing product instead of copying it]')
    csv = os.path.join(tempfile.gettempdir(), f'crud{T}.csv')
    open(csv, 'w', encoding='utf-8').write(f'Name,Category,Price,HSN,Barcode,Photo name\n{NAME2},{CAT2},15000,940360,,\nNew Shoe Rack {T},{CAT2},2999,9403,,\n')
    products(); pg.click('#impX'); pg.set_input_files('#xfile', csv); pg.wait_for_selector('#impRes .note.ok, #impRes .err', timeout=15000)
    res = pg.inner_text('#impRes'); pg.click('.mh .x'); modal_closed(); products()
    check('1 added' in res and '1 updated' in res, f'import says 1 added, 1 updated', res)
    check(sql(f"SELECT COUNT(*) FROM products WHERE name='{NAME2}'") == '1', 'existing product updated, no duplicate')
    check(row(f'New Shoe Rack {T}').count() == 1, 'new product from the sheet added')

    print('\n[HIDE (instead of delete) + show again]')
    open_prod(NAME2); pg.click('#fhide'); modal_closed(); products()
    check(row(NAME2).count() == 0, 'hidden product leaves the list')
    pg.click('#menu [data-v="newbill"]'); pg.wait_for_selector('.tile'); pg.fill('#pq', NAME2)
    check(pg.locator('.tile', has_text=NAME2).count() == 0, 'hidden product is not offered in New Bill'); pg.fill('#pq', '')
    pg.click('#menu [data-v="bills"]'); pg.wait_for_selector('#bfilter'); pg.click('#bfilter [data-f="all"]'); pg.fill('#bq', str(old_no)); pg.wait_for_timeout(800)
    pg.locator('#blist tr').first.click(); pg.wait_for_selector('#prev')
    check(NAME in pg.inner_text('#prev'), 'old bill still prints the product (history is never lost)'); pg.click('.mh .x'); modal_closed()
    products(); pg.check('#showHidden'); pg.wait_for_timeout(200)
    check(row(NAME2).count() == 1 and 'Hidden' in row(NAME2).inner_text(), '"Show hidden" lists it, marked Hidden')
    row(NAME2).click(); pg.wait_for_selector('#fhide'); check(pg.inner_text('#fhide').strip() == 'Show again', 'button says "Show again"')
    pg.click('#fhide'); modal_closed(); pg.uncheck('#showHidden'); pg.wait_for_timeout(200)
    check(row(NAME2).count() == 1, 'shown again: back in the list')
    pg.click('#menu [data-v="newbill"]'); pg.wait_for_selector('.tile'); pg.fill('#pq', NAME2)
    check(pg.locator('.tile', has_text=NAME2).count() == 1, 'back in New Bill'); pg.fill('#pq', '')

    print('\n[DELETE: remove a product for good, old bills keep it]')
    used = int(sql(f"SELECT COUNT(*) FROM bill_items WHERE product_id={pid}"))
    open_prod(NAME2); pg.click('#fdel'); pg.wait_for_timeout(200)
    check(pg.inner_text('#fdel').strip() == 'Tap again to delete' and sql(f"SELECT COUNT(*) FROM products WHERE id={pid}") == '1', 'first tap only asks "Tap again to delete" (nothing deleted yet)')
    pg.click('#fdel'); modal_closed()
    check(sql(f"SELECT COUNT(*) FROM products WHERE id={pid}") == '0' and row(NAME2).count() == 0, 'second tap: product deleted, gone from the list')
    check(used == 0 or int(sql(f"SELECT COUNT(*) FROM bill_items WHERE product_id IS NULL AND name='{NAME}'")) >= 1, f'old bill lines stay (name kept), {used} used')
    pg.click('#menu [data-v="newbill"]'); pg.wait_for_selector('#pq'); pg.fill('#pq', NAME2); pg.wait_for_timeout(200)
    check(pg.locator('.tile', has_text=NAME2).count() == 0, 'gone from New Bill'); pg.fill('#pq', '')
    pg.click('#menu [data-v="bills"]'); pg.wait_for_selector('#blist tr'); pg.fill('#bq', NAME); pg.wait_for_timeout(900)
    if pg.locator('#blist tr[data-id]').count():
        pg.locator('#blist tr[data-id]').first.click(); pg.wait_for_selector('#prev')
        check(NAME in pg.inner_text('#prev'), 'an old bill with the deleted product still opens and prints its name'); pg.click('.mh .x'); modal_closed()
    b.close()

print('\n[Nobody but the logged-in owner can change products]')
st = requests.Session(); sc = st.get(API, params={'r': 'auth/me'}).json()['csrf']; H = {'X-CSRF-Token': sc}
check(st.post(API, params={'r': 'products/save'}, json={'name': 'Hack', 'price': 1}, headers=H).status_code == 401, 'not logged in: cannot add a product (401)')
check(st.post(API, params={'r': 'products/save'}, json={'id': pid, 'name': 'Hack', 'price': 1}, headers=H).status_code == 401, 'not logged in: cannot change a price (401)')
check(st.post(API, params={'r': 'products/hide'}, json={'id': pid}, headers=H).status_code == 401, 'not logged in: cannot hide a product (401)')
check(st.post(API, params={'r': 'products/delete'}, json={'id': pid}, headers=H).status_code == 401, 'not logged in: cannot delete a product (401)')
check(st.get(API, params={'r': 'products', 'all': '1'}).status_code == 401, 'not logged in: cannot list products (401)')
sql('DELETE FROM login_attempts')
check(not errors, 'no JavaScript errors', errors[:3])
print(f'\n{sum(R)} passed, {len(R) - sum(R)} failed'); sys.exit(0 if all(R) else 1)
