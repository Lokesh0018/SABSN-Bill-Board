"""LOCAL ONLY. Wipes all test data (attack-test bills, test products, old staff logins) and loads a clean demo:
14 shop products with photos + ~18 normal bills over the last month (owner-only app).
Run after the test suites, before showing the app:  python tests/reset_demo.py
Owner PIN stays 482913."""
import os, glob, random, secrets, subprocess, sys, datetime, requests
import shmlic  # v2: device with the test shop license + per-shop tables
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'http://127.0.0.1:8090/'
MYSQL = [r'C:\xampp\mysql\bin\mysql.exe', '-h127.0.0.1', '-P3317', '-uroot', '-pdevroot', '--default-character-set=utf8mb4', 'shm_billing']
def sql(q):  # sent through stdin as UTF-8 (Windows command-line arguments would mangle ·, –)
    r = subprocess.run(MYSQL, input=q, capture_output=True, encoding='utf-8')
    if r.returncode: sys.exit('SQL failed: ' + r.stderr)

print('1. wiping test data')
sql("""SET FOREIGN_KEY_CHECKS=0;
TRUNCATE bill_items; TRUNCATE bills; TRUNCATE customers; TRUNCATE dues_payments; TRUNCATE products; TRUNCATE audit_log; TRUNCATE login_attempts; TRUNCATE purchases; TRUNCATE gst_filings;
DELETE FROM users WHERE role='staff'; ALTER TABLE users AUTO_INCREMENT=2;
SET FOREIGN_KEY_CHECKS=1;
UPDATE settings SET bill_gst_on=0, bill_gst_rate=18.00, bill_gst_mode='add', shop_name='SRI SAI HOME NEEDS', tagline='Furniture · Mattresses · Home Needs', bill_header='|| OM SAI ||',
  address='D.No. 6-107/1C, Chandrampalem Junction, Madhurawada, Visakhapatnam – 530 048', phone1='83416 51860', phone2='97014 97974',
  gstin='37GOVPK7007G1ZF', jurisdiction='Visakhapatnam',
  terms='Goods once sold will not be taken back or exchanged.\\nOur responsibility ceases once the goods leave our premises.',
  next_bill_no=1, print_mode='a4', gst_scheme='composition', comp_rate=1.00 WHERE id=1;
DELETE FROM shop_devices WHERE shop_id=1; UPDATE users SET phone='8341651860', login_ver=0 WHERE role='owner'; DELETE FROM payments WHERE shop_id=1; DELETE FROM kv WHERE k='plan_req_1';
UPDATE shops SET plan='advanced', status='active', valid_till=CURDATE() + INTERVAL 30 DAY, pin_reset=0, extra_devices=500, owner_phone='8341651860' WHERE id=1;""")
for f in glob.glob(os.path.join(ROOT, 'server', 'uploads', 'products', 's1', '*.jpg')): os.remove(f)

print('2. adding the 14 shop products with photos')
r = subprocess.run([sys.executable, os.path.join(ROOT, 'tests', 'seed_demo.py')], capture_output=True, text=True)
if r.returncode: sys.exit('seed failed: ' + r.stdout + r.stderr)

