/* Shared sample data for the 5 A4 bill designs. Open any design with ?long=1 to see an 18-product bill. */
const SHOP = {
  name: 'SRI SAI HOME NEEDS', trade: 'Furniture · Mattresses · Home Needs',
  address: 'D.No. 6-107/1C, Chandrampalem Junction, Madhurawada, Visakhapatnam – 530 048',
  addr1: 'D.No. 6-107/1C, Chandrampalem Junction', addr2: 'Madhurawada, Visakhapatnam – 530 048',
  phones: '83416 51860 · 97014 97974', gstin: '37GOVPK7007G1ZF', jurisdiction: 'Visakhapatnam',
  comp: 'Composition taxable person, not eligible to collect tax on supplies',
  terms: ['Goods once sold will not be taken back or exchanged.', 'Our responsibility ceases once the goods leave our premises.'],
};
const SHORT = {
  no: 18, date: '07-10-2026', time: '19:41', paid: 'UPI',
  customer: { name: 'Ramesh Kumar', phone: '98480 12345', gstin: '37ABCDE1234F1Z5' },
  items: [
    { name: 'King Bed with Storage', details: 'Hydraulic lift', hsn: '9403', qty: 1, rate: 48000 },
    { name: 'Teak Double Cot', details: 'With headboard · 6×5 ft', hsn: '9403', qty: 2, rate: 32500 },
    { name: 'Accent Chair', details: 'Mustard velvet', hsn: '9401', qty: 1, rate: 8900 },
  ],
};
const P = [['Lifestyle Mattress', 'Queen · 72×60×6"', '9404', 19458], ['Mattress King', 'Memory foam · 78×72×8"', '9404', 23900],
  ['Memory Foam Pillow', 'Standard size', '9404', 850], ['Teak Double Cot', 'With headboard · 6×5 ft', '9403', 32500],
  ['King Bed with Storage', 'Hydraulic lift', '9403', 48000], ['3-Seater Sofa', 'Tan leatherette · teak frame', '9401', 38500],
  ['Velvet Sofa', 'Emerald · 3-seater', '9401', 34900], ['6-Seater Dining', 'Sheesham · cushioned chairs', '9403', 52000],
  ['Wardrobe 3-door', 'Engineered wood · mirror', '9403', 27500], ['Accent Chair', 'Mustard velvet', '9401', 8900],
  ['Lounge Chair', 'Sunflower fabric', '9401', 11500], ['Centre Table', 'Oak top · 32" round', '9403', 6900],
  ['Café Chair', 'Black · plastic', '9401', 1450], ['Wall Shelf', 'Floating · 3 tier', '9403', 3200]];
const LONG = {
  no: 19, date: '07-10-2026', time: '20:05', paid: 'Cash',
  customer: { name: 'Hotel Sai Residency', phone: '98660 12345', gstin: '37ABCDE1234F1Z5' },
  items: Array.from({ length: 18 }, (_, i) => { const p = P[i % P.length]; return { name: p[0], details: p[1], hsn: p[2], qty: (i % 4) + 1, rate: p[3] }; }),
};
const BILL = new URLSearchParams(location.search).has('long') ? LONG : SHORT;
BILL.items.forEach(it => { it.amount = it.qty * it.rate; });
BILL.total = BILL.items.reduce((a, it) => a + it.amount, 0);
BILL.pcs = BILL.items.reduce((a, it) => a + it.qty, 0);

const inr = n => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr0 = n => n.toLocaleString('en-IN');
function words(n) {
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const t = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = x => x < 20 ? a[x] : t[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
  const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + two(x % 100);
  const parts = []; const cr = Math.floor(n / 1e7), lk = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1e3) % 100, rest = n % 1000;
  if (cr) parts.push(three(cr) + ' Crore'); if (lk) parts.push(two(lk) + ' Lakh'); if (th) parts.push(two(th) + ' Thousand'); if (rest) parts.push(three(rest));
  return 'Rupees ' + (parts.join(' ') || 'Zero') + ' Only';
}
const rows = fn => BILL.items.map((it, i) => fn(it, i + 1)).join('');
const h = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
