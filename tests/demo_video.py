"""Records the demo as a real video (MP4) from the live local app: visible cursor, click ripples, step captions, intro/outro.
Usage: python tests/reset_demo.py && python tests/demo_video.py && python tests/reset_demo.py
Output: SHM-Billing-Demo.mp4 in the project folder."""
import os, glob, shutil, subprocess, time
from playwright.sync_api import sync_playwright
URL = 'http://127.0.0.1:8090/'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); TMP = os.path.join(ROOT, '.dev', 'video'); shutil.rmtree(TMP, ignore_errors=True); os.makedirs(TMP)
FFMPEG = shutil.which('ffmpeg') or r'C:\Users\lavet\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.0.1-full_build\bin\ffmpeg.exe'
W, H = 1600, 900

# overlay lives on <html> (not <body>, which the app zooms) so positions are exact
OVERLAY = r"""
window.print = () => setTimeout(() => window.dispatchEvent(new Event('afterprint')), 40);
window.__ov = (() => {
  const root = () => document.documentElement;
  let cur, cap, card;
  function ensure() {
    if (cur && cur.isConnected) return;
    const st = document.createElement('style'); st.textContent = `
      #dvCur{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;transition:transform .65s cubic-bezier(.4,.1,.2,1);transform:translate(800px,450px)}
      #dvCur svg{filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}
      .dvRip{position:fixed;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;border:3px solid #E8801E;z-index:2147483646;pointer-events:none;animation:dvr .55s ease-out forwards}
      @keyframes dvr{from{transform:scale(.3);opacity:1}to{transform:scale(1.5);opacity:0}}
      #dvCap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%) translateY(20px);opacity:0;z-index:2147483645;pointer-events:none;transition:.45s;
        background:rgba(30,20,18,.9);color:#fff;border-radius:16px;padding:12px 22px 13px;font:600 21px Inter,system-ui,sans-serif;max-width:1100px;text-align:center;box-shadow:0 12px 34px rgba(0,0,0,.35);border-left:5px solid #E8801E}
      #dvCap small{display:block;font:500 15px Inter,system-ui,sans-serif;color:#F3D3CC;margin-top:3px}
      #dvCap b{color:#F2B01E;margin-right:8px}
      #dvCard{position:fixed;inset:0;z-index:2147483644;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center;
        background:radial-gradient(900px 500px at 30% 10%,#8E2635 0%,transparent 60%),linear-gradient(160deg,#7A1F2B,#4A1019);color:#fff;transition:opacity .6s;font-family:Inter,system-ui,sans-serif}
      #dvCard .lg{width:96px;height:96px;border-radius:28px;background:linear-gradient(145deg,#F2B01E,#E8801E);color:#5A1520;display:grid;place-items:center;font:700 52px Mukta,serif;box-shadow:0 14px 34px rgba(0,0,0,.35)}
      #dvCard h1{font:800 52px 'Baloo 2',sans-serif;letter-spacing:.02em}
      #dvCard p{font-size:24px;color:#F3D3CC}
      #dvCard .chips{display:flex;gap:12px;margin-top:8px}#dvCard .chips span{background:rgba(255,255,255,.12);border-radius:999px;padding:8px 18px;font-size:18px;font-weight:600}`;
    root().appendChild(st);
    cur = document.createElement('div'); cur.id = 'dvCur';
    cur.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.9L4 19z" fill="#fff" stroke="#1E1715" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    cap = document.createElement('div'); cap.id = 'dvCap';
    root().appendChild(cur); root().appendChild(cap);
  }
  return {
    move(x, y) { ensure(); cur.style.transform = `translate(${x - 3}px,${y - 2}px)`; },
    ripple(x, y) { ensure(); const r = document.createElement('div'); r.className = 'dvRip'; r.style.left = x + 'px'; r.style.top = y + 'px'; root().appendChild(r); setTimeout(() => r.remove(), 700); },
    caption(step, title, sub) { ensure(); cap.innerHTML = title ? `${step ? `<b>${step}</b>` : ''}${title}${sub ? `<small>${sub}</small>` : ''}` : ''; cap.style.opacity = title ? 1 : 0; cap.style.transform = `translateX(-50%) translateY(${title ? 0 : 20}px)`; },
    card(html) { ensure(); if (!card || !card.isConnected) { card = document.createElement('div'); card.id = 'dvCard'; root().appendChild(card); }
      if (html) { card.innerHTML = html; card.style.opacity = 1; card.style.display = 'flex'; cur.style.opacity = 0; } else { card.style.opacity = 0; cur.style.opacity = 1; setTimeout(() => { card.style.display = 'none'; }, 650); } },
  };
})();
"""
CARD_IN = """<div class="lg">ॐ</div><h1>SRI SAI HOME NEEDS</h1><p>SHM Billing · billing software demo</p>
<div class="chips"><span>Fast bills</span><span>Saved records</span><span>Reports</span><span>GST returns</span></div>"""
CARD_OUT = """<div class="lg">ॐ</div><h1>SHM Billing</h1><p>Bill in seconds · every record safe · GST ready for your CA</p>
<div class="chips"><span>Laptop + phone</span><span>A4 + receipt printer</span><span>Owner + staff PINs</span></div>"""

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': W, 'height': H}, record_video_dir=TMP, record_video_size={'width': W, 'height': H}, accept_downloads=True)
    ctx.add_init_script(OVERLAY)
    pg = ctx.new_page(); t0 = time.time()
    ov = lambda js, *a: pg.evaluate(f'(a) => window.__ov.{js}(...a)', list(a))
    wait = pg.wait_for_timeout
    def cap(step, title, sub=''): ov('caption', step, title, sub)
    def point(sel, nth=0):
        loc = pg.locator(sel).nth(nth); loc.scroll_into_view_if_needed(); bb = loc.bounding_box()
        x, y = bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2; ov('move', x, y); wait(700); return loc, x, y
    def click(sel, nth=0, pause=500, then=None):   # then = caption shown right after the click (in sync with the new screen)
        loc, x, y = point(sel, nth); ov('ripple', x, y); wait(120); loc.click()
        if then: cap(*then)
        wait(pause)
    def type_in(sel, text, delay=110):
        click(sel, pause=150); pg.locator(sel).press_sequentially(text, delay=delay); wait(400)
    def scroll(sel, dy, steps=1, pause=1100):
        for _ in range(steps): pg.locator(sel).evaluate(f'e => e.scrollBy({{top: {dy}, behavior: "smooth"}})'); wait(pause)

    pg.goto(URL); pg.wait_for_selector('#pad'); pg.evaluate('document.fonts.ready')
    ov('card', CARD_IN); wait(3800); ov('card', ''); wait(700)

    cap('1', 'Login with your own PIN', 'Owner and staff each have a PIN · wrong PINs lock the device')
    for d in '482913': click(f'#pad button[data-k="{d}"]', pause=260)
    pg.wait_for_selector('.tile'); wait(900)

    cap('2', 'All your products with photos', 'Saved once, used forever · search, scan a barcode or pick a category')
    click('#v-newbill #cats .cat:has-text("Mattresses")', pause=1200); click('#v-newbill #cats .cat:has-text("Sofas")', pause=1100); click('#v-newbill #cats .cat', 0, pause=700)
    type_in('#pq', 'king'); wait(900); pg.fill('#pq', ''); pg.dispatch_event('#pq', 'input'); wait(600)

    cap('3', 'Tap to add · tap again to remove', 'Quantity only with − / + in the bill · total and amount in words update live')
    click('.tile:has-text("King Bed with Storage")', pause=700); click('.tile:has-text("Lifestyle Mattress")', pause=700); click('.tile:has-text("Accent Chair")', pause=800)
    click('.tile:has-text("Accent Chair")', pause=800)
    click('#items .li:has-text("Lifestyle Mattress") [data-d="1"]', pause=1200)

    cap('4', 'Returning customer fills in automatically', 'Type the phone number · GSTIN is optional (business customers)')
    type_in('#cphone', '9848012345', delay=120); wait(1500)

    cap('5', 'Paid by Cash or UPI → Print Bill', 'One press: the bill is saved and printed · number never repeats')
    click('.mode[data-m="Cash"]', pause=700); click('#save', pause=400); pg.wait_for_selector('#prev'); wait(1800)
    scroll('#mbox .mb', 260, 2, 1300); wait(600)

    cap('6', 'Same bill as a 3-inch receipt', 'A4 printer, receipt printer (USB / Bluetooth) or both')
    click('#vseg [data-p="rc"]', pause=2200); click('.mh .x', pause=900)

    click('#menu [data-v="bills"]', pause=1400, then=('7', 'Every bill is saved', 'Today, this month, any dates · search by number, name or phone · Excel download')); click('#bfilter [data-f="month"]', pause=1400)
    type_in('#bq', 'Ramesh', delay=120); wait(1400)
    click('#blist tr', 0, pause=400); pg.wait_for_selector('#prev'); wait(1800)
    cap('7', 'Open any old bill: reprint or PDF', 'Bills can never be edited · only the owner can cancel, with PIN + reason')
    wait(1800); click('.mh .x', pause=700)

    click('#menu [data-v="reports"]', pause=400, then=('8', 'Reports and analytics', 'Sales vs previous period · best day · busiest time · Cash vs UPI')); pg.wait_for_selector('#trend svg'); wait(2400)
    cap('8', 'Categories, top products, top customers', 'And sales by owner and staff')
    scroll('#v-reports .page', 330, 3, 1500); wait(500)

    click('#menu [data-v="gst"]', pause=400, then=('9', 'GST Returns: your filing calendar', 'Each quarter: sales, tax to pay, due date, status · "Next to file" shows what is due')); pg.wait_for_selector('.gqc'); wait(2800)
    scroll('#v-gst .page', 300, 2, 1500)
    pg.locator('#v-gst .page').evaluate('e => e.scrollTo({top: 0, behavior: "smooth"})'); wait(700)
    click('#gtabs [data-t="cmp08"]', pause=2200, then=('10', 'CMP-08 ready, like the government form', 'Copy the numbers on gst.gov.in, pay, file')); scroll('#v-gst .page', 300, 2, 1400)
    cap('10', 'Then press "Mark as filed" and type the ARN', 'The quarter turns green on the calendar')
    click('#gFile', pause=2800); click('.mh .x', pause=700)
    pg.locator('#v-gst .page').evaluate('e => e.scrollTo({top: 0, behavior: "smooth"})'); wait(600)
    click('#gtabs [data-t="gstr4"]', pause=1800, then=('11', 'GSTR-4 yearly return, prepared automatically', 'Tables 4, 5, 6 and 8 from your bills and purchases')); scroll('#v-gst .page', 380, 2, 1400)
    pg.locator('#v-gst .page').evaluate('e => e.scrollTo({top: 0, behavior: "smooth"})'); wait(600)
    click('#gtabs [data-t="purchases"]', pause=1800, then=('12', 'Purchases from suppliers', 'Same state CGST + SGST or other state IGST · reverse charge')); click('#gAddP', pause=2000); click('.mh .x', pause=700)
    cap('13', 'One click: CA pack for your accountant', 'Excel with 7 sheets, or JSON')
    with pg.expect_download(): click('#gxls', pause=400)
    wait(2600)

    click('#menu [data-v="settings"]', pause=400, then=('14', 'Settings: set once', 'Shop details · bill numbers · printers · owner and staff PINs · backup')); pg.wait_for_selector('#s_shop_name'); wait(1800); scroll('#v-settings .page', 380, 1, 1700)
    cap('', '', ''); wait(500)
    ov('card', CARD_OUT); wait(4200)
    vpath = pg.video.path(); ctx.close(); b.close()

src = vpath; out = os.path.join(ROOT, 'SHM-Billing-Demo.mp4')
dur = float(subprocess.run([FFMPEG.replace('ffmpeg.exe', 'ffprobe.exe') if FFMPEG.endswith('.exe') else 'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip() or 0)
vf = f"fade=t=in:st=0:d=0.6,fade=t=out:st={max(0, dur - 1.0):.2f}:d=0.9,format=yuv420p"
r = subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', src, '-vf', vf, '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-r', '30', '-movflags', '+faststart', out], capture_output=True, text=True)
print(r.stderr[-400:] if r.returncode else f'video: {out}  ({dur:.0f} s, {os.path.getsize(out) / 1e6:.1f} MB)')
