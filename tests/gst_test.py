"""GST Returns end to end: numbers checked against the database, bill → GST flow, purchases CRUD, filing, CA pack, print, security.
Usage: python tests/gst_test.py      (run tests/reset_demo.py afterwards for clean demo data)"""
import os, re, io, sys, json, time, zipfile, secrets, datetime, subprocess, requests, openpyxl, pymupdf
from decimal import Decimal, ROUND_HALF_UP
from playwright.sync_api import sync_playwright
import shmlic  # v2: device with the test shop license + per-shop tables
URL = os.environ.get('SHM_URL', 'http://127.0.0.1:8090/'); API = URL + 'api/index.php'
OWNER = '482913'; ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'shots', 'gst'); os.makedirs(OUT, exist_ok=True)
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', 'shm_billing', '-N']
def sql(q): return subprocess.run(MYSQL, input=q, capture_output=True, encoding='utf-8').stdout.strip()
T = str(int(time.time()))[-5:]
R = []
def check(ok, name, info=''):
    R.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))
STUB = "window.__printed=[];window.print=()=>{window.__printed.push(document.getElementById('printArea').className)};"
paise = lambda v: int(Decimal(str(v)).scaleb(2).to_integral_value(ROUND_HALF_UP))
def inr(p):
    whole, dec = f'{p / 100:.2f}'.split('.'); head, tail = whole[:-3], whole[-3:]
    while len(head) > 2: tail = head[-2:] + ',' + tail; head = head[:-2]
    return '₹' + (head + ',' + tail if head else tail) + '.' + dec

today = datetime.date.today(); fy0 = today.year if today.month >= 4 else today.year - 1; FY = f'{fy0}-{(fy0 + 1) % 100:02d}'
QS = [(f'{fy0}-04-01', f'{fy0}-06-30'), (f'{fy0}-07-01', f'{fy0}-09-30'), (f'{fy0}-10-01', f'{fy0}-12-31'), (f'{fy0 + 1}-01-01', f'{fy0 + 1}-03-31')]
CUR_Q = next(i + 1 for i, (a, b) in enumerate(QS) if a <= str(today) <= b)
def db_q(a, b):   # independent numbers straight from the database
    t = paise(sql(f"SELECT COALESCE(SUM(taxable),0) FROM bills WHERE status='ok' AND bill_date BETWEEN '{a}' AND '{b}'"))
    rc = [paise(x) for x in sql(f"SELECT COALESCE(SUM(taxable),0), COALESCE(SUM(igst),0), COALESCE(SUM(cgst),0), COALESCE(SUM(sgst),0) FROM purchases WHERE rcm=1 AND inv_date BETWEEN '{a}' AND '{b}'").split('\t')]
    rate = Decimal(sql('SELECT comp_rate FROM settings WHERE id=1'))
    half = int((Decimal(t) * rate / 200).to_integral_value(ROUND_HALF_UP))
    return {'turnover': t, 'half': half, 'rcm': rc, 'payable': 2 * half + sum(rc[1:])}

