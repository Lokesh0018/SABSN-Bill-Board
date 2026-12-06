"""Printing test without a real printer. Usage: python tests/print_test.py
A4 + receipt (print window) -> real PDFs checked page by page.
Receipt printer (ESC/POS) -> the exact bytes the app sends are decoded and drawn as a picture.
Output goes to shots/print/."""
import os, sys, secrets, subprocess, requests, pymupdf
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright
import shmlic  # v2: device with the test shop license + per-shop tables
URL = os.environ.get('SHM_URL', 'http://127.0.0.1:8090/')
OWNER = '482913'
OUT = os.path.join(os.path.dirname(__file__), '..', 'shots', 'print'); os.makedirs(OUT, exist_ok=True)
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', 'shm_billing', '-N', '-e']
sql = lambda q: subprocess.run(MYSQL + [q], capture_output=True, text=True).stdout.strip()
R = []
def check(ok, name, info=''):
    R.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))

# window.print does nothing (keeps the print area filled); fake serial receipt printer records the bytes
STUB = """window.__printed=[];window.print=()=>{window.__printed.push(document.getElementById('printArea').className)};
window.__rc=[];const fp={getInfo:()=>({}),open:async()=>{},close:async()=>{},writable:{getWriter:()=>({write:async b=>{window.__rc.push(...b)},releaseLock:()=>{}})}};
Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>fp,getPorts:async()=>[fp]},configurable:true});"""

# ---------- make a short and a long bill through the API ----------
sql('DELETE FROM login_attempts')
s = requests.Session(); api = URL + 'api/index.php'
c = s.get(api, params={'r': 'auth/me'}).json()['csrf']
c = s.post(api, params={'r': 'auth/login'}, json=shmlic.login_body(OWNER), headers={'X-CSRF-Token': c}).json()['csrf']
prods = [p for p in s.get(api, params={'r': 'products'}).json()['products'] if p['active']]
PRICE = {p['id']: p['price'] for p in prods}   # v2.2: the price is typed on every bill (here: the usual price)
def make(items, name, phone, gst=''):
    r = s.post(api, params={'r': 'bills'}, headers={'X-CSRF-Token': c},
               json={'ref': secrets.token_hex(16), 'name': name, 'phone': phone, 'gstin': gst, 'paid_by': 'Cash', 'items': [{**it, 'rate': PRICE[it['id']] or 100} for it in items]}).json()
    return r['bill']
short = make([{'id': prods[0]['id'], 'qty': 1}, {'id': prods[1]['id'], 'qty': 2}, {'id': prods[2]['id'], 'qty': 1}], 'Ramesh Kumar', '9848012345', '37ABCDE1234F1Z5')
LONG_N = min(40, len(prods))
long_ = make([{'id': p['id'], 'qty': (i % 3) + 1} for i, p in enumerate(prods[:LONG_N])], 'Hotel Sai Residency', '9701234567')
print(f'bills made: short #{short["bill_no"]} ({len(short["items"])} lines), long #{long_["bill_no"]} ({len(long_["items"])} lines)')
def rs(v):  # Indian grouping, like the app: 1,21,900.00
    whole, dec = f'{float(v):.2f}'.split('.'); head, tail = whole[:-3], whole[-3:]
    while len(head) > 2: tail = head[-2:] + ',' + tail; head = head[:-2]
    return (head + ',' + tail if head else tail) + '.' + dec

def pdf_check(path, label):
    d = pymupdf.open(path); pages = [pg for pg in d]; txt = '\n'.join(pg.get_text() for pg in pages)
    for i, pg in enumerate(pages): pg.get_pixmap(dpi=110).save(path.replace('.pdf', f'-p{i + 1}.png'))
    return d, pages, txt

