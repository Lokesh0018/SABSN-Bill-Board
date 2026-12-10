import type { Bill, BillGst, GstMode, Settings } from '@/types/api';
import { pct } from './format';

export type ShopGstScheme = 'none' | 'composition' | 'regular';

/** No GSTIN → plain BILL · composition → Bill of Supply · regular → can add GST (Tax Invoice). */
export const gstScheme = (s: Partial<Settings>): ShopGstScheme =>
  !s.gstin ? 'none' : s.gst_scheme === 'regular' ? 'regular' : 'composition';

export interface GstTotals extends BillGst {
  inter: boolean;
  total: number;
}

/**
 * GST on bills: the same maths as the server (bills.php bill_gst), so the live total
 * on screen always equals the saved bill. Works in paise to avoid rounding drift.
 */
export function gstCalc(s: Partial<Settings>, amounts: number[], customerGstin = ''): GstTotals {
  const rate = Number(s.bill_gst_rate) || 0;
  const mode: GstMode = s.bill_gst_on && rate > 0 ? (s.bill_gst_mode as GstMode) || 'add' : 'none';
  const shop = String(s.gstin || '');
  const inter = /^\d{2}/.test(customerGstin) && shop.length === 15 && customerGstin.slice(0, 2) !== shop.slice(0, 2);
  let taxable = 0;
  let tax = 0;
  for (const a of amounts.map(x => Math.round(x * 100))) {
    const lt = mode === 'incl' ? Math.round((a * 100) / (100 + rate)) : a;
    const lx = mode === 'add' ? Math.round((a * rate) / 100) : mode === 'incl' ? a - lt : 0;
    taxable += lt;
    tax += lx;
  }
  const igst = inter ? tax : 0;
  const cgst = inter ? 0 : Math.floor(tax / 2);
  const sgst = inter ? 0 : tax - cgst;
  const gross = taxable + tax;
  const total = mode === 'add' ? Math.round(gross / 100) * 100 : gross;
  return {
    mode, rate, inter,
    taxable: taxable / 100, cgst: cgst / 100, sgst: sgst / 100, igst: igst / 100, tax: tax / 100,
    round_off: (total - gross) / 100, total: total / 100,
  };
}

export const isTaxBill = (b: Pick<Bill, 'gst'>) => !!(b.gst && b.gst.mode && b.gst.mode !== 'none');

export const billTitle = (b: Pick<Bill, 'gst'>, s: Partial<Settings>) =>
  isTaxBill(b) ? 'TAX INVOICE' : gstScheme(s) === 'none' ? 'BILL' : 'BILL OF SUPPLY';

/** GST lines for receipts, the A4 bill and the receipt printer: [label, amount] */
export function gstRows(b: Pick<Bill, 'gst' | 'total'>): [string, number][] {
  // bill totals in reading order: the amount (before GST), then GST with its % when the bill has GST; TOTAL follows on the bill
  if (!isTaxBill(b) || !b.gst) return [['Amount', b.total]];
  const g = b.gst;
  const rows: [string, number][] = [['Amount', g.taxable], [`GST ${pct(g.rate)}%${g.igst ? ' (IGST)' : ''}`, g.tax ?? (g.cgst + g.sgst + g.igst)]];
  if (g.round_off) rows.push(['Round off', g.round_off]);
  return rows;
}

/** "ON · 18% (added on top)" */
export function gstStateText(s: Partial<Settings>) {
  const on = !!s.bill_gst_on && Number(s.bill_gst_rate) > 0;
  if (!on) return { on, text: 'OFF' };
  return { on, text: `ON · ${pct(Number(s.bill_gst_rate))}%${s.bill_gst_mode === 'incl' ? ' (inside price)' : ' (added on top)'}` };
}
