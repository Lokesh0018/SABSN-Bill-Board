"""
Test helper for SHM Billing v2 (license keys + one table set per shop). LOCAL TEST SERVER ONLY.

`import shmlic` at the top of a test file:
  * every requests.Session() and every Playwright page already carries an activated device of the test shop
    (as if the license key was typed on that device), so the old tests run unchanged;
  * SQL the tests send to the local MariaDB is pointed at the test shop's tables (bills -> s1_bills, …).
Use shmlic.raw_session() for a device WITHOUT a license, shmlic.new_device(session) for a fresh device.
"""
import os, re, subprocess, requests

BASE = os.environ.get('SHM_URL', 'http://127.0.0.1:8090/')
API = BASE + 'api/index.php'
KEY = os.environ.get('SHM_KEY', 'SHM-TEST-SHPX-2345')
SHOP = int(os.environ.get('SHM_SHOP', '1'))
COOKIE = 'shm_dev'
PHONE = os.environ.get('SHM_PHONE', '8341651860')   # test shop owner login: this mobile + the old PIN value as password
def login_body(password, phone=None): return {'phone': phone or PHONE, 'password': password}
def ui_login(pg, password, phone=None, wait=True):
    pg.wait_for_selector('#lpass'); pg.fill('#lphone', phone or PHONE); pg.fill('#lpass', password); pg.click('#lsub')
    if wait: pg.wait_for_selector('#app:not(.hide)')
TABLES = ['settings', 'users', 'login_attempts', 'products', 'customers', 'bills', 'bill_items', 'purchases', 'gst_filings', 'audit_log', 'dues_payments']
_T = re.compile(r'\b(FROM|INTO|UPDATE|JOIN|TABLE|TRUNCATE)(\s+)`?(' + '|'.join(TABLES) + r')`?\b', re.I)

def fix_sql(q, shop=None):
    return _T.sub(lambda m: f'{m.group(1)}{m.group(2)}s{shop or SHOP}_{m.group(3)}', q)

_run = subprocess.run
def _run_fixed(args, *a, **kw):
    if isinstance(args, list) and args and 'mysql' in str(args[0]).lower():
        args = [fix_sql(x) if i and isinstance(x, str) and re.search(r'\b(SELECT|UPDATE|INSERT|DELETE|TRUNCATE)\b', x, re.I) else x for i, x in enumerate(args)]
        if isinstance(kw.get('input'), str): kw['input'] = fix_sql(kw['input'])
    return _run(args, *a, **kw)
subprocess.run = _run_fixed

_Session_init = requests.Session.__init__
def raw_session():
    s = requests.Session.__new__(requests.Session); _Session_init(s); return s

def new_device(s=None, key=KEY, install=None):
    """Types the license key on a (new) device. Returns the device cookie value."""
    s = s or raw_session()
    c = s.get(API, params={'r': 'auth/me'}).json()['csrf']
    body = {'key': key}
    if install: body['install'] = install
    r = s.post(API, params={'r': 'license/activate'}, json=body, headers={'X-CSRF-Token': c})
    if r.status_code != 200: raise RuntimeError(f'license/activate failed: {r.status_code} {r.text[:200]}')
    return s.cookies.get(COOKIE)

_shared = None
def shared():
    global _shared
    if not _shared: _shared = new_device()
    return _shared

def _patched_init(self, *a, **kw):
    _Session_init(self, *a, **kw)
    self.cookies.set(COOKIE, shared())
requests.Session.__init__ = _patched_init

# v2.7: every bill needs the shop's Sl. No. (typed by the owner). Test bills that don't set one get a unique one.
_Session_post = requests.Session.post
_sl = [0]
def _post_with_slno(self, url, *a, **kw):
    p, js = kw.get('params') or {}, kw.get('json')
    if isinstance(p, dict) and p.get('r') in ('bills', 'bills/custom') and isinstance(js, dict) and 'items' in js and 'sl_no' not in js:
        try: nxt = str(self.get(url, params={'r': 'auth/me'}).json()['settings']['next_bill_no'])   # same number the shop would give it
        except Exception: _sl[0] += 1; nxt = f'T{os.getpid() % 10000}-{_sl[0]}'
        kw['json'] = {**js, 'sl_no': nxt}
    return _Session_post(self, url, *a, **kw)
requests.Session.post = _post_with_slno

def cookie_for_browser(token=None):
    return [{'name': COOKIE, 'value': token or shared(), 'url': BASE.rstrip('/'), 'httpOnly': True, 'sameSite': 'Strict'}]

try:   # Playwright: every new context / page starts with the device cookie
    from playwright.sync_api._generated import Browser
    _nc, _np = Browser.new_context, Browser.new_page
    def _new_context(self, *a, **kw):
        ctx = _nc(self, *a, **kw); ctx.add_cookies(cookie_for_browser()); return ctx
    def _new_page(self, *a, **kw):
        pg = _np(self, *a, **kw); pg.context.add_cookies(cookie_for_browser()); return pg
    Browser.new_context, Browser.new_page = _new_context, _new_page
except Exception:
    pass


def fill_bill(pg, name='Test Customer', phone='9876543210', price=None):
    """v2.2: every item needs a typed price and every bill a customer name + mobile (like the owner types them).
    Fills only empty boxes. price=None → each product's usual price (or 100 when it has none)."""
    pg.evaluate("""async ([name, phone, price]) => {
      const d = await (await fetch('api/index.php?r=products&all=1', { credentials: 'same-origin' })).json();
      const P = Object.fromEntries((d.products || []).map(p => [p.id, p.price]));
      const fire = el => el.dispatchEvent(new Event('input', { bubbles: true }));
      for (const i of document.querySelectorAll('#items .lprice')) if (!i.value) { i.value = String(price ?? (P[+i.dataset.p] || 100)); fire(i); }
      const sl = document.querySelector('#cslno');
      if (sl && !sl.value.trim()) { const me = await (await fetch('api/index.php?r=auth/me', { credentials: 'same-origin' })).json(); sl.value = String(me.settings.next_bill_no); fire(sl); }
      const n = document.querySelector('#cname'), ph = document.querySelector('#cphone');
      if (n && !n.value.trim() && name) { n.value = name; fire(n); }
      if (ph && !ph.value.trim() && phone) { ph.value = phone; fire(ph); }
      const s = document.querySelector('#csug'); if (s) s.classList.add('hide');
    }""", [name, phone, price])
    pg.wait_for_timeout(150)


def bill_items(items, prices=None):
    """API bodies: [{'id', 'qty'}] → adds 'rate' (the price typed on the bill)."""
    return [{**it, 'rate': it.get('rate', (prices or {}).get(it['id'], 100))} for it in items]


def fill_slno(pg):
    """Types the Sl. No. on New Bill (the shop's next number) when the box is empty."""
    pg.evaluate("""async () => { const sl = document.querySelector('#cslno'); if (!sl || sl.value.trim()) return;
      const me = await (await fetch('api/index.php?r=auth/me', { credentials: 'same-origin' })).json();
      sl.value = String(me.settings.next_bill_no); sl.dispatchEvent(new Event('input', { bubbles: true })); }""")
    pg.wait_for_timeout(100)