s = requests.Session(); c = s.get(API, params={'r': 'auth/me'}).json()['csrf']
c = s.post(API, params={'r': 'auth/login'}, json=shmlic.login_body(OWNER), headers={'X-CSRF-Token': c}).json()['csrf']; H = {'X-CSRF-Token': c}
sql('DELETE FROM login_attempts')
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1366, 'height': 680}, accept_downloads=True); ctx.add_init_script(STUB)
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.goto(URL); shmlic.ui_login(pg, OWNER); pg.wait_for_selector('.tile')
    closed = lambda: (pg.wait_for_selector('#modal.on', state='detached', timeout=15000), pg.wait_for_timeout(300))
    def gst(tab='overview'):   # Home · Purchases · For CA (→ Quarterly CMP-08 / Yearly GSTR-4 / Files)
        pg.click('#menu [data-v="gst"]'); pg.wait_for_selector('#gtabs')
        if tab in ('cmp08', 'gstr4', 'files'): pg.click('#gtabs [data-t="ca"]'); pg.wait_for_selector('#gtabs2 button'); pg.click(f'#gtabs2 [data-t="{tab}"]')
        else: pg.click(f'#gtabs [data-t="{tab}"]')
        pg.wait_for_timeout(900)

    print('\n[Overview: quarters match the database]')
    gst(); cards = pg.locator('.grow.q')
    check(cards.count() == 4 and pg.locator('#gfy option').count() >= 1, 'Home: the year as 4 simple rows + financial year picker')
    check([x.strip() for x in pg.locator('#gtabs button').all_inner_texts()] == ['Home', 'Purchases', 'For CA'] and pg.locator('[data-t="hsn"]').count() == 0, 'only 3 tabs: Home · Purchases · For CA (no Sales by HSN)')
    for i, (a, b2) in enumerate(QS[:CUR_Q]):
        d = db_q(a, b2); txt = cards.nth(i).inner_text()
        check(d['payable'] == 0 or inr(d['payable']) in txt, f'Q{i + 1}: tax {inr(d["payable"])} matches the database', txt.replace('\n', ' | '))
    st = [cards.nth(i).inner_text() for i in range(4)]
    check('so far' in st[CUR_Q - 1] and all('⏳' in x for x in st[CUR_Q:]), f'running quarter says "so far", later ones only the due date ({st})')
    check(pg.locator('.gbig').count() == 1 and pg.locator('.ghow li').count() == 3 and pg.locator('.ghow[open]').count() == 0, 'one big "to do" card + "How to pay" (3 steps, folded)')

    print('\n[A new bill flows into GST straight away]')
    before = db_q(*QS[CUR_Q - 1])
    pg.click('#menu [data-v="newbill"]'); pg.wait_for_selector('.tile'); pg.locator('.tile', has_text='Teak Double Cot').click()
    pg.fill('#cname', f'GST Flow {T}'); shmlic.fill_bill(pg); pg.click('#save'); pg.wait_for_selector('#prev'); pg.click('.mh .x'); closed()
    gst('cmp08'); pg.click(f'.gqs .cat[data-q="{CUR_Q}"]'); pg.wait_for_timeout(800)
    after = db_q(*QS[CUR_Q - 1]); form = pg.inner_text('#gform')
    check(after['turnover'] - before['turnover'] == 3250000, 'database: quarter sales went up by exactly ₹32,500')
    check(inr(after['turnover']) in form and inr(after['half']) in form and inr(after['payable']) in form, f'CMP-08 Q{CUR_Q} shows the new sales {inr(after["turnover"])} and tax {inr(after["payable"])}')
    rows = pg.locator('#gform .gt tbody tr')
    check(rows.count() == 5 and 'Outward supplies' in rows.nth(0).inner_text() and 'reverse charge' in rows.nth(1).inner_text() and 'Tax payable' in rows.nth(2).inner_text()
          and 'Interest payable' in rows.nth(3).inner_text() and 'Tax and interest paid' in rows.nth(4).inner_text(), 'CMP-08 table has rows 1–5 exactly like the official form')
    cno = int(sql(f"SELECT bill_no FROM bills WHERE customer_name='GST Flow {T}'"))
    s.post(API, params={'r': 'bills/cancel'}, headers=H, json={'id': int(sql(f"SELECT id FROM bills WHERE bill_no={cno}")), 'password': OWNER, 'reason': 'GST test cancel'})
    pg.click(f'.gqs .cat[data-q="{CUR_Q}"]'); pg.wait_for_timeout(800)
    check(inr(before['turnover']) in pg.inner_text('#gform'), 'cancelled bill is taken out of GST sales again')

    print('\n[Purchases: add, wrong input, edit, reverse charge, delete]')
    gst('purchases'); n0 = int(sql('SELECT COUNT(*) FROM purchases'))
    pg.click('#gAddP'); pg.wait_for_selector('#psave')
    def pfill(**f):
        ids = {'date': '#pd', 'inv': '#pi', 'sup': '#ps', 'gstin': '#pg', 'tx': '#pt', 'c': '#pc', 'sg': '#psg', 'ig': '#pig', 'note': '#pn'}
        for k, v in f.items(): pg.fill(ids[k], v)
    def perr():
        pg.evaluate("document.querySelector('#perr2').textContent=''"); pg.click('#psave'); pg.wait_for_selector('#perr2:not(:empty)', timeout=8000); return pg.inner_text('#perr2')
    SUP = f'Test Supplier {T}'
    pfill(date=str(today), inv=f'TS-{T}', sup=SUP, gstin='37AAKCK4521M1Z2', tx='10000', c='900', sg='900', note='test stock')
    check(pg.inner_text('#ptotal') == '₹11,800.00', 'total adds up live (₹10,000 + ₹900 + ₹900)', pg.inner_text('#ptotal'))
    for f, word, label in [(dict(sup=''), 'supplier', 'no supplier'), (dict(sup=SUP, inv=''), 'invoice', 'no invoice number'), (dict(inv=f'TS-{T}', tx='0'), 'taxable', 'taxable zero'),
                           (dict(tx='100', c='90', sg='90'), 'more than', 'tax more than value'), (dict(tx='10000', c='900', sg='900', gstin='37ABC'), 'gstin', 'wrong GSTIN'),
                           (dict(gstin='37AAKCK4521M1Z2', date=str(today + datetime.timedelta(days=3))), 'future', 'future date')]:
        pfill(**f); e = perr(); check(word in e.lower(), f'refused: {label} → "{e}"', e)
    pfill(date=str(today)); pg.click('#psave'); closed()
    check(int(sql('SELECT COUNT(*) FROM purchases')) == n0 + 1 and pg.locator('#gplist tr', has_text=SUP).count() == 1, 'purchase saved and listed')
    check(sql(f"SELECT CONCAT(taxable,'|',cgst,'|',sgst,'|',igst,'|',total,'|',rcm) FROM purchases WHERE inv_no='TS-{T}'") == '10000.00|900.00|900.00|0.00|11800.00|0', 'database has exactly what was typed')
    pg.click('#gAddP'); pg.wait_for_selector('#psave'); pfill(date=str(today), inv=f'TS-{T}', sup=SUP, tx='5')
    check('already entered' in perr(), 'same supplier + invoice number refused (no double entry)'); pg.click('.mh .x'); closed()
    pg.locator('#gplist tr', has_text=SUP).click(); pg.wait_for_selector('#psave')
    pg.click('#ptype [data-k="inter"]'); pfill(ig='1800'); pg.check('#prcm'); pg.click('#psave'); closed()
    check(sql(f"SELECT CONCAT(cgst,'|',sgst,'|',igst,'|',total,'|',rcm) FROM purchases WHERE inv_no='TS-{T}'") == '0.00|0.00|1800.00|11800.00|1', 'edited to other-state IGST + reverse charge (CGST/SGST cleared)')
    gst('cmp08'); pg.click(f'.gqs .cat[data-q="{CUR_Q}"]'); pg.wait_for_timeout(800)
    d = db_q(*QS[CUR_Q - 1]); r2 = pg.locator('#gform .gt tbody tr').nth(1).inner_text()
    check(inr(d['rcm'][0]) in r2 and inr(d['rcm'][1]) in r2 and inr(d['payable']) in pg.inner_text('#gform'), f'reverse-charge purchase shows in CMP-08 row 2 and adds IGST to tax payable ({inr(d["payable"])})', r2)
    gst('gstr4'); t4b = pg.locator('#gbody .gt').first.locator('tbody tr').nth(1).inner_text()
    exp4b = [paise(x) for x in sql(f"SELECT COALESCE(SUM(taxable),0), COALESCE(SUM(igst),0) FROM purchases WHERE rcm=1 AND supplier_gstin<>'' AND inv_date BETWEEN '{QS[0][0]}' AND '{QS[3][1]}'").split('\t')]
    check(inr(exp4b[0]) in t4b and inr(exp4b[1]) in t4b, 'GSTR-4 Table 4B (reverse charge) matches the database', t4b)
    gst('purchases'); pg.locator('#gplist tr', has_text=SUP).click(); pg.wait_for_selector('#pdel'); pg.click('#pdel'); closed()
    check(int(sql('SELECT COUNT(*) FROM purchases')) == n0 and pg.locator('#gplist tr', has_text=SUP).count() == 0, 'purchase deleted')
    pg.click('#gAddP'); pg.wait_for_selector('#psave'); pfill(date=str(today), inv=f'X-{T}', sup='<img src=x onerror="document.title=\'HACKED\'">', tx='100')
    pg.click('#psave'); closed()
    check(pg.title() != 'HACKED' and '<img' in pg.inner_text('#gplist'), 'supplier name with hidden code shows as plain text (no hack)')
    pg.click('#gAddP'); pg.wait_for_selector('#psave'); pfill(date=str(today), inv=f'F-{T}', sup='=HYPERLINK("http://evil","x")', tx='100'); pg.click('#psave'); closed()

    print('\n[GSTR-4 + HSN match the database]')
    gst('gstr4'); tabs = pg.locator('#gbody .gt')
    split = {k: [paise(x) for x in sql(f"SELECT COUNT(*), COALESCE(SUM(taxable),0) FROM purchases WHERE {w} AND inv_date BETWEEN '{QS[0][0]}' AND '{QS[3][1]}'").split('\t')]
             for k, w in [('A', "supplier_gstin<>'' AND rcm=0"), ('B', "supplier_gstin<>'' AND rcm=1"), ('C', "supplier_gstin=''")]}
    ok4 = all(inr(split[k][1]) in tabs.first.locator('tbody tr').nth(i).inner_text() for i, k in enumerate('ABC'))
    check(ok4, 'Table 4A / 4B / 4C purchase totals match the database')
    t5 = pg.locator('#gbody .gtq').inner_text(); check(all(inr(db_q(a, b2)['turnover']) in t5 for a, b2 in QS), 'Table 5 quarter check shows each quarter\'s sales like CMP-08')
    t5y = pg.locator('#gbody table.gt', has_text='Tax paid (1+2)').inner_text(); check(inr(fy0_sales := paise(sql(f"SELECT COALESCE(SUM(taxable),0) FROM bills WHERE status='ok' AND bill_date BETWEEN '{QS[0][0]}' AND '{QS[3][1]}'"))) in t5y and 'Interest paid' in t5y, 'Table 5 has the 4 official rows with the year sales')
    ninv = int(sql(f"SELECT COUNT(*) FROM purchases WHERE inv_date BETWEEN '{QS[0][0]}' AND '{QS[3][1]}'")); pg.click('.ginv summary'); pg.wait_for_timeout(200)
    check(pg.locator('.ginv .gti tbody tr').count() == ninv, f'Table 4 lists every purchase invoice ({ninv}) with rate and place of supply')
    hd = pg.inner_text('#gbody .gfh').upper(); check(f'30-06-{fy0 + 1}' in hd and '3(A)' in hd, 'GSTR-4 due date is 30 June (Notification 12/2024) and shows table 3(a)')
    check(all(t.lower() in pg.inner_text('#gbody').lower() for t in ['Table 7', 'Table 9', 'Late fee payable', 'Inward (reverse charge)']), 'GSTR-4 also has tables 7, 9, late fee and reverse-charge rate rows')
    fy_t = paise(sql(f"SELECT COALESCE(SUM(taxable),0) FROM bills WHERE status='ok' AND bill_date BETWEEN '{QS[0][0]}' AND '{QS[3][1]}'"))
    check(inr(fy_t) in pg.locator('#gbody table.gt', has_text='Type of supply').inner_text(), f'Table 6 outward value = year sales {inr(fy_t)}')

    print('\n[Mark as filed / undo]')
    gst('cmp08'); pg.click(f'.gqs .cat[data-q="{CUR_Q}"]'); pg.wait_for_timeout(800)
    if pg.locator('#gUnfile').count(): pg.click('#gUnfile'); pg.wait_for_timeout(800)
    pg.click('#gFile'); pg.wait_for_selector('#ffs')
    pg.fill('#ffn', 'ABC'); pg.click('#ffs'); pg.wait_for_selector('#fferr:not(:empty)'); check('arn' in pg.inner_text('#fferr').lower(), 'wrong ARN refused')
    pg.fill('#ffd', str(today + datetime.timedelta(days=2))); pg.fill('#ffn', 'AA371026123456X'); pg.evaluate("document.querySelector('#fferr').textContent=''"); pg.click('#ffs')
    pg.wait_for_selector('#fferr:not(:empty)'); check('future' in pg.inner_text('#fferr').lower(), 'filed-on date in the future refused')
    pg.fill('#ffd', str(today)); pg.click('#ffs'); closed(); pg.wait_for_timeout(600)
    check('Filed on' in pg.inner_text('#gform') and 'AA371026123456X' in pg.inner_text('#gform'), 'return shows "Filed" with the ARN')
    gst(); check('✅' in pg.locator('.grow.q').nth(CUR_Q - 1).inner_text() and 'paid' in pg.locator('.grow.q').nth(CUR_Q - 1).inner_text(), 'Home row turns ✅ paid')
    paid = paise(sql(f"SELECT amount_paid FROM gst_filings WHERE period='{FY}-Q{CUR_Q}'"))
    gst('gstr4'); check(inr(paise(sql(f"SELECT COALESCE(SUM(amount_paid),0) FROM gst_filings WHERE form='CMP-08' AND period LIKE '{FY}-Q%'"))) in pg.locator('#gbody table.gt', has_text='Already paid (CMP-08)').inner_text(), 'GSTR-4 Table 8 counts the tax paid through filed CMP-08s')
    gst('cmp08'); pg.click(f'.gqs .cat[data-q="{CUR_Q}"]'); pg.wait_for_timeout(800); pg.click('#gUnfile'); pg.wait_for_timeout(900)
    check(pg.locator('#gFile').count() == 1 and sql(f"SELECT COUNT(*) FROM gst_filings WHERE period='{FY}-Q{CUR_Q}'") == '0', 'undo filed works')

    print('\n[Tax rate change]')
    gst(); pg.click('#grate'); pg.wait_for_selector('#grs'); pg.check('input[name=grt][value="5.00"]'); pg.click('#grs'); closed(); pg.wait_for_timeout(600)
    d5 = db_q(*QS[CUR_Q - 1])
    check(sql('SELECT comp_rate FROM settings') == '5.00' and inr(d5['payable']) in pg.locator('.grow.q').nth(CUR_Q - 1).inner_text(), f'5% rate: tax recalculated to {inr(d5["payable"])}')
    pg.click('#grate'); pg.wait_for_selector('#grs'); pg.check('input[name=grt][value="1.00"]'); pg.click('#grs'); closed()
    check(sql('SELECT comp_rate FROM settings') == '1.00', 'rate set back to 1%')

    print('\n[Print CMP-08]')
    gst('cmp08'); pg.click(f'.gqs .cat[data-q="{CUR_Q}"]'); pg.wait_for_timeout(800); pg.evaluate('window.__printed=[]'); pg.click('#gPrint'); pg.wait_for_timeout(400)
    check(pg.evaluate('window.__printed') == ['gstp'], 'Print opens the print window with the CMP-08 summary')
    f = os.path.join(OUT, 'cmp08.pdf'); pg.emulate_media(media='print'); pg.pdf(path=f, prefer_css_page_size=True, print_background=True); pg.emulate_media(media='screen')
    doc = pymupdf.open(f); txt = doc[0].get_text(); doc[0].get_pixmap(dpi=90).save(f.replace('.pdf', '.png'))
    check(len(doc) == 1 and abs(doc[0].rect.width - 595) < 3, 'printed CMP-08 = 1 A4 page')
    check(all(x in txt for x in ['CMP-08', '37GOVPK7007G1ZF', 'Outward supplies', 'Tax payable', 'Check with your CA']), 'printout has form name, GSTIN, table and the CA note')
    check('SRI SAI' in txt and 'New Bill' not in txt, 'only the summary is printed (no menus)')

    print('\n[CA pack: Excel + JSON]')
    gst('files')
    with pg.expect_download() as dl: pg.click('#gxls')
    xp = os.path.join(OUT, dl.value.suggested_filename); dl.value.save_as(xp)
    wb = openpyxl.load_workbook(xp)
    check(wb.sheetnames == ['Money split', 'Summary', 'CMP-08', 'GSTR-4', 'GSTR-4 Table 4 invoices', 'HSN summary', 'B2B sales', 'Sales register', 'Purchases'], f'Excel opens with 9 sheets (money split first) {wb.sheetnames}')
    nb = int(sql(f"SELECT COUNT(*) FROM bills WHERE bill_date BETWEEN '{QS[0][0]}' AND '{QS[3][1]}'"))
    check(wb['Sales register'].max_row - 1 == nb, f'Sales register has every bill of the year ({nb})', wb['Sales register'].max_row - 1)
    ok_ok = sum(r[6].value for r in wb['Sales register'].iter_rows(min_row=2) if r[8].value == 'OK')
    check(paise(ok_ok) == fy_t, 'Excel sales total (OK bills) = year sales')
    check(wb['Purchases'].max_row - 1 == int(sql(f"SELECT COUNT(*) FROM purchases WHERE inv_date BETWEEN '{QS[0][0]}' AND '{QS[3][1]}'")), 'Purchases sheet has every purchase')
    raw = zipfile.ZipFile(xp).read('xl/worksheets/sheet9.xml').decode()
    check('HYPERLINK' in raw and '<f>' not in raw, 'formula-like supplier name stored as plain text, never as an Excel formula')
    j = s.get(API, params={'r': 'gst/export', 'fy': FY, 'format': 'json'}).json()
    check(set(['business', 'cmp08', 'gstr4', 'hsn_summary', 'b2b_sales', 'sales_register', 'purchases']) <= set(j) and len(j['cmp08']) == 4, 'JSON has business, CMP-08 ×4, GSTR-4, HSN, B2B, sales, purchases')
    check(abs(sum(x['table3']['1_outward_supplies_incl_exempt']['value'] for x in j['cmp08']) * 100 - fy_t) < 1, 'JSON quarter sales add up to the year')

    print('\n[Simple view: what to do now, limit, Send to CA, business report PDF]')
    gst()
    check(any(w in pg.inner_text('.gbig').upper() for w in ['TO DO NOW', 'ALL DONE', 'LATE']), 'big "to do" card at the top')
    lim = pg.inner_text('.glim1'); check('₹1.5 crore' in lim and pg.locator('.glim1 .hbb i').count() == 1, f'composition limit line shown ({lim})')
    pg.click('#gCA'); pg.wait_for_selector('#caX')
    check(pg.locator('.cab').count() >= 2 and 'CA pack' in pg.inner_text('#mbox'), 'Send to CA: Excel + PDF in one window')
    with pg.expect_download() as dl: pg.click('#caX')
    check(dl.value.suggested_filename.endswith('.xlsx'), 'Send to CA → Excel downloads')
    pg.click('#caP'); pg.wait_for_selector('#rpGo'); pg.evaluate('window.__printed=[]'); pg.click('#rpGo'); pg.wait_for_timeout(1200)
    check(pg.evaluate('window.__printed') == ['gstp'], 'Business report opens the print window (Save as PDF)')
    f = os.path.join(OUT, 'business-report.pdf'); pg.emulate_media(media='print'); pg.pdf(path=f, prefer_css_page_size=True, print_background=True); pg.emulate_media(media='screen')
    doc = pymupdf.open(f); txt = ' '.join(x.get_text() for x in doc)
    check(len(doc) == 4 and all(abs(x.rect.width - 595) < 3 for x in doc), f'business report = 4 A4 pages ({len(doc)})')
    for want, label in [('In simple words', 'plain-language summary'), (inr(fy_t).replace('.00', ''), 'year sales'), ('Rough profit', 'profit or loss'), ('cannot take this GST back', 'GST on purchases explained'),
                        ('Month by month', 'month-by-month page'), ('Top products', 'what sold'), ('Your suppliers', 'suppliers'), ('What these words mean', 'glossary'), ('Checklist to give your CA', 'CA checklist')]:
        check(want in txt, f'report has {label}', want)
    rep = s.get(API, params={'r': 'gst/report', 'fy': FY, 'q': 0}).json()
    pur_total = paise(sql(f"SELECT COALESCE(SUM(total),0) FROM purchases WHERE inv_date BETWEEN '{QS[0][0]}' AND '{QS[3][1]}'"))
    check(rep['sales']['total'] == fy_t and rep['purchases']['total'] == pur_total and sum(m['sales'] for m in rep['months']) == fy_t, 'report numbers = database (sales, purchases, months add up)')
    exp_profit = fy_t - pur_total - rep['gst']['total']
    check(f"{'Loss on paper' if exp_profit < 0 else 'Rough profit'}" in txt and f'{round(abs(exp_profit) / 100):,}' and inr(round(abs(exp_profit) / 100) * 100).replace('.00', '').replace('₹', '') in txt, f'profit/loss = sales − purchases − GST ({inr(exp_profit)})')

    print('\n[Phone]')
    m = b.new_context(**p.devices['Pixel 7']).new_page(); m.on('pageerror', lambda e: errors.append('phone: ' + str(e)))
    m.goto(URL); shmlic.ui_login(m, OWNER); m.wait_for_selector('.tile'); m.click('#menu [data-v="gst"]'); m.wait_for_selector('.grow.q')
    check(m.evaluate('document.documentElement.scrollWidth') <= 412 and m.locator('.grow.q').count() == 4, 'GST works on a phone, no sideways scroll')
    b.close()

