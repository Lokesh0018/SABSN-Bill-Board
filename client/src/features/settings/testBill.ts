import type { Bill, Product, Settings } from '@/types/api';
import { gstCalc } from '@/lib/gst';
import { today } from '@/lib/format';

/** A sample bill that follows the current GST setting, so the test print shows what customers get. */
export function makeTestBill(settings: Settings, products: Product[]): Bill {
  const ps = products.filter(p => p.active && p.price > 0).slice(0, 2);
  const items = ps.length
    ? ps.map((p, i) => ({ name: p.name, hsn: p.hsn, qty: i + 1, rate: p.price, amount: p.price * (i + 1) }))
    : [{ name: 'Sample item', hsn: '', qty: 1, rate: 19458, amount: 19458 }, { name: 'Second item', hsn: '', qty: 2, rate: 850, amount: 1700 }];
  const g = gstCalc(settings, items.map(l => l.amount));
  return {
    id: 0, bill_no: 'TEST', date: today(), time: '', customer: { name: 'Test Customer', phone: '9000000000', gstin: '' },
    total: g.total, items_count: items.reduce((a, l) => a + l.qty, 0), paid_by: 'Cash', status: 'ok', items,
    gst: { mode: g.mode, rate: g.mode === 'none' ? 0 : g.rate, taxable: g.taxable, cgst: g.cgst, sgst: g.sgst, igst: g.igst, tax: g.tax, round_off: g.round_off },
  };
}