# ---------- ESC/POS decoder: draws what a 3-inch thermal printer would print ----------
def escpos_render(data, cols, path):
    cw, ch = (12, 24)  # font A dots
    mono = ImageFont.truetype(r'C:\Windows\Fonts\consola.ttf', 20); monob = ImageFont.truetype(r'C:\Windows\Fonts\consolab.ttf', 20)
    lines, cur, st = [], [], {'al': 0, 'b': 0, 'w': 1, 'h': 1}
    i, n, cut, bad = 0, len(data), False, []
    def flush():
        lines.append((''.join(cur), dict(st))); cur.clear()
    while i < n:
        x = data[i]
        if x == 0x1b and i + 1 < n:
            cmd = data[i + 1]
            if cmd == 0x40: st.update(al=0, b=0, w=1, h=1); i += 2
            elif cmd == 0x61: st['al'] = data[i + 2]; i += 3
            elif cmd == 0x45: st['b'] = data[i + 2]; i += 3
            else: bad.append(f'ESC {cmd:#x}'); i += 2
        elif x == 0x1d and i + 1 < n:
            cmd = data[i + 1]
            if cmd == 0x21: v = data[i + 2]; st['w'], st['h'] = (v >> 4) + 1, (v & 15) + 1; i += 3
            elif cmd == 0x56: cut = True; i += 4
            else: bad.append(f'GS {cmd:#x}'); i += 2
        elif x == 0x0a: flush(); i += 1
        elif 0x20 <= x < 0x7f: cur.append(chr(x)); i += 1
        else: bad.append(f'byte {x:#x}'); i += 1
    if cur: flush()
    W = cols * cw + 40; H = sum(ch * l[1]['h'] + 4 for l in lines) + 60
    img = Image.new('RGB', (W, H), 'white'); dr = ImageDraw.Draw(img); y = 20
    for t, f in lines:
        width = len(t) * cw * f['w']; x0 = 20 + {0: 0, 1: (cols * cw - width) // 2, 2: cols * cw - width}.get(f['al'], 0)
        for k, chr_ in enumerate(t):
            g = Image.new('L', (cw, ch), 255); ImageDraw.Draw(g).text((0, 0), chr_, font=monob if f['b'] else mono, fill=0)
            g = g.resize((cw * f['w'], ch * f['h'])); img.paste(Image.merge('RGB', [g] * 3), (x0 + k * cw * f['w'], y))
        y += ch * f['h'] + 4
    if cut: dr.line([(0, y + 20), (W, y + 20)], fill=(200, 0, 0), width=2); dr.text((W - 90, y + 24), 'cut here', fill=(200, 0, 0))
    img.crop((0, 0, W, y + 40)).save(path)
    return lines, cut, bad

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1366, 'height': 680}); ctx.add_init_script(STUB)
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL); shmlic.ui_login(pg, OWNER)
    pg.click('#menu [data-v="settings"]'); pg.wait_for_selector('#s_shop_name')
    if pg.locator('#rcOff').is_enabled(): pg.click('#rcOff')   # start with no receipt printer
    pg.click('#pmode [data-m="a4"]')

    def open_bill(no):
        pg.click('#menu [data-v="bills"]'); pg.wait_for_selector('#bfilter'); pg.click('#bfilter [data-f="all"]')
        pg.fill('#bq', str(no)); pg.wait_for_timeout(800)
        pg.locator('#blist tr', has_text=str(no)).first.click(); pg.wait_for_selector('#prev')

    def print_pdf(view, path):
        pg.click(f'#vseg [data-p="{view}"]'); pg.evaluate('window.__printed=[]'); pg.click('#doPrint'); pg.wait_for_timeout(400)
        pg.emulate_media(media='print'); pg.pdf(path=path, prefer_css_page_size=True, print_background=True); pg.emulate_media(media='screen')
        pg.click('.mh .x')

    print('\n[A4 bill, short]')
    open_bill(short['bill_no']); f = os.path.join(OUT, 'a4-short.pdf'); print_pdf('a4', f)
    d, pages, txt = pdf_check(f, 'a4 short'); w, h = pages[0].rect.width, pages[0].rect.height
    check(len(pages) == 1, 'short bill = exactly 1 page', len(pages))
    check(abs(w - 595) < 3 and abs(h - 842) < 3, 'page size is A4 (210 × 297 mm)', f'{w:.0f}x{h:.0f}pt')
    for want, name in [('SRI SAI HOME NEEDS', 'shop name'), ('B I L L O F S U P P', '"Bill of Supply" (spaced lettering)'), ('37GOVPK7007G1ZF', 'shop GSTIN'),
                       ('not eligible to collect tax', 'composition line'), ('Chandrampalem', 'address'), ('83416 51860', 'phone'),
                       ('Ramesh Kumar', 'customer name'), ('9848012345', 'customer phone'), ('37ABCDE1234F1Z5', 'customer GSTIN'),
                       (rs(short['total']), 'total amount'), ('Cash', 'paid by'), ('Rupees', 'amount in words'), ('Visakhapatnam', 'jurisdiction'),
                       (str(short['bill_no']), 'bill number')]:
        check(want in txt, f'A4 shows {name}', want)
    check(all(it['name'] in txt for it in short['items']), 'A4 shows every product line')
    check('Form' not in txt and 'Vehicle' not in txt, 'no Form C/G term, no Vehicle No.')
    check(not pg.evaluate("[...document.querySelectorAll('#app,.modal,#toast')].some(e=>getComputedStyle(e).display!=='none' && matchMedia('print').matches)"), 'only the bill is printed (no menus/buttons)')

    print(f'\n[A4 bill, long: {LONG_N} products]')
    open_bill(long_['bill_no']); f = os.path.join(OUT, 'a4-long.pdf'); print_pdf('a4', f)
    d, pages, txt = pdf_check(f, 'a4 long'); flat = txt.replace('\n', ' ')
    check(1 <= len(pages) <= 3, f'long bill flows onto {len(pages)} A4 page(s)', len(pages))
    missing = [it['name'] for it in long_['items'] if it['name'] not in flat]
    check(not missing, f'all {LONG_N} product lines printed (none cut off)', missing[:3])
    check(rs(long_['total']) in txt and 'not eligible to collect tax' in txt, 'total + composition line printed on long bill')
    last = pages[-1].get_text()
    check(rs(long_['total']) in last, 'grand total is on the last page')
    clipped = [pg_.number + 1 for pg_ in pages for blk in pg_.get_text('blocks') if blk[3] > pg_.rect.height - 5]
    check(not clipped, 'nothing printed off the bottom edge of a page', clipped)

    print('\n[3-inch receipt through the print window (no receipt printer connected)]')
    open_bill(short['bill_no']); f = os.path.join(OUT, 'receipt-printwindow.pdf'); print_pdf('rc', f)
    d, pages, txt = pdf_check(f, 'receipt'); w = pages[0].rect.width
    check(len(pages) == 1, 'receipt = 1 page (one strip of paper)', len(pages))
    check(abs(w - 226.8) < 3, 'receipt page is 80 mm wide (fits 3-inch paper, not shrunk from A4)', f'{w / 2.835:.1f} mm')
    check('BILL OF SUPPLY' in txt.replace(' ', '').replace('BILLOFSUPPLY', 'BILL OF SUPPLY') and rs(short['total']).split('.')[0] in txt and all(it['name'] in txt for it in short['items']), 'receipt shows title, every product and total')
    open_bill(long_['bill_no']); f = os.path.join(OUT, 'receipt-printwindow-long.pdf'); print_pdf('rc', f)
    d, pages, txt = pdf_check(f, 'receipt long'); flat = txt.replace('\n', ' ')
    check(len(pages) == 1 and not [it['name'] for it in long_['items'] if it['name'] not in flat], f'long receipt: one strip, all {LONG_N} products', len(pages))

    for width, cols in [(48, 48), (32, 32)]:
        mm = '80 mm (3-inch)' if cols == 48 else '58 mm (2-inch)'
        print(f'\n[Receipt printer, {mm} paper: decoding the exact bytes sent]')
        pg.click('#menu [data-v="settings"]'); pg.wait_for_selector('#s_shop_name')
        if not pg.locator('#rcOff').is_enabled(): pg.click('#rcUsb'); pg.wait_for_timeout(300)
        pg.click(f'#rcW [data-w="{width}"]'); pg.wait_for_timeout(200)
        for bill, tag in [(short, 'short'), (long_, 'long')]:
            open_bill(bill['bill_no']); pg.click('#vseg [data-p="rc"]'); pg.evaluate('window.__rc=[];window.__printed=[]')
            pg.click('#doPrint'); pg.wait_for_timeout(600); data = bytes(pg.evaluate('window.__rc')); pg.click('.mh .x')
            path = os.path.join(OUT, f'receipt-printer-{cols}col-{tag}.png')
            lines, cut, bad = escpos_render(data, cols, path)
            check(len(data) > 100 and pg.evaluate('window.__printed') == [], f'{tag} bill sent straight to the printer (no print window)', len(data))
            check(data[:2] == b'\x1b\x40' and data[-4:] == b'\x1d\x56\x42\x00' and cut, f'{tag}: printer reset at start, paper cut at end')
            check(not bad, f'{tag}: only standard ESC/POS commands + plain letters (works on any thermal printer)', bad[:3])
            too_wide = [t for t, st in lines if len(t) * st['w'] > cols]
            check(not too_wide, f'{tag}: no line wider than the paper ({cols} characters)', too_wide[:2])
            text = '\n'.join(t for t, _ in lines)
            check('BILL OF SUPPLY' in text and 'not eligible to collect tax' in text.replace('\n', ' ') and 'Rs. ' + rs(bill['total']) in text, f'{tag}: Bill of Supply, composition line and total printed')
            plain = lambda t: __import__('unicodedata').normalize('NFKD', t).encode('ascii', 'ignore').decode()  # printers print é as e
            miss = [it['name'] for it in bill['items'] if plain(it['name'])[:cols - 2] not in text.replace('\n', ' ')]
            check(not miss, f'{tag}: every product printed ({len(bill["items"])})', miss[:4])
    pg.click('#menu [data-v="settings"]'); pg.wait_for_selector('#s_shop_name'); pg.click('#rcW [data-w="48"]'); pg.click('#rcOff') if pg.locator('#rcOff').is_enabled() else None
    b.close()
sql('DELETE FROM login_attempts')
check(not errors, 'no JavaScript errors', errors[:3])
print(f'\n{sum(R)} passed, {len(R) - sum(R)} failed   (PDFs + pictures in shots/print/)'); sys.exit(0 if all(R) else 1)