print('\n[Security]')
an = requests.Session(); ac = an.get(API, params={'r': 'auth/me'}).json()['csrf']
check(all(an.get(API, params={'r': r}).status_code == 401 for r in ['gst/overview', 'gst/cmp08', 'gst/gstr4', 'gst/hsn', 'gst/export', 'purchases']), 'not logged in: every GST page refused (401)')
check(all(an.post(API, params={'r': r}, json={}, headers={'X-CSRF-Token': ac}).status_code == 401 for r in ['purchases/save', 'purchases/delete', 'gst/filed', 'gst/unfile', 'gst/settings']), 'not logged in: cannot add purchases or mark returns filed (401)')
check(requests.get(API, params={'r': 'gst/overview'}).status_code == 401, 'not logged in → 401')
check(s.post(API, params={'r': 'gst/filed'}, json={'form': 'CMP-08', 'period': f'{FY}-Q1', 'filed_on': str(today)}).status_code == 403, 'no security token → 403')
check(s.get(API, params={'r': 'gst/cmp08', 'fy': "2026-27' OR 1=1--", 'q': 1}).status_code == 400 and s.get(API, params={'r': 'gst/cmp08', 'q': '9'}).status_code == 400, 'bad year / quarter refused (400)')
check(s.post(API, params={'r': 'gst/filed'}, headers=H, json={'form': 'GSTR-9', 'period': FY, 'filed_on': str(today)}).status_code == 400, 'unknown return type refused')
sql('DELETE FROM login_attempts')
check(not errors, 'no JavaScript errors', errors[:3])
print(f'\n{sum(R)} passed, {len(R) - sum(R)} failed'); sys.exit(0 if all(R) else 1)
