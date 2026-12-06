# SHM Billing Software — design brief (5 styles)

Client: **SRI SAI HOME NEEDS**, a furniture & mattress shop. Product name: **SHM Billing** (by SHM Technologies).
This is a NEW product. It must **not** look like the earlier "Billora"/"TeakBill" designs (no terracotta sidebar + photo-grid + right bill panel clone) and not like any "paper ledger" UI.

## The shop (use these exact details)
- SRI SAI HOME NEEDS · "Om Sai" · D.No.6-107/1C, Chandrampalem Junction, Madhurawada, Visakhapatnam – 530 048
- Cell: 83416 51860, 97014 97974 · Composition GSTIN: 37GOVPK7007G1ZF
- **Composition dealer** → bills are a **"BILL OF SUPPLY"** (no GST added on the bill).
- Their paper bill has: M/s (customer), phone, GSTIN, Sl.No., Date, **Vehicle No.**, Particulars, HSN code, Qty, Rate, Total value, amount in words, terms, customer signature, authorised signature.

## Demo data (same everywhere)
- Logged in: Owner. Next bill **Sl.No. 225** (last paper bill was 224).
- Current bill: customer **Avala Satya**, 93928 91793 · Vehicle No. AP 31 TX 4521
  - Lifestyle Orthopaedic Mattress 72×60×6" (Queen) — HSN 9404 — 1 × ₹19,458 = ₹19,458 (img/mattress-white.jpg)
  - Pillow (Memory foam) — HSN 9404 — 2 × ₹850 = ₹1,700
  - Total ₹21,158 · Paid ₹15,000 (UPI) · Balance ₹6,158
- Product catalogue examples (saved once, used for lifetime): Lifestyle Mattress Queen ₹19,458 (mattress-white), Mattress King 78×72 ₹23,900 (mattress-grey), Teak Double Cot ₹32,500 (bed-cot), King Bed with storage ₹48,000 (bed-king), 3-Seater Sofa ₹38,500 (sofa-tan), Velvet Sofa ₹34,900 (sofa-green), 6-Seater Dining ₹52,000 (dining), Wardrobe 3-door ₹27,500 (wardrobe), Accent Chair ₹8,900 (chair-mustard), Lounge Chair ₹11,500 (armchair), Centre Table ₹6,900 (table-round), Plastic/Café Chair ₹1,450 (chair-black), Wall Shelf ₹3,200 (wall-shelf).
- Today: Sales ₹1,84,300 (7 bills) · Collected ₹1,52,000 · Balance to collect ₹86,400 (9 customers) · Products 146.

## Screen to design: the main "New Bill" screen (1440×900, no page scroll)
Must clearly show: menu with **Home, New Bill, Bills, Products, Customers, Reports, Settings**; product search/scan; adding items; the bill being built (Particulars, HSN, Qty, Rate, Amount); customer name + phone (+ optional GSTIN, Vehicle No.); total, paid, balance, payment mode (Cash/UPI/Card); big **Save & Print** button. Keep it **simple** — the owner is not technical. Indian ₹ format.

## Rules
- Self-contained HTML, inline CSS, inline SVG icons (no emoji icons), photos from ./img/. Google Fonts allowed.
- Readable text ≥ 13px, big touch targets.
- Screenshot: `"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --hide-scrollbars --virtual-time-budget=4000 --screenshot="C:/Users/lavet/Desktop/SHM Billing Software/designs/<name>.png" --window-size=1440,900 "file:///C:/Users/lavet/Desktop/SHM%20Billing%20Software/designs/<name>.html"` then Read the PNG and fix anything cut off, overlapping or ugly. Iterate until it looks like a top-tier product.
- Only create your own two files (<name>.html, <name>.png). Never touch the folder "Desktop/Furniture POS".
