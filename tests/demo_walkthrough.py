"""Runs the demo flow on the real app and saves screenshots + DEMO-WALKTHROUGH.html (backup slideshow).
Usage: python tests/reset_demo.py && python tests/demo_walkthrough.py && python tests/reset_demo.py"""
import os, json
from playwright.sync_api import sync_playwright
URL = 'http://127.0.0.1:8090/'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'shots', 'demo'); os.makedirs(OUT, exist_ok=True)
STUB = "window.print=()=>setTimeout(()=>window.dispatchEvent(new Event('afterprint')),30);"
slides = []
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1366, 'height': 680}); ctx.add_init_script(STUB); pg = ctx.new_page()
    def shot(name, title, say):
        f = f'{len(slides) + 1:02d}-{name}.png'; pg.wait_for_timeout(450); pg.screenshot(path=os.path.join(OUT, f)); slides.append({'img': f'shots/demo/{f}', 'title': title, 'say': say})
    pg.goto(URL); pg.wait_for_selector('#pad')
    for d in '4829': pg.click(f'#pad button[data-k="{d}"]')
    shot('login', 'Login with a PIN', 'Every person has their own PIN. Staff get a separate PIN with fewer powers. Wrong PINs lock the device after 5 tries.')
    for d in '13': pg.click(f'#pad button[data-k="{d}"]')
    pg.wait_for_selector('.tile')
    shot('newbill', 'New Bill: all products with photos', 'This is the counter screen. Products are saved once and used forever. Search or scan a barcode, or filter by category.')
    pg.locator('.tile', has_text='King Bed with Storage').click(); pg.locator('.tile', has_text='Lifestyle Mattress').click()
    pg.locator('#items .li', has_text='Lifestyle Mattress').locator('[data-d="1"]').click()
    shot('choose', 'Tap to choose, − / + for quantity', 'Tap a product to add it, tap again to remove it. Quantity is changed only with − and + in the bill. The total and amount in words update instantly.')
    pg.fill('#cphone', '9848012345'); pg.wait_for_timeout(900)
    shot('customer', 'Old customer fills in automatically', 'Type the phone number. If the customer bought before, the name fills in by itself. GSTIN is optional, only for business customers.')
    pg.click('.mode[data-m="Cash"]'); pg.click('#save'); pg.wait_for_selector('#prev'); pg.wait_for_timeout(600)
    shot('bill', 'Print Bill: professional Bill of Supply', 'One press saves and prints. Bill number is automatic and never repeats. It shows the composition line required for this shop.')
    pg.click('#vseg [data-p="rc"]')
    shot('receipt', '3-inch receipt too', 'The same bill as a small receipt for a thermal printer, by USB or Bluetooth. A4, receipt or both can be chosen in Settings.')
    pg.click('.mh .x'); pg.wait_for_selector('#modal.on', state='detached')
    pg.click('#menu [data-v="bills"]'); pg.wait_for_selector('#blist tr')
    shot('bills', 'Every bill is saved', 'Full history: today, this month, last month, any dates. Search by bill number, name or phone. Totals for Cash and UPI. Download to Excel.')
    pg.locator('#blist tr').first.click(); pg.wait_for_selector('#prev')
    shot('reprint', 'Open any old bill: reprint or PDF', 'Bills can never be edited. Only the owner can cancel, with PIN and a reason, and the cancelled bill stays in history.')
    pg.click('.mh .x'); pg.wait_for_selector('#modal.on', state='detached')
    pg.click('#menu [data-v="reports"]'); pg.wait_for_selector('#trend svg')
    shot('reports', 'Reports and analytics', 'Sales with ▲▼ against the previous period, insights, trend chart, Cash vs UPI, categories, top products, busiest hours, top customers, staff sales.')
    pg.click('#menu [data-v="gst"]'); pg.wait_for_selector('.gqc')
    shot('gst', 'GST Returns: everything ready to file', 'Filing calendar for the year. Each quarter shows sales, tax to pay, due date and status. "Next to file" tells the owner exactly what is due.')
    pg.click('#gtabs [data-t="cmp08"]'); pg.wait_for_selector('#gform')
    shot('cmp08', 'CMP-08 ready like the government form', 'The quarterly statement with the same rows as the GST portal. Copy the numbers, pay, file, then press Mark as filed and type the ARN.')
    pg.click('#gtabs [data-t="gstr4"]'); pg.wait_for_timeout(900)
    shot('gstr4', 'GSTR-4 yearly return', 'Tables 4, 5, 6 and 8 are prepared from bills and purchases. Tax already paid through CMP-08 is counted automatically.')
    pg.click('#gtabs [data-t="purchases"]'); pg.wait_for_timeout(900)
    shot('purchases', 'Purchases from suppliers', 'Enter supplier bills: same-state CGST + SGST or other-state IGST, reverse charge. Used in GSTR-4 and kept for records.')
    pg.click('#gtabs [data-t="overview"]'); pg.wait_for_timeout(700)
    pg.hover('#gxls')
    shot('capack', 'One click: CA pack for the accountant', 'Excel with 7 sheets (summary, CMP-08, GSTR-4, HSN, B2B, sales register, purchases) or JSON. Hand it to the CA.')
    pg.click('#menu [data-v="settings"]'); pg.wait_for_selector('#s_shop_name')
    shot('settings', 'Settings: set once', 'Shop details, terms, bill numbers, printers (scan and stay connected), owner and staff PINs, backup download.')
    m = b.new_context(**p.devices['Pixel 7']); m.add_init_script(STUB); mp = m.new_page(); mp.goto(URL); mp.wait_for_selector('#pad'); mp.keyboard.type('482913'); mp.wait_for_selector('.tile')
    mp.locator('.tile').nth(0).click(); mp.locator('.tile').nth(2).click(); mp.wait_for_timeout(500)
    f = f'{len(slides) + 1:02d}-phone.png'; mp.screenshot(path=os.path.join(OUT, f)); slides.append({'img': f'shots/demo/{f}', 'title': 'Works on the phone too', 'say': 'Same app on a mobile phone: make bills, check sales and GST from anywhere.', 'phone': True})
    b.close()