print('3. making demo bills')
s = requests.Session(); api = URL + 'api/index.php'
c = s.get(api, params={'r': 'auth/me'}).json()['csrf']
c = s.post(api, params={'r': 'auth/login'}, json=shmlic.login_body('482913'), headers={'X-CSRF-Token': c}).json()['csrf']; H = {'X-CSRF-Token': c}
P = {p['name']: p['id'] for p in s.get(api, params={'r': 'products'}).json()['products']}
PRICE = {p['name']: p['price'] for p in s.get(api, params={'r': 'products'}).json()['products']}   # usual price: the owner types it on every bill (v2.2)
BILLS = [  # name, phone, gstin, paid, [(product, qty)]
    ('Ramesh Kumar', '9848012345', '', 'UPI', [('King Bed with Storage', 1), ('Lifestyle Mattress', 1)]),
    ('Lakshmi Devi', '9701234560', '', 'Cash', [('3-Seater Sofa', 1), ('Centre Table', 1)]),
    ('Srinivas Rao', '9849123456', '', 'UPI', [('6-Seater Dining', 1)]),
    ('Hotel Sai Residency', '9866012345', '37ABCDE1234F1Z5', 'UPI', [('Teak Double Cot', 4), ('Mattress King', 4), ('Memory Foam Pillow', 8)]),
    ('Padma', '9440123456', '', 'Cash', [('Memory Foam Pillow', 2)]),
    ('Venkatesh', '9490012345', '', 'Cash', [('Wardrobe 3-door', 1)]),
    ('Anil Varma', '9959012345', '', 'UPI', [('Velvet Sofa', 1), ('Accent Chair', 2)]),
    ('Sunitha', '9177012345', '', 'Cash', [('Café Chair', 6), ('Centre Table', 1)]),
    ('K. Prasad', '9848098765', '', 'UPI', [('Lifestyle Mattress', 2)]),
    ('Cash customer', '', '', 'Cash', [('Wall Shelf', 1)]),
    ('Swathi', '9390012345', '', 'UPI', [('Lounge Chair', 1)]),
    ('Ramesh Kumar', '9848012345', '', 'Cash', [('Memory Foam Pillow', 2)]),
    ('Naveen', '9010012345', '', 'UPI', [('Teak Double Cot', 1), ('Lifestyle Mattress', 1)]),
    ('Bhavani', '9963012345', '', 'Cash', [('Accent Chair', 1)]),
    ('Rajesh', '9603012345', '', 'UPI', [('Mattress King', 1), ('Memory Foam Pillow', 2)]),
    ('Kavya', '9989012345', '', 'Cash', [('Wall Shelf', 2), ('Café Chair', 2)]),
    ('Mohan', '9246012345', '', 'UPI', [('3-Seater Sofa', 1)]),
    ('Lakshmi Devi', '9701234560', '', 'UPI', [('Wardrobe 3-door', 1)]),
    ('Hotel Sai Residency', '9866012345', '37ABCDE1234F1Z5', 'UPI', [('6-Seater Dining', 2), ('Centre Table', 2)]),
]
# extra everyday bills so the whole financial year (April → today) has sales
random.seed(11)
NAMES = ['Srinivas Rao', 'Padma', 'Venkatesh', 'Anil Varma', 'Sunitha', 'K. Prasad', 'Swathi', 'Naveen', 'Bhavani', 'Rajesh', 'Kavya', 'Mohan', 'Durga', 'Ganesh', 'Lakshmi Devi', 'Ravi Teja']
PH = {n: '9' + str(100000000 + abs(hash(n)) % 899999999) for n in NAMES}
EXTRA = [(n, PH[n] if random.random() > .15 else '', '', random.choice(['UPI', 'UPI', 'Cash']),
          random.sample(list(P), random.choice([1, 1, 2]))) for n in [random.choice(NAMES) for _ in range(26)]]
EXTRA = [(n, ph if n != 'Cash customer' else '', g, pb, [(it, random.choice([1, 1, 2])) for it in items]) for n, ph, g, pb, items in EXTRA]
ALL = EXTRA + BILLS   # the hand-written bills are the most recent ones
ids = []
for k, (name, phone, gst, paid, items) in enumerate(ALL):
    if name == 'Cash customer': name = 'Walk-in Customer'
    phone = phone or ('98' + str(10000000 + sum(map(ord, name)) * 7919 % 89999999))   # every bill has a name + mobile (v2.2)
    r = s.post(api, params={'r': 'bills'}, headers=H, json={'ref': secrets.token_hex(16), 'name': name, 'phone': phone, 'gstin': gst,
               'paid_by': paid, 'items': [{'id': P[n], 'qty': q, 'rate': PRICE[n]} for n, q in items]})
    r.raise_for_status(); ids.append(r.json()['bill']['id'])
s.post(api, params={'r': 'bills/cancel'}, headers=H, json={'id': ids[len(EXTRA) + 13], 'password': '482913', 'reason': 'Customer changed colour choice'}).raise_for_status()

