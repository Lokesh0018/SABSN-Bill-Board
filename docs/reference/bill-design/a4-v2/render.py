"""Renders the 5 A4 designs to real PDFs + PNGs and checks them. Usage: python bill-design/a4-v2/render.py"""
import os, pathlib, pymupdf
from playwright.sync_api import sync_playwright
HERE = pathlib.Path(__file__).parent; OUT = HERE / 'out'; OUT.mkdir(exist_ok=True)
DESIGNS = sorted(p for p in HERE.glob('[1-5]-*.html'))
MUST = ['SRI SAI HOME NEEDS', 'BILL OF SUPPLY', '37GOVPK7007G1ZF', 'not eligible to collect tax', 'Chandrampalem', '83416 51860',
        'Hotel Sai Residency|Ramesh Kumar', '37ABCDE1234F1Z5', 'Rupees', 'Visakhapatnam jurisdiction', 'Authorised signatory', 'OM SAI|Om Sai']
ok_all = True
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    for d in DESIGNS:
        name = d.stem; print(f'\n{name}')
        for kind, q in [('short', ''), ('long', '?long=1')]:
            pg.goto(d.as_uri() + q); pg.wait_for_load_state('networkidle'); pg.evaluate('document.fonts.ready')
            if kind == 'short':
                pg.set_viewport_size({'width': 900, 'height': 1200}); pg.locator('.page').screenshot(path=str(OUT / f'{name}.png'))
            pdf = OUT / f'{name}-{kind}.pdf'
            pg.emulate_media(media='print'); pg.pdf(path=str(pdf), prefer_css_page_size=True, print_background=True); pg.emulate_media(media='screen')
            doc = pymupdf.open(pdf); txt = ' '.join(x.get_text() for x in doc).replace('\n', ' ')
            for i, page in enumerate(doc): page.get_pixmap(dpi=90).save(str(OUT / f'{name}-{kind}-p{i + 1}.png'))
            flat = ''.join(txt.split()).upper()
            miss = [m for m in MUST if not any(''.join(alt.split()).upper() in flat for alt in m.split('|'))]
            last = doc[-1].get_text()
            end_ok = 'Authorised signatory' in last and 'Rupees' in last and ('₹' in last or 'Total' in last)
            pages_ok = len(doc) == 1 if kind == 'short' else len(doc) <= 2
            checks = [(not miss, f'all required details {miss}'), (pages_ok, f'{len(doc)} page(s)'), (end_ok, 'total + words + signature together on last page')]
            for good, label in checks:
                ok_all &= good; print(f'  {"PASS" if good else "FAIL"} {kind}: {label}')
    b.close()
print('\nALL OK' if ok_all else '\nSOME FAILED')