html = '''<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SHM Billing · demo walkthrough</title>
<link rel="stylesheet" href="app/assets/fonts.css"><style>
*{box-sizing:border-box;margin:0;padding:0}body{font-family:Inter,sans-serif;background:#1E1715;color:#fff;height:100vh;display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:14px;padding:12px 22px;background:linear-gradient(135deg,#7A1F2B,#5A1520)}
header b{font-family:'Baloo 2',sans-serif;font-size:20px;letter-spacing:.02em}header span{opacity:.8;font-size:13px}header em{margin-left:auto;font-style:normal;font-weight:700;color:#F2B01E}
main{flex:1;display:flex;gap:22px;padding:18px 22px;min-height:0}
.shot{flex:1;display:flex;align-items:center;justify-content:center;min-width:0}.shot img{max-width:100%;max-height:100%;border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.5);background:#fff}
.shot.phone img{max-height:100%;width:auto}
aside{width:330px;display:flex;flex-direction:column;gap:14px}
aside h2{font-size:24px;line-height:1.2}aside p{font-size:15.5px;line-height:1.6;color:#E9DCD8}
.step{font-size:12px;letter-spacing:.14em;color:#F2B01E;font-weight:700}
.nav{margin-top:auto;display:flex;gap:10px}.nav button{flex:1;height:46px;border-radius:12px;border:0;font:700 15px Inter;cursor:pointer}
#prev{background:#3A2E2B;color:#fff}#next{background:#E8801E;color:#fff}
.dots{display:flex;gap:6px;flex-wrap:wrap}.dots i{width:9px;height:9px;border-radius:50%;background:#4A3C38;cursor:pointer}.dots i.on{background:#F2B01E}
</style></head><body>
<header><b>SRI SAI HOME NEEDS · SHM Billing</b><span>Demo walkthrough · use ← → keys</span><em id="cnt"></em></header>
<main><div class="shot" id="shot"><img id="img" alt=""></div><aside><div class="step" id="step"></div><h2 id="t"></h2><p id="say"></p><div class="dots" id="dots"></div>
<div class="nav"><button id="prev">← Back</button><button id="next">Next →</button></div></aside></main>
<script>
const S = SLIDES; let i = 0;
const dots = document.getElementById('dots'); dots.innerHTML = S.map((_, k) => `<i data-k="${k}"></i>`).join('');
function show(k) { i = Math.max(0, Math.min(S.length - 1, k)); const s = S[i];
  document.getElementById('img').src = s.img; document.getElementById('shot').className = 'shot' + (s.phone ? ' phone' : '');
  document.getElementById('t').textContent = s.title; document.getElementById('say').textContent = s.say;
  document.getElementById('step').textContent = 'STEP ' + (i + 1) + ' OF ' + S.length; document.getElementById('cnt').textContent = (i + 1) + ' / ' + S.length;
  [...dots.children].forEach((d, n) => d.classList.toggle('on', n === i)); }
document.getElementById('prev').onclick = () => show(i - 1); document.getElementById('next').onclick = () => show(i + 1);
dots.onclick = e => { if (e.target.dataset.k) show(+e.target.dataset.k); };
document.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === ' ') show(i + 1); if (e.key === 'ArrowLeft') show(i - 1); });
show(0);
</script></body></html>'''.replace('SLIDES', json.dumps(slides, ensure_ascii=False))
open(os.path.join(ROOT, 'DEMO-WALKTHROUGH.html'), 'w', encoding='utf-8').write(html)
print(f'{len(slides)} slides → DEMO-WALKTHROUGH.html')