# spread: extra bills from 1 April to ~5 weeks ago, hand-written ones over the last 5 weeks, last 4 today (bill No. order = date order)
today = datetime.date.today(); fy0 = datetime.date(today.year if today.month >= 4 else today.year - 1, 4, 3); n = len(ids)
span = max(1, (today - fy0).days - 36)
days_ago = sorted([(today - fy0).days - random.randint(0, span) for _ in range(len(EXTRA))], reverse=True)
days_ago += sorted([random.randint(1, 34) for _ in range(len(BILLS) - 4)], reverse=True) + [0] * 4
for i, (bid, ago) in enumerate(zip(ids, days_ago)):
    d = today - datetime.timedelta(days=ago); t = f'{10 + (i * 37) % 10:02d}:{(i * 13) % 60:02d}:00'
    sql(f"UPDATE bills SET bill_date='{d}', bill_time='{t}', created_at='{d} {t}', cancelled_at=IF(status='cancelled','{d} {t}',NULL) WHERE id={bid}")

print('4. purchases + GST filing history')
fy = f'{fy0.year}-{(fy0.year + 1) % 100:02d}'
PUR = [  # date offset from 1 April, supplier, gstin, invoice, taxable, cgst, sgst, igst, rcm, note
    (8, 'Kurlon Enterprises', '37AAKCK4521M1Z2', 'KE/26-27/0142', 180000, 16200, 16200, 0, False, '12 mattresses'),
    (21, 'Sri Venkateswara Timbers', '37BXZPS8874K1Z9', 'SVT-0981', 95000, 8550, 8550, 0, False, 'Teak wood planks'),
    (47, 'Godrej Interio (Bengaluru)', '29AAACG1395D1ZW', 'GI-KA-55120', 210000, 0, 0, 37800, False, 'Wardrobes x6'),
    (63, 'Local carpenter - Ramana', '', 'RM-17', 28000, 0, 0, 0, False, 'Polishing + repairs'),
    (88, 'Sleepwell Distributors', '37AACCS1199R1Z4', 'SW-VSKP-3321', 142000, 12780, 12780, 0, False, '20 pillows, 8 mattresses'),
    (101, 'Navata Road Transport', '37AABCN2210A1ZQ', 'NRT-88123', 12000, 300, 300, 0, True, 'Freight (GTA, reverse charge)'),
    (140, 'Kurlon Enterprises', '37AAKCK4521M1Z2', 'KE/26-27/0388', 165000, 14850, 14850, 0, False, '10 mattresses'),
    (168, 'Durian Furniture (Hyderabad)', '36AAACD7841H1Z6', 'DF-TS-7712', 120000, 0, 0, 21600, False, 'Sofa sets x3'),
]
for off, sup, g, inv, tx, c, sg, ig, rcm, note in PUR:
    d = fy0 + datetime.timedelta(days=off - 2)
    if d >= today: continue
    s.post(api, params={'r': 'purchases/save'}, headers=H, json={'date': str(d), 'supplier': sup, 'gstin': g, 'inv_no': inv, 'taxable': tx,
           'cgst': c, 'sgst': sg, 'igst': ig, 'rcm': rcm, 'note': note}).raise_for_status()
ov = s.get(api, params={'r': 'gst/overview', 'fy': fy}).json()
for x in ov['quarters']:
    if x['status'] == 'overdue' or (x['to'] < str(today) and x['due'] < str(today)):   # quarters whose due date has passed were filed on time
        filed = datetime.date.fromisoformat(x['due']) - datetime.timedelta(days=3)
        s.post(api, params={'r': 'gst/filed'}, headers=H, json={'form': 'CMP-08', 'period': x['period'], 'filed_on': str(filed),
               'arn': f"AA37{filed.strftime('%m%y')}{random.randint(1000000, 9999999)}X", 'amount_paid': f"{x['payable']['total'] / 100:.2f}"}).raise_for_status()
sql("TRUNCATE audit_log; TRUNCATE login_attempts")
print(f'done: 14 products, {n} bills (1 cancelled), {len(PUR)} purchases, login 8341651860 + password 482913 (one shared login)')
