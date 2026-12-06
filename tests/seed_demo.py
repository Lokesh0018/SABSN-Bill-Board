"""Adds the shop's sample products (with photos) through the real API. Local testing only.
Usage: python tests/seed_demo.py [owner_pin]"""
import os, sys, requests
import shmlic  # v2: device with the test shop license + per-shop tables
BASE = 'http://127.0.0.1:8090/api/'
PIN = sys.argv[1] if len(sys.argv) > 1 else '482913'
IMG = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'designs', 'img')
P = [
    ('Lifestyle Mattress', 'Queen · 72×60×6"', 'Mattresses', 19458, '9404', '8901234500011', 'mattress-white'),
    ('Mattress King', 'Memory foam · 78×72×8"', 'Mattresses', 23900, '9404', '8901234500028', 'mattress-grey'),
    ('Memory Foam Pillow', 'Standard size', 'Mattresses', 850, '9404', '8901234500035', 'bed-queen'),
    ('Teak Double Cot', 'With headboard · 6×5 ft', 'Beds & Cots', 32500, '9403', '', 'bed-cot'),
    ('King Bed with Storage', 'Hydraulic lift', 'Beds & Cots', 48000, '9403', '', 'bed-king'),
    ('3-Seater Sofa', 'Tan leatherette · teak frame', 'Sofas', 38500, '9401', '', 'sofa-tan'),
    ('Velvet Sofa', 'Emerald · 3-seater', 'Sofas', 34900, '9401', '', 'sofa-green'),
    ('6-Seater Dining', 'Sheesham · cushioned chairs', 'Dining', 52000, '9403', '', 'dining'),
    ('Wardrobe 3-door', 'Engineered wood · mirror', 'Wardrobes', 27500, '9403', '', 'wardrobe'),
    ('Accent Chair', 'Mustard velvet', 'Chairs', 8900, '9401', '', 'chair-mustard'),
    ('Lounge Chair', 'Sunflower fabric', 'Chairs', 11500, '9401', '', 'armchair'),
    ('Centre Table', 'Oak top · 32" round', 'Chairs', 6900, '9403', '', 'table-round'),
    ('Café Chair', 'Black · plastic', 'Chairs', 1450, '9401', '8901234500127', 'chair-black'),
    ('Wall Shelf', 'Floating · 3 tier', 'Wardrobes', 3200, '9403', '', 'wall-shelf'),
]
s = requests.Session()
csrf = s.get(BASE, params={'r': 'auth/me'}).json()['csrf']
r = s.post(BASE, params={'r': 'auth/login'}, json=shmlic.login_body(PIN), headers={'X-CSRF-Token': csrf}).json()
csrf = r['csrf']; H = {'X-CSRF-Token': csrf}
have = {p['name']: p['id'] for p in s.get(BASE, params={'r': 'products', 'all': '1'}).json()['products']}
for name, det, cat, price, hsn, bc, img in P:
    pid = have.get(name)
    d = s.post(BASE, params={'r': 'products/save'}, json={'id': pid, 'name': name, 'details': '', 'category': cat, 'price': price, 'hsn': hsn, 'barcode': bc}, headers=H).json()
    pid = d['product']['id']
    with open(os.path.join(IMG, img + '.jpg'), 'rb') as f:
        up = s.post(BASE, params={'r': 'products/photo'}, data={'id': pid}, files={'file': (img + '.jpg', f, 'image/jpeg')}, headers=H).json()
    print(pid, name, up.get('photo') or up)
