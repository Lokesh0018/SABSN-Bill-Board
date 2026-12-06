"""Quick visual check of the real app (local server). Screenshots → tests/shots/app-*.png"""
import os, sys
from playwright.sync_api import sync_playwright
URL = 'http://127.0.0.1:8090/'
PIN = sys.argv[1] if len(sys.argv) > 1 else '482913'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'); os.makedirs(OUT, exist_ok=True)
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1536, 'height': 790})
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.add_init_script("window.print = () => { window.__printed = (window.__printed||0) + 1; setTimeout(() => window.dispatchEvent(new Event('afterprint')), 10); };")
    pg.goto(URL); pg.wait_for_selector('#pad')
    pg.screenshot(path=f'{OUT}/app-01-login.png')
    for d in PIN: pg.click(f'#pad button[data-k="{d}"]')
    if len(PIN) < 6: pg.click('#pad button[data-k="ok"]')
    pg.wait_for_selector('.tile')
    pg.screenshot(path=f'{OUT}/app-02-newbill.png')
    pg.click('.tile >> nth=0'); pg.click('.tile >> nth=2'); pg.click('#items [data-d="1"] >> nth=1')
    pg.fill('#cphone', '9392891793'); pg.wait_for_timeout(500); pg.fill('#cname', 'Avala Satya')
    print('total on screen:', pg.inner_text('#ttotal'))
    pg.click('#save'); pg.wait_for_selector('#prev .a4'); pg.wait_for_timeout(300)
    print('printed:', pg.evaluate('window.__printed'))
    pg.screenshot(path=f'{OUT}/app-03-bill-saved.png')
    pg.click('.mf [data-close]')
    pg.click('#menu [data-v="bills"]'); pg.wait_for_selector('#blist tr'); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{OUT}/app-04-bills.png')
    pg.click('#menu [data-v="products"]'); pg.wait_for_selector('#plist tr')
    pg.screenshot(path=f'{OUT}/app-05-products.png')
    pg.click('#menu [data-v="reports"]'); pg.wait_for_timeout(600)
    pg.screenshot(path=f'{OUT}/app-06-reports.png')
    pg.click('#menu [data-v="settings"]'); pg.wait_for_timeout(500)
    pg.screenshot(path=f'{OUT}/app-07-settings.png')
    b.close()
print('errors:', errors or 'none')
